<script lang="ts">
  import { onMount } from "svelte";
  import { goto } from "$app/navigation";
  import { announce } from "$lib/tasks.svelte";
  import { showError } from "$lib/dialogs.svelte";
  import { api, type Settings, type VersionView } from "$lib/api";
  import { startVersion } from "$lib/launch";
  import { isLaunching } from "$lib/launch-pending.svelte";
  import { orbit } from "$lib/orbit.svelte";
  import OrbitHome from "$lib/components/OrbitHome.svelte";
  import { glassLight } from "$lib/glass-light";
  import LaunchFill from "$lib/components/LaunchFill.svelte";
  import { resolveIconUrl } from "$lib/version-icon";
  import { currentId, pickCurrent, setCurrentVersion } from "$lib/current-version.svelte";
  import { absorbCategories, isStarred } from "$lib/starred.svelte";
  import { folderState, loadFolders } from "$lib/game-folders.svelte";
  import { absorbOrder, orderFor } from "$lib/view-order.svelte";
  import { sortVersions } from "$lib/version-sort";
  import { onVersionsChanged } from "$lib/api";

  let versions = $state<VersionView[]>([]);
  /// 当前游戏目录，星标按目录分开记。
  let gameDir = $state("");
  let settings = $state<Settings | null>(null);
  let failed = $state(false);
  let running = $state<string[]>([]);
  let open = $state(false);
  let ready = $state(false);
  let popup = $state<HTMLElement>();
  let trigger = $state<HTMLButtonElement>();
  let revision = 0;
  function choose(id: string) {
    setCurrentVersion(gameDir,id);
    open = false;
    trigger?.focus();
  }
  async function refreshRuns() {
    running = (await api.listRuns().catch(() => [])).map(run => run.versionId);
  }
  let busy = $state(false);
  /// 实例自己的图标（`versions/<id>/icon.png` 或 PCL 设过的），没有就按状态用内置方块图。
  let icons = $state<Record<string, string>>({});

  const shown = $derived(
    sortVersions(versions, orderFor(gameDir), (id) => isStarred(gameDir, id))
  );
  const selected = $derived(gameDir === folderState.active ? shown.find(v => v.id === currentId(gameDir)) ?? null : null);
  const quick = $derived.by(() => {
    const ordered = sortVersions(versions,"recent",id => isStarred(gameDir,id));
    const pinned = ordered.filter(v => isStarred(gameDir,v.id));
    const recent = ordered.filter(v => !isStarred(gameDir,v.id)).slice(0,6);
    const list = [...pinned,...recent];
    if (selected && !list.includes(selected)) list.push(selected);
    return list;
  });
  const memory = $derived(selected?.maxMemoryMb || settings?.memoryMb || 0);
  async function loadVersions(): Promise<void> {
    const dir = folderState.active;
    const request = ++revision;
    failed = false;
    try {
      const [list, cats] = await Promise.all([api.listVersions(), api.listCategories()]);
      if (request !== revision || dir !== folderState.active) return;
      if (dir !== gameDir) icons = {};
      versions = list;
      gameDir = dir;
      absorbCategories(gameDir, cats.tags);
      absorbOrder(gameDir, cats.order);
      pickCurrent(gameDir,
        sortVersions(list, orderFor(gameDir), (id) => isStarred(gameDir, id))
      );
      ready = true;
      void loadIcons(list, request);
    } catch (e) {
      if (request !== revision) return;
      failed = true;
      showError("读取版本列表失败", "主页没拿到版本清单。", String(e));
    }
  }

  let unlisten: (() => void) | null = null;

  onMount(() => {
    let alive = true;
    void refreshRuns();
    const timer = setInterval(refreshRuns, 3000);
    void api.loadSettings().then(s => settings = s).catch(() => {});
    void loadFolders().then(async () => {
      if (!alive) return;
      const stop = await onVersionsChanged(event => {
        if (event.gameDir === folderState.active) void loadVersions();
      });
      if (!alive) return stop();
      unlisten = stop;
    });
    return () => { alive = false; revision++; clearInterval(timer); unlisten?.(); };
  });

  $effect(() => {
    const dir = folderState.active;
    if (dir && dir !== gameDir) {
      open = false;
      ready = false;
      void loadVersions();
    } else if (!dir && !folderState.loading) ready = true;
  });

  async function loadIcons(list: VersionView[], request: number): Promise<void> {
    const found: Record<string, string> = {};
    await Promise.all(
      list.map(async (version) => {
        const url = await api.versionIcon(version.id).catch(() => null);
        if (url) found[version.id] = url;
      })
    );
    if (revision === request) icons = found;
  }

  async function launch() {
    if (!selected?.supported || busy) return;
    if (running.includes(selected.id)) announce("该版本已在运行，再开一份会共用存档和日志");
    busy = true;
    try {
      await startVersion(selected);
    } catch (e) {
      showError("启动失败", "游戏没有起来，看日志里的最后几行。", String(e), "game", selected ?? undefined);
    } finally {
      busy = false;
    }
  }
</script>

<svelte:window onpointerdown={e => {
  if (open && !popup?.contains(e.target as Node)) open = false;
}} onkeydown={e => {
  if (open && e.key === "Escape") { open = false; trigger?.focus(); }
}} />
{#if orbit.enabled}
  <OrbitHome {shown} {selected} {busy} {launch} {memory} {icons} {ready} failed={failed || !!folderState.error} pick={choose} />
{:else}
<div class="home">
  <section class="stage">
    <div class="dock page-entry">
      {#if selected}
      <div class="dock-info" bind:this={popup} onfocusout={e => {
        if (e.relatedTarget && !popup?.contains(e.relatedTarget as Node)) open = false;
      }}>
        <button class="switch" bind:this={trigger} aria-expanded={open} onclick={() => open = !open} title={`切换版本 · ${selected.id}`}>
          {#key selected.id}<strong>{selected.id}</strong>{/key}
          <svg class:open width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
            <path d="m4 11 5-5 5 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
        </button>
        {#if open}
          <div class="rail">
            <div class="rail-head"><span class="rail-title">快速切换</span><button class="new" onclick={() => goto("/versions")}>全部版本 →</button></div>
            <div class="rail-list">
              {#each quick as v (v.id)}
                <button class="item" title={v.id} class:active={v.id === selected.id} aria-pressed={v.id === selected.id} onclick={() => choose(v.id)}>
                  <img class="mark" src={resolveIconUrl(icons[v.id] ?? v.icon ?? null,v.channel,v.loaders)} alt="" />
                  <span class="meta"><strong>{v.id}</strong><small>{v.supported ? v.kind : "不可启动"}</small></span>
                  <small>{isStarred(gameDir,v.id) ? "★ 置顶" : v.lastStarted ? "最近启动" : ""}</small>
                </button>
              {/each}
            </div>
          </div>
        {/if}
        <p class="sub">
          <span class="tag">{selected.gameVersion} {selected.loaders.join(" / ") || selected.kind}</span>
          <span>{memory} MB</span><span>{selected.isolated ? "独立目录" : "共享目录"}</span>
          {#if running.includes(selected.id)}<span class="live">● 运行中</span>{/if}
        </p>
        {#if !selected.supported}<p class="reason">{selected.reason || "缺少必要文件，无法启动"}</p>{/if}
      </div>
      <div class="dock-actions">
        <button
          class="btn"
          disabled={!selected}
          onclick={() => selected && goto(`/versions/${encodeURIComponent(selected.id)}`)}
        >
          版本设置
        </button>
        <button
          class="btn primary launch-surface glass-light" use:glassLight
          disabled={!selected.supported || busy || (selected ? isLaunching(selected.id) : false)}
          onclick={launch}
        >
          <LaunchFill id={selected.id} />
          <svg width="15" height="16" viewBox="0 0 16 16" aria-hidden="true">
            <path d="M3 2.8a1.2 1.2 0 0 1 1.8-1l9 5.2a1.2 1.2 0 0 1 0 2l-9 5.2a1.2 1.2 0 0 1-1.8-1Z" fill="currentColor"/>
          </svg>
          {#key isLaunching(selected.id)}
            <span>{isLaunching(selected.id) ? "启动中…" : "启动游戏"}</span>
          {/key}
        </button>
      </div>
      {:else if failed || folderState.error}
        <button class="btn" onclick={() => folderState.error ? loadFolders() : loadVersions()}>读取失败，重新加载</button>
      {:else if ready}
        <strong>当前目录还没有游戏版本</strong>
        <div class="dock-actions">
          <button class="btn" onclick={() => goto("/versions")}>管理目录</button>
          <button class="btn primary launch-surface glass-light" use:glassLight onclick={() => goto("/downloads")}>下载游戏</button>
        </div>
      {:else}<span>正在读取版本…</span>{/if}
    </div>
  </section>
</div>

{/if}
<style>
  .btn.primary {
    position: relative;
    overflow: hidden;
  }
  .btn.primary > span {
    position: relative;
  }

  .dock-actions .btn {
    justify-content:center;
    min-height:42px;
    border-radius:999px;
    font-size:14px;
    padding:0 18px;
  }
  .dock-actions .btn.primary {
    min-width:148px;
    font-size:16px;
    font-weight:700;
    transform:none;
  }
  .dock-actions .btn.primary:enabled {
    background-color:var(--yb-green);
    border-color:rgb(255 255 255 / .18);
  }
  .dock-actions .btn.primary:enabled:hover { background-color:var(--yb-green-bright); }
  .launch-surface > span { animation: title-in var(--ui-fast) var(--ui-ease); }
  .launch-surface > svg { position:relative; }

  .home {
    position: relative;
    width: 100%;
    height: 100%;
    box-sizing: border-box;
  }
  .switch { display:flex; align-items:center; gap:9px; padding:0; color:var(--text); margin-left:auto; }
  .switch { max-width:100%; }
  .switch svg { flex:none; color:var(--accent); transition:rotate var(--ui-enter) var(--ui-ease); }
  .switch svg.open { rotate:180deg; }
  .switch:focus-visible { outline:2px solid var(--accent); outline-offset:4px; }
  .switch strong { white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .switch:hover,.new,.live,.item>small { color:var(--accent); }
  .reason { margin:6px 0 0; font-size:12px; color:var(--warn-text); }
  .item .meta { flex:1; gap:4px; }
  .item>small { flex:none; font-size:11px; }
  :global(html:not([data-fx="static"])) .rail {
    background: color-mix(in srgb, var(--panel-solid) 90%, transparent);
    backdrop-filter: var(--glass-10);
  }
  .rail {
    position:absolute; bottom:calc(100% + 10px); right:0; z-index:4;
    width:min(344px,75vw); max-height: min(364px, calc(100vh - 328px));
    animation:title-in var(--ui-enter) var(--ui-ease);
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 10px;
    border-radius: var(--radius-lg);
    background: var(--panel-solid);
    border: 1px solid var(--line-soft);
    box-shadow: var(--shadow-panel), inset 0 1px var(--glint);

    overflow: hidden;
  }
  .rail-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 2px 2px;
    min-height: 24px;
  }
  .rail-title {
    font-size: 12px;
    color: var(--text-dim);
    letter-spacing: 0.08em;
  }

  .rail-list {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
    overflow-y: auto;
    padding-right: 2px;
  }
  .item {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px;
    border-radius: var(--radius-sm);
    text-align: left;
    color: var(--text-2);
    min-width: 0;
    transition:background-color var(--ui-fast), color var(--ui-fast);
  }
  .item:hover {
    background: var(--tint-2);
    color: var(--text);
  }
  .item.active {
    background: rgba(168, 204, 132, 0.16);
    color: var(--text);
  }
  .mark {
    flex: none;
    width: 26px;
    height: 26px;
    border-radius: 8px;
    object-fit: contain;
    background: rgba(0, 0, 0, 0.22);
  }
  /* 选中态交给行背景，图标保持原色，只加一圈绿边。 */
  .item.active .mark {
    box-shadow: 0 0 0 1px rgba(168, 204, 132, 0.65);
  }
  .meta {
    display: flex;
    flex-direction: column;
    line-height: 1.2;
    min-width: 0;
  }
  .meta strong {
    font-size: 13px;
    font-weight: 560;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .meta small {
    font-size: 11px;
    color: var(--text-dim);
  }
  .new {
    flex: none;
    font-size: 13px;
  }

  /* 舞台：上半截留给壁纸，版本信息与按钮都沉到底部 */
  .stage {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    justify-content: flex-end;
    width: 100%;
    height: 100%;
    box-sizing: border-box;
    min-width: 0;
    padding: 0 clamp(18px, 3vw, 44px) clamp(18px, 4vh, 42px) 16px;
  }
  .dock {
    position:relative;
    isolation:isolate;
    max-width:min(100%, 480px);
    min-width:min(100%, 316px);
    transform-origin:bottom right;
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 18px;
    padding: 18px 20px 20px;
    border-radius: 22px;
    border: 1px solid var(--line);
    box-shadow: inset 0 1px var(--glint), var(--shadow-panel);
  }
  /* 毛玻璃留在独立底层，让上方菜单可以直接采样壁纸。 */
  .dock::before {
    content:"";
    position:absolute;
    inset:0;
    border-radius:21px;
    pointer-events:none;
    z-index:-1;
    background: linear-gradient(155deg, #ffffff10, transparent 58%), rgb(13 20 26 / .66);
    backdrop-filter: var(--glass-18-soft);
  }
  :global(html[data-fx="static"]) .dock::before { background:var(--panel-solid); }
  .tag {
    font-size:12px;
    color:var(--accent);
    background:color-mix(in srgb,var(--accent) 12%,transparent);
    border-radius:999px;
    padding:3px 9px;
    max-width:100%;
    overflow:hidden;
    text-overflow:ellipsis;
    white-space:nowrap;
  }
  .dock-info {
    max-width:100%;
    min-width: 0;
    text-align: right;
  }
  @keyframes title-in {
    from { opacity:0; transform:translateY(5px); }
  }
  .switch strong {
    animation:title-in var(--ui-enter) var(--ui-ease);
    margin: 0;
    font-size: 26px;
    font-weight: 650;
    letter-spacing: 0.01em;
    text-shadow: 0 2px 12px var(--wall-shadow, rgba(0, 0, 0, 0.5));
  }
  .sub {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 10px;
    margin: 9px 0 0;
    color: var(--text-2);
    font-size: 13px;
  }
  .dock-actions {
    display: flex;
    justify-content: flex-end;
    gap: 10px;
  }
  .dock-actions .btn:not(.primary) { min-width:110px; }
  @media (max-height: 570px) {
    .stage { padding-bottom:12px; }
    .dock { padding:12px 16px; gap:12px; }
    .rail { max-height:calc(100vh - 310px); }
  }
</style>
