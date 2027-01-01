import type { SkinViewer } from "skinview3d";
import { motionEnabled } from "./fx";
import { playerPrefs } from "./settings-live.svelte";

function smooth(value:number) {
  const t=Math.max(0,Math.min(1,value));
  return t*t*(3-2*t);
}

// 在原有关节上改变站姿。脚落在同一高度，呼吸时只让腰线以上略微起伏。
export function pose(view:SkinViewer, time:number, rich:boolean, gazeX=0, gazeY=0) {
  const {skin,cape}=view.playerObject;
  const {head,body,leftArm,rightArm,leftLeg,rightLeg}=skin;
  const breath=Math.sin(time*1.77);
  const sway=Math.sin(time*1.32);
  const phase=time%18;
  const wave=rich ? smooth((phase-2.5)/.72)*smooth((5.4-phase)/.8) : 0;
  const glance=rich ? smooth((phase-9)/1.1)*smooth((13.6-phase)/1.3) : 0;
  const shift=rich ? Math.sin(time*.77)*.26 : 0;
  const lift=breath*.12;
  body.scale.y=1+lift/12;
  body.position.y=-6+lift*.5;
  body.position.x=shift;
  head.position.set(shift,lift,0);
  head.rotation.set(.025+gazeY*.18-.045*wave+.023*breath,
    .075+gazeX*.37+glance*.36*Math.cos((phase-10)*1.35),
    -.024*wave+.018*glance,"YXZ");
  leftArm.position.set(5+shift,-2+lift,0);
  rightArm.position.set(-5+shift,-2+lift,0);
  const spread=.105+.018*breath;
  const salute=2.27+.22*Math.sin((phase-3.1)*8);
  leftArm.rotation.set(-.075+.04*sway-.88*wave,0,spread+wave*salute,"ZXY");
  rightArm.rotation.set(.06-.04*sway,.025,-spread-.055*wave,"ZXY");
  leftLeg.position.x=2.04;
  rightLeg.position.x=-2.04;
  leftLeg.rotation.set(-.04,.045,.023);
  rightLeg.rotation.set(.04,-.045,-.023);
  cape.position.y=8+lift;
  cape.rotation.x=.215+.018*breath+.075*wave;
}

// 一次只排一个绘制任务。待机限频，拖动控制器与快速转头按屏幕刷新。
export function playerMotion(view:SkinViewer) {
  const canvas=view.canvas;
  const reduce=matchMedia("(prefers-reduced-motion: reduce)");
  const controller=new AbortController();
  const {signal}=controller;
  let visible=false, drag=false, frame=0, timer=0, disposed=false;
  let time=0, last=0, x=0, y=0, tx=0, ty=0;
  let bounds:DOMRect|undefined;
  const active=()=>visible && !document.hidden && document.hasFocus() && motionEnabled();
  function draw(now:number) {
    frame=0;
    if (disposed || view.renderer.getContext().isContextLost()) return;
    const playing=active();
    const dt=last ? Math.min(.1,(now-last)/1000) : 0;
    last=now;
    if (playing) {
      time+=dt;
      const a=1-Math.exp(-dt*9);
      x+=(tx-x)*a; y+=(ty-y)*a;
    } else {
      x=y=tx=ty=0;
      time=0;
    }
    const rich=playing && playerPrefs.motion==="rich";
    pose(view,time,rich,x,y);
    view.render();
    if (!playing || drag) return;
    const looking=Math.abs(x-tx)+Math.abs(y-ty)>.01;
    const waving=rich && time%18>2.4 && time%18<5.5;
    const light=document.documentElement.dataset.fx==="smooth";
    const delay=looking || waving ? (light ? 24 : 10) : (light ? 62 : 38);
    timer=window.setTimeout(schedule,delay);
  }
  function schedule() {
    clearTimeout(timer);
    if (!frame && !disposed && visible && !document.hidden) frame=requestAnimationFrame(draw);
  }
  function pointer(e:PointerEvent) {
    if (drag || e.pointerType==="touch" || !active()) return;
    const b=bounds ??=canvas.getBoundingClientRect();
    const side=Math.max(84,b.height*.83);
    tx=Math.tanh((e.clientX-b.left-b.width*.5)/side);
    ty=Math.tanh((e.clientY-b.top-b.height*.2)/side);
    // 指针高频上报时，保留最后一次目标，避免每个事件都驱动模型重画。
    if (performance.now()-last>12) schedule();
  }
  function center() { tx=ty=0; schedule(); }
  function start() { drag=true; center(); }
  function end() { drag=false; last=0; schedule(); }
  function sync() {
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    frame=last=0;
    bounds=undefined;
    drag=false;
    center();
  }
  const io=new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;sync();});
  io.observe(canvas);
  const fx=new MutationObserver(sync);
  fx.observe(document.documentElement,{attributeFilter:["data-fx"]});
  reduce.addEventListener("change",sync,{signal});
  document.addEventListener("visibilitychange",sync,{signal});
  window.addEventListener("focus",sync,{signal});
  window.addEventListener("blur",sync,{signal});
  window.addEventListener("pointermove",pointer,{passive:true,signal});
  document.addEventListener("pointerleave",center,{signal});
  document.addEventListener("scroll",()=>{bounds=undefined;},{capture:true,passive:true,signal});
  canvas.addEventListener("webglcontextrestored",sync,{signal});
  view.controls.addEventListener("change",schedule);
  view.controls.addEventListener("start",start);
  view.controls.addEventListener("end",end);
  return {
    schedule,
    resize:()=>{bounds=undefined; schedule();},
    dispose() {
      disposed=true;
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      controller.abort();
      view.controls.removeEventListener("change",schedule);
      view.controls.removeEventListener("start",start);
      view.controls.removeEventListener("end",end);
      io.disconnect();
      fx.disconnect();
    }
  };
}
