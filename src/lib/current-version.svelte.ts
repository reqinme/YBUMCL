// 目录和版本名共同标识实例。旧版只记一个名称，首次读取列表时迁移一次。
const legacy = "ybumcl.currentVersion";
const selections = $state<Record<string,string | null>>({});

function key(dir: string) {
  return legacy + ":" + dir.trim().replaceAll("/", "\\").replace(/\\+$/, "").toLowerCase();
}

export function currentId(dir: string): string | null {
  if (!dir) return null;
  const k = key(dir);
  if (selections[k] !== undefined) return selections[k];
  try { return localStorage.getItem(k); } catch { return null; }
}

export function setCurrentVersion(dir: string, id: string | null) {
  if (!dir) return;
  const k = key(dir);
  selections[k] = id;
  try {
    if (id) localStorage.setItem(k, id);
    else localStorage.removeItem(k);
    localStorage.removeItem(legacy);
  } catch { /* 本次会话仍可使用 */ }
}

export function pickCurrent(dir: string, list: { id: string; supported: boolean }[]): string | null {
  let stored = currentId(dir);
  if (!stored) {
    try { stored = localStorage.getItem(legacy); } catch { /* ignore */ }
  }
  const found = list.find(v => v.id === stored)?.id ?? list.find(v => v.supported)?.id ?? list[0]?.id ?? null;
  if (found !== currentId(dir) || stored !== found) setCurrentVersion(dir, found);
  return found;
}
