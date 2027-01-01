use std::{fs, path::Path, time::Duration};

/// 扫掉下载留下的半截文件（`*.part`）。
///
/// 每个下载现在用自己的临时名（`<名>.<进程号>-<序号>.part`），崩溃或强杀之后
/// 没人再认领它们；启动时后台扫一遍，只删一天以前的，别碰正在下的。
pub fn sweep_parts(root: &Path, older_than: Duration) {
    let now = std::time::SystemTime::now();
    let mut stack = vec![(root.to_path_buf(), 0usize)];
    while let Some((dir, depth)) = stack.pop() {
        let Ok(entries) = fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            let Ok(meta) = entry.metadata() else {
                continue;
            };
            if meta.is_dir() {
                if depth < 6 {
                    stack.push((path, depth + 1));
                }
                continue;
            }
            if !path.to_string_lossy().ends_with(".part") {
                continue;
            }
            let stale = meta
                .modified()
                .ok()
                .and_then(|time| now.duration_since(time).ok())
                .is_some_and(|age| age > older_than);
            if stale {
                let _ = fs::remove_file(&path);
            }
        }
    }
}
