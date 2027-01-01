import { effectsMode } from "./fx";

export type Colors = { disk: string; tile: string; accent: string; text: string; line: string };
export type OrbitAppearance = {
  scalePercent: number;
  density: "comfortable" | "standard" | "compact";
  theme: string;
  custom: Colors | null;
  opacity: number;
  effects: string;
  showSplash: boolean;
};

function palette(disk:string, tile:string, accent:string, text:string, line:string):Colors {
  return { disk, tile, accent, text, line };
}

export const themes = [
  { id:"obsidian", name:"曜石黑", colors:palette("#101419","#232a32","#ffca56","#f4f6fa","#8d9da9") },
  { id:"ice", name:"极地冰川", colors:palette("#091b30","#163754","#72daff","#effaff","#72a5ca") },
  { id:"forest", name:"翡翠森林", colors:palette("#0b201c","#173d32","#7cedb4","#edfff4","#6cb99d") },
  { id:"nebula", name:"星云紫", colors:palette("#19142e","#33284b","#d3abff","#f9f4ff","#9d8ebd") },
  { id:"ember", name:"赤焰", colors:palette("#231417","#462428","#ff9264","#fff1e8","#c78d7e") },
  { id:"moon", name:"月光白", colors:palette("#f2f5f9","#dce4ed","#34486b","#182538","#7688a2") }
];

export function readAppearance(value: OrbitAppearance | null | undefined, effects="dynamic", showSplash=true): OrbitAppearance {
  const base = themes[0].colors;
  const valid = (v:string) => /^#[0-9a-f]{6}$/i.test(v);
  const saved = value?.custom;
  const custom = saved && Object.keys(base).every(key => valid(saved[key as keyof Colors])) ? {...saved} : null;
  return {
    scalePercent: Math.max(60, Math.min(150, value?.scalePercent ?? 100)),
    density: value?.density === "comfortable" || value?.density === "compact" ? value.density : "standard",
    theme: value && (themes.some(t=>t.id===value.theme) || (value.theme==="custom" && custom)) ? value.theme : themes[0].id,
    custom,
    opacity: Math.max(0, Math.min(100, value?.opacity ?? 100)),
    effects: effectsMode(value?.effects ?? effects),
    showSplash: value?.showSplash ?? showSplash
  };
}

export function colorsFor(a: OrbitAppearance) {
  if (a.theme==="custom" && a.custom) return a.custom;
  return (themes.find(t=>t.id===a.theme) ?? themes[0]).colors;
}

export function ink(hex:string) {
  const [r,g,b] = [1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));
  return r*.299+g*.587+b*.114 > 145 ? "#101419" : "#ffffff";
}

// 下拉菜单挂在 body 上，和窗口共用同一套变量。
export function applyOrbitColors(a:OrbitAppearance) {
  const c = colorsFor(a);
  const root = document.documentElement;
  const vars:Record<string,string> = {
    "--disk":c.disk, "--tile":c.tile, "--accent":c.accent, "--text":c.text, "--rim":c.line,
    "--on-accent":ink(c.accent), "--alpha":String(a.opacity/100),
    "--yb-green":c.accent, "--yb-green-bright":c.accent,
    "--orbit-menu":c.tile, "--panel-solid":c.tile, "--card-solid":c.disk, "--bg-0":c.disk
  };
  for (const [name,pct] of Object.entries({"text-2":84,"text-3":65,"text-4":72,"text-dim":72,"tint-1":4,"tint-2":8,"tint-3":12,"tint-4":17,"line":18,"border":14,"border-strong":26,"surface":6,"surface-2":10,"surface-hover":14})) {
    vars["--"+name] = "color-mix(in srgb,"+c.text+" "+pct+"%,transparent)";
  }
  for (const [key,value] of Object.entries(vars)) root.style.setProperty(key,value);
  return () => { for (const key of Object.keys(vars)) root.style.removeProperty(key); };
}
