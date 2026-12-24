# Studio: cleaner timeline clips, and a + between clips on phones

Written 2026-12-24. Status: **built and tested 2026-12-24**.

Projects, the picture, exports and the MCP tools do not change: this is only how the timeline looks,
plus a quicker way to add a transition on a phone.

## What is wrong today

| Seen in the screenshot | Cause in the code |
| --- | --- |
| Small rows show two shades of purple | A 15px name bar is always drawn, and the 5px left under it is a second, darker strip (`CLIP_HEAD_H`, `ClipView.jsx`) |
| The film strip under IMG_3065.MOV is an unreadable line | Pictures are drawn from 6px of height up |
| Every small clip has two buttons (keyframes, curves) that cover the name | `.clip-kbtns` shows on any clip with keyframes that is 44px wide or more |
| Clips look soft, and the cut between two is hard to see | 4px round corners, a dark border and a light inner line together |
| Fade squares, badges, the fx mark and the name compete on a 20px clip | Nothing is dropped as the row gets smaller |

## What other editors do

- Premiere Pro moved to round clips in 25.1. Its users complained that cuts and one-frame gaps
  became hard to see on small rows, and asked for square corners where clips touch.
  (community.adobe.com, "Now in beta: rounded corners in the Timeline"; Adobe 25.1 release notes)
- They also reported that the fx badge on small rows catches clicks meant for the clip.
- CapCut on phones puts a small white square on the cut between two touching clips. Tapping it opens
  the transitions, with a length slider. With a gap between the clips there is no square.
  (capcut.com/help/transitions-in-capcut)

So: square corners, and less on a clip as it gets smaller.

## 1. Clip design (desktop and tablet)

- Square corners (0px) on clips, the selected frame and the trim edges.
- 2px between layers (it was 7px), in the Advanced timeline too.
- One flat colour per clip type, a 3px stronger strip on the left edge, and a clear 1px dark line
  between touching clips.
- Selected: a sharp 2px accent frame with a thin white line inside, so it shows on blue clips too. The clip keeps its own colour.
- Locked and hidden clips keep today's look. Label colours still work.
- Transition blocks get square corners too, so they match.

## 2. What a clip shows at each row height

| Row height | Shows |
| --- | --- |
| Small (under 40px, and collapsed) | One solid bar: name only, centred. No second strip, film strip or wave (audio keeps its wave behind the name). One small dot if it has keyframes, one if it has effects |
| Medium (40 to 63px) | Name bar, then the picture or the wave |
| Large (64px and up) | Name bar, picture and wave, as today |

- The keyframe and curve buttons show only on the clip under the pointer or the selected one, never
  on small rows. There, right-click has "Show keyframes" and "Open curves".
- On small rows the effects dot is not a button, so it cannot catch a click meant for the clip.
- Words such as "2x" or "ramp" show from medium up. On small rows they are in the tooltip.
- Fade squares: medium and up. An existing fade still shows as a line.
- Very narrow clips (under 24px wide) show only their colour.

## 3. Phones: a + on the cut between two clips

- A square + button sits on every cut where two clips touch, on picture tracks.
- Tap it: the Transitions sheet opens for that cut, and the playhead moves there. Picking one adds it
  and plays the cut once.
- With a transition on the cut, the + becomes the transition icon. Tapping it opens the same sheet,
  with the current one marked, its length, and Remove.
- The square is 22px, with a 40px touch area. When cuts are closer together than that on screen, only
  those with room show one; zooming in shows the rest.
- Hidden next to the selected clip (its trim handles are there, so also while it is dragged or trimmed),
  on locked tracks, and where there is a gap. Cuts between titles or shapes get one only once they have
  a transition.
- It replaces the white transition block on cuts, on phones only. Transitions at a clip's own start
  or end stay as they are. Computers and tablets get no +.

## 4. Phone clips

- The same square corners and flat colours. The large trim handles stay, with square ends.
- The name, length and touch sizes stay as they are.

## Files

- `components/timeline/ClipView.jsx`: what each size shows; the phone cut button beside
  `TransitionBlocks`
- `components/timeline/shared.js`: the size steps (`clipDetail(height, collapsed)`)
- `components/timeline/Tracks.jsx`: draws the cut buttons on phones
- `components/panels/LibraryPanels.jsx`: the Transitions panel works on a chosen cut
- `store.js`: which cut was tapped (not saved with the project)
- `studio.css`, `mobile/mobile.css`, `i18n.js` (Hindi for the new words)

The Advanced timeline has its own layer bars. It gets the same square corners and colours, nothing else.

## Order of work

1. Square clip design and the three sizes
2. Phone clips
3. The + button and the sheet for a cut
4. Test and checks

## How it is checked

- All three timeline sizes plus collapsed, with video, picture, text, shape, audio and nested clips;
  dark and light; selected, locked, hidden and labelled clips
- Trim, fade, split, drag and keyframes still work at each size
- Phone: +, pick, change length, remove, undo, a gap, very short clips, zoomed out, landscape, Hindi
- `check:mcp`, `check:sharing`, eslint and the production build
