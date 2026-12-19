use super::*;
use std::os::windows::process::CommandExt;
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

pub(super) fn hidden_command(program: &str) -> Command {
    let mut cmd = Command::new(program);
    cmd.creation_flags(CREATE_NO_WINDOW);
    cmd
}

pub(super) fn same_canonical(a: &Path, b: &Path) -> bool {
    normalize_display_path(a).eq_ignore_ascii_case(&normalize_display_path(b))
}
pub(super) fn pick_folder() -> Result<Value, String> {
    let script = r#"
Add-Type -AssemblyName System.Windows.Forms
$dlg = New-Object System.Windows.Forms.FolderBrowserDialog
$dlg.Description = '选择 Lerche Hub 工作区文件夹'
$dlg.UseDescriptionForTitle = $true
$dlg.ShowNewFolderButton = $true
if ($dlg.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {
  [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
  Write-Output $dlg.SelectedPath
}
"#;
    let out = Command::new("powershell.exe")
        .args([
            "-NoProfile",
            "-STA",
            "-WindowStyle",
            "Hidden",
            "-Command",
            script,
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| format!("无法打开文件夹选择框: {e}"))?;
    let chosen = String::from_utf8_lossy(&out.stdout).trim().to_owned();
    if chosen.is_empty() {
        return Ok(json!({ "path": Value::Null }));
    }
    return Ok(json!({ "path": chosen }));
}
pub(super) fn open(path: &Path) -> std::io::Result<()> {
    Command::new("explorer.exe").arg(path).spawn().map(|_| ())
}
pub(super) fn terminal(dir: &Path) -> std::io::Result<()> {
    Command::new("wt.exe")
        .arg("-d")
        .arg(dir)
        .spawn()
        .or_else(|_| {
            // Pass the directory to CreateProcess, never to a shell command line.
            Command::new("powershell.exe")
                .current_dir(dir)
                .creation_flags(0x00000010)
                .spawn()
        })
        .map(|_| ())
}
