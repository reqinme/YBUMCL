// 光斑以控件自身为坐标系，扇形旋转后仍跟随指针。每帧至多更新一次，离开即停。
export function glassLight(node: HTMLElement, enabled = true) {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  let frame = 0;
  let x = 0;
  let y = 0;

  function paint() {
    frame = 0;
    node.style.setProperty("--light-pos", `${x}px, ${y}px`);
  }

  function move(event: PointerEvent) {
    if (!enabled || event.pointerType === "touch" || document.documentElement.dataset.fx !== "dynamic"
      || reduce.matches || node.matches(":disabled")) return;
    x = event.offsetX;
    y = event.offsetY;
    if (!frame) frame = requestAnimationFrame(paint);
  }

  function stop() {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
  }

  node.addEventListener("pointermove", move, { passive: true });
  node.addEventListener("pointerleave", stop);
  node.addEventListener("pointercancel", stop);
  return {
    update(active: boolean) {
      enabled = active;
      if (!active) stop();
    },
    destroy() {
      stop();
      node.removeEventListener("pointermove", move);
      node.removeEventListener("pointerleave", stop);
      node.removeEventListener("pointercancel", stop);
    }
  };
}
