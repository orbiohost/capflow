//! The Video downloader, run on this PC instead of the server: yt-dlp fetches the video over the
//! user's own connection (sites rarely block a home connection, and the server's bandwidth is
//! not used) and FFmpeg joins picture and sound. The file goes where the user chose in a save
//! dialog (files.rs), never anywhere the page names itself.
//!
//! yt-dlp and FFmpeg are not in the installer: they are fetched on first use into the app's data
//! folder (tools/), checked against the SHA-256 sums published with them, and yt-dlp updates
//! itself once a week (sites change often).
//!
//! Only links to the sites the server's downloader accepts are opened (SITES, kept in step with
//! api/src/lib/imports.js), one video at a time (no playlists), and the link is passed after "--"
//! so it can never be read as an option.

use std::collections::HashMap;
use std::io::{BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime};

use serde::Serialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Emitter, Manager, State};

use crate::files::{self, Files};

const YTDLP_URL: &str = "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe";
const YTDLP_SUMS: &str = "https://github.com/yt-dlp/yt-dlp/releases/latest/download/SHA2-256SUMS";
const FFMPEG_ZIP: &str = "ffmpeg-master-latest-win64-gpl.zip";
const FFMPEG_BASE: &str = "https://github.com/yt-dlp/FFmpeg-Builds/releases/download/latest";
const UPDATE_EVERY: Duration = Duration::from_secs(7 * 24 * 3600);

/// Hosts per site, as the server accepts them (api/src/lib/imports.js SITES).
const SITES: &[(&str, &[&str])] = &[
    ("youtube", &["youtube.com", "youtu.be", "youtube-nocookie.com"]),
    ("instagram", &["instagram.com"]),
    ("facebook", &["facebook.com", "fb.watch"]),
    ("tiktok", &["tiktok.com"]),
    ("x", &["x.com", "twitter.com"]),
    ("vimeo", &["vimeo.com"]),
    ("pinterest", &["pinterest.com", "pin.it"]),
];

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[derive(Default)]
pub struct Downloads {
    /// running downloads: the page's id -> yt-dlp's process id
    running: Mutex<HashMap<String, u32>>,
    setup: tauri::async_runtime::Mutex<()>,
}

fn tools_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_local_data_dir().map_err(|e| e.to_string())?.join("tools");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

fn command(exe: &Path) -> Command {
    let mut cmd = Command::new(exe);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd.stdin(Stdio::null());
    cmd
}

/// The site a link belongs to, or None. https only, no user:password, a listed host.
fn site_of(link: &str) -> Option<&'static str> {
    let rest = link.trim().strip_prefix("https://")?;
    let host_part = rest.split(['/', '?', '#']).next()?;
    if host_part.contains('@') {
        return None;
    }
    let host = host_part.split(':').next()?.to_ascii_lowercase();
    SITES.iter().find_map(|(site, hosts)| {
        hosts.iter().any(|h| host == *h || host.ends_with(&format!(".{h}"))).then_some(*site)
    })
}

// --- tools ---------------------------------------------------------------------------------------

#[derive(Serialize)]
pub struct Tools {
    ready: bool,
}

#[tauri::command]
pub fn dl_tools(app: AppHandle) -> Result<Tools, String> {
    let dir = tools_dir(&app)?;
    Ok(Tools { ready: ["yt-dlp.exe", "ffmpeg.exe", "ffprobe.exe"].iter().all(|f| dir.join(f).is_file()) })
}

async fn get(url: &str) -> Result<reqwest::Response, String> {
    // TLS with ring, as the updater does (reqwest is built without a provider of its own)
    if rustls::crypto::CryptoProvider::get_default().is_none() {
        #[allow(deprecated)] // the same provider the updater installs; one provider per app
        let _ = rustls::crypto::ring::default_provider().install_default();
    }
    let res = reqwest::Client::builder()
        .user_agent("FramityStudio")
        .build()
        .map_err(|e| e.to_string())?
        .get(url)
        .send()
        .await
        .map_err(|e| format!("Could not reach {url}: {e}"))?;
    if !res.status().is_success() {
        return Err(format!("{url} answered {}", res.status()));
    }
    Ok(res)
}

/// Download `url` to `dest`, reporting progress as `step`; returns the file's SHA-256 (hex).
async fn fetch_to(app: &AppHandle, url: &str, dest: &Path, step: &str) -> Result<String, String> {
    let mut res = get(url).await?;
    let total = res.content_length().unwrap_or(0);
    let mut file = std::fs::File::create(dest).map_err(|e| e.to_string())?;
    let mut hash = Sha256::new();
    let mut done = 0u64;
    let mut last = 0u64;
    while let Some(chunk) = res.chunk().await.map_err(|e| e.to_string())? {
        file.write_all(&chunk).map_err(|e| e.to_string())?;
        hash.update(&chunk);
        done += chunk.len() as u64;
        if done - last > 512 * 1024 {
            last = done;
            let _ = app.emit("dl-setup", json!({ "step": step, "done": done, "total": total }));
        }
    }
    Ok(hash.finalize().iter().map(|b| format!("{b:02x}")).collect())
}

/// The hash listed for `name` in a SHA256SUMS-style file ("<hex>  <name>").
async fn listed_sum(url: &str, name: &str) -> Result<String, String> {
    let text = get(url).await?.text().await.map_err(|e| e.to_string())?;
    text.lines()
        .filter_map(|l| l.split_once(char::is_whitespace))
        .find(|(_, file)| file.trim().trim_start_matches('*') == name)
        .map(|(sum, _)| sum.to_ascii_lowercase())
        .ok_or_else(|| format!("{name} is not in the published checksums"))
}

/// Fetch yt-dlp and FFmpeg (first use, or when one is missing).
#[tauri::command]
pub async fn dl_setup(app: AppHandle, downloads: State<'_, Downloads>) -> Result<(), String> {
    let _one_at_a_time = downloads.setup.lock().await;
    let dir = tools_dir(&app)?;

    if !dir.join("yt-dlp.exe").is_file() {
        let part = dir.join("yt-dlp.exe.part");
        let sum = fetch_to(&app, YTDLP_URL, &part, "yt-dlp").await?;
        if sum != listed_sum(YTDLP_SUMS, "yt-dlp.exe").await? {
            let _ = std::fs::remove_file(&part);
            return Err("The downloaded yt-dlp did not match its published checksum.".into());
        }
        std::fs::rename(&part, dir.join("yt-dlp.exe")).map_err(|e| e.to_string())?;
    }

    if !dir.join("ffmpeg.exe").is_file() || !dir.join("ffprobe.exe").is_file() {
        let zip_path = dir.join("ffmpeg.zip.part");
        let sum = fetch_to(&app, &format!("{FFMPEG_BASE}/{FFMPEG_ZIP}"), &zip_path, "ffmpeg").await?;
        if sum != listed_sum(&format!("{FFMPEG_BASE}/checksums.sha256"), FFMPEG_ZIP).await? {
            let _ = std::fs::remove_file(&zip_path);
            return Err("The downloaded FFmpeg did not match its published checksum.".into());
        }
        let _ = app.emit("dl-setup", json!({ "step": "unpack" }));
        let unpacked = unpack_ffmpeg(&zip_path, &dir);
        let _ = std::fs::remove_file(&zip_path);
        unpacked?;
    }
    Ok(())
}

fn unpack_ffmpeg(zip_path: &Path, dir: &Path) -> Result<(), String> {
    let file = std::fs::File::open(zip_path).map_err(|e| e.to_string())?;
    let mut archive = zip::ZipArchive::new(file).map_err(|e| e.to_string())?;
    for want in ["ffmpeg.exe", "ffprobe.exe"] {
        let name = (0..archive.len())
            .filter_map(|i| archive.name_for_index(i).and_then(|n| n.ok()).map(|n| n.to_string()))
            .find(|n| n.ends_with(&format!("/bin/{want}")))
            .ok_or_else(|| format!("{want} is not in the FFmpeg download"))?;
        let mut entry = archive.by_name(&name).map_err(|e| e.to_string())?;
        let mut out = std::fs::File::create(dir.join(want)).map_err(|e| e.to_string())?;
        std::io::copy(&mut entry, &mut out).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// yt-dlp updates itself (it checks the release's signature) when its copy is a week old.
fn update_if_old(ytdlp: &Path) {
    let age = std::fs::metadata(ytdlp)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| SystemTime::now().duration_since(t).ok());
    if age.is_some_and(|a| a < UPDATE_EVERY) {
        return;
    }
    let updated = command(ytdlp).arg("-U").stdout(Stdio::null()).stderr(Stdio::null()).status();
    if updated.is_ok() {
        // the next check is a week from now, whether or not there was a newer version
        let _ = std::fs::File::options().append(true).open(ytdlp).and_then(|f| f.set_modified(SystemTime::now()));
    }
}

// --- check a link ----------------------------------------------------------------------------------

/// Title, picture, length and the formats on offer, for the page to choose from.
#[tauri::command]
pub async fn dl_probe(app: AppHandle, url: String) -> Result<Value, String> {
    let site = site_of(&url).ok_or("This link isn't from a site the downloader supports.")?;
    let dir = tools_dir(&app)?;
    let ytdlp = dir.join("yt-dlp.exe");
    tauri::async_runtime::spawn_blocking(move || {
        update_if_old(&ytdlp);
        let out = command(&ytdlp)
            .args(["-J", "--no-playlist", "--no-warnings", "--ffmpeg-location"])
            .arg(&dir)
            .arg("--")
            .arg(url.trim())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .output()
            .map_err(|e| format!("yt-dlp could not start: {e}"))?;
        if !out.status.success() {
            return Err(last_error(&String::from_utf8_lossy(&out.stderr)));
        }
        let info: Value = serde_json::from_slice(&out.stdout).map_err(|_| "The site sent something unexpected.".to_string())?;
        if info.get("_type").and_then(Value::as_str) == Some("playlist") {
            return Err("This is a playlist or channel. Paste the link of one video.".into());
        }
        let formats: Vec<Value> = info["formats"]
            .as_array()
            .map(|list| {
                list.iter()
                    .filter(|f| f.get("has_drm").and_then(Value::as_bool) != Some(true))
                    .map(|f| {
                        json!({
                            "id": f["format_id"], "ext": f["ext"], "width": f["width"], "height": f["height"],
                            "vcodec": f["vcodec"], "acodec": f["acodec"], "fps": f["fps"], "tbr": f["tbr"],
                            "filesize": f["filesize"], "filesizeApprox": f["filesize_approx"], "protocol": f["protocol"],
                        })
                    })
                    .collect()
            })
            .unwrap_or_default();
        Ok(json!({
            "site": site,
            "title": info["title"], "thumbnail": info["thumbnail"], "duration": info["duration"],
            "uploader": info.get("uploader").or_else(|| info.get("channel")),
            "url": info.get("webpage_url").and_then(Value::as_str).unwrap_or(url.trim()),
            "formats": formats,
        }))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// yt-dlp's last "ERROR:" line, without the prefix: the page turns it into plain words.
fn last_error(stderr: &str) -> String {
    stderr
        .lines()
        .rev()
        .find(|l| l.contains("ERROR"))
        .or_else(|| stderr.lines().rev().find(|l| !l.trim().is_empty()))
        .map(|l| l.trim().trim_start_matches("ERROR:").trim().to_string())
        .filter(|l| !l.is_empty())
        .unwrap_or_else(|| "The download failed.".into())
}

// --- download --------------------------------------------------------------------------------------

/// Download `format` (a yt-dlp format selector) of `url` to `path`, a file the user chose in the
/// save dialog. Progress arrives as "dl-progress" events: { id, fraction } then { id, done } or
/// { id, error }.
#[tauri::command]
pub async fn dl_start(
    app: AppHandle,
    files: State<'_, Files>,
    downloads: State<'_, Downloads>,
    id: String,
    url: String,
    format: String,
    path: String,
) -> Result<(), String> {
    site_of(&url).ok_or("This link isn't from a site the downloader supports.")?;
    if !format.chars().all(|c| c.is_ascii_alphanumeric() || "[]<>=^*+/._-!?:,".contains(c)) || format.len() > 300 {
        return Err("Choose a quality again.".into());
    }
    let target = files::check(&files, &path)?;
    let merge = if target.extension().and_then(|e| e.to_str()).is_some_and(|e| e.eq_ignore_ascii_case("m4a")) { "m4a" } else { "mp4" };
    let dir = tools_dir(&app)?;
    // yt-dlp reads -o as a template: a % in the chosen path must stay a %
    let template = target.to_string_lossy().replace('%', "%%");

    let mut child = command(&dir.join("yt-dlp.exe"))
        // --print implies --quiet: --progress keeps the progress lines coming
        .args(["--no-playlist", "--no-warnings", "--newline", "--progress", "--no-part", "--force-overwrites", "-f"])
        .arg(&format)
        // video: picture and sound joined into MP4; sound only: an M4A (AAC copied, anything else converted)
        .args(if merge == "m4a" { vec!["-x", "--audio-format", "m4a"] } else { vec!["--merge-output-format", "mp4", "--remux-video", "mp4"] })
        .arg("--ffmpeg-location")
        .arg(&dir)
        .args(["--progress-template", "download:FRAMITY %(progress.downloaded_bytes)s %(progress.total_bytes)s %(progress.total_bytes_estimate)s %(info.format_id)s"])
        .args(["--print", "after_move:FRAMITY-DONE"])
        .arg("-o")
        .arg(&template)
        .arg("--")
        .arg(url.trim())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("yt-dlp could not start: {e}"))?;
    downloads.running.lock().unwrap().insert(id.clone(), child.id());
    let (stdout, stderr) = (child.stdout.take(), child.stderr.take());
    let errors = Arc::new(Mutex::new(String::new()));
    if let Some(mut err) = stderr {
        let errors = errors.clone();
        std::thread::spawn(move || {
            let mut text = String::new();
            let _ = err.read_to_string(&mut text);
            *errors.lock().unwrap() = text;
        });
    }

    let handle = app.clone();
    std::thread::spawn(move || {
        // picture and sound come as two downloads: the first is most of the bytes
        let mut streams: Vec<String> = Vec::new();
        let mut finished = false;
        if let Some(out) = stdout {
            for line in BufReader::new(out).lines().map_while(Result::ok) {
                if line.trim() == "FRAMITY-DONE" {
                    finished = true;
                    continue;
                }
                let Some(rest) = line.strip_prefix("FRAMITY ") else { continue };
                let parts: Vec<&str> = rest.split_whitespace().collect();
                if parts.len() < 4 {
                    continue;
                }
                let num = |s: &str| s.parse::<f64>().ok().filter(|v| *v > 0.0);
                let (Some(done), Some(total)) = (num(parts[0]), num(parts[1]).or_else(|| num(parts[2]))) else { continue };
                if !streams.iter().any(|s| s == parts[3]) {
                    streams.push(parts[3].to_string());
                }
                let (from, span) = if streams.len() > 1 { (0.85, 0.1) } else { (0.0, 0.85) };
                let fraction = from + span * (done / total).min(1.0);
                let _ = handle.emit("dl-progress", json!({ "id": id, "fraction": fraction }));
            }
        }
        // stdout ends when yt-dlp does (or is stopped), so this does not wait long
        let status = child.wait();
        let state = handle.state::<Downloads>();
        let cancelled = state.running.lock().unwrap().remove(&id).is_none();
        if cancelled {
            return; // dl_cancel removed it and told the page
        }
        if finished && status.map(|s| s.success()).unwrap_or(false) {
            let _ = handle.emit("dl-progress", json!({ "id": id, "done": true }));
        } else {
            std::thread::sleep(Duration::from_millis(200)); // let stderr finish
            let message = last_error(&errors.lock().unwrap());
            let _ = handle.emit("dl-progress", json!({ "id": id, "error": message }));
        }
    });
    Ok(())
}

#[tauri::command]
pub fn dl_cancel(app: AppHandle, downloads: State<'_, Downloads>, id: String) {
    let pid = downloads.running.lock().unwrap().remove(&id);
    if let Some(pid) = pid {
        // yt-dlp and the FFmpeg it started
        let _ = command(Path::new("taskkill")).args(["/T", "/F", "/PID", &pid.to_string()]).stdout(Stdio::null()).stderr(Stdio::null()).status();
        let _ = app.emit("dl-progress", json!({ "id": id, "cancelled": true }));
    }
}

#[cfg(test)]
mod tests {
    use super::site_of;

    #[test]
    fn sites() {
        assert_eq!(site_of("https://www.youtube.com/watch?v=x"), Some("youtube"));
        assert_eq!(site_of("https://youtu.be/x"), Some("youtube"));
        assert_eq!(site_of("https://in.pinterest.com/pin/1"), Some("pinterest"));
        assert_eq!(site_of("https://m.facebook.com/watch?v=1"), Some("facebook"));
        assert_eq!(site_of("http://youtube.com/watch?v=x"), None);
        assert_eq!(site_of("https://evil.com/youtube.com"), None);
        assert_eq!(site_of("https://notyoutube.com/x"), None);
        assert_eq!(site_of("https://user:pw@youtube.com/x"), None);
        assert_eq!(site_of("https://youtube.com.evil.com/x"), None);
        assert_eq!(site_of("--exec calc https://youtube.com"), None);
    }
}
