import type { MrVersion, ModEntry } from "./api";

export type Catalog = { files: MrVersion[]; error?: string };
export type TreeRow = {
  id: string;
  depth: number;
  parent: string;
  optional: boolean;
  included: boolean;
  shared: boolean;
  cycle: boolean;
  expandable: boolean;
};
export type PlanOptions = {
  root: string;
  game: string;
  loader: string;
  catalogs: Map<string, Catalog>;
  choices: Map<string, string>;
  extras: Set<string>;
  installed: ModEntry[];
};

export function compatible(file: MrVersion, game: string, loader: string) {
  return (!game || file.gameVersions.includes(game)) &&
    (!loader || !file.loaders.length || file.loaders.some(value => value.toLowerCase() === loader));
}

export function newestFirst(a: MrVersion, b: MrVersion) {
  return Number(b.versionType === "release") - Number(a.versionType === "release")
    || b.datePublished.localeCompare(a.datePublished);
}

// Resolve each project once. A later branch can add a version pin to an earlier
// branch, so rebuild from the root until the active pins stop changing.
function collect(options: PlanOptions, prior: Map<string, string>) {
  const { root, catalogs, choices, extras, installed } = options;
  const rows: TreeRow[] = [];
  const files = new Map<string, MrVersion>();
  const recommended = new Map<string, MrVersion>();
  const pins = new Map<string, string>();
  const problems = new Map<string, string>();
  const present = new Set<string>();
  const seen = new Set<string>();
  const ancestors = new Set<string>();
  const excluded: { id: string; version: string | null; parent: string }[] = [];
  let game = options.game;
  let loader = options.loader;

  function visit(id: string, parent: string, optional: boolean, depth: number) {
    const included = !optional || extras.has(id);
    const cycle = ancestors.has(id);
    const shared = seen.has(id);
    const row = { id, parent, optional, depth, included, shared, cycle, expandable: false };
    rows.push(row);
    if (!included || shared) return;
    seen.add(id);
    const catalog = catalogs.get(id);
    if (!catalog) return;
    const pin = prior.get(id);
    const candidates = catalog.files.filter(file =>
      (!pin || file.id === pin) && compatible(file, game, loader));
    const already = candidates.find(file => installed.some(mod =>
      mod.enabled && mod.fileName === file.fileName && file.fileSize > 0 && mod.sizeBytes === file.fileSize));
    const best = already ?? candidates[0];
    if (best) recommended.set(id, best);
    const file = choices.has(id) ? candidates.find(item => item.id === choices.get(id)) : best;
    if (!file) {
      problems.set(id, catalog.error || (choices.has(id) ? "手选版本不兼容，请重新选择" :
        pin ? "未找到指定版本 " + pin : "没有兼容版本"));
      return;
    }
    files.set(id, file);
    if (file === already) present.add(id);
    if (id === root) {
      game ||= file.gameVersions[0] ?? "";
      loader ||= file.loaders[0]?.toLowerCase() ?? "";
    }
    ancestors.add(id);
    for (const dep of file.dependencies ?? []) {
      const child = dep.projectId;
      if (dep.dependencyType === "incompatible" && child) {
        excluded.push({ id: child, version: dep.versionId, parent: id });
        continue;
      }
      if (dep.dependencyType !== "required" && dep.dependencyType !== "optional") continue;
      const opt = dep.dependencyType === "optional";
      if (!child) {
        if (!opt) problems.set(id, "缺少前置项目编号：" + (dep.fileName || dep.versionId || "未知文件"));
        continue;
      }
      if (dep.versionId && (!opt || extras.has(child))) {
        const other = pins.get(child);
        if (other && other !== dep.versionId) {
          problems.set(child, "版本冲突：" + other + " / " + dep.versionId);
        } else pins.set(child, dep.versionId);
      }
      row.expandable = true;
      visit(child, id, opt, depth + 1);
    }
    ancestors.delete(id);
  }
  visit(root, "", false, 0);
  for (const item of excluded) {
    const file = files.get(item.id);
    if (file && (!item.version || file.id === item.version)) {
      problems.set(item.parent, "与清单中的 " + file.fileName + " 冲突");
    }
  }
  const pending = [...seen].filter(id => !catalogs.has(id));
  const downloads = [...files].filter(([id]) => !present.has(id));
  return { rows, files, pins, recommended, problems, present, pending, downloads, game, loader };
}

export function planMods(options: PlanOptions) {
  let pins = new Map<string, string>();
  const visited = new Set<string>();
  while (true) {
    const result = collect(options, pins);
    if (pins.size === result.pins.size && [...pins].every(([id, pin]) => result.pins.get(id) === pin)) {
      return result;
    }
    const signature = JSON.stringify([...result.pins].sort());
    if (visited.has(signature) || visited.size > options.catalogs.size + 1) {
      result.problems.set(options.root, "依赖版本循环冲突，请更换版本");
      return result;
    }
    visited.add(signature);
    pins = result.pins;
  }
}
