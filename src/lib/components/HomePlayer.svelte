<script lang="ts">
  import { onMount } from "svelte";
  import type { preview } from "$lib/skin3d";
  import type { Account } from "$lib/api";
  import { OFFICIAL_SKINS } from "$lib/official-skins";
  import HeadAvatar from "./HeadAvatar.svelte";

  let { account }: { account: Account } = $props();
  const skin = $derived(account.skin || (account.skinModel === "slim" ? OFFICIAL_SKINS[0].slim : OFFICIAL_SKINS[0].wide));
  let canvas: HTMLCanvasElement;
  let ready = $state(false);
  let viewer: ReturnType<typeof preview> | undefined;

  onMount(() => {
    let disposed = false;
    async function load() {
      const { preview } = await import("$lib/skin3d");
      if (disposed) return;
      viewer = preview(canvas,true);
      await viewer.setLook({ skin, model:account.skinModel, cape:account.cape });
      if (!disposed) ready=true;
    }
    void load().catch(()=>{
      if (disposed) return;
      viewer?.dispose();
      viewer=undefined;
      ready=false;
    });
    return ()=>{
      disposed=true;
      viewer?.dispose();
    };
  });
</script>

<div class="portrait">
  {#if !ready}<HeadAvatar {skin} size={68} fallback={account.name} />{/if}
  <canvas bind:this={canvas} class:ready aria-label={account.name + " 的角色"}
    title="拖动旋转，双击复位" ondblclick={() => viewer?.reset()}></canvas>
</div>

<style>
  .portrait { width:100%; height:100%; position:relative; display:grid; place-items:center; }
  canvas { position:absolute; inset:0; width:100%; height:100%; visibility:hidden; }
  .ready { visibility:visible; cursor:grab; }
  .ready:active { cursor:grabbing; }
</style>
