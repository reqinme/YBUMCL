<script lang="ts">
  import "$lib/styles/theme.css";
  import "$lib/styles/liquid.css";
  import "$lib/styles/orbit-rows.css";
  import { onMount } from "svelte";
  import { startPrefetch } from "$lib/detect";
  import { api } from "$lib/api";
  import { applyOrbitColors, colorsFor, readAppearance } from "$lib/orbit-theme";
  import { setBallColor } from "$lib/install-flight.svelte";
  import { applyEffects, applyPageTransition, prepareEntry, motionEnabled } from "$lib/fx";
  import { onNavigate } from "$app/navigation";
  import { getCurrentWindow } from "@tauri-apps/api/window";
  import ConfirmDialog from "$lib/components/ConfirmDialog.svelte";
  import { setTaskProgress, tasks, activeCount, announce } from "$lib/tasks.svelte";
  import { watchPackProgress } from "$lib/pack-live";
  import { listen } from "@tauri-apps/api/event";
  import { page } from "$app/state";
  import { overlays } from "$lib/page-history.svelte";
  import { orbit, setOrbitShape } from "$lib/orbit.svelte";
  import { resizeOrbit } from "$lib/orbit-size";
  import { orbitScroll } from "$lib/orbit-scroll";
  import OrbitPanel from "$lib/components/OrbitPanel.svelte";
  import LiquidLayer from "$lib/components/LiquidLayer.svelte";
  import wallpaper from "$lib/assets/background.jpg";
  import { liquid, glassDefaults, currentTheme, syncDesktopReady } from "$lib/liquid.svelte";
  import { playerPrefs } from "$lib/settings-live.svelte";
  import TitleBar from "$lib/components/TitleBar.svelte";
  import NavBar from "$lib/components/NavBar.svelte";
  import Splash from "$lib/components/Splash.svelte";
  import Toast from "$lib/components/Toast.svelte";
  import InstallFlight from "$lib/components/InstallFlight.svelte";

  let { children } = $props();
  let ready = $state(false);
  let resizing = Promise.resolve();
  $effect(() => {
    if (!ready) return;
    const percent = orbit.enabled ? orbit.appearance.scalePercent : null;
    resizing = resizing.then(() => resizeOrbit(percent)).catch(error => {
      announce(`调整环形界面大小失败：${String(error)}`);
    });
  });
  let glassImage = $state.raw<HTMLImageElement>();
  let classicSplash = $state(false);
  onNavigate(({ from, to }) => {
    if (!from || !to) return;
    classicSplash = false;
    prepareEntry(from.url.pathname, to.url.pathname);
  });
  $effect(() => {
    if (!orbit.enabled) return;
    classicSplash = false;
    return () => setOrbitShape([]);
  });

  $effect(() => {
    if (!orbit.enabled) return;
    setBallColor(colorsFor(orbit.appearance).accent);
    return applyOrbitColors(orbit.appearance);
  });
  const theme = $derived(currentTheme(orbit.enabled));
  const effects = $derived(orbit.enabled ? orbit.appearance.effects : liquid.classicEffects);
  $effect(() => {
    if (!ready) return;
    applyEffects(effects);
    // 下拉列表和部分弹窗挂在 body 下，使用同一份主题。
    document.documentElement.dataset.material = theme;
    return () => { delete document.documentElement.dataset.material; };
  });

  // 启动后在后台把版本清单和 Java 列表预热好，进「下载」页就不用等。
  onMount(startPrefetch);
  // 设置文件是材质的事实来源，localStorage 只是首帧快照；启动后对齐一次。
  onMount(() => {
    // 与读取配置并行准备背景，切页和切换主题时无需再等图片解码。
    const image = new Image();
    image.src = wallpaper;
    const decoded = image.decode()
      .then(() => { glassImage = image; })
      .catch(error => console.warn("玻璃背景加载失败", error));
    void api
      .loadSettings()
      .then((loaded) => {
        liquid.options = { ...glassDefaults, ...loaded.liquidGlass };
        syncDesktopReady(loaded);
        liquid.classicOptions = { ...liquid.options, ...loaded.classicGlass, desktop: false };
        liquid.classicTheme = loaded.classicTheme ?? "liquid";
        liquid.orbitTheme = loaded.orbitTheme ?? "liquid";
        liquid.classicEffects = loaded.effects ?? "dynamic";
        playerPrefs.motion = loaded.playerMotion === "rich" ? "rich" : "gentle";
        orbit.appearance = readAppearance(loaded.orbitAppearance,loaded.effects,loaded.showSplash);
        applyPageTransition(loaded.pageTransition);
        orbit.enabled = loaded.orbitMode;
        orbit.intro = loaded.orbitMode && orbit.appearance.showSplash && page.url.pathname === "/";
        if (!orbit.enabled) {
          applyEffects(loaded.effects);
          classicSplash = loaded.showSplash && page.url.pathname === "/" && motionEnabled();
        }
      })
      .catch(() => {})
      .finally(async () => {
        if (theme === "liquid" && effects === "dynamic") await decoded;
        ready = true;
      });
  });
  // 整合包安装的阶段进度全程订阅（换页也不能断，否则卡片会停在旧数值）。
  onMount(() => {
    void watchPackProgress();
  });

  // 下载器按 120 ms 推一次字节进度，这里转给任务队列画进度环。
  onMount(() => {
    const pending = listen<{ id: number; received: number; total: number | null; speed?: number }>(
      "download-progress",
      (event) => setTaskProgress(event.payload.id, event.payload.received, event.payload.total, event.payload.speed)
    );
    return () => {
      void pending.then((unlisten) => unlisten()).catch(() => {});
    };
  });

  // /launch 页铺满（启动游戏时不要外层卡片），其它页面都装进大圆角卡片里。
  // 主页和游戏日志都不套卡片：主页只留版本栏，背景直接是壁纸。
  const isFullBleed = $derived(
    page.url.pathname === "/" || page.url.pathname.startsWith("/launch")
  );

  const scrollKey = $derived(orbit.enabled ? page.url.pathname + "/" + orbit.active : "");

  // 宽弹窗可能超出弧线，显示时暂时放开原生裁剪，Esc 由弹窗处理。
  $effect(() => {
    if (!orbit.enabled) return;
    let open = false;
    function syncDialogs() {
      const next = Boolean(document.querySelector('[role="dialog"],[role="alertdialog"],body > .menu[role="listbox"]'));
      if (next === open) return;
      open = next;
      overlays.count += open ? 1 : -1;
    }
    const observer = new MutationObserver(syncDialogs);
    observer.observe(document.body,{childList:true,subtree:true});
    queueMicrotask(syncDialogs);
    return () => { observer.disconnect(); if (open) overlays.count--; };
  });

  // 系统关闭、Alt+F4 和两个标题栏统一经过 Tauri 的关闭请求。
  let confirmExit = $state(false);
  onMount(() => {
    const unlisten = getCurrentWindow().onCloseRequested((event) => {
      if (activeCount() || tasks.some(task => task.status === "paused")) {
        event.preventDefault();
        confirmExit = true;
      }
    });
    return () => { void unlisten.then(stop => stop()); };
  });

  async function exitLauncher() {
    confirmExit = false;
    try {
      await getCurrentWindow().destroy();
    } catch (error) {
      announce(`关闭失败：${String(error)}`);
    }
  }
</script>

{#if ready}
<div class="app" class:opening={classicSplash} data-density={orbit.enabled ? orbit.appearance.density : undefined}
  class:liquid={liquid.ready} class:classicHome={!orbit.enabled && page.url.pathname === "/"} class:settingsPage={page.url.pathname === "/settings"} class:orbit={orbit.enabled} class:orbHome={orbit.enabled && page.url.pathname === "/"}>
  {#if theme === "liquid" && effects === "dynamic" && glassImage}
    <LiquidLayer image={glassImage} path={page.url.pathname} />
  {/if}
  {#if orbit.enabled}<OrbitPanel />{:else}<TitleBar />{/if}
  <NavBar />

  {#if isFullBleed}
    <main class="main full" use:orbitScroll={scrollKey}>
      {@render children()}
    </main>
  {:else}
    <main class="main" use:orbitScroll={scrollKey}>
      <section class="card">
        {#key page.url.pathname}
          <div class="page page-entry">
            {@render children()}
          </div>
        {/key}
      </section>
    </main>
  {/if}

  <ConfirmDialog
    open={confirmExit}
    message="还有未完成的任务。退出会中断下载、清除暂停进度，下次需要重新开始。"
    cancelLabel="留在启动器"
    confirmLabel="仍然退出"
    oncancel={() => confirmExit = false}
    onconfirm={exitLauncher}
  />
  <Toast />
  <InstallFlight />
  {#if classicSplash && !orbit.enabled}<Splash simple={effects === "smooth"} onfinish={() => classicSplash = false} />{/if}
</div>
{/if}

<style>
  .app {
    height: 100vh;
    display: flex;
    flex-direction: column;
    position: relative;
    overflow: hidden;
    background-color: var(--bg-0);
    /* 默认背景图由 Vite 在构建时改写为带哈希的资源地址 */
    background-image:
      linear-gradient(180deg, var(--wall-a), var(--wall-b)),
      url("../lib/assets/background.jpg");
    background-position: center;
    background-size: cover;
    background-repeat: no-repeat;
  }
  .classicHome {
    background-image:
      linear-gradient(180deg, rgb(6 12 22 / .62), rgb(6 12 22 / .5) 78px, transparent 170px),
      linear-gradient(180deg, rgb(6 12 22 / .06) 30%, rgb(6 12 22 / .42)),
      url("../lib/assets/background.jpg");
  }
  /* 开场期间首页照常挂载、预热，保留导航图标的真实布局供归位动画定位。 */
  .opening { --intro: 1800ms; }
  :global(html[data-fx="smooth"]) .opening { --intro: 800ms; }
  .opening > :global(canvas),
  .opening > :global(.titlebar),
  .opening :global(.nav .account) { animation: appear var(--intro) both; }
  .opening :global(.nav .brand .logo) { animation: handoff var(--intro) both; }
  .opening :global(.nav .name),
  .opening :global(.nav .mid) { animation: unfold var(--intro) both; }
  .opening > .main { animation: rise var(--intro) both; }
  @keyframes appear {
    0%, 84% { opacity: 0; }
    100% { opacity: 1; }
  }
  @keyframes handoff {
    0%, 88% { opacity: 0; }
    91%, 100% { opacity: 1; }
  }
  @keyframes unfold {
    0%, 82% { opacity: 0; clip-path: inset(-30px 100% -30px -30px); }
    100% { opacity: 1; clip-path: inset(-30px); }
  }
  @keyframes rise {
    0%, 84% { opacity: 0; transform: translateY(14px); }
    100% { opacity: 1; transform: none; }
  }
  /* 渐变已并入 .app 自身的背景层，子元素天然压在背景之上 */
  .orbit {
    --diameter:min(81vh,61vw);
    --orbit-pad:8px;
    --orbit-gap:10px;
    --orbit-title:14px;
    --orbit-body:12px;
    font-size:13px;
    --orbit-lines:2;
    --shell-card:var(--tile);
    color:var(--text);
    background: transparent;
  }
  .orbit[data-density="comfortable"] {
    --orbit-pad:12px;
    --orbit-gap:14px;
    --orbit-title:16px;
    --orbit-body:13px;
  }
  .orbit[data-density="compact"] {
    --orbit-pad:4px;
    --orbit-gap:6px;
    --orbit-title:13px;
    --orbit-body:11.5px;
    --orbit-lines:1;
  }
  :global(html:has(.orbit)), :global(body:has(.orbit)), :global(body:not(:has(.app))) { background: transparent; }
  .orbit:not(.orbHome) {
    isolation:isolate;
  }
  .orbit:not(.orbHome) .main { padding:0; }
  .orbit :global(.seg .thumb) { background:color-mix(in srgb,var(--accent) 15%,transparent); box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--accent) 35%,transparent); }
  .orbit :global(.seg button.active) { color:var(--accent); }
  .orbit :global(.seg button svg) { fill:currentColor; }
  .orbit :global(.switch.on) { background:var(--accent); border-color:var(--accent); }
  .orbit :global(.switch.on .knob) { background:var(--on-accent); }
  .orbit :global(input[type=checkbox]) { accent-color:var(--accent); }
  .orbit :global(.btn.primary) { color:var(--on-accent); background:var(--accent); }
  .orbit:not(.orbHome) {
    padding:calc((100vh - var(--diameter)) / 2 + var(--diameter)*.115) calc((100vw - var(--diameter)) / 2 + var(--diameter)*.115);
  }
  .orbHome .main.full { overflow:hidden; }
  .orbit.settingsPage .page { padding:0; overflow:hidden; }
  .orbit:not(.orbHome,.settingsPage) .main {
    padding:0 calc(var(--diameter)*.02) calc(var(--diameter)*.035);
    min-width:0;
  }
  .orbit:not(.orbHome) .main.full { display:block; overflow:auto; }
  .orbit:not(.settingsPage) .page { padding:0; }
  .orbit .page :global(.head), .orbit .page :global(.page-head) { flex-wrap:wrap; gap:8px; }
  .orbit .page :global(.btn) { padding:7px 10px; font-size:12px; }
  .orbit .page :global(:is(input:not([type=checkbox],[type=radio]),.dropdown .trigger)) { font-size:13px; }
  /* 标题始终对准圆心。操作区叠放在首行右侧，搜索和筛选单独排在下方。 */
  .orbit .main :global(:is(.head,.page-head,.launch > .bar):has(h1)) {
    position:relative;
    flex:none;
    display:grid;
    grid-template-columns:minmax(0,1fr);
    align-items:center;
    gap:6px;
    padding-top:0;
  }
  .orbit .main :global(:is(.head-text,.tasks-panel .head-main,.tasks-panel .head-main > div,.launch > .bar > .meta,.logs .head .actions)) {
    display:contents;
  }
  .orbit .main :global(:is(.head,.page-head,.launch > .bar) h1) {
    grid-area:1 / 1;
    min-width:0;
    margin:0;
    padding-inline:calc(20% + 18px);
    line-height:28px;
    font-size:19px;
    text-align:center;
    overflow:hidden;
    white-space:nowrap;
    text-overflow:ellipsis;
  }
  .orbit .main :global(:is(.head,.page-head,.launch > .bar):has(h1) > :is(.btn,.head-actions,.state)),
  .orbit .main :global(.logs .head .head-actions) {
    grid-area:1 / 1;
    justify-self:end;
    margin-right:max(0px,calc(50% - var(--diameter) * .29));
    white-space:nowrap;
    z-index:1;
  }
  .orbit .main :global(.head .head-actions) { display:flex; align-items:center; gap:5px; }
  .orbit .main :global(:is(.head,.page-head):has(h1) .btn) {
    padding:0 9px;
    min-height:28px;
    font-size:12px;
  }
  .orbit .main :global(.head:has(h1) > .spacer) { display:none; }
  .orbit .main :global(.route > .head h1) { padding-inline:28%; }
  .orbit .main :global(.launch > .bar .state) {
    max-width:calc(var(--diameter)*.20);
    overflow:hidden;
    text-overflow:ellipsis;
  }
  .orbit .main :global(.launch > .bar .dim) { text-align:center; overflow-wrap:anywhere; }
  .orbit .main :global(.launch > .bar .runs) { justify-content:center; flex-wrap:wrap; }
  .orbit .main :global(:is(.head,.page-head,.launch > .bar):has(h1) .back) {
    position:absolute;
    left:calc(20% - 14px);
    top:0;
    margin:0;
  }
  .orbit .page :global(.panel) { min-width:0; }
  .orbit .page { --entry-distance: 15px; }
  .orbit :global(:is(.tasks-panel,.view) > .panel),
  .orbit :global(.round .panel > .empty) {
    position:absolute; top:50%; left:50%; translate:-50% -50%; text-align:center;
  }
  .orbit :global(.tasks-panel .head-main p) { display:none; }
  .orbit :global(.tasks-panel .page-head) { align-items:center; }
  .orbit :global(.logs .box) { background:none; border:0; }
  .orbit .main :global(:is(.logs .box,.launch .log)) {
    font-size:var(--orbit-body);
    line-height:calc(1.25em + var(--orbit-pad) * .5);
  }
  .orbit :global([data-orbit-scroll]) {
    overflow-anchor:none; overscroll-behavior-y:contain;
  }
  .orbit :global([data-orbit-scroll] > *) { flex-shrink:0; }
  @media (prefers-reduced-motion:no-preference) {
    :global(html:not([data-fx=static])) .orbit :global([data-orbit-row]:not(.dragging,:has(.menu))) {
      scale:var(--orbit-scale);
      transform-origin:center;
    }
    /* 只展开按行适配圆弧的页面，标题、筛选器和底部操作保留安全宽度。 */
    :global(html:not([data-fx=static])) .orbit .main:not(.full):has(:global(
      :is(.market,.game-split,.resources,.settings-cards,
          .round .cards.list,.view .split.compact,.fav-split,.pkg-split,
          .shell .cards,.tasks-panel .task-list,.route .scard,.route .mod-list,
          .route .pack-list,.route .save-list,.route .files,.route > .fill,.route .servers,.route .opt)
    )) {
      --orbit-safe-width:calc(var(--diameter) * .70);
      margin:0 calc(var(--diameter) * -.065) calc(var(--diameter) * -.04);
      padding:0;
    }
    :global(html:not([data-fx=static])) .orbit .main .page :global(:is(.page,.view,.route) > .head),
    :global(html:not([data-fx=static])) .orbit .main .page :global(:is(.shell,.tasks-panel) > .page-head) {
      width:min(100%,var(--orbit-safe-width,100%));
      align-self:center;
    }
    :global(html:not([data-fx=static])) .orbit .main :global(:is(.game-split,.resources):not(.reading) > .list > :not(ul)),
    :global(html:not([data-fx=static])) .orbit .main :global(.view .compact :is(.filters,.rail-label,.add)) {
      max-width:var(--orbit-safe-width,100%);
      margin-inline:auto;
      width:100%;
    }
    /* 最后一行也能向上滚出窄边，首屏不额外留白。 */
    :global(html:not([data-fx=static])) .orbit .main :global(:is(
      .market,.settings-cards,.view .compact .scroll,.game-split .list > ul,.resources:not(.reading) > .list,
      .fav-split,.pkg-split,.shell .cards,.task-list,.route,.route > .cards,.route > .fill,.route .mod-list,
      .view .details,.resources.reading > .detail:not(.summary),.game-split.reading > .detail
    )[data-orbit-scroll]::after) {
      content:""; display:block; flex:none; height:calc(var(--diameter) * .16);
      pointer-events:none;
    }
  }
  .orbit .card { background:none; border:0; box-shadow:none; backdrop-filter:none; border-radius:0; }
  .orbit :global(.mask), .orbit :global(.veil), .orbit :global(.dep-backdrop) { background:transparent; backdrop-filter:none; }
  .orbit :global(.dialog), .orbit :global(.veil .card) { border-radius:48px 20px; padding:26px 32px; }
  .orbit .full :global(.launch) { background:transparent; }
  .orbit .page :global(.panel:not(.task)) {
    background:transparent;
    border-color:transparent !important;
    border-radius:0;
    box-shadow:none;
  }
  .orbit .page :global(.task-list .task) {
    background:none; box-shadow:none; border:0; border-bottom:1px solid var(--border);
    border-radius:0; padding:var(--orbit-pad) 3%;
  }
  .orbit .page :global(.task .live .bar span) { background:var(--accent); }
  .orbit .page :global(.task .task-head .title) { font-size:var(--orbit-title); }
  .orbit .page :global(.panel + .panel) { border-top:1px solid #ffffff20; }
  .orbit :global(.nav) { display: none; }

  .orbHome :global(.toast-layer) { bottom: 19vh; }
  .main {
    flex: 1;
    min-height: 0;
    display: flex;
    padding: 0 var(--gutter) var(--gutter);
  }
  .main.full {
    padding: 0;
  }
  .card {
    flex: 1;
    min-width: 0;
    border-radius: var(--radius-lg);
    background: var(--shell-card, rgba(16, 19, 26, 0.62));
    border: 1px solid var(--border);
    box-shadow: var(--shadow-panel);
    backdrop-filter: var(--glass-14-soft);
    overflow: hidden;
    display: flex;
  }
  .page {
    flex: 1;
    min-width: 0;
    overflow-y: auto;
    padding: 24px 26px;
  }
  .full {
    overflow-y: auto;
  }
</style>
