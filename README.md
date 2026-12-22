# mileu-music

A private feed of Bandcamp albums with a few lines about each one. It runs only on this Mac.

## Start it

Double-click `start.command`, or in a terminal:

```bash
cd mileu-music && npm start
```

Then open http://localhost:4321. Keep the window running while you use it; close it to stop.

## Use it

- The home page shows one page large (the highlight) and the rest in a grid. Under each page, **make highlight** puts it in the big spot, and **⠿ move** lets you drag it onto another page's spot. New pages come in right after the highlight; until you move anything, pages go newest first. Each page's picture is made from its album covers.
- **+ New page** (top) makes a page, like "noise drone" or "music-november", with an optional line about it.
- **+ Add album**: paste a Bandcamp album or track link. The title, release month and genres come from Bandcamp. Choose the page (every album must be in one), pick the track the player starts on, write a few lines, and press **Publish** (or Cmd+Enter).
- Inside a page, the add bar is already set to that page. **edit page** changes its name, description and cover style (Stack, Mosaic, Strips, Duotone, Scatter, Pixel, Type, Halftone, Mirror, Glitch, Poster, Behind, Overlay, Split, Band, Outline); **delete page** keeps its albums so you can move them.
- Drag an album by **⠿ move** (or use the ↑ ↓ arrows) to reorder it inside its page. The first albums are the ones used for the page's cover.
- Click **edit** on an album to change its note, page, track or tags (type a tag and press Enter to add it, × to remove it, drag a tag to move it, or click a tag to rename it), refresh it from Bandcamp, or delete it.
- **Links in your writing**: select some words and paste a link, or press Cmd+K (or the small **link** button). It's stored as `[words](https://…)`. For italics, select words and press Cmd+I (or the **italic** button); it is stored as `*words*`.
- The sun / moon button at the top right switches light and night; light is the default.

## The web version

A read-only copy lives at https://mileuu.github.io/mileu-music. Anyone with the link can read it and play the albums; it can't add or edit anything.

After adding or editing albums here, press **Push to web** (top right). It rebuilds the public copy into `docs/`, commits everything and pushes it to GitHub. The page updates a minute or two later.

## Where your notes live

Pages are listed in `pages.json`. Each album is one text file in `entries/`, for example `entries/black-lips-season-of-the-peach.md`. The top holds the link and details, and your note is below the second `---`. You can back up that folder, or read and edit the files in any text editor.
