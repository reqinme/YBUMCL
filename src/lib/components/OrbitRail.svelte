<script lang="ts">
  import { point, wedge, wedgePath, roundedTile } from "$lib/orbit.svelte";
  import { tick } from "svelte";
  let { opening, left = false, items, select, onShapeChange }: {
    opening: boolean;
    left?: boolean;
    onShapeChange: () => void;
    items: string[];
    select: (name:string) => void;
  } = $props();

  const count = $derived(left ? 3 : 4);
  const step = $derived(96 / count);
  const direction = $derived(left ? -1 : 1);
  const base = $derived(left ? 180 : 0);
  const clip = $derived(left ? "port" : "starboard");
  let moving = $state(false);
  function setMoving(event: TransitionEvent, value: boolean) {
    if (event.target !== event.currentTarget) return;
    moving = value;
    void tick().then(onShapeChange);
  }
  let offset = $state(0);
  let slots = $state<SVGGElement[]>([]);
  const hintAngle = $derived(angle(offset ? 0 : count-1));
  let travel = 0;
  let lastWheel = 0;

  function angle(index:number) {
    return base + direction * ((index + .5) * step - 48);
  }

  function move(delta:number) {
    offset = Math.min(items.length-count, Math.max(0, offset + delta));
  }

  function wheel(event:WheelEvent) {
    if (event.ctrlKey || !event.deltaY) return;
    event.preventDefault();
    if (event.timeStamp - lastWheel > 160 || travel * event.deltaY < 0) travel = 0;
    lastWheel = event.timeStamp;
    travel += event.deltaY * (event.deltaMode ? 40 : 1);
    if (Math.abs(travel) >= 60) {
      move(Math.sign(travel));
      travel = 0;
    }
  }

  function key(event:KeyboardEvent, index:number) {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      select(items[index]);
    }
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    const delta = event.key === "ArrowDown" ? 1 : -1;
    const next = index + delta;
    if (!slots[next]) return;
    if (next < offset || next >= offset + count) move(delta);
    void tick().then(() => slots[next]?.focus());
  }
</script>

<g onwheel={wheel}>
  <clipPath id={clip}>
    <path d={wedgePath(290,424,base,96)}/>
  </clipPath>
  <g visibility="hidden" pointer-events="none">
    {#if moving}
      <polygon data-outline points={wedge(288,426,base,96.5).join(" ")}/>
    {:else}
      {#each Array(count) as _, i}
        <polygon data-outline points={roundedTile(290,424,angle(i),step-2.6,10).join(" ")}/>
      {/each}
    {/if}
  </g>
  <g clip-path={opening ? undefined : "url(#"+clip+")"}>
    <g class="rotor" style:transform={"rotate("+(-direction*step*offset)+"deg)"}
      ontransitionrun={(e) => setMoving(e,true)} ontransitionend={(e) => setMoving(e,false)}
      ontransitioncancel={(e) => setMoving(e,false)}>
      {#each items as item, i (item)}
        {@const a = angle(i)}
        {@const visible = i >= offset && i < offset + count}
        <g role="button" tabindex={visible ? 0 : -1} aria-hidden={!visible} visibility={opening && !visible ? "hidden" : undefined} bind:this={slots[i]}
          aria-label={item} onclick={() => select(item)} onkeydown={(e) => key(e,i)}>
          <g class="petal" style="--x:{point(180,a)[0]}px;--y:{point(180,a)[1]}px;--i:{(left ? 5 : 6) + i*2}">
          <polygon class="tile" points={roundedTile(290,424,a,step-2.6,10).join(" ")}/>
          <g transform={"translate("+point(356,a)+")"}>
          <g class="upright" style:transform={"rotate("+(direction*step*offset)+"deg)"}>
          <g class="label" style:scale={1-.18*Math.min(1,Math.abs(i-offset-(count-1)/2)/((count-1)/2))}>
          <path d={symbols[item]} fill="none" stroke="var(--text)" stroke-width="2.3" stroke-linejoin="round" transform="translate(-14 -32) scale(1.2)"/>
          <text y="25" font-size="19" font-weight="700" fill="var(--text)" text-anchor="middle">{item}</text>
          </g>
          </g>
          </g>
          </g>
        </g>
      {/each}
    </g>
  </g>

  <path visibility={opening ? "hidden" : undefined} pointer-events="none" d="M-7 -4L0 3L7 -4" stroke="var(--text)" stroke-width="3" fill="none"
    transform={"translate("+point(404,hintAngle)+") rotate("+(hintAngle-base+(offset?180:0))+")"}/>
</g>

<script module lang="ts">
  const symbols: Record<string,string> = {
    账户:"M7 7a5 5 0 1 0 10 0a5 5 0 1 0 -10 0 M3 22v-3q0-5 9-5t9 5v3Z",
    实例:"M2 7L12 2L22 7V17L12 22L2 17Z M2 7L12 12L22 7 M12 12V22",
    游戏目录:"M2 5H10L13 8H22V20H2Z M2 11H22",
    收藏:"M12 2L15 9L22 10L17 15L18 22L12 18L6 22L7 15L2 10L9 9Z",
    游戏下载:"M12 2V16M5 9L12 16L19 9M2 16V21H22V16",
    模组下载:"M2 2H10V10H2Z M14 14H22V22H14Z M2 14H10V22H2Z M14 6H22 M18 2V10",
    整合包:"M2 7L12 2L22 7L12 12Z M2 12L12 17L22 12 M2 17L12 22L22 17",
    资源中心:"M2 20L9 7L14 14L17 10L22 20Z M15 5H20",
    工具箱:"M2 8H22V21H2Z M8 8V4H16V8 M2 13H22 M12 11V16"
  };
</script>

<style>
  g[role] { cursor:pointer; outline:none; }
  .tile { fill:var(--tile);fill-opacity:var(--alpha); transition:fill .15s; }
  @media (prefers-reduced-motion:no-preference) { :global(html[data-fx=dynamic]) .label { transition:scale .26s ease; } :global(html[data-fx=dynamic]) .upright { transition:transform .26s cubic-bezier(.2,.75,.2,1); } }
  g[role]:is(:hover,:focus-visible) .tile { fill:color-mix(in srgb,var(--tile),var(--accent) 24%); }
  :global(html[data-fx="static"]) .rotor { transition:none; }
  .rotor { transition:transform .26s cubic-bezier(.2,.75,.2,1); }
  @media (prefers-reduced-motion:reduce) { .rotor { transition:none; } }
</style>
