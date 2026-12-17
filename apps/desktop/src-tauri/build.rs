// the app's own commands (files.rs, downloader.rs); each gets an allow-<name> permission, which lib.rs grants
// to the hosted editor
const COMMANDS: &[&str] = &["pick_files", "choose_save_path", "read_file", "write_chunk", "reveal_file", "take_opened_files",
    "dl_tools", "dl_setup", "dl_probe", "dl_start", "dl_cancel"];

fn main() {
    // the hosted editor's address is baked in at build time (FRAMITY_APP_URL)
    println!("cargo:rerun-if-env-changed=FRAMITY_APP_URL");
    println!("cargo:rerun-if-env-changed=FRAMITY_UPDATER_PUBKEY");
    println!("cargo:rerun-if-env-changed=FRAMITY_UPDATE_URL");
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(COMMANDS)))
        .expect("tauri build script failed");
}
