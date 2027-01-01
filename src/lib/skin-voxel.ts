import type { SkinViewer } from "skinview3d";
import { BufferGeometry, Float32BufferAttribute, Vector2, Vector3, type Mesh } from "three";

// skinview3d 会直接修改原始盒子的 UV 来切换粗细臂。每次换肤从原件重新生成，
// 不把上次的侧面或透明区域带进下一张皮肤。
const originals = new WeakMap<Mesh, BufferGeometry>();

export function voxelShell(
  source: BufferGeometry, scale: Vector3, thickness: number, pixels: ImageData,
): BufferGeometry {
  const pos = source.getAttribute("position");
  const normal = source.getAttribute("normal");
  const uv = source.getAttribute("uv");
  if (!source.index || pos.count !== 24 || uv.count !== 24) return source;
  // 保留盒子原有的六个面、像素颜色及透明度，仅在外层像素的开口处补侧壁。
  const positions = Array.from(pos.array);
  const normals = Array.from(normal.array);
  const uvs = Array.from(uv.array);
  const indices = Array.from(source.index.array);
  const point = (i: number) => new Vector3(pos.getX(i), pos.getY(i), pos.getZ(i));
  const tex = (i: number) => new Vector2(uv.getX(i), uv.getY(i));
  const { width, height, data } = pixels;

  for (let i = 0; i < 24; i += 4) {
    // BoxGeometry 每面的顶点依次为左上、右上、左下、右下。
    const start = point(i), origin = tex(i);
    const across = tex(i+1).sub(origin), down = tex(i+2).sub(origin);
    const count = (step: Vector2) => Math.max(1, Math.round(Math.hypot(step.x*width, step.y*height)));
    const cols = count(across), rows = count(down);
    across.divideScalar(cols);
    down.divideScalar(rows);
    const dx = point(i+1).sub(start).divideScalar(cols);
    const dy = point(i+2).sub(start).divideScalar(rows);
    // 手臂是缩放过的单位盒。将世界空间的厚度换回本地距离。
    const inward = new Vector3(normal.getX(i), normal.getY(i), normal.getZ(i))
      .multiplyScalar(-thickness).divide(scale);
    const at = (x:number, y:number) => start.clone().addScaledVector(dx,x).addScaledVector(dy,y);
    const center = (x:number,y:number) => origin.clone()
      .addScaledVector(across,x+.5).addScaledVector(down,y+.5);
    const solid = new Uint8Array(cols*rows);
    for (let y=0;y<rows;y++) for (let x=0;x<cols;x++) {
      const {x:u,y:v} = center(x,y);
      const index = Math.floor((1-v)*height)*width + Math.floor(u*width);
      solid[y*cols+x] = Number(data[4*index+3] > 8);
    }
    const wall = (a:Vector3,b:Vector3, color:Vector2) => {
      const base = positions.length/3;
      const n = b.clone().sub(a).cross(inward).normalize();
      for (const p of [a,b,b.clone().add(inward),a.clone().add(inward)]) {
        positions.push(p.x,p.y,p.z);
        normals.push(n.x,n.y,n.z);
        // 侧面只取边界像素中心，不引入透明邻居或另一块皮肤的颜色。
        uvs.push(color.x,color.y);
      }
      indices.push(base,base+1,base+2,base,base+2,base+3);
    };
    for (let y=0;y<rows;y++) for (let x=0;x<cols;x++) {
      const j = y*cols+x;
      if (!solid[j]) continue;
      const color = center(x,y);
      if (x===0 || !solid[j-1]) wall(at(x,y+1),at(x,y),color);
      if (x===cols-1 || !solid[j+1]) wall(at(x+1,y),at(x+1,y+1),color);
      if (y===0 || !solid[j-cols]) wall(at(x,y),at(x+1,y),color);
      if (y===rows-1 || !solid[j+cols]) wall(at(x+1,y+1),at(x,y+1),color);
    }
  }

  if (positions.length === pos.array.length) return source;
  const shell = new BufferGeometry();
  shell.setAttribute("position", new Float32BufferAttribute(positions,3));
  shell.setAttribute("normal", new Float32BufferAttribute(normals,3));
  shell.setAttribute("uv", new Float32BufferAttribute(uvs,2));
  shell.setIndex(indices);
  shell.computeBoundingSphere();
  return shell;
}

export function applyVoxelLayers(viewer: SkinViewer) {
  const { skin } = viewer.playerObject;
  const { head, body, rightArm, leftArm, rightLeg, leftLeg } = skin;
  const parts = [head, body, rightArm, leftArm, rightLeg, leftLeg];
  for (const part of parts) {
    const mesh = part.outerLayer as Mesh;
    if (!mesh.isMesh) continue;
    const original = originals.get(mesh) ?? mesh.geometry;
    originals.set(mesh,original);
    if (mesh.geometry !== original) {
      mesh.geometry.dispose();
      mesh.geometry = original;
    }
  }
  if (!skin.map) return;
  // 使用库已处理过镜像、旧式 64×32 皮肤的贴图。高清图保持原始正面分辨率，
  // 只限制侧面数量，避免异常大图耗尽渲染内存。
  let canvas = viewer.skinCanvas;
  if (canvas.width>128) {
    const reduced = document.createElement("canvas");
    reduced.width = reduced.height = 128;
    reduced.getContext("2d")!.drawImage(canvas,0,0,128,128);
    canvas = reduced;
  }
  const pixels = canvas.getContext("2d")?.getImageData(0,0,canvas.width,canvas.height);
  if (!pixels) return;
  for (const part of parts) {
    const mesh = part.outerLayer as Mesh;
    if (mesh.isMesh) mesh.geometry = voxelShell(mesh.geometry,mesh.scale,part===head ? .5 : .25,pixels);
  }
}
