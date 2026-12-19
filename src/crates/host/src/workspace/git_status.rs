use super::*;
pub(super) fn git_dirty_count(dir: &Path) -> usize {
    run_git(dir, &["status", "--porcelain"])
        .ok()
        .filter(|(ok, _, _)| *ok)
        .map(|(_, out, _)| out.lines().filter(|l| !l.trim().is_empty()).count())
        .unwrap_or(0)
}

pub(super) fn parse_worktrees(root: &Path, porcelain: &str) -> Vec<WorktreeInfo> {
    let mut items = Vec::new();
    let mut path = String::new();
    let mut head = String::new();
    let mut branch = String::new();

    let flush = |items: &mut Vec<WorktreeInfo>, p: &mut String, h: &mut String, b: &mut String| {
        if p.is_empty() {
            return;
        }
        let wt_path = PathBuf::from(&*p);
        let is_main = same_path(&wt_path, root);
        let dirty_count = if wt_path.is_dir() {
            git_dirty_count(&wt_path)
        } else {
            0
        };
        let short_head = h.chars().take(7).collect::<String>();
        let clean_branch = b.strip_prefix("refs/heads/").unwrap_or(b).to_owned();
        items.push(WorktreeInfo {
            path: normalize_display_path(&wt_path),
            branch: if clean_branch.is_empty() {
                format!("detached@{short_head}")
            } else {
                clean_branch
            },
            head: short_head,
            is_main,
            dirty_count,
        });
        p.clear();
        h.clear();
        b.clear();
    };

    for line in porcelain.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            flush(&mut items, &mut path, &mut head, &mut branch);
        } else if let Some(rest) = trimmed.strip_prefix("worktree ") {
            path = rest.to_owned();
        } else if let Some(rest) = trimmed.strip_prefix("HEAD ") {
            head = rest.to_owned();
        } else if let Some(rest) = trimmed.strip_prefix("branch ") {
            branch = rest.to_owned();
        }
    }
    flush(&mut items, &mut path, &mut head, &mut branch);
    items
}

pub(super) fn inspect_workspace(path: &str) -> Result<Value, String> {
    let dir = Path::new(path.trim());
    if !dir.is_dir() {
        return Ok(json!({
            "exists": false,
            "isGit": false,
            "worktrees": [],
        }));
    }
    let git_top = run_git(dir, &["rev-parse", "--show-toplevel"])
        .ok()
        .filter(|(ok, _, _)| *ok)
        .map(|(_, out, _)| PathBuf::from(out.trim()));
    let Some(repo_root) = git_top else {
        return Ok(json!({
            "exists": true,
            "isGit": false,
            "worktrees": [],
        }));
    };
    let branch = run_git(&repo_root, &["branch", "--show-current"])
        .ok()
        .filter(|(ok, _, _)| *ok)
        .map(|(_, out, _)| out.trim().to_owned())
        .filter(|s| !s.is_empty());
    let head = run_git(&repo_root, &["rev-parse", "--short", "HEAD"])
        .ok()
        .filter(|(ok, _, _)| *ok)
        .map(|(_, out, _)| out.trim().to_owned());
    let dirty_count = git_dirty_count(&repo_root);
    let worktrees = run_git(&repo_root, &["worktree", "list", "--porcelain"])
        .ok()
        .filter(|(ok, _, _)| *ok)
        .map(|(_, out, _)| parse_worktrees(&repo_root, &out))
        .unwrap_or_default();
    Ok(json!({
        "exists": true,
        "isGit": true,
        "repoRoot": normalize_display_path(&repo_root),
        "branch": branch,
        "head": head,
        "dirtyCount": dirty_count,
        "worktrees": worktrees,
    }))
}

pub(super) fn git_status_map(root: &Path) -> HashMap<String, String> {
    let mut map = HashMap::new();
    let Ok((true, out, _)) = run_git(
        root,
        &[
            "-c",
            "core.quotePath=false",
            "status",
            "--porcelain",
            "-uall",
        ],
    ) else {
        return map;
    };
    for line in out.lines() {
        if line.len() < 4 {
            continue;
        }
        let code = line[..2].trim().to_owned();
        let raw_file = line[3..].trim();
        let file = raw_file
            .rsplit_once(" -> ")
            .map(|(_, dest)| dest)
            .unwrap_or(raw_file)
            .trim_matches('"')
            .replace('\\', "/");
        if !code.is_empty() && !file.is_empty() {
            map.insert(file, code);
        }
    }
    map
}
