# The app screens of the home page and the feature pages

`tile-*` and `hero-reel` are the close pictures and short videos of `/features` and the home page; the others are whole screens or panels.

Every screen on these pages is the real editor with a demo project of our own: drawn landscapes, no real people,
brands or user data. Take them again after a design change.

| File | What it does |
|---|---|
| `footage.html` | Draws the four landscapes (sunrise, lake, road, camp). `record(mediabunny, name)` makes a 6 second MP4 of one |
| `project.mjs` | Makes the five demo projects through the MCP tools. `tiles` has the short scenes for the features page (`AT` says when each one is) |
| `screens.mjs` | Opens them in Chrome, takes the pictures and the short loops, writes `public/landing/*` and `src/features/landing/screens.json` (their sizes) |

You need a test copy of the app (never the live one), Chrome, ffmpeg, and an empty work folder with
`npm i puppeteer-core` done in it. The clips (`sunrise.mp4`, `lake.mp4`, `road.mp4`, `camp.mp4`) go in `CLIPS`.

```
WORK=C:/temp/landing CLIPS=C:/temp/clips TOKEN=<connector token> SESSION=<capflow_session cookie> \
WEB=http://localhost:3100 API=http://localhost:4100 node screens.mjs build
node screens.mjs build tiles      # or only one project again
node screens.mjs shots            # or some: node screens.mjs shots studio,phone
node screens.mjs loops
node screens.mjs ai <id> <id>      # the AI Editor: a video that waits for its OK, and a finished one (?v= in the address)
```

Several at the same time: give each its own `PROFILE=name`, a browser profile in the work folder.

`build` is needed once per test database. The caption words are put in by the script, so no speech service is needed.
