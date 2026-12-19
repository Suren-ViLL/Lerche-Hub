//! Identifies which AI desktop client owns the active foreground window on
//! Windows so HUD approval popups stay quiet while the user is already working
//! directly inside that client's window.
use windows::{
    core::PWSTR,
    Win32::{
        Foundation::{CloseHandle, HANDLE},
        System::Threading::{
            OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_FORMAT,
            PROCESS_QUERY_LIMITED_INFORMATION,
        },
        UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowTextW, GetWindowThreadProcessId},
    },
};

struct HandleGuard(HANDLE);
impl Drop for HandleGuard {
    fn drop(&mut self) {
        unsafe {
            let _ = CloseHandle(self.0);
        }
    }
}

fn foreground_exe_and_title() -> Option<(String, String)> {
    unsafe {
        let hwnd = GetForegroundWindow();
        if hwnd.0.is_null() {
            return None;
        }
        let mut pid = 0u32;
        GetWindowThreadProcessId(hwnd, Some(&mut pid));
        if pid == 0 {
            return None;
        }
        let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
        let _guard = HandleGuard(process);
        let mut buf = vec![0u16; 1024];
        let mut len = buf.len() as u32;
        QueryFullProcessImageNameW(
            process,
            PROCESS_NAME_FORMAT(0),
            PWSTR(buf.as_mut_ptr()),
            &mut len,
        )
        .ok()?;
        let exe_path = String::from_utf16_lossy(&buf[..len as usize]);

        let mut title_buf = [0u16; 256];
        let title_len = GetWindowTextW(hwnd, &mut title_buf);
        let title = if title_len > 0 {
            String::from_utf16_lossy(&title_buf[..title_len as usize])
        } else {
            String::new()
        };
        Some((exe_path, title))
    }
}

pub(crate) fn classify_foreground_source(exe_path: &str, title: &str) -> Option<&'static str> {
    let lower_path = exe_path.to_ascii_lowercase();
    let exe_name = lower_path.rsplit(['\\', '/']).next().unwrap_or(&lower_path);
    let lower_title = title.to_ascii_lowercase();

    // Never classify Lerche Hub itself or generic browsers/terminals as an agent window.
    if exe_name.contains("lerche") || exe_name.contains("agent-hud") {
        return None;
    }
    if exe_name.contains("antigravity") || lower_path.contains("\\antigravity\\") {
        return Some("antigravity");
    }
    if exe_name == "codex.exe"
        || lower_path.contains("openai.codex")
        || (exe_name == "chatgpt.exe" && lower_title.contains("codex"))
    {
        return Some("codex");
    }
    if exe_name.contains("deepseek") || lower_path.contains("deepseek") {
        return Some("deepseek");
    }
    if exe_name == "claude.exe" || lower_path.contains("\\claude\\") {
        return Some("claude");
    }
    if exe_name == "cursor.exe" || lower_path.contains("\\cursor\\") {
        return Some("cursor");
    }
    if exe_name == "trae.exe" || lower_path.contains("\\trae\\") {
        return Some("trae");
    }
    if exe_name == "qoder.exe" || lower_path.contains("\\qoder\\") {
        return Some("qoder");
    }
    if exe_name.contains("kimi") || lower_path.contains("\\kimi") {
        return Some("kimi");
    }
    if exe_name.contains("workbuddy") || lower_path.contains("workbuddy") {
        return Some("workbuddy");
    }
    None
}

/// Returns the agent source id (`"antigravity"`, `"codex"`, `"deepseek"`, ...)
/// if the active foreground window clearly belongs to that desktop agent app.
pub(crate) fn foreground_source(snapshot: &serde_json::Value) -> Option<String> {
    let (exe_path, title) = foreground_exe_and_title()?;
    let source = classify_foreground_source(&exe_path, &title)?;
    matching_session(snapshot, source, &title)
}

// A provider may own several windows and tabs. Only an unambiguous title
// identifies the focused session. Never expose the OS window title to JS.
fn matching_session(snapshot: &serde_json::Value, source: &str, title: &str) -> Option<String> {
    let mut matches = snapshot["sessions"].as_array()?.iter().filter(|s| {
        s["source"] == source
            && s["title"].as_str().is_some_and(|t| {
                let t = t.trim();
                !t.is_empty()
                    && (title.trim() == t
                        || title.strip_prefix(t).is_some_and(|suffix| {
                            [" - ", " — ", " | ", " – "]
                                .iter()
                                .any(|sep| suffix.starts_with(sep))
                        }))
            })
    });
    let id = matches.next()?["id"].as_str()?;
    (!id.is_empty() && matches.next().is_none()).then(|| id.to_owned())
}

#[cfg(test)]
mod tests {
    use super::classify_foreground_source;

    #[test]
    fn classifies_known_desktop_clients_and_ignores_others() {
        assert_eq!(
            classify_foreground_source(
                r"C:\Users\u\AppData\Local\Programs\Antigravity\Antigravity.exe",
                "演示空间工作区就绪"
            ),
            Some("antigravity")
        );
        assert_eq!(
            classify_foreground_source(
                r"C:\Program Files\WindowsApps\OpenAI.Codex_26.1215\app\Codex.exe",
                "Codex"
            ),
            Some("codex")
        );
        assert_eq!(
            classify_foreground_source(
                r"C:\Users\u\AppData\Local\DeepSeek\DeepSeek Harness.exe",
                "AI chat"
            ),
            Some("deepseek")
        );
        assert_eq!(
            classify_foreground_source(
                r"C:\Users\u\AppData\Local\Lerche Hub\Lerche Hub.exe",
                "Settings"
            ),
            None
        );
        assert_eq!(
            classify_foreground_source(
                r"C:\Program Files\Google\Chrome\Application\chrome.exe",
                "DeepSeek"
            ),
            None
        );
    }
}

#[cfg(test)]
mod focus_tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn ambiguous_titles_do_not_silence_alerts() {
        let one = json!({"source":"codex","id":"a","title":"Review"});
        assert_eq!(
            matching_session(&json!({"sessions":[one]}), "codex", "Review - Codex").as_deref(),
            Some("a")
        );
        assert_eq!(
            matching_session(&json!({"sessions":[one,one]}), "codex", "Review - Codex"),
            None
        );
        assert_eq!(
            matching_session(&json!({"sessions":[one]}), "codex", "Other - Codex"),
            None
        );
    }
}
