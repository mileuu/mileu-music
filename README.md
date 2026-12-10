# mileu-music

A private feed of Bandcamp albums with a few lines about each one. It runs only on this Mac.

## Start it

Double-click `start.command`, or in a terminal:

```bash
cd mileu-music && npm start
```

Then open http://localhost:4321. Keep the window running while you use it; close it to stop.

## Use it

- Paste a Bandcamp album or track link in the bar at the top. The title, artist and genres are looked up from Bandcamp.
- Write a few lines and press **Publish** (or Cmd+Enter). The album appears at the top of the feed.
- Click **edit** on any entry to change the note or the genres, refresh it from Bandcamp, or delete it.
- Click a genre to see only those albums. Click a title to open that album on its own page.
- **Night / Plain** and **Slim player** are at the top right.

## The web version

A read-only copy lives at https://mileuu.github.io/mileu-music. Anyone with the link can read it and play the albums; it can't add or edit anything.

After adding or editing albums here, press **Push to web** (top right). It rebuilds the public copy into `docs/`, commits everything and pushes it to GitHub. The page updates a minute or two later.

## Where your notes live

Each album is one text file in `entries/`, for example `entries/black-lips-season-of-the-peach.md`. The top holds the link and details, and your note is below the second `---`. You can back up that folder, or read and edit the files in any text editor.
