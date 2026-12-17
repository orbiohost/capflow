//! Framity Studio for Windows: a WebView2 window around the hosted editor, with native file
//! dialogs and file access (files.rs), the Video downloader run on this PC (downloader.rs), a menu bar (menu.rs), .framity file association, system
//! notifications and self-update.
//!
//! Build-time settings (environment variables):
//!   FRAMITY_APP_URL          the hosted editor, e.g. https://framity.app (default http://localhost:3000)
//!   FRAMITY_UPDATER_PUBKEY   the updater's public key (tauri signer generate); no key, no updates
//!   FRAMITY_UPDATE_URL       where latest.json is (default <app url>/downloads/desktop/latest.json)

mod downloader;
mod files;
mod menu;

use tauri::ipc::CapabilityBuilder;
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder};

const APP_URL: &str = match option_env!("FRAMITY_APP_URL") {
    Some(url) => url,
    None => "http://localhost:3000",
};

fn app_url() -> &'static str {
    match APP_URL.trim_end_matches('/') {
        "" => "http://localhost:3000",
        url => url,
    }
}

/// Bring the window forward and hand it the project files a second launch was given.
fn open_files(app: &AppHandle, paths: Vec<String>) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
    if !paths.is_empty() {
        files::allow(app, &paths);
        let _ = app.emit("open-files", paths);
    }
}

pub fn run() {
    tauri::Builder::default()
        // one copy of the app: double-clicking a project while it runs opens it there
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            open_files(app, files::project_args(&argv));
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .manage(files::Files::default())
        .manage(downloader::Downloads::default())
        .invoke_handler(tauri::generate_handler![
            files::pick_files,
            files::choose_save_path,
            files::read_file,
            files::write_chunk,
            files::reveal_file,
            files::take_opened_files,
            downloader::dl_tools,
            downloader::dl_setup,
            downloader::dl_probe,
            downloader::dl_start,
            downloader::dl_cancel,
        ])
        .setup(|app| {
            // the hosted editor may use the app's commands and these plugins; no other site may
            let mut editor = CapabilityBuilder::new("hosted-editor")
                .remote(format!("{}/*", app_url()))
                .window("main")
                .permission("core:default")
                .permission("notification:default")
                .permission("opener:default");
            for cmd in ["pick-files", "choose-save-path", "read-file", "write-chunk", "reveal-file", "take-opened-files", "dl-tools", "dl-setup", "dl-probe", "dl-start", "dl-cancel"] {
                editor = editor.permission(format!("allow-{cmd}"));
            }
            app.add_capability(editor)?;

            files::set_opened(app.handle(), files::project_args(&std::env::args().collect::<Vec<_>>()));
            menu::install(app)?;

            WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title("Framity Studio")
                .inner_size(1440.0, 900.0)
                .min_inner_size(1024.0, 640.0)
                .maximized(true)
                // files dragged in from Explorer reach the page as ordinary drops
                .disable_drag_drop_handler()
                .initialization_script(&format!("window.__FRAMITY_URL__ = {:?};", app_url()))
                .build()?;

            if let Some(pubkey) = option_env!("FRAMITY_UPDATER_PUBKEY").filter(|k| !k.is_empty()) {
                app.handle().plugin(tauri_plugin_updater::Builder::new().pubkey(pubkey).build())?;
                check_for_update(app.handle().clone());
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("Framity Studio could not start");
}

/// Look for a newer version once at start; ask before installing it.
fn check_for_update(app: AppHandle) {
    use tauri_plugin_dialog::{DialogExt, MessageDialogButtons};
    use tauri_plugin_updater::UpdaterExt;

    let url = option_env!("FRAMITY_UPDATE_URL")
        .map(str::to_string)
        .unwrap_or_else(|| format!("{}/downloads/desktop/latest.json", app_url()));
    tauri::async_runtime::spawn(async move {
        let Ok(endpoint) = url.parse() else { return };
        let Ok(updater) = app.updater_builder().endpoints(vec![endpoint]).and_then(|b| b.build()) else { return };
        let Ok(Some(update)) = updater.check().await else { return };
        let handle = app.clone();
        app.dialog()
            .message(format!("Framity Studio {} is ready. Install it and restart now?", update.version))
            .title("Update available")
            .buttons(MessageDialogButtons::OkCancelCustom("Install and restart".into(), "Later".into()))
            .show(move |yes| {
                if !yes {
                    return;
                }
                tauri::async_runtime::spawn(async move {
                    if update.download_and_install(|_, _| {}, || {}).await.is_ok() {
                        handle.restart();
                    }
                });
            });
    });
}
