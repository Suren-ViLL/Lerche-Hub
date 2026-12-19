use super::*;
pub(super) fn write_file(
    root: &str,
    rel: &str,
    content: &str,
    expected_hash: Option<&str>,
    force: bool,
    preserve_eol: Option<&str>,
) -> Result<Value, String> {
    if is_git_internal_rel(rel) {
        return Err("不允许直接编辑 .git 内部文件".into());
    }
    let (canon_root, target) = resolve_new_inside(Path::new(root.trim()), rel)?;
    if target.is_dir() {
        return Err("目标路径是文件夹，无法写入".into());
    }
    if content.len() > MAX_TEXT_EDIT_BYTES {
        return Err("单次编辑内容超过 1 MB 上限，请使用专业外部编辑器".into());
    }

    // Optimistic concurrency lock: detect external / AI modifications before overwriting
    if !force && target.is_file() {
        if let Some(expected) = expected_hash.filter(|s| !s.is_empty()) {
            let disk_bytes = fs::read(&target).map_err(|e| format!("校验文件失败: {e}"))?;
            let disk_hash = content_fingerprint(&disk_bytes);
            if disk_hash != expected {
                let disk_meta = fs::metadata(&target).ok();
                let disk_text = String::from_utf8_lossy(&disk_bytes).replace("\r\n", "\n");
                return Ok(json!({
                    "ok": false,
                    "conflict": true,
                    "diskHash": disk_hash,
                    "diskContent": disk_text,
                    "diskModifiedMs": disk_meta.as_ref().map(modified_ms_of).unwrap_or(0),
                }));
            }
        }
    }

    let out_text = if preserve_eol == Some("crlf") {
        content.replace("\r\n", "\n").replace('\n', "\r\n")
    } else {
        content.to_owned()
    };
    let bytes = out_text.as_bytes();
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("无法创建父目录: {e}"))?;
    }
    atomic_write_bytes(&target, bytes)?;
    invalidate_preview(&target, &canon_root);
    let meta = fs::metadata(&target).map_err(|e| format!("读取保存后状态失败: {e}"))?;
    Ok(json!({
        "ok": true,
        "conflict": false,
        "hash": content_fingerprint(bytes),
        "size": meta.len(),
        "modifiedMs": modified_ms_of(&meta),
    }))
}

pub(super) fn create_entry(
    root: &str,
    rel: &str,
    is_dir: bool,
    content: Option<&str>,
) -> Result<Value, String> {
    let (canon_root, target) = resolve_new_inside(Path::new(root.trim()), rel)?;
    if target.exists() {
        return Err("同名文件或文件夹已存在".into());
    }
    if is_dir {
        fs::create_dir_all(&target).map_err(|e| format!("创建文件夹失败: {e}"))?;
    } else {
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent).map_err(|e| format!("创建父目录失败: {e}"))?;
        }
        atomic_write_bytes(&target, content.unwrap_or("").as_bytes())?;
    }
    let clean_rel = target
        .strip_prefix(&canon_root)
        .unwrap_or(&target)
        .to_string_lossy()
        .replace('\\', "/");
    Ok(json!({
        "ok": true,
        "rel": clean_rel,
        "isDir": is_dir,
    }))
}

pub(super) fn rename_entry(root: &str, from_rel: &str, to_rel: &str) -> Result<Value, String> {
    if is_git_internal_rel(from_rel) || is_git_internal_rel(to_rel) {
        return Err("不允许重命名 .git 内部路径".into());
    }
    let (canon_root, from_path) = resolve_inside(Path::new(root.trim()), Some(from_rel))?;
    if from_path == canon_root {
        return Err("不能重命名工作区根目录本身".into());
    }
    let (_root2, to_path) = resolve_new_inside(Path::new(root.trim()), to_rel)?;
    if to_path.exists() {
        return Err("目标名称已存在".into());
    }
    if let Some(parent) = to_path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("创建目标目录失败: {e}"))?;
    }
    fs::rename(&from_path, &to_path).map_err(|e| format!("重命名失败: {e}"))?;
    let clean_rel = to_path
        .strip_prefix(&canon_root)
        .unwrap_or(&to_path)
        .to_string_lossy()
        .replace('\\', "/");
    Ok(json!({
        "ok": true,
        "rel": clean_rel,
    }))
}

pub(super) fn trash_entry(root: &str, rel: &str) -> Result<Value, String> {
    if is_git_internal_rel(rel) {
        return Err("不允许删除 .git 内部路径".into());
    }
    let (canon_root, target) = resolve_inside(Path::new(root.trim()), Some(rel))?;
    if target == canon_root {
        return Err("不能删除工作区根目录".into());
    }
    let home = agent_hud_runtime::home_directory()?;
    let trash_root = home.join(".lerchehub").join("trash").join("files");
    fs::create_dir_all(&trash_root).map_err(|e| format!("无法创建回收目录: {e}"))?;
    let leaf = target
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| "item".to_owned());
    let safe_name: String = leaf
        .chars()
        .map(|c| {
            if c.is_alphanumeric() || matches!(c, '.' | '-' | '_') {
                c
            } else {
                '_'
            }
        })
        .take(64)
        .collect();
    let ts = chrono::Utc::now().timestamp_millis();
    let dest_dir = trash_root.join(format!("{ts}-{safe_name}"));
    fs::create_dir_all(&dest_dir).map_err(|e| format!("无法创建回收目录: {e}"))?;
    let dest = dest_dir.join(&leaf);
    fs::rename(&target, &dest)
        .map_err(|e| format!("移入回收目录失败（可能跨盘或正被占用）: {e}"))?;
    Ok(json!({
        "ok": true,
        "trashedTo": normalize_display_path(&dest),
    }))
}

pub(super) fn file_git_diff(root: &str, rel: &str) -> Result<Value, String> {
    let (canon_root, _target) = resolve_inside(Path::new(root.trim()), Some(rel))?;
    let git_rel = rel.trim().replace('\\', "/");
    let git_top = run_git(&canon_root, &["rev-parse", "--show-toplevel"])
        .ok()
        .filter(|(ok, _, _)| *ok)
        .map(|(_, out, _)| PathBuf::from(out.trim()));
    let Some(repo_root) = git_top else {
        return Ok(json!({
            "isGit": false,
            "tracked": false,
            "headContent": null,
            "status": null,
        }));
    };
    let canon_repo = fs::canonicalize(&repo_root).unwrap_or(repo_root);
    let repo_rel = canon_root
        .join(&git_rel)
        .strip_prefix(&canon_repo)
        .map(|p| p.to_string_lossy().replace('\\', "/"))
        .unwrap_or(git_rel);
    let spec = format!("HEAD:{repo_rel}");
    let head_content = run_git(&canon_repo, &["show", &spec])
        .ok()
        .filter(|(ok, _, _)| *ok)
        .map(|(_, out, _)| out.replace("\r\n", "\n"));
    let status = run_git(&canon_repo, &["status", "--porcelain", "--", &repo_rel])
        .ok()
        .filter(|(ok, _, _)| *ok)
        .map(|(_, out, _)| out.trim().to_owned())
        .filter(|s| !s.is_empty());
    Ok(json!({
        "isGit": true,
        "tracked": head_content.is_some(),
        "headContent": head_content,
        "status": status,
    }))
}
