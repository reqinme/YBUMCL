import { glassDefaults, liquid, type GlassOptions } from "./liquid.svelte";
import { glassRenderer, type Lens } from "./glass-renderer";
import { desktopSource } from "./glass-desktop";
import { toast } from "./toast";

class Spring {
  value=0;
  velocity=0;
  step(target:number,dt:number) {
    while (dt>0) {
      const h=Math.min(dt,.006);
      this.velocity+=((target-this.value)*320-20*this.velocity)*h;
      this.value+=h*this.velocity;
      dt-=h;
    }
    if (Math.abs(this.value-target)<.001 && Math.abs(this.velocity)<.018) {
      this.value=target;
      this.velocity=0;
      return false;
    }
    return true;
  }
}

// 画布、背景纹理和模糊缓存跟随主题，页面只提供轮廓和交互。
export function attachGlass(canvas:HTMLCanvasElement, image:HTMLImageElement) {
  const root=canvas.parentElement!;
  const settings={...glassDefaults};
  let path="", round=false, home=false, opening=false;
  let disk="", tileColor="", opacity=1;
  const reduce=matchMedia("(prefers-reduced-motion: reduce)");
  const stopEvents=new AbortController();
  const {signal}=stopEvents;
  let homeEvents:AbortController|undefined;
  const x=new Spring(), y=new Spring(), pressure=new Spring();
  let frame=0, last=0, disposed=false, resize=false, compare=false, hovered=false;
  let rippleStart=-Infinity;
  let mx=innerWidth*.35, my=innerHeight*.23;
  let drag:{id:number;x:number;y:number;target:HTMLElement}|null=null;
  let gpu:ReturnType<typeof glassRenderer>|undefined;
  let stopCapture:(()=>void)|undefined;
  let body:HTMLElement, links:HTMLElement|null, rails:HTMLElement|null;
  let offsetX=0,offsetY=0;
  const observer=new ResizeObserver(schedule);
  const railObserver=new MutationObserver(records=>{
    // 角度已在动画帧内更新。再排一次 RAF 会让玻璃错过当前帧。
    if (records.some(record=>record.attributeName==="data-glass-angle")) {
      cancelAnimationFrame(frame);
      paint(performance.now());
    } else schedule();
  });

  function schedule() {
    if (!disposed && !frame && !document.hidden) frame=requestAnimationFrame(paint);
  }

  function update(nextPath:string, nextRound:boolean, nextOpening:boolean, next:GlassOptions,
                  center:string, edge:string, alpha:number) {
    if (disposed) return;
    const changed=path!==nextPath || round!==nextRound;
    const immediate=changed || opening!==nextOpening;
    if (changed) {
      if (path && !reduce.matches) rippleStart=performance.now();
      detachView();
      path=nextPath;
      round=nextRound;
      home=path==="/";
    }
    opening=nextOpening;
    Object.assign(settings,next);
    disk=center;
    tileColor=edge;
    opacity=alpha;
    if (!gpu) {
      try { gpu=glassRenderer(canvas,image,settings); }
      catch (error) { console.warn("液态玻璃",error); fallback(); return; }
    }
    if (changed) bindView();
    syncCapture();
    if (immediate) {
      // 与新页面的 DOM 在同一次显示前提交。不能等下一帧再替换旧轮廓。
      cancelAnimationFrame(frame);
      paint(performance.now());
    } else schedule();
  }

  function moveContent(dx:number,dy:number) {
    if (offsetX===dx && offsetY===dy) return;
    body.style.translate=dx || dy ? dx+"px "+dy+"px" : "";
    offsetX=dx;
    offsetY=dy;
  }
  function classic(lenses:Lens[],dx:number,dy:number,force:number,a:number) {
    moveContent(dx,dy);
    for (const item of [body,links]) {
      if (!item) continue;
      const nav=item===links;
      const rect=item.getBoundingClientRect();
      if (!rect.width || !rect.height) continue;
      const halfW=rect.width/2,halfH=rect.height/2;
      lenses.push({
        x:rect.left+halfW,y:rect.top+halfH,halfW,halfH,
        round:nav ? halfH : home ? 22 : parseFloat(getComputedStyle(item).borderTopLeftRadius) || 0,
        depth:nav ? 15 : 30, shade:home ? 0 : nav ? .22 : .55,
        color:nav ? "#08101d" : "#081421",opacity:1,
        stretch:nav ? undefined : [1+a*.03*force+Math.abs(dx)*.001,1-a*.05*force+Math.abs(dy)*.002,dx*.001,a*.16*force]
      });
    }
    if (home && body.getAnimations().length) schedule();
  }
  function circle(lenses:Lens[],dx:number,dy:number,force:number,a:number) {
    const x=innerWidth/2,y=innerHeight/2,r=Math.min(innerHeight*.405,innerWidth*.305);
    // 原生窗口按圆形点穿。缩短受力方向的反面，保留圆弧外沿的两个抗锯齿像素。
    const sx=1-.48*Math.abs(dx)/r-.0046*Math.abs(dy)-.012*a*force;
    const sy=1-.48*Math.abs(dy)/r-.0038*Math.abs(dx)-.066*a*force;
    const scale=Math.min(sx,sy);
    if (home) body.style.scale=scale===1 ? "" : String(scale);
    moveContent(dx*.42,dy*.42);
    // 所有环形页面共用首页的玻璃深度，圆盘和外圈均不叠加内页底色。
    lenses.push({x:x+offsetX,y:y+offsetY,halfW:r,halfH:r,round:r,depth:r*.25,
      color:disk,opacity:1,stretch:[sx,sy,dx*.0008,.22*force*a]});
    // 窗口以最小化状态启动时，恢复大小后才会有轨道元素。
    if (!rails) {
      rails=root.querySelector(".rails");
      if (!rails) return;
      railObserver.observe(rails,{childList:true,subtree:true,attributes:true,attributeFilter:["data-glass-angle","class"]});
    }
    // 取导航实际的动画位置，包括反向和中途取消。收起时仅在圆盘外显示弧块。
    const moving=rails.classList.contains("turning") || rails.classList.contains("masking");
    for (const nav of rails.querySelectorAll<HTMLElement>("nav")) {
      const top=nav.classList.contains("tools");
      const secondary=nav.classList.contains("sub");
      const style=moving ? getComputedStyle(nav) : null;
      const alpha=style ? Number(style.opacity) : nav.classList.contains("folded") ? 0 : 1;
      if (moving && nav.getAnimations().some(a=>a.playState==="running")) schedule();
      if (alpha<=0) continue;
      const scale=style && style.scale!=="none" ? parseFloat(style.scale) : 1;
      const rotate=style ? parseFloat(style.rotate) || 0 : nav.classList.contains("parked") ? 42 : 0;
      const thickness=top ? .19 : secondary ? .43 : .37;
      const inside=Math.max(r+1,r*1.035*scale);
      const outside=r*(1.035+thickness)*scale;
      if (outside<=inside) continue;
      const halfW=(outside-inside)/2, radius=inside+halfW;
      const span=top ? 13.2 : 16.3;
      nav.querySelectorAll<HTMLElement>("button").forEach((el,i)=>{
        const angle=top ? -90+(i-1.5)*15+rotate : Number(el.dataset.glassAngle);
        const reveal=Number(el.style.getPropertyValue("--reveal") || 1);
        lenses.push({x,y,halfW,halfH:radius*span*Math.PI/360,
          round:Math.min(7*scale,halfW),depth:top?14:21,color:tileColor,
          opacity:alpha*reveal,arc:{angle,span,radius}});
      });
    }
  }
  function paint(now:number) {
    frame=0;
    if (!gpu || disposed || document.hidden) return;
    if (resize) { gpu.resize(); resize=false; }
    const dt=Math.max(0,Math.min(.025,(now-last)/1000));
    last=now;
    const a=reduce.matches || compare ? 0 : settings.motion/100;
    const limit=round ? 35 : 38;
    const dx=drag ? limit*Math.tanh((mx-drag.x)/limit) : 0;
    const dy=drag ? limit*Math.tanh((my-drag.y)/limit) : 0;
    const animate=[x.step(dx,dt),y.step(dy,dt),pressure.step(drag ? 1 : 0,dt)].some(Boolean);
    const lenses:Lens[]=[];
    const tx=x.value*a,ty=y.value*a;
    if (round) circle(lenses,tx,ty,Math.abs(pressure.value),a);
    else classic(lenses,Math.min(tx,innerWidth*.013),Math.min(ty,innerHeight*.019),pressure.value,a);
    const progress=Math.max(0,(now-rippleStart)/310);
    const ripple=a && progress<1 ? Math.sin(progress*Math.PI*2)*(1-progress)*a : 0;
    gpu.draw(lenses,reduce.matches?innerWidth*.35:mx,reduce.matches?innerHeight*.23:my,
      hovered&&!reduce.matches,compare,ripple,round ? opacity : -1);
    if (a && progress<1) schedule();
    liquid.ready=true;
    if (animate && a) schedule();
  }
  function pointer(e:PointerEvent) {
    if (opening || reduce.matches || (drag && e.pointerId!==drag.id)) return;
    mx=e.clientX; my=e.clientY; hovered=true;
    schedule();
  }
  function press(e:PointerEvent) {
    const el=e.target;
    if (opening || e.button!==0 || drag || !(el instanceof Element) || !body.contains(el) || !settings.motion
        || reduce.matches || compare || el.closest("a,button,input,.rail,.picker,.model,[data-tauri-drag-region]")) return;
    if (round && Math.hypot(e.clientX-innerWidth/2,e.clientY-innerHeight/2)>Math.min(innerHeight*.405,innerWidth*.305)) return;
    pointer(e);
    body.setPointerCapture(e.pointerId);
    drag={id:e.pointerId,x:mx,y:my,target:body};
    e.preventDefault();
  }
  function release(e?:PointerEvent) {
    if (!drag || (e && e.pointerId!==drag.id)) return;
    const {id,target}=drag;
    drag=null;
    if (target.hasPointerCapture(id)) target.releasePointerCapture(id);
    schedule();
  }
  function reset() {
    compare=false;
    hovered=false;
    release();
    schedule();
  }
  function detachView() {
    homeEvents?.abort();
    homeEvents=undefined;
    observer.disconnect();
    railObserver.disconnect();
    release();
    if (body && home) {
      moveContent(0,0);
      body.style.scale="";
    }
    for (const spring of [x,y,pressure]) spring.velocity=spring.value=0;
    compare=hovered=false;
    mx=innerWidth*.35;
    my=innerHeight*.23;
  }

  function bindView() {
    const surface=round ? (home ? ".orbit-home .scene" : ".frame")
      : home ? ".dock" : ".main > .card, .main.full > .launch";
    body=root.querySelector<HTMLElement>(surface) ?? root.querySelector<HTMLElement>(".main")!;
    links=round ? null : root.querySelector(".nav .links");
    rails=null;
    observer.observe(body);
    if (links) {
      observer.observe(links);
      const nav=links.closest("nav")!;
      observer.observe(nav);
      for (const el of nav.children) observer.observe(el);
    }
    if (!home) return;
    homeEvents=new AbortController();
    const {signal}=homeEvents;
    window.addEventListener("pointermove",pointer,{signal,passive:true});
    window.addEventListener("pointerdown",press,{signal});
    window.addEventListener("pointerup",release,{signal});
    window.addEventListener("pointercancel",release,{signal});
    body.addEventListener("lostpointercapture",release,{signal});
    document.addEventListener("pointerleave",()=>{hovered=false;schedule();},{signal});
    window.addEventListener("blur",reset,{signal});
    window.addEventListener("keydown",e=>{
      if (opening || e.code!=="Space" || e.repeat || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey
        || !(e.target instanceof Element) || e.target.closest("a,button,input,textarea,select,[contenteditable]")
        || root.querySelector('[role="dialog"],[role="alertdialog"]')) return;
      e.preventDefault(); compare=true; schedule();
    },{signal});
    window.addEventListener("keyup",e=>{ if (e.code==="Space") {compare=false;schedule();} },{signal});
  }

  function syncCapture() {
    // 圆盘和外圈在所有环形页面上共用同一张纹理，切页只更新玻璃轮廓。
    if (round && !opening && settings.desktop && opacity<1) {
      stopCapture ??= desktopSource(frame=>{gpu?.sample(frame);schedule();});
    } else if (stopCapture) {
      // 切回启动器背景或经典模式时，在下一次绘制前释放桌面纹理。
      stopCapture();
      stopCapture=undefined;
      gpu?.sample(null);
    }
  }

  function dispose() {
    if (disposed) return;
    disposed=true;
    stopEvents.abort();
    stopCapture?.();
    detachView();
    cancelAnimationFrame(frame);
    liquid.ready=false;
    gpu?.destroy();
  }
  function fallback() {
    if (disposed) return;
    dispose();
    toast("液态玻璃不可用，已切换到轻量显示","info",2600);
  }
  canvas.addEventListener("webglcontextlost",fallback,{signal});
  window.addEventListener("resize",()=>{resize=true;schedule();},{signal});
  document.addEventListener("visibilitychange",reset,{signal});
  reduce.addEventListener("change",reset,{signal});
  return { dispose, update };
}
