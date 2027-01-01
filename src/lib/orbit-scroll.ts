const positions = new Map<string, number>();
const tracks = [
  ".picker .list", ".folders", ".view .scroll", ".view .details",
  ".round .cards", ".shell .cards", ".logs .box", ".launch .log", ".task-list",
  ".market", ".fav-split", ".pkg-split", ".split > .list", ".split > .detail", ".game-split .list > ul",
  ".mod-list", ".route > .cards", ".route > .fill", ".route .shader-body", ".route"
].join(",");
// 只缩放独立行。长文本、面板、嵌套列表和弹窗不作为一整块参与缩放。
const items = [
  ".orbit-field", ".resource-row", ".task-list > .task",
  ".picker .list > button", ".folders > .folder", ".view .cards > .instance", ".view .details dl > div",
  ".round .cards.list > [data-account]",
  ".settings-cards .block > :is(label,.theme-row,.glass-head,.source,.custom,.mode-picker,.theme-choice,.presets)",
  ".shell .rows > .row", ".shell :is(.doc-row,.site-card,.credit,.legal,.usage-row,.clean-row,.cache-row,.java-row)",
  ".route .scard .radio", ".route .opt", ".route .stat", ".route .servers tbody > tr",
  ".fill .ver-list > li", ".fill .cols label.row",
  ".resources .group-head", ".resources .block-dep",
  ".market > :is(.mr-item,.rail-head)", ".mr-list > li:has(> .mr-item)", ".mr-versions > li",
  ".game-split .list > ul > li", ".fav-folders > li", ".pkg-kinds li",
  ".mod-list > .mod-row", ".pack-list > .pack-row", ".save-list > .pack-row", ".files > .file"
].join(",");

export function orbitScroll(host: HTMLElement, key: string) {
  const attached = new Map<HTMLElement, { id:string; rows:Set<HTMLElement> }>();
  const nearby = new Set<HTMLElement>();
  let frame = 0;
  let scaleFrame = 0;
  const schedule = () => {
    if (key && !frame) frame = requestAnimationFrame(measure);
  };
  const resize = new ResizeObserver(entries => {
    if (entries.some(({target}) => target === host)) schedule();
    else updateRows();
  });
  const changes = new MutationObserver(schedule);
  // 只追踪视口附近的行高，内容异步加载或切换密度后重新判断。
  const visibility = new IntersectionObserver(entries => {
    for (const {target, isIntersecting} of entries) {
      const row = target as HTMLElement;
      if (isIntersecting && row.closest("[data-orbit-scroll]")) {
        nearby.add(row);
        resize.observe(row);
      } else {
        // 离开可视区后保留末次比例，否则边界上的行会放大、重新相交、再次缩小。
        resize.unobserve(row);
        nearby.delete(row);
      }
    }
    updateRows();
  }, {root:host, rootMargin:"120px 0px", scrollMargin:"120px 0px"});

  function release(row: HTMLElement) {
    resize.unobserve(row);
    nearby.delete(row);
    delete row.dataset.orbitRow;
    row.style.removeProperty("--orbit-scale");
  }

  function save(event: Event) {
    const el = event.target;
    if (!(el instanceof HTMLElement)) return;
    const entry = attached.get(el);
    if (entry && el.clientHeight) {
      positions.set(entry.id,el.scrollTop);
      if (!scaleFrame && nearby.size) scaleFrame = requestAnimationFrame(updateRows);
    }
  }

  function detach(el: HTMLElement) {
    const entry = attached.get(el);
    if (!entry) return;
    for (const row of entry.rows) {
      visibility.unobserve(row);
      release(row);
    }
    delete el.dataset.orbitScroll;
    resize.unobserve(el);
    attached.delete(el);
  }

  function measure() {
    frame = 0;
    const candidates = [...host.querySelectorAll<HTMLElement>(tracks)].filter(el =>
      el.clientHeight && !el.closest('[role="dialog"],.mask,.veil') &&
      /auto|scroll/.test(getComputedStyle(el).overflowY));
    // 同一块内容只交给最内层的滚动区。
    const visible = candidates.filter(el => !candidates.some(other => other !== el && el.contains(other)));
    for (const el of attached.keys()) if (!visible.includes(el)) detach(el);
    for (const el of visible) {
      const view = el.querySelector(".install > .list") ? "version-picker"
        : el.closest(".picker")?.querySelector("header b")?.textContent ?? el.classList[0] ?? el.tagName;
      const id = key + ":" + view;
      if (attached.get(el)?.id !== id) detach(el);
      const previous = attached.get(el);
      if (!previous) {
        el.dataset.orbitScroll = "";
        resize.observe(el);
      }
      // 日志按原始行高显示，不对数千条日志建立动画或逐行测量。
      const rows = new Set<HTMLElement>();
      if (!el.matches(".logs .box,.launch .log")) {
        for (const row of el.querySelectorAll<HTMLElement>(items)) {
          if (!row.closest('[role="dialog"],.mask,.veil,.dep-backdrop')) rows.add(row);
        }
      }
      for (const old of previous?.rows ?? []) {
        if (rows.has(old)) continue;
        visibility.unobserve(old);
        release(old);
      }
      for (const row of rows) {
        if (!previous?.rows.has(row)) visibility.observe(row);
      }
      attached.set(el,{id,rows});
      if (!previous) el.scrollTop = positions.get(id) ?? 0;
    }
    updateRows();
  }

  function updateRows() {
    cancelAnimationFrame(scaleFrame);
    scaleFrame = 0;
    // 与 OrbitPanel 共用圆心与半径。行的中心点不受自身 scale 影响。
    const radius = Math.min(innerHeight * .405, innerWidth * .305);
    if (!radius) return;
    const scales = new Map<HTMLElement, string>();
    for (const row of nearby) {
      const h = row.offsetHeight / 2;
      // 展开的大块详情保持稳定。短列表不依赖滚动进度，也按实际位置排布。
      if (!h || h > 68) continue;
      const box = row.getBoundingClientRect();
      const y = Math.abs((box.top + box.bottom - innerHeight) / 2);
      const w = row.offsetWidth / 2;
      const r = radius * .97;
      // 沿圆弧渐缩，并限制最远角的位置：(w*s)² + (y+h*s)² ≤ r²。
      const chord = Math.sqrt(Math.max(0, 1 - (y / radius) ** 2));
      const diagonal = w*w + h*h;
      const fit = (Math.sqrt(Math.max(0, diagonal*r*r - w*w*y*y)) - h*y) / diagonal;
      scales.set(row, Math.max(.56, Math.min(chord, fit)).toFixed(4));
    }
    for (const row of nearby) {
      const scale = scales.get(row);
      row.toggleAttribute("data-orbit-row", Boolean(scale));
      if (scale) row.style.setProperty("--orbit-scale",scale);
      else row.style.removeProperty("--orbit-scale");
    }
  }

  function stop() {
    cancelAnimationFrame(frame);
    cancelAnimationFrame(scaleFrame);
    frame = scaleFrame = 0;
    changes.disconnect();
    visibility.disconnect();
    resize.disconnect();
    host.removeEventListener("scroll",save,true);
    host.removeEventListener("animationend",updateRows);
    window.removeEventListener("resize",schedule);
    for (const el of attached.keys()) detach(el);
  }
  function start() {
    if (!key) return;
    changes.observe(host,{childList:true,subtree:true,attributes:true,attributeFilter:["class","hidden"]});
    resize.observe(host);
    host.addEventListener("scroll",save,true);
    host.addEventListener("animationend",updateRows);
    window.addEventListener("resize",schedule);
    schedule();
  }
  start();
  return {
    update(next:string) {
      if (next === key) return;
      stop();
      key = next;
      start();
    },
    destroy:stop
  };
}
