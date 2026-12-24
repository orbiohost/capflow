# Studio: layer groups, effect categories and small lists

Written 2026-12-24. Status: **built and tested 2026-12-24**.

Three places show everything in one long run. Each gets groups that open and close, and the two
libraries get a small list.

Projects, the picture, exports and the MCP tools do not change: this is only how things are shown.

## 1. Advanced timeline: a layer's properties in groups

Today an opened layer lists every property in one run: effect settings, text settings and Transform
are mixed. In After Effects each kind has its own group.

| Group | What is in it |
|---|---|
| Text | Source Text, size, weight, spacing, colours; Path Options; each text animator in its own group |
| Contents (shapes) | Size, path, fill, outline; Corners, Trim Paths, Repeater and the others in their own groups; the shape's own items |
| Masks | Each mask in its own group: Path, Feather, Opacity, Expansion. Mode and Inverted are on the mask's title |
| Effects | **Each effect in its own group**, with on / off, Reset and its menu. Simple effects (Blur 70%) too |
| Transform | Anchor Point, Position, Scale, Rotation, Opacity, with Reset |
| Camera Options, Light Options, 3D Shape, Geometry Options, Material Options | 3D layers |
| Solid, Corners, Glass, Cloner, Controls, Audio | When the layer has them |

- Opening a layer shows the group names, closed, as in After Effects. What you open stays open.
- **Ctrl + click** an arrow opens or closes everything inside it.
- A closed group shows small dots where its keyframes are, so nothing is hidden by surprise.
- The shortcuts still go straight to the property: A, P, S, R, T, L, M, F, U, UU. They show the name
  of the effect or mask a property belongs to. E lists the effects.
- Adding an effect, mask, control or shape item opens its group.
- Searching the timeline shows matches under the name of their effect or mask.

## 2. Effects panel: categories and a small list

- Categories are groups that open and close, with a count: Favourites, Recent, Trending, then Blur,
  Distort and the others. They replace the category menu. What you open is remembered.
- Two views, remembered: **thumbnails** and a **small list** (icon and name only).
- Search shows the matches of every category, opened.
- Click to add, hover to try, drag to a clip, the star and the tick work the same in both views.
- The same library opens from "+ Add effect" and from the timeline, so they get this too.

## 3. Project panel: a small list

Three views, remembered: **thumbnails**, **small list** (icon and name only, compositions too) and
**details** (the list there is today).

## Checks

Advanced and Basic, phone size, light theme and Hindi; undo; keyframes and expressions in the new
groups; the usual lint, build and server checks.
