<script lang="ts">
  import { themes, colorsFor, type Colors, type OrbitAppearance } from "$lib/orbit-theme";
  import Switch from "./Switch.svelte";
  let { value = $bindable() }: { value: OrbitAppearance } = $props();
  const fields = [
    ["disk","中心圆"],["tile","外围模块"],["accent","选中高亮"],["text","文字与图标"],["line","轮廓线"]
  ] as const;
  function edit(key:keyof Colors,color:string) {
    value.custom = {...colorsFor(value),[key]:color};
    value.theme = "custom";
  }
  function chooseCustom() {
    value.custom ??= {...colorsFor(value)};
    value.theme = "custom";
  }
</script>

<div class="theme-row">
  <strong>环形配色</strong>
  <button class="reset" onclick={()=>{value.theme="obsidian"; value.opacity=100;}}>恢复默认配色</button>
</div>
{#each Array.from({ length: Math.ceil(themes.length / 3) }) as _, row}
  <div class="presets">
    {#each themes.slice(row * 3, row * 3 + 3) as theme}
      <button class="sample" aria-pressed={value.theme===theme.id} onclick={()=>value.theme=theme.id}>
        <i style="--base:{theme.colors.disk};--edge:{theme.colors.tile};--mark:{theme.colors.accent}"></i>
        {theme.name}
      </button>
    {/each}
  </div>
{/each}
<button class="custom" aria-pressed={value.theme==="custom"} onclick={chooseCustom}>
  <span>自定义配色</span>
  <span>{value.theme==="custom" ? "调整后自动保存" : value.custom ? "使用已保存配色 ›" : "从当前配色开始 ›"}</span>
</button>
{#if value.theme==="custom" && value.custom}
  {#each fields as [key,label]}
    <label>
      {label}
      <span class="hex">{value.custom[key]}<input type="color" aria-label={label} value={value.custom[key]}
        oninput={event=>edit(key,event.currentTarget.value)}/></span>
    </label>
  {/each}
{/if}
<label title="0% 显示背景原图，100% 完全遮住背景">背景不透明度<input type="range" min="0" max="100" bind:value={value.opacity}/><output>{value.opacity}%</output></label>
<div class="theme-row"><span>启动动画</span><Switch label="启动动画" checked={value.showSplash} onchange={v=>value.showSplash=v}/></div>

<style>
  .theme-row,.custom,label { display:flex; align-items:center; justify-content:space-between; gap:12px; min-height:calc(26px + 2 * var(--orbit-pad)); border-bottom:1px solid var(--border); }
  .custom { width:100%; }
  .reset,.custom[aria-pressed=true],.sample[aria-pressed=true] { color:var(--accent); }
  .reset,.custom span+span {font-size:13px;}
  .presets { display:grid; grid-template-columns:repeat(3,1fr); gap:8px; margin:8px 0; }
  .sample { display:flex; align-items:center; justify-content:center; gap:7px; font-size:13px; padding:9px 2px; border:1px solid var(--border); border-radius:12px; background:var(--surface); }
  .sample[aria-pressed=true],.sample:hover { border-color:var(--accent); }
  i { width:21px; height:21px; border-radius:50%; background:linear-gradient(125deg,var(--base) 43%,var(--edge) 44% 67%,var(--mark) 68%); border:1px solid #8899aa66; }
  .hex { display:flex; align-items:center; gap:10px; text-transform:uppercase; font:13px monospace; }
  input[type=color] { border:none; background:none; width:44px; height:34px; cursor:pointer; }
  input[type=range] { flex:1; min-width:40px; accent-color:var(--accent); }
  output { min-width:43px; text-align:right; }
</style>
