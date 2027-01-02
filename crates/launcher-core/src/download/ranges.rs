use super::*;

/// 每个区间只发给一个工作线程。快线路先领取下一段，慢线路只交还当前段。
fn resource_ranges(total: u64) -> Vec<(u64, u64)> {
    let width = total.div_ceil(2).min(4 * 1024 * 1024).max(1);
    (0..total)
        .step_by(width as usize)
        .map(|start| (start, (start + width).min(total) - 1))
        .collect()
}

fn resource_span<R: Read>(
    open: &impl Fn(&str, u64, u64) -> Result<(R, String)>,
    url: &str,
    alternatives: &[String],
    range: (u64, u64),
    total: u64,
    file: &mut File,
    source: &Http,
    cancel: &CancellationToken,
    bytes: &AtomicU64,
    tick: &impl Fn(),
) -> Result<()> {
    let (start, end) = range;
    let _host = host_gate(url);
    cancel.check()?;
    let (response, header) = open(url, start, end)?;
    let expected = format!("bytes {start}-{end}/{total}");
    if header != expected {
        return Err(DownloadError::Invalid("服务器未返回请求的分段".into()));
    }
    let mut reader = acceleration::Meter::new(response, url);
    let mut buffer = vec![0; 128 * 1024];
    let mut written = 0;
    let io = |e: std::io::Error| DownloadError::Invalid(e.to_string());
    let result = (|| {
        file.seek(SeekFrom::Start(start)).map_err(io)?;
        loop {
            cancel.check()?;
            let n = reader
                .read(&mut buffer)
                .map_err(|e| DownloadError::Network(e.to_string()))?;
            if n == 0 {
                break;
            }
            if written + n as u64 > end - start + 1 {
                return Err(DownloadError::Integrity(url.into()));
            }
            source.throttle(n as u64);
            if reader.lagging(alternatives) {
                return Err(DownloadError::Slow(url.into()));
            }
            file.write_all(&buffer[..n]).map_err(io)?;
            written += n as u64;
            bytes.fetch_add(n as u64, Ordering::Relaxed);
            tick();
        }
        if written != end - start + 1 {
            return Err(DownloadError::Network("分段长度不符".into()));
        }
        if let Some(gate) = &_host {
            gate.limit.note(written);
        }
        Ok(())
    })();
    if result.is_err() {
        bytes.fetch_sub(written, Ordering::Relaxed);
    }
    result
}

pub(super) fn fetch_chunked_to(
    url: &str,
    alternatives: &[String],
    dest: &Path,
    size: Option<u64>,
    cancel: &CancellationToken,
    source: &Http,
    bytes: &AtomicU64,
    budget: &Budget,
    speed: &AtomicU64,
    tick: &(impl Fn() + Sync),
) -> Result<bool> {
    let open = |route: &str, start, end| {
        let (response, partial) = source.request_span(route, start, end)?;
        let header = response
            .headers()
            .get(reqwest::header::CONTENT_RANGE)
            .and_then(|h| h.to_str().ok())
            .unwrap_or("")
            .to_owned();
        if !partial {
            return Err(DownloadError::Invalid("不支持分段".into()));
        }
        Ok((response, header))
    };
    run_ranges(
        url,
        alternatives,
        dest,
        size,
        cancel,
        source,
        bytes,
        budget,
        speed,
        tick,
        open,
    )
}

fn run_ranges<R: Read>(
    url: &str,
    alternatives: &[String],
    dest: &Path,
    size: Option<u64>,
    cancel: &CancellationToken,
    source: &Http,
    bytes: &AtomicU64,
    budget: &Budget,
    speed: &AtomicU64,
    tick: &(impl Fn() + Sync),
    open: impl Fn(&str, u64, u64) -> Result<(R, String)> + Sync,
) -> Result<bool> {
    let Some(total) = size else { return Ok(false) };
    if !(CHUNK_MIN_FILE..=FILE_LIMIT).contains(&total) {
        return Ok(false);
    }
    let ranges = resource_ranges(total);
    let max = acceleration::limits().1.min(ranges.len());
    if budget.available() == 0 {
        return Ok(false);
    }
    if let Some(parent) = dest.parent() {
        fs::create_dir_all(parent).map_err(|e| io_error(parent, e))?;
    }
    // dest 是本次任务独占的暂存路径，完成校验前不会覆盖旧文件。
    File::create(dest).map_err(|e| io_error(dest, e))?;
    let next = AtomicUsize::new(0);
    let completed = AtomicU64::new(0);
    let failed = AtomicBool::new(false);
    let mut routes = vec![url.to_owned()];
    routes.extend_from_slice(alternatives);
    let worker = || {
        let Ok(mut file) = OpenOptions::new().write(true).open(dest) else {
            failed.store(true, Ordering::Relaxed);
            return;
        };
        let count = routes.len();
        while !failed.load(Ordering::Relaxed) && !cancel.is_cancelled() {
            let index = next.fetch_add(1, Ordering::Relaxed);
            let Some(&range) = ranges.get(index) else {
                break;
            };
            let mut ordered = routes.clone();
            ordered.rotate_left(index % count);
            if index >= count && count > 1 {
                let hosts: Vec<_> = ordered
                    .iter()
                    .map(|s| host_of(s).unwrap_or_default())
                    .collect();
                let best =
                    acceleration::preferred(&hosts.iter().map(String::as_str).collect::<Vec<_>>());
                ordered.swap(0, best);
            }
            let mut success = false;
            for (i, route) in ordered.iter().enumerate() {
                match resource_span(
                    &open,
                    route,
                    &ordered[i + 1..],
                    range,
                    total,
                    &mut file,
                    source,
                    cancel,
                    bytes,
                    tick,
                ) {
                    Ok(()) => {
                        completed.fetch_add(range.1 - range.0 + 1, Ordering::Relaxed);
                        success = true;
                        break;
                    }
                    Err(DownloadError::Cancelled) => return,
                    Err(_) => acceleration::penalize(route),
                }
            }
            if !success {
                failed.store(true, Ordering::Relaxed);
                return;
            }
        }
    };
    thread::scope(|scope| {
        // 当前线程已经持有一个许可。额外连接只尝试获取，不排队，避免相互等待。
        for _ in 1..max {
            if source.saturated() || (speed.load(Ordering::Relaxed) > 0 && budget.available() < 2) {
                break;
            }
            let Some(permit) = budget.try_acquire() else {
                break;
            };
            let run = &worker;
            scope.spawn(move || {
                let _permit = permit;
                run();
            });
        }
        worker();
    });
    cancel.check()?;
    let done = completed.load(Ordering::Relaxed);
    if failed.load(Ordering::Relaxed) || done != total {
        bytes.fetch_sub(done, Ordering::Relaxed);
        return Ok(false);
    }
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn simulated_latency_respects_shared_budget() {
        // 固定四段各等待 80 ms。记录耗时用于手动对比，断言只检查并发上限和内容。
        let total = 16 * 1024 * 1024;
        let path = acceleration::Temp(part_path(&std::env::temp_dir().join("range-latency")));
        let source = Http::streaming(DownloadStrategy::Sequential).unwrap();
        let cancel = CancellationToken::default();
        for slots in [2, 5] {
            let budget = Budget::new(slots);
            let _first = budget.acquire(&cancel).unwrap();
            let active = AtomicUsize::new(0);
            let peak = AtomicUsize::new(0);
            let bytes = AtomicU64::new(0);
            let started = Instant::now();
            let ok = run_ranges(
                "https://latency.example/file",
                &[],
                &path.0,
                Some(total),
                &cancel,
                &source,
                &bytes,
                &budget,
                &AtomicU64::new(1),
                &|| {},
                |_, start, end| {
                    let n = active.fetch_add(1, Ordering::Relaxed) + 1;
                    peak.fetch_max(n, Ordering::Relaxed);
                    thread::sleep(Duration::from_millis(80));
                    active.fetch_sub(1, Ordering::Relaxed);
                    Ok((
                        std::io::repeat(7).take(end - start + 1),
                        format!("bytes {start}-{end}/{total}"),
                    ))
                },
            )
            .unwrap();
            let elapsed = started.elapsed();
            let high = peak.load(Ordering::Relaxed);
            eprintln!("Simulated 16 MiB / 4 ranges: {high} concurrent, {elapsed:?}");
            assert!(ok && high <= slots);
            if slots == 2 {
                assert_eq!(high, 1);
            }
            assert_eq!(bytes.load(Ordering::Relaxed), total);
            assert!(fs::read(&path.0).unwrap().iter().all(|b| *b == 7));
        }
    }

    #[test]
    fn switches_sources_and_writes_exact_ranges() {
        let path = acceleration::Temp(part_path(&std::env::temp_dir().join("range-test")));
        let total = CHUNK_MIN_FILE * 2 + 117;
        let input: Vec<_> = (0..total).map(|i| (i % 251) as u8).collect();
        let source = Http::streaming(DownloadStrategy::Sequential).unwrap();
        let calls = AtomicUsize::new(0);
        let budget = Budget::new(4);
        let bytes = AtomicU64::new(0);
        let cancel = CancellationToken::default();
        let result = run_ranges(
            "https://slow.example/a",
            &["https://fast.example/a".into()],
            &path.0,
            Some(total),
            &cancel,
            &source,
            &bytes,
            &budget,
            &AtomicU64::new(0),
            &|| {},
            |url, start, end| {
                calls.fetch_add(1, Ordering::Relaxed);
                if url.contains("slow") {
                    return Err(DownloadError::Network("timeout".into()));
                }
                Ok((
                    std::io::Cursor::new(&input[start as usize..=end as usize]),
                    format!("bytes {start}-{end}/{total}"),
                ))
            },
        )
        .unwrap();
        assert!(result);
        assert_eq!(bytes.load(Ordering::Relaxed), total);
        assert_eq!(fs::read(&path.0).unwrap(), input);
        assert_eq!(budget.available(), 4);
        assert!(calls.load(Ordering::Relaxed) > resource_ranges(total).len());
    }

    #[test]
    fn bad_ranges_fall_back_without_counting_abandoned_bytes() {
        let path = acceleration::Temp(part_path(&std::env::temp_dir().join("invalid-range")));
        let bytes = AtomicU64::new(7);
        let source = Http::streaming(DownloadStrategy::Sequential).unwrap();
        let total = CHUNK_MIN_FILE;
        let result = run_ranges(
            "https://bad-range.example/a",
            &[],
            &path.0,
            Some(total),
            &CancellationToken::default(),
            &source,
            &bytes,
            &Budget::new(1),
            &AtomicU64::new(0),
            &|| {},
            |_, start, end| {
                Ok((
                    std::io::repeat(1).take(end - start + 1),
                    format!("bytes 0-{end}/{total}"),
                ))
            },
        )
        .unwrap();
        assert!(!result);
        assert_eq!(bytes.load(Ordering::Relaxed), 7);
    }
}
