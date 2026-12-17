//! Files for the hosted editor: native open / save dialogs, and reads and writes limited to the
//! paths the user chose in one of those dialogs or opened from Explorer. The page never names an
//! arbitrary path itself.

use std::collections::HashSet;
use std::fs::OpenOptions;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::Deserialize;
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_dialog::{DialogExt, FilePath};

pub const PROJECT_EXTS: [&str; 2] = ["framity", "capflow"];

#[derive(Default)]
pub struct Files {
    /// paths the page may read or write
    allowed: Mutex<HashSet<PathBuf>>,
    /// project files the app was started with, until the page asks for them
    opened: Mutex<Vec<String>>,
}

#[derive(Deserialize)]
pub struct Filter {
    name: String,
    extensions: Vec<String>,
}

fn key(path: &Path) -> PathBuf {
    std::fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf())
}

pub fn allow(app: &AppHandle, paths: &[String]) {
    let files = app.state::<Files>();
    let mut allowed = files.allowed.lock().unwrap();
    for p in paths {
        allowed.insert(key(Path::new(p)));
    }
}

/// The path, if the user chose it in a dialog (or opened it from Explorer).
pub fn check(files: &Files, path: &str) -> Result<PathBuf, String> {
    let p = PathBuf::from(path);
    if files.allowed.lock().unwrap().contains(&key(&p)) {
        Ok(p)
    } else {
        Err("This file wasn't chosen in a file dialog.".into())
    }
}

/// Project files among the command line arguments (a double-click in Explorer starts the app
/// with the file's path).
pub fn project_args(argv: &[String]) -> Vec<String> {
    argv.iter()
        .skip(1)
        .filter(|a| {
            let p = Path::new(a.as_str());
            let ext = p.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
            PROJECT_EXTS.contains(&ext.as_str()) && p.is_file()
        })
        .cloned()
        .collect()
}

/// Remember the files the app was started with.
pub fn set_opened(app: &AppHandle, paths: Vec<String>) {
    allow(app, &paths);
    app.state::<Files>().opened.lock().unwrap().extend(paths);
}

fn to_strings(paths: Vec<FilePath>) -> Vec<String> {
    paths
        .into_iter()
        .filter_map(|p| p.into_path().ok())
        .map(|p| p.to_string_lossy().into_owned())
        .collect()
}

#[tauri::command]
pub async fn pick_files(app: AppHandle, filters: Vec<Filter>, multiple: bool) -> Vec<String> {
    let mut dialog = app.dialog().file();
    for f in &filters {
        let exts: Vec<&str> = f.extensions.iter().map(String::as_str).collect();
        dialog = dialog.add_filter(&f.name, &exts);
    }
    let picked = if multiple {
        dialog.blocking_pick_files().unwrap_or_default()
    } else {
        dialog.blocking_pick_file().into_iter().collect()
    };
    let paths = to_strings(picked);
    allow(&app, &paths);
    paths
}

#[tauri::command]
pub async fn choose_save_path(app: AppHandle, default_name: String, filters: Vec<Filter>) -> Option<String> {
    let mut dialog = app.dialog().file().set_file_name(&default_name);
    for f in &filters {
        let exts: Vec<&str> = f.extensions.iter().map(String::as_str).collect();
        dialog = dialog.add_filter(&f.name, &exts);
    }
    let path = to_strings(dialog.blocking_save_file().into_iter().collect()).pop()?;
    allow(&app, std::slice::from_ref(&path));
    Some(path)
}

/// The whole file, as raw bytes (an ArrayBuffer in the page).
#[tauri::command]
pub async fn read_file(files: State<'_, Files>, path: String) -> Result<Response, String> {
    let p = check(&files, &path)?;
    std::fs::read(&p).map(Response::new).map_err(|e| e.to_string())
}

/// One piece of a file being saved: the body is the bytes; headers x-path (URI encoded) and
/// x-append ("0" starts the file, "1" adds to it).
#[tauri::command]
pub async fn write_chunk(files: State<'_, Files>, request: Request<'_>) -> Result<(), String> {
    let header = |name: &str| request.headers().get(name).and_then(|v| v.to_str().ok()).unwrap_or("").to_string();
    let path = percent_decode(&header("x-path"));
    let append = header("x-append") == "1";
    let p = check(&files, &path)?;
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("Expected the file's bytes.".into());
    };
    let mut out = OpenOptions::new()
        .create(true)
        .write(true)
        .append(append)
        .truncate(!append)
        .open(&p)
        .map_err(|e| e.to_string())?;
    out.write_all(bytes).map_err(|e| e.to_string())
}

/// Show a saved file in Explorer.
#[tauri::command]
pub async fn reveal_file(files: State<'_, Files>, path: String) -> Result<(), String> {
    let p = check(&files, &path)?;
    tauri_plugin_opener::reveal_item_in_dir(p).map_err(|e| e.to_string())
}

/// Project files the app was started with (once: later calls get only newer ones).
#[tauri::command]
pub fn take_opened_files(files: State<'_, Files>) -> Vec<String> {
    std::mem::take(&mut *files.opened.lock().unwrap())
}

fn percent_decode(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            let hex = std::str::from_utf8(&bytes[i + 1..i + 3]).unwrap_or("");
            if let Ok(b) = u8::from_str_radix(hex, 16) {
                out.push(b);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}
