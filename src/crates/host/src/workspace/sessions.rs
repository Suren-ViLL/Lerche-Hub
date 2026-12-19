use super::*;
pub(super) fn allowed_session_target(home: &Path, log_path: &Path) -> Option<PathBuf> {
    let canon = fs::canonicalize(log_path).ok()?;
    let roots = [
        home.join(".codex").join("sessions"),
        home.join(".codex").join("archived_sessions"),
        home.join(".dsh").join("sessions"),
        home.join(".gemini").join("antigravity").join("brain"),
        home.join(".gemini")
            .join("antigravity-agent-hud")
            .join("brain"),
        home.join(".claude").join("projects"),
    ];
    for r in roots {
        let Ok(cr) = fs::canonicalize(&r) else {
            continue;
        };
        if !canon.starts_with(&cr) || canon == cr {
            continue;
        }
        // For Antigravity brain (<brain>/<uuid>/.system_generated/logs/transcript.jsonl)
        // or DeepSeek (<sessions>/<proj>/session-<uuid>/session.v4.jsonl.zstd),
        // remove the whole session folder; for Codex/Claude single .jsonl file,
        // remove that file.
        if cr.ends_with("brain") {
            let rel = canon.strip_prefix(&cr).ok()?;
            let first = rel.components().next()?;
            let dir = cr.join(first);
            return (dir != cr).then_some(dir);
        }
        if cr.ends_with("sessions")
            && canon
                .parent()
                .and_then(|p| p.file_name())
                .and_then(|n| n.to_str())
                .is_some_and(|n| n.starts_with("session-"))
        {
            let dir = canon.parent().map(Path::to_path_buf)?;
            return (dir != cr).then_some(dir);
        }
        return Some(canon);
    }
    None
}

pub(super) fn remove_session_target(target: &Path) -> Result<String, String> {
    let meta = fs::symlink_metadata(target).map_err(|e| format!("无法访问会话日志文件: {e}"))?;
    if meta.is_dir() {
        fs::remove_dir_all(target)
            .map_err(|e| format!("无法彻底删除会话目录（可能正被客户端占用）: {e}"))?;
    } else {
        fs::remove_file(target)
            .map_err(|e| format!("无法彻底删除会话日志（文件可能正被客户端占用）: {e}"))?;
    }
    Ok(normalize_display_path(target))
}

struct SessionDeleteMeta {
    state: Option<String>,
    source: Option<String>,
    log_path: Option<String>,
}

fn resolve_session_meta(service: &Service, session_id: &str) -> SessionDeleteMeta {
    let from_snapshot = service
        .latest_snapshot
        .read()
        .unwrap_or_else(PoisonError::into_inner)
        .clone()
        .and_then(|snap| {
            snap["sessions"]
                .as_array()
                .and_then(|arr| arr.iter().find(|s| s["id"].as_str() == Some(session_id)))
                .cloned()
        });
    if let Some(s) = from_snapshot {
        return SessionDeleteMeta {
            state: s["state"].as_str().map(str::to_owned),
            source: s["source"].as_str().map(str::to_owned),
            log_path: s["logPath"].as_str().map(str::to_owned),
        };
    }
    let detail = {
        let mut owner = service
            .backend
            .lock()
            .unwrap_or_else(PoisonError::into_inner);
        owner
            .runtime
            .local_query("session_detail", json!({ "id": session_id }))
            .ok()
    };
    if let Some(s) = detail.and_then(|d| d.get("session").cloned()) {
        return SessionDeleteMeta {
            state: s["state"].as_str().map(str::to_owned),
            source: s["source"].as_str().map(str::to_owned),
            log_path: s["logPath"].as_str().map(str::to_owned),
        };
    }
    SessionDeleteMeta {
        state: None,
        source: session_id.split_once(':').map(|(src, _)| src.to_owned()),
        log_path: None,
    }
}

pub(super) fn delete_session_one(
    service: &Service,
    home: &Path,
    session_id: &str,
) -> Result<(Option<String>, Option<String>), String> {
    let meta = resolve_session_meta(service, session_id);
    if meta.state.as_deref() == Some("running") {
        return Err("该会话正在运行中，请等它空闲后再删除".into());
    }
    let mut deleted_path: Option<String> = None;
    if let Some(ref log_str) = meta.log_path {
        if let Some(target) = allowed_session_target(home, Path::new(log_str)) {
            deleted_path = Some(remove_session_target(&target)?);
        }
    }
    Ok((deleted_path, meta.source))
}

pub(super) fn refresh_after_delete(app: &tauri::AppHandle, service: &Service) {
    {
        let mut owner = service
            .backend
            .lock()
            .unwrap_or_else(PoisonError::into_inner);
        let _ = owner.runtime.request("refresh", json!({}));
        let _ = app;
    }
    wake_collector(&service.wake, DATA | REQUEST);
}

pub(super) fn delete_session(app: &tauri::AppHandle, session_id: &str) -> Result<Value, String> {
    let service = app.state::<Service>();
    let home = agent_hud_runtime::home_directory()?;
    let (deleted_path, source) = delete_session_one(&service, &home, session_id)?;

    // Only fall back to Lerche-only archive when no local log file could be removed
    // (e.g., virtual/remote session without a local file); for files removed on disk,
    // refreshing Core drops the session from both active and archived lists immediately.
    if deleted_path.is_none() {
        let actions = service
            .backend
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .actions
            .clone();
        if let (Some(actions), Some(source)) = (actions, source.as_deref()) {
            let _ = actions.act(
                "archive",
                &json!({
                    "sessions": [{ "source": source, "id": session_id }],
                    "hereOnly": true,
                }),
            );
        }
    }
    refresh_after_delete(app, &service);
    Ok(json!({
        "ok": true,
        "deletedPath": deleted_path,
        "deletedFromDisk": deleted_path.is_some(),
    }))
}

pub(super) fn delete_archived_sessions(
    app: &tauri::AppHandle,
    ids: Option<Vec<String>>,
) -> Result<Value, String> {
    let service = app.state::<Service>();
    let home = agent_hud_runtime::home_directory()?;
    let targets: Vec<String> = match ids {
        Some(list) if !list.is_empty() => list,
        _ => {
            let archived = {
                let mut owner = service
                    .backend
                    .lock()
                    .unwrap_or_else(PoisonError::into_inner);
                owner
                    .runtime
                    .local_query("archived_sessions", json!({ "limit": 500 }))?
            };
            archived["sessions"]
                .as_array()
                .map(|arr| {
                    arr.iter()
                        .filter_map(|row| row["id"].as_str().map(str::to_owned))
                        .collect()
                })
                .unwrap_or_default()
        }
    };
    let mut deleted = 0usize;
    let mut skipped_running = 0usize;
    let mut errors: Vec<String> = Vec::new();
    for id in targets {
        match delete_session_one(&service, &home, &id) {
            Ok((Some(_), _)) => deleted += 1,
            Ok((None, _)) => errors.push(format!("{id}: 未找到可删除的本地日志文件")),
            Err(err) if err.contains("正在运行中") => skipped_running += 1,
            Err(err) => errors.push(format!("{id}: {err}")),
        }
    }
    refresh_after_delete(app, &service);
    Ok(json!({
        "ok": true,
        "deleted": deleted,
        "skippedRunning": skipped_running,
        "failed": errors.len(),
        "errors": errors,
    }))
}
