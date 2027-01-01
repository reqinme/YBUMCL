<script lang="ts">
  import Segmented from "$lib/components/Segmented.svelte";
  import Dropdown from "$lib/components/Dropdown.svelte";
  import BackButton from "$lib/components/BackButton.svelte";
  // 日志页：启动器日志（launcher.log）与游戏日志（versions/<id>/logs/latest.log）。
  // 只做只读展示：搜索、按级别过滤、自动贴底、换行开关。
  import { untrack } from "svelte";
  import { currentId } from "$lib/current-version.svelte";
  import { page } from "$app/state";
  import { api, type VersionView } from "$lib/api";
  import { announce } from "$lib/tasks.svelte";
  import { showError } from "$lib/dialogs.svelte";

  type Tab = "launcher" | "game";
  type Level = "all" | "warn" | "error";

  // 错误弹窗的「打开日志」会带 ?tab=game 跳过来，默认看启动器日志。
  import { orbit, menu, lastSection } from "$lib/orbit.svelte";

  $effect(() => menu<Tab>([{id:"launcher",label:"启动器日志"},{id:"game",label:"游戏日志"}],tab,switchTab,"logs"));
  let tab = $state<Tab>("launcher");
  let versions = $state<VersionView[]>([]);
  let launcherPath = $state("");
  let versionId = $state("");
  let missing = $state("");
  const gameDir = $derived(versions.find(v => v.id === versionId)?.gameDirectory ?? "");
  const path = $derived(tab === "launcher" ? launcherPath : gameDir
    ? gameDir.replaceAll("/", "\\").replace(/\\+$/, "") + "\\logs\\latest.log" : "");
  let request = 0;
  let text = $state("");
  let loading = $state(false);

  let query = $state("");
  let level = $state<Level>("all");
  let wrap = $state(true);
  let follow = $state(!orbit.enabled);

  let box: HTMLDivElement | undefined = $state();

  const lines = $derived(text ? text.split("\n") : []);

  function levelOf(line: string): "error" | "warn" | "info" {
    if (/\b(ERROR|SEVERE|FATAL)\b|Exception|Error:/i.test(line)) return "error";
    if (/\bWARN(ING)?\b/i.test(line)) return "warn";
    return "info";
  }

  const filtered = $derived.by(() => {
    const q = query.trim().toLowerCase();
    return lines.filter((line) => {
      if (!line) return false;
      if (q && !line.toLowerCase().includes(q)) return false;
      if (level === "all") return true;
      const kind = levelOf(line);
      return level === "error" ? kind === "error" : kind !== "info";
    });
  });

  const counts = $derived({
    total: lines.filter((line) => line.length > 0).length,
    shown: filtered.length,
    errors: lines.filter((line) => line && levelOf(line) === "error").length,
  });

  // 同一路由也可能收到新的「打开日志」。点击页内标签时保留手动选择的实例。
  $effect(() => {
    const params = page.url.searchParams;
    const wanted = params.get("tab") ?? lastSection("logs");
    const target = params.get("version");
    untrack(() => {
      tab = wanted === "game" ? "game" : "launcher";
      versionId = target ?? "";
      void load(true);
    });
    return () => { request++; };
  });

  async function load(reset = false) {
    const seq = ++request;
    const source = tab;
    loading = true;
    missing = "";
    if (reset) {
      text = "";
      if (box) box.scrollTop = 0;
    }
    try {
      let content: string;
      if (source === "launcher") {
        const [file, log] = await Promise.all([api.launcherLogPath(), api.readLauncherLog(3000)]);
        if (seq !== request) return;
        launcherPath = file;
        content = log;
      } else {
        if (!versions.length || !versionId || !gameDir) {
          const [list, root] = await Promise.all([api.listVersions(), api.defaultGameDir()]);
          if (seq !== request) return;
          versions = list;
          // 仅读取选择，查看日志不能改动主页的当前实例。
          if (!versionId) versionId = list.find(v => v.id === currentId(root))?.id
            ?? list.find(v => v.supported)?.id ?? list[0]?.id ?? "";
        }
        if (!gameDir) {
          missing = versionId ? "当前游戏文件夹没有这个实例，请重新选择。" : "还没有可查看日志的实例。";
          text = "";
          return;
        }
        content = await api.readGameLog(gameDir, 3000);
      }
      if (seq !== request) return;
      text = content;
      if (follow) scrollToBottom(seq);
    } catch (e) {
      if (seq !== request) return;
      showError("读取日志失败", "请展开「详细信息」查看日志路径和具体原因。", String(e));
      text = "";
    } finally {
      if (seq === request) loading = false;
    }
  }

  function scrollToBottom(seq: number) {
    requestAnimationFrame(() => {
      if (seq === request && follow && box) box.scrollTop = box.scrollHeight;
    });
  }

  async function copyAll() {
    try {
      await navigator.clipboard.writeText(filtered.join("\n"));
      announce("日志已复制");
    } catch (e) {
      showError("复制失败", "系统剪贴板没有接受这次写入。", String(e));
    }
  }

  function switchTab(next: Tab) {
    if (tab === next) return;
    tab = next;
    void load(true);
  }
</script>

<section class="logs">
  <header class="head">
    <BackButton />
    {#if orbit.enabled}<h1>{tab === "game" ? "游戏日志" : "启动器日志"}</h1>{/if}
    {#if !orbit.enabled}<div class="tabs">
      <button class="tab" class:active={tab === "launcher"} onclick={() => switchTab("launcher")}>
        启动器日志
      </button>
      <button class="tab" class:active={tab === "game"} onclick={() => switchTab("game")}>
        游戏日志
      </button>
    </div>{/if}
    <div class="actions">
      {#if tab === "game" && versions.length}
        <Dropdown
          bind:value={versionId}
          label="选择版本"
          onchange={() => load(true)}
          options={versions.map((version) => ({
            value: version.id,
            label: version.id,
            hint: version.kind
          }))}
        />
      {/if}
      <div class="head-actions">
        <button class="btn sm" onclick={() => load()} disabled={loading} aria-busy={loading}>{loading && !orbit.enabled ? "读取中…" : "刷新"}</button>
        <button class="btn sm" onclick={copyAll} disabled={!filtered.length}>复制</button>
      </div>
    </div>
  </header>

  <div class="toolbar">
    <input class="search" bind:value={query} placeholder="搜索关键字…" spellcheck="false" />
    <Segmented
      bind:value={level}
      ariaLabel="日志级别"
      options={[
        { value: "all", label: "全部" },
        { value: "warn", label: "警告+" },
        { value: "error", label: "仅错误" }
      ]}
    />
    <label class="check"><input type="checkbox" bind:checked={wrap} />换行</label>
    <label class="check"><input type="checkbox" checked={follow} onchange={(event) => { follow = event.currentTarget.checked; if (follow) scrollToBottom(request); }} />贴底</label>
  </div>

  <div class="meta">
    {#if path}<p class="path" title={path}>{path}</p>{/if}
    <span class="stats">
      共 {counts.total} 行{#if counts.shown !== counts.total}· 显示 {counts.shown}{/if}{#if counts.errors}· <b
          class="err-count">{counts.errors} 处错误</b
        >{/if}
    </span>
  </div>


  <div class="box" class:nowrap={!wrap} bind:this={box}>
    {#if !filtered.length && !loading}
      <p class="empty">{missing || (counts.total ? "没有匹配的日志行" : tab === "game" ? "该实例还没有游戏日志，启动游戏后再来查看。" : "启动器日志为空。")}</p>
    {/if}
    {#each filtered as line, index (index)}
      <p class="line {levelOf(line)}">
        {#if line.startsWith("[")}
          {@const close = line.indexOf("]")}
          <span class="stamp">{line.slice(0, close + 1)}</span>
          <span class="rest">{line.slice(close + 1)}</span>
        {:else}
          {line}
        {/if}
      </p>
    {/each}
  </div>
</section>

<style>
  .head-actions { display:contents; }
  :global(.orbit) .logs .actions :global(.dropdown) { flex:1; max-width:none; }

  .actions :global(.dropdown) { max-width:clamp(180px,32vw,460px); }
  .actions .btn { flex-shrink:0; }
  :global(.orbit) .logs { gap:6px; }
  :global(.orbit) .logs .search { width:0; flex:1; min-width:90px; }
  :global(.orbit) .logs .toolbar { gap:6px 10px; }
  :global(.orbit) .logs .stats { max-width:62%; overflow:hidden; white-space:nowrap; text-overflow:ellipsis; }
  :global(.orbit) .logs .box { padding:0 2px; }
  :global(.orbit) .logs .actions :global(.trigger) { padding:6px 10px; font-size:13px; }
  :global(.orbit) .logs .path { direction:rtl; text-align:left; }
  .logs {
    display: flex;
    flex-direction: column;
    gap: 10px;
    height: 100%;
    min-height: 0;
  }
  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
  }
  .tabs {
    display: inline-flex;
    gap: 4px;
    padding: 3px;
    border-radius: 10px;
    background: var(--tint-2);
  }
  .tab {
    padding: 6px 14px;
    border-radius: 8px;
    font-size: 13px;
    color: var(--text-dim);
    border: none;
    background: none;
    cursor: pointer;
  }
  .tab.active {
    background: rgba(168, 204, 132, 0.18);
    color: var(--text);
  }
  .actions {
    min-width:0;
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .btn.sm {
    padding: 6px 12px;
    font-size: 12px;
  }

  .toolbar {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
    font-size: 12px;
    color: var(--text-dim);
  }
  .search {
    width: 200px;
    padding: 6px 10px;
    font-size: 12px;
    border-radius: 8px;
    border: 1px solid var(--border);
    background: var(--log-bg, rgba(8, 11, 16, 0.5));
    color: var(--text);
  }
  .search:focus {
    outline: none;
    border-color: rgba(168, 204, 132, 0.5);
  }
  .check {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    cursor: pointer;
    user-select: none;
  }
  .check input {
    accent-color: #8fbf63;
  }
  .meta { display:flex; gap:10px; align-items:center; color:var(--text-dim); font-size:12px; }
  .stats {
    flex-shrink:0;
    margin-left: auto;
    font-variant-numeric: tabular-nums;
  }
  .err-count {
    color: var(--danger-text);
    font-weight: 600;
  }

  .path {
    margin: 0;
    font-size: 11.5px;
    color: var(--text-dim);
    font-family: ui-monospace, "Cascadia Mono", Consolas, monospace;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    -webkit-user-select: text;
    user-select: text;
  }
  .error {
    margin: 0;
    color: var(--danger-text);
    font-size: 12px;
  }

  .box {
    flex: 1;
    min-height: 0;
    overflow: auto;
    padding: 10px 12px;
    border-radius: var(--radius-md);
    background: var(--log-bg-strong, rgba(5, 8, 12, 0.72));
    border: 1px solid var(--tint-2);
    font-family: ui-monospace, "Cascadia Mono", Consolas, monospace;
    font-size: 13px;
    line-height: 1.6;
    -webkit-user-select: text;
    user-select: text;
  }
  .box.nowrap {
    white-space: nowrap;
  }
  .line {
    margin: 0;
    color: var(--text);
    padding: 1px 6px;
    border-radius: 4px;
    white-space: inherit;
    overflow-wrap: anywhere;
  }
  .line:hover {
    background: var(--tint-1);
  }
  .line.warn {
    color: var(--warn-text);
  }
  .line.error {
    color: var(--danger-text);
    background: rgba(200, 70, 55, 0.1);
  }
  .stamp {
    color: var(--text-dim);
    margin-right: 6px;
  }
  .empty {
    margin: 6px 4px;
    color: var(--text-dim);
  }
</style>
