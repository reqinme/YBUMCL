import { currentMonitor, getCurrentWindow, LogicalSize, PhysicalPosition, PhysicalSize } from "@tauri-apps/api/window";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { announce } from "./tasks.svelte";

let classic: { size: PhysicalSize; position: PhysicalPosition; maximized: boolean } | null = null;

// 同步缩放原生窗口和 WebView，保持布局视口为 1100 × 720，圆盘与裁剪共用同一坐标系。
export async function resizeOrbit(percent: number | null) {
  if (percent === null && !classic) return;
  const win = getCurrentWindow();
  const view = getCurrentWebview();
  if (percent === null) {
    if (!classic) return;
    await view.setZoom(1);
    await win.setMinSize(new LogicalSize(960, 640));
    await win.setSize(classic.size);
    await win.setPosition(classic.position);
    if (classic.maximized) await win.maximize();
    classic = null;
    return;
  }
  const maximized = await win.isMaximized();
  if (maximized) await win.unmaximize();
  const [size, position, monitor, dpi] = await Promise.all([
    win.innerSize(), win.outerPosition(), currentMonitor(), win.scaleFactor()
  ]);
  classic ??= { size, position, maximized };
  const area = monitor?.workArea;
  const zoom = area ? Math.min(percent / 100, area.size.width / (1100 * dpi),
    area.size.height / (720 * dpi)) : percent / 100;
  const width = Math.round(1100 * dpi * zoom);
  const height = Math.round(720 * dpi * zoom);
  let x = position.x + Math.round((size.width - width) / 2);
  let y = position.y + Math.round((size.height - height) / 2);
  if (area) {
    x = Math.max(area.position.x, Math.min(x, area.position.x + area.size.width - width));
    y = Math.max(area.position.y, Math.min(y, area.position.y + area.size.height - height));
  }
  await win.setMinSize(new LogicalSize(960 * zoom, 640 * zoom));
  await win.setSize(new PhysicalSize(width, height));
  await win.setPosition(new PhysicalPosition(x, y));
  await view.setZoom(zoom);
  if (Math.round(zoom * 100) < percent) announce(`受屏幕可用空间限制，实际缩放为 ${Math.round(zoom * 100)}%`);
}
