use super::*;
pub(super) fn hidden_command(program: &str) -> Command {
    Command::new(program)
}
pub(super) fn same_canonical(a: &Path, b: &Path) -> bool {
    a == b
}
pub(super) fn pick_folder() -> Result<Value, String> {
    Err("Folder picker is unavailable on this platform".into())
}
pub(super) fn open(path: &Path) -> std::io::Result<()> {
    let program = if cfg!(target_os = "macos") {
        "open"
    } else {
        "xdg-open"
    };
    Command::new(program).arg(path).spawn().map(|_| ())
}
pub(super) fn terminal(dir: &Path) -> std::io::Result<()> {
    let mut command = if cfg!(target_os = "macos") {
        let mut cmd = Command::new("open");
        cmd.args(["-a", "Terminal"]).arg(dir);
        cmd
    } else {
        Command::new("x-terminal-emulator")
    };
    command.current_dir(dir).spawn().map(|_| ())
}
