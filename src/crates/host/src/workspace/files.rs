use super::*;
pub(super) fn list_dir(root: &str, rel: Option<&str>, show_all: bool) -> Result<Value, String> {
    let (canon_root, target) = resolve_inside(Path::new(root.trim()), rel)?;
    if !target.is_dir() {
        return Err("目标不是目录".into());
    }
    let statuses = git_status_map(&canon_root);
    let skip_names = [
        "node_modules",
        "target",
        ".git",
        ".next",
        "dist",
        "__pycache__",
    ];
    let mut entries = Vec::new();
    let read = fs::read_dir(&target).map_err(|e| format!("无法读取目录: {e}"))?;
    for entry in read.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        if !show_all && (skip_names.contains(&name.as_str()) || name.starts_with('.')) {
            // Keep helpful config files like .env / .worktreeinclude visible
            if !matches!(name.as_str(), ".env" | ".env.local" | ".worktreeinclude") {
                continue;
            }
        }
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        let is_dir = meta.is_dir();
        let size = if is_dir { 0 } else { meta.len() };
        let modified_ms = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as i64)
            .unwrap_or(0);
        let rel_path = entry
            .path()
            .strip_prefix(&canon_root)
            .unwrap_or(&entry.path())
            .to_string_lossy()
            .replace('\\', "/");
        let git_status = if is_dir {
            let prefix = format!("{rel_path}/");
            statuses
                .keys()
                .any(|k| k.starts_with(&prefix))
                .then(|| "M".to_owned())
        } else {
            statuses.get(&rel_path).cloned()
        };
        entries.push(DirEntryRow {
            name,
            rel: rel_path,
            is_dir,
            size,
            modified_ms,
            git_status,
        });
    }
    entries.sort_by(|a, b| {
        b.is_dir
            .cmp(&a.is_dir)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    Ok(json!({
        "root": normalize_display_path(&canon_root),
        "rel": rel.unwrap_or(""),
        "entries": entries,
    }))
}

pub(super) fn content_fingerprint(bytes: &[u8]) -> String {
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    for &b in bytes {
        h ^= b as u64;
        h = h.wrapping_mul(0x0000_0100_0000_01b3);
    }
    format!("{:016x}-{}", h, bytes.len())
}

pub(super) fn modified_ms_of(meta: &fs::Metadata) -> i64 {
    meta.modified()
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

pub(super) fn is_git_internal_rel(rel: &str) -> bool {
    Path::new(rel).components().any(|c| match c {
        Component::Normal(name) => name.to_string_lossy().eq_ignore_ascii_case(".git"),
        _ => true,
    })
}

/// Resolves a relative path that may not exist yet (for create / rename target),
/// validating every component is normal and the existing ancestor is inside `root`.
pub(super) fn resolve_new_inside(root: &Path, rel: &str) -> Result<(PathBuf, PathBuf), String> {
    let canon_root =
        fs::canonicalize(root).map_err(|_| format!("目录不存在: {}", root.display()))?;
    if !canon_root.is_dir() {
        return Err("目标不是文件夹".into());
    }
    let clean = rel.trim().replace('\\', "/");
    let clean = clean.trim_start_matches("./").trim_end_matches('/');
    if clean.is_empty() {
        return Err("路径不能为空".into());
    }
    let rel_path = Path::new(clean);
    let mut has_normal = false;
    for comp in rel_path.components() {
        match comp {
            Component::Normal(seg) => {
                let s = seg.to_string_lossy();
                if s.is_empty()
                    || s == "."
                    || s == ".."
                    || s.eq_ignore_ascii_case(".git")
                    || s.contains('\0')
                {
                    return Err("非法文件名或不允许操作 .git 目录".into());
                }
                has_normal = true;
            }
            _ => return Err("非法路径：不允许跳出工作区目录".into()),
        }
    }
    if !has_normal {
        return Err("路径不能为空".into());
    }
    let candidate = canon_root.join(rel_path);
    // Verify the deepest existing ancestor stays inside `canon_root` (no symlink escape)
    let mut probe = candidate.as_path();
    while !probe.exists() {
        match probe.parent() {
            Some(p) => probe = p,
            None => return Err("非法路径：无法定位父目录".into()),
        }
    }
    let canon_ancestor = fs::canonicalize(probe).map_err(|_| "无法解析父目录".to_owned())?;
    if !canon_ancestor.starts_with(&canon_root) {
        return Err("非法路径：目标不在当前工作区内".into());
    }
    Ok((canon_root, candidate))
}

pub(super) fn image_mime(path: &Path) -> Option<&'static str> {
    match path.extension()?.to_str()?.to_ascii_lowercase().as_str() {
        "png" => Some("image/png"),
        "jpg" | "jpeg" => Some("image/jpeg"),
        "gif" => Some("image/gif"),
        "webp" => Some("image/webp"),
        "svg" => Some("image/svg+xml"),
        _ => None,
    }
}

pub(super) fn read_file_preview(root: &str, rel: &str) -> Result<Value, String> {
    let (_canon_root, target) = resolve_inside(Path::new(root.trim()), Some(rel))?;
    if !target.is_file() {
        return Err("目标不是文件".into());
    }
    let meta = fs::metadata(&target).map_err(|e| format!("读取文件失败: {e}"))?;
    let total_size = meta.len();
    let modified_ms = modified_ms_of(&meta);
    let is_svg = target
        .extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| e.eq_ignore_ascii_case("svg"));

    // Raster images -> image preview only
    if !is_svg {
        if let Some(mime) = image_mime(&target) {
            if total_size <= MAX_IMAGE_PREVIEW_BYTES as u64 {
                let bytes = fs::read(&target).map_err(|e| format!("读取图片失败: {e}"))?;
                let hash = content_fingerprint(&bytes);
                let b64 = base64::engine::general_purpose::STANDARD.encode(bytes);
                let data_url = format!("data:{mime};base64,{b64}");
                return Ok(json!({
                    "kind": "image",
                    "rel": rel,
                    "fullPath": normalize_display_path(&target),
                    "size": total_size,
                    "modifiedMs": modified_ms,
                    "hash": hash,
                    "dataUrl": data_url,
                    "imageDataUrl": data_url,
                    "editable": false,
                    "binary": false,
                    "truncated": false,
                }));
            }
            return Ok(json!({
                "kind": "binary",
                "rel": rel,
                "fullPath": normalize_display_path(&target),
                "size": total_size,
                "modifiedMs": modified_ms,
                "editable": false,
                "binary": true,
                "truncated": false,
                "reason": "图片超过 2 MB，请使用系统默认应用打开查看。",
            }));
        }
    }

    let too_large_for_edit = total_size > MAX_TEXT_EDIT_BYTES as u64;
    let raw = if too_large_for_edit {
        // Bound reads on large files (>1 MB) so clicking a huge binary/media file never spikes RAM.
        let f = fs::File::open(&target).map_err(|e| format!("读取文件失败: {e}"))?;
        let mut buf = Vec::with_capacity(MAX_TEXT_PREVIEW_BYTES);
        f.take(MAX_TEXT_PREVIEW_BYTES as u64)
            .read_to_end(&mut buf)
            .map_err(|e| format!("读取文件失败: {e}"))?;
        buf
    } else {
        fs::read(&target).map_err(|e| format!("读取文件失败: {e}"))?
    };
    let hash = content_fingerprint(&raw);
    let slice = &raw[..];
    if slice.contains(&0) {
        return Ok(json!({
            "kind": "binary",
            "rel": rel,
            "fullPath": normalize_display_path(&target),
            "size": total_size,
            "modifiedMs": modified_ms,
            "hash": hash,
            "editable": false,
            "binary": true,
            "truncated": false,
            "reason": "该文件为二进制格式，暂不支持文本编辑。",
        }));
    }
    let has_crlf = slice.windows(2).any(|w| w == b"\r\n");
    let raw_text = String::from_utf8_lossy(slice).into_owned();
    let normalized = if has_crlf {
        raw_text.replace("\r\n", "\n")
    } else {
        raw_text
    };
    let svg_data_url = if is_svg && total_size <= MAX_IMAGE_PREVIEW_BYTES as u64 {
        let b64 = base64::engine::general_purpose::STANDARD.encode(&raw);
        Some(format!("data:image/svg+xml;base64,{b64}"))
    } else {
        None
    };
    Ok(json!({
        "kind": "text",
        "rel": rel,
        "fullPath": normalize_display_path(&target),
        "size": total_size,
        "modifiedMs": modified_ms,
        "hash": hash,
        "content": normalized,
        "eol": if has_crlf { "crlf" } else { "lf" },
        "editable": !too_large_for_edit,
        "binary": false,
        "truncated": too_large_for_edit,
        "svgDataUrl": svg_data_url,
    }))
}

pub(super) fn stat_file(root: &str, rel: &str) -> Result<Value, String> {
    let Ok((_canon_root, target)) = resolve_inside(Path::new(root.trim()), Some(rel)) else {
        return Ok(json!({ "exists": false }));
    };
    if !target.is_file() {
        return Ok(json!({ "exists": false }));
    }
    let meta = fs::metadata(&target).map_err(|e| format!("读取文件状态失败: {e}"))?;
    let size = meta.len();
    let modified_ms = modified_ms_of(&meta);
    let hash = if size <= MAX_TEXT_EDIT_BYTES as u64 {
        fs::read(&target).ok().map(|b| content_fingerprint(&b))
    } else {
        None
    };
    Ok(json!({
        "exists": true,
        "size": size,
        "modifiedMs": modified_ms,
        "hash": hash,
    }))
}

pub(super) fn atomic_write_bytes(target: &Path, bytes: &[u8]) -> Result<(), String> {
    let parent = target.parent().ok_or("无效的目标文件路径")?;
    let ts = chrono::Utc::now().timestamp_nanos_opt().unwrap_or(0);
    let pid = std::process::id();
    let tmp = parent.join(format!(".lerche-edit-{pid}-{ts}.tmp"));
    fs::write(&tmp, bytes).map_err(|e| format!("写入临时文件失败: {e}"))?;
    match fs::rename(&tmp, target) {
        Ok(()) => Ok(()),
        Err(_) => {
            // On Windows, replacing an existing open/watched file via rename can fail;
            // fall back to direct write and clean up temp file.
            let res = fs::write(target, bytes).map_err(|e| format!("保存文件失败: {e}"));
            let _ = fs::remove_file(&tmp);
            res
        }
    }
}
