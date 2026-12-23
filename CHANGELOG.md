# Changelog

All notable changes to Night Wrider are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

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
