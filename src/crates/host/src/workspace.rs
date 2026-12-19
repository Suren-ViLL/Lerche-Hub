//! Native workspace operations for Lerche Hub: OS folder picker, file browser
//! & preview, Git Worktree lifecycle (create with `.env`/`.worktreeinclude`
//! mirroring, diff summary, safe merge with rollback hash, cleanup), and safe
//! session deletion to Lerche Hub's local trash directory.
use crate::service::{wake_collector, Service, DATA, REQUEST};
use base64::Engine as _;
use serde::Serialize;
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    fs,
    io::{Read, Write},
    net::{TcpListener, TcpStream},
    path::{Component, Path, PathBuf},
    process::Command,
    sync::{Arc, OnceLock, PoisonError, RwLock},
    time::Duration,
};
use tauri::Manager;

#[cfg(target_os = "windows")]
#[path = "workspace/windows.rs"]
mod platform;
#[cfg(unix)]
#[path = "workspace/unix.rs"]
mod platform;
use platform::{hidden_command, pick_folder};

const MAX_TEXT_PREVIEW_BYTES: usize = 200 * 1024;
const MAX_TEXT_EDIT_BYTES: usize = 1024 * 1024;
const MAX_IMAGE_PREVIEW_BYTES: usize = 2 * 1024 * 1024;
const MAX_DIFF_BYTES: usize = 40 * 1024;
const MAX_ENV_COPY_BYTES: u64 = 1024 * 1024;

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct WorktreeInfo {
    path: String,
    branch: String,
    head: String,
    is_main: bool,
    dirty_count: usize,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct DirEntryRow {
    name: String,
    rel: String,
    is_dir: bool,
    size: u64,
    modified_ms: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    git_status: Option<String>,
}

fn run_git(dir: &Path, args: &[&str]) -> Result<(bool, String, String), String> {
    let out = hidden_command("git")
        .arg("-C")
        .arg(dir)
        .args(args)
        .output()
        .map_err(|e| format!("无法执行 git: {e}"))?;
    let stdout = String::from_utf8_lossy(&out.stdout).into_owned();
    let stderr = String::from_utf8_lossy(&out.stderr).into_owned();
    Ok((out.status.success(), stdout, stderr))
}

fn normalize_display_path(path: &Path) -> String {
    let s = path.to_string_lossy();
    s.strip_prefix(r"\\?\").unwrap_or(&s).to_owned()
}

fn same_path(a: &Path, b: &Path) -> bool {
    let ca = fs::canonicalize(a).unwrap_or_else(|_| a.to_path_buf());
    let cb = fs::canonicalize(b).unwrap_or_else(|_| b.to_path_buf());
    platform::same_canonical(&ca, &cb)
}

/// Resolves `rel` inside `root` and guarantees the resulting canonical path
/// stays within `root` (blocks `..` and symlink escape).
fn resolve_inside(root: &Path, rel: Option<&str>) -> Result<(PathBuf, PathBuf), String> {
    let canon_root =
        fs::canonicalize(root).map_err(|_| format!("目录不存在: {}", root.display()))?;
    if !canon_root.is_dir() {
        return Err("目标不是文件夹".into());
    }
    let rel_str = rel.unwrap_or("").trim();
    if rel_str.is_empty() {
        return Ok((canon_root.clone(), canon_root));
    }
    let rel_path = Path::new(rel_str);
    for comp in rel_path.components() {
        match comp {
            Component::Normal(_) | Component::CurDir => {}
            _ => return Err("非法路径：不允许跳出工作区目录".into()),
        }
    }
    let joined = canon_root.join(rel_path);
    let canon_target = fs::canonicalize(&joined).map_err(|_| format!("路径不存在: {rel_str}"))?;
    if !canon_target.starts_with(&canon_root) {
        return Err("非法路径：目标不在当前工作区内".into());
    }
    Ok((canon_root, canon_target))
}

fn valid_branch_name(name: &str) -> bool {
    let s = name.trim();
    !s.is_empty()
        && s.len() <= 64
        && !s.starts_with('-')
        && !s.starts_with('/')
        && !s.ends_with('/')
        && !s.ends_with('.')
        && !s.contains("..")
        && !s.contains("//")
        && !s.contains("@{")
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'/' | b'-'))
}

mod shell_actions;
use shell_actions::*;
mod git_status;
use git_status::*;
mod files;
use files::*;
mod editing;
use editing::*;
mod worktrees;
use worktrees::*;
mod sessions;
use sessions::*;
mod preview;
use preview::*;

#[tauri::command]
pub(crate) async fn native_workspace(
    window: tauri::WebviewWindow,
    app: tauri::AppHandle,
    action: String,
    params: Option<Value>,
) -> Result<Value, String> {
    let label = window.label();
    let allow_from_statistics = matches!(
        action.as_str(),
        "delete_session" | "delete_archived_sessions"
    );
    if label != "main" && !(label == "statistics" && allow_from_statistics) {
        return Err("Workspace actions run in Settings only".into());
    }
    let params = params.unwrap_or(Value::Null);
    let dialog_window = window.clone();
    tauri::async_runtime::spawn_blocking(move || match action.as_str() {
        "pick_folder" => {
            let title = params["title"]
                .as_str()
                .unwrap_or("选择 Lerche Hub 工作区文件夹");
            let initial = params["initialDir"].as_str().map(str::to_owned);
            match crate::shell::pick_folder_dialog(&dialog_window, title, initial) {
                Ok(Some(path)) => Ok(json!({ "path": normalize_display_path(&path) })),
                Ok(None) => Ok(json!({ "path": Value::Null })),
                Err(_) => pick_folder(),
            }
        }
        "pick_files" => {
            let title = params["title"].as_str().unwrap_or("选择要附加的文件或图片");
            let initial = params["initialDir"].as_str().map(str::to_owned);
            let paths = crate::shell::pick_files_dialog(&dialog_window, title, initial)?;
            let strs: Vec<String> = paths.iter().map(|p| normalize_display_path(p)).collect();
            crate::workspace_attachments::inspect_attachments(&strs)
        }
        "create_folder" => {
            let parent = params["parent"].as_str().ok_or("缺少父目录路径")?;
            let name = params["name"].as_str().ok_or("缺少文件夹名称")?;
            crate::workspace_attachments::create_workspace_folder(parent, name)
        }
        "inspect_attachments" => {
            let paths: Vec<String> = params["paths"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(|v| v.as_str().map(str::to_owned))
                .collect();
            crate::workspace_attachments::inspect_attachments(&paths)
        }
        "save_clipboard_image" => {
            let data = params["data"].as_str().ok_or("缺少图片数据")?;
            let ext = params["ext"].as_str();
            crate::workspace_attachments::save_clipboard_image(data, ext)
        }
        "delete_attachment" => {
            let path = params["path"].as_str().ok_or("缺少附件路径")?;
            crate::held::messages(&app)?.delete_unused_attachment(path)
        }
        "open_folder" => {
            let path = params["path"].as_str().ok_or("缺少目录路径")?;
            open_folder(path)
        }
        "open_file" => {
            let root = params["root"].as_str().ok_or("缺少工作区目录")?;
            let rel = params["rel"].as_str().ok_or("缺少文件路径")?;
            open_file(root, rel)
        }
        "open_terminal" => {
            let path = params["path"].as_str().ok_or("缺少目录路径")?;
            open_terminal(path)
        }
        "inspect" => {
            let path = params["path"].as_str().ok_or("缺少目录路径")?;
            inspect_workspace(path)
        }
        "list_dir" => {
            let root = params["root"].as_str().ok_or("缺少工作区目录")?;
            let rel = params["rel"].as_str();
            let show_all = params["showAll"] == true;
            list_dir(root, rel, show_all)
        }
        "read_file" => {
            let root = params["root"].as_str().ok_or("缺少工作区目录")?;
            let rel = params["rel"].as_str().ok_or("缺少文件路径")?;
            read_file_preview(root, rel)
        }
        "stat_file" => {
            let root = params["root"].as_str().ok_or("缺少工作区目录")?;
            let rel = params["rel"].as_str().ok_or("缺少文件路径")?;
            stat_file(root, rel)
        }
        "write_file" => {
            let root = params["root"].as_str().ok_or("缺少工作区目录")?;
            let rel = params["rel"].as_str().ok_or("缺少文件路径")?;
            let content = params["content"].as_str().ok_or("缺少文件内容")?;
            let expected_hash = params["expectedHash"].as_str();
            let force = params["force"] == true;
            let preserve_eol = params["preserveEol"].as_str();
            write_file(root, rel, content, expected_hash, force, preserve_eol)
        }
        "create_entry" => {
            let root = params["root"].as_str().ok_or("缺少工作区目录")?;
            let rel = params["rel"].as_str().ok_or("缺少路径")?;
            let is_dir = params["isDir"] == true;
            let content = params["content"].as_str();
            create_entry(root, rel, is_dir, content)
        }
        "rename_entry" => {
            let root = params["root"].as_str().ok_or("缺少工作区目录")?;
            let from_rel = params["fromRel"].as_str().ok_or("缺少原路径")?;
            let to_rel = params["toRel"].as_str().ok_or("缺少新路径")?;
            rename_entry(root, from_rel, to_rel)
        }
        "trash_entry" => {
            let root = params["root"].as_str().ok_or("缺少工作区目录")?;
            let rel = params["rel"].as_str().ok_or("缺少路径")?;
            trash_entry(root, rel)
        }
        "file_diff" => {
            let root = params["root"].as_str().ok_or("缺少工作区目录")?;
            let rel = params["rel"].as_str().ok_or("缺少文件路径")?;
            file_git_diff(root, rel)
        }
        "worktree_create" => {
            let root = params["root"].as_str().ok_or("缺少仓库路径")?;
            let branch = params["branch"].as_str().ok_or("缺少分支名")?;
            let copy_env = params["copyEnv"] != false;
            worktree_create(root, branch, copy_env)
        }
        "worktree_diff" => {
            let path = params["path"].as_str().ok_or("缺少目录路径")?;
            worktree_diff(path)
        }
        "worktree_merge" => {
            let root = params["root"].as_str().ok_or("缺少仓库路径")?;
            let branch = params["branch"].as_str().ok_or("缺少分支名")?;
            let squash = params["squash"] == true;
            worktree_merge(root, branch, squash)
        }
        "worktree_remove" => {
            let root = params["root"].as_str().ok_or("缺少仓库路径")?;
            let path = params["path"].as_str().ok_or("缺少 Worktree 路径")?;
            let branch = params["branch"].as_str();
            let force = params["force"] == true;
            let delete_branch = params["deleteBranch"] == true;
            worktree_remove(root, path, branch, force, delete_branch)
        }
        "delete_session" => {
            let id = params["id"].as_str().ok_or("缺少会话 ID")?;
            delete_session(&app, id)
        }
        "delete_archived_sessions" => {
            let ids = params["ids"].as_array().map(|arr| {
                arr.iter()
                    .filter_map(|v| v.as_str().map(str::to_owned))
                    .collect::<Vec<_>>()
            });
            delete_archived_sessions(&app, ids)
        }
        "preview_url" => {
            let root = params["root"].as_str().ok_or("缺少工作区目录")?;
            let rel = params["rel"].as_str().ok_or("缺少文件路径")?;
            let content = params["content"].as_str();
            preview_url(root, rel, content)
        }
        _ => Err("Unknown workspace action".into()),
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn branch_validation_blocks_flags_and_traversal() {
        assert!(valid_branch_name("feat/workspace-ui"));
        assert!(valid_branch_name("fix_bug-1.2"));
        assert!(!valid_branch_name("-bad"));
        assert!(!valid_branch_name("../escape"));
        assert!(!valid_branch_name("a b"));
        assert!(!valid_branch_name(""));
    }

    #[test]
    fn resolve_inside_blocks_directory_traversal() {
        let dir = tempfile::tempdir().unwrap();
        fs::write(dir.path().join("hello.txt"), "hi").unwrap();
        assert!(resolve_inside(dir.path(), Some("hello.txt")).is_ok());
        assert!(resolve_inside(dir.path(), Some("../outside.txt")).is_err());
    }

    #[test]
    fn mirror_env_copies_dotenv_and_skips_ignored_dirs() {
        let src = tempfile::tempdir().unwrap();
        let dst = tempfile::tempdir().unwrap();
        fs::write(src.path().join(".env"), "KEY=1\n").unwrap();
        fs::write(src.path().join(".env.local"), "LOCAL=2\n").unwrap();
        fs::write(src.path().join("readme.md"), "skip").unwrap();
        let copied = mirror_env_files(src.path(), dst.path());
        assert!(copied.contains(&".env".to_owned()));
        assert!(copied.contains(&".env.local".to_owned()));
        assert!(!dst.path().join("readme.md").exists());
    }

    #[test]
    fn write_file_optimistic_lock_detects_external_conflict_and_preserves_crlf() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().to_string_lossy().into_owned();
        fs::write(dir.path().join("notes.md"), "line1\r\nline2\r\n").unwrap();

        let initial = read_file_preview(&root, "notes.md").unwrap();
        assert_eq!(initial["kind"], "text");
        assert_eq!(initial["eol"], "crlf");
        assert_eq!(initial["content"], "line1\nline2\n");
        let h1 = initial["hash"].as_str().unwrap().to_owned();

        // Simulate an AI agent modifying the file externally
        fs::write(dir.path().join("notes.md"), "line1\r\nai-edit\r\n").unwrap();

        // Saving with stale expectedHash returns conflict instead of overwriting
        let conflict = write_file(
            &root,
            "notes.md",
            "line1\nhuman-edit\n",
            Some(&h1),
            false,
            Some("crlf"),
        )
        .unwrap();
        assert_eq!(conflict["ok"], false);
        assert_eq!(conflict["conflict"], true);
        assert_eq!(conflict["diskContent"], "line1\nai-edit\n");

        // Saving with fresh hash succeeds and preserves CRLF
        let h2 = conflict["diskHash"].as_str().unwrap().to_owned();
        let saved = write_file(
            &root,
            "notes.md",
            "line1\nmerged\n",
            Some(&h2),
            false,
            Some("crlf"),
        )
        .unwrap();
        assert_eq!(saved["ok"], true);
        assert_eq!(
            fs::read_to_string(dir.path().join("notes.md")).unwrap(),
            "line1\r\nmerged\r\n"
        );
    }

    #[test]
    fn create_and_rename_stay_inside_root_and_block_git_dir() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().to_string_lossy().into_owned();

        assert!(create_entry(&root, ".git/config", false, Some("bad")).is_err());
        assert!(create_entry(&root, "../escape.txt", false, Some("bad")).is_err());

        let created = create_entry(&root, "docs/plan.md", false, Some("# Plan\n")).unwrap();
        assert_eq!(created["ok"], true);
        assert_eq!(
            fs::read_to_string(dir.path().join("docs/plan.md")).unwrap(),
            "# Plan\n"
        );

        let renamed = rename_entry(&root, "docs/plan.md", "docs/roadmap.md").unwrap();
        assert_eq!(renamed["rel"], "docs/roadmap.md");
        assert!(!dir.path().join("docs/plan.md").exists());
        assert!(dir.path().join("docs/roadmap.md").exists());
    }

    #[test]
    fn preview_server_serves_utf8_relative_assets_and_live_override() {
        let dir = tempfile::tempdir().unwrap();
        let sub = dir.path().join("塔罗牌");
        let sibling = dir.path().join("other");
        fs::create_dir_all(&sub).unwrap();
        fs::create_dir_all(&sibling).unwrap();
        fs::write(dir.path().join(".env"), "SECRET=root\n").unwrap();
        fs::write(sub.join(".env"), "SECRET=sub\n").unwrap();
        fs::write(sibling.join("secret.txt"), "sibling-secret").unwrap();
        fs::write(
            sub.join("index.html"),
            "<h1>Disk</h1><link rel='stylesheet' href='style.css'>",
        )
        .unwrap();
        fs::write(sub.join("style.css"), "body { color: gold; }").unwrap();

        let root = dir.path().to_string_lossy().into_owned();
        let info = preview_url(&root, "塔罗牌/index.html", Some("<h1>Live</h1>")).unwrap();
        let port = info["port"].as_u64().unwrap() as u16;
        let url = info["url"].as_str().unwrap();
        let path_part = url
            .strip_prefix(&format!("http://127.0.0.1:{port}"))
            .unwrap();

        let fetch = |req_path: &str| -> String {
            let mut s = TcpStream::connect(("127.0.0.1", port)).unwrap();
            let req =
                format!("GET {req_path} HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n");
            s.write_all(req.as_bytes()).unwrap();
            let mut resp = String::new();
            s.read_to_string(&mut resp).unwrap();
            resp
        };

        let html_resp = fetch(path_part);
        assert!(html_resp.contains("200 OK"));
        assert!(html_resp.contains("text/html"));
        assert!(html_resp.contains("<h1>Live</h1>"));

        let css_path = path_part.replace("index.html", "style.css");
        let css_resp = fetch(&css_path);
        assert!(css_resp.contains("200 OK"));
        assert!(css_resp.contains("text/css"));
        assert!(css_resp.contains("color: gold"));

        // .env (same dir or parent) and sibling workspace dirs must be blocked
        let env_resp = fetch("/.env");
        assert!(env_resp.contains("403 Forbidden"));
        let sibling_resp = fetch("/../other/secret.txt");
        assert!(sibling_resp.contains("403") || sibling_resp.contains("404"));
        let escape_resp = fetch("/../.env");
        assert!(escape_resp.contains("403") || escape_resp.contains("404"));

        // Verify DNS-rebinding Host headers are rejected and CORS wildcard is absent
        assert!(!html_resp.contains("Access-Control-Allow-Origin"));
        let mut bad_host = TcpStream::connect(("127.0.0.1", port)).unwrap();
        bad_host
            .write_all(
                format!(
                    "GET {path_part} HTTP/1.1\r\nHost: evil.example\r\nConnection: close\r\n\r\n"
                )
                .as_bytes(),
            )
            .unwrap();
        let mut bad_resp = String::new();
        bad_host.read_to_string(&mut bad_resp).unwrap();
        assert!(bad_resp.contains("403 Forbidden"));
    }

    #[test]
    fn allowed_session_target_covers_archived_codex_and_blocks_roots() {
        let home = tempfile::tempdir().unwrap();
        let archived_dir = home.path().join(".codex").join("archived_sessions");
        let agy_dir = home
            .path()
            .join(".gemini")
            .join("antigravity-agent-hud")
            .join("brain")
            .join("abc-123")
            .join(".system_generated")
            .join("logs");
        let outside = home.path().join("notes.txt");
        fs::create_dir_all(&archived_dir).unwrap();
        fs::create_dir_all(&agy_dir).unwrap();
        let rollout = archived_dir.join("rollout-test.jsonl");
        let transcript = agy_dir.join("transcript.jsonl");
        fs::write(&rollout, "{}\n").unwrap();
        fs::write(&transcript, "{}\n").unwrap();
        fs::write(&outside, "keep me").unwrap();

        let got_codex = allowed_session_target(home.path(), &rollout).unwrap();
        assert_eq!(got_codex, fs::canonicalize(&rollout).unwrap());

        let got_agy = allowed_session_target(home.path(), &transcript).unwrap();
        assert_eq!(
            got_agy,
            fs::canonicalize(
                home.path()
                    .join(".gemini")
                    .join("antigravity-agent-hud")
                    .join("brain")
                    .join("abc-123")
            )
            .unwrap()
        );

        assert!(allowed_session_target(home.path(), &archived_dir).is_none());
        assert!(allowed_session_target(home.path(), &outside).is_none());
    }
}
