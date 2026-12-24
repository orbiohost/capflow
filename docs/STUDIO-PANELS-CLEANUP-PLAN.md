# Studio panels: clean-up plan

Written 2026-12-24. Status: **all 7 phases done 2026-12-24, not committed**.

Checked on screen with one clip of each kind (text, shape, video, sound, picture, adjustment layer):
Basic mode in the Editing, Audio, Color, Captions & Graphics and Creator workspaces, Advanced mode in
Default, Text and Motion Tracking, and the phone layout. The rest was read in code.

Not looked at on screen: tablets, light theme, the other workspaces, Hindi and other languages.

## The rule

**Every setting has one home.** Other places may open that home, but not show a second copy of it.

- **Properties**: every value of the selected clip.
- **Effect Controls**: what was added to the clip (effects, masks) and its keyframes.
- **Libraries, Effects, Transitions**: things to add.
- **Workspaces** arrange panels. They do not need panels of their own for the same settings.

## What is wrong

### A. Doubled things

| # | What | Where it shows today | Keep |
|---|---|---|---|
| A1 | Position, scale, rotation, anchor, opacity, blend, crop, corners, glass, cloner, volume, text and shape colours | Properties **and** Effect Controls, side by side in the Editing workspace | Properties. Effect Controls shows them only when animated, or in one closed group |
| A2 | Colour correction | Color panel **and** Properties > Color, in the same tab group in Editing | Properties > Color |
| A3 | Clip sound | **Three** places: Audio Clip panel, Properties > Audio, Essential Sound (volume, fades, noise, voice, ducking, type) | Properties > Audio, with the four types and Auto-match on top |
| A4 | Font, size, weight, spacing, stroke, paragraph | Character panel **and** Properties > Text | Properties > Text |
| A5 | Text opacity and blend | Properties > Text **and** Properties > Motion | Motion |
| A6 | Font weight | A list, the Bold button **and** a slider in Font details | List and Bold; the slider replaces the list for variable fonts |
| A7 | Effects library in Advanced | Effects panel, an Effects tab inside Effect Controls, and the timeline's Effects button | Effects panel and the timeline button |
| A8 | Transitions library | Its own tab **and** a choice inside Effects | Its own tab |
| A9 | Scopes | Scopes panel **and** a section in Color | The panel; Color gets a button that opens it |
| A10 | Markers | Markers panel **and** a card in Project settings | The panel |
| A11 | Caption style | Caption style panel **and** Properties when captions are selected | Properties |
| A12 | Customize a pre-comp | Essential Graphics panel (empty most of the time) **and** Properties > Customize | Customize; the project-wide list moves to Templates |
| A13 | Align | Align panel, menu Graphics (three entries), viewer button | One row in Properties > Transform, plus the viewer button |
| A14 | Playback settings | Preview panel, viewer bar, View menu | Viewer bar and View menu; the panel stays in Advanced without its play buttons |
| A15 | Choosing a workspace | Page bar at the bottom, workspace list at the top, Import / Edit / Export at the top | Page bar and workspace list |
| A16 | Export | Top tab, orange button, page bar | Orange button |
| A17 | Select and Razor in Basic | Tools strip **and** the timeline toolbar beside it | Tools strip; the toolbar shows them only when the strip is closed |
| A18 | Current time in Basic | Under the viewer, in the timeline toolbar **and** in the track header | Viewer and track header |
| A19 | Sequence settings | Two entries with the same name in one menu that open different things | One entry |

### B. Messy panels

| # | Panel | Problem |
|---|---|---|
| B1 | Properties > Text | Up to 13 cards in one long list. Font details opens to 12 or more switches, shown even when the font has none of them |
| B2 | Properties > Element (shape) | 11 shape modifiers always listed, each switched off. The few in use are hard to find |
| B3 | Properties > Video | Nine closed cards under Opacity; Fade, Transition in and Transition out are far from each other in meaning but look the same |
| B4 | Tabs | Names are cut to "E…", "Tra…", "A." when a group holds five tabs (Advanced Default, Creator) |
| B5 | Tracker | 13 buttons of equal weight, no icons, no hint which to use |
| B6 | Effect Controls | Seven motion preset buttons sit permanently above the values |
| B7 | Phone clip bar | 20 buttons for a video. "Edit" opens the same page as "Text", "Fill", "Volume" or "Opacity" |
| B8 | Phone Effect Controls | The clip name is shown twice, one line under the other |

### C. Looks that don't match

| # | Problem |
|---|---|
| C1 | Two styles: rounded cards (Video, Text) and flat sections (Color, Audio, Shape) in the same panel |
| C2 | The keyframe button is on the right in Transform, on the left in Color and Audio, and a stopwatch in Effect Controls |
| C3 | Six different row components draw "name, slider, number" (`Row`, `KRow`, `Prop`, `Slider`, and two `PropRow` / `PropertyRow`), with different widths and spacing |
| C4 | Same value, different names: Rotate / Rotation, Anchor / Anchor point, Color / Colour, Strength / Opacity |
| C5 | "Motion" means three things: a text clip's position tab, animated graphics, and Advanced mode |
| C6 | The panel called "Text" holds captions; text styles are in Libraries |
| C7 | Names taken from Adobe: Lumetri Scopes, Essential Sound, Essential Graphics |

## Decisions

1. **Seven panels go**: Color, Audio Clip, Essential Sound, Caption style, Character, Align, Essential
   Graphics. From 33 panels to 26. All their settings stay, in Properties.
2. **Transitions keeps its own tab.** It was added on purpose; the copy inside Effects goes.
3. **Stopwatches stay in Effect Controls**: animated values still show there with their keyframes.
4. **Shortcuts and menu entries of removed panels keep working**: they open Properties on the right tab.
5. **Projects do not change.** This is the editor's interface only: no change to saved projects, the
   picture, exports or the tools for AI assistants.

## Phases

### Phase 1: one home for each setting (A2, A3, A4, A8 to A12)

- `shell/panels.jsx`: remove the seven panels; add a list "old panel -> Properties tab".
- `shell/workspaces.js`: when a saved layout holds a removed panel, put Properties in its place (once,
  never twice in one layout). Raise `PRESETS_VERSION`. The user's own workspaces are converted, not reset.
- `shell/layouts.js`: Color, Audio, Text and Captions workspaces open Properties on their tab.
- Properties > Audio: merge Essential Sound (type, Auto-match, EQ presets) with the Audio tab.
- Properties > Text: take in what only Character has (exact number fields for leading and tracking).
- `Inspector.jsx`: allow more than four tabs only where needed; today a fifth is dropped silently.
- `keymap.js`, `CommandPalette.jsx`, `MenuBar.jsx`, `TOOL_PANEL`: point to the new places.

**Done when**: every setting listed in section A can be found in exactly one panel, and an old saved
layout with all seven panels opens without an empty group.

**Built.** Differences from the plan: `PRESETS_VERSION` was not raised, because saved layouts are
converted each time they are read. Character had no exact field that Properties > Text lacks, so nothing
moved. The Align buttons are now in Properties > Transform. The Transitions copy inside Effects is gone
(it has its own panel). Essential Graphics is Properties > Customize, plus a list at the top of Templates.

### Phase 2: Properties and Effect Controls stop repeating (A1, A7, B6)

- Effect Controls shows, in order: effects, masks, animated values, then one closed group
  "All values" with the rest.
- With nothing added: "No effects yet" and the Add effect button.
- Motion presets become a small menu in Properties > Transform.
- The Effects tab inside Effect Controls (Advanced) goes; Add effect opens the same small library as in Basic.
- "Edit keyframes" and double-clicking a keyframe still open the right row.

**Done when**: a clip without effects or keyframes shows no value in both panels.

**Built.** A section that was switched off shows above "All values", so it is clear why it has no effect.
Checked on screen: Basic and Advanced workspaces, an old layout with all seven panels, phone and
tablet widths.

### Phase 3: shorter Properties (A5, A6, A13, B1, B2, B3)

- Text: words, Style, Font, Colour, then "Stroke, shadow, background" and "Spacing and box". Opacity
  moves out. Font details lists only what the chosen font has.
- Shape: only modifiers in use are listed, with an "Add modifier" button for the others.
- Video: "Add" button for Corners, Glass, Cloner, Canvas background and Pan & zoom; in use ones stay
  visible. Fade and both transitions become one card "In and out".
- Align row at the top of Transform.

**Done when**: a new text, shape or video clip shows at most seven cards.

**Built.** A new video clip shows 4 cards, a text 6, a shape 3 below its main settings. Bullets and Path
are behind an "Add" button too, and Font details is a part of the Font card. A variable font has a
weight slider (with keyframes) in place of the weight list. A card that is switched off stays until
the clip is left. The three align entries in the Graphics menu are gone: the row in Transform and the
viewer's button do the same.

### Phase 4: one look (C1, C2, C3)

- One row component: name, slider, number, keyframe button on the right. The other five use it.
- One card style everywhere, including Color, Audio, Shape and the Advanced panels.
- Same name width, row height and number width in each panel; checked in dark and light theme.

**Done when**: the tabs of Properties look like one panel when switching between them.

**Built.** `Slider` in `components/ui.jsx` is the one row; `Row`, `KRow` and the scale rows are made from it
(`Prop` is gone, `PropertyRow` is only on the UI demo page). Every tab is a column of `Card`s (`.st-cards`),
on/off settings are switches, and the widths are in `studio.css` (`.st-row`, `.st-name`, `.st-num`).
Effect Controls keeps its own rows: its stopwatch and keyframe lanes need them. Tracker gets its cards with
its four groups in phase 5. Resetting a Color card now also removes its keyframes.

### Phase 5: names, tabs and bars (A14 to A19, B4, B5, C4 to C7)

- Names: Captions (was Text), Scopes, Rotation, Anchor point, Opacity, "Colour" in all visible text;
  a text clip's Motion tab becomes Transform; the page "Motion" becomes "Advanced".
- Tabs: when they don't fit, show whole names and put the rest in a "more" list.
- Remove the Import / Edit / Export tabs at the top, Export from the page bar, the third time display,
  the doubled Select / Razor and the doubled Sequence settings entry.
- Tracker: four groups (Follow, Steady, Cut out, Depth) with an icon and a short hint per action.

**Done when**: no tab name is cut at 1280 pixels wide, and no menu holds two entries with the same name.

**Built.** The effects catalog keeps After Effects' names ("Tint Color", "Lumetri Color") in the code,
because projects, expressions and the tools for AI assistants use them; `spelling.js` writes them as
"Tint Colour" and "Colour Grading" on screen, and expressions accept both. Panel and workspace ids stay
(`text`, `Color`), so saved layouts still open. Select and Razor come back in the timeline toolbar when the
Tools strip is not on screen. The Preview panel is offered in Advanced only.
Found for phase 6: the tablet rail cuts "Transitions".

### Phase 6: phone and tablet (B7, B8)

- Clip bar: Edit goes when another button opens the same page. Order by use; Reverse, Freeze, Extract
  audio, Pre-comp and Select more move into More. At most 12 buttons.
- One title per sheet.
- Check the tablet rail and drawer against the new panel list (`StudioEditor.jsx` has its own list).

**Built.** A video or pre-comp has 12 buttons with Done, the other kinds 8 to 10. Align and Replace
moved into More too, and Duplicate for clips with media. Edit stays only for motion graphics, where no
other button opens that page. While picking several clips, Done shows how many. Also fixed: "Show in
Media" and other requests for a panel did nothing on phones and tablets; on an upright tablet Export
ran off the header and the project name was hidden; the Captions drawer was cut; landscape phones
lost More behind Freeze and Extract audio (both are in More). The Inspector title now says Properties,
as on computers.

### Phase 7: checks

- Every kind of clip in every workspace, Basic and Advanced, at 1280, 1440 and 1920 wide, and phone.
- Layouts saved by the version before this one, including the user's own workspaces.
- Shortcuts, Ctrl+K search, the tour (it points at panels) and translations of the changed names.
- `npm run build`, client lint, `check:mcp`.

**Done.** 15 kinds of clip on every Properties tab and in Effect Controls, in all 20 workspaces, at
1280, 1440 and 1920 wide and in Hindi at 1280: no crash, cut text, or card or row shown twice. 200
layouts from the version before, and user workspaces made from them, open with no panel lost.
Fixed on the way: custom shortcuts were forgotten on reload; "Project settings", "Caption style" and
"Show / hide" in Ctrl+K did nothing on computers; "Stickers" and "Audio" there opened the Text page of
Libraries; Ctrl+K now lists the other panels and the Advanced workspaces; the tour described panels
that moved and its card covered the panel it points at; 16 new labels had no Hindi.
Not checked: real footage, a real phone or tablet, the Windows app's own menu bar.

## Order and risk

Phases 1 and 2 remove most of the double things, so they come first. Phase 4 is best after 3, so
rows that go away are not restyled.

The main risk is saved layouts (Phase 1): a mistake there could leave someone with a missing panel.
"Reset to saved layout" stays as the way back, and Phase 7 tests it.
