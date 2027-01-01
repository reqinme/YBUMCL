<script lang="ts">
  import { glassDefaults, glassOptions } from "$lib/liquid.svelte";
  import { orbit } from "$lib/orbit.svelte";
  let { enabled }: { enabled: boolean } = $props();
  const options = $derived(glassOptions(orbit.enabled));
  const sliders = [["frost","磨砂程度"],["bend","折射强度"],["motion","弹性形变"]] as const;
</script>

<div class="glass-head">
  <strong>液态玻璃</strong>
  <button class="reset" onclick={() => Object.assign(options, glassDefaults)}>恢复默认</button>
</div>
{#if enabled}
  {#if orbit.enabled}
    <div class="source">
      <span>折射来源</span>
      <div role="group" aria-label="折射来源">
        {#each ["启动器背景", "桌面背景"] as name,i}
          <button aria-pressed={options.desktop === !!i}
            onclick={() => options.desktop = !!i}>{name}</button>
        {/each}
      </div>
    </div>
    <p>环形模式的所有页面共用此设置。选择桌面背景后，仅在前台读取窗口后方的画面（可能包含其他窗口），不保存或上传。</p>
  {/if}
  {#each sliders as [key,name]}
    <label style:--fill={options[key]+"%"}><span>{name}</span>
      <input type="range" min="0" max="100" step="1" bind:value={options[key]} aria-label={name} />
      <output>{options[key]}%</output>
    </label>
  {/each}
  <p>在首页拖动玻璃看回弹，按住空格对比普通磨砂。{orbit.enabled ? "拖动 YBUMCL 字样移动窗口。" : ""}</p>
{:else}
  <p>当前使用轻量玻璃。将界面效果切换为「精致」可调节折射、磨砂和首页回弹。</p>
{/if}

<style>
  .glass-head,.source,label { display:flex; align-items:center; justify-content:space-between; gap:10px; min-height:41px; }
  :global(.orbit) :is(.glass-head,.source,label) { min-height:calc(26px + 2 * var(--orbit-pad)); }
  .glass-head { border-top:1px solid var(--border); padding-top:8px; margin-top:14px; }
  .source { flex-wrap:wrap; gap:5px 8px; }
  .source span { white-space:nowrap; }
  .reset,button[aria-pressed=true] { color:var(--accent); }
  button { font-size:13px; }
  .source div { display:flex; border-radius:14px; padding:3px; background:var(--surface); border:1px solid var(--border); }
  .source button { padding:6px 10px; border-radius:10px; }
  button[aria-pressed=true] { background:color-mix(in srgb,var(--accent) 14%,transparent); box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--accent) 28%,transparent); }
  label,.source { color:var(--text-2); font-size:14px; }
  input {
    flex:1; min-width:40px; max-width:400px; appearance:none; cursor:pointer;
    height:22px; background:transparent; border:0; padding:0;
  }
  input::-webkit-slider-runnable-track {
    height:5px; border-radius:5px;
    background:linear-gradient(to right,var(--accent) var(--fill),var(--border-strong) var(--fill));
  }
  input::-webkit-slider-thumb {
    appearance:none; margin-top:-5px; width:15px; height:15px; border-radius:50%;
    background:var(--panel-solid); border:5px solid var(--accent); transition:box-shadow var(--ui-fast);
  }
  input:hover::-webkit-slider-thumb { box-shadow:0 0 0 6px color-mix(in srgb,var(--accent) 15%,transparent); }
  output { min-width:44px; color:var(--accent); font-variant-numeric:tabular-nums; text-align:right; }
  p { font-size:12px; line-height:1.6; color:var(--text-dim); margin:4px 0 12px; }
</style>
