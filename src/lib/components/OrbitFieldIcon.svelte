<script module lang="ts">
  const paths = {
    cpu: "M5 5H19V19H5ZM9 9H15V15H9ZM9 2V5M15 2V5M9 19V22M15 19V22M2 9H5M2 15H5M19 9H22M19 15H22",
    java: "M3 10H17V15Q17 20 12 20H8Q3 20 3 15ZM17 11H20Q24 15 17 16M9 7Q6 5 10 2M14 7Q11 5 15 2",
    window: "M2 4H22V20H2ZM2 9H22M5 6.5H6M9 6.5H10",
    eye: "M2 12Q12 -3 22 12Q12 27 2 12ZM15 12a3 3 0 1 1-6 0a3 3 0 1 1 6 0",
    pulse: "M2 12H7L10 4L14 20L17 12H22",
    screen: "M2 3H22V17H2ZM12 17V21M7 21H17",
    memory: "M2 6H22V17H2ZM6 10V13M10 10V13M14 10V13M18 10V13M6 17V20M12 17V20M18 17V20",
    download: "M12 3V15M7 10L12 15L17 10M3 15V20H21V15",
    network: "M9 3H15V9H9ZM12 9V13M5 16V13H19V16M2 16H8V21H2ZM16 16H22V21H16Z",
    server: "M3 4H21V10H3ZM3 14H21V20H3ZM6 7H8M6 17H8",
    parallel: "M6 3V20M3 17L6 20L9 17M17 3V20M14 17L17 20L20 17",
    speed: "M4 18A10 10 0 1 1 20 18H4ZM12 14L17 8",
    box: "M3 7L12 2L21 7V17L12 22L3 17ZM3 7L12 12L21 7M12 12V22",
    folder: "M2 5H10L12 8H22V20H2ZM2 11H22",
    list: "M4 5H5M4 12H5M4 19H5M9 5H21M9 12H21M9 19H21",
    columns: "M3 4H21V20H3ZM10 4V20",
    file: "M5 2H14L19 7V22H5ZM14 2V7H19M9 12H15M9 16H15",
    link: "M10 13L14 9M8 9L5 12A5 5 0 0 0 12 19L15 16M9 8L12 5A5 5 0 0 1 19 12L16 15",
    shield: "M12 2L21 6V11Q21 18 12 22Q3 18 3 11V6ZM8 12L11 15L16 9",
    zoom: "M17 10a7 7 0 1 1-14 0a7 7 0 1 1 14 0ZM15 15L21 21M7 10H13M10 7V13",
    density: "M3 5H21M3 10H21M3 15H21M3 20H21",
    effects: "M10 3L12 10L19 12L12 14L10 21L8 14L1 12L8 10ZM19 2V8M16 5H22",
    transition: "M3 7H20L16 3M21 17H4L8 21",
    terminal: "M3 5H21V19H3ZM7 9L10 12L7 15M13 15H17"
  };
</script>

<script lang="ts">
  import { orbit } from "$lib/orbit.svelte";
  let { name }: { name: keyof typeof paths } = $props();
</script>

{#if orbit.enabled}
  <svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24"
    fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
    <path d={paths[name]} />
  </svg>
{/if}

<style>
  svg { flex:none; color:var(--text-2); }
</style>
