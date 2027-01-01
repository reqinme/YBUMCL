//! Windows 环形首页的可选背景。仅支持当前窗口中心的固定取样范围，
//! 不接收来自页面的坐标、窗口句柄或输出路径。
use tauri::{WebviewWindow, ipc::Response};

#[tauri::command]
pub fn start_glass(
    window: WebviewWindow,
    paths: tauri::State<'_, crate::portable::Paths>,
    session: u32,
) -> Result<(), String> {
    let saved = crate::settings::load(&paths);
    if window.label() != "main" || !saved.orbit_mode || !saved.liquid_glass.desktop
        || saved.orbit_theme != crate::settings::AppearanceTheme::Liquid
        || saved.orbit_appearance.as_ref().map(|v| &v.effects).unwrap_or(&saved.effects) != "dynamic" {
        return Err("disabled".into());
    }
    #[cfg(windows)]
    return win::start(window.hwnd().map_err(|e| e.to_string())?.0 as _, session);
    #[cfg(not(windows))]
    Err("unsupported".into())
}

#[tauri::command]
pub fn stop_glass(window: WebviewWindow, session: u32) {
    #[cfg(windows)]
    if let Ok(handle) = window.hwnd() {
        win::stop(handle.0 as _, session);
    }
}

#[tauri::command]
pub async fn glass_frame(window: WebviewWindow, session: u32) -> Result<Response, String> {
    #[cfg(windows)]
    {
        let hwnd = window.hwnd().map_err(|e| e.to_string())?.0 as usize;
        return tauri::async_runtime::spawn_blocking(move || win::frame(hwnd as _, session))
            .await.map_err(|e| e.to_string())?.map(Response::new);
    }
    #[cfg(not(windows))]
    Err("unsupported".into())
}

#[cfg(windows)]
mod win {
    use std::{hash::{DefaultHasher, Hasher}, ptr::null_mut, sync::Mutex};
    use windows_sys::{Wdk::System::SystemServices::RtlGetVersion, Win32::{
        Foundation::{HWND, POINT, RECT},
        Graphics::{Dwm::DwmFlush, Gdi::*},
        System::SystemInformation::OSVERSIONINFOW,
        UI::WindowsAndMessaging::{GetClientRect, GetForegroundWindow, IsIconic, IsWindowVisible, SetWindowDisplayAffinity, WDA_EXCLUDEFROMCAPTURE, WDA_NONE},
    }};

    // 不缓存桌面原图。静止时只保留上次摘要，跳过重复上传和模糊。
    struct Session {
        hwnd: usize,
        id: u32,
        hash: Option<u64>,
    }
    static ACTIVE: Mutex<Option<Session>> = Mutex::new(None);
    // 物理采样尺寸与 glass-renderer.ts 的桌面纹理一致，按圆盘半径换算取样范围。
    const WIDTH: i32 = 576;
    const HEIGHT: i32 = 492;

    fn focused(hwnd: HWND) -> bool {
        unsafe {GetForegroundWindow() == hwnd && IsWindowVisible(hwnd) != 0 && IsIconic(hwnd) == 0}
    }

    pub fn start(hwnd: HWND, id: u32) -> Result<(), String> {
        if !focused(hwnd) { return Err("paused".into()); }
        let mut active = ACTIVE.lock().unwrap();
        unsafe {
            let mut v: OSVERSIONINFOW = std::mem::zeroed();
            v.dwOSVersionInfoSize = std::mem::size_of_val(&v) as u32;
            if RtlGetVersion(&mut v)<0 || v.dwBuildNumber < 19041 ||
               SetWindowDisplayAffinity(hwnd, WDA_EXCLUDEFROMCAPTURE) == 0 {
                return Err("unsupported".into())
            }
        }
        *active = Some(Session {hwnd: hwnd as usize, id, hash: None});
        Ok(())
    }
    pub fn stop(hwnd: HWND, id: u32) {
        let mut active = ACTIVE.lock().unwrap();
        if active.as_ref().is_some_and(|s| s.id == id && s.hwnd == hwnd as usize) {
            *active = None;
            unsafe {SetWindowDisplayAffinity(hwnd, WDA_NONE);}
        }
    }

    // 所有 GDI 对象在同一工作线程创建、读取、释放。负高度保证从顶行开始。
    fn scaled(source: HDC, origin: POINT, w: i32, h: i32, rop: ROP_CODE) -> Result<Vec<u8>, String> {
        unsafe {
            let mut info: BITMAPINFO = std::mem::zeroed();
            info.bmiHeader.biSize = std::mem::size_of::<BITMAPINFOHEADER>() as u32;
            info.bmiHeader.biWidth = WIDTH;
            info.bmiHeader.biHeight = -HEIGHT;
            info.bmiHeader.biPlanes = 1;
            info.bmiHeader.biBitCount = 32;
            let mem = CreateCompatibleDC(source);
            if mem.is_null() { return Err("dc".into()); }
            let mut bits = null_mut();
            let tile = CreateDIBSection(mem, &info, DIB_RGB_COLORS, &mut bits, null_mut(), 0);
            let mut result = Err("blit".into());
            if !tile.is_null() && !bits.is_null() {
                let prev = SelectObject(mem, tile);
                if !prev.is_null() {
                    SetStretchBltMode(mem, COLORONCOLOR);
                    if StretchBlt(mem, 0, 0, WIDTH, HEIGHT, source, origin.x, origin.y, w, h, rop) != 0 && GdiFlush() != 0 {
                        let pixels = std::slice::from_raw_parts_mut(bits.cast::<u8>(), (WIDTH*HEIGHT*4) as usize);
                        result = Ok(pixels.to_vec());
                        pixels.fill(0);
                    }
                    SelectObject(mem, prev);
                }
            }
            if !tile.is_null() {DeleteObject(tile);}
            DeleteDC(mem);
            result
        }
    }

    pub fn frame(hwnd: HWND, id: u32) -> Result<Vec<u8>, String> {
        let matches = |s: &&mut Session|s.hwnd == hwnd as usize && s.id == id;
        let first = ACTIVE.lock().unwrap().as_mut()
            .filter(matches).ok_or("paused")?.hash.is_none();
        let mut rect: RECT = unsafe { std::mem::zeroed() };
        let mut origin = POINT {x: 0, y: 0};
        unsafe {
            if first && DwmFlush()<0 { return Err("unsupported".into()); }
            if GetClientRect(hwnd, &mut rect) == 0 || ClientToScreen(hwnd, &mut origin) == 0 {
                return Err("bounds".into())
            }
        }
        let r = (rect.right as f64*0.305).min(rect.bottom as f64*0.405);
        let w = (r*2.88).round() as i32;
        let h = (r*2.46).round() as i32;
        origin.x += (rect.right-w)/2;
        origin.y += (rect.bottom-h)/2;
        if w<=0 || h<=0 || !focused(hwnd) { return Err("paused".into()); }
        // 合成等待期间可能已失焦或离开首页，不再请求桌面像素。
        if !ACTIVE.lock().unwrap().as_ref().is_some_and(|s| s.id == id && s.hwnd == hwnd as usize) {
            return Err("paused".into());
        }
        let pixels = unsafe {
            let screen = GetDC(null_mut());
            if screen.is_null() { return Err("screen".into()); }
            let result = scaled(screen, origin, w, h, SRCCOPY | CAPTUREBLT);
            ReleaseDC(null_mut(), screen);
            result?
        };
        let mut hasher = DefaultHasher::new();
        hasher.write(&pixels);
        let hash = hasher.finish();
        let mut active = ACTIVE.lock().unwrap();
        let session = active.as_mut().filter(matches).ok_or("paused")?;
        if !focused(hwnd) { return Err("paused".into()); }
        if session.hash.replace(hash) == Some(hash) { return Ok(Vec::new()); }
        Ok(pixels)
    }

    #[test]
    fn scales_generated_pixels_without_reading_desktop() {
        unsafe {
            let dc = CreateCompatibleDC(null_mut());
            let bitmap = CreateBitmap(80, 60, 1, 1, std::ptr::null());
            let prev = SelectObject(dc, bitmap);
            PatBlt(dc, 0, 0, 80, 30, WHITENESS);
            PatBlt(dc, 0, 30, 80, 30, BLACKNESS);
            let bytes = scaled(dc, POINT {x: 0, y: 0}, 80, 60, SRCCOPY).unwrap();
            SelectObject(dc, prev);
            DeleteObject(bitmap);
            DeleteDC(dc);
            assert_eq!(bytes.len(), (WIDTH*HEIGHT*4) as usize);
            assert_eq!(&bytes[0..3], &[255;3]);
            assert_eq!(&bytes[bytes.len()-4..bytes.len()-1], &[0;3]);
        }
    }
}
