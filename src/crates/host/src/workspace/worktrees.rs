use super::*;
pub(super) fn mirror_env_files(repo_root: &Path, dest: &Path) -> Vec<String> {
    let mut copied = Vec::new();
    let include_file = repo_root.join(".worktreeinclude");
    let candidates: Vec<String> = if include_file.is_file() {
        fs::read_to_string(&include_file)
            .unwrap_or_default()
            .lines()
            .map(str::trim)
            .filter(|l| !l.is_empty() && !l.starts_with('#'))
            .map(str::to_owned)
            .collect()
    } else {
        fs::read_dir(repo_root)
            .ok()
            .into_iter()
            .flatten()
            .flatten()
            .filter_map(|e| {
                let name = e.file_name().to_string_lossy().into_owned();
                if (name == ".env" || name.starts_with(".env.")) && e.path().is_file() {
                    Some(name)
                } else {
                    None
                }
            })
            .collect()
    };

    for rel in candidates {
        let rel_path = Path::new(&rel);
        if rel_path
            .components()
            .any(|c| !matches!(c, Component::Normal(_)))
        {
            continue;
        }
        if matches!(
            rel_path
                .components()
                .next()
                .and_then(|c| c.as_os_str().to_str()),
            Some("node_modules" | "target" | ".git")
        ) {
            continue;
        }
        let src = repo_root.join(rel_path);
        let Ok(meta) = fs::metadata(&src) else {
            continue;
        };
        if !meta.is_file() || meta.len() > MAX_ENV_COPY_BYTES {
            continue;
        }
        let dst = dest.join(rel_path);
        if let Some(parent) = dst.parent() {
            let _ = fs::create_dir_all(parent);
        }
        if fs::copy(&src, &dst).is_ok() {
            copied.push(rel);
        }
    }
    copied
}

pub(super) fn worktree_create(root: &str, branch: &str, copy_env: bool) -> Result<Value, String> {
    let branch = branch.trim();
    if !valid_branch_name(branch) {
        return Err("分支名无效：仅支持英文、数字、-、_、.、/，最长 64 字符".into());
    }
    let dir = Path::new(root.trim());
    let (ok, top, err) = run_git(dir, &["rev-parse", "--show-toplevel"])?;
    if !ok {
        return Err(format!("不是 Git 仓库: {}", err.trim()));
    }
    let repo_root = PathBuf::from(top.trim());
    let parent = repo_root
        .parent()
        .ok_or("无法定位仓库父目录来创建 Worktree")?;
    let base_name = repo_root
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("repo");
    let safe_dir = branch.replace(['/', '\\', ':', '*', '?', '"', '<', '>', '|'], "-");
    let wt_parent = parent.join(format!("{base_name}-worktrees"));
    fs::create_dir_all(&wt_parent).map_err(|e| format!("创建 worktrees 目录失败: {e}"))?;
    let dest = wt_parent.join(&safe_dir);
    if dest.exists() {
        return Err(format!("目标目录已存在: {}", dest.display()));
    }
    let dest_str = dest.to_string_lossy().into_owned();
    let (ok, _out, err) = run_git(&repo_root, &["worktree", "add", "-b", branch, &dest_str])?;
    if !ok {
        return Err(format!("创建 Worktree 失败: {}", err.trim()));
    }
    let copied = if copy_env {
        mirror_env_files(&repo_root, &dest)
    } else {
        Vec::new()
    };
    Ok(json!({
        "path": normalize_display_path(&dest),
        "branch": branch,
        "copiedFiles": copied,
    }))
}

pub(super) fn worktree_diff(path: &str) -> Result<Value, String> {
    let dir = Path::new(path.trim());
    if !dir.is_dir() {
        return Err("目录不存在".into());
    }
    let (_, status, _) = run_git(dir, &["status", "--short"])?;
    let (_, stat, _) = run_git(dir, &["diff", "--stat", "HEAD"])?;
    let (_, mut diff, _) = run_git(dir, &["diff", "HEAD"])?;
    let truncated = diff.len() > MAX_DIFF_BYTES;
    if truncated {
        let mut end = MAX_DIFF_BYTES;
        while end > 0 && !diff.is_char_boundary(end) {
            end -= 1;
        }
        diff.truncate(end);
        diff.push_str("\n…（Diff 已截断）");
    }
    Ok(json!({
        "status": status.trim_end(),
        "stat": stat.trim_end(),
        "diff": diff,
        "truncated": truncated,
    }))
}

pub(super) fn worktree_merge(root: &str, branch: &str, squash: bool) -> Result<Value, String> {
    let branch = branch.trim();
    if !valid_branch_name(branch) {
        return Err("分支名无效".into());
    }
    let dir = Path::new(root.trim());
    let (ok, top, err) = run_git(dir, &["rev-parse", "--show-toplevel"])?;
    if !ok {
        return Err(format!("不是 Git 仓库: {}", err.trim()));
    }
    let repo_root = PathBuf::from(top.trim());
    if git_dirty_count(&repo_root) > 0 {
        return Err("主工作区存在未提交改动，请先提交或暂存后再合并".into());
    }
    let (_, before_head, _) = run_git(&repo_root, &["rev-parse", "--short", "HEAD"])?;
    let before_head = before_head.trim().to_owned();

    let (merged, out, err) = if squash {
        run_git(&repo_root, &["merge", "--squash", branch])?
    } else {
        run_git(&repo_root, &["merge", "--no-ff", "--no-edit", branch])?
    };
    if !merged {
        let (_, conflicts, _) = run_git(&repo_root, &["diff", "--name-only", "--diff-filter=U"])
            .unwrap_or((false, String::new(), String::new()));
        let conflict_files: Vec<String> = conflicts
            .lines()
            .map(str::trim)
            .filter(|l| !l.is_empty())
            .map(str::to_owned)
            .collect();
        if squash {
            let _ = run_git(&repo_root, &["reset", "--merge"]);
        } else {
            let _ = run_git(&repo_root, &["merge", "--abort"]);
        }
        return Ok(json!({
            "ok": false,
            "conflict": true,
            "files": conflict_files,
            "beforeHead": before_head,
            "error": format!("合并存在冲突，已自动中止以保护主分支：{}", err.trim()),
        }));
    }
    if squash {
        if git_dirty_count(&repo_root) > 0 {
            let msg = format!("Merge branch '{branch}' (squashed)");
            let (committed, _, cerr) = run_git(&repo_root, &["commit", "-m", &msg])?;
            if !committed {
                let _ = run_git(&repo_root, &["reset", "--merge"]);
                return Err(format!("Squash 提交失败: {}", cerr.trim()));
            }
        }
    }
    let (_, after_head, _) = run_git(&repo_root, &["rev-parse", "--short", "HEAD"])?;
    Ok(json!({
        "ok": true,
        "conflict": false,
        "beforeHead": before_head,
        "afterHead": after_head.trim(),
        "output": out.trim(),
    }))
}

pub(super) fn worktree_remove(
    root: &str,
    wt_path: &str,
    branch: Option<&str>,
    force: bool,
    delete_branch: bool,
) -> Result<Value, String> {
    let dir = Path::new(root.trim());
    let wt = Path::new(wt_path.trim());
    let (ok, top, err) = run_git(dir, &["rev-parse", "--show-toplevel"])?;
    if !ok {
        return Err(format!("不是 Git 仓库: {}", err.trim()));
    }
    let repo_root = PathBuf::from(top.trim());
    if same_path(&repo_root, wt) {
        return Err("不能删除主工作区目录".into());
    }
    let wt_str = wt.to_string_lossy().into_owned();
    let args: Vec<&str> = if force {
        vec!["worktree", "remove", "--force", &wt_str]
    } else {
        vec!["worktree", "remove", &wt_str]
    };
    let (ok, _out, err) = run_git(&repo_root, &args)?;
    if !ok {
        return Err(format!("清理 Worktree 失败: {}", err.trim()));
    }
    let mut branch_deleted = false;
    if delete_branch {
        if let Some(br) = branch.map(str::trim).filter(|b| valid_branch_name(b)) {
            let flag = if force { "-D" } else { "-d" };
            if let Ok((true, _, _)) = run_git(&repo_root, &["branch", flag, br]) {
                branch_deleted = true;
            }
        }
    }
    Ok(json!({
        "ok": true,
        "branchDeleted": branch_deleted,
    }))
}
