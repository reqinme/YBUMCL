<script lang="ts">
  import { resourceDir, runtimePath } from "$lib/resource-target";
  import { flip } from "svelte/animate";
  import { motionEnabled } from "$lib/fx";
  import { launchInstallFlight } from "$lib/install-flight.svelte";
  import { onDestroy } from "svelte";
  import { api, type ModEntry, type MrProject, type MrVersion, type RefDetail, type VersionView } from "$lib/api";
  import { compatible, newestFirst, planMods, type Catalog } from "$lib/mod-plan";
  import { loaderName } from "$lib/mod-files";
  import ProjectIcon from "./ProjectIcon.svelte";

  let { project, files, loading, source, target, gameDir, loader, initialGame, initialLoader,
    retry, queue, sizeText, favorite, homepage, translation, wiki, copy }: {
    project: MrProject | null;
    files: MrVersion[];
    loading: boolean;
    source: "modrinth" | "curseforge";
    target?: VersionView;
    gameDir: string;
    loader?: string;
    initialGame: string;
    initialLoader: string;
    retry: () => void;
    queue: (file: MrVersion, dir: string, dependency: boolean) => void;
    sizeText: (size: number) => string;
    favorite: () => void;
    homepage: () => void;
    translation: string | null;
    wiki: string | null;
    copy: () => void;
  } = $props();

  const root = $derived(project?.id ?? "");
  let focus = $state("");
  let choices = $state.raw(new Map<string, string>());
  let extras = $state.raw(new Set<string>());
  let folded = $state.raw(new Set<string>());
  let catalogs = $state.raw(new Map<string, Catalog>());
  let details = $state.raw(new Map<string, RefDetail>());
  let installed = $state.raw<ModEntry[]>([]);
  let scanning = $state(false);
  let scanFailed = $state(false);
  let submitted = $state.raw(new Set<string>());
  let alive = true;
  onDestroy(() => { alive = false; });

  $effect(() => {
    const directory = runtimePath(target);
    if (!directory || !gameDir) return;
    scanning = true;
    void api.listMods(gameDir, directory)
      .then(list => installed = list)
      .catch(() => scanFailed = true)
      .finally(() => scanning = false);
  });

  const rootFiles = $derived([...files].sort(newestFirst));
  const plan = $derived.by(() => {
    const all = new Map(catalogs);
    if (!loading) all.set(root, { files: rootFiles });
    return planMods({
      root, game: target?.gameVersion || (choices.has(root) ? "" : initialGame),
      loader: loader || (choices.has(root) ? "" : initialLoader),
      catalogs: all, choices, extras, installed
    });
  });
  const current = $derived(plan.rows.some(row => row.id === focus) ? focus : root);
  const activeFiles = $derived(current === root ? rootFiles : catalogs.get(current)?.files ?? []);
  const activeFile = $derived(plan.files.get(current));
  const recommended = $derived(plan.recommended.get(current));
  const pin = $derived(plan.pins.get(current));
  const currentProblem = $derived(plan.problems.get(current));
  const destination = $derived(resourceDir(gameDir, target, target ? "mods" : "downloads"));
  const remaining = $derived(plan.downloads.filter(([, file]) => !submitted.has(file.id)));
  const total = $derived(remaining.reduce((sum, [,file]) => sum + file.fileSize, 0));
  const ready = $derived(!!root && !!gameDir && !loading && !scanning && !plan.pending.length && !plan.problems.size);
  const allQueued = $derived(plan.downloads.length > 0 && !remaining.length);
  const rootFile = $derived(plan.files.get(root));

  const inFlight = new Set<string>();
  const named = new Set<string>();
  async function loadFileList(id: string) {
    inFlight.add(id);
    let result: Catalog;
    try {
      const getFiles = source === "curseforge" ? api.curseforgeVersions : api.modrinthVersions;
      const list = await getFiles(id);
      result = { files: [...list].sort(newestFirst) };
    } catch {
      result = { files: [], error: "读取版本失败" };
    }
    inFlight.delete(id);
    if (alive) catalogs = new Map(catalogs).set(id, result);
  }

  $effect(() => {
    const pending = [current, ...plan.pending];
    const names = [...new Set(plan.rows.map(row => row.id))].filter(id => id !== root && !named.has(id));
    if (names.length) {
      names.forEach(id => named.add(id));
      void api.referenceDetails(source, names).then(list => {
        if (!alive) return;
        const next = new Map(details);
        for (const entry of list) next.set(entry.id, entry);
        details = next;
      }).catch(() => { /* 项目名不可用时使用项目 ID。 */ });
    }
    for (const id of pending) {
      if (inFlight.size >= 4) break;
      if (id && id !== root && !catalogs.has(id) && !inFlight.has(id)) void loadFileList(id);
    }
  });

  function name(id: string) {
    return id === root ? project?.chineseTitle || project?.title || id : details.get(id)?.title || id;
  }

  const visibleRows = $derived.by(() => {
    let hiddenBelow = Infinity;
    const counts = new Map<string, number>();
    return plan.rows.filter(row => {
      if (row.depth > hiddenBelow) return false;
      hiddenBelow = folded.has(row.id) && row.expandable ? row.depth : Infinity;
      return true;
    }).map(row => {
      // 同一个前置可能在多条路径出现，甚至被同一文件重复声明。
      const edge = JSON.stringify([row.parent,row.id]);
      const n = counts.get(edge) ?? 0;
      counts.set(edge, n + 1);
      return { ...row, key: edge + n };
    });
  });

  function toggle(set: Set<string>, id: string) {
    const next = new Set(set);
    if (!next.delete(id)) next.add(id);
    return next;
  }

  let filterGame = $state("");
  let filterLoader = $state("");
  let stable = $state(false);
  const games = $derived([...new Set(activeFiles.flatMap(file => file.gameVersions))]);
  const loaders = $derived([...new Set(activeFiles.flatMap(file => file.loaders))]);
  const shown = $derived(activeFiles.filter(file =>
    (!stable || file.versionType === "release") &&
    (!filterGame || file.gameVersions.includes(filterGame)) &&
    (!filterLoader || file.loaders.includes(filterLoader))
  ).sort((a,b) => Number(allowed(b)) - Number(allowed(a))));
  function focusNode(id: string) {
    focus = id;
    filterGame = filterLoader = "";
    stable = false;
  }
  function allowed(file: MrVersion) {
    const game = current === root ? target?.gameVersion : plan.game;
    const kind = current === root ? loader : plan.loader;
    return (!pin || pin === file.id) && compatible(file, game ?? "", kind ?? "");
  }
  function select(file?: MrVersion) {
    const next = new Map(choices);
    if (file) {
      next.set(current, file.id);
      if (current !== root && !plan.rows.some(row => row.id === current && row.included)) {
        extras = new Set(extras).add(current);
      }
    } else next.delete(current);
    choices = next;
  }

  function submit(onlyRoot: boolean, button: HTMLButtonElement) {
    if (!rootFile || !gameDir || scanning) return;
    if (!onlyRoot && !ready) return;
    const queued = new Set(submitted);
    for (const [id, file] of remaining) {
      if (onlyRoot && id !== root) continue;
      queue(file, destination, id !== root);
      queued.add(file.id);
    }
    if (queued.size > submitted.size) launchInstallFlight(button.getBoundingClientRect());
    submitted = queued;
  }
</script>

<section class="column tree" aria-label="模组与前置">
  {#if project}
    <header>
      <ProjectIcon {project} size={36}/>
      <button class="identity root-link" title="选择主模组版本" onclick={() => focusNode(root)}>
        <strong title={name(root)}>{name(root)}</strong>
        <small>{project.author} · {source === "curseforge" ? "CurseForge" : "Modrinth"}</small>
      </button>
      <button onclick={favorite} title="收藏主模组" aria-label="收藏主模组">☆</button>
    </header>
    <div class="scroll">
      <details>
        <summary>项目介绍</summary>
        <p>{translation || project.description}</p>
        <button onclick={homepage}>项目主页</button>
        <button onclick={copy}>复制链接</button>
        {#if wiki}<button onclick={() => api.openUrl(wiki!)}>MC 百科</button>{/if}
      </details>
      {#each visibleRows as row (row.key)}
        {@const file = plan.files.get(row.id)}
        {@const problem = plan.problems.get(row.id)}
        <div animate:flip={{duration: () => motionEnabled() && visibleRows.length < 120 ? 165 : 0}} class="node" class:active={row.id === current} style:padding-left={6 + Math.min(6,row.depth)*12+"px"}>
          {#if row.expandable}
            <button class="fold" aria-label={"展开或折叠 "+name(row.id)} aria-expanded={!folded.has(row.id)}
              onclick={() => folded = toggle(folded,row.id)}><span aria-hidden="true">▸</span></button>
          {:else}<span class="twig">{row.depth ? "└" : "•"}</span>{/if}
          {#if row.optional}
            <input type="checkbox" aria-label={"包含可选前置 "+name(row.id)} checked={extras.has(row.id)}
              onchange={() => extras = toggle(extras,row.id)}/>
          {/if}
          <button class="pick" aria-pressed={current === row.id} onclick={() => focusNode(row.id)}>
            <strong title={name(row.id)}>{name(row.id)}</strong>
            <small class:problem={!!problem} title={problem}>
              {row.depth === 0 ? "主模组" : row.cycle ? "循环引用" : row.shared ? "共享前置" : row.optional ? "可选" : "必需"}
              · {problem || (file ? file.versionNumber : row.included ? "读取中…" : "未选")}
              {plan.present.has(row.id) ? " · 已安装" : file && submitted.has(file.id) ? " · 已提交" : choices.has(row.id) ? " · 手选" : ""}
            </small>
          </button>
        </div>
      {/each}
      {#if !loading && rootFile && plan.rows.length === 1 && !plan.problems.size}
        <p class="empty">此版本未声明需要下载的前置</p>
      {/if}
      {#if scanFailed}<p>无法核对已安装文件，请检查目标目录。</p>{/if}
    </div>
  {:else}
    <header><strong>模组与前置</strong></header>
    <p class="empty">从左侧选择模组，查看依赖树</p>
  {/if}
</section>

<section class="column versions" aria-label="版本选择">
  <header>
    <div class="identity">
      <strong title={name(current)}>{project ? name(current) : "版本选择"}</strong>
      {#if project}<small>{current === root ? "主模组" : "前置模组"} · {plan.game || "全部版本"} {loaderName(plan.loader)}</small>{/if}
    </div>
    {#if choices.has(current)}<button onclick={() => select()}>恢复推荐</button>{/if}
  </header>
  {#if !project}
    <p class="empty">在这里选择主模组或前置的版本</p>
  {:else if loading || (current !== root && !catalogs.has(current))}
    <p class="empty">正在获取版本…</p>
  {:else}
    <div class="filters">
      <select bind:value={filterGame} aria-label="筛选游戏版本">
        <option value="">游戏版本</option>
        {#each games as game}<option value={game}>{game}</option>{/each}
      </select>
      <select bind:value={filterLoader} aria-label="筛选加载器">
        <option value="">加载器</option>
        {#each loaders as kind}<option value={kind}>{loaderName(kind)}</option>{/each}
      </select>
      <label><input type="checkbox" bind:checked={stable}/>正式版</label>
    </div>
    {#if currentProblem}
      <p class="problem">{currentProblem}
        {#if !activeFiles.length}
          <button onclick={() => current === root ? retry() : loadFileList(current)}>重试</button>
        {/if}
      </p>
    {/if}
    {#key current}
      <div class="scroll">
        {#each shown as file (file.id)}
          {@const valid = allowed(file)}
          <button class="file" class:active={activeFile?.id === file.id} disabled={!valid}
            aria-pressed={activeFile?.id === file.id} title={file.fileName} onclick={() => select(file)}>
            <span class="line">
              <strong>{file.versionNumber || file.name}</strong>
              <em>{!valid ? "不兼容" : activeFile?.id === file.id ? choices.has(current) ? "已选" : "推荐 ✓" : recommended?.id === file.id ? "推荐" : ""}</em>
            </span>
            <small>{file.gameVersions.slice(0,3).join(" / ")} {file.loaders.map(loaderName).join(" / ")}</small>
            <small>{file.versionType === "release" ? "正式版" : file.versionType} · {file.datePublished.slice(0,10)} · {sizeText(file.fileSize)}</small>
          </button>
        {:else}
          {#if activeFiles.length}<p class="empty">没有符合筛选条件的版本</p>{/if}
        {/each}
      </div>
    {/key}
  {/if}
</section>

<footer>
  <div class="destination" title={destination}>
    <strong>{target?.id || "下载文件夹"}</strong>
    <small>{project ? scanning ? "检查已安装文件…" : plan.pending.length ? "解析前置中…" :
      plan.problems.size ? plan.problems.size+" 项待处理" :
      allQueued ? "已提交，可在下载任务中查看" : remaining.length+" 个文件 · "+sizeText(total) : "未选择模组"}</small>
  </div>
  <button class="btn" disabled={!rootFile || !gameDir || scanning || plan.present.has(root) || submitted.has(rootFile.id)} onclick={event => submit(true, event.currentTarget)}>仅下载本体</button>
  <button class="btn primary" disabled={!ready || !remaining.length} onclick={event => submit(false, event.currentTarget)}>
    {allQueued ? "已提交" : target ? "全部安装" : "全部下载"}
  </button>
</footer>

<style>
  .column { display:flex; flex-direction:column; min-width:0; min-height:0; background:var(--surface); border:1px solid var(--border); border-radius:14px; overflow:hidden; }
  header,footer,.line,.node,.filters { display:flex; align-items:center; gap:8px; }
  header { min-height:60px; padding:10px 12px; border-bottom:1px solid var(--border); }
  header button,details button,.problem button { color:var(--accent); white-space:nowrap; font-size:12px; }
  .tree header button:not(.root-link) { font-size:22px; }
  .tree .root-link { text-align:left; font-size:14px; padding:0; color:var(--text); }
  .tree .root-link:hover { color:var(--accent); }
  .identity,.destination,.pick { flex:1; min-width:0; }
  .scroll { overflow:auto; min-height:0; flex:1; padding:6px; }
  details { padding:7px 8px 10px; color:var(--text-2); font-size:13px; }
  summary { cursor:pointer; }
  .empty { margin:auto; text-align:center; color:var(--text-3); }
  p { padding:8px; margin:0; font-size:13px; overflow-wrap:anywhere; }
  strong,small { display:block; white-space:nowrap; text-overflow:ellipsis; overflow:hidden; }
  small { color:var(--text-2); margin-top:4px; font-size:12px; }
  .node,.file { border-radius:9px; text-align:left; margin-bottom:3px; }
  @keyframes reveal {
    from { opacity:0; translate:6px 0; }
  }
  @keyframes confirm {
    from { opacity:.4; transform:scale(.9); }
  }
  .node,.file {
    transition:background-color var(--ui-fast), box-shadow var(--ui-fast);
  }
  .node { gap:2px; }
  .node:nth-child(-n+24),.versions .scroll,.problem,details[open] p {
    animation:reveal var(--ui-enter) var(--ui-ease);
  }
  .file.active em { animation:confirm var(--ui-enter) var(--ui-ease); }
  .fold span { display:inline-block; transition:transform var(--ui-fast) var(--ui-ease); }
  .fold[aria-expanded="true"] span { transform:rotate(90deg); }
  .pick,.file { text-align:left; padding:10px 8px; font-size:13px; }
  .fold,.twig { flex:none; width:18px; padding:0; color:var(--text-3); text-align:center; }
  .fold { color:var(--text); height:34px; }
  .file { width:100%; }
  .node:hover,.file:hover:not(:disabled) { background:var(--surface-hover); }
  .active { background:color-mix(in srgb,var(--accent) 16%,transparent); box-shadow:inset 3px 0 var(--accent); }
  .active strong,em { color:var(--accent); }
  .problem { color:var(--warn-text); }
  .filters { padding:8px; gap:5px; font-size:12px; }
  select { flex:1; min-width:0; background:var(--surface); border:1px solid var(--border); color:inherit; border-radius:7px; padding:6px 2px; }
  option { background:var(--panel-solid); }
  input { accent-color:var(--accent); vertical-align:middle; }
  .file:disabled { opacity:.48; cursor:default; }
  .line { justify-content:space-between; }
  em { font-style:normal; font-size:12px; flex:none; }
  footer { grid-column:1/-1; border-top:1px solid var(--border); padding-top:9px; }
  .destination { display:flex; gap:14px; align-items:baseline; }
  .destination small { flex:none; }
</style>
