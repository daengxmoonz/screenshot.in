<p align="center"><img src="icons/logo.svg" width="96" alt="screenshot.in logo" /></p>

# screenshot.in

**One click, the whole page.**

A Chrome extension that takes a screenshot of the **whole page**, not just what fits on screen.
Click the icon (or press `Alt+Shift+S`), watch the progress bar, and the full page opens in a new tab.

## Features

- **Full-page capture.** Scrolls to the bottom on its own and stitches every screen into one image.
- **Progress bar** in the popup while it works. The popup sits outside the page, so it never ends up in the screenshot.
- **See the whole length at once.** The result fits the screen top to bottom. Click to zoom in where you clicked, click again to zoom out.
- **Editor:** rectangle, oval, line, arrow, text, blur and crop. Every shape stays a layer: pick it from the **Layers** list or click it, then move, resize or delete it. The side panel edits position and size, font (size, type, align, bold, italic), fill, outline, rounded corners and blur radius. Text is typed right in its box. Undo/redo and zoom. Shortcuts `V` `R` `O` `L` `A` `T` `B` `C`, `Delete`, arrow keys, `Ctrl+D`, `Ctrl+Z`, `Ctrl+Y`, `Ctrl+S`.
- **Format (`U`, shown when nothing is selected):** wrap the screenshot in a Mac or Windows browser frame with the page URL, or a simple URL strip on top or bottom. Stamp the capture date (date, date & time or ISO). Add padding with a background color, rounded corners and a shadow.
- **Export:** PNG or JPG, PDF (long pages split over A4 or Letter pages), or copy to clipboard.
- **History:** every screenshot is kept in a list where you can reopen, download or delete them.
- **Settings:** file format, PDF paper size, download right after capture, hide sticky headers.

## Install (developer mode)

1. Download or clone this repo.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and pick this folder.
4. Pin the extension, open any page and click the icon.

## How it works

- `scripting` injects a tiny script that hides the scrollbar and turns off smooth scrolling.
- The page is scrolled one viewport at a time and each view is captured with `chrome.tabs.captureVisibleTab`.
- Views overlap by a few pixels and the edge rows are skipped, so no seam lines show up at 125%/150% display scaling.
- From the second view on, `fixed`/`sticky` elements (headers, chat buttons, cookie bars) are hidden so they don't repeat.
- Frames are stitched on an `OffscreenCanvas` and stored in the extension's own IndexedDB.
- The PDF is written by a small built-in writer (no libraries).

## Permissions

| Permission | Why |
| --- | --- |
| `activeTab` | Capture only the tab you clicked on, only when you click |
| `scripting` | Scroll the page and hide sticky elements while capturing |
| `storage` | Remember your settings |
| `unlimitedStorage` | Keep long screenshots in your history |

No data leaves your browser. No analytics, no network requests, no account.

## Limits

- Chrome pages (`chrome://`, the Web Store) can't be captured, by Chrome's rules.
- Pages that scroll inside an inner box (some web apps) only capture the visible part.
- Very long pages are capped at 60,000 px of page height; output taller than 30,000 px is split into parts (those can be downloaded but not edited as one image).
- Chrome allows about two captures per second, so a long page takes a few seconds.

## License

MIT
