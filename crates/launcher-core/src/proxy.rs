//! 自适应连接。仅在系统确实为该地址配置了代理时才比较两条路径。
//! 公共查询使用先返回的有效响应，大文件仅比较首段，认证请求本身不竞速。
use hyper_util::client::proxy::matcher::Matcher;
use reqwest::{
    blocking::{Client, ClientBuilder, Request, RequestBuilder, Response},
    Url,
};
use std::{
    collections::HashMap,
    io::Read,
    sync::{mpsc, Arc, Mutex, OnceLock},
    time::{Duration, Instant},
};

#[derive(Clone, PartialEq, Eq)]
enum Choice {
    Adaptive,
    System,
    Direct,
    Manual(String),
}
static CHOICE: Mutex<Choice> = Mutex::new(Choice::Adaptive);
const TTL: Duration = Duration::from_secs(300);

pub fn configure(mode: &str, url: &str) {
    let next = match mode {
        "manual" => Choice::Manual(url.trim().to_owned()),
        "direct" => Choice::Direct,
        "system" => Choice::System,
        _ => Choice::Adaptive,
    };
    let mut choice = CHOICE.lock().unwrap_or_else(|e| e.into_inner());
    if *choice != next {
        *choice = next;
        routes().lock().unwrap_or_else(|e| e.into_inner()).clear();
    }
}

impl Choice {
    fn current() -> Self {
        CHOICE.lock().unwrap_or_else(|e| e.into_inner()).clone()
    }
    fn apply(&self, builder: ClientBuilder) -> reqwest::Result<ClientBuilder> {
        Ok(match self {
            Choice::Direct => builder.no_proxy(),
            Choice::Manual(url) => builder.proxy(reqwest::Proxy::all(url)?),
            _ => builder,
        })
    }
}

#[derive(Clone)]
pub(crate) struct Pool {
    primary: Client,
    alternate: Option<Arc<(Matcher, Client)>>,
}
impl std::ops::Deref for Pool {
    type Target = Client;
    fn deref(&self) -> &Client {
        &self.primary
    }
}

// 设置切换后，下个任务立即重建连接池。定时重读系统代理，避免网络切换后长期沿用旧配置。
pub(crate) struct Cache(Mutex<Option<(Choice, Instant, Pool)>>);
impl Cache {
    pub const fn new() -> Self {
        Self(Mutex::new(None))
    }
    pub fn get(&self, build: impl Fn() -> ClientBuilder) -> reqwest::Result<Pool> {
        let choice = Choice::current();
        let mut slot = self.0.lock().unwrap_or_else(|e| e.into_inner());
        if let Some((old, at, pool)) = &*slot {
            if *old == choice && at.elapsed() < TTL {
                return Ok(pool.clone());
            }
        }
        let pool = Pool::build(&choice, build)?;
        *slot = Some((choice, Instant::now(), pool.clone()));
        Ok(pool)
    }
}

#[derive(Clone, Copy)]
struct Winner {
    index: usize,
    direct: bool,
    at: Instant,
}
type Slot = Arc<Mutex<Option<Winner>>>;
fn routes() -> &'static Mutex<HashMap<Vec<String>, Slot>> {
    static TABLE: OnceLock<Mutex<HashMap<Vec<String>, Slot>>> = OnceLock::new();
    TABLE.get_or_init(Default::default)
}
fn service(url: &Url) -> String {
    let mut key = url.origin().ascii_serialization();
    if url.host_str() == Some("mod.mcimirror.top") {
        match url.path().split('/').nth(1) {
            Some("curseforge") => key.push_str("/curseforge"),
            Some("modrinth") => key.push_str("/modrinth"),
            _ => {}
        }
    }
    key
}
fn slot(key: Vec<String>) -> Slot {
    let mut map = routes().lock().unwrap_or_else(|e| e.into_inner());
    if map.len() >= 512 {
        map.clear()
    }
    map.entry(key).or_default().clone()
}
fn fresh(w: Option<Winner>) -> Option<Winner> {
    w.filter(|v| v.at.elapsed() < TTL)
}

#[derive(Clone, Copy, PartialEq)]
enum Kind {
    Query,
    Sample,
    Handshake,
}

type Reply = reqwest::Result<Response>;
fn usable(reply: &Reply, kind: Kind) -> bool {
    reply.as_ref().is_ok_and(|r| {
        r.status().is_success()
            || r.status().as_u16() == 304
            || (kind == Kind::Handshake && matches!(r.status().as_u16(), 401 | 403 | 404 | 405))
    })
}
fn transient(reply: &Reply) -> bool {
    match reply {
        Err(e) => e.is_connect() || e.is_timeout() || e.is_request() || e.is_body(),
        Ok(r) => r.status().is_server_error() || r.status().as_u16() == 408,
    }
}

impl Pool {
    fn build(choice: &Choice, build: impl Fn() -> ClientBuilder) -> reqwest::Result<Self> {
        let primary = choice.apply(build())?.build()?;
        let alternate = if *choice == Choice::Adaptive {
            Some(Arc::new((
                Matcher::from_system(),
                build().no_proxy().build()?,
            )))
        } else {
            None
        };
        Ok(Self { primary, alternate })
    }
    pub fn new(build: impl Fn() -> ClientBuilder) -> reqwest::Result<Self> {
        Self::build(&Choice::current(), build)
    }
    // 文件测速的结果也可能被多次分段请求复用。失败后要一并作废对应的来源排名。
    pub fn forget(&self, url: &Url) {
        let host = service(url);
        let entries: Vec<_> = routes()
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .iter()
            .filter(|(key, _)| key.contains(&host))
            .map(|(key, slot)| (key.clone(), slot.clone()))
            .collect();
        for (key, slot) in entries {
            if let Ok(mut guard) = slot.try_lock() {
                if guard.is_some_and(|w| key[w.index] == host) {
                    *guard = None
                }
            }
        }
    }

    fn direct(&self, url: &Url) -> Option<&Client> {
        let (matcher, client) = self.alternate.as_deref()?;
        matcher.intercept(&url.as_str().parse().ok()?)?;
        Some(client)
    }

    // 每组只让第一个请求测速。短锁读出上次结果，正常下载不串行。
    fn dispatch(&self, requests: Vec<Request>, kind: Kind) -> Option<(usize, Reply)> {
        let dual = requests.iter().any(|r| self.direct(r.url()).is_some());
        if requests.len() == 1 && !dual {
            return Some((0, self.primary.execute(requests.into_iter().next()?)));
        }
        let keys: Vec<_> = requests.iter().map(|r| service(r.url())).collect();
        let group = slot(keys.clone());
        let mut guard = group.lock().unwrap_or_else(|e| e.into_inner());
        let mut skip = None;
        if let Some(w) = fresh(*guard) {
            if kind == Kind::Sample {
                return None;
            }
            let r = &requests[w.index];
            let client = if w.direct {
                self.direct(r.url())
            } else {
                Some(&self.primary)
            };
            if let Some(client) = client {
                drop(guard);
                let reply = client.execute(r.try_clone()?);
                if !transient(&reply) && (requests.len() == 1 || usable(&reply, kind)) {
                    return Some((w.index, reply));
                }
                guard = group.lock().unwrap_or_else(|e| e.into_inner());
                if guard.is_some_and(|v| v.at == w.at) {
                    *guard = None
                }
                skip = Some((w.index, w.direct));
            }
        }
        let (tx, rx) = mpsc::channel();
        for (index, request) in requests.into_iter().enumerate() {
            for (direct, client) in [
                (false, Some(&self.primary)),
                (true, self.direct(request.url())),
            ] {
                let Some(client) = client else { continue };
                if skip == Some((index, direct)) {
                    continue;
                }
                let Some(req) = request.try_clone() else {
                    continue;
                };
                let tx = tx.clone();
                let client = client.clone();
                std::thread::spawn(move || {
                    let mut reply = client.execute(req);
                    if kind == Kind::Sample && usable(&reply, kind) {
                        let Ok(response) = reply.as_mut() else { return };
                        let mut bytes = Vec::with_capacity(8192);
                        if !matches!(response.take(8192).read_to_end(&mut bytes),Ok(n) if n>0) {
                            return;
                        }
                    }
                    let _ = tx.send((index, direct, reply));
                });
            }
        }
        drop(tx);
        let mut failure = None;
        for (index, direct, reply) in rx {
            if usable(&reply, kind) {
                let at = Instant::now();
                *guard = Some(Winner { index, direct, at });
                if keys.len() > 1 && dual {
                    *slot(vec![keys[index].clone()])
                        .lock()
                        .unwrap_or_else(|e| e.into_inner()) = Some(Winner {
                        index: 0,
                        direct,
                        at,
                    });
                }
                return Some((index, reply));
            }
            if failure.is_none() || transient(&reply) {
                failure = Some((index, reply));
            }
        }
        failure
    }

    pub fn first(&self, builders: Vec<RequestBuilder>) -> reqwest::Result<(usize, Response)> {
        let requests = builders
            .into_iter()
            .map(RequestBuilder::build)
            .collect::<reqwest::Result<Vec<_>>>()?;
        let (i, r) = self
            .dispatch(requests, Kind::Query)
            .expect("nonempty replayable queries");
        r.map(|response| (i, response))
    }
    /// 调用方为每个来源独立生成请求，官网密钥、缓存标记不会复制到镜像。
    pub fn sources(
        &self,
        official: RequestBuilder,
        mirror: RequestBuilder,
    ) -> reqwest::Result<(usize, Response)> {
        use crate::download::DownloadStrategy::*;
        let (i, a, b) = match crate::download::strategy() {
            OfficialOnly => return self.first(vec![official]),
            MirrorOnly => return self.first(vec![mirror]).map(|(_, r)| (1, r)),
            Sequential | Race => return self.first(vec![official, mirror]),
            OfficialFirst => (0, official, mirror),
            MirrorFirst => (1, mirror, official),
        };
        match self.first(vec![a]) {
            Ok((_, r)) if r.status().is_success() || r.status().as_u16() == 304 => Ok((i, r)),
            _ => self.first(vec![b]).map(|(_, r)| (1 - i, r)),
        }
    }
    /// 只传同一个文件的受信任候选，按首段实测决定优先地址。
    pub fn prefer(&self, urls: &[Url]) -> usize {
        if urls.is_empty() || (urls.len() == 1 && self.direct(&urls[0]).is_none()) {
            return 0;
        }
        let key = slot(urls.iter().map(service).collect());
        if let Some(w) = fresh(*key.lock().unwrap_or_else(|e| e.into_inner())) {
            return w.index;
        }
        let requests = urls
            .iter()
            .map(|url| {
                self.get(url.clone())
                    .header("range", "bytes=0-8191")
                    .timeout(Duration::from_secs(6))
                    .build()
            })
            .collect::<reqwest::Result<Vec<_>>>();
        let Ok(requests) = requests else { return 0 };
        let _ = self.dispatch(requests, Kind::Sample);
        let chosen = fresh(*key.lock().unwrap_or_else(|e| e.into_inner()));
        chosen.map_or(0, |w| w.index)
    }

    /// 地址由各下载器依照自己的白名单生成。没有镜像的资源保留原地址。
    pub fn order(
        &self,
        urls: &mut Vec<String>,
        strategy: crate::download::DownloadStrategy,
        is_mirror: impl Fn(&str) -> bool,
    ) {
        use crate::download::DownloadStrategy::*;
        match strategy {
            OfficialOnly => urls.retain(|url| !is_mirror(url)),
            MirrorOnly if urls.iter().any(|url| is_mirror(url)) => {
                urls.retain(|url| is_mirror(url))
            }
            MirrorFirst => urls.sort_by_key(|url| !is_mirror(url)),
            OfficialFirst => urls.sort_by_key(|url| is_mirror(url)),
            Sequential | Race if urls.len() > 1 => {
                if let Ok(parsed) = urls
                    .iter()
                    .map(|url| Url::parse(url))
                    .collect::<Result<Vec<_>, _>>()
                {
                    let i = self.prefer(&parsed);
                    urls.swap(0, i);
                }
            }
            _ => {}
        }
    }

    fn private(&self, req: RequestBuilder) -> Reply {
        let request = req.build()?;
        let url = request.url().clone();
        if let Some(direct) = self.direct(request.url()) {
            let key = slot(vec![service(request.url())]);
            let cached = fresh(*key.lock().unwrap_or_else(|e| e.into_inner()));
            if cached.is_none() {
                let origin = request.url().origin().ascii_serialization();
                let head = self.head(origin).timeout(Duration::from_secs(6)).build()?;
                let _ = self.dispatch(vec![head], Kind::Handshake);
            }
            if fresh(*key.lock().unwrap_or_else(|e| e.into_inner())).is_some_and(|w| w.direct) {
                let reply = direct.execute(request);
                if transient(&reply) {
                    self.forget(&url)
                }
                return reply;
            }
        }
        let reply = self.primary.execute(request);
        if transient(&reply) {
            self.forget(&url)
        }
        reply
    }
}

pub(crate) trait SendVia {
    fn via(self, pool: &Pool) -> Reply;
    fn private_via(self, pool: &Pool) -> Reply;
}
impl SendVia for RequestBuilder {
    fn via(self, pool: &Pool) -> Reply {
        let request = self.build()?;
        if request.body().is_some() && request.try_clone().is_none() {
            return pool.primary.execute(request);
        }
        pool.dispatch(vec![request], Kind::Query)
            .expect("replayable query")
            .1
    }
    fn private_via(self, pool: &Pool) -> Reply {
        pool.private(self)
    }
}

#[cfg(test)]
#[path = "proxy_tests.rs"]
mod tests;
