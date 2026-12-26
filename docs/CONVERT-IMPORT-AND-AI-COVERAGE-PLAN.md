# Convert and import, and the newest features for the AI

Plan of 2026-12-26. Part 1 is built. Part 2 is a plan: nothing of it is built yet.

## Part 1: two ways to import in the editor (built)

| | What happens |
| --- | --- |
| **Import** | As before: the files go into Media as they are |
| **Convert and import** | Choose format, size and quality first, with the settings of the Media converter. Only the converted file goes into Media |

- Where: the arrow beside Import in the Media panel, "or convert files first" in an empty project, File menu, command search.
- The original never enters the project, so it is never stored or uploaded. The temporary copy is deleted as soon as
  the converted file is in Media. The user's own file on their device is not touched: a website can't delete it.
- It works in the background, one file at a time, with progress and Stop in Media.
- SVG, GIF, Photoshop, PDF, Lottie, HDR and 3D files go in as they are: converting would lose what they are for.
- A file that can't be converted: the user is told why and can import the original.
- Closing the project stops the work. Nothing lands in another project.
- Usual formats: MP4, M4A, and WebP (keeps see-through parts). The last choice is remembered, apart from the converter page.

Not included: cutting out a part first (the timeline does that), and converting a file that is already in Media.

## Part 2: what the AI knows of our newest features

**Status, 2026-12-26:** phases A, B and C are built: nine skills in `server/api/src/lib/ai/skills/features.js`, more search
words in `server/api/src/lib/mcp/about.js`, and the 30 requests as a fixed test in `npm run check:skills`. All 30 now find what
they should. Not yet tried with the real models (phase E). Phase D is not built. The numbers below are from before.

### What I measured

There are 127 tools and 90 skills. I ran 30 ordinary requests through our own search, without any AI call.

- **A skill was found for 5 of 30**, and one of those was wrong: "slow motion with smooth frames" brings the skill
  about smooth graphics.
- **The tool search is much better.** The right tool comes first for voice, voice emotion, photo cut-out, tracking,
  Storage, reel templates, brand kit and design notes.
- **31 tools are named in no skill**, among them both Storage tools and both reel template tools.

| New feature | Has a tool | Has a skill | What goes wrong |
| --- | --- | --- | --- |
| 100 ready animations | yes | only in passing | "animate every clip in" finds import_svg first |
| Social tab: subscribe, follow, comments | yes, add_motion | no | "add a follow me sticker" finds motion tracking first |
| Reel templates | yes | no | "apply a trending template" finds the tool, but no advice on which one or how to fill it |
| Files from Storage | yes | no | works only when the AI thinks of searching |
| AI voice with emotion and styles | yes | guide for connected apps only | the Assistant gets no advice |
| Photo cut-out | yes | inside the product skill | nothing for people, animals, thumbnails |
| Tracking, blur a face | yes | no | takes several steps, easy to get wrong |
| Sound mix: music under a voice | yes, inside update_clip | no | the search doesn't find update_clip |
| Older versions | yes | no | connected apps only; the Assistant has its own Undo |
| Convert, record the screen, share, comments, video from a link | no | no | the AI can't do it, and doesn't say where the button is |

### Phase A: skills for what already has a tool

Eight short skills, in English, Hinglish and Hindi, each at most 600 tokens (300 for Lune Lite):

1. Animate everything the same way (animate_clips)
2. Social stickers: subscribe, follow, like, comment
3. Use a reel template
4. Use my own files from Storage
5. AI voice: mood, speed, pauses, languages
6. Cut out a person or object
7. Follow something that moves, or blur a face
8. Sound mix: voice clear, music under it

Lune High and connected apps get all eight; Lune Lite those its simple tools can do (1, 2 and 5 to start with);
the AI Editor those about planning (5 and 8). "Smooth" and "slow motion" are told apart.

### Phase B: finding the right tool

- More everyday words for the tools that were missed: animate_clips, add_motion, update_clip (sound), track_video.
- The 30 requests become a fixed test in check:skills, so a new feature without AI help shows up at once.

### Phase C: what the AI can't do itself

One skill, "Where is it in the app": converting, recording, sharing, comments, and videos from a link. The AI says in one line
where the button is, instead of trying something else. It costs nothing extra when it isn't needed.

### Phase D: new tools

Only two are worth it:

- **Reduce a heavy file in the project**: the AI suggests it, the user confirms, and the editor converts it on the user's
  device. Works only while the project is open.
- **Start an AI Editor video from connected apps.** It uses credits, so it always asks first and shows the number.

Left out on purpose: sharing a project, deleting files, and downloading from links. These need the user's own decision.

### Phase E: test with the real models

Ten requests on Lune High and ten on Lune Lite, with and without the skills: result, steps and credits. This uses a little
of the Google and Cueito balance, so it only runs after your OK.

Order: A and B together, then C, then E. D last, if the tests show it is wanted.
