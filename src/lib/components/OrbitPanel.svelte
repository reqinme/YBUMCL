<script lang="ts">
  import { onMount, onDestroy, tick, untrack } from "svelte";
  import { devicePixelRatio } from "svelte/reactivity/window";
  import { glassLight } from "$lib/glass-light";
  import { liquid } from "$lib/liquid.svelte";
  import { motionEnabled } from "$lib/fx";
  import { getCurrentWindow } from "@tauri-apps/api/window";
  import { page } from "$app/state";
  import { beforeNavigate, goto, preloadCode } from "$app/navigation";
  import { arc, point, wedge, roundedTile, orbit, dialogShape, setOrbitShape } from "$lib/orbit.svelte";
  import { overlays, goBackPage } from "$lib/page-history.svelte";
  import { errorDialog, javaPrompt } from "$lib/dialogs.svelte";
  import { activeCount } from "$lib/tasks.svelte";

  const primary = [
    ["","主页","M2 11L12 2L22 11M5 9V22H10V15H14V22H19V9"],
    ["versions","版本","M2 7L12 2L22 7V17L12 22L2 17Z M2 7L12 12L22 7 M12 12V22"],
    ["downloads","下载","M12 2V16M5 9L12 16L19 9M2 16V21H22V16"],
    ["accounts","账户","M7 7a5 5 0 1 0 10 0a5 5 0 1 0 -10 0 M3 22v-3q0-5 9-5t9 5v3Z"],
    ["logs","日志","M5 2H15L20 7V22H5ZM14 2V8H20M9 12H16M9 16H16"],
    ["toolbox","工具","M2 8H22V21H2Z M8 8V4H16V8 M2 13H22 M12 11V16"],
    ["settings","设置","M3 7H8M12 7H21M3 17H13M17 17H21M12 7a2 2 0 1 1-4 0a2 2 0 1 1 4 0M17 17a2 2 0 1 1-4 0a2 2 0 1 1 4 0"],
    ["about","关于","M22 12A10 10 0 1 1 2 12A10 10 0 1 1 22 12M12 11V17M12 7V8"]
  ];
  const root = $derived(page.url.pathname.split("/")[1]);
  const blocked = $derived(Boolean(overlays.count || errorDialog.value || javaPrompt.value));
  // 首次挂载时就提供环形菜单的轮廓，和玻璃在同一帧显示。
  let width = $state(window.innerWidth);
  let height = $state(window.innerHeight);
  type Poly = number[][];
  const radius = $derived(Math.min(height*.405,width*.305));
  function centered(points:Poly) {
    return points.map(([x,y])=>[x+width/2,y+height/2]);
  }
  // Windows 窗口区域只支持整数像素。留出两个物理像素，让 WebView 合成半透明边缘。
  const bleed = $derived(2 / (devicePixelRatio.current || 1));
  const frame = $derived(centered(arc(radius + bleed,0,360)));
  const home = $derived(!root);
  function goHome() {
    primaryRail.center(0,true);
    if (home) window.dispatchEvent(new Event("ybmcl:home"));
    else void goto("/");
  }
  const top = [
    ["主页", primary[0][2], goHome],
    ["任务", "M9 5H21M9 12H21M9 19H21M2 4L4 6L7 2M2 11L4 13L7 9M2 19H5", () => void goto("/tasks")],
    ["最小化", "M4 13H20", () => void getCurrentWindow().minimize()],
    ["关闭", "M5 5L19 19M5 19L19 5", () => void getCurrentWindow().close()]
  ] as const;
  const shortcuts = [
    {id:"back",label:"返回",run:()=>void goBackPage()},
    {id:"logs",label:"游戏日志",run:()=>void goto("/logs?tab=game")}
  ];
  const intro = untrack(() => orbit.intro);
  let entered = $state(untrack(() => !home || intro === false || !motionEnabled()));
  let raised = $state(untrack(() => !home));
  let expanded = $state(false);
  let turning = $state(false);
  let sliding = $state(false);
  let topNav = $state<HTMLElement>();
  let rightNav = $state<HTMLElement>();
  let items = $state.raw<typeof orbit.items>([]);

  // 让合成器移动整条轨道。等待实际 CSS 过渡结束，反向、跳过和静态模式无需猜测时长。
  async function settled(nav: HTMLElement | undefined) {
    await tick();
    if (nav) await Promise.allSettled(nav.getAnimations().map(a => a.finished));
  }
  onMount(() => {
    if (entered) return;
    orbit.opening = true;
    const id = setTimeout(async () => {
      entered = true;
      await settled(topNav);
      orbit.opening = false;
    }, intro ? 1200 : 0);
    return () => { clearTimeout(id); orbit.opening = false; };
  });
  $effect(() => {
    if (!orbit.opening) entered = true;
  });

  $effect(() => {
    const toHome = home;
    const next = root==="tasks" || root==="launch" ? shortcuts : orbit.items;
    let cancelled = false;
    async function transition() {
      // 页面交接期间分类可能短暂为空，保留当前轨道等下一页注册。
      if (!toHome && !next.length) return;
      if (toHome && (expanded || sliding)) {
        sliding = true;
        expanded = false;
        await settled(rightNav);
        if (cancelled) return;
      }
      if (toHome) { sliding = false; items = []; }
      const raise = !toHome;
      if (raised !== raise || turning) {
        turning = true;
        raised = raise;
        await settled(topNav);
        if (cancelled) return;
        turning = false;
      }
      if (toHome) return;
      items = next;
      if (!expanded || sliding) {
        sliding = true;
        expanded = true;
        await settled(rightNav);
        if (!cancelled) sliding = false;
      }
    }
    untrack(() => void transition());
    return () => { cancelled = true; };
  });

  function tile(angle:number, span:number, depth:number) {
    const inner = radius*1.035;
    const points = centered(roundedTile(inner,inner+depth,angle,span));
    const [x,y] = point(inner+depth/2,angle);
    return { points, x:x+width/2, y:y+height/2 };
  }
  const topTiles = $derived(top.map((_,i) => tile(-90+(i-1.5)*15,13.2,radius*.19)));
  // 只放宽原生裁剪，按钮的可见尺寸、旋转中心与点击区域保持原样。
  function outline(angle:number, span:number, depth:number) {
    const inner = radius * 1.035;
    const extra = bleed * 180 / (Math.PI * inner);
    return centered(roundedTile(inner - bleed, inner + depth + bleed, angle, span + 2 * extra, 7 + bleed));
  }

  // 两条弧线各有独立的滚轮累计值、动画和边界。中间一格与圆心水平对齐。
  const step = 18;
  const span = step - 1.7;
  // 更换同样数量的二级菜单时，按钮轮廓不变，复用已提交的裁剪区域。
  const secondaryCount=$derived(items.length);
  // 两侧共用一次帧回调，位置一起提交给 DOM 和玻璃层。
  let railFrame=0;
  function advanceRails(now:number) {
    railFrame=0;
    primaryRail.advance(now);
    secondaryRail.advance(now);
    if (primaryRail.rolling || secondaryRail.rolling) railFrame=requestAnimationFrame(advanceRails);
  }
  onDestroy(()=>cancelAnimationFrame(railFrame));
  function rail(left:boolean) {
    const size = () => left ? primary.length : secondaryCount;
    const clamp = (index:number) => Math.max(0,Math.min(size()-1,index));
    const base = left ? 180 : 0;
    const depth = $derived(radius*(left ? .37 : .43));
    // 只在窗口尺寸变化时重算扇块，滚动时绕圆心旋转，图标与文字反向旋转。
    const style = $derived(bounds(tile(base,span,depth)));
    // 滚动时按钮之间的缝隙也接收滚轮。内缘与圆盘分开，外缘覆盖最远半格的动画。
    const track = $derived(centered(wedge(radius*1.035-bleed, radius*1.035+depth+bleed, base, 6*step)));
    const trackClip = $derived(polygon(track));
    let position = $state(0);
    let rolling = $state(false);
    let target=0, velocity=0, previous=0, travel=0, last=-Infinity;

    function center(index:number, animate=false) {
      const next = clamp(index);
      if (animate && next===target) return;
      target=next;
      travel=0;
      if (!animate || target===position || !motionEnabled()) {
        rolling=false;
        velocity=0;
        position=target;
        return;
      }
      if (!rolling) previous=performance.now();
      rolling=true;
      if (!railFrame) railFrame=requestAnimationFrame(advanceRails);
    }

    function advance(now:number) {
      if (!rolling) return;
      // 临界阻尼的解析解。连续滚动只改变目标，保留瞬时速度，反向时不越过目标。
      const dt=Math.max(0,(now-previous)/1000);
      previous=Math.max(now,previous);
      const rate=32;
      const offset=position-target;
      const decay=Math.exp(-rate*dt);
      const change=(velocity+rate*offset)*dt;
      const remaining=(offset+change)*decay;
      velocity=(velocity-rate*change)*decay;
      if (Math.abs(remaining)<.002 || remaining*offset<=0 || !motionEnabled()) {
        position=target;
        velocity=0;
        rolling=false;
      } else {
        position=clamp(target+remaining);
      }
    }

    function wheel(e:WheelEvent) {
      if (blocked || e.ctrlKey || !e.deltaY || !size()) return;
      e.preventDefault();
      if (e.timeStamp-last>180 || travel*e.deltaY<0) travel=0;
      last=e.timeStamp;
      travel+=e.deltaY*(e.deltaMode?40:1);
      if (Math.abs(travel)<55) return;
      const delta=Math.sign(travel)*Math.min(3,Math.max(1,Math.round(Math.abs(travel)/120)));
      travel=0;
      center(target+delta,true);
    }
    async function key(e:KeyboardEvent,index:number) {
      if (!["ArrowUp","ArrowDown","Home","End"].includes(e.key)) return;
      e.preventDefault();
      const nav=(e.currentTarget as HTMLElement).parentElement;
      center(e.key==="Home" ? 0 : e.key==="End" ? size()-1 : index+(e.key==="ArrowDown"?1:-1));
      await tick();
      nav?.querySelector<HTMLButtonElement>('button[data-index="'+target+'"]')?.focus({preventScroll:true});
    }

    const tiles = $derived.by(()=>{
      const mid=clamp(Math.round(position));
      const visible=[];
      // 动画经过半格时替换最外一项，任何时刻都不渲染第六块，不从另一端补位。
      for (let index=Math.max(0,mid-2); index<=Math.min(size()-1,mid+2); index++) {
        const distance=index-position;
        const rotation=(left ? -step : step)*distance;
        const reveal=Math.max(0,Math.min(1,5-2*Math.abs(distance)));
        visible.push({index,rotation,reveal,scale:1-.085*Math.abs(distance)});
      }
      return visible;
    });
    function outlines() {
      return tiles.map(t=>outline(base+t.rotation,span,depth));
    }
    return {center,advance,wheel,key,outlines,get track(){return track;},get trackClip(){return trackClip;},
      get tiles(){return tiles;},get rolling(){return rolling;},
      get style(){return style;},get depth(){return depth;}};
  }

  const primaryRail=rail(true);
  const secondaryRail=rail(false);
  // 只在轨道停稳后逐个预热可见入口，不提前挂载页面或读取游戏数据。
  const warmed = new Set<string>();
  async function warm(path:string) {
    if (warmed.has(path)) return;
    warmed.add(path);
    try { await preloadCode("/"+path); }
    catch { warmed.delete(path); }
  }
  $effect(()=>{
    if (!entered || orbit.opening || primaryRail.rolling || blocked || !window.requestIdleCallback) return;
    const current=root;
    const paths=primaryRail.tiles.map(t=>primary[t.index][0]).filter(path=>path!==current);
    let stopped=false;
    let idle=0;
    function schedule() {
      if (stopped || !paths.length) return;
      idle=requestIdleCallback(async ()=>{
        await warm(paths.shift()!);
        schedule();
      });
    }
    schedule();
    return ()=>{ stopped=true; cancelIdleCallback(idle); };
  });

  let pending = $state<number | null>(null);
  let clickFrame=0, clickTimer=0;
  function cancelClick() {
    cancelAnimationFrame(clickFrame);
    clearTimeout(clickTimer);
    pending=null;
  }
  beforeNavigate(({to})=>{
    if (pending!==null && (clickFrame || clickTimer || to?.url.pathname!=="/"+primary[pending][0])) cancelClick();
  });
  onDestroy(cancelClick);
  function selectPrimary(index:number) {
    cancelClick();
    primaryRail.center(index,true);
    const path=primary[index][0];
    if (!path && home) { goHome(); return; }
    if (!motionEnabled()) { void goto("/"+path); return; }
    pending=index;
    // 先提交高亮和轨道首帧，下一任务再挂载页面，不等整段滚动结束。
    clickFrame=requestAnimationFrame(()=>{
      clickTimer=window.setTimeout(()=>{
        if (blocked) { cancelClick(); return; }
        clickFrame=clickTimer=0;
        void goto("/"+path).finally(()=>{
          if (pending===index && !clickFrame && !clickTimer) pending=null;
        });
      },0);
    });
  }
  $effect(()=>{
    const index=primary.findIndex(([path])=>path===root);
    if (index>=0) untrack(()=>primaryRail.center(index,true));
  });
  const subIndex=$derived(items.findIndex(item=>item.id===orbit.active));
  let previousGroup="";
  $effect(()=>{
    const group=page.url.pathname;
    const index=subIndex;
    const count=items.length;
    // 过渡期间仍绘制上一页的菜单，等新菜单就绪后再定位。
    if (!count || !root || (items!==orbit.items && items!==shortcuts)) return;
    untrack(()=>secondaryRail.center(Math.max(0,index),previousGroup===group && index>=0));
    previousGroup=group;
  });
  function polygon(points:Poly,x=0,y=0) {
    return "polygon("+points.map(([a,b]) => (a-x)+"px "+(b-y)+"px").join(",")+")";
  }
  function bounds(t:{points:Poly;x:number;y:number}) {
    if (!t.points.length) return "display:none";
    const xs = t.points.map(p=>p[0]), ys = t.points.map(p=>p[1]);
    const x = Math.min(...xs), y = Math.min(...ys);
    return "left:"+x+"px;top:"+y+"px;width:"+(Math.max(...xs)-x)+"px;height:"+(Math.max(...ys)-y)+"px;clip-path:"+polygon(t.points,x,y)
      +";transform-origin:"+(width/2-x)+"px "+(height/2-y)+"px;--cx:"+(t.x-x)+"px;--cy:"+(t.y-y)+"px";
  }
  $effect(() => {
    if (!width || !height) return;
    if (blocked) { setOrbitShape(dialogShape); return; }
    // 连续滚动期间只用固定扇区，停稳后恢复逐块点穿。窗口轮廓不跟随逐帧角度。
    const sweep = (angle:number,span:number,outer:number) =>
      centered(wedge(radius+bleed+0.5,radius*outer+bleed,angle,span));
    const outlines = [frame];
    if (entered) {
      if (orbit.opening) outlines.push(sweep(180,108,1.41));
      else if (primaryRail.rolling) outlines.push(primaryRail.track);
      else outlines.push(...primaryRail.outlines());
      if (turning) outlines.push(sweep(-69,101,1.23));
      else if (orbit.opening) outlines.push(sweep(raised?-90:-48,59,1.23));
      else outlines.push(...top.map((_,i)=>outline((raised ? -90 : -48)+(i-1.5)*15,13.2,radius*.19)));
    }
    if (!turning && sliding) outlines.push(sweep(0,110,1.47));
    else if (!turning && secondaryRail.rolling) outlines.push(secondaryRail.track);
    else if (expanded && !turning) outlines.push(...secondaryRail.outlines());
    const polygons = outlines.map(poly=>poly.map(([x,y])=>[x/width,y/height]));
    setOrbitShape(polygons);
  });

</script>

<svelte:window bind:innerWidth={width} bind:innerHeight={height}/>
{#if width && height}
  {#if !home}
    <div class="frame" data-tauri-drag-region></div>
  {/if}
  <div class="rails" class:home class:turning class:masking={sliding || orbit.opening}>
  <nav class="primary" class:folded={!entered} style:--track={primaryRail.trackClip}
    aria-label="一级菜单" onwheel={primaryRail.wheel} inert={blocked || orbit.opening}>
    {#each primaryRail.tiles as t (t.index)}
      {@const i=t.index}
      {@const [path,label,icon]=primary[i]}
      <button data-index={i} data-glass-angle={180+t.rotation} class:glass-light={home} use:glassLight={home} style={primaryRail.style} style:--angle={t.rotation+"deg"} style:--reveal={t.reveal}
        style:--size={t.scale} title={label} aria-label={label} aria-current={root===path?"page":undefined}
        class:selected={pending===null ? root===path : pending===i}
        onpointerenter={()=>{if(!primaryRail.rolling) void warm(path);}}
        onkeydown={event=>primaryRail.key(event,i)} onclick={()=>selectPrimary(i)}>
        {#if !liquid.ready}<span class="wall"></span>{/if}
        <span class="face">
          <svg viewBox="0 0 24 24"><path d={icon}/></svg>
          {label}
        </span>
      </button>
    {/each}
  </nav>
  <nav bind:this={topNav} class="tools" class:parked={!raised} class:folded={!entered} aria-label="常驻菜单" inert={blocked || orbit.opening}>
    {#each topTiles as t,i}
      {@const [label,icon,run]=top[i]}
      {@const sampling = !home && label === "主页" && liquid.sampling}
      <button class:glass-light={home} use:glassLight={home && !turning} style={bounds(t)}
        title={sampling ? "主页 · 正在取样窗口后方画面，切到后台自动暂停" : label} aria-label={label} onclick={run}>
        {#if !liquid.ready}<span class="wall"></span>{/if}
        <span class="face">
          <svg viewBox="0 0 24 24"><path d={icon}/></svg>
          {#if sampling}<i class="sampling" aria-hidden="true"></i>{/if}
          {#if label==="任务" && activeCount()}<small>{activeCount()}</small>{/if}
        </span>
      </button>
    {/each}
  </nav>
  <nav bind:this={rightNav} class="sub" class:folded={!expanded} style:--track={secondaryRail.trackClip}
    aria-label="二级菜单" inert={blocked || home || !expanded || sliding} onwheel={secondaryRail.wheel}>
    {#each secondaryRail.tiles as tile (tile.index)}
      {@const item=items[tile.index]}
      <button class="secondary" data-index={tile.index} data-glass-angle={tile.rotation} aria-pressed={item.id===orbit.active}
        style={secondaryRail.style} style:--angle={tile.rotation+"deg"} style:--size={tile.scale} style:--reveal={tile.reveal} title={item.label}
        onkeydown={e=>secondaryRail.key(e,tile.index)} onclick={()=>{secondaryRail.center(tile.index,true); item.run();}}>
        {#if !liquid.ready}<span class="wall"></span>{/if}
        <span class="face label" style:width={secondaryRail.depth*.86+"px"} style:font-size={Math.min(18,Math.max(14,radius*.043))+"px"}>{item.label}</span>
      </button>
    {/each}
  </nav>
  </div>
{/if}

<style>
  .frame {
    position:absolute; left:50%; top:50%; translate:-50% -50%; z-index:-1;
    width:var(--diameter); height:var(--diameter); border-radius:50%;
    background:radial-gradient(color-mix(in srgb,var(--tile),var(--accent) 9%),var(--tile) 55%,var(--disk));
  }
  :global(.app:not(.liquid)) .frame::before, .wall {
    content:""; position:absolute; inset:0; border-radius:inherit; pointer-events:none;
    background:url("../assets/background.jpg") center/cover no-repeat;
    opacity:calc(1 - var(--alpha));
  }
  .rails, nav { position:absolute; inset:0; pointer-events:none; }
  .primary::before, .sub::before {
    content:""; position:absolute; inset:0; clip-path:var(--track); pointer-events:auto;
  }
  .rails { z-index:3; }
  .masking { mask-image:radial-gradient(circle,transparent calc(var(--diameter)*.5 - 1px),black calc(var(--diameter)*.5)); }
  .tools.parked { rotate:42deg; }
  .tools.parked .face { rotate:-42deg; }
  .folded { scale:.68; opacity:0; }
  .tools.folded { scale:.81; }
  @media (prefers-reduced-motion:no-preference) {
    /* 每侧最多五块。让 WebView 提前合成旋转的按钮和反向旋转的文字，避免首滚时重栅格化。 */
    :global(html:not([data-fx="static"])) button[data-index] { will-change:transform,opacity; }
    :global(html:not([data-fx="static"])) button[data-index] .face { will-change:transform; }
    :global(html:not([data-fx="static"])) nav {
      transition:scale 280ms cubic-bezier(.2,.78,.24,1),opacity 160ms ease,rotate 280ms cubic-bezier(.4,0,.2,1);
    }
    :global(html:not([data-fx="static"])) .tools .face { transition:rotate 280ms cubic-bezier(.4,0,.2,1), transform var(--ui-enter) var(--ui-spring); }
    :global(html:not([data-fx="static"])) .sub.folded { transition:scale 190ms ease-in,opacity 180ms ease-in; }
  }
  button {
    position:absolute; pointer-events:auto; padding:0; border:0;
    background:linear-gradient(145deg,color-mix(in srgb,var(--tile),white 5%),var(--disk));
    color:var(--text); font-weight:650; opacity:var(--reveal,1);
  }
  button[data-index] { rotate:var(--angle); }
  button[data-index] .face { rotate:calc(-1 * var(--angle)); scale:var(--size); }
  .face {
    position:absolute; top:var(--cy); left:var(--cx); translate:-50% -50%;
    width:max-content; display:grid; justify-items:center; gap:3px;
    font-size:clamp(12px,calc(var(--diameter)*.0245),18px);
  }
  svg { width:calc(var(--diameter)*.041); aspect-ratio:1; fill:none; stroke:currentColor; stroke-width:1.8; stroke-linejoin:round; stroke-linecap:round; }
  .label { overflow:hidden; overflow-wrap:anywhere; display:-webkit-box; -webkit-line-clamp:2; line-clamp:2; -webkit-box-orient:vertical; line-height:1.18; }
  small { position:absolute; top:-32%; left:100%; color:var(--accent); }
  .sampling { position:absolute; top:0; left:108%; width:clamp(4px,calc(var(--diameter)*.009),7px); aspect-ratio:1; border-radius:50%; background:var(--accent); }
  button:is(:hover,:focus-visible) { background:color-mix(in srgb,var(--tile),var(--accent) 17%); }
  button.selected,button[aria-pressed=true] {
    background:linear-gradient(145deg,color-mix(in srgb,var(--tile),var(--accent) 29%),color-mix(in srgb,var(--disk),var(--accent) 10%));
    color:var(--accent);
  }
  .home button { --light-strength:.14; }
  .home button::before {
    content:""; position:absolute; inset:0; pointer-events:none;
    background:linear-gradient(150deg, color-mix(in srgb,var(--text) 8%,transparent),transparent 52%);
  }
  .home .primary .face { transition: transform var(--ui-enter) var(--ui-spring); }
  @media (prefers-reduced-motion:no-preference) {
    :global(html:not([data-fx="static"])) .home button:hover .face { transform:scale(1.055); }
    :global(html:not([data-fx="static"])) .home button:active .face { transform:scale(.94); }
  }
  button:focus-visible { filter:brightness(1.4); }
</style>
