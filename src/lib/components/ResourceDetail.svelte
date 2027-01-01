<script lang="ts">
  import type { MrProject, MrVersion, VersionView } from "$lib/api";
  import { api } from "$lib/api";
  import { orbit } from "$lib/orbit.svelte";
  import { newestFirst } from "$lib/mod-plan";
  import { fileSupports, loaderName, type EnvironmentFilter } from "$lib/mod-files";
  import Dropdown from "./Dropdown.svelte";
  import ProjectIcon from "./ProjectIcon.svelte";

  let { project, files, target, destinations, setTarget, category, source, translation, wiki,
    loading, busy, error, retry, accept, start, action, favorite, homepage, copy, sizeText,
    back, advanced, view = $bindable(), initialGame, initialLoader }: {
    project: MrProject; files: MrVersion[]; target?: VersionView;
    destinations: {value:string; label:string}[]; setTarget:(id:string)=>void;
    category:string; source:string; translation:string|null; wiki:string|null;
    loading:boolean; busy:boolean; error:string; retry:()=>void;
    accept:(file:MrVersion)=>boolean; start:(file:MrVersion,button:HTMLButtonElement)=>void;
    action:string; favorite:()=>void; homepage:()=>void; copy:(text?:string)=>void;
    sizeText:(n:number)=>string; back:()=>void; advanced:()=>void;
    view:"summary"|"files"|"intro"; initialGame:string; initialLoader:string;
  } = $props();

  let selected = $state("");
  let game = $state("");
  let loader = $state("");
  let side = $state<EnvironmentFilter|"">("");
  let stable = $state(false);
  let count = $state(30);
  const ordered = $derived([...files].sort(newestFirst));
  const candidates = $derived(ordered.filter(accept));
  const recommendation = $derived(target ? candidates[0] : candidates.find(file =>
    (!initialGame || file.gameVersions.includes(initialGame)) &&
    (!initialLoader || file.loaders.some(l => l.toLowerCase() === initialLoader.toLowerCase()))
  ) ?? candidates[0]);
  const chosen = $derived(candidates.find(f => f.id === selected) ?? recommendation);
  const games = $derived([...new Set(files.flatMap(f => f.gameVersions))]);
  const loaders = $derived([...new Set(files.flatMap(f => f.loaders))]);
  const filtered = $derived(ordered.filter(file =>
    (!game || file.gameVersions.includes(game)) && (!loader || file.loaders.includes(loader)) &&
    (!stable || file.versionType === "release") && (!side || fileSupports(file,side))
  ).sort((a,b) => Number(accept(b)) - Number(accept(a))));
  const title = $derived(project.chineseTitle && project.chineseTitle !== project.title
    ? project.chineseTitle + " " + project.title : project.title);
  const environment = $derived([
    target?.gameVersion || chosen?.gameVersions[0],
    ...(category === "mods" && target ? target.loaders : chosen?.loaders ?? []).map(loaderName)
  ].filter(Boolean).join("  ·  "));
  const icons = {
    folder:"M2 5H10L12 8H22V20H2ZM2 11H22",
    cube:"M3 7L12 2L21 7V17L12 22L3 17ZM3 7L12 12L21 7M12 12V22",
    check:"M22 12a10 10 0 1 1-20 0a10 10 0 1 1 20 0M7 12l3 3 7-7",
    list:"M3 5H4M3 12H4M3 19H4M9 5H21M9 12H21M9 19H21",
    info:"M22 12a10 10 0 1 1-20 0a10 10 0 1 1 20 0M12 11V17M12 7V7.5",
    right:"M9 5L16 12L9 19", left:"M15 5L8 12L15 19",
    star:"M12 2L15 8.5L22 9.5L17 14.5L18.3 22L12 18.5L5.7 22L7 14.5L2 9.5L9 8.5Z",
    download:"M12 2V16M6 10L12 16L18 10M3 16V21H21V16"
  };
  function release(file:MrVersion) {
    return file.versionType === "release" ? "正式版" : file.versionType === "beta" ? "测试版" : file.versionType === "alpha" ? "预览版" : file.versionType;
  }
</script>

{#snippet icon(kind:keyof typeof icons)}
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" aria-hidden="true"><path d={icons[kind]}/></svg>
{/snippet}

<header class="identity">
  <button class="round-button" aria-label={view === "summary" ? "返回搜索结果" : "返回详情"} onclick={back}>{@render icon("left")}</button>
  <div class="title">
    <ProjectIcon {project} size={orbit.enabled ? 36 : 40}/>
    <h2 title={title}>{view === "files" ? "选择版本" : view === "intro" ? "资源介绍" : title}</h2>
  </div>
  <button class="round-button favorite" aria-label="收藏资源" title="收藏资源" onclick={favorite}>{@render icon("star")}</button>
  <p>{view === "summary" ? [project.author, source].filter(Boolean).join("　·　") : title}</p>
</header>
{#if view === "summary"}
  {#if destinations.length}
    <div class="resource-row destination">
      {@render icon("folder")}<strong>{category === "worlds" ? "存档位置" : target ? "安装到" : "下载到"}</strong>
      <Dropdown label="目标实例" value={target?.id ?? ""} options={destinations} onchange={setTarget} disabled={busy}/>
    </div>
  {/if}
  <div class="resource-row">
    {@render icon("cube")}<strong>游戏环境</strong>
    <span class="value" title={environment}>{environment || (loading ? "读取中…" : "未指定")}</span>
  </div>
  <div class="resource-row">
    {@render icon("check")}<strong>{selected ? "已选版本" : "推荐版本"}</strong>
    {#if chosen}
      <span class="value" title={chosen.fileName}>{chosen.versionNumber || chosen.name}</span>
      <em class:stable={chosen.versionType === "release"}>{release(chosen)}</em>
    {:else}
      <span class="value">{loading ? "正在匹配…" : error ? "获取失败" : "无匹配版本"}</span>
    {/if}
  </div>
  <button class="resource-row" disabled={busy || !files.length} onclick={() => view="files"}>
    {@render icon("list")}<strong>其他版本</strong><span>手动选择</span>{@render icon("right")}
  </button>
  <button class="resource-row" onclick={() => view="intro"}>
    {@render icon("info")}<strong>资源介绍</strong>{@render icon("right")}
  </button>
  <div class="submit">
    {#if !loading && !files.length}
      <button class="btn" onclick={retry}>重新获取版本</button>
      <p role="status">{error || "该项目暂无可用文件"}</p>
    {:else}
      <button class="btn primary" onclick={event => chosen && start(chosen,event.currentTarget)}
        disabled={!chosen || loading || busy}>{@render icon("download")}{busy ? "处理中…" : action}</button>
      <p role="status">{loading ? "正在获取版本列表…" : !chosen ? "没有兼容文件，请更换目标或选择下载文件夹" :
        target ? "已匹配所选实例" : category === "packs" ? "整合包" : category === "worlds" && destinations.length ? "共享存档" : "保存到下载文件夹"}
        {#if chosen && chosen.fileSize > 0} · {sizeText(chosen.fileSize)}{/if}
      </p>
    {/if}
  </div>
{:else if view === "intro"}
  <div class="info">
    <h3>{title}</h3>
    <p>{project.author} · {source} · {project.downloads.toLocaleString()} 次下载</p>
    <p>{translation || project.description || "暂无介绍"}</p>
    {#if translation && project.description && translation !== project.description}
      <details><summary>原文</summary><p>{project.description}</p></details>
    {/if}
    <div class="links">
      <button class="btn" onclick={homepage}>项目主页</button>
      {#if wiki}<button class="btn" onclick={() => api.openUrl(wiki!)}>MC 百科</button>{/if}
      <button class="btn" onclick={() => copy(project.title)}>复制名称</button>
      <button class="btn" onclick={() => copy()}>复制链接</button>
    </div>
  </div>
{:else}
  <div class="filters">
    <Dropdown label="游戏版本" bind:value={game}
      options={[{value:"",label:"游戏版本"},...games.map(value => ({value,label:value}))]}/>
    {#if loaders.length}
      <Dropdown label="加载器" bind:value={loader}
        options={[{value:"",label:"加载器"},...loaders.map(value => ({value,label:loaderName(value)}))]}/>
    {/if}
    {#if files.some(f => f.environments.length)}
      <Dropdown label="支持端" value={side} onchange={value => side=value as EnvironmentFilter|""}
        options={[{value:"",label:"支持端"},{value:"client",label:"客户端"},{value:"server",label:"服务端"},{value:"both",label:"双端"}]}/>
    {/if}
    <label><input type="checkbox" bind:checked={stable}/> 正式版</label>
  </div>
  <div class="links">
    <button class="btn" disabled={!selected} onclick={() => {selected="";view="summary";}}>恢复推荐</button>
    <button class="btn" onclick={advanced}>{category === "mods" && !orbit.enabled ? "高级管理 · 前置树" : "高级管理 · 分组浏览"}</button>
  </div>
  {#if !candidates.length && target}<p class="note">所选实例不兼容，可返回详情更换目标。</p>{/if}
  {#each filtered.slice(0,count) as file (file.id)}
    {@const valid = accept(file)}
    <button class="resource-row version" title={file.fileName} disabled={!valid} aria-pressed={chosen?.id === file.id}
      onclick={() => {selected=file.id;view="summary";}}>
      <div>
        <strong>{file.versionNumber || file.name}</strong>
        <p>{file.gameVersions.slice(0,3).join(" / ")} {file.loaders.map(loaderName).join(" / ")}</p>
        <p>{release(file)} · {file.datePublished.slice(0,10)} · {sizeText(file.fileSize)}</p>
      </div>
      <span>{!valid ? "不兼容" : selected === file.id ? "已选" : recommendation?.id === file.id ? "推荐" : "选择"}</span>
    </button>
  {:else}
    <p class="note">没有符合筛选条件的版本</p>
  {/each}
  {#if filtered.length > count}<button class="btn more" onclick={() => count+=30}>显示更多</button>{/if}
{/if}

<style>
  .identity,.submit,.info,.filters,.links,.note { width:min(100%,var(--orbit-safe-width,100%)); margin-inline:auto; }
  .identity { display:grid; grid-template-columns:34px minmax(0,1fr) 34px; align-items:center; gap:4px; padding:4px 4% 12px; }
  .identity p,.submit p,.note,.version p,.info p { color:var(--text-2); font-size:var(--orbit-body,13px); margin:0; line-height:1.5; overflow-wrap:anywhere; }
  .identity p,.note { text-align:center; grid-column:1/-1; }
  .identity p,h2,.value,.version strong { overflow:hidden; white-space:nowrap; text-overflow:ellipsis; min-width:0; }
  .title { min-width:0; display:flex; align-items:center; justify-content:center; gap:9px; }
  .title :global(.missing) { background:var(--tint-3); padding:2px; }
  .title :global(.missing .name) { color:var(--text); }
  h2 { font-size:22px; line-height:1.35; margin:0; }
  .round-button { width:32px; height:32px; border-radius:50%; border:1px solid var(--border-strong); display:grid; place-items:center; color:var(--text); padding:0; }
  .favorite { border-color:transparent; }
  svg { flex:none; }
  .resource-row { display:flex; align-items:center; min-width:0; gap:10px; width:100%; min-height:var(--orbit-row-height,50px); padding:4px 3%; border:0; border-bottom:1px solid var(--border); border-radius:0; background:none; font-size:var(--orbit-title,15px); color:var(--text); text-align:left; }
  .resource-row > strong,.version > div { flex:1; min-width:0; }
  .resource-row > strong { white-space:nowrap; }
  .value { max-width:56%; }
  .destination :global(.dropdown) { width:58%; min-width:0; }
  .destination :global(.trigger) { background:none; border:1px solid transparent; box-shadow:none; font-size:inherit; }
  .destination :global(.value) { text-align:right; flex:1; }
  .round-button:hover,button.resource-row:hover:not(:disabled),.destination :global(.trigger:hover) { background:var(--surface-hover); }
  em { font-style:normal; font-size:.84em; background:var(--surface); padding:2px 7px; border-radius:6px; white-space:nowrap; }
  em.stable { color:var(--accent); background:color-mix(in srgb,var(--accent) 13%,transparent); }
  .submit { text-align:center; padding-top:calc(10px + var(--orbit-pad,8px)); }
  .submit .btn.primary { min-width:56%; display:inline-flex; gap:10px; align-items:center; justify-content:center; font-size:calc(var(--orbit-title,15px) + 2px); font-weight:650; border-radius:14px; min-height:44px; }
  .submit p { margin:7px auto 0; max-width:75%; }
  .info { line-height:1.6; overflow-wrap:anywhere; }
  .info p { margin:8px 0; white-space:pre-wrap; }
  .links,.filters { display:flex; justify-content:center; gap:8px; align-items:center; flex-wrap:wrap; padding-bottom:10px; font-size:13px; }
  .filters :global(.dropdown) { min-width:0; flex:1 1 88px; max-width:150px; }
  .filters :global(.trigger) { font-size:13px; padding:6px; }
  .filters label { display:flex; align-items:center; white-space:nowrap; }
  /* 版本信息换行时由详情面板滚动，避免长列表把每行压到最小高度。 */
  .version { flex-shrink:0; padding-block:var(--orbit-pad,8px); }
  .version strong { display:block; }
  .version[aria-pressed=true] { color:var(--accent); background:color-mix(in srgb,var(--accent) 9%,transparent); }
  .version:disabled { opacity:.54; }
  .more { align-self:center; margin-block:10px; }
  :global(.summary) .identity { margin-top:auto; }
  :global(.summary) .submit { margin-bottom:auto; }
  :global(.orbit) .identity { width:69%; padding:1px 0 var(--orbit-gap); }
  :global(.orbit .summary) .resource-row { min-height:calc(var(--orbit-row-height) + 4px); }
  :global(.orbit) em.stable { color:#216734; background:#d1edcd; }
  :global(.orbit) .identity h2 { font-size:21px; }
  :global(.orbit) .submit .btn.primary { font-size:16px; min-height:43px; width:64%; }
  :global(.orbit) .submit p { max-width:65%; }
</style>
