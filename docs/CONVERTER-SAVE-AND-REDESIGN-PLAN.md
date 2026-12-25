# Plan: media converter, save anywhere, clean up by itself, new page

`/tools/converter`. Converting still happens on the user's device. Only a file the user saves to Storage or
a project is uploaded, and it counts towards their storage like any other file.

## 1. Where a finished file goes
| Place | How |
|---|---|
| This device | A "save as" window where the browser has one (Chrome, Edge, the Windows app); the Gallery on Android; an ordinary download elsewhere. Several files: one zip (on Android each on its own) |
| Storage | A folder of the user's, or a new one. Without a choice: "Converted files" |
| A project | Any Studio project of the user's, or a new one. The file goes in the project's folder, which the editor watches, so it shows up in Media |

- Chosen beforehand under "Save to": with Storage or a project each file saves itself when it is ready.
- Or afterwards, for one file or for all.
- Uploads resume after a lost connection, can be cancelled, and go on while the next file converts.
- Storage full: the file stays, with a button for more storage. Nothing is lost.
- Projects somebody else shared are left out: files in their folder would never reach the owner's project.

## 2. Cleaning up
A converted file is kept in the browser's private storage (large) or in memory until it is saved.
- Saved for certain (save window, apps, Storage, project): the temporary copy is deleted at once.
- An ordinary download doesn't say when it is finished: deleted 5 minutes later.
- "Clear temporary copies after saving" can be switched off, to save one file in several places.
- Copies left by a tab that was closed or crashed are deleted when the converter opens. A tab holds a lock on
  each file it uses, so files of another open tab are never touched.
- The original file is never touched.

## 3. The page
A work tool, not a landing page: small heading, files as a list with what goes in and what comes out, and one
settings column on the right (format, ready-made, picture, sound, save to) with the Convert button always in
view. One accent colour, for the main button only. On a phone: files, settings, the button at the bottom.

## 4. Texts elsewhere
The feature page says "never uploads": now "converted on your device; uploaded only when you save to Storage".

## Status
2026-12-25: all four parts are built and tested in Chrome with test storage (small files, and 185 MB sent in
parts). "Save to a place" on Android and in the Windows app uses the code exports already use; not tried on a
device. Google Drive is not part of this.
