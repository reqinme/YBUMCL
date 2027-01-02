import type { VersionView } from "./api";

type Instance = Pick<VersionView, "id" | "isolated" | "gameDirectory">;

// 扫描命令只收受管相对路径，下载命令需要实际写入的绝对目录。
export function runtimePath(instance?: Instance) {
  return instance?.isolated ? `versions/${instance.id}` : null;
}

export function resourceDir(gameDir: string, instance: Instance | undefined, sub: string) {
  if (!gameDir) return "";
  const root = instance?.isolated
    ? instance.gameDirectory || `${gameDir}\\versions\\${instance.id}`
    : gameDir;
  return sub ? `${root}\\${sub}` : root;
}

export function selectTarget(
  eligible: Pick<VersionView, "id">[],
  requested: string | undefined,
  saved: string | undefined,
  current: string | null
) {
  const has = (id: string) => eligible.some(item => item.id === id);
  // 实例页指定的目标仅本次有效。目标失效时不能误装进另一个同版本实例。
  if (requested) return has(requested) ? requested : "";
  if (saved === "@downloads") return "";
  if (saved && has(saved)) return saved;
  return current && has(current) ? current : "";
}
