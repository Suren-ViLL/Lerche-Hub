use super::*;

pub(super) fn open_folder(path: &str) -> Result<Value, String> {
    let dir = Path::new(path.trim());
    if !dir.is_dir() {
        return Err(format!("目录不存在: {}", dir.display()));
    }
    platform::open(dir).map_err(|e| format!("打开文件夹失败: {e}"))?;
    Ok(json!({ "ok": true }))
}

pub(super) fn open_file(root: &str, rel: &str) -> Result<Value, String> {
    let (_, target) = resolve_inside(Path::new(root.trim()), Some(rel))?;
    if !target.is_file() {
        return Err("目标不是文件".into());
    }
    platform::open(Path::new(&normalize_display_path(&target)))
        .map_err(|e| format!("打开文件失败: {e}"))?;
    Ok(json!({ "ok": true }))
}

pub(super) fn open_terminal(path: &str) -> Result<Value, String> {
    let dir = Path::new(path.trim());
    if !dir.is_dir() {
        return Err(format!("目录不存在: {}", dir.display()));
    }
    platform::terminal(dir).map_err(|e| format!("打开终端失败: {e}"))?;
    Ok(json!({ "ok": true }))
}
