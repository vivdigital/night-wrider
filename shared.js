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

function nrWithinSchedule(state) {
  const sch = state.schedule;
  if (!sch || !sch.enabled) return true;
  const now = new Date();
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

async function nrSave(state) {
  const items = {
    [NR_META_KEY]: {
      globalEnabled: state.globalEnabled,
      autoSkipDark: state.autoSkipDark,
      schedule: state.schedule,
      defaults: state.defaults
    }
  };
  for (const [host, settings] of Object.entries(state.sites || {})) {
    items[NR_SITE_PREFIX + host] = settings;
  }
  const existing = await chrome.storage.sync.get(null);
  await chrome.storage.sync.set(items);
  const stale = Object.keys(existing).filter(
    k => k.startsWith(NR_SITE_PREFIX) && !(k in items)
  );
  if (stale.length) await chrome.storage.sync.remove(stale);
}

function nrIsOurKey(key) {
  return key === NR_META_KEY || key.startsWith(NR_SITE_PREFIX);
}
