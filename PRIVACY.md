# Privacy policy — screenshot.in

_Last updated: 1 December 2026_

screenshot.in is a browser extension that takes full-page screenshots. It is built to keep everything on your own computer.

## What the extension handles

- **Screenshots you take.** When you click the extension icon (or press the shortcut), it captures the tab you are on. The images are stored only in the extension's own storage (IndexedDB) inside your browser, so you can reopen, edit, download or delete them.
- **Page title and address** of the captured tab. They are saved next to the screenshot to name the file, show it in your history and, if you choose, draw the URL in a browser frame.
- **Your settings** (file format, PDF paper size and similar) are saved with Chrome's `storage.sync`. If you are signed in to Chrome with sync turned on, Chrome syncs these few settings to your other devices. No screenshots are synced.

## What the extension does not do

- It does not send screenshots, page content, addresses or any other data to the developer or to any server.
- It makes no network requests of its own. It contains no analytics, tracking, ads or remote code.
- It does not read pages in the background. It only touches a page after you click the icon or press the shortcut, and only that tab.
- It does not sell or share data with anyone, because it never collects any.

## Deleting your data

- Delete single screenshots or all of them from **All screenshots** in the extension.
- Removing the extension from Chrome deletes everything it stored.

## Permissions

| Permission | Used for |
| --- | --- |
| `activeTab` | Capture the tab you clicked on, only at that moment |
| `scripting` | Scroll that page and briefly hide sticky headers during the capture |
| `storage` | Save your settings |
| `unlimitedStorage` | Keep long screenshots in your local history |

## Contact

Questions or concerns: open an issue at <https://github.com/daengxmoonz/screenshot.in/issues>.
