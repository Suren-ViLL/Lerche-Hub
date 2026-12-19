//! Modern Windows Explorer-style folder and multi-file dialogs backed by COM
//! `IFileOpenDialog` on a dedicated STA thread (fast, supports address bar paste
//! and inline folder creation, no PowerShell or WinForms dependency).
use std::path::PathBuf;
use windows::{
    core::{HSTRING, PWSTR},
    Win32::{
        Foundation::{ERROR_CANCELLED, HWND},
        System::Com::{
            CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize,
            CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED, COINIT_DISABLE_OLE1DDE,
        },
        UI::Shell::{
            FileOpenDialog, IFileOpenDialog, SHCreateItemFromParsingName, IShellItem,
            FOS_ALLOWMULTISELECT, FOS_FILEMUSTEXIST, FOS_FORCEFILESYSTEM, FOS_PICKFOLDERS,
            SIGDN_FILESYSPATH,
        },
    },
};

struct ComGuard;
impl Drop for ComGuard {
    fn drop(&mut self) {
        unsafe { CoUninitialize() };
    }
}

fn is_cancelled(err: &windows::core::Error) -> bool {
    err.code() == ERROR_CANCELLED.to_hresult()
}

unsafe fn shell_item_path(item: &IShellItem) -> Option<PathBuf> {
    let raw: PWSTR = item.GetDisplayName(SIGDN_FILESYSPATH).ok()?;
    let result = raw.to_string().ok().map(PathBuf::from);
    CoTaskMemFree(Some(raw.0 as *const core::ffi::c_void));
    result
}

unsafe fn apply_initial_folder(dialog: &IFileOpenDialog, initial_dir: Option<&str>) {
    let Some(dir) = initial_dir.map(str::trim).filter(|s| !s.is_empty()) else {
        return;
    };
    if !std::path::Path::new(dir).is_dir() {
        return;
    }
    let wide = HSTRING::from(dir);
    if let Ok(item) = SHCreateItemFromParsingName::<_, _, IShellItem>(&wide, None) {
        let _ = dialog.SetFolder(&item);
    }
}

/// Opens the modern Windows folder picker on a dedicated STA thread.
/// Returns `Ok(None)` when the user cancels.
pub(crate) fn pick_folder(
    owner_hwnd: Option<isize>,
    title: &str,
    initial_dir: Option<String>,
) -> Result<Option<PathBuf>, String> {
    let title = title.to_owned();
    std::thread::Builder::new()
        .name("lerche-folder-dialog".into())
        .spawn(move || unsafe {
            let hr = CoInitializeEx(None, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE);
            if hr.is_err() {
                return Err(format!("无法初始化系统文件对话框 ({hr:?})"));
            }
            let _com = ComGuard;
            let dialog: IFileOpenDialog =
                CoCreateInstance(&FileOpenDialog, None, CLSCTX_INPROC_SERVER)
                    .map_err(|e| format!("无法创建文件夹选择框: {e}"))?;
            let opts = dialog
                .GetOptions()
                .map_err(|e| format!("无法读取选择框选项: {e}"))?;
            dialog
                .SetOptions(opts | FOS_PICKFOLDERS | FOS_FORCEFILESYSTEM)
                .map_err(|e| format!("无法设置文件夹选择模式: {e}"))?;
            let title_h = HSTRING::from(title.as_str());
            let _ = dialog.SetTitle(&title_h);
            apply_initial_folder(&dialog, initial_dir.as_deref());
            let owner = owner_hwnd
                .map(|raw| HWND(raw as *mut core::ffi::c_void))
                .unwrap_or_default();
            match dialog.Show(Some(owner)) {
                Ok(()) => {}
                Err(e) if is_cancelled(&e) => return Ok(None),
                Err(e) => return Err(format!("打开文件夹选择框失败: {e}")),
            }
            let item = dialog
                .GetResult()
                .map_err(|e| format!("读取所选文件夹失败: {e}"))?;
            Ok(shell_item_path(&item))
        })
        .map_err(|e| format!("无法启动文件夹选择线程: {e}"))?
        .join()
        .map_err(|_| "文件夹选择线程异常退出".to_owned())?
}

/// Opens the modern Windows multi-file picker on a dedicated STA thread.
/// Returns `Ok(vec![])` when the user cancels.
pub(crate) fn pick_files(
    owner_hwnd: Option<isize>,
    title: &str,
    initial_dir: Option<String>,
) -> Result<Vec<PathBuf>, String> {
    let title = title.to_owned();
    std::thread::Builder::new()
        .name("lerche-file-dialog".into())
        .spawn(move || unsafe {
            let hr = CoInitializeEx(None, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE);
            if hr.is_err() {
                return Err(format!("无法初始化系统文件对话框 ({hr:?})"));
            }
            let _com = ComGuard;
            let dialog: IFileOpenDialog =
                CoCreateInstance(&FileOpenDialog, None, CLSCTX_INPROC_SERVER)
                    .map_err(|e| format!("无法创建文件选择框: {e}"))?;
            let opts = dialog
                .GetOptions()
                .map_err(|e| format!("无法读取选择框选项: {e}"))?;
            dialog
                .SetOptions(opts | FOS_ALLOWMULTISELECT | FOS_FORCEFILESYSTEM | FOS_FILEMUSTEXIST)
                .map_err(|e| format!("无法设置多选模式: {e}"))?;
            let title_h = HSTRING::from(title.as_str());
            let _ = dialog.SetTitle(&title_h);
            apply_initial_folder(&dialog, initial_dir.as_deref());
            let owner = owner_hwnd
                .map(|raw| HWND(raw as *mut core::ffi::c_void))
                .unwrap_or_default();
            match dialog.Show(Some(owner)) {
                Ok(()) => {}
                Err(e) if is_cancelled(&e) => return Ok(Vec::new()),
                Err(e) => return Err(format!("打开文件选择框失败: {e}")),
            }
            let results = dialog
                .GetResults()
                .map_err(|e| format!("读取所选文件失败: {e}"))?;
            let count = results.GetCount().unwrap_or(0);
            let mut out = Vec::with_capacity(count as usize);
            for i in 0..count {
                if let Ok(item) = results.GetItemAt(i) {
                    if let Some(path) = shell_item_path(&item) {
                        out.push(path);
                    }
                }
            }
            Ok(out)
        })
        .map_err(|e| format!("无法启动文件选择线程: {e}"))?
        .join()
        .map_err(|_| "文件选择线程异常退出".to_owned())?
}
