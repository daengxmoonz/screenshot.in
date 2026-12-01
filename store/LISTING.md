# Chrome Web Store listing — copy and paste

Everything you need for the Chrome Web Store Developer Dashboard, in the order the forms ask for it.

## Package

- Upload: `dist/screenshot.in-<version>.zip` (or the `screenshot.in.zip` from the latest GitHub release)

## Store listing tab

**Name** (from the manifest): `screenshot.in – Full Page Screenshot`

**Summary** (max 132 chars, from the manifest):
```
One click, the whole page. Full-page screenshots with a simple editor, PDF export and history.
```

**Description:**
```
Screenshot the whole page, not just what fits on screen.

Click the screenshot.in icon (or press Alt+Shift+S). The page scrolls to the bottom by itself while a progress bar fills up, and the full page opens in a new tab as one sharp image.

WHAT YOU GET
• Full-page capture: every screen stitched into one PNG. Sticky headers and floating chat buttons show once instead of repeating down the image.
• Whole-page preview: see the full length at once, click anywhere to zoom in right there.
• Layer editor: rectangles, ovals, lines, arrows, text and blur. Every shape is a layer you can select, move, resize, restyle or delete.
• Properties panel: position and size, font, fill, outline, rounded corners and blur radius.
• Format: wrap the screenshot in a Mac or Windows browser frame with the page URL, add the capture date, padding, background, rounded corners and shadow.
• Export: PNG, JPG, PDF (long pages split over A4 or Letter pages) or copy to clipboard.
• History: every capture is kept in a list so you can reopen, download or delete it later.

PRIVATE BY DESIGN
No account. No upload. No analytics. Screenshots are stored only in your browser and the extension makes no network requests.

KEYBOARD SHORTCUTS
Alt+Shift+S capture · Ctrl+S download · Editor: V R O L A T B C U for tools, Delete, arrow keys, Ctrl+D, Ctrl+Z, Ctrl+Y, Ctrl+S

Open source (MIT): https://github.com/daengxmoonz/screenshot.in
```

**Category:** Tools (or Productivity → Tools)

**Language:** English

**Graphic assets** (all in this `store/` folder):

| Field | File |
| --- | --- |
| Store icon (128×128) | `../icons/icon128.png` |
| Screenshots (1280×800, up to 5) | `1-capture.png`, `2-result.png`, `3-editor.png`, `4-format.png`, `5-history.png` |
| Small promo tile (440×280) | `promo-440x280.png` |
| Marquee promo tile (1400×560) | `marquee-1400x560.png` |

**Official URL:** none (or `https://hahah.id` after verifying the domain in Search Console)
**Homepage URL:** `https://github.com/daengxmoonz/screenshot.in`
**Support URL:** `https://github.com/daengxmoonz/screenshot.in/issues`

## Privacy practices tab

**Single purpose:**
```
Take a screenshot of the entire web page the user is viewing, then let the user view, annotate, export and keep it.
```

**Permission justifications:**

| Permission | Justification |
| --- | --- |
| activeTab | Used to capture the tab the user clicked the extension on, only at that moment, with chrome.tabs.captureVisibleTab. |
| scripting | Injects a short script into that same tab to scroll it screen by screen, hide the scrollbar and briefly hide sticky headers during the capture, then restore the page. |
| storage | Saves the user's settings (image format, PDF paper size, auto-download, hide sticky elements). |
| unlimitedStorage | Full-page screenshots can be several megabytes each; they are kept in the extension's local IndexedDB so the user can reopen them from the history list. |

**Remote code:** No, I am not using remote code.

**Data usage:** check nothing (the extension does not collect any of the listed data types). Then tick all three certifications:
- I do not sell or transfer user data to third parties, outside of the approved use cases
- I do not use or transfer user data for purposes that are unrelated to my item's single purpose
- I do not use or transfer user data to determine creditworthiness or for lending purposes

**Privacy policy URL:**
```
https://github.com/daengxmoonz/screenshot.in/blob/main/PRIVACY.md
```

## Distribution tab

- Payments: Free of charge
- Visibility: Public (or Unlisted while testing)
- Regions: All regions
