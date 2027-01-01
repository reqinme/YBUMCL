import { readAppearance } from "./orbit-theme";
import { invoke } from "@tauri-apps/api/core";
import { untrack } from "svelte";

export type MenuItem = { id: string; label: string; run: () => void };
export const orbit = $state({
  enabled: false,
  appearance: readAppearance(null),
  intro: null as boolean | null,
  opening: false,
  active: "",
  items: [] as MenuItem[]
});

// 只有退出环形模式才清空窗口区域。页面交接时保留上一帧轮廓。
export function setOrbitShape(polygons: number[][][]) {
  void invoke("set_orbit_shape", { polygons }).catch(e => console.warn("窗口轮廓", e));
}

// 宽弹窗需要额外空间，但保留切角，避免恢复系统矩形窗口。
export const dialogShape = [[
  [0,.025],[.02,0],[.98,0],[1,.025],[1,.975],[.98,1],[.02,1],[0,.975]
]];

const memory = new Map<string,string>();
export function lastSection(key: string) {
  return orbit.enabled ? memory.get(key) : undefined;
}

// 页面自己处理分类切换，沿用已有的加载、过滤和保存逻辑。
export function menu<T extends string>(items: readonly { id:T; label?:string; title?:string }[],
  active: string, select: (id:T) => void, key?:string) {
  if (!orbit.enabled) return;
  if (key) memory.set(key,active);
  orbit.active = active;
  orbit.items = items.map(item => ({
    id:item.id, label:item.label ?? item.title ?? item.id, run:() => select(item.id)
  }));
  return () => { orbit.items = []; orbit.active = ""; };
}

export function initialSection<T extends string>(key:string, items:readonly {id:T}[], fallback:T):T {
  const saved = untrack(() => lastSection(key));
  return items.find(item => item.id === saved)?.id ?? fallback;
}

export function point(radius: number, degrees: number) {
  const angle = degrees * Math.PI / 180;
  return [radius * Math.cos(angle), radius * Math.sin(angle)];
}

export function arc(radius: number, start: number, end: number) {
  const steps = Math.ceil(Math.abs(end - start));
  return Array.from({ length: steps + 1 }, (_, i) =>
    point(radius, start + (end - start) * i / steps)
  );
}

export function wedge(inner: number, outer: number, center: number, span: number) {
  const a = center - span / 2;
  const b = center + span / 2;
  return [...arc(outer, a, b), ...arc(inner, b, a)];
}

export function wedgePath(inner: number, outer: number, center: number, span: number) {
  const start = center - span / 2;
  const end = center + span / 2;
  return "M"+point(outer,start)+" A"+outer+","+outer+" 0 0 1 "+point(outer,end)
    +" L"+point(inner,end)+" A"+inner+","+inner+" 0 0 0 "+point(inner,start)+" Z";
}

// 绘制与原生裁剪共用圆角扇区算法，裁剪边缘另留抗锯齿余量。
export function roundedTile(inner:number, outer:number, center:number, span:number, corner=7) {
  const a=center-span/2, b=center+span/2;
  const r=Math.min(corner,(outer-inner)/3,inner*span*Math.PI/540);
  const inset=(radius:number)=>r*180/(Math.PI*radius);
  const points:number[][]=[];
  function bend(radius:number, angle:number, sign:number, reverse:boolean) {
    const start=point(radius,angle+sign*inset(radius));
    const end=point(radius+(radius===inner?r:-r),angle);
    const control=point(radius,angle);
    for(let i=0;i<=5;i++) {
      const t=reverse?1-i/5:i/5;
      points.push(start.map((p,j)=>p*(1-t)**2+2*t*(1-t)*control[j]+t*t*end[j]));
    }
  }
  points.push(...arc(outer,a+inset(outer),b-inset(outer)));
  bend(outer,b,-1,false);
  bend(inner,b,-1,true);
  points.push(...arc(inner,b-inset(inner),a+inset(inner)));
  bend(inner,a,1,false);
  bend(outer,a,1,true);
  return points;
}
