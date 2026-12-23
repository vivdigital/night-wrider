# Night Wrider — dark mode for every site (v2.4.6)

## Update

Replace the old folder's files with these (or unzip over it), then go to
`chrome://extensions` and click the reload arrow on Night Wrider.

Note: v2.4 stores settings under new keys (sharded per site), so it starts
with a clean slate — per-site settings from v2.3 and earlier are not carried
over. Export from the old version first if you want them; import accepts
that file.

## Install (first time)

1. Clone or download this repository. The `icons/` PNGs are committed, so
   you can load the folder unpacked without generating assets first.
2. `chrome://extensions` → turn on **Developer mode** → **Load unpacked**
   → select the folder. Pin the moon icon.

To rebuild a store zip locally: `python3 tools/pack.py`. To regenerate
icons: `pip install Pillow && python3 tools/make_icons.py`. Tests:
`npm test`.

See [CHANGELOG.md](CHANGELOG.md) for release notes.

## What's new in v2.4.6

- Popup restyled from navy to the neutral Obsidian palette; the Wrider Scanner red accent is unchanged.
- CI now installs Playwright and Chromium and runs the browser contrast tests (a missing browser fails CI instead of skipping).

## What's new in v2.4.5

- New neutral Obsidian theme (canvas `#121212`) with no blue cast: pale blue app chrome is neutralised to graphite.
- Hyperlinks are bright white.
- Fixed table/list rows flashing white on hover.

## What's new in v2.4.4

- Fixed Google Sheets losing its menu bar and toolbar, with the sheet tab bar drawn twice, in Filter mode.
- The default dark base is now `#181a1b`, a deeper charcoal than `#1e1e1e`, with crisper contrast on the Sheets grid.

## What's new in v2.4.3

- The default dark base is now soft charcoal `#1e1e1e` instead of near-black, in both Dynamic and Filter mode.
- Google Sheets cells and Google Drive pages use the same charcoal background.
- Pale alert banners become a deep muted red instead of near-black, and dark buttons keep their subtle outline.

## What's new in v2.4.2

- Light alert banners that appear or change colour after the page loads are darkened, so their text stays readable.
- Dark buttons on dark cards get a subtle light outline.
- Neutral navigation links stay light grey instead of turning link blue.
- Google Sheets: the cell grid goes dark along with the toolbar, in both Dynamic and Filter mode.
- The Grayscale slider now sits above the Sepia slider in the popup (Grayscale still defaults to 0%).

## What's new in v2.4.1

- Icons are committed, so unpacked install from GitHub works immediately.
- Already-dark detection waits until the page body exists.
- Dynamic mode no longer applies a no-op filter that broke fixed headers.
- Storage writes only changed keys; slider saves stay debounced.
- Unused `tabs` / `activeTab` permissions removed.

## What's new in v2.4

- **Presets actually apply.** In v2 the "default everywhere" settings
  silently overrode the presets, so YouTube/Facebook/etc. were themed
  anyway and Google Docs started in Dynamic instead of Filter. Fixed.
- **Slider moves can't un-theme a page.** The already-dark check was
  sampling the page after Night Wrider darkened it, reading its own
  output as "already dark," and switching off. It now only judges an
  unthemed page, and explicitly toggling a site on overrides the skip.
  Filter mode also skips already-dark pages instead of inverting them light.
- **Settings storage sharded per site.** Chrome sync caps each stored
  item at 8KB; one combined settings object would have silently stopped
  saving as the site list grew. Each site is its own item now, and the
  content script only reads its own site's settings.
- **Embedded frames follow the top page.** Iframes use the page's settings
  (not the embed host's), and Filter mode no longer double-inverts them —
  embedded light content darkens with the page instead of staying white.
- **Toggling off restores the page exactly**, including inline styles the
  site itself set (previously they were deleted until reload).
- White-text button-links keep their color; dark saturated text (blue
  links, red errors) is lightened; pale saturated banners are darkened.
- Sites tab: click a site name to toggle it. Import validates the file
  and refreshes the whole popup. The toolbar badge now reflects schedule
  and already-dark skips truthfully.

## What's new in v2

- **Gmail speed fix.** V1 rescanned the whole page on every slider tick and
  watched DOM attributes, which fed back on its own style writes. V2:
  slider changes only swap the stylesheet text; scanning is chunked across
  idle frames; each element is scanned at most once; Gmail/Calendar get a
  lite scan budget.
- **Better colors.** Dynamic mode now remaps in HSL (hue preserved properly),
  handles light gradients, borders, SVG icons, placeholders, and open
  shadow DOM (web components).
- **Schedule.** Optional active hours (e.g. 19:00–07:00); flips by itself.
- **Custom CSS per site** in the popup (advanced).
- **Export/import settings** as JSON.
- **Toolbar badge** shows ON when the current site is themed.
- **Alt+Shift+A** toggles everywhere; Alt+Shift+D toggles the current site.
- **Anti-flash:** reloads of themed sites paint dark immediately.

## Basics

- Per-site on/off, engine (Dynamic/Filter), and brightness/contrast/sepia/
  grayscale sliders, synced via your Chrome profile.
- Presets: Docs/Sheets/Slides/Drive → Filter; Gmail/Amazon/Search → Dynamic;
  YouTube/Facebook/Instagram/X/Reddit/Discord/Netflix/Spotify/Twitch/GitHub
  start off (native dark modes) — override in the popup.
- Already-dark sites are left alone (toggleable).

## Known limits

- Dynamic mode is a heuristic rewrite, not Dark Reader's full stylesheet
  analysis; use Filter mode per site when it looks off.
- Filter mode turns already-dark areas light; photos inside Google Docs may
  invert.
- `chrome://` pages and the Web Store can't be themed (Chrome forbids it).
