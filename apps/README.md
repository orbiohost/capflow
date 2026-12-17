# Framity apps

Two thin native shells around the hosted editor. The editor itself stays a website: the apps
open `APP_URL` and add what a browser can't do. Editor code reaches the native parts only through
[`client/src/features/platform`](../client/src/features/platform/index.js):

| call | browser | Windows (Tauri) | Android (Capacitor) |
| --- | --- | --- | --- |
| `pickFiles` | file input | native dialog, real disk paths (`file.path`) | Android picker (Gallery, Files) |
| `saveFile` / `chooseSaveTarget` | download, or the browser's save dialog | native save dialog, written in 8 MB pieces | Gallery (`Movies/Framity`, `Pictures/Framity`) or `Downloads/Framity` |
| `shareFile` | Web Share | (saves instead) | Android share sheet |
| `keepAwake` | Screen Wake Lock | Screen Wake Lock | keeps the screen on |
| `backgroundWork` | (nothing) | (nothing) | foreground service + CPU wake lock + progress notification |
| `haptic` | `navigator.vibrate` | (nothing) | Haptics |
| `notify` | Notification API | Windows notification | Android notification |
| `openExternal` | new tab | default browser | default browser |

Exports use all of this: the screen stays on, Android keeps exporting with the screen off, and
the result is saved natively. The export loop yields with `MessageChannel`, not `setTimeout`, so
a hidden page doesn't slow it down.

## Windows: `apps/desktop` (Tauri 2, WebView2)

Needs Rust (stable) and the Visual Studio C++ build tools.

```sh
cd apps/desktop
npm install
# the editor to open; dev default is http://localhost:3000 (start the client first)
set FRAMITY_APP_URL=https://your-site
npm run dev        # run it
npm run build      # NSIS installer + MSI in src-tauri/target/release/bundle
```

- **Start page**: `shell/index.html` checks the site can be reached, then opens `/studio`. If it
  can't, it offers to retry or to open the offline copy (the site's service worker).
- **Files**: `src-tauri/src/files.rs`. The page can read and write only paths the user chose in
  a dialog, or a project opened from Explorer.
- **Project files**: `.framity` (and the older `.capflow`) open with the app. A second
  double-click while the app is running opens the file in that window.
- **Drag and drop** from Explorer reaches the page as ordinary drops.
- **Menu bar**: `src-tauri/src/menu.rs`. Items run the editor's commands
  (`client/src/features/studio/shell/nativeMenu.js`). The shortcuts shown in the menu are
  labels only: the editor keeps handling keys, including ones the user has changed.
- **Who may call the app**: only `APP_URL` (a capability added at start-up in `lib.rs`).
- **Updates**: set `FRAMITY_UPDATER_PUBKEY` (public key from `npx tauri signer generate`). The
  app then checks `APP_URL/downloads/desktop/latest.json` (or `FRAMITY_UPDATE_URL`) at start
  and asks before installing. Without the key there is no updater.
- **Code signing**: CI imports `WINDOWS_CERTIFICATE` and signs with it. An unsigned installer
  works, but SmartScreen warns.
- **GPU encoding**: WebView2 is Chromium, so exports use the same WebCodecs hardware encoders
  as Chrome.

## Android: `apps/mobile` (Capacitor 9)

Needs Node 24+, JDK 21 and the Android SDK (API 37).

```sh
cd apps/mobile
npm install
set FRAMITY_APP_URL=https://your-site   # dev default: http://10.0.2.2:3000 (the emulator's view of your PC)
npx cap sync android
npm run open                             # Android Studio, or:
cd android && gradlew assembleDebug
```

- **Back button**: closes the newest sheet or panel (`studio/mobile/back.js`), then an open
  dialog, then goes back a page, then minimises the app.
- **Native code**: `android/app/src/main/java/app/framity/studio/`. `FramityPlugin` saves to
  the Gallery through MediaStore (no storage permission on Android 10+), keeps the screen on and
  sends notifications. `ExportService` is the foreground service: `mediaProcessing` type on
  Android 15+, `dataSync` before that.
- **Offline**: `www/offline.html` shows when the site can't be reached.
- **Play release**: CI builds a signed `.aab` when the `ANDROID_KEYSTORE` secrets are set
  (`versionCode` = CI run number). Target SDK 37, adaptive icon from
  `client/public/icons/maskable-512.png`.

## CI

`.github/workflows/ci-cd.yml` has the `desktop` and `android` jobs. They run on pushes to
`main`, on `app-v*` tags, or from "Run workflow" with "Build the apps". The installers and
APK/AAB are attached to the run as artifacts. See the top of that file for the secrets.

## Still to check on real devices

- Android: an export with the screen off on a few phones. The foreground service keeps the app
  alive, but some makers (Xiaomi, Oppo, Samsung battery savers) also slow the WebView.
- Android: opening `.framity` files from a file manager (no intent filter yet).
- Windows: an FFmpeg sidecar for formats WebCodecs can't make (ProRes and similar) isn't built
  yet. MSIX packaging isn't set up; the NSIS and MSI installers are.
