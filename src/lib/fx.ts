/// 脚本与 CSS 共用动效开关。
export function motionEnabled() {
  return typeof window !== "undefined" && document.documentElement.dataset.fx !== "static"
    && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export type EffectsMode = "dynamic" | "smooth" | "static";

export function effectsMode(value: string): EffectsMode {
  return value === "static" || value === "smooth" ? value : "dynamic";
}

export const EFFECTS_OPTIONS = [
  { value: "dynamic", label: "精致", hint: "细腻光影" },
  { value: "smooth", label: "流畅", hint: "轻量动效" },
  { value: "static", label: "静态", hint: "无动效" }
];

export const TRANSITION_OPTIONS = [
  { value: "soft", label: "轻柔浮现", hint: "微移缩放" },
  { value: "slide", label: "左右滑动", hint: "随导航" }
];

// 与顶栏、环形主菜单的入口顺序一致。仅在导航发生时决定入场方向。
const order = ["", "versions", "downloads", "accounts", "logs", "toolbox", "settings", "about", "tasks", "launch"];
let horizontal = false;

export function applyPageTransition(value: string) {
  horizontal = value === "slide";
}

export function prepareEntry(from: string, to: string) {
  if (from === to) return;
  const rank = (path: string) => order.indexOf(path.split("/")[1]);
  const delta = rank(to) - rank(from) || to.split("/").length - from.split("/").length;
  document.documentElement.dataset.entry = horizontal
    ? delta < 0 ? "left" : "right"
    : "soft";
}

/// 切换 <html data-fx>，同时镜像到 localStorage，供 app.html 在首帧前读取。
export function applyEffects(value: string): void {
  const mode = effectsMode(value);
  document.documentElement.dataset.fx = mode;
  try {
    localStorage.setItem("ybumcl.effects", mode);
  } catch {
    /* 隐私模式之类存不了就算了，只影响下次启动的首帧 */
  }
}
