# screenshot.in

**One click, the whole page.**

A small Chrome extension that takes a screenshot of the **whole page**, not just what fits on screen.
Click the icon (or press `Alt+Shift+S`), it scrolls the page to the bottom, captures each screen, stitches them into one image and opens it in a new tab.

## Install (developer mode)

1. Download or clone this repo.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and pick this folder.
4. Pin the extension, open any page and click the icon.

The result opens in a new tab with **Download PNG** (or `Ctrl+S`) and **Copy** buttons. Files are named `<page title>_<date>.png`. The badge on the icon shows progress (`0%` … `99%`); `ERR` means the page can't be captured.

## How it works

- `scripting` injects a tiny script that hides the scrollbar and turns off smooth scrolling.
- The page is scrolled one viewport at a time and each view is captured with `chrome.tabs.captureVisibleTab`.
- From the second view on, `fixed`/`sticky` elements (headers, chat buttons, cookie bars) are hidden so they don't repeat down the image.
- The frames are drawn onto an `OffscreenCanvas` at their real scroll position, kept in the extension's own IndexedDB and shown on the result page. Results older than an hour are cleaned up.
- The page's scroll position and styles are restored afterwards.

## Permissions

| Permission | Why |
| --- | --- |
| `activeTab` | Capture only the tab you clicked on, only when you click |
| `scripting` | Scroll the page and hide fixed elements while capturing |

No data leaves your browser. No analytics, no network requests.

## Limits

- Chrome pages (`chrome://`, the Web Store) can't be captured, by Chrome's rules.
- Pages that scroll inside an inner box (some web apps) only capture the visible part.
- Very long pages are capped at 60,000 px of page height; output taller than 30,000 px is split into several parts.
- Chrome allows about two captures per second, so a long page takes a few seconds.

## License

MIT
