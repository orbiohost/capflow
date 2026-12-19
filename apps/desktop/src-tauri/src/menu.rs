//! The menu bar. A click is sent to the page as a "menu" event with the item's id; the editor runs
//! it (client/src/features/studio/shell/nativeMenu.js): "cmd:<id>" ids are the editor's own
//! commands (shell/keymap.js), the same ones keyboard shortcuts run.
//!
//! The keys after a tab are only shown, not bound: the editor handles its own keys (and the user
//! can change them), so the menu must not take them first.

use tauri::menu::{AboutMetadataBuilder, MenuBuilder, SubmenuBuilder};
use tauri::{App, Emitter};

pub fn install(app: &App) -> tauri::Result<()> {
    let h = app.handle();

    let file = SubmenuBuilder::new(h, "&File")
        .text("file.open", "Open project file…")
        .text("file.import", "Import media…\tCtrl+I")
        .separator()
        .text("cmd:save", "Save && sync\tCtrl+S")
        .text("file.saveFile", "Save project to device…\tCtrl+Shift+S")
        .separator()
        .text("file.export", "Export…")
        .separator()
        .text("go.home", "All projects")
        .text("go.settings", "Account && settings")
        .separator()
        .quit()
        .build()?;

    let edit = SubmenuBuilder::new(h, "&Edit")
        .text("cmd:undo", "Undo\tCtrl+Z")
        .text("cmd:redo", "Redo\tCtrl+Y")
        .separator()
        .text("cmd:cut", "Cut\tCtrl+X")
        .text("cmd:copy", "Copy\tCtrl+C")
        .text("cmd:paste", "Paste\tCtrl+V")
        .text("cmd:duplicate", "Duplicate\tCtrl+D")
        .text("cmd:delete", "Delete\tDel")
        .text("cmd:rippleDelete", "Ripple delete\tShift+Del")
        .text("cmd:selectAll", "Select all\tCtrl+A")
        .separator()
        .text("cmd:split", "Split at playhead\tS")
        .text("cmd:marker", "Add marker\tM")
        .text("cmd:markIn", "Mark In\tI")
        .text("cmd:markOut", "Mark Out\tO")
        .text("cmd:lift", "Lift In → Out\t;")
        .text("cmd:extract", "Extract In → Out\t'")
        .text("cmd:transition", "Apply default transition\tT")
        .separator()
        .text("cmd:group", "Group\tCtrl+G")
        .text("cmd:ungroup", "Ungroup\tCtrl+Shift+G")
        .build()?;

    let tools = SubmenuBuilder::new(h, "&Tools")
        .text("cmd:toolSelect", "Selection\tV")
        .text("cmd:toolTrack", "Track Select Forward\tA")
        .text("cmd:toolRipple", "Ripple Edit\tB")
        .text("cmd:toolRazor", "Razor\tC")
        .text("cmd:toolSlip", "Slip\tY")
        .text("cmd:toolHand", "Hand\tH")
        .text("cmd:toolZoom", "Zoom\tZ")
        .separator()
        .text("cmd:snapping", "Snapping on / off\tN")
        .text("cmd:rippleMode", "Ripple editing on / off\tR")
        .build()?;

    let playback = SubmenuBuilder::new(h, "&Playback")
        .text("cmd:playPause", "Play / pause\tSpace")
        .text("cmd:toStart", "Go to start\tHome")
        .text("cmd:toEnd", "Go to end\tEnd")
        .text("cmd:prevFrame", "Previous frame\tLeft")
        .text("cmd:nextFrame", "Next frame\tRight")
        .text("cmd:prevEdit", "Previous edit point\tUp")
        .text("cmd:nextEdit", "Next edit point\tDown")
        .separator()
        .text("cmd:loop", "Loop playback\t\\")
        .text("cmd:render", "Render from playhead\tEnter")
        .text("cmd:fullscreen", "Fullscreen preview\tF")
        .build()?;

    let window = SubmenuBuilder::new(h, "&Window")
        .text("view.palette", "Search tools && actions…\tCtrl+K")
        .separator()
        .text("cmd:pColor", "Lumetri Color")
        .text("cmd:pScopes", "Lumetri Scopes")
        .text("cmd:pMixer", "Audio Track Mixer")
        .text("cmd:pSound", "Essential Sound")
        .text("cmd:pHistory", "History")
        .text("cmd:pMarkers", "Markers")
        .separator()
        .text("cmd:zoomIn", "Zoom timeline in\t=")
        .text("cmd:zoomOut", "Zoom timeline out\t-")
        .text("cmd:fit", "Fit timeline to window\tShift+Z")
        .separator()
        .text("view.reload", "Reload")
        .fullscreen()
        .build()?;

    let about = AboutMetadataBuilder::new()
        .name(Some("Framity Studio"))
        .version(Some(app.package_info().version.to_string()))
        .copyright(Some("© Framity"))
        .build();
    let help = SubmenuBuilder::new(h, "&Help")
        .text("help.shortcuts", "Keyboard shortcuts")
        .text("help.guides", "Guides")
        .text("help.device", "Check this device (GPU, codecs)")
        .separator()
        .about(Some(about))
        .build()?;

    let menu = MenuBuilder::new(h).items(&[&file, &edit, &tools, &playback, &window, &help]).build()?;
    app.set_menu(menu)?;
    app.on_menu_event(|app, event| {
        let _ = app.emit("menu", event.id().0.clone());
    });
    Ok(())
}
