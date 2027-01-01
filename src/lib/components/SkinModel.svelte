<script lang="ts">
  import { OFFICIAL_SKINS } from "$lib/official-skins";
  import HeadAvatar from "./HeadAvatar.svelte";
  import { preview, skinImage, type SkinLook } from "$lib/skin3d";

  interface Props {
    skin?: string | null;
    model?: string | null;
    cape?: string | null;
    mode?: "model" | "image";
    height?: number;
    fill?: boolean;
  }

  let { skin = null, model = null, cape = null, mode = "model", height = 240, fill = false }: Props = $props();
  const look = $derived<SkinLook>({
    skin: skin || (model==="slim" ? OFFICIAL_SKINS[0].slim : OFFICIAL_SKINS[0].wide),
    cape, model
  });
  let canvasEl = $state<HTMLCanvasElement>();
  let src = $state<string|null>(null);
  let hot = $state(false);
  let dragging = $state(false);
  let ready = $state(false);
  let fallback = $state(false);
  let live = $state.raw<ReturnType<typeof preview>>();

  $effect(() => {
    if (mode!=="image") return;
    let alive=true;
    void skinImage(look).then(url=>{ if (alive) src=url; });
    return ()=>{alive=false;};
  });

  $effect(() => {
    if (!canvasEl) return;
    let current:ReturnType<typeof preview>;
    try {
      current=preview(canvasEl);
    } catch {
      fallback=true;
      return;
    }
    live=current;
    return ()=>{
      current.dispose();
      live=undefined;
      ready=false;
    };
  });

  $effect(() => {
    const current=live;
    if (!current) return;
    let active=true;
    void current.setLook(look).then(()=>{
      if (active) { ready=true; fallback=false; }
    }).catch(()=>{ if (active) { ready=false; fallback=true; } });
    return ()=>{active=false;};
  });

  function reset() { live?.reset(); }
</script>

{#if mode === "image"}
  <span class="wrap" style="height: {fill ? "100%" : `${height}px`}"
    onpointerenter={()=>hot=true} onpointerleave={()=>hot=false}
    onpointerdown={event=>{dragging=event.target===canvasEl;}} onlostpointercapture={()=>dragging=false}
    onpointerup={()=>dragging=false} onpointercancel={()=>dragging=false}
    ondblclick={reset} role="presentation">
    {#if src}
      <img class="shot" class:faded={ready} draggable="false" {src} alt="" />
    {:else}
      <span class="shot blank" class:faded={ready}><HeadAvatar skin={look.skin} size={68} /></span>
    {/if}
    {#if hot || dragging}<canvas class="live" class:ready bind:this={canvasEl}></canvas>{/if}
  </span>
{:else}
  <div class="host">
    {#if fallback}<HeadAvatar skin={look.skin} size={80} />{/if}
    <canvas bind:this={canvasEl} class:faded={fallback} ondblclick={reset}></canvas>
  </div>
{/if}

<style>
  .host {
    min-width:0;
    min-height:0;
    position:relative;
    width: 100%;
    height: 100%;
    display: grid;
    place-items:center;
    cursor: grab;
  }
  .host:active {
    cursor: grabbing;
  }
  .host canvas {
    position:absolute;
    inset:0;
    display: block;
    width: 100%;
    height: 100%;
    outline: none;
  }
  .wrap {
    position: relative;
    display: block;
    width: 100%;
    cursor: grab;
  }
  .wrap:active {
    cursor: grabbing;
  }
  .shot {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: contain;
    transition: opacity 120ms ease;
  }
  .shot.faded {
    opacity: 0;
  }
  .shot.blank {
    display:grid;
    place-items:center;
    border-radius: 8px;
    background: var(--tint-2);
  }
  .live {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    display: block;
    opacity: 0;
    pointer-events: none;
    outline: none;
  }
  .live.ready {
    opacity: 1;
    pointer-events: auto;
  }
</style>
