<script lang="ts">
  // 品牌标志：立方体 logo（PNG 位图，1024×1024 透明底，白色面保留）。
  // 同源文件 tools/icon/logo-1024.png 也用于生成 exe / 任务栏图标。
  import logo from "$lib/assets/logo.png";

  let { size = 40 }: { size?: number } = $props();
</script>

<img
  src={logo}
  alt="YBUMCL"
  class="logo"
  style:width="{size}px"
  style:height="{size}px"
/>

<style>
  .logo {
    display: block;
    user-select: none;
    -webkit-user-drag: none;
    object-fit: contain;
  }
</style>
