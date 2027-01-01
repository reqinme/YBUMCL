<script lang="ts">
  import { onMount } from "svelte";
  import { orbit } from "$lib/orbit.svelte";
  import { colorsFor } from "$lib/orbit-theme";
  import { glassOptions, liquid } from "$lib/liquid.svelte";
  import { attachGlass } from "$lib/glass-home";

  let { image, path }: { image: HTMLImageElement; path: string } = $props();
  let canvas: HTMLCanvasElement;
  let layer = $state.raw<ReturnType<typeof attachGlass>>();
  onMount(() => {
    layer = attachGlass(canvas, image);
    return () => layer?.dispose();
  });
  $effect(() => {
    // 拖动滑块和切换配色时复用画布及背景纹理。
    const options = glassOptions(orbit.enabled);
    const colors = colorsFor(orbit.appearance);
    const desktop = options.desktop && liquid.desktopReady;
    layer?.update(path, orbit.enabled, orbit.opening, { ...options, desktop }, colors.disk, colors.tile, orbit.appearance.opacity / 100);
  });
</script>

<canvas aria-hidden="true" bind:this={canvas}></canvas>

<style>
  canvas { position:absolute; inset:0; width:100%; height:100%; pointer-events:none; z-index:-1; }
  :global(.app:has(.orbit-home.intro)) canvas { animation: glass-entry 360ms ease-out 870ms both; }
  @keyframes glass-entry { from { transform:scale(.53); opacity:0; } }
  :global(.app.liquid) { isolation:isolate; }
  :global(.app.liquid .nav .links), :global(.app.liquid .dock),
  :global(.app.liquid:not(.orbit) > .main > .card), :global(.app.liquid .main.full > .launch),
  :global(.app.liquid.orbit > .frame) {
    background:transparent;
    border-color:transparent;
    box-shadow:none;
    backdrop-filter:none;
  }
  :global(.liquid .dock::before), :global(.liquid .core .glaze), :global(.liquid .core [stroke="url(#home-rim)"]) { display:none !important; }
  :global(.liquid .core .disk) { fill:transparent; }
  :global(.liquid .core .disk), :global(.liquid .dock) { cursor:grab; }
  :global(.liquid .core .disk:active), :global(.liquid .dock:active) { cursor:grabbing; }
  :global(.app.liquid .rails :is(.primary,.sub,.tools) button) {
    background:transparent;
    opacity:var(--reveal,1);
    text-shadow:0 1px 5px color-mix(in srgb,var(--disk) 78%,transparent);
  }
  :global(.app.liquid .rails button:is([aria-current],[aria-pressed=true],:hover,:focus-visible)::before) {
    content:""; position:absolute; inset:0; pointer-events:none;
    background:radial-gradient(ellipse,color-mix(in srgb,var(--accent) 24%,transparent),transparent 76%);
  }
  :global(.app.liquid .launch-surface:enabled) {
    background-image:linear-gradient(175deg,#ffffff24,transparent 48%,#0001);
    box-shadow:inset 0 1px 3px #fffc,inset 0 -2px 3px #0002,0 5px 16px #0003;
  }
  :global(.liquid .status), :global(.liquid .wordmark), :global(.liquid .dock-info) {
    text-shadow:0 1px 5px color-mix(in srgb,var(--disk,#09111c) 80%,transparent);
  }
</style>
