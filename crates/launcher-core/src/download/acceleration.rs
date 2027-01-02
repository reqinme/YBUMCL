//! 多个任务共享连接额度、短期线路统计和已校验的文件。
use super::*;

static MODE: AtomicU8 = AtomicU8::new(1);
static ROOT: Mutex<Option<PathBuf>> = Mutex::new(None);
static HITS: AtomicU64 = AtomicU64::new(0);
static SAVED: AtomicU64 = AtomicU64::new(0);
static TRANSFERRED: AtomicU64 = AtomicU64::new(0);
static ROUTES: Mutex<Vec<Sample>> = Mutex::new(Vec::new());

pub fn configure_acceleration(mode: &str, cache: Option<PathBuf>) {
    MODE.store(
        match mode {
            "economy" => 0,
            "fast" => 2,
            _ => 1,
        },
        Ordering::Relaxed,
    );
    *ROOT.lock().unwrap_or_else(|e| e.into_inner()) = cache;
}

pub(super) fn limits() -> (usize, usize) {
    match MODE.load(Ordering::Relaxed) {
        0 => (12, 2),
        2 => (MAX_LIVE_CONNECTIONS, 16),
        _ => (48, 8),
    }
}

pub(super) fn global() -> &'static Budget {
    static CONNECTIONS: OnceLock<Budget> = OnceLock::new();
    CONNECTIONS.get_or_init(|| Budget::new(MAX_LIVE_CONNECTIONS))
}

struct Sample {
    host: String,
    at: Instant,
    rate: f64,
    penalty: Option<Instant>,
}
impl Sample {
    fn slow(&self) -> bool {
        self.penalty
            .is_some_and(|t| t.elapsed() < Duration::from_secs(30))
    }
}

fn record(host: &str, rate: Option<f64>) {
    let Ok(mut table) = ROUTES.lock() else { return };
    table.retain(|row| row.at.elapsed() < Duration::from_secs(180));
    let now = Instant::now();
    if let Some(row) = table.iter_mut().find(|row| row.host == host) {
        row.at = now;
        if let Some(speed) = rate {
            row.rate = if row.rate == 0.0 {
                speed
            } else {
                row.rate * 0.65 + speed * 0.35
            };
        } else {
            row.penalty = Some(now);
        }
    } else {
        table.push(Sample {
            host: host.into(),
            at: now,
            rate: rate.unwrap_or_default(),
            penalty: rate.is_none().then_some(now),
        });
    }
}

pub(super) fn penalize(url: &str) {
    if let Some(host) = host_of(url) {
        record(&host, None);
    }
}

// 保留首次测速的顺序，只有降速或另一条线路明显更快时才换源。
pub(super) fn preferred(hosts: &[&str]) -> usize {
    let Ok(table) = ROUTES.lock() else { return 0 };
    let sample = |host: &str| {
        table
            .iter()
            .find(|s| s.host == host && s.at.elapsed() < Duration::from_secs(180))
    };
    let mut best = 0;
    for i in 1..hosts.len() {
        let a = sample(hosts[best]);
        let b = sample(hosts[i]);
        if !b.is_some_and(Sample::slow)
            && (a.is_some_and(Sample::slow) || a.zip(b).is_some_and(|(a, b)| b.rate > a.rate * 1.3))
        {
            best = i;
        }
    }
    best
}

pub(super) struct Meter<R> {
    input: R,
    host: String,
    started: Instant,
    size: u64,
}
impl<R> Meter<R> {
    pub(super) fn new(input: R, url: &str) -> Self {
        Self {
            input,
            host: host_of(url).unwrap_or_default(),
            started: Instant::now(),
            size: 0,
        }
    }
    pub(super) fn lagging(&self, alternatives: &[String]) -> bool {
        if alternatives.is_empty() || speed_limit() != 0 || self.started.elapsed() < SLOW_WINDOW {
            return false;
        }
        let rate = self.size as f64 / self.started.elapsed().as_secs_f64();
        rate < 96.0 * 1024.0
            && ROUTES.lock().is_ok_and(|table| {
                table.iter().any(|s| {
                    alternatives
                        .iter()
                        .any(|url| host_of(url).as_deref() == Some(s.host.as_str()))
                        && !s.slow()
                        && s.at.elapsed() < Duration::from_secs(45)
                        && s.rate > rate * 3.0
                })
            })
    }
}
impl<R: Read> Read for Meter<R> {
    fn read(&mut self, buf: &mut [u8]) -> std::io::Result<usize> {
        let n = self.input.read(buf)?;
        self.size += n as u64;
        TRANSFERRED.fetch_add(n as u64, Ordering::Relaxed);
        Ok(n)
    }
}
impl<R> Drop for Meter<R> {
    fn drop(&mut self) {
        if self.size >= 64 * 1024 {
            record(
                &self.host,
                Some(self.size as f64 / self.started.elapsed().as_secs_f64().max(0.001)),
            );
        }
    }
}

pub fn download_stats() -> serde_json::Value {
    let routes: Vec<_> = ROUTES
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .iter()
        .filter(|s| s.at.elapsed() < Duration::from_secs(180))
        .map(|s| serde_json::json!({"host":s.host,"speed":s.rate as u64,"slow":s.slow()}))
        .collect();
    serde_json::json!({
        "active": *global().used.lock().unwrap_or_else(|e|e.into_inner()),
        "limit": limits().0, "routes":routes, "bytes":TRANSFERRED.load(Ordering::Relaxed),
        "hits":HITS.load(Ordering::Relaxed), "saved":SAVED.load(Ordering::Relaxed)
    })
}

pub(super) fn digest(hash: &str) -> bool {
    hash.len() == 40 && hash.bytes().all(|b| b.is_ascii_hexdigit())
}

pub(super) fn cached(hash: &str) -> Option<PathBuf> {
    if !digest(hash) {
        return None;
    }
    Some(ROOT.lock().ok()?.as_ref()?.join(hash.to_ascii_lowercase()))
}

// 相同内容的任务排队，先到者落盘，后续任务复核后本地复制。弱引用不长期保留文件名。
pub(super) fn cache_lock(path: &Path) -> Arc<Mutex<()>> {
    lock_for(&Path::new("resource-cache").join(path.file_name().unwrap_or_default()))
}

pub(super) fn lock_for(path: &Path) -> Arc<Mutex<()>> {
    type Locks = HashMap<PathBuf, std::sync::Weak<Mutex<()>>>;
    static MAP: OnceLock<Mutex<Locks>> = OnceLock::new();
    let mut map = MAP
        .get_or_init(Default::default)
        .lock()
        .unwrap_or_else(|e| e.into_inner());
    if let Some(lock) = map.get(path).and_then(|item| item.upgrade()) {
        return lock;
    }
    if map.len() >= 256 {
        map.retain(|_, v| v.strong_count() != 0);
    }
    let lock = Arc::new(Mutex::new(()));
    map.insert(path.to_owned(), Arc::downgrade(&lock));
    lock
}

pub(super) struct Temp(pub PathBuf);
impl Drop for Temp {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.0);
    }
}

pub(super) fn copy_verified(
    from: &Path,
    to: &Path,
    hash: &str,
    size: Option<u64>,
    cancel: &CancellationToken,
) -> Result<u64> {
    let tmp = Temp(part_path(to));
    if let Some(dir) = to.parent() {
        fs::create_dir_all(dir).map_err(|e| io_error(dir, e))?;
    }
    let n = fs::copy(from, &tmp.0).map_err(|e| io_error(from, e))?;
    if size.is_some_and(|s| s != n) || !file_sha1(&tmp.0)?.eq_ignore_ascii_case(hash) {
        return Err(DownloadError::Integrity(to.display().to_string()));
    }
    cancel.check()?;
    fs::rename(&tmp.0, to).map_err(|e| io_error(to, e))?;
    HITS.fetch_add(1, Ordering::Relaxed);
    SAVED.fetch_add(n, Ordering::Relaxed);
    Ok(n)
}

// 仅清理由本模块创建的哈希文件，超过 2 GiB 按写入时间淘汰。
pub(super) fn trim(dir: &Path) {
    static LAST: Mutex<Option<Instant>> = Mutex::new(None);
    let Ok(mut last) = LAST.try_lock() else {
        return;
    };
    if last.is_some_and(|t| t.elapsed() < Duration::from_secs(60)) {
        return;
    }
    *last = Some(Instant::now());
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    let mut total = 0;
    let mut files = Vec::new();
    for entry in entries.flatten() {
        if !digest(&entry.file_name().to_string_lossy()) {
            continue;
        }
        let Ok(meta) = entry.metadata() else { continue };
        if !meta.is_file() {
            continue;
        }
        total += meta.len();
        files.push((meta.modified().ok(), entry.path(), meta.len()));
    }
    files.sort_unstable();
    for (_, path, size) in files {
        if total <= 2 * 1024 * 1024 * 1024 {
            break;
        }
        if fs::remove_file(path).is_ok() {
            total -= size;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cached_jobs_reuse_verified_content_without_a_network_source() {
        let dir = part_path(&std::env::temp_dir().join("resource-jobs"));
        fs::create_dir_all(&dir).unwrap();
        let hash = bytes_sha1(b"same resource");
        let file = Temp(dir.join(&hash));
        fs::write(&file.0, b"same resource").unwrap();
        let a = Temp(dir.join("a.jar"));
        let b = Temp(dir.join("b.jar"));
        let jobs = [&a, &b].map(|dest| DownloadJob {
            urls: vec![],
            dest: dest.0.clone(),
            size: Some(13),
            sha1: Some(hash.clone()),
        });
        let old = ROOT.lock().unwrap().replace(dir.clone());
        let result = fetch_files_to(
            &jobs,
            &CancellationToken::default(),
            2,
            DownloadStrategy::Sequential,
            |_| {},
        );
        *ROOT.lock().unwrap() = old;
        let (done, errors) = result.unwrap();
        assert_eq!(done, 2, "{errors:?}");
        assert_eq!(fs::read(&b.0).unwrap(), fs::read(&a.0).unwrap());
        drop((file, a, b));
        fs::remove_dir(dir).unwrap();
    }

    #[test]
    fn responsive_route_wins_and_throttling_demotes_it() {
        let hosts = ["first.example", "second.example"];
        record(hosts[0], Some(500_000.0));
        record(hosts[1], Some(510_000.0));
        assert_eq!(preferred(&hosts), 0);
        record(hosts[1], Some(4_000_000.0));
        assert_eq!(preferred(&hosts), 1);
        record(hosts[1], None);
        assert_eq!(preferred(&hosts), 0);
    }

    #[test]
    fn extra_connections_never_wait_or_exceed_the_budget() {
        let budget = Budget::new(2);
        let _main = budget.acquire(&CancellationToken::default()).unwrap();
        let spare = budget.try_acquire().unwrap();
        assert!(budget.try_acquire().is_none());
        let token = CancellationToken::default();
        token.cancel();
        assert!(matches!(
            budget.acquire(&token),
            Err(DownloadError::Cancelled)
        ));
        drop(spare);
        assert_eq!(budget.available(), 1);
    }

    #[test]
    fn duplicate_waiters_share_a_lock_and_corrupt_cache_never_replaces_a_mod() {
        let cache = Temp(part_path(&std::env::temp_dir().join("cache-test")));
        let dest = Temp(part_path(&std::env::temp_dir().join("cache-dest")));
        let token = CancellationToken::default();
        let hash = bytes_sha1(b"verified");
        assert!(digest(&hash));
        assert!(!digest("../unsafe"));
        let lock = cache_lock(&cache.0);
        assert!(Arc::ptr_eq(&lock, &cache_lock(&cache.0)));
        fs::write(&cache.0, b"tampered").unwrap();
        fs::write(&dest.0, b"original").unwrap();
        assert!(copy_verified(&cache.0, &dest.0, &hash, Some(8), &token).is_err());
        assert_eq!(fs::read(&dest.0).unwrap(), b"original");
        fs::write(&cache.0, b"verified").unwrap();
        assert_eq!(
            copy_verified(&cache.0, &dest.0, &hash, Some(8), &token).unwrap(),
            8
        );
        fs::write(&dest.0, b"user edit").unwrap();
        assert_eq!(fs::read(&cache.0).unwrap(), b"verified");
        token.cancel();
        assert!(copy_verified(&cache.0, &dest.0, &hash, None, &token).is_err());
        assert_eq!(fs::read(&dest.0).unwrap(), b"user edit");
    }
}
