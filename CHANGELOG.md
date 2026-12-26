# Changelog

All notable changes to Night Wrider are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [2.4.7] - 2026-12-24

### Changed

- Replaced the extension icons with Fred's approved Option A (Unified Wrider Scanner Hardware) icon set: `icons/icon16.png`, `icons/icon32.png`, `icons/icon48.png`, `icons/icon128.png`.
- Added the master vector source `icons/icon.svg` (not included in the release zip).

## [2.4.6] - 2026-12-23

### Changed
- Popup restyled from navy (`#1c1c2e`, `#2a2a44`) to neutral Obsidian: `#121212` base, `#1a1a1a`/`#1f1f1f`/`#242424` surfaces, `#2e2e2e`/`#363636` borders, `#f5f5f5` text, `#9a9a9a` muted labels. Wrider Red accent unchanged.

### Fixed
- CI installs Playwright, Chromium and Pillow so the browser contrast tests run instead of being skipped. The fixture falls back to Playwright's bundled Chromium when no system Chrome is found, and `NW_REQUIRE_BROWSER=1` (set in CI) turns a missing browser into a failure.

## [2.4.5] - 2026-12-23

### Fixed

- Hovering a table or list row could flash the row white with unreadable light text (seen on SMTP2GO). Dynamic mode only saw resting styles, so light `:hover` backgrounds from stylesheets were never darkened. Dynamic mode now rewrites readable `:hover` rules that paint a light background to graphite `#242424`, keeps hovered table rows on `#242424`, and checks the hovered element chain on `mouseover` so cross-origin stylesheets can't flash a white row either. Only the row and its direct cells are touched, so badges inside cells keep their colours.

### Changed

- New neutral Obsidian theme matching Grok `ot: canvas `#121212`, elevated surfaces about `#1f1f1f`–`#282828`, hairlines `#2e2e30`, text `#f5f5f5`, scrollbar track `#181819` and thumb `#3e3e40`. This replaces the `#181a1b` base.
- Dynamic mode neutralises pale blue/blue-grey UI chrome (such as Google's `#f0f4f9`, `#edf2fa` and `#e8f0fe`) to neutral graphite, removing the blue/black mix. Pale red alerts, yellow warnings and coloured badges keep their hue. White lands on `#121212`, and slightly darker light greys step up to elevated graphite so cards and toolbars separate from the canvas.
- Filter mode repaints pale blue chrome neutral light grey before inversion, so it comes out neutral graphite instead of dark navy. The page-wide filter stays plain CSS, so the Google Sheets menu bar and toolbar stay intact.
- Hyperlinks are bright white `#ffffff` instead of lightened blue or lavender, in both modes. Underlines are left to the site, and button-like links keep their coloured fills.
- Google Sheets grid: white cells render as about rgb(22, 22, 22), neutral, with black cell text about rgb(233).

## [2.4.4] - 2026-12-23

### Fixed

- Google Sheets lost its menu bar and formatting toolbar in Filter mode (the default for docs.google.com), and the sheet tab bar was drawn under the title as well as at the bottom. v2.4.3 added an SVG reference filter to the Filter-mode filter on `<html>` and injected the SVG into the page. That combination made Chromium mis-paint the Sheets chrome. The SVG filter and the injection are removed, and `<html>` uses a plain CSS filter again.

### Changed

- The default dark base is `#181a1b` (Dark Reader's charcoal) instead of `#1e1e1e`, which looked washed out. Text is `#e8e6e3`, borders and `<hr>` are `#35383a`, and scrollbars use a `#1e2022` track with a `#484c4f` thumb.
- Dynamic mode restores the 0.45 saturation cap and the original lightness curve, starting at `#181a1b`, so tinted backgrounds keep their colour.
- Google Sheets grid: white cells render as about rgb(25, 25, 25) and black cell text as about rgb(230, 230, 230) in both modes, instead of v2.4.3's rgb(30, 30, 30) cells with rgb(225) text. Dynamic mode uses `invert(0.902) hue-rotate(180deg)` on the grid canvas. Filter mode uses `invert(0.098)` on the grid canvas only.

## [2.4.3] - 2026-12-23

### Changed

- The default dark base is now soft charcoal `#1e1e1e` instead of near-black (`#0f0f0f`–`#121212`), which Fred found too strong on Google Sheets and Drive.
- Dynamic mode: the page and body background, the early anti-flash background, and the fallback surface are `#1e1e1e`. White backgrounds darken to `#1e1e1e` and light grey surfaces to about `#202020`. Tinted light backgrounds keep a muted tint and are lifted slightly, so pale red alerts become a deep muted red (about `#351d1d`) instead of near-black. Light borders and `<hr>` use `#3e3e42`, and scrollbars use a `#252526` track with a `#4a4a4a` thumb.
- Dynamic mode: dark buttons still get their subtle light outline on the lighter charcoal base (the blend threshold was raised to match).
- Filter mode: the page is still inverted on `<html>`, then an injected SVG filter raises the black floor to `#1e1e1e` (per-channel lighten). Light text and photo highlights are unchanged, and only near-black pixels in photos are lifted to charcoal. `position: fixed` headers keep working, and the SVG filter is removed when theming is turned off.
- Google Sheets: white grid cells render as `#1e1e1e` in both modes. In Dynamic mode the grid canvas uses `invert(0.882) hue-rotate(180deg)`.

## [2.4.2] - 2026-12-23

### Fixed

- Light alert banners that appear or change colour after the first scan (class/style/`disabled` changes on existing elements) kept their light background while their text was lightened, making the message unreadable. Attribute changes are now watched and the affected elements re-checked, while Night Wrider's own inline-style writes are ignored so there is no feedback loop. Inputs that turn light when disabled are re-darkened the same way.
- Dark/black buttons on dark cards had no visible edge. They now get a subtle light inset outline when neither their fill nor their border separates them from the surface behind (no layout shift).
- Neutral navigation links (black text) were forced to link blue by the base stylesheet. Links are no longer blanket-recoloured; dark link text is lightened with its hue kept, so black nav links become light grey and blue links stay blue.
- Google Sheets: the cell grid is painted on `<canvas>`. Filter mode re-inverted every canvas (leaving the grid white) and Dynamic mode never touched canvas. On `docs.google.com/spreadsheets` the grid canvas is now inverted in Dynamic mode and no longer re-inverted in Filter mode, so the cells go dark with the toolbar.

### Changed

- The Grayscale slider now sits above the Sepia slider in the popup. Grayscale still defaults to 0%.

## [2.4.1] - 2026-12-23

### Added

- Committed `icons/icon16.png`, `icons/icon32.png`, `icons/icon48.png`, and `icons/icon128.png` so the extension can be loaded unpacked straight from GitHub.
- GitHub Actions workflow that runs unit tests, validates the manifest and icons, and builds a zip artifact.
- Automated unit tests for shared settings, schedule, storage writes, slider filters, and packaging checks.
- Popup status line that reports whether theming is actually active, separate from the per-site toggle.

### Changed

- Version bumped from 2.4.0 to 2.4.1.
- `nrSave()` now writes only keys whose values changed. Popup, keyboard shortcuts, and import use targeted meta/site writes so concurrent updates are less likely to clobber each other.
- Slider drags stay debounced, and a pending slider save is flushed when the popup closes.
- Dynamic mode applies a `:root` filter only when brightness, contrast, sepia, or grayscale leave their neutral defaults.
- Already-dark detection waits until `document.body` exists, while flash-prevention can still paint early.
- Turning theming off or switching engines cancels in-flight Dynamic scans and Filter photo tagging.
- Schedule checks now run in every frame, not only the top frame.
- Flash-prevention uses `chrome.storage.local` instead of a page-visible `sessionStorage` `nw-on` marker.

### Removed

- Unused `tabs` and `activeTab` permissions. `<all_urls>` host permissions already allow reading the current tab URL, and dropping `tabs` avoids the extra browsing-history warning.

### Fixed

- Duplicate `#site-list` `max-height` rules in `popup.css`.
- "Leave already-dark sites alone" missing on normal loads because the content script ran at `document_start` before `<body>` existed.
- Fixed headers breaking on many sites because Dynamic mode always set a CSS filter on `:root`.

## [2.4.0] - 2026-12-22

### Added

- Per-site on/off, Dynamic and Filter engines, and brightness/contrast/sepia/grayscale sliders.
- Optional active-hours schedule, custom CSS per site, and settings export/import.
- Toolbar badge, keyboard shortcuts, and anti-flash painting on reload.
- Settings sharded per site in `chrome.storage.sync`.

### Fixed

- Site presets now beat "default everywhere" settings.
- Already-dark detection no longer samples a page Night Wrider already darkened.
- Toggling off restores original inline styles.

## [2.0.0] - 2026-12-22

### Added

- Initial public Night Wrider release: dark mode for arbitrary sites, with a performance-minded Dynamic engine for heavy apps such as Gmail.
