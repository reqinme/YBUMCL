import { invoke } from "@tauri-apps/api/core";
import { liquid } from "./liquid.svelte";
import { toast } from "./toast";

// 每次激活使用独立编号，旧请求晚到时不能显示旧画面或关掉新的取样。
let next = 0;
export function desktopSource(update:(frame:Uint8Array|null)=>void) {
  let session=0, timer=0, disposed=false, failed=false;
  function stop() {
    const id=session;
    session=0;
    clearTimeout(timer);
    if (!id) return;
    liquid.sampling=false;
    update(null);
    void invoke("stop_glass",{session:id}).catch(()=>{});
  }
  function active() {
    return !disposed && !failed && document.hasFocus() && !document.hidden;
  }
  async function start() {
    if (!active() || session) return;
    const id=session=++next;
    try {
      // 切回前台时，系统焦点通知可能稍晚于 WebView 的 focus 事件。
      for (let retry=0;;retry++) {
        try { await invoke("start_glass",{session:id}); break; }
        catch(error) {
          if (retry>=5 || error!=="paused") throw error;
          await new Promise(resolve=>setTimeout(resolve,100));
          if (session!==id) return;
        }
      }
      if (session!==id) {
        void invoke("stop_glass",{session:id}).catch(()=>{});
        return;
      }
      while (session===id && active()) {
        const frame=await invoke<ArrayBuffer>("glass_frame",{session:id});
        if (session!==id) return;
        if (!active()) break;
        if (frame.byteLength) {
          if (frame.byteLength!==576*492*4) throw Error("Invalid frame");
          update(new Uint8Array(frame));
          liquid.sampling=true;
        }
        // 请求串行，静止时降低频率，不挤占指针动画的刷新预算。
        await new Promise<void>(resolve=>{ timer=window.setTimeout(resolve,frame.byteLength ? 60 : 125); });
      }
    } catch (error) {
      if (session===id && active() && error!=="paused") {
        failed=true;
        toast("桌面取样不可用，已使用启动器背景","info",3200);
      }
    } finally {
      if (session===id) stop();
    }
  }
  const sync=()=>active() ? void start() : stop();
  window.addEventListener("focus",sync);
  window.addEventListener("blur",stop);
  window.addEventListener("pagehide",stop);
  document.addEventListener("visibilitychange",sync);
  sync();
  return ()=>{
    disposed=true;
    stop();
    window.removeEventListener("focus",sync);
    window.removeEventListener("blur",stop);
    window.removeEventListener("pagehide",stop);
    document.removeEventListener("visibilitychange",sync);
  };
}
