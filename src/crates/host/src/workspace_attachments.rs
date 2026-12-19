//! Workspace attachment inspection, safe bounded thumbnail generation,
//! clipboard image persistence, and workspace folder creation.
use base64::Engine as _;
use serde::Serialize;
use serde_json::{json, Value};
use std::{
    fs,
    io::{Cursor, Write},
    path::{Path, PathBuf},
};

const MAX_FOLDER_ENTRIES: usize = 30;
const MAX_CLIPBOARD_IMAGE_BYTES: usize = 15 * 1024 * 1024;
const MAX_THUMBNAIL_SOURCE_BYTES: u64 = 12 * 1024 * 1024;
const MAX_PASSTHROUGH_IMAGE_BYTES: u64 = 256 * 1024;
const MAX_THUMB_DIM: u32 = 160;
const MAX_DECODE_PIXELS: u64 = 40_000_000;

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AttachmentEntry {
    pub name: String,
    pub is_dir: bool,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AttachmentInfo {
    pub path: String,
    pub name: String,
    /// `"image"` | `"file"` | `"folder"`
    pub kind: String,
    pub size: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ext: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub preview_data_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub entries: Option<Vec<AttachmentEntry>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub truncated: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub managed: Option<bool>,
}

fn normalize_display(path: &Path) -> String {
    let s = path.to_string_lossy();
    s.strip_prefix(r"\\?\").unwrap_or(&s).to_owned()
}

fn is_image_ext(ext: &str) -> bool {
    matches!(
        ext,
        "png" | "jpg" | "jpeg" | "webp" | "gif" | "bmp" | "svg" | "ico"
    )
}

fn mime_for_image_ext(ext: &str) -> &'static str {
    match ext {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "bmp" => "image/bmp",
        "ico" => "image/x-icon",
        _ => "application/octet-stream",
    }
}

/// Decodes a PNG and downsamples it to a crisp <=160px thumbnail re-encoded as
/// PNG so large screenshots stay tiny in memory and never relax CSP.
fn build_png_thumbnail(bytes: &[u8]) -> Option<String> {
    let mut decoder = png::Decoder::new(Cursor::new(bytes));
    decoder.set_transformations(png::Transformations::EXPAND | png::Transformations::STRIP_16);
    let mut reader = decoder.read_info().ok()?;
    let info = reader.info();
    let w = info.width;
    let h = info.height;
    if w == 0 || h == 0 || (w as u64) * (h as u64) > MAX_DECODE_PIXELS {
        return None;
    }
    let out_size = reader.output_buffer_size()?;
    if out_size > 160 * 1024 * 1024 {
        return None;
    }
    let mut buf = vec![0u8; out_size];
    let frame = reader.next_frame(&mut buf).ok()?;
    let src = &buf[..frame.buffer_size()];
    let channels: usize = match frame.color_type {
        png::ColorType::Grayscale => 1,
        png::ColorType::GrayscaleAlpha => 2,
        png::ColorType::Rgb => 3,
        png::ColorType::Rgba => 4,
        _ => return None,
    };
    let scale = (MAX_THUMB_DIM as f64 / w.max(h) as f64).min(1.0);
    let dst_w = ((w as f64 * scale).round() as u32).max(1);
    let dst_h = ((h as f64 * scale).round() as u32).max(1);

    let mut rgba = Vec::with_capacity((dst_w * dst_h * 4) as usize);
    for dy in 0..dst_h {
        let sy = ((dy as u64 * h as u64) / dst_h as u64).min(h as u64 - 1) as usize;
        for dx in 0..dst_w {
            let sx = ((dx as u64 * w as u64) / dst_w as u64).min(w as u64 - 1) as usize;
            let idx = (sy * w as usize + sx) * channels;
            if idx + channels > src.len() {
                rgba.extend_from_slice(&[0, 0, 0, 0]);
                continue;
            }
            match channels {
                1 => {
                    let g = src[idx];
                    rgba.extend_from_slice(&[g, g, g, 255]);
                }
                2 => {
                    let g = src[idx];
                    rgba.extend_from_slice(&[g, g, g, src[idx + 1]]);
                }
                3 => rgba.extend_from_slice(&[src[idx], src[idx + 1], src[idx + 2], 255]),
                _ => rgba.extend_from_slice(&[src[idx], src[idx + 1], src[idx + 2], src[idx + 3]]),
            }
        }
    }

    let mut out = Vec::new();
    {
        let mut encoder = png::Encoder::new(&mut out, dst_w, dst_h);
        encoder.set_color(png::ColorType::Rgba);
        encoder.set_depth(png::BitDepth::Eight);
        let mut writer = encoder.write_header().ok()?;
        writer.write_image_data(&rgba).ok()?;
    }
    let b64 = base64::engine::general_purpose::STANDARD.encode(&out);
    Some(format!("data:image/png;base64,{b64}"))
}

fn preview_for_image(path: &Path, ext: &str, size: u64) -> Option<String> {
    if size == 0 || size > MAX_THUMBNAIL_SOURCE_BYTES {
        return None;
    }
    // Never inline untrusted SVG into data: URLs to avoid script vectors.
    if ext == "svg" {
        return None;
    }
    let bytes = fs::read(path).ok()?;
    if ext == "png" {
        // If PNG decoding fails (corrupt or exceeds pixel cap), fall back to icon
        // rather than passing raw untrusted bytes through.
        return build_png_thumbnail(&bytes);
    }
    if size <= MAX_PASSTHROUGH_IMAGE_BYTES {
        let mime = mime_for_image_ext(ext);
        let b64 = base64::engine::general_purpose::STANDARD.encode(&bytes);
        return Some(format!("data:{mime};base64,{b64}"));
    }
    None
}

fn inspect_one(raw: &str, managed_dir: Option<&Path>) -> Option<AttachmentInfo> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    let path = PathBuf::from(trimmed);
    let meta = fs::symlink_metadata(&path).ok()?;
    let display = normalize_display(&path);
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| display.clone());

    if meta.is_dir() {
        let mut entries = Vec::new();
        let mut truncated = false;
        if let Ok(rd) = fs::read_dir(&path) {
            let mut raw_items: Vec<(bool, String)> = Vec::new();
            for entry in rd.flatten() {
                let Ok(ft) = entry.file_type() else { continue };
                if ft.is_symlink() {
                    continue;
                }
                let entry_name = entry.file_name().to_string_lossy().into_owned();
                if entry_name == ".git" || entry_name == "node_modules" || entry_name == "target" {
                    continue;
                }
                raw_items.push((ft.is_dir(), entry_name));
                if raw_items.len() > MAX_FOLDER_ENTRIES * 4 {
                    truncated = true;
                    break;
                }
            }
            raw_items.sort_by(|a, b| {
                b.0.cmp(&a.0)
                    .then_with(|| a.1.to_ascii_lowercase().cmp(&b.1.to_ascii_lowercase()))
            });
            if raw_items.len() > MAX_FOLDER_ENTRIES {
                truncated = true;
                raw_items.truncate(MAX_FOLDER_ENTRIES);
            }
            entries = raw_items
                .into_iter()
                .map(|(is_dir, name)| AttachmentEntry { name, is_dir })
                .collect();
        }
        return Some(AttachmentInfo {
            path: display,
            name,
            kind: "folder".into(),
            size: 0,
            ext: None,
            preview_data_url: None,
            entries: Some(entries),
            truncated: Some(truncated),
            managed: None,
        });
    }

    if !meta.is_file() {
        return None;
    }
    let size = meta.len();
    let ext = path
        .extension()
        .map(|e| e.to_string_lossy().to_ascii_lowercase())
        .filter(|s| !s.is_empty());
    let is_img = ext.as_deref().is_some_and(is_image_ext);
    let preview_data_url = if is_img {
        preview_for_image(&path, ext.as_deref().unwrap_or(""), size)
    } else {
        None
    };
    let managed = managed_dir.and_then(|dir| {
        let canon_dir = fs::canonicalize(dir).ok()?;
        let canon_file = fs::canonicalize(&path).ok()?;
        canon_file.starts_with(&canon_dir).then_some(true)
    });

    Some(AttachmentInfo {
        path: display,
        name,
        kind: if is_img { "image" } else { "file" }.into(),
        size,
        ext,
        preview_data_url,
        entries: None,
        truncated: None,
        managed,
    })
}

pub(crate) fn attachments_dir() -> Result<PathBuf, String> {
    let root = agent_hud_runtime::local_tools_directory()
        .map_err(|e| format!("无法定位数据目录: {e}"))?;
    Ok(root.join("chat-attachments"))
}

pub(crate) fn inspect_attachments(paths: &[String]) -> Result<Value, String> {
    let managed = attachments_dir().ok();
    let items: Vec<AttachmentInfo> = paths
        .iter()
        .filter_map(|p| inspect_one(p, managed.as_deref()))
        .collect();
    Ok(json!({ "items": items }))
}

pub(crate) fn save_clipboard_image(data_base64: &str, ext_hint: Option<&str>) -> Result<Value, String> {
    let payload = data_base64
        .split_once(",")
        .map(|(_, b)| b)
        .unwrap_or(data_base64)
        .trim();
    if payload.len() > MAX_CLIPBOARD_IMAGE_BYTES.div_ceil(3) * 4 { return Err("图片超过 15 MB".into()); }
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(payload)
        .map_err(|_| "剪贴板图片编码无效".to_owned())?;
    if bytes.is_empty() || bytes.len() > MAX_CLIPBOARD_IMAGE_BYTES {
        return Err("剪贴板图片为空或超过 15MB 上限".into());
    }
    let ext = match ext_hint
        .map(|s| s.trim().trim_start_matches('.').to_ascii_lowercase())
        .as_deref()
    {
        Some("jpg" | "jpeg") => "jpg",
        Some("webp") => "webp",
        Some("gif") => "gif",
        _ => "png",
    };
    let dir = attachments_dir()?;
    fs::create_dir_all(&dir).map_err(|e| format!("无法创建附件目录: {e}"))?;
    let stamp = chrono::Local::now().format("%Y%m%d-%H%M%S");
    let short_id = &uuid::Uuid::new_v4().simple().to_string()[..8];
    let file_name = format!("paste-{stamp}-{short_id}.{ext}");
    let target = dir.join(&file_name);
    let temp = dir.join(format!("{file_name}.tmp"));
    {
        let mut f = fs::File::create(&temp).map_err(|e| format!("写入图片失败: {e}"))?;
        f.write_all(&bytes).map_err(|e| format!("写入图片失败: {e}"))?;
        f.flush().map_err(|e| format!("写入图片失败: {e}"))?;
    }
    fs::rename(&temp, &target).map_err(|e| {
        let _ = fs::remove_file(&temp);
        format!("保存图片失败: {e}")
    })?;
    let info = inspect_one(&target.to_string_lossy(), Some(&dir))
        .ok_or_else(|| "无法读取刚保存的图片".to_owned())?;
    Ok(json!({ "item": info }))
}

pub(crate) fn delete_managed_attachment(raw_path: &str) -> Result<Value, String> {
    let dir = attachments_dir()?;
    let Ok(canon_dir) = fs::canonicalize(&dir) else {
        return Ok(json!({ "deleted": false }));
    };
    let Ok(canon_target) = fs::canonicalize(Path::new(raw_path.trim())) else {
        return Ok(json!({ "deleted": false }));
    };
    if !canon_target.starts_with(&canon_dir) || !canon_target.is_file() {
        return Ok(json!({ "deleted": false }));
    }
    fs::remove_file(&canon_target).map_err(|e| e.to_string())?;
    Ok(json!({ "deleted": true }))
}

pub(crate) fn create_workspace_folder(parent: &str, name: &str) -> Result<Value, String> {
    let parent_path = Path::new(parent.trim());
    if !parent_path.is_dir() {
        return Err("父目录不存在".into());
    }
    let clean = name.trim();
    if clean.is_empty()
        || clean.len() > 80
        || clean == "."
        || clean == ".."
        || clean
            .chars()
            .any(|c| matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|') || c.is_control())
    {
        return Err("文件夹名称包含非法字符".into());
    }
    let target = parent_path.join(clean);
    if !target.exists() {
        fs::create_dir_all(&target).map_err(|e| format!("创建目录失败: {e}"))?;
    } else if !target.is_dir() {
        return Err("同名文件已存在".into());
    }
    Ok(json!({ "path": normalize_display(&target) }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn inspects_files_and_folders_with_top_level_cap() {
        let dir = tempfile::tempdir().unwrap();
        let sub = dir.path().join("示例项目");
        fs::create_dir_all(&sub).unwrap();
        for i in 0..35 {
            fs::write(sub.join(format!("file-{i:02}.txt")), "hello").unwrap();
        }
        let res = inspect_attachments(&[sub.to_string_lossy().into_owned()]).unwrap();
        let item = &res["items"][0];
        assert_eq!(item["kind"], "folder");
        assert_eq!(item["name"], "示例项目");
        assert_eq!(item["entries"].as_array().unwrap().len(), 30);
        assert_eq!(item["truncated"], true);
    }

    #[test]
    fn creates_workspace_subfolder_and_blocks_traversal() {
        let dir = tempfile::tempdir().unwrap();
        let parent = dir.path().to_string_lossy().into_owned();
        let ok = create_workspace_folder(&parent, "新项目").unwrap();
        assert!(Path::new(ok["path"].as_str().unwrap()).is_dir());
        assert!(create_workspace_folder(&parent, "../escape").is_err());
        assert!(create_workspace_folder(&parent, "bad:name").is_err());
    }
}
