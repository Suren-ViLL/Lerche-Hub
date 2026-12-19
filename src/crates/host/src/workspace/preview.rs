use super::*;
struct PreviewState {
    root: Option<PathBuf>,
    overrides: HashMap<String, Vec<u8>>,
}

struct PreviewServer {
    port: u16,
    state: Arc<RwLock<PreviewState>>,
}

static PREVIEW_SERVER: OnceLock<Result<PreviewServer, String>> = OnceLock::new();

pub(super) fn mime_for_path(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .as_deref()
    {
        Some("html" | "htm") => "text/html; charset=utf-8",
        Some("css") => "text/css; charset=utf-8",
        Some("js" | "mjs" | "cjs") => "application/javascript; charset=utf-8",
        Some("json" | "map") => "application/json; charset=utf-8",
        Some("svg") => "image/svg+xml",
        Some("png") => "image/png",
        Some("jpg" | "jpeg") => "image/jpeg",
        Some("gif") => "image/gif",
        Some("webp") => "image/webp",
        Some("ico") => "image/x-icon",
        Some("woff2") => "font/woff2",
        Some("woff") => "font/woff",
        Some("ttf") => "font/ttf",
        Some("otf") => "font/otf",
        Some("mp3") => "audio/mpeg",
        Some("wav") => "audio/wav",
        Some("ogg") => "audio/ogg",
        Some("mp4") => "video/mp4",
        Some("webm") => "video/webm",
        Some("wasm") => "application/wasm",
        Some("txt" | "md" | "xml") => "text/plain; charset=utf-8",
        _ => "application/octet-stream",
    }
}

pub(super) fn percent_encode_path(rel: &str) -> String {
    let mut out = String::with_capacity(rel.len() + 16);
    for b in rel.replace('\\', "/").bytes() {
        let safe = b.is_ascii_alphanumeric() || matches!(b, b'/' | b'-' | b'_' | b'.' | b'~');
        if safe {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}

pub(super) fn percent_decode(raw: &str) -> String {
    let bytes = raw.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            let hex = std::str::from_utf8(&bytes[i + 1..i + 3]).ok();
            if let Some(val) = hex.and_then(|h| u8::from_str_radix(h, 16).ok()) {
                out.push(val);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

const MAX_PREVIEW_ASSET_BYTES: u64 = 32 * 1024 * 1024;

pub(super) fn is_loopback_host(host: &str) -> bool {
    let bare = host.trim().to_ascii_lowercase();
    let without_port = bare.split(':').next().unwrap_or("");
    matches!(without_port, "127.0.0.1" | "localhost")
}

/// Blocks hidden dotfiles/dotdirs (`.env`, `.env.*`, `.git`, `.ssh`, `.npmrc`, etc.)
/// and credential/database files from ever being served to previewed HTML scripts.
pub(super) fn is_blocked_preview_rel(rel: &str) -> bool {
    let path = Path::new(rel);
    for comp in path.components() {
        match comp {
            Component::Normal(seg) => {
                let s = seg.to_string_lossy();
                if s.starts_with('.') {
                    return true;
                }
            }
            _ => return true,
        }
    }
    if let Some(name) = path.file_name().and_then(|n| n.to_str()) {
        let lower = name.to_ascii_lowercase();
        if matches!(
            lower.as_str(),
            "id_rsa"
                | "id_ed25519"
                | "credentials"
                | "credentials.json"
                | "secrets.json"
                | "auth.json"
                | "token.json"
        ) || lower.starts_with(".env")
        {
            return true;
        }
    }
    if let Some(ext) = path.extension().and_then(|e| e.to_str()) {
        if matches!(
            ext.to_ascii_lowercase().as_str(),
            "env" | "pem" | "key" | "p12" | "pfx" | "kdbx" | "sqlite" | "sqlite3" | "db" | "jsonl"
        ) {
            return true;
        }
    }
    false
}

pub(super) fn write_http_response(
    stream: &mut TcpStream,
    status: &str,
    content_type: &str,
    body: &[u8],
    head_only: bool,
) {
    let header = format!(
        "HTTP/1.1 {status}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nConnection: close\r\n\r\n",
        body.len()
    );
    let _ = stream.write_all(header.as_bytes());
    if !head_only && !body.is_empty() {
        let _ = stream.write_all(body);
    }
    let _ = stream.flush();
}

fn handle_preview_connection(mut stream: TcpStream, state: Arc<RwLock<PreviewState>>) {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(3)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(5)));
    let mut buf = [0u8; 8192];
    let Ok(n) = stream.read(&mut buf) else {
        return;
    };
    if n == 0 {
        return;
    }
    let req = String::from_utf8_lossy(&buf[..n]);
    let mut lines = req.lines();
    let Some(first_line) = lines.next() else {
        return;
    };
    // Reject DNS-rebinding requests whose Host header isn't loopback.
    for hdr in lines {
        if hdr.trim().is_empty() {
            break;
        }
        if let Some((k, v)) = hdr.split_once(':') {
            if k.trim().eq_ignore_ascii_case("host") && !is_loopback_host(v) {
                write_http_response(
                    &mut stream,
                    "403 Forbidden",
                    "text/plain",
                    b"Forbidden host",
                    false,
                );
                return;
            }
        }
    }
    let mut parts = first_line.split_whitespace();
    let method = parts.next().unwrap_or("");
    let raw_target = parts.next().unwrap_or("/");
    let head_only = method == "HEAD";
    if method != "GET" && !head_only {
        write_http_response(
            &mut stream,
            "405 Method Not Allowed",
            "text/plain",
            b"Method Not Allowed",
            head_only,
        );
        return;
    }
    let path_only = raw_target
        .split('?')
        .next()
        .unwrap_or("/")
        .split('#')
        .next()
        .unwrap_or("/");
    let decoded = percent_decode(path_only);
    let rel = decoded.trim_start_matches('/').replace('\\', "/");
    if (!rel.is_empty() && is_blocked_preview_rel(&rel)) || is_git_internal_rel(&rel) {
        write_http_response(
            &mut stream,
            "403 Forbidden",
            "text/plain",
            b"Forbidden",
            head_only,
        );
        return;
    }

    let (root_opt, override_bytes) = {
        let guard = state.read().unwrap_or_else(PoisonError::into_inner);
        (guard.root.clone(), guard.overrides.get(&rel).cloned())
    };
    let Some(root) = root_opt else {
        write_http_response(
            &mut stream,
            "404 Not Found",
            "text/plain",
            b"No active workspace",
            head_only,
        );
        return;
    };

    if let Some(bytes) = override_bytes {
        let mime = mime_for_path(Path::new(&rel));
        write_http_response(&mut stream, "200 OK", mime, &bytes, head_only);
        return;
    }

    let (canon_root, resolved) =
        match resolve_inside(&root, if rel.is_empty() { None } else { Some(&rel) }) {
            Ok(pair) => pair,
            Err(_) => {
                write_http_response(
                    &mut stream,
                    "404 Not Found",
                    "text/plain",
                    b"Not Found",
                    head_only,
                );
                return;
            }
        };
    let file_path = if resolved.is_dir() {
        match fs::canonicalize(resolved.join("index.html")) {
            Ok(p) if p.starts_with(&canon_root) => p,
            _ => {
                write_http_response(
                    &mut stream,
                    "404 Not Found",
                    "text/plain",
                    b"Not Found",
                    head_only,
                );
                return;
            }
        }
    } else {
        resolved
    };
    if !file_path.is_file() {
        write_http_response(
            &mut stream,
            "404 Not Found",
            "text/plain",
            b"Not Found",
            head_only,
        );
        return;
    }
    if fs::metadata(&file_path).is_ok_and(|m| m.len() > MAX_PREVIEW_ASSET_BYTES) {
        write_http_response(
            &mut stream,
            "413 Payload Too Large",
            "text/plain",
            b"Asset too large",
            head_only,
        );
        return;
    }
    match fs::read(&file_path) {
        Ok(bytes) => {
            let mime = mime_for_path(&file_path);
            write_http_response(&mut stream, "200 OK", mime, &bytes, head_only);
        }
        Err(_) => {
            write_http_response(
                &mut stream,
                "500 Internal Server Error",
                "text/plain",
                b"Read error",
                head_only,
            );
        }
    }
}

fn ensure_preview_server() -> Result<&'static PreviewServer, String> {
    PREVIEW_SERVER
        .get_or_init(|| {
            let listener = TcpListener::bind("127.0.0.1:0")
                .map_err(|e| format!("无法启动本地预览服务: {e}"))?;
            let port = listener
                .local_addr()
                .map_err(|e| format!("无法获取预览端口: {e}"))?
                .port();
            let state = Arc::new(RwLock::new(PreviewState {
                root: None,
                overrides: HashMap::new(),
            }));
            let bg_state = Arc::clone(&state);
            std::thread::Builder::new()
                .name("lerche-preview-http".into())
                .spawn(move || {
                    for conn in listener.incoming().flatten() {
                        let st = Arc::clone(&bg_state);
                        std::thread::spawn(move || handle_preview_connection(conn, st));
                    }
                })
                .map_err(|e| format!("启动预览线程失败: {e}"))?;
            Ok(PreviewServer { port, state })
        })
        .as_ref()
        .map_err(Clone::clone)
}

pub(super) fn preview_url(root: &str, rel: &str, content: Option<&str>) -> Result<Value, String> {
    let (canon_root, target) = resolve_inside(Path::new(root.trim()), Some(rel))?;
    if !target.is_file() {
        return Err("目标不是文件".into());
    }
    // Confine static preview serving to the HTML file's own directory (never exposing
    // sibling projects in the workspace), and still guaranteed inside `canon_root`.
    let serve_root = target
        .parent()
        .filter(|p| p.starts_with(&canon_root))
        .map(Path::to_path_buf)
        .unwrap_or_else(|| canon_root.clone());
    let clean_rel = target
        .strip_prefix(&serve_root)
        .unwrap_or(&target)
        .to_string_lossy()
        .replace('\\', "/");
    let server = ensure_preview_server()?;
    {
        let mut guard = server.state.write().unwrap_or_else(PoisonError::into_inner);
        let root_changed = guard
            .root
            .as_ref()
            .is_none_or(|prev| !same_path(prev, &serve_root));
        if root_changed {
            guard.root = Some(serve_root);
        }
        // Only keep the currently active preview buffer as an override so closed
        // tabs never shadow later disk edits.
        guard.overrides.clear();
        if let Some(live) = content {
            guard
                .overrides
                .insert(clean_rel.clone(), live.as_bytes().to_vec());
        }
    }
    let url = format!(
        "http://127.0.0.1:{}/{}",
        server.port,
        percent_encode_path(&clean_rel)
    );
    Ok(json!({
        "url": url,
        "port": server.port,
    }))
}

pub(super) fn invalidate_preview(target: &Path, canon_root: &Path) {
    if let Some(Ok(server)) = PREVIEW_SERVER.get() {
        let mut guard = server.state.write().unwrap_or_else(PoisonError::into_inner);
        if let Some(serve_root) = guard.root.clone() {
            if let Ok(rel_in_serve) = target.strip_prefix(&serve_root) {
                let key = rel_in_serve.to_string_lossy().replace('\\', "/");
                guard.overrides.remove(&key);
            } else if same_path(&serve_root, canon_root) {
                let key = target
                    .strip_prefix(canon_root)
                    .unwrap_or(target)
                    .to_string_lossy()
                    .replace('\\', "/");
                guard.overrides.remove(&key);
            }
        }
    }
}
