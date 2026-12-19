//! Windows: the app keeps its taskbar entry, and the global shortcut is not
//! implemented yet (macOS uses ⌘⌥H to show Settings; the tray menu does here).

#[path = "windows/accent.rs"]
pub(crate) mod accent;
#[path = "windows/caption.rs"]
mod caption;
#[path = "windows/dialogs.rs"]
mod dialogs;
#[path = "windows/foreground.rs"]
mod foreground;
#[path = "windows/frame.rs"]
mod frame;
#[path = "windows/hud_log.rs"]
pub(crate) mod hud_log;
#[path = "windows/session.rs"]
mod session;

pub(crate) fn prepare(app: &tauri::AppHandle) -> Result<(), String> {
    session::install(app)
}

pub(crate) fn install(_app: &tauri::AppHandle) {}

pub(crate) fn window_opened(_window: &tauri::WebviewWindow) {}

/// The system does not say whether a shown window can be seen; shown and not
/// minimized counts as in sight.
pub(crate) fn in_sight(_label: &str) -> bool {
    true
}

pub(crate) fn windows_changed(_app: &tauri::AppHandle) {}

/// No Dock: Settings opens from the tray menu.
pub(crate) fn reopened(_event: &tauri::RunEvent) -> bool {
    false
}

/// The screen under the pointer, both in physical pixels here.
pub(crate) fn pointer_monitor(app: &tauri::AppHandle) -> Option<tauri::Monitor> {
    let pointer = app.cursor_position().ok()?;
    app.monitor_from_point(pointer.x, pointer.y).ok().flatten()
}

/// Statistics follows its screen's transparency here too: a transparent
/// window keeps its frame and lets the desktop through its client area.
pub(crate) const SEE_THROUGH: bool = true;

pub(crate) fn see_through<'a>(
    builder: tauri::WebviewWindowBuilder<'a, tauri::Wry, tauri::AppHandle>,
) -> tauri::WebviewWindowBuilder<'a, tauri::Wry, tauri::AppHandle> {
    builder.transparent(true)
}

/// WebView2 takes a background that is wholly clear or wholly solid,
/// nothing between. So a see-through window's native ground stays clear and
/// the page lays the ground's colour itself, as solid as the transparency
/// leaves it, as it does over glass on a Mac. With Frosted glass on,
/// Acrylic goes behind the page (accent.rs), regular or clear; without it
/// the window is simply see-through. A light look stays light at any
/// transparency here, the Acrylic's tint and the title bar with it (a
/// Mac's clear grounds turn to the dark look instead). The theme is the
/// window's own here (a Mac's is the whole app's, so it is never set there).
pub(crate) fn window_ground(
    window: &tauri::WebviewWindow,
    see_through: bool,
    dark: bool,
    glass: bool,
    regular: bool,
) -> bool {
    // WebView2 also hands the window's theme to every page of the app as its
    // colour scheme (one profile).
    let theme = if dark {
        tauri::Theme::Dark
    } else {
        tauri::Theme::Light
    };
    if let Err(error) = window.set_theme(Some(theme)) {
        eprintln!("Agent HUD window theme: {error}");
    }
    caption::paint(window, dark);
    let frosted = see_through && glass;
    // The frame extended over the window cures blur-behind's black edge
    // strips, but DWM fills it with the caption's sheet, which would lie
    // between the Acrylic and the page: only for the plainly see-through
    // window.
    frame::lay(window, see_through && !frosted);
    if let Ok(handle) = window.hwnd() {
        // Only the raw value crosses over, and to the main thread.
        let raw = handle.0 as isize;
        let lay = move || {
            accent::acrylic(
                windows::Win32::Foundation::HWND(raw as *mut core::ffi::c_void),
                frosted.then_some(accent::Glass { dark, regular }),
            )
        };
        if let Err(error) = window.run_on_main_thread(lay) {
            eprintln!("Agent HUD window glass: {error}");
        }
    }
    see_through
}

/// The frosted glass Windows draws, regular or clear, behind Statistics
/// (Acrylic) and under the HUD's pieces (the compositor's blur).
pub(crate) fn glass_available() -> Option<&'static str> {
    Some("frosted")
}

/// Windows keeps no tint for its Acrylic.
pub(crate) fn glass_tint() -> Option<f64> {
    None
}

/// Acrylic is the window's own and follows its size.
pub(crate) fn window_resized(_window: &tauri::WebviewWindow) {}

/// No system title bar: the page's top strip is the title bar, dragging the
/// window from its empty parts, with minimize, maximize and close drawn at
/// its right (WindowCaption.tsx). The system still gives the window its
/// shadow, rounded corners and resizing edges.
pub(crate) fn toolbar_chrome<'a>(
    builder: tauri::WebviewWindowBuilder<'a, tauri::Wry, tauri::AppHandle>,
) -> tauri::WebviewWindowBuilder<'a, tauri::Wry, tauri::AppHandle> {
    builder.decorations(false).shadow(true)
}

/// Windows 11 shows its snap layouts over a system maximize button the
/// pointer rests on. The page's own button cannot be reported as one through
/// the web view, which covers the window, so it asks for them as the
/// keyboard does (Win+Z), only while its window is the one in front: the
/// shortcut acts on that window.
pub(crate) fn snap_layouts(window: &tauri::WebviewWindow) {
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYBD_EVENT_FLAGS, KEYEVENTF_KEYUP,
        VIRTUAL_KEY, VK_LWIN,
    };
    use windows::Win32::UI::WindowsAndMessaging::GetForegroundWindow;
    let Ok(handle) = window.hwnd() else {
        return;
    };
    let raw = handle.0 as isize;
    let show = move || {
        if unsafe { GetForegroundWindow() }.0 as isize != raw {
            return;
        }
        let key = |code: VIRTUAL_KEY, flags: KEYBD_EVENT_FLAGS| INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 {
                ki: KEYBDINPUT {
                    wVk: code,
                    dwFlags: flags,
                    ..Default::default()
                },
            },
        };
        let z = VIRTUAL_KEY(u16::from(b'Z'));
        let none = KEYBD_EVENT_FLAGS(0);
        let inputs = [
            key(VK_LWIN, none),
            key(z, none),
            key(z, KEYEVENTF_KEYUP),
            key(VK_LWIN, KEYEVENTF_KEYUP),
        ];
        // SAFETY: four keyboard inputs that live through the call.
        unsafe {
            SendInput(&inputs, std::mem::size_of::<INPUT>() as i32);
        }
    };
    if let Err(error) = window.run_on_main_thread(show) {
        eprintln!("Agent HUD snap layouts: {error}");
    }
}

pub(crate) fn system_languages() -> Vec<String> {
    use windows::Win32::Globalization::{GetUserDefaultUILanguage, LCIDToLocaleName};
    // The UI language's name, such as "zh-TW" or "ja-JP".
    let mut name = [0u16; 85];
    let length = unsafe { LCIDToLocaleName(GetUserDefaultUILanguage() as u32, Some(&mut name), 0) };
    if length <= 1 {
        return Vec::new();
    }
    vec![String::from_utf16_lossy(&name[..length as usize - 1])]
}

/// A message box from a process that has not started Tauri yet.
pub(crate) fn alert(title: &str, body: &str, _ok: &str) {
    use windows::{
        core::HSTRING,
        Win32::UI::WindowsAndMessaging::{MessageBoxW, MB_ICONINFORMATION, MB_OK},
    };
    unsafe {
        MessageBoxW(
            None,
            &HSTRING::from(body),
            &HSTRING::from(title),
            MB_OK | MB_ICONINFORMATION,
        );
    }
}

/// No shortcut for the clipboard window on this system yet.
pub(crate) const CLIP_SHORTCUT: bool = false;

pub(crate) fn clip_shortcut(_app: &tauri::AppHandle, _shortcut: Option<crate::inspect::Shortcut>) {}

/// Only a stable installation can own hooks. A preview, demo, client relay
/// or checkout must never silently replace another app's client entries.
pub(crate) fn local_options(options: crate::HostOptions) -> crate::HostOptions {
    use std::{env, fs, path::PathBuf};
    use windows::{
        core::HSTRING,
        Win32::UI::WindowsAndMessaging::{
            MessageBoxW, IDYES, MB_DEFBUTTON2, MB_ICONQUESTION, MB_YESNO,
        },
    };
    let Ok(exe) = env::current_exe() else { return options };
    let install = env::var_os("LOCALAPPDATA").map(|p| PathBuf::from(p).join("Lerche Hub/Lerche Hub.exe"));
    let pinned = option_env!("LERCHE_FIXED_EXE").map(PathBuf::from);
    if ![install, pinned].iter().flatten().any(|p| *p == exe)
        || exe.components().any(|p| p.as_os_str() == "target")
        || !["agent-hud-mcp", "agent-hud-engine", "agent-hud-acp"].iter()
            .all(|name| crate::cli::resource(name).is_some()) {
        return options;
    }
    let Ok(folder) = agent_hud_runtime::local_tools_directory() else { return options };
    let record = folder.join("lerche-client-owner.txt");
    let path = exe.to_string_lossy();
    if fs::read_to_string(&record).ok().as_deref() != Some(path.as_ref()) {
        let body = if agent_hud_runtime::l10n::chinese() {
            "启用本机多 AI 协作？\n\nLerche Hub 会为已启用的智能体配置 MCP、插件和钩子，原 Agent HUD 的客户端入口可能会被替换。请先退出原版，接入后按客户端提示确认。\n\n选“否”仅查看本机用量和会话，下次启动可再选。"
        } else {
            "Enable local agent collaboration?\n\nLerche Hub will configure MCP, plugins and hooks for enabled agents. This may replace Agent HUD client entries. Quit the original app first and review prompts in your clients.\n\nChoose No to monitor usage and sessions only. You can decide again next launch."
        };
        let answer = unsafe {
            MessageBoxW(None, &HSTRING::from(body), &HSTRING::from("Lerche Hub"),
                MB_YESNO | MB_ICONQUESTION | MB_DEFBUTTON2)
        };
        if answer != IDYES { return options; }
        if fs::create_dir_all(&folder).is_ok() {
            let _ = fs::write(record, path.as_bytes());
        }
    }
    crate::HostOptions { canonical_executable: Some(exe) }
}

pub(crate) fn foreground_source(_snapshot:&serde_json::Value) -> Option<String> {
    foreground::foreground_source(_snapshot)
}

pub(crate) fn pick_folder_dialog(
    window: &tauri::WebviewWindow,
    title: &str,
    initial_dir: Option<String>,
) -> Result<Option<std::path::PathBuf>, String> {
    let hwnd = window.hwnd().ok().map(|h| h.0 as isize);
    dialogs::pick_folder(hwnd, title, initial_dir)
}

pub(crate) fn pick_files_dialog(
    window: &tauri::WebviewWindow,
    title: &str,
    initial_dir: Option<String>,
) -> Result<Vec<std::path::PathBuf>, String> {
    let hwnd = window.hwnd().ok().map(|h| h.0 as isize);
    dialogs::pick_files(hwnd, title, initial_dir)
}

pub(crate) const PARALLEL_STARTUP: bool = true;
