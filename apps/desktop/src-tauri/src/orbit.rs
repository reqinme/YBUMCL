// tao 的无边框窗口仍带 WS_CAPTION。异形区域覆盖到标题栏高度时，
// Windows 重画非客户区可能透过 WebView 的抗锯齿余量露出白边。
#[cfg(windows)]
pub fn set_frame_policy(hwnd: windows_sys::Win32::Foundation::HWND, orbit: bool) {
    use windows_sys::Win32::Graphics::Dwm::{
        DwmSetWindowAttribute, DWMNCRP_DISABLED, DWMNCRP_USEWINDOWSTYLE, DWMWA_BORDER_COLOR,
        DWMWA_COLOR_DEFAULT, DWMWA_COLOR_NONE, DWMWA_NCRENDERING_POLICY,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetWindowLongW, SetWindowLongW, SetWindowPos, GWL_STYLE, SWP_FRAMECHANGED,
        SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER, WS_CAPTION,
    };
    let policy = if orbit { DWMNCRP_DISABLED } else { DWMNCRP_USEWINDOWSTYLE };
    let border = if orbit { DWMWA_COLOR_NONE } else { DWMWA_COLOR_DEFAULT };
    unsafe {
        // 只切换标题栏位，保留最小化、缩放等状态。滚动菜单时不重复刷新窗口框架。
        let style = GetWindowLongW(hwnd, GWL_STYLE) as u32;
        let next = if orbit { style & !WS_CAPTION } else { style | WS_CAPTION };
        if style != 0 && next != style {
            SetWindowLongW(hwnd, GWL_STYLE, next as i32);
            SetWindowPos(
                hwnd, std::ptr::null_mut(), 0, 0, 0, 0,
                SWP_FRAMECHANGED | SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER,
            );
        }
        // 较早的 Windows 不支持独立边框颜色，仍可通过上面的窗口样式去掉标题栏。
        DwmSetWindowAttribute(
            hwnd,
            DWMWA_BORDER_COLOR as u32,
            std::ptr::addr_of!(border).cast(),
            std::mem::size_of_val(&border) as u32,
        );
        DwmSetWindowAttribute(
            hwnd,
            DWMWA_NCRENDERING_POLICY as u32,
            std::ptr::addr_of!(policy).cast(),
            std::mem::size_of_val(&policy) as u32,
        );
    }
}

/// The WebView supplies disjoint outlines in client-relative coordinates.
/// Removing pixels from the native window also removes them from hit testing.
#[tauri::command]
pub fn set_orbit_shape(
    window: tauri::WebviewWindow,
    polygons: Vec<Vec<[f64; 2]>>,
) -> Result<(), String> {
    #[cfg(windows)]
    {
        use std::ptr::null_mut;
        use windows_sys::Win32::{
            Foundation::{POINT, RECT},
            Graphics::Gdi::{ALTERNATE, ClientToScreen, CreatePolyPolygonRgn, DeleteObject, GetWindowRgnBox, SetWindowRgn},
            UI::WindowsAndMessaging::{GetClientRect, GetWindowRect},
        };

        let hwnd = window.hwnd().map_err(|e| e.to_string())?.0 as _;
        let mut outer = RECT { left: 0, top: 0, right: 0, bottom: 0 };
        let mut client = outer;
        let mut origin = POINT { x: 0, y: 0 };
        if polygons.len() > 32 || polygons.iter().any(|p| !(3..=512).contains(&p.len())) {
            return Err("窗口轮廓无效".into());
        }
        unsafe {
            // 只有进出环形模式才需要切换 DWM 边框策略，菜单轮廓变化不重设窗口样式。
            let orbit = !polygons.is_empty();
            let had_region = GetWindowRgnBox(hwnd, &mut outer) != 0;
            if orbit != had_region {
                set_frame_policy(hwnd, orbit);
            }
            let region = if polygons.is_empty() {
                null_mut()
            } else {
                if GetWindowRect(hwnd, &mut outer) == 0 || GetClientRect(hwnd, &mut client) == 0
                    || ClientToScreen(hwnd, &mut origin) == 0 || client.right <= 0 || client.bottom <= 0
                {
                    return Err("无法读取窗口尺寸".into());
                }
                let counts: Vec<i32> = polygons.iter().map(|p| p.len() as i32).collect();
                let points: Vec<POINT> = polygons.into_iter().flatten().map(|[x, y]| POINT {
                    x: origin.x - outer.left + (x * client.right as f64).round() as i32,
                    y: origin.y - outer.top + (y * client.bottom as f64).round() as i32,
                }).collect();
                let handle = CreatePolyPolygonRgn(points.as_ptr(), counts.as_ptr(), counts.len() as i32, ALTERNATE);
                if handle.is_null() {
                    return Err("无法创建窗口轮廓".into());
                }
                handle
            };
            // Windows takes ownership only on success.
            // 同一环形窗口的内容由 WebView 合成，避免为裁剪变化强制重画整个窗口。
            if SetWindowRgn(hwnd, region, i32::from(orbit != had_region)) == 0 {
                if !region.is_null() {
                    DeleteObject(region);
                }
                return Err("无法应用窗口轮廓".into());
            }
        }
    }
    Ok(())
}

#[cfg(all(test, windows))]
#[test]
fn orbit_removes_only_caption_and_classic_restores_it() {
    use std::ptr::{null, null_mut};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        CreateWindowExW, DestroyWindow, GetWindowLongW, GWL_STYLE, WS_CAPTION, WS_OVERLAPPEDWINDOW,
    };
    // 用系统自带的窗口类，不启动 WebView 或读写启动器数据。
    unsafe {
        let hwnd = CreateWindowExW(
            0, windows_sys::w!("STATIC"), null(), WS_OVERLAPPEDWINDOW,
            0, 0, 320, 240, null_mut(), null_mut(), null_mut(), null(),
        );
        assert!(!hwnd.is_null());
        let original = GetWindowLongW(hwnd, GWL_STYLE) as u32;
        set_frame_policy(hwnd, true);
        let orbit = GetWindowLongW(hwnd, GWL_STYLE) as u32;
        set_frame_policy(hwnd, true);
        let after_scroll = GetWindowLongW(hwnd, GWL_STYLE) as u32;
        set_frame_policy(hwnd, false);
        let classic = GetWindowLongW(hwnd, GWL_STYLE) as u32;
        DestroyWindow(hwnd);
        assert_eq!(original & WS_CAPTION, WS_CAPTION);
        assert_eq!(orbit, original & !WS_CAPTION);
        assert_eq!(after_scroll, orbit);
        assert_eq!(classic, original);
    }
}
