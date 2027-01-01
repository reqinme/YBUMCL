<script lang="ts">
  import { onMount } from "svelte";
  import { goto } from "$app/navigation";
  import { api, type AccountsView, type VersionView } from "$lib/api";
  import { glassLight } from "$lib/glass-light";
  import { liquid } from "$lib/liquid.svelte";
  import wallpaper from "$lib/assets/background.jpg";
  import LaunchFill from "./LaunchFill.svelte";
  import HomePlayer from "./HomePlayer.svelte";
  import { resolveIconUrl } from "$lib/version-icon";
  import { orbit } from "$lib/orbit.svelte";
  import { errorDialog, javaPrompt, showError } from "$lib/dialogs.svelte";
  import { overlays } from "$lib/page-history.svelte";
  import { isLaunching } from "$lib/launch-pending.svelte";
  import { folderState, visibleFolders, selectFolder } from "$lib/game-folders.svelte";
  import { activeCount, overallProgress, notice } from "$lib/tasks.svelte";

  let { shown, selected, pick, busy, launch, memory, icons, ready, failed }: {
    shown: VersionView[];
    selected: VersionView | null;
    pick: (id:string) => void;
    busy: boolean;
    launch: () => Promise<void>;
    memory: number;
    icons: Record<string,string>;
    ready: boolean;
    failed: boolean;
  } = $props();

  import logo from "$lib/assets/logo.png";
  const intro = orbit.intro;
  const opening = $derived(orbit.opening);
  onMount(() => { orbit.intro = null; });
  let popup = $state("");
  function closePicker() { popup = ""; }
  let accounts = $state<AccountsView | null>(null);
  const account = $derived(accounts?.players.find(item => item.id === accounts?.current));
  const blocked = $derived(selected && !selected.supported ? selected.reason || "缺少必要文件，无法启动" : "");
  const launching = $derived(busy || Boolean(selected && isLaunching(selected.id)));
  const modal = $derived(Boolean(errorDialog.value || javaPrompt.value || overlays.count));

  async function readAccounts() {
    accounts = await api.listAccounts().catch(() => null);
  }
  onMount(() => {
    void readAccounts();
    window.addEventListener("ybmcl:accounts", readAccounts);
    window.addEventListener("ybmcl:home", closePicker);
    return () => {
      window.removeEventListener("ybmcl:accounts", readAccounts);
      window.removeEventListener("ybmcl:home", closePicker);
    };
  });

  function choose(name:string) {
    if (name === "任务") void goto("/tasks");
    else if (name === "游戏下载") void goto("/downloads?category=minecraft");
    else popup = name;
  }

  async function changeAccount(id:string) {
    try {
      accounts = accounts?.current === id ? await api.clearAccount() : await api.selectAccount(id);
      window.dispatchEvent(new CustomEvent("ybmcl:accounts"));
      popup = "";
    } catch (e) {
      showError("切换账户失败", "", String(e));
    }
  }

  const loading = $derived(!selected && !failed && (!ready || folderState.loading));
  const info = $derived(selected ? [
    selected.gameVersion || (selected.channel === "snapshot" ? "快照版" : "Minecraft"),
    selected.loaders.join(" + ") || "原版",
  ].join(" · ") : "");
  const ram = $derived(memory % 1024 ? memory + " MB" : memory / 1024 + " GB");
  const buttonLabel = $derived(blocked ? "无法启动" : launching ? "启动中…" : loading ? "读取中…"
    : failed && !selected ? "管理版本" : !selected ? "安装游戏" : accounts && !account ? "选择账户" : "启动游戏");
</script>

<svelte:window onkeydown={(event) => {
  if (opening && event.key === "Escape") orbit.opening = false;
  if (popup && event.key === "Escape" && !modal) {
    event.preventDefault();
    popup = "";
  }
}} />

<div class="orbit-home" class:intro={opening && intro}>
  <div inert={opening} class="scene">
  <svg viewBox="-500 -360 1000 720" aria-label="环形启动器">
    <defs>
      <radialGradient id="disk">
        <stop stop-color="var(--tile)"/>
        <stop offset=".74" stop-color="var(--disk)"/>
        <stop offset="1" stop-color="var(--tile)"/>
      </radialGradient>
      <linearGradient id="home-rim" x1="0" y1="0" x2=".4" y2="1">
        <stop stop-color="var(--text)" stop-opacity=".4"/>
        <stop offset=".46" stop-color="var(--rim)" stop-opacity=".12"/>
        <stop offset="1" stop-color="var(--accent)" stop-opacity=".28"/>
      </linearGradient>
      <radialGradient id="home-glaze" cx=".33" cy="0" r=".86">
        <stop stop-color="var(--text)" stop-opacity=".09"/>
        <stop offset="1" stop-color="var(--accent)" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <g class="core">
    {#if !liquid.ready}
      <clipPath id="orbit-wall"><circle r="276"/></clipPath>
      <image href={wallpaper} x="-276" y="-276" width="552" height="552" preserveAspectRatio="xMidYMid slice"
        clip-path="url(#orbit-wall)" pointer-events="none"/>
    {/if}
    <circle class="disk" r="276" fill="url(#disk)" fill-opacity="var(--alpha)" data-tauri-drag-region={liquid.ready ? undefined : ""}/>
    {#if liquid.ready}
      <circle r="268" fill="none" stroke="transparent" stroke-width="16" data-tauri-drag-region/>
    {/if}
    <g pointer-events="none" fill="none">
      <circle class="glaze" r="275" fill="url(#home-glaze)" opacity="var(--alpha)"/>
      <circle r="275" stroke="url(#home-rim)" stroke-width="1.35" vector-effect="non-scaling-stroke"/>
      {#if activeCount()}
        <circle r="270" stroke="var(--accent)" stroke-width="5" transform="rotate(-90)"
          pathLength="100" stroke-dasharray={(overallProgress() || 9)+" 100"}/>
      {/if}
    </g>
    </g>
    {#if opening && intro}
      <g class="brand" pointer-events="none">
        <circle class="plate" r="148" fill="url(#disk)"/>
        <svg x="-135" y="-135" width="270" height="270" viewBox="0 0 1024 1024">
          <clipPath id="green">
            <path d="M130 260L272 320V730L520 835V667L547 653V559L511 576V550H535V433L305 326L370 287L616 396V520L638 513V618L610 634V793L644 779V866L514 924L130 756Z M164 255L513 94L900 274L714 352L622 318L730 262L514 167L306 260L356 285L294 315Z"/>
          </clipPath>
          <mask id="ink">
            <g fill="none" stroke="white" stroke-width="112" stroke-linejoin="round">
              <path class="trace" pathLength="1" d="M104 290L228 345V441L164 416V501L230 534V635L165 606V727L514 881L654 824"/>
              <path class="stem" pathLength="1" d="M573 864V410L308 291"/>
              <path class="roof" pathLength="1" d="M349 316L222 256L512 127L828 269L639 358"/>
            </g>
          </mask>
          <image href={logo} width="1024" height="1024" mask="url(#ink)" clip-path="url(#green)"/>
          <image class="finish" href={logo} width="1024" height="1024"/>
        </svg>
      </g>
    {/if}
  </svg>
  {#if popup}
    <section class="picker">
      <header><b>{popup}</b><button onclick={()=>popup=""} aria-label="收起">×</button></header>
      <div class="list">
        {#if popup==="实例"}
          {#each shown as version}
            <button class:chosen={selected?.id===version.id} onclick={()=>{pick(version.id); popup="";}} title={version.reason || version.id}>{version.id}{version.supported ? "" : " · 不可启动"}</button>
          {:else}<p>当前目录没有实例</p>{/each}
        {:else if popup==="账户"}
          {#each accounts?.players ?? [] as player}
            <button class:chosen={accounts?.current===player.id} onclick={()=>changeAccount(player.id)}>{player.name}</button>
          {:else}<p>暂无账户</p>{/each}
        {:else}
          {#each visibleFolders() as folder}
            <button title={folder.path} class:chosen={folder.path===folderState.active}
              onclick={async()=>{if(await selectFolder(folder.path)) popup="";}}>{folder.name || folder.path}</button>
          {/each}
        {/if}
      </div>
      {#if popup==="实例"}<button onclick={()=>choose("游戏目录")}>切换游戏目录</button>{/if}
      <a href={popup==="账户"?"/accounts":"/versions"}>管理{popup} →</a>
    </section>
  {/if}
  <div hidden={!!popup}>
    <div class="wordmark" data-tauri-drag-region title={liquid.sampling ? "正在取样窗口后方画面，切到后台自动暂停" : "拖动移动窗口"}>YBUMCL{#if liquid.sampling}<i></i>{/if}</div>
    <div class="status" class:page-entry={!intro}>
      <section class="instance" aria-label="当前实例">
        <button class="instance-pick" onclick={()=>choose("实例")} title={selected?.id || "选择实例"}>
          <img class="instance-icon" draggable="false" alt=""
            src={selected ? resolveIconUrl(icons[selected.id] ?? selected.icon ?? null, selected.channel, selected.loaders) : logo} />
          <span class="switcher">
            {#key selected?.id}<span class="name">{selected?.id || (loading ? "读取版本…" : "选择实例")}</span>{/key}
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
          </span>
        </button>
        {#if selected}
          <span class="meta" class:blocked={!!blocked} title={blocked || info}>{blocked || info}</span>
          <div class="config">
            {#if memory > 0}<span title="分配内存">{ram}</span>{/if}
            <a href={"/versions/"+encodeURIComponent(selected.id)}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7h5m4 0h9M3 17h10m4 0h4M12 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0Zm5 10a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z"/></svg>
              实例设置
            </a>
          </div>
        {:else if !loading}
          <button class="meta" onclick={()=>choose("游戏目录")}>切换游戏目录</button>
        {/if}
      </section>
      <section class="player" aria-label="当前账户">
        <div class="model">
          {#if account}
            {#key account}<HomePlayer {account} />{/key}
          {:else}
            <button class="guest" aria-label="选择账户" onclick={()=>choose("账户")}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21v-2a8 5 0 0 1 16 0v2Z"/></svg>
            </button>
          {/if}
        </div>
        <button class="switcher account" title={account?.name || "选择账户"} onclick={()=>choose("账户")}>
          <span>{account?.name || "选择账户"}</span>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
        </button>
      </section>
    </div>
    <button class="start glass-light launch-surface" use:glassLight title={blocked || undefined} disabled={!!blocked || launching || loading}
      onclick={() => {
        if (!selected && failed) void goto("/versions");
        else if (!selected) choose("游戏下载");
        else if (accounts && !account) choose("账户");
        else void launch();
      }}>
      {#if selected && launching}<LaunchFill id={selected.id}/>{/if}
      {#if !blocked && !loading && !launching && (!selected || account)}
        <svg viewBox="0 0 24 24" aria-hidden="true">
          {#if !selected}<path d="M12 4v16M4 12h16" stroke="currentColor" stroke-width="2.5" />
          {:else if account}<path fill="currentColor" d="M5 4.5a1.6 1.6 0 0 1 2.4-1.4l13 7.5a1.6 1.6 0 0 1 0 2.8l-13 7.5A1.6 1.6 0 0 1 5 19.5Z"/>{/if}
        </svg>
      {/if}
      {#key buttonLabel}<span class="start-label">{buttonLabel}</span>{/key}
    </button>
    {#if notice.text}<button class="notice" title={notice.text} onclick={()=>choose("任务")}>{notice.text}</button>{/if}
  </div>
  </div>
  {#if opening}<button class="skip" aria-label="跳过开场动画" onclick={() => orbit.opening=false}></button>{/if}
</div>

<style>
  .skip { position:absolute; inset:0; width:100%; height:100%; }
  .intro .core { animation: emerge 360ms ease-out 870ms both; }
  .intro .wordmark,.intro .status,.intro .start,.intro .notice { animation: appear 180ms 1070ms both; }
  .brand { animation: vanish 250ms 900ms both; }
  .plate { animation: emerge 270ms 620ms both; }
  .trace,.stem,.roof { stroke-dasharray:1; animation: ink 300ms linear both; }
  .stem { animation-duration:160ms; animation-delay:300ms; }
  .roof { animation-duration:180ms; animation-delay:460ms; }
  .finish { animation: appear 135ms 635ms both; }
  @keyframes ink { from { stroke-dashoffset:1; } to { stroke-dashoffset:0; } }
  @keyframes appear { from { opacity:0; } }
  @keyframes vanish { to { opacity:0; } }
  @keyframes emerge { from { transform:scale(.53); opacity:0; } }

  .orbit-home { margin:auto; width:calc(var(--diameter) / .552); aspect-ratio:1000/720; position:absolute; top:50%; left:50%; translate:-50% -50%; container-type:inline-size; }
  .scene,.scene > svg { display:block; width:100%; height:100%; }
  .wordmark,.status,.start,.picker,.notice {
    position:absolute; left:50%; translate:-50% 0; text-align:center;
  }
  .glaze { display:none; }
  :global(html[data-fx="dynamic"]) .glaze { display:block; }
  .status { --entry-distance:15px; }
  .start-label { position:relative; }
  .name,.start-label { animation: label-in var(--ui-fast) var(--ui-ease); }
  @keyframes label-in {
    from { opacity:.25; transform:translateY(3px); }
  }
  .wordmark {
    cursor:move;
    top:20%; color:var(--text-2); font-weight:800; letter-spacing:.42cqw;
    text-indent:.42cqw; font-size:1.48cqw;
  }
  .wordmark i { position:absolute; top:42%; right:-1.1cqw; width:.6cqw; height:.6cqw; border-radius:50%; background:var(--accent); pointer-events:none; }
  .status {
    top:28%; width:42%; height:36%; display:grid;
    grid-template-columns:55% 41%; gap:4%; font-size:1.47cqw;
  }
  .instance,.player { min-width:0; display:flex; flex-direction:column; align-items:center; }
  .instance { justify-content:center; gap:1.05cqw; }
  .instance-pick { width:100%; display:grid; grid-template-columns:minmax(0,1fr); justify-items:center; gap:1.55cqw; }
  .instance-icon {
    display:block;
    width:8cqw;
    height:8cqw;
    object-fit:contain;
    transition:scale var(--ui-enter) var(--ui-spring);
  }
  @media (prefers-reduced-motion:no-preference) {
    :global(html:not([data-fx="static"])) .instance-pick:hover .instance-icon { scale:1.055; }
    :global(html:not([data-fx="static"])) .instance-pick:active .instance-icon { scale:.97; }
  }
  .switcher,.config,.config a,.start { display:flex; justify-content:center; align-items:center; }
  .switcher { max-width:100%; min-width:0; gap:.6cqw; font-weight:700; }
  .name {
    font-size:1.78cqw; line-height:1.25; text-wrap:balance; overflow:hidden; overflow-wrap:anywhere;
    display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:2; line-clamp:2;
  }
  .status svg {
    flex:none; width:1.7cqw; height:1.7cqw; fill:none; stroke:currentColor;
    stroke-width:2; stroke-linecap:round; stroke-linejoin:round;
  }
  .switcher svg { color:var(--accent); }
  .meta,.account span,.list button,.notice {
    min-width:0; max-width:100%; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;
  }
  .meta { color:var(--text-2); }
  .config { gap:1cqw; color:var(--text-dim); font-size:1.35cqw; }
  .config span { padding-right:1cqw; border-right:1px solid var(--border-strong); }
  .config a { gap:.42cqw; color:var(--accent); }
  .player { gap:.72cqw; }
  .player:has(.guest) { justify-content:center; gap:1.55cqw; }
  .model:has(.guest) { height:auto; }
  .model { height:84%; width:100%; display:grid; place-items:center; }
  .guest { padding:1.6cqw; border-radius:50%; background:var(--surface); color:var(--rim); }
  .guest svg { display:block; width:6cqw; height:6cqw; stroke-width:1.4; }
  .account { font-size:1.7cqw; line-height:1.45; }
  a { color:var(--text); text-decoration:none; }
  button:hover,a:hover,.chosen { color:var(--accent); }
  .config a:hover { text-decoration:underline; text-underline-offset:3px; }
  .start {
    top:69.5%; background:var(--accent); color:var(--on-accent);
    width:24%; height:8.5%; border-radius:100vmax;
    --light-size:18cqw;
    box-shadow:inset 0 1px 0 #ffffff75, inset 0 -1px 0 #0002, 0 5px 16px #0002;
    font-size:2cqw; font-weight:750; gap:.9cqw;
  }
  .start svg { width:2.1cqw; height:2.1cqw; }
  .blocked { color:var(--danger-text); }
  .start:disabled { color:var(--on-accent); opacity:.65; cursor:default; }
  .start:enabled:hover { background-color:color-mix(in srgb,var(--accent) 94%,white); color:var(--on-accent); }
  .start:enabled:active { background-color:color-mix(in srgb,var(--accent) 92%,black); }
  .notice { top:80%; font-size:1.24cqw; width:23%; }
  .picker {
    border-radius:50%;
    top:20%;
    width:43.2%;
    height:60%;
    background:radial-gradient(var(--tile),var(--disk));
    padding:6cqw 8cqw;
    font-size:1.56cqw;
    display:flex;
    flex-direction:column;
    gap:1cqw;
    box-shadow:inset 0 0 0 1px var(--border), inset 0 1px var(--glint);
    animation: picker-in var(--ui-enter) var(--ui-ease);
  }
  @keyframes picker-in { from { opacity:0; transform:scale(.97); } }
  header { display:flex; justify-content:space-between; color:var(--accent); }
  header button { width:3cqw; font-size:2cqw; }
  .list { flex:1; overflow:auto; scrollbar-width:none; }
  .list button { display:block; width:100%; padding:var(--orbit-pad) 1cqw; text-align:center; font-weight:600; border-radius:1.3cqw; }
  .list button.chosen { box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--accent) 32%,transparent); }
  .list button:hover,.chosen { background:var(--tile); }
</style>
