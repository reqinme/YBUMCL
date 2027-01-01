import { SkinViewer } from "skinview3d";
import { CanvasTexture, DirectionalLight, Mesh, MeshBasicMaterial, PlaneGeometry } from "three";
import { applyVoxelLayers } from "./skin-voxel";
import { playerMotion, pose } from "./player-pose";

export type SkinLook = {
  skin: string | null;
  cape: string | null;
  model: string | null;
};

// 两脚下方共用一张柔边阴影，随相机透视变化，不为每帧另渲染阴影贴图。
function groundShadow() {
  const tile=document.createElement("canvas");
  tile.width=tile.height=64;
  const ctx=tile.getContext("2d")!;
  const shade=ctx.createRadialGradient(32,32,0,32,32,32);
  shade.addColorStop(0,"rgba(0,0,0,.42)");
  shade.addColorStop(.45,"rgba(0,0,0,.26)");
  shade.addColorStop(1,"rgba(0,0,0,0)");
  ctx.fillStyle=shade;
  ctx.fillRect(0,0,64,64);
  const shadow=new Mesh(new PlaneGeometry(19,11),new MeshBasicMaterial({
    map:new CanvasTexture(tile),transparent:true,depthWrite:false
  }));
  shadow.rotation.x=-Math.PI/2;
  shadow.position.y=-16.46;
  return shadow;
}

function createViewer(canvas:HTMLCanvasElement, mode:"home"|"account"|"image") {
  const shot=mode==="image";
  const viewer=new SkinViewer({
    canvas,
    width:shot ? 240 : canvas.clientWidth || 240,
    height:shot ? 360 : canvas.clientHeight || 360,
    pixelRatio:2,
    preserveDrawingBuffer:shot,
    enableControls:!shot,
    renderPaused:true,
    fov:26,
    zoom:.935,
  });
  // 让面光跟随观察方向。背侧补一层冷光，保留像素贴图的清晰边界。
  viewer.globalLight.intensity=2.14;
  viewer.cameraLight.intensity=0;
  const key=new DirectionalLight(0xfff7ef,1.55);
  key.position.set(-.65,.86,1.4);
  const rim=new DirectionalLight(0xcde5ff,.98);
  rim.position.set(.85,.4,-.75);
  viewer.camera.add(key,rim,key.target,rim.target);
  key.target.position.z=rim.target.position.z=-.01;
  viewer.fxaaPass.enabled=true;
  viewer.playerObject.rotation.y=mode==="home" ? -.31 : -.19;
  viewer.playerObject.add(groundShadow());
  viewer.controls.enablePan=false;
  viewer.controls.minDistance=20;
  viewer.controls.maxDistance=135;
  if (mode==="home") {
    viewer.controls.enableZoom=false;
    viewer.controls.minPolarAngle=Math.PI*.36;
    viewer.controls.maxPolarAngle=Math.PI*.64;
  }
  viewer.camera.position.y=5;
  viewer.adjustCameraDistance();
  viewer.controls.update();
  viewer.controls.saveState();
  pose(viewer,0,false);
  return viewer;
}

async function applyLook(viewer:SkinViewer,look:SkinLook) {
  if (look.skin) {
    const model=look.model==="slim" ? "slim" : look.model==="classic" ? "default" : "auto-detect";
    await viewer.loadSkin(look.skin,{model});
  } else viewer.loadSkin(null);
  if (viewer.disposed) return;
  try { applyVoxelLayers(viewer); }
  catch (error) { console.warn("外层立体化失败，保留原皮肤",error); }
  if (look.cape) {
    try { await viewer.loadCape(look.cape); }
    catch { viewer.loadCape(null); }
  } else viewer.loadCape(null);
}

function disposeViewer(viewer:SkinViewer) {
  viewer.playerObject.traverse(part=>{
    if (!(part instanceof Mesh)) return;
    part.geometry.dispose();
    if (part.material instanceof MeshBasicMaterial) {
      part.material.map?.dispose();
      part.material.dispose();
    }
  });
  viewer.composer.dispose();
  viewer.dispose();
  if (!viewer.canvas.isConnected) viewer.renderer.forceContextLoss();
}

// 卡片共享一个不播放动画的离屏画布。串行提交换肤和截图，避免同时加载的账号串图。
let shared:SkinViewer|undefined;
let queue=Promise.resolve();
const images=new Map<string,Promise<string|null>>();

export function skinImage(look:SkinLook):Promise<string|null> {
  if (!look.skin) return Promise.resolve(null);
  const key=JSON.stringify([look.skin,look.model,look.cape]);
  const previous=images.get(key);
  if (previous) return previous;
  const task=queue.then(async()=>{
    const viewer=shared ??= createViewer(document.createElement("canvas"),"image");
    await applyLook(viewer,look);
    pose(viewer,0,false);
    viewer.render();
    return viewer.canvas.toDataURL("image/png");
  }).catch(()=>{
    images.delete(key);
    return null;
  });
  queue=task.then(()=>{});
  if (images.size>=40) images.delete(images.keys().next().value!);
  images.set(key,task);
  return task;
}

export function preview(canvas:HTMLCanvasElement,home=false) {
  const viewer=createViewer(canvas,home?"home":"account");
  const motion=playerMotion(viewer);
  const box=canvas.parentElement!;
  const fit=()=>{
    const w=box.clientWidth,h=box.clientHeight;
    if (!w || !h) return;
    // 小图按两倍尺寸采样，大图控制总像素数。窗口变化不重置镜头旋转。
    const ratio=Math.max(1,Math.min(2.5,Math.max(2,devicePixelRatio),Math.sqrt(900000/(w*h))));
    if (viewer.pixelRatio!==ratio) viewer.pixelRatio=ratio;
    if (viewer.width!==w || viewer.height!==h) viewer.setSize(w,h);
    motion.resize();
  };
  const observer=new ResizeObserver(fit);
  observer.observe(box);
  fit();
  let revision=0, pending=Promise.resolve();
  return {
    reset:()=>viewer.controls.reset(),
    setLook(look:SkinLook) {
      const id=++revision;
      const task=pending.then(async()=>{
        if (id!==revision) return;
        await applyLook(viewer,look);
        if (id===revision) motion.schedule();
      });
      pending=task.catch(()=>{});
      return task;
    },
    dispose() {
      revision++;
      observer.disconnect();
      motion.dispose();
      void pending.then(()=>disposeViewer(viewer));
    }
  };
}
