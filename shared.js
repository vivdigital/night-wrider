// Night Wrider — shared defaults, site presets, and storage.
//
// Storage layout (chrome.storage.sync):
//   "nightWrider:meta"        -> { globalEnabled, autoSkipDark, schedule, defaults }
//   "nightWrider:site:<host>" -> per-site settings
// Settings are sharded per site because sync caps each item at 8KB — one
// combined object would silently stop saving once the site list (or a
// custom-CSS entry) grew past that. The content script only reads the
// meta item plus its own site's item.
const NR_META_KEY = "nightWrider:meta";
const NR_SITE_PREFIX = "nightWrider:site:";
const NR_DEFAULTS = {
  globalEnabled: true,
  autoSkipDark: true,
  schedule: { enabled: false, start: "19:00", end: "07:00" },
  defaults: { enabled: true, mode: "dynamic", brightness: 100, contrast: 100, sepia: 0, grayscale: 0, customCss: "" },
  sites: {}
};
const NR_NATIVE_DARK = [
  "youtube.com","facebook.com","instagram.com","x.com","twitter.com",
  "reddit.com","discord.com","netflix.com","spotify.com","twitch.tv",
  "github.com","chatgpt.com","claude.ai"
];
const NR_PREFER_FILTER = ["docs.google.com","sheets.google.com","slides.google.com","drive.google.com"];

function nrHostMatches(hostname, list) {
  return list.some(d => hostname === d || hostname.endsWith("." + d));
}

// Precedence: built-in defaults < user's "default everywhere" < site
// presets (native-dark sites start off, Docs starts in Filter) <
// explicit per-site settings. Presets must beat the user's defaults or
// they never apply — that was a v2 bug.
function nrSettingsFor(state, hostname) {
  const s = { ...NR_DEFAULTS.defaults, ...(state.defaults || {}) };
  if (nrHostMatches(hostname, NR_NATIVE_DARK)) s.enabled = false;
  if (nrHostMatches(hostname, NR_PREFER_FILTER)) s.mode = "filter";
  return { ...s, ...((state.sites || {})[hostname] || {}) };
}

function nrWithinSchedule(state, now = new Date()) {
  const sch = state.schedule;
  if (!sch || !sch.enabled) return true;
  const mins = now.getHours() * 60 + now.getMinutes();
  const [sh, sm] = (sch.start || "19:00").split(":").map(Number);
  const [eh, em] = (sch.end || "07:00").split(":").map(Number);
  const start = sh * 60 + sm, end = eh * 60 + em;
  return start <= end ? (mins >= start && mins < end) : (mins >= start || mins < end);
}

function nrAssemble(meta, sites) {
  const m = meta || {};
  return {
    globalEnabled: m.globalEnabled !== false,
    autoSkipDark: m.autoSkipDark !== false,
    schedule: { ...NR_DEFAULTS.schedule, ...(m.schedule || {}) },
    defaults: { ...NR_DEFAULTS.defaults, ...(m.defaults || {}) },
    sites: sites || {}
  };
}

function nrMetaPayload(state) {
  return {
    globalEnabled: state.globalEnabled,
    autoSkipDark: state.autoSkipDark,
    schedule: state.schedule,
    defaults: state.defaults
  };
}

function nrSame(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

// Neutral slider values must not put a CSS filter on :root — even a no-op
// filter creates a containing block and breaks position:fixed headers.
function nrSlidersNeutral(s) {
  const brightness = s && s.brightness != null ? Number(s.brightness) : 100;
  const contrast = s && s.contrast != null ? Number(s.contrast) : 100;
  const sepia = s && s.sepia != null ? Number(s.sepia) : 0;
  const grayscale = s && s.grayscale != null ? Number(s.grayscale) : 0;
  return brightness === 100 && contrast === 100 && sepia === 0 && grayscale === 0;
}

function nrSliderFilterValue(s) {
  if (nrSlidersNeutral(s)) return "";
  const brightness = (s.brightness != null ? s.brightness : 100) / 100;
  const contrast = (s.contrast != null ? s.contrast : 100) / 100;
  const sepia = (s.sepia != null ? s.sepia : 0) / 100;
  const grayscale = (s.grayscale != null ? s.grayscale : 0) / 100;
  return `brightness(${brightness}) contrast(${contrast}) sepia(${sepia}) grayscale(${grayscale})`;
}

// Full state (popup, background).
async function nrLoad() {
  const all = await chrome.storage.sync.get(null);
  const sites = {};
  for (const [key, value] of Object.entries(all)) {
    if (key.startsWith(NR_SITE_PREFIX)) sites[key.slice(NR_SITE_PREFIX.length)] = value;
  }
  return nrAssemble(all[NR_META_KEY], sites);
}

// Just what one page needs (content script).
async function nrLoadForHost(hostname) {
  const siteKey = NR_SITE_PREFIX + hostname;
  const stored = await chrome.storage.sync.get([NR_META_KEY, siteKey]);
  const sites = {};
  if (stored[siteKey]) sites[hostname] = stored[siteKey];
  return nrAssemble(stored[NR_META_KEY], sites);
}

// Write only keys whose values actually changed. Rewriting every site on
// every slider tick blew the sync quota and clobbered concurrent updates.
async function nrSave(state) {
  const existing = await chrome.storage.sync.get(null);
  const items = {};
  const meta = nrMetaPayload(state);
  if (!nrSame(existing[NR_META_KEY], meta)) items[NR_META_KEY] = meta;
  for (const [host, settings] of Object.entries(state.sites || {})) {
    const key = NR_SITE_PREFIX + host;
    if (!nrSame(existing[key], settings)) items[key] = settings;
  }
  if (Object.keys(items).length) await chrome.storage.sync.set(items);
  const desired = new Set(Object.keys(state.sites || {}).map(h => NR_SITE_PREFIX + h));
  const stale = Object.keys(existing).filter(k => k.startsWith(NR_SITE_PREFIX) && !desired.has(k));
  if (stale.length) await chrome.storage.sync.remove(stale);
}

async function nrPatchMeta(patch) {
  const stored = await chrome.storage.sync.get(NR_META_KEY);
  const current = nrAssemble(stored[NR_META_KEY], {});
  const next = {
    globalEnabled: patch.globalEnabled !== undefined ? patch.globalEnabled : current.globalEnabled,
    autoSkipDark: patch.autoSkipDark !== undefined ? patch.autoSkipDark : current.autoSkipDark,
    schedule: patch.schedule ? { ...current.schedule, ...patch.schedule } : current.schedule,
    defaults: patch.defaults ? { ...current.defaults, ...patch.defaults } : current.defaults
  };
  if (!nrSame(stored[NR_META_KEY], next)) {
    await chrome.storage.sync.set({ [NR_META_KEY]: next });
  }
  return next;
}

async function nrSaveSite(hostname, settings) {
  const key = NR_SITE_PREFIX + hostname;
  const stored = await chrome.storage.sync.get(key);
  if (!nrSame(stored[key], settings)) {
    await chrome.storage.sync.set({ [key]: settings });
  }
}

async function nrRemoveSite(hostname) {
  await chrome.storage.sync.remove(NR_SITE_PREFIX + hostname);
}

async function nrReplaceAll(state) {
  const existing = await chrome.storage.sync.get(null);
  const items = { [NR_META_KEY]: nrMetaPayload(state) };
  for (const [host, settings] of Object.entries(state.sites || {})) {
    items[NR_SITE_PREFIX + host] = settings;
  }
  await chrome.storage.sync.set(items);
  const stale = Object.keys(existing).filter(
    k => k.startsWith(NR_SITE_PREFIX) && !(k in items)
  );
  if (stale.length) await chrome.storage.sync.remove(stale);
}

function nrIsOurKey(key) {
  return key === NR_META_KEY || key.startsWith(NR_SITE_PREFIX);
}

function nrPopupStatus(state, hostname, runtime) {
  if (!hostname) return { active: false, label: "This page can't be themed" };
  if (!state.globalEnabled) return { active: false, label: "Off everywhere" };
  if (!nrWithinSchedule(state)) return { active: false, label: "Outside scheduled hours" };
  const settings = nrSettingsFor(state, hostname);
  if (!settings.enabled) return { active: false, label: "Off for this site" };
  if (runtime && runtime.skippedDark) return { active: false, label: "Left alone (already dark)" };
  if (runtime && runtime.active === false) return { active: false, label: "Dark mode is off" };
  if (runtime && runtime.active === true) return { active: true, label: "Dark mode is on" };
  return { active: true, label: "Dark mode is on" };
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    NR_META_KEY, NR_SITE_PREFIX, NR_DEFAULTS, NR_NATIVE_DARK, NR_PREFER_FILTER,
    nrHostMatches, nrSettingsFor, nrWithinSchedule, nrAssemble, nrMetaPayload,
    nrSame, nrSlidersNeutral, nrSliderFilterValue, nrLoad, nrLoadForHost,
    nrSave, nrPatchMeta, nrSaveSite, nrRemoveSite, nrReplaceAll, nrIsOurKey,
    nrPopupStatus
  };
}
