use super::*;
use std::{
    io::{BufRead, BufReader, Write},
    net::TcpListener,
    sync::atomic::{AtomicUsize, Ordering},
};

struct Endpoint {
    url: String,
    calls: Arc<AtomicUsize>,
    worker: Option<std::thread::JoinHandle<()>>,
}
impl Endpoint {
    fn start(reply: fn(&str, usize) -> (u64, u16)) -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}", listener.local_addr().unwrap());
        let calls = Arc::new(AtomicUsize::new(0));
        let count = calls.clone();
        let worker = std::thread::spawn(move || {
            for stream in listener.incoming() {
                let mut stream = stream.unwrap();
                stream
                    .set_read_timeout(Some(Duration::from_secs(2)))
                    .unwrap();
                let mut reader = BufReader::new(&stream);
                let mut headers = String::new();
                while reader.read_line(&mut headers).unwrap_or(0) > 0
                    && !headers.ends_with("\r\n\r\n")
                {}
                if headers.is_empty() {
                    break;
                }
                let (delay, status) = reply(&headers, count.fetch_add(1, Ordering::SeqCst));
                std::thread::sleep(Duration::from_millis(delay));
                let _ = write!(
                    stream,
                    "HTTP/1.1 {status} Test\r\nConnection: close\r\nContent-Length: 2\r\n\r\n{{}}"
                );
            }
        });
        Self {
            url,
            calls,
            worker: Some(worker),
        }
    }
    fn count(&self) -> usize {
        self.calls.load(Ordering::SeqCst)
    }
    fn pool(&self) -> Pool {
        Pool {
            primary: Client::builder()
                .proxy(reqwest::Proxy::all(&self.url).unwrap())
                .timeout(Duration::from_secs(2))
                .build()
                .unwrap(),
            alternate: Some(Arc::new((
                Matcher::builder().all(&self.url).build(),
                Client::builder()
                    .no_proxy()
                    .timeout(Duration::from_secs(2))
                    .build()
                    .unwrap(),
            ))),
        }
    }
}
impl Drop for Endpoint {
    fn drop(&mut self) {
        let _ = std::net::TcpStream::connect(&self.url[7..]);
        self.worker.take().unwrap().join().unwrap();
    }
}

#[test]
fn fastest_of_four_and_reuse() {
    let official = Endpoint::start(|_, _| (120, 200));
    let mirror = Endpoint::start(|headers, _| {
        assert!(!headers.to_ascii_lowercase().contains("x-api-key"));
        (120, 200)
    });
    let proxy = Endpoint::start(|headers, _| {
        if headers.contains("/mirror") {
            (5, 200)
        } else {
            (0, 522)
        }
    });
    let pool = proxy.pool();
    for _ in 0..2 {
        let (index, r) = pool
            .first(vec![
                pool.get(&official.url).header("x-api-key", "test"),
                pool.get(format!("{}/mirror", mirror.url)),
            ])
            .unwrap();
        assert_eq!(index, 1);
        assert!(r.status().is_success());
    }
    assert_eq!(proxy.count(), 3);
}

#[test]
fn proxy_522_then_direct_then_recovery() {
    let direct = Endpoint::start(|_, n| if n == 0 { (30, 200) } else { (0, 522) });
    let proxy = Endpoint::start(|_, n| if n == 0 { (0, 522) } else { (0, 200) });
    let pool = proxy.pool();
    for _ in 0..3 {
        assert!(pool
            .get(&direct.url)
            .via(&pool)
            .unwrap()
            .status()
            .is_success());
    }
    assert_eq!((direct.count(), proxy.count()), (2, 3));
}

#[test]
fn explicit_modes_do_not_race() {
    let direct = Endpoint::start(|_, _| (0, 200));
    let proxy = Endpoint::start(|_, _| (0, 522));
    let fixed = Pool::build(&Choice::Manual(proxy.url.clone()), Client::builder).unwrap();
    assert_eq!(
        fixed
            .get(&direct.url)
            .via(&fixed)
            .unwrap()
            .status()
            .as_u16(),
        522
    );
    assert_eq!(direct.count(), 0);
    let fixed = Pool::build(&Choice::Direct, Client::builder).unwrap();
    assert!(fixed
        .get(&direct.url)
        .via(&fixed)
        .unwrap()
        .status()
        .is_success());
    assert_eq!((direct.count(), proxy.count()), (1, 1));
}

#[test]
fn auth_only_probes_origin_without_credentials() {
    let direct = Endpoint::start(|headers, n| {
        if n == 0 {
            assert!(headers.starts_with("HEAD / "));
            assert!(!headers.contains("secret"));
        } else {
            assert!(headers.starts_with("POST /login "));
            assert!(headers.contains("secret"));
        }
        (10, 200)
    });
    let proxy = Endpoint::start(|headers, _| {
        assert!(headers.starts_with("HEAD "));
        assert!(!headers.contains("secret"));
        (0, 522)
    });
    let pool = proxy.pool();
    let reply = pool
        .post(format!("{}/login", direct.url))
        .header("Authorization", "secret")
        .private_via(&pool)
        .unwrap();
    assert!(reply.status().is_success());
    assert_eq!((direct.count(), proxy.count()), (2, 1));
}

#[test]
fn samples_use_range_and_skip_failed_source() {
    let mirror = Endpoint::start(|headers, _| {
        assert!(headers.to_lowercase().contains("range: bytes=0-8191"));
        (20, 206)
    });
    let official = Endpoint::start(|_, _| (0, 503));
    let pool = Pool::build(&Choice::Direct, Client::builder).unwrap();
    let urls = [
        Url::parse(&official.url).unwrap(),
        Url::parse(&mirror.url).unwrap(),
    ];
    assert_eq!(pool.prefer(&urls), 1);
    assert_eq!(pool.prefer(&urls), 1);
    assert_eq!((official.count(), mirror.count()), (1, 1));
    assert!(fresh(Some(Winner {
        index: 0,
        direct: true,
        at: Instant::now() - TTL
    }))
    .is_none());
}

#[test]
#[ignore = "真实网络，只读取公开目录"]
fn live_adaptive_catalogs() {
    crate::set_user_agent("YBUMCL/0.2.7".into());
    for kind in ["datapack", "mod"] {
        let started = Instant::now();
        let result =
            crate::curseforge::search_page(kind, "", None, None, "relevance", None, 40, 0).unwrap();
        let picked = *slot(vec!["https://mod.mcimirror.top/curseforge".to_owned()])
            .lock()
            .unwrap();
        println!(
            "CF {kind} {} {:?} direct={:?}",
            result.items.len(),
            started.elapsed(),
            picked.map(|w| w.direct)
        );
        assert!(!result.items.is_empty());
    }
    let page =
        crate::modrinth::search_page("mod", "sodium", None, None, "relevance", None, None, 10, 0)
            .unwrap();
    assert!(!page.items.is_empty());
    println!("Modrinth {} results", page.items.len());
}

#[test]
fn source_restrictions_do_not_probe_excluded_hosts() {
    use crate::download::DownloadStrategy::*;
    let pool = Pool::build(&Choice::Direct, Client::builder).unwrap();
    let urls = vec![
        "https://official.invalid/a".to_owned(),
        "https://mirror.invalid/a".to_owned(),
    ];
    for (strategy, expected) in [(OfficialOnly, 0), (MirrorOnly, 1)] {
        let mut ordered = urls.clone();
        pool.order(&mut ordered, strategy, |s| s.contains("mirror"));
        assert_eq!(ordered, vec![urls[expected].clone()]);
    }
    let mut single = vec![urls[0].clone()];
    pool.order(&mut single, MirrorOnly, |_| false);
    assert_eq!(single, vec![urls[0].clone()]);
}
