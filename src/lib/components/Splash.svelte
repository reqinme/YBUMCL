<script lang="ts">
  import { onMount } from "svelte";
  import logo from "$lib/assets/logo.png";
  import { motionEnabled } from "$lib/fx";

  let { simple, onfinish }: { simple: boolean; onfinish: () => void } = $props();
  let splash: HTMLDivElement;
  let mark: HTMLDivElement;
  let route = $state("");

  onMount(() => {
    const target = document.querySelector(".nav .brand .logo");
    let disabled = false;
    try {
      disabled = localStorage.getItem("ybumcl.splash") === "off";
    } catch { /* 无本地存储时沿用启动器设置 */ }
    if (!target || !motionEnabled() || disabled) {
      onfinish();
      return;
    }

    // 轨迹和尾光共用一条曲线。用未缩放的布局宽度计算终点，窗口变化时重新对齐。
    const measure = () => {
      const box = target.getBoundingClientRect();
      const cx = splash.clientWidth / 2;
      const cy = splash.clientHeight * .43;
      const x = box.left + box.width / 2;
      const y = box.top + box.height / 2;
      route = ["M", cx, cy, "C", cx * .65, cy, cx * .55, y, x, y].join(" ");
      splash.style.setProperty("--landing", String(box.width / mark.offsetWidth));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(splash);
    observer.observe(target);
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const skip = (e: KeyboardEvent) => {
      if (!["Escape", "Enter", " ", "Tab"].includes(e.key)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      onfinish();
    };
    reduced.addEventListener("change", onfinish);
    window.addEventListener("keydown", skip, true);
    const fallback = window.setTimeout(onfinish, 3500);
    return () => {
      clearTimeout(fallback);
      observer.disconnect();
      reduced.removeEventListener("change", onfinish);
      window.removeEventListener("keydown", skip, true);
    };
  });
</script>

{#snippet pane(id: string, color: string)}
  <use href={"#" + id} class="depth" y="10" />
  <use href={"#" + id} class="surface" fill={"url(#" + color + ")"} />
  <use href={"#" + id} class="trace" />
{/snippet}

<div class="splash" class:simple bind:this={splash}>
  <div class="veil" onanimationend={onfinish}></div>
  {#if !simple}
    <svg class="wake" aria-hidden="true">
      <defs>
        <linearGradient id="tail" x1="1" x2="0">
          <stop stop-color="#8bfecf" stop-opacity="0" />
          <stop offset=".55" stop-color="#89ffdb" stop-opacity=".65" />
          <stop offset="1" stop-color="#f0fffa" />
        </linearGradient>
      </defs>
      <path d={route} pathLength="1" />
    </svg>
  {/if}
  <div class="mark" bind:this={mark} style:offset-path={'path("' + route + '")'} aria-hidden="true">
    {#if !simple}
      <svg class="glass" viewBox="0 0 1024 1024" fill="none" stroke-linejoin="round">
        <defs>
          <!-- 按 logo.png 的 1024 坐标拆面，拼合后与导航位图重合。 -->
          <path id="cap" pathLength="1" d="M176 256 512 102 886 273 713 352 637 318 743 263 512 159 286 261 344 286 292 309Z"/>
          <path id="gem" pathLength="1" d="M389 254 514 197 640 256 514 313Z"/>
          <path id="rim" pathLength="1" d="M140 271 260 325V481L192 451V490L260 521V677L192 647V700L514 842 545 829V650L514 664V578L545 565V427L318 322 370 295 604 400V538L634 526V612L604 626V803L638 790V860L512 914 140 750V568L209 597V549L140 518V390L201 415V373L140 345Z"/>
          <path id="left" pathLength="1" d="M285 337 515 439V525L447 495V548L514 578V664L447 634V702L514 732V817L295 720V454L359 481V663L375 670V477L285 437Z"/>
          <path id="right" pathLength="1" fill-rule="evenodd" d="M712 351 782 320V385L888 337V599L782 647V724L834 701V645L888 621V747L654 850V781L714 753V674L648 702V615L712 586V506L642 537V446L712 415Z M782 475V557L834 533V452Z"/>
          <linearGradient id="jade" x2="1" y2=".55">
            <stop stop-color="#b4ffb8"/><stop offset=".22" stop-color="#55a573"/>
            <stop offset=".46" stop-color="#307052"/><stop offset=".7" stop-color="#69ba7c"/><stop offset=".77" stop-color="#81db8b"/>
            <stop offset="1" stop-color="#3b885d"/>
          </linearGradient>
          <linearGradient id="cobalt" x2=".9" y2=".65">
            <stop stop-color="#68adff"/><stop offset=".22" stop-color="#234e9d"/>
            <stop offset=".6" stop-color="#132d65"/><stop offset=".9" stop-color="#396ac1"/>
            <stop offset="1" stop-color="#80c8ff"/>
          </linearGradient>
          <linearGradient id="ruby" x2="1" y2=".4">
            <stop stop-color="#ffd7ce"/><stop offset=".4" stop-color="#ab3e4a"/>
            <stop offset=".8" stop-color="#ec5c53"/><stop offset="1" stop-color="#ffb9af"/>
          </linearGradient>
          <linearGradient id="bevel" x2=".3" y2="1">
            <stop stop-color="white"/><stop offset=".45" stop-color="#acdcff" stop-opacity=".42"/>
            <stop offset=".8" stop-color="white"/><stop offset="1" stop-color="#bbfaff"/>
          </linearGradient>
        </defs>
        <g class="facet top">
          {@render pane("cap", "jade")}
          {@render pane("gem", "ruby")}
        </g>
        <g class="facet west">
          {@render pane("rim", "jade")}
          {@render pane("left", "cobalt")}
        </g>
        <g class="facet east">
          {@render pane("right", "cobalt")}
        </g>
      </svg>
      <span class="glint"></span>
    {/if}
    <img src={logo} alt="" />
  </div>
  <div class="word" aria-hidden="true">YBUMCL</div>
  <button type="button" aria-label="跳过启动动画" onclick={onfinish}></button>
</div>

<style>
  .splash {
    --size: min(88vh, 65vw);
    --flight-ease: cubic-bezier(.47,0,.46,1);
    position: fixed;
    inset: 0;
    z-index: 60;
    overflow: hidden;
    user-select: none;
  }
  .veil, .wake, button, .glass, img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
  }
  button {
    background: transparent;
    box-shadow: none;
    padding: 0;
    border: 0;
    cursor: pointer;
  }
  .veil {
    background: radial-gradient(ellipse at 50% 45%, #112a5070, #061534ad);
    backdrop-filter: blur(8px);
    animation: clear var(--intro) linear both;
  }
  @keyframes clear {
    0%, 55% { opacity: 1; }
    66% { opacity: .89; }
    90%, 100% { opacity: 0; }
  }
  .mark {
    position: absolute;
    top: 0;
    left: 0;
    width: var(--size);
    height: var(--size);
    offset-anchor: center;
    offset-rotate: 0deg;
    animation: fly var(--intro) var(--flight-ease) both;
  }
  @keyframes fly {
    0%, 44% { transform: translateY(7vh) scale(1); }
    63%, 66% { transform: translateY(0) scale(.68); offset-distance: 0%; }
    89%, 100% { transform: translateY(0) scale(var(--landing)); offset-distance: 100%; }
  }
  .wake path {
    fill: none;
    stroke: url(#tail);
    stroke-width: 1.5;
    stroke-dasharray: .52 1;
    stroke-linecap: round;
    filter: drop-shadow(0 0 4px #8cfff4);
    animation: trail var(--intro) var(--flight-ease) both;
  }
  @keyframes trail {
    0%, 66% { stroke-dashoffset: .52; opacity: 0; }
    78% { opacity: .95; }
    89% { stroke-dashoffset: -.48; opacity: .38; }
    94%, 100% { stroke-dashoffset: -1; opacity: 0; }
  }
  .glass {
    overflow: visible;
    filter: drop-shadow(0 12px 18px #00133866);
    animation: dissolve var(--intro) both;
  }
  @keyframes dissolve {
    0%, 74% { opacity: 1; }
    83%, 100% { opacity: 0; }
  }
  img { animation: finish var(--intro) both; }
  @keyframes finish {
    0%, 74% { opacity: 0; }
    83%, 89% { opacity: 1; }
    91%, 100% { opacity: 0; }
  }
  .top { --x: 0%; --y: -9%; }
  .west { --x: -8%; --y: 4%; }
  .east { --x: 8%; --y: 4%; }
  .facet { animation: join var(--intro) cubic-bezier(.3,0,.16,1) both; }
  @keyframes join {
    0%, 25% { transform: translate(var(--x), var(--y)); }
    44%, 100% { transform: translate(0, 0); }
  }
  .depth, .surface {
    stroke: url(#bevel);
    stroke-width: 4;
    animation: fill-in var(--intro) both;
  }
  .depth { fill: #0b2246; stroke-width: 2; }
  .surface { fill-opacity: .91; }
  @keyframes fill-in {
    0%, 13% { opacity: 0; }
    29%, 100% { opacity: 1; }
  }
  .trace {
    stroke: url(#bevel);
    filter: drop-shadow(0 0 6px #94d6ff);
    stroke-width: 3;
    stroke-dasharray: 1;
    animation: sketch var(--intro) ease-in both;
  }
  @keyframes sketch {
    0% { stroke-dashoffset: 1; opacity: 0; }
    10% { opacity: 1; }
    26% { stroke-dashoffset: 0; opacity: .85; }
    36%, 100% { opacity: 0; }
  }
  .glint {
    position: absolute;
    width: 22%;
    aspect-ratio: 1;
    transform: translate(-50%,-50%) rotate(-20deg);
    background: radial-gradient(circle, white 2%, #efffffaa 5%, #72dfff4a 22%, transparent 60%);
    animation: glint var(--intro) both;
  }
  .glint::before, .glint::after, .word::before {
    content: "";
    position: absolute;
    top: 50%;
    left: 0;
    width: 100%;
    height: 2px;
    background: linear-gradient(90deg, transparent, white, transparent);
    filter: drop-shadow(0 0 5px #98eeff);
  }
  .glint::after { transform: rotate(90deg) scaleX(.55); }
  @keyframes glint {
    0%, 37% { left: 14%; top: 28%; opacity: 0; }
    44% { left: 17%; top: 25%; opacity: 1; }
    52% { left: 50%; top: 10%; opacity: .35; }
    56% { left: 86%; top: 27%; opacity: 0; }
    62% { left: 87%; top: 73%; opacity: 1; }
    68%, 100% { left: 64%; top: 83%; opacity: 0; }
  }
  .word {
    position: absolute;
    left: 50%;
    top: calc(43% + var(--size) * .35);
    color: white;
    font: 700 calc(var(--size) * .095)/1.1 system-ui, sans-serif;
    letter-spacing: .31em;
    padding-left: .31em;
    text-shadow: 0 3px 16px #00152f;
    animation: title var(--intro) both;
  }
  .word::before { width: 45%; left: 27.5%; top: -.25em; }
  @keyframes title {
    0%, 48% { opacity: 0; transform: translate(-50%, .25em); }
    60%, 66% { opacity: 1; transform: translate(-50%, 0); }
    74%, 100% { opacity: 0; transform: translate(-50%, 0); }
  }
  .simple .veil { backdrop-filter: none; }
  .simple .mark { animation-name: short-flight; }
  .simple .word { animation-name: short-reveal; translate: -50% 0; }
  @keyframes short-reveal {
    0% { opacity: 0; }
    25%, 55% { opacity: 1; }
    69%, 100% { opacity: 0; }
  }
  .simple img { animation-name: short-logo; }
  @keyframes short-logo {
    0% { opacity: 0; }
    25%, 89% { opacity: 1; }
    91%, 100% { opacity: 0; }
  }
  @keyframes short-flight {
    0% { transform: scale(.48); }
    42%, 53% { transform: scale(.68); offset-distance: 0%; }
    89%, 100% { transform: scale(var(--landing)); offset-distance: 100%; }
  }
</style>
