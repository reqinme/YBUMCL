<script lang="ts">
  import { showError } from "$lib/dialogs.svelte";
  import { getCurrentWindow } from "@tauri-apps/api/window";
  import OrbitAppearance from "$lib/components/OrbitAppearance.svelte";
  import GlassSettings from "$lib/components/GlassSettings.svelte";
  import { liquid, currentTheme, syncDesktopReady } from "$lib/liquid.svelte";
  import { orbit } from "$lib/orbit.svelte";
  import OrbitFieldIcon from "$lib/components/OrbitFieldIcon.svelte";
  import Dropdown from "$lib/components/Dropdown.svelte";
  import Switch from "$lib/components/Switch.svelte";
  /// 装了多套同版本 JDK 时，光看版本号分不清，补上发行目录名（Zulu / jdk-17.0.20 …）。
  function javaLabel(java: { major: number; version: string; path: string }): string {
    const parts = java.path.replaceAll("\\", "/").split("/").filter(Boolean);
    const vendor = parts.length > 2 ? parts[parts.length - 3] : "";
    return `Java ${java.major} · ${java.version}${vendor ? ` · ${vendor}` : ""}`;
  }

  import { onMount } from "svelte";
    import { cachedJava } from "$lib/detect";
  import { api, type JavaInstallation, type Settings } from "$lib/api";
  import { notifySettingsSaved, playerPrefs } from "$lib/settings-live.svelte";
  import { speedTierOptions } from "$lib/speed";
  import { setBallColor } from "$lib/install-flight.svelte";
  import { applyPageTransition, EFFECTS_OPTIONS, TRANSITION_OPTIONS } from "$lib/fx";

  /// 安装光球的预设配色，第一个就是主题绿。
  const ballPresets = [
    { value: "#a8cc84", label: "主题绿" },
    { value: "#6fd3c9", label: "青" },
    { value: "#6aa8ff", label: "蓝" },
    { value: "#b48cff", label: "紫" },
    { value: "#f0c46a", label: "金" },
    { value: "#ff7a6a", label: "红" }
  ];

  /// 设置页的分类，和工具页一样走左侧栏。
  const CATEGORIES = [
    { id: "game", title: "游戏" },
    { id: "download", title: "下载" },
    { id: "appearance", title: "外观" }
  ] as const;
  type CategoryId = (typeof CATEGORIES)[number]["id"];

  import { menu, initialSection } from "$lib/orbit.svelte";
  let view = $state<CategoryId>(initialSection("settings", CATEGORIES, "game"));
  $effect(() => menu(CATEGORIES,view,id => view=id,"settings"));
  let settings = $state<Settings | null>(null);
  let stats = $state<Awaited<ReturnType<typeof api.downloadStats>> | null>(null);
  let rate = $state(0);
  let diagnostics = $state(false);
  let statsError = $state(false);
  function byteLabel(n: number) {
    return n >= 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.round(n / 1024) + " KB";
  }
  $effect(() => {
    if (view !== "download" || !diagnostics) return;
    let active = true;
    let previous = 0, at = 0;
    let poll: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const data = await api.downloadStats();
        if (!active) return;
        const now = performance.now();
        rate = at ? Math.max(0, data.bytes - previous) * 1000 / Math.max(1, now - at) : 0;
        previous = data.bytes;
        at = now;
        stats = data;
        statsError = false;
      } catch {
        if (active) statsError = true;
      }
      if (active) poll = setTimeout(refresh, 1000);
    }
    void refresh();
    return () => { active = false; clearTimeout(poll); };
  });
  const stillPlayer = $derived((orbit.enabled ? orbit.appearance.effects : settings?.effects) === "static");
  const themes = [{ id: "original", label: "原版主题" }, { id: "liquid", label: "液态玻璃" }] as const;
  const theme = $derived(currentTheme(orbit.enabled));
  let javas = $state<JavaInstallation[]>([]);
  /// 自动保存：改完停手 400 ms 落盘，成功后不打扰，失败才弹错误。
  const SAVE_DELAY = 400;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let loaded = false;
  let saved = "";
  let writing: string | null = null;
  let pending: string | null = null;

  async function load() {
    try {
      [settings, javas] = await Promise.all([
        api.loadSettings(),
        cachedJava().then((cached) => cached.value)
      ]);
      if (!orbit.enabled) { setBallColor(settings.installBallColor); liquid.classicEffects = settings.effects; }
    } catch (e) {
      showError("读取设置失败", "设置文件或者环境信息没有读出来。", String(e));
    }
  }

  function serialize() {
    return JSON.stringify({
      ...settings, orbitAppearance: orbit.appearance, playerMotion: playerPrefs.motion,
      classicTheme: liquid.classicTheme, orbitTheme: liquid.orbitTheme,
      classicGlass: liquid.classicOptions, liquidGlass: liquid.options
    });
  }

  async function persist(payload: string) {
    // 只让一个写入在途，快速改回原值也要覆盖尚未完成的保存。
    if (writing !== null) {
      pending = payload === writing ? null : payload;
      return;
    }
    if (payload === saved) return;
    writing = payload;
    try {
      const result = await api.saveSettings(JSON.parse(payload));
      syncDesktopReady(result);
      saved = payload;
      if (serialize() === payload) {
        settings = result;
        saved = serialize();
      }
      notifySettingsSaved();
    } catch (e) {
      showError("保存设置失败", "设置没有写进配置文件。", String(e));
    } finally {
      writing = null;
      const next = pending;
      pending = null;
      if (next !== null) void persist(next);
    }
  }

  /// 任何一项改了都会触发：停顿 400 ms 后写盘，连续输入只写最后一次。
  $effect(() => {
    if (!settings) return;
    const payload = serialize();
    if (!loaded) {
      loaded = true;
      saved = payload;
      return;
    }
    if (timer) clearTimeout(timer);
    pending = null;
    if (payload === (writing ?? saved)) return;
    timer = setTimeout(() => void persist(payload), SAVE_DELAY);
  });

  // 离开页面时把还没落盘的补上。
  $effect(() => () => {
    if (timer) clearTimeout(timer);
    if (!settings || !loaded) return;
    const payload = serialize();
    void persist(payload);
  });

  onMount(load);
  import BackButton from "$lib/components/BackButton.svelte";
</script>

<div class="page" class:round={orbit.enabled}>
  <header class="head">
    <BackButton />
    <h1>{orbit.enabled ? CATEGORIES.find(item => item.id === view)?.title : ""}设置</h1>
    {#if !orbit.enabled}<span class="dim save-note">更改自动保存</span>{/if}
  </header>

  {#if settings}
  {#if orbit.enabled && view === "game"}
    <p class="scope">全局默认值 · 实例单独设置优先</p>
  {/if}
  <div class="layout">
    {#if !orbit.enabled}<aside class="rail">
      {#each CATEGORIES as category (category.id)}
        <button
          class="rail-item"
          class:active={view === category.id}
          onclick={() => (view = category.id)}>{category.title}</button>
      {/each}
    </aside>{/if}
    <div class="cards settings-cards" class:game={view==="game"}>
      {#if view === "game"}
    <section class="panel block">
      <h2>游戏默认值</h2>
      {#if !orbit.enabled}<p class="scope">单独设置过的实例优先使用自己的配置。</p>{/if}
      <div class="grid">
        <label class="orbit-field">
          <OrbitFieldIcon name="cpu" />
          <span>默认内存 (MB)</span>
          <input type="number" min="512" max="32768" step="256" bind:value={settings.memoryMb} />
        </label>
        <label class="orbit-field">
          <OrbitFieldIcon name="java" />
          <span>默认 Java</span>
          <Dropdown
            bind:value={settings.javaPath}
            label="默认 Java"
            options={[
              { value: "", label: "每次自动选择" },
              ...javas.map((java) => ({ value: java.path, label: javaLabel(java) }))
            ]}
          />
        </label>
        <label class="orbit-field">
          <OrbitFieldIcon name="window" />
          <span>游戏窗口标题</span>
          <input type="text" placeholder="默认" maxlength="128" bind:value={settings.windowTitle} />
        </label>
        <label class="orbit-field">
          <OrbitFieldIcon name="eye" />
          <span>启动器可见性</span>
          <Dropdown
            bind:value={settings.launcherVisibility}
            label="启动器可见性"
            options={[
              { value: "keep", label: "游戏启动后仍保持不变" },
              { value: "minimize", label: "游戏启动后最小化" }
            ]}
          />
        </label>
        <label class="orbit-field">
          <OrbitFieldIcon name="pulse" />
          <span>进程优先级</span>
          <Dropdown
            bind:value={settings.processPriority}
            label="进程优先级"
            options={[
              { value: "realtime", label: "实时" },
              { value: "high", label: "高" },
              { value: "above", label: "高于正常" },
              { value: "normal", label: "正常" },
              { value: "below", label: "低于正常" },
              { value: "idle", label: "低" }
            ]}
          />
        </label>
        <label class="orbit-field">
          <OrbitFieldIcon name="screen" />
          <span>窗口大小</span>
          <Dropdown
            bind:value={settings.windowSize}
            label="窗口大小"
            options={[
              { value: "default", label: "默认" },
              { value: "1280x720", label: "1280 × 720" },
              { value: "1600x900", label: "1600 × 900" },
              { value: "1920x1080", label: "1920 × 1080" }
            ]}
          />
        </label>
        <label class="switch-row orbit-field">
          <OrbitFieldIcon name="memory" />
          <span>启动游戏前进行内存优化</span>
          <Switch
            checked={settings?.memoryOptimize ?? false}
            label="启动游戏前进行内存优化"
            onchange={(value) => {
              if (settings) settings.memoryOptimize = value;
            }}
          />
        </label>
      </div>
    </section>
      {/if}
      {#if view === "download"}
    <section class="panel block">
      <h2>下载</h2>
      <label class="orbit-field">
        <OrbitFieldIcon name="network" />
        <span>加速模式</span>
        <Dropdown label="加速模式" bind:value={settings.acceleration}
          options={[
            { value: "economy", label: "节省模式" },
            { value: "smart", label: "智能加速（推荐）" },
            { value: "fast", label: "极速模式" }
          ]} />
      </label>
      <p class="dim">{settings.acceleration === "economy" ? "减少网络占用，主下载任务共用 12 个连接，单个资源最多 2 段并行。"
        : settings.acceleration === "fast" ? "适合稳定宽带，主下载任务共用 64 个连接，单个资源最多 16 段并行。遇到限流可切回智能加速。"
        : "主下载任务共用 48 个连接，单个资源最多 8 段并行。测速优选会根据近期传输速度调整线路。"}</p>
      <details class="diagnostics" bind:open={diagnostics}>
        <summary>下载诊断</summary>
        {#if statsError}
          <p class="dim">暂时无法读取下载统计。</p>
        {:else if stats}
          <div class="metric"><span>采样速度</span><strong>{byteLabel(rate)}/s</strong></div>
          <div class="metric"><span>使用中的连接额度</span><span>{stats.active} / {stats.limit}</span></div>
          <div class="metric"><span>本次启动命中资源缓存 {stats.hits} 次</span><span>节省 {byteLabel(stats.saved)}</span></div>
          {#each stats.routes as route (route.host)}
            <div class="metric"><span>{route.host}</span>
              <span>{route.slow ? "暂时降权" : byteLabel(route.speed) + "/s"}</span>
            </div>
          {:else}
            <p class="dim">暂无线路样本。下载时会自动记录，无需额外测速。</p>
          {/each}
          <p class="dim">速度仅统计已接入采样的传输。线路显示近 3 分钟内完成的请求均速估计，不代表网络带宽。</p>
        {:else}
          <p class="dim">正在读取下载统计…</p>
        {/if}
      </details>
      <div class="grid">
        <label class="orbit-field">
          <OrbitFieldIcon name="download" />
          <span>下载源策略</span>
          <Dropdown
            bind:value={settings.downloadStrategy}
            label="下载源策略"
            options={[
              { value: "sequential", label: "测速优选（默认）" },
              { value: "race", label: "两者竞速（先到先用，请求最多）" },
              { value: "official-first", label: "官方源优先" },
              { value: "mirror-first", label: "镜像源优先" },
              { value: "mirror-only", label: "仅镜像源" },
              { value: "official-only", label: "仅官方源" }
            ]}
          />
        </label>
        <label class="orbit-field">
          <OrbitFieldIcon name="network" />
          <span>代理</span>
          <Dropdown
            bind:value={settings.proxyMode}
            label="代理"
            options={[
              { value: "adaptive", label: "自适应（直连与系统代理）" },
            { value: "system", label: "跟随系统" },
              { value: "direct", label: "直连" },
              { value: "manual", label: "手动" }
            ]}
          />
        </label>
        {#if settings.proxyMode === "manual"}
          <label class="orbit-field">
            <OrbitFieldIcon name="server" />
            <span>代理地址</span>
            <input
              type="text"
              placeholder="http://127.0.0.1:12450"
              maxlength="256"
              bind:value={settings.proxyUrl}
            />
          </label>
        {/if}
        <label class="orbit-field">
          <OrbitFieldIcon name="parallel" />
          <span>同时下载的文件数（1–256）</span>
          <input type="number" min="1" max="256" bind:value={settings.concurrentDownloads} />
        </label>
        <label class="orbit-field">
          <OrbitFieldIcon name="network" />
          <span>下载协议</span>
          <Dropdown
            value={settings.useHttp2 ? "h2" : "h1"}
            label="下载协议"
            onchange={(next) => {
              if (settings) settings.useHttp2 = next === "h2";
            }}
            options={[
              { value: "h1", label: "HTTP/1.1（默认）" },
              { value: "h2", label: "HTTP/2" }
            ]}
          />
        </label>
        <label class="orbit-field">
          <OrbitFieldIcon name="speed" />
          <span>速度限制</span>
          <Dropdown
            value={String(settings.downloadSpeed)}
            label="速度限制"
            onchange={(next) => {
              if (settings) settings.downloadSpeed = Number(next);
            }}
            options={speedTierOptions()}
          />
        </label>
      </div>
      <label class="orbit-field">
        <OrbitFieldIcon name="box" />
        <span>版本隔离</span>
        <Dropdown
          value={settings.isolationMode}
          label="版本隔离"
          onchange={(next) => {
            if (settings) settings.isolationMode = next as "all" | "off";
          }}
          options={[
            { value: "all", label: "隔离版本" },
            { value: "off", label: "不隔离版本" }
          ]}
        />
      </label>
      <label class="row orbit-field">
        <input type="checkbox" bind:checked={settings.reuseGameFolders} />
        <OrbitFieldIcon name="folder" />
        <span>复用其它游戏目录和已校验的资源缓存（约 2 GB）</span>
      </label>
    </section>
    <section class="panel block">
      <h2>内容下载</h2>
      <div class="grid">
        <label class="orbit-field">
          <OrbitFieldIcon name="list" />
          <span>内容列表每页条数（10–50）</span>
          <input type="number" min="10" max="50" bind:value={settings.pageSize} />
        </label>
        <label class="orbit-field">
          <OrbitFieldIcon name="columns" />
          <span>内容页左栏宽度（25–65 %）</span>
          <input type="number" min="25" max="65" bind:value={settings.splitRatio} />
        </label>
      </div>
      <label class="orbit-field">
        <OrbitFieldIcon name="file" />
        <span>社区资源的文件名格式</span>
        <Dropdown
          value={String(settings.fileNameFormat)}
          label="社区资源的文件名格式"
          onchange={(next) => {
            if (settings) settings.fileNameFormat = Number(next);
          }}
          options={[
            { value: "0", label: "【中文名】原文件名", hint: "【钠】sodium-fabric-0.9.3.jar" },
            { value: "1", label: "[中文名] 原文件名", hint: "[钠] sodium-fabric-0.9.3.jar" },
            { value: "2", label: "中文名-原文件名", hint: "钠-sodium-fabric-0.9.3.jar" },
            { value: "3", label: "原文件名-中文名", hint: "sodium-fabric-0.9.3-钠.jar" },
            { value: "4", label: "原文件名（默认）", hint: "sodium-fabric-0.9.3.jar" }
          ]}
        />
      </label>
      <label class="orbit-field">
        <OrbitFieldIcon name="list" />
        <span>实例模组列表的排版</span>
        <Dropdown
          value={String(settings.modNameLayout)}
          label="实例模组列表的排版"
          onchange={(next) => {
            if (settings) settings.modNameLayout = Number(next);
          }}
          options={[
            { value: "0", label: "名称在上（默认）", hint: "钠 | Sodium | 0.9.3 · neoforge / sodium-fabric-0.9.3.jar" },
            { value: "1", label: "文件名在上", hint: "sodium-fabric-0.9.3.jar / 钠 | Sodium | 0.9.3 · neoforge" }
          ]}
        />
      </label>
      <label class="orbit-field">
        <OrbitFieldIcon name="link" />
        <span>装模组时缺前置怎么办</span>
        <Dropdown
          value={String(settings.missingDepsMode)}
          label="装模组时缺前置怎么办"
          onchange={(next) => {
            if (settings) settings.missingDepsMode = Number(next);
          }}
          options={[
            { value: "0", label: "弹窗询问（默认）", hint: "装完列出缺的前置，可一起装" },
            { value: "1", label: "直接下载前置", hint: "按目标版本和加载器自动挑文件装进 mods" },
            { value: "2", label: "什么都不做", hint: "只在下載页详情里显示前置" }
          ]}
        />
      </label>
      <label class="row orbit-field">
        <input type="checkbox" bind:checked={settings.askSaveLocation} />
        <OrbitFieldIcon name="folder" />
        <span>下载时询问保存位置</span>
      </label>
      <label class="row orbit-field">
        <input type="checkbox" bind:checked={settings.compatWarning} />
        <OrbitFieldIcon name="shield" />
        <span>下载的模组 / 资源包与实例版本不匹配时，给黄字提示（仍然允许下载）</span>
      </label>
      <label class="row orbit-field">
        <input type="checkbox" bind:checked={settings.ignoreQuilt} />
        <OrbitFieldIcon name="box" />
        <span>安装时忽略 Quilt（只支持 Quilt 的文件不显示；给 Fabric 也兼容的文件照常显示）</span>
      </label>
      <label class="row orbit-field">
        <input type="checkbox" bind:checked={settings.modpackInstall} />
        <OrbitFieldIcon name="box" />
        <span>整合包下载后直接安装成实例</span>
      </label>
      <label class="row orbit-field">
        <input type="checkbox" bind:checked={settings.worldExtract} />
        <OrbitFieldIcon name="download" />
        <span>世界包下载后自动解压到 saves</span>
      </label>
    </section>
      {/if}
      {#if view === "appearance"}
    <section class="panel block">
      <h2>{orbit.enabled ? "环形模式外观" : "经典模式外观"}</h2>
      <div class="mode-picker">
        <OrbitFieldIcon name="window" />
        <span>界面模式</span>
        {#each ["经典模式", "环形模式"] as label, index}
          <button class="btn" class:primary={orbit.enabled === Boolean(index)}
            aria-pressed={orbit.enabled === Boolean(index)}
            onclick={() => {
              const enabled = Boolean(index);
              if (!settings || orbit.enabled === enabled) return;
              void getCurrentWindow().setShadow(!enabled).catch(e => console.warn("切换窗口阴影失败", e));
              settings.orbitMode = orbit.enabled = enabled;
              if (!enabled) {
                liquid.classicEffects = settings.effects;
                setBallColor(settings.installBallColor);
              }
            }}>{label}</button>
        {/each}
      </div>
      <div class="theme-choice" role="group" aria-label="外观主题">
        <OrbitFieldIcon name="effects" />
        <span>外观主题</span>
        <div>
          {#each themes as item}
            <button aria-pressed={theme === item.id} onclick={() => {
              if (orbit.enabled) liquid.orbitTheme = item.id;
              else liquid.classicTheme = item.id;
            }}>
              <i class:crystal={item.id === "liquid"} aria-hidden="true"></i>
              {item.label}
              <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m3 8 3.4 3.4L13 5"/></svg>
            </button>
          {/each}
        </div>
      </div>
      <div class="grid motion">
        {#if orbit.enabled}
          <div class="motion-choice orbit-field">
            <OrbitFieldIcon name="zoom" />
            <span>环形界面缩放</span>
            <Dropdown label="环形界面缩放" value={String(orbit.appearance.scalePercent)}
              options={[60,70,80,90,100,110,125,150].map(n => ({
                value:String(n), label:n === 100 ? "100%（默认）" : n + "%"
              }))}
              onchange={value => orbit.appearance.scalePercent = Number(value)} />
          </div>
          <div class="motion-choice orbit-field">
            <OrbitFieldIcon name="density" />
            <span>内容密度</span>
            <Dropdown label="内容密度" value={orbit.appearance.density}
              options={[
                { value:"comfortable", label:"舒适" },
                { value:"standard", label:"标准" },
                { value:"compact", label:"紧凑" }
              ]}
              onchange={value => orbit.appearance.density =
                value === "comfortable" || value === "compact" ? value : "standard"} />
          </div>
        {/if}
        <div class="motion-choice orbit-field">
          <OrbitFieldIcon name="effects" />
          <span>界面效果</span>
          <Dropdown
            value={orbit.enabled ? orbit.appearance.effects : settings.effects}
            label="界面效果"
            options={EFFECTS_OPTIONS}
            onchange={(value) => {
              if (!settings) return;
              if (orbit.enabled) orbit.appearance.effects = value;
              else {
                settings.effects = value;
                liquid.classicEffects = value;
              }
            }}
          />
        </div>
        <div class="motion-choice orbit-field">
          <OrbitFieldIcon name="transition" />
          <span>页面切换</span>
          <Dropdown label="页面切换" options={TRANSITION_OPTIONS}
            value={settings.pageTransition ?? "soft"}
            disabled={(orbit.enabled ? orbit.appearance.effects : settings.effects) === "static"}
            onchange={value => {
              if (!settings) return;
              settings.pageTransition = value;
              applyPageTransition(value);
            }} />
        </div>
      </div>
      <div class="mode-picker player-choice" role="group" aria-label="角色待机">
        <OrbitFieldIcon name="pulse" />
        <span>角色待机</span>
        {#each ["gentle", "rich"] as mode}
          <button class="btn" class:primary={playerPrefs.motion === mode}
            aria-pressed={playerPrefs.motion === mode} disabled={stillPlayer}
            onclick={()=>playerPrefs.motion = mode === "rich" ? "rich" : "gentle"}>
            {mode === "rich" ? "丰富待机" : "轻微待机"}
          </button>
        {/each}
      </div>
      <p class="player-hint">{stillPlayer ? "静态模式下暂停角色动画。" : playerPrefs.motion === "rich"
        ? "环形首页和账户预览中，角色会跟随指针，偶尔挥手、环顾和换重心。"
        : "环形首页和账户预览中，角色会轻轻呼吸、摆臂，视线跟随指针。"}</p>
      {#if theme === "liquid"}
        <GlassSettings enabled={(orbit.enabled ? orbit.appearance.effects : settings.effects) === "dynamic"} />
      {/if}
      {#if orbit.enabled}
        <OrbitAppearance bind:value={orbit.appearance} />
      {:else}
        <label class="row">
          <input type="checkbox" bind:checked={settings.showSplash} />
          <span>启动时播放开场动画（{settings.effects === "static" ? "静态模式下跳过" : settings.effects === "smooth" ? "精简版 · 0.8 秒" : "完整版 · 1.8 秒"}）</span>
        </label>
        <label class="row">
          <input class="num" type="number" min="0" max="600" step="20" bind:value={settings.navSlideMs}
            disabled={settings.effects === "static"} />
          <span>导航选中块滑动时长（毫秒，0 为关闭）</span>
        </label>
      {/if}
    </section>
    {#if !orbit.enabled}
    <section class="panel block">
      <h2>下载光球</h2>
      <div class="ball-pick">
        <span class="ball-preview" style="--c: {settings.installBallColor}" aria-hidden="true"></span>
        <div class="ball-copy">
          <strong>安装光球颜色</strong>
          <p class="dim">点「安装」后飞向顶栏下载圆环的那颗球。换颜色后，球的流光和落地光晕一起变。</p>
          <div class="swatches">
            {#each ballPresets as preset (preset.value)}
              <button
                type="button"
                class="swatch"
                class:on={settings.installBallColor === preset.value}
                style="--c: {preset.value}"
                title={preset.label}
                aria-label={preset.label}
                onclick={() => {
                  if (!settings) return;
                  settings.installBallColor = preset.value;
                  setBallColor(preset.value);
                }}
              ></button>
            {/each}
            <label class="custom" title="自定义颜色">
              <input
                type="color"
                bind:value={settings.installBallColor}
                oninput={() => settings && setBallColor(settings.installBallColor)}
              />
              <span>自定义</span>
            </label>
          </div>
        </div>
      </div>
    </section>
    {/if}
      {/if}
    </div>
  </div>
  {/if}
</div>

<style>
  .diagnostics { padding: 10px 14px; border: 1px solid var(--border); border-radius: 10px; font-size: 13px; }
  .diagnostics summary { cursor: pointer; font-weight: 600; }
  .metric { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 4px 12px; margin: 8px 0; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
  .scope { font-size:13px; color:var(--text-dim); margin:-5px 0 18px; }
  .motion { margin: 16px 0; }
  .player-hint { color:var(--text-dim); font-size:12px; line-height:1.6; margin:6px 0; }
  .player-choice { padding-top:12px; border-top:1px solid var(--border); }
  .motion ~ .row + .row { margin-top:12px; }
  .motion ~ .row { justify-content:space-between; }
  .motion ~ .row input { order:1; }
  .motion-choice { display:grid; gap:6px; min-width:0; }
  .motion-choice > span { color:var(--text-2); font-size:13px; }
  .round .scope { text-align:center; font-size:var(--orbit-body); margin:-7px 0 0; }
  .save-note { margin-left:auto; font-size:13px; }
  .page:not(.round) .game .grid { gap:18px; }
  .page:not(.round) .game label span { color:var(--text); font-size:13px; }
  .page:not(.round) .game .row { border-top:1px solid var(--border); padding-top:14px; }
  .round .cards { padding:0; }
  .round .block { padding:4px 0 var(--orbit-gap); flex:none; }
  .round .grid { grid-template-columns:minmax(0,1fr); gap:0; }
  .round.page,.round .cards { gap:var(--orbit-gap); }
  .round .block:first-child > h2 { display:none; }
  .round .game .block { padding:0; }
  .round .mode-picker button { justify-content:center; }
  .round .mode-picker { gap:9px; }
  .round .motion { margin:0; }
  .round .block h2 { text-align:center; }

  .mode-picker {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-bottom: 16px;
  }
  .mode-picker span { margin-right: 6px; }
  .theme-choice, .theme-choice div, .theme-choice button {
    display:flex; align-items:center; gap:10px;
  }
  .theme-choice { flex-wrap:wrap; gap:8px 16px; margin-bottom:16px; }
  .theme-choice div { flex:1 1 248px; max-width:338px; gap:8px; }
  .theme-choice button {
    flex:1; justify-content:center; padding:9px 6px; font-size:14px; gap:7px;
    color:var(--text-2); background:var(--surface); border-radius:14px;
    border:1px solid var(--border-strong); transition:background var(--ui-fast);
  }
  .theme-choice button:hover { background:var(--surface-hover); }
  .theme-choice button[aria-pressed=true] {
    color:var(--accent); background:color-mix(in srgb,var(--accent) 12%,transparent);
    border-color:color-mix(in srgb,var(--accent) 66%,transparent);
  }
  .theme-choice svg { width:15px; stroke:currentColor; fill:none; stroke-width:2; stroke-linecap:round; }
  .theme-choice button[aria-pressed=false] svg { visibility:hidden; }
  .theme-choice i {
    width:25px; height:25px; border-radius:7px; background:
      linear-gradient(var(--accent) 0 0) center 72% / 58% 20% no-repeat, var(--panel-solid);
    box-shadow:inset 0 0 0 1px var(--border-strong);
  }
  .theme-choice i.crystal {
    border-radius:50%; background:radial-gradient(ellipse at 32% 18%,#fff 1%,transparent 27%),
      radial-gradient(ellipse at 70% 88%,var(--accent),transparent 48%),linear-gradient(135deg,#88bae9,#344660 66%,#c1efff);
    box-shadow:inset 1px 1px 2px white,inset -1px -1px 1px #fffc,0 2px 4px #0003;
  }
  .round .theme-choice { margin:0; gap:9px; }
  .round .theme-choice > span { margin-right:auto; }
  .round .theme-choice > div { flex:0 1 51%; }
  .round .theme-choice button { gap:4px; font-size:12px; }
  :global(.orbit) .rail-item.active { background: #ffe45920; }
  .switch-row {
    display: flex;
    flex-direction: row;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    grid-column: 1 / -1;
  }
  .page {
    display: flex;
    flex-direction: column;
    gap: 14px;
    height: 100%;
    min-height: 0;
    overflow: hidden;
  }
  .head {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  h1 {
    margin: 0;
    font-size: 22px;
    font-weight: 650;
  }
  h2 {
    margin: 0 0 12px;
    font-size: 15px;
    font-weight: 600;
  }
  /* 安装光球：预览球和真正飞的那颗用同一套渐变。 */
  .ball-pick {
    display: flex;
    gap: 14px;
    align-items: flex-start;
    margin-top: 14px;
    padding: 4px 0 0;
  }
  .ball-preview {
    flex: none;
    width: 38px;
    height: 38px;
    border-radius: 50%;
    background:
      radial-gradient(circle at 34% 28%, var(--text) 0%, rgba(255, 255, 255, 0) 38%),
      radial-gradient(
        circle at 50% 56%,
        color-mix(in srgb, var(--c) 38%, #05070a 62%) 0%,
        var(--c) 56%,
        color-mix(in srgb, var(--c) 42%, #ffffff 58%) 100%
      );
    box-shadow:
      0 0 16px 3px color-mix(in srgb, var(--c) 50%, transparent),
      inset 0 -4px 9px rgba(0, 0, 0, 0.38);
  }
  .ball-copy {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
  }
  .ball-copy strong {
    font-size: 13px;
    font-weight: 600;
  }
  .ball-copy p {
    margin: 0;
    font-size: 12px;
    line-height: 1.6;
  }
  .swatches {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    margin-top: 2px;
  }
  .swatch {
    width: 22px;
    height: 22px;
    border-radius: 50%;
    border: none;
    padding: 0;
    cursor: pointer;
    background: var(--c);
    box-shadow: inset 0 -3px 6px rgba(0, 0, 0, 0.35);
    outline: 2px solid transparent;
    outline-offset: 2px;
    transition:
      outline-color 0.15s ease,
      transform 0.15s ease;
  }
  .swatch:hover {
    transform: translateY(-1px);
  }
  .swatch.on {
    outline-color: var(--line-strong);
  }
  .custom {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 12px;
    color: var(--text-4);
    cursor: pointer;
  }
  .custom input {
    width: 26px;
    height: 22px;
    padding: 0;
    border: 1px solid var(--line);
    border-radius: 6px;
    background: transparent;
    cursor: pointer;
  }

  .layout {
    display: flex;
    align-items: stretch;
    gap: 16px;
    min-width: 0;
    flex: 1;
    min-height: 0;
  }
  .rail {
    flex: none;
    width: 168px;
    display: flex;
    flex-direction: column;
    gap: 2px;
    overflow-y: auto;
  }
  .rail-item {
    display: block;
    width: 100%;
    padding: 8px 10px;
    border: none;
    border-radius: 8px;
    background: transparent;
    color: var(--text-dim);
    font: inherit;
    font-size: 13px;
    text-align: left;
    cursor: pointer;
  }
  .rail-item:hover {
    background: var(--surface-2);
    color: var(--text);
  }
  .rail-item.active {
    background: rgb(120 200 120 / 0.2);
    box-shadow: inset 3px 0 0 var(--yb-green-bright);
    color: var(--text);
  }
  .cards {
    flex: 1;
    min-width: 0;
    min-height: 0;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding-right: 4px;
  }
  .block {
    padding: 16px;
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px 16px;
  }
  label {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  label.row {
    flex-direction: row;
    align-items: center;
    gap: 8px;
    grid-column: span 2;
  }
  label span {
    font-size: 12px;
    color: var(--text-dim);
  }
  label.row span {
    font-size: 13px;
    color: var(--text);
  }
  input {
    padding: 8px 10px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border);
    background: rgba(0, 0, 0, 0.32);
    color: var(--text);
    font: inherit;
    outline: none;
  }
  input.num {
    width: 96px;
    flex: none;
  }
  input[type="checkbox"] {
    width: 16px;
    height: 16px;
    padding: 0;
    accent-color: var(--yb-green);
    transition: transform var(--ui-enter) var(--ui-spring);
  }
  @media (prefers-reduced-motion: no-preference) {
    :global(html:not([data-fx="static"])) input[type="checkbox"]:active {
      transform: scale(.86);
    }
  }
  input:focus {
    border-color: var(--border-strong);
  }
  .dim {
    color: var(--text-dim);
    font-size: 12px;
    margin: 0;
    line-height: 1.7;
  }
</style>
