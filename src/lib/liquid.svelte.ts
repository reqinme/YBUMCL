import type { Settings } from "./api";

export type AppearanceTheme = "original" | "liquid";
export type GlassOptions = { desktop: boolean; frost: number; bend: number; motion: number };

export const glassDefaults: GlassOptions = { desktop: false, frost: 54, bend: 78, motion: 76 };

export const liquid = $state({
  classicTheme: "liquid" as AppearanceTheme,
  orbitTheme: "liquid" as AppearanceTheme,
  classicEffects: "dynamic",
  classicOptions: { ...glassDefaults },
  options: { ...glassDefaults },
  ready: false,
  desktopReady: false,
  sampling: false
});

// 原生端以落盘设置为准。连续调整滑块会推迟自动保存，等写入成功再开始取样。
export function syncDesktopReady(saved: Settings) {
  liquid.desktopReady = saved.orbitMode && saved.orbitTheme === "liquid"
    && (saved.orbitAppearance?.effects ?? saved.effects) === "dynamic"
    && !!saved.liquidGlass?.desktop;
}

export function currentTheme(round: boolean) {
  return round ? liquid.orbitTheme : liquid.classicTheme;
}

export function glassOptions(round: boolean) {
  return round ? liquid.options : liquid.classicOptions;
}
