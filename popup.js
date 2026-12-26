// Night Wrider popup v2.4.6 — slider saves are debounced so dragging a slider
// doesn't hammer storage (and the page) on every tick.
const $ = id => document.getElementById(id);
let state, hostname = "", settings, tabId = null;
let saveTimer = null;
let runtimeState = null;

const SITE_NOTES = [
  [/youtube\.com$/, "YouTube has its own dark mode (profile menu → Appearance), so Night Wrider starts off here."],
  [/facebook\.com$/, "Facebook has its own dark mode, so Night Wrider starts off here."],
  [/docs\.google\.com$/, "Google Docs paints the page on a canvas, so Filter mode works best here. Photos inside a doc may look inverted."],
  [/mail\.google\.com$/, "Gmail runs in lite mode for speed. It also has built-in dark themes under Settings → Themes."],
  [/amazon\./, "Product photos are left untouched in Dynamic mode."],
];

async function init() {
  state = await nrLoad();
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  tabId = tab && tab.id != null ? tab.id : null;
  try { hostname = new URL(tab.url).hostname; } catch { hostname = ""; }
  settings = nrSettingsFor(state, hostname || "example.com");
  await refreshRuntime();
  refreshUI();
  bind();
  bindTabs();
}

async function refreshRuntime() {
  runtimeState = null;
  if (tabId == null) return;
  try {
    runtimeState = await chrome.tabs.sendMessage(tabId, { type: "nw-get-state" });
  } catch {
    runtimeState = null;
  }
}

function refreshUI() {
  $("site-name").textContent = hostname || "This page can't be themed";
  $("site-enabled").checked = !!settings.enabled;
  $("site-enabled").disabled = !hostname;
  $("global-enabled").checked = state.globalEnabled;
  $("auto-skip").checked = state.autoSkipDark;
  $("schedule-enabled").checked = state.schedule.enabled;
  $("schedule-start").value = state.schedule.start;
  $("schedule-end").value = state.schedule.end;
  $("custom-css").value = settings.customCss || "";
  const note = SITE_NOTES.find(([re]) => re.test(hostname));
  $("site-note").hidden = !note;
  if (note) $("site-note").textContent = note[1];
  const status = nrPopupStatus(state, hostname, runtimeState);
  // Non-themeable pages already say "This page can't be themed" in #site-name; don't repeat it below.
  const duplicate = !hostname && status.label === $("site-name").textContent;
  $("site-status").textContent = duplicate ? "" : status.label;
  $("site-status").hidden = duplicate;
  $("site-status").classList.toggle("on", !!status.active);
  renderControls();
  renderSiteList();
}

function showNote(text) {
  $("site-note").textContent = text;
  $("site-note").hidden = false;
}

function renderControls() {
  document.querySelectorAll("#mode button").forEach(b =>
    b.classList.toggle("active", b.dataset.mode === settings.mode));
  for (const key of ["brightness", "contrast", "sepia", "grayscale"]) {
    $(key).value = settings[key];
    $(key + "-out").textContent = settings[key] + "%";
  }
  $("controls").classList.toggle("disabled", !settings.enabled || !state.globalEnabled);
}

function renderSiteList() {
  const list = $("site-list");
  list.innerHTML = "";
  const query = ($("site-search").value || "").toLowerCase();
  const all = Object.keys(state.sites).sort();
  $("sites-count").textContent = all.length ? String(all.length) : "";
  const hosts = all.filter(h => h.toLowerCase().includes(query));
  $("site-list-empty").hidden = hosts.length > 0;
  $("site-list-empty").textContent = all.length ? "No sites match your search." : "Sites you customize will appear here.";
  for (const host of hosts) {
    const li = document.createElement("li");
    const dot = document.createElement("span");
    dot.className = "dot" + (state.sites[host].enabled ? " on" : "");
    const name = document.createElement("button");
    name.className = "host"; name.textContent = host;
    name.title = "Toggle Night Wrider for " + host;
    name.onclick = async () => {
      state.sites[host] = { ...nrSettingsFor(state, host), enabled: !state.sites[host].enabled };
      if (host === hostname) { settings = { ...state.sites[host] }; refreshUI(); }
      await nrSaveSite(host, state.sites[host]).catch(() => showNote("Couldn't save — Chrome sync rejected it (custom CSS too large?)."));
      renderSiteList();
    };
    const remove = document.createElement("button");
    remove.textContent = "✕"; remove.title = "Forget settings for " + host;
    remove.onclick = async () => {
      delete state.sites[host];
      if (host === hostname) { settings = nrSettingsFor(state, hostname); refreshUI(); }
      await nrRemoveSite(host);
      renderSiteList();
    };
    li.append(dot, name, remove);
    list.appendChild(li);
  }
}

function saveSite(immediate) {
  if (!hostname) return;
  state.sites[hostname] = { ...settings };
  const snapshot = { ...settings };
  const doSave = () => nrSaveSite(hostname, snapshot)
    .then(async () => {
      await refreshRuntime();
      refreshUI();
    })
    .catch(() => showNote("Couldn't save — Chrome sync rejected it (custom CSS too large?)."));
  if (immediate) { clearTimeout(saveTimer); saveTimer = null; doSave(); return; }
  clearTimeout(saveTimer);
  saveTimer = setTimeout(doSave, 300);
}

function bind() {
  $("site-enabled").onchange = e => { settings.enabled = e.target.checked; renderControls(); saveSite(true); };
  document.querySelectorAll("#mode button").forEach(b =>
    b.onclick = () => { settings.mode = b.dataset.mode; renderControls(); saveSite(true); });
  for (const key of ["brightness", "contrast", "sepia", "grayscale"]) {
    $(key).oninput = e => {
      settings[key] = Number(e.target.value);
      $(key + "-out").textContent = settings[key] + "%";
      saveSite(false); // debounced; content script just swaps sheet text
    };
  }
  $("save-css").onclick = () => { settings.customCss = $("custom-css").value; saveSite(true); };
  $("reset-site").onclick = async () => {
    delete state.sites[hostname];
    settings = nrSettingsFor(state, hostname);
    await nrRemoveSite(hostname);
    $("site-enabled").checked = !!settings.enabled;
    $("custom-css").value = settings.customCss || "";
    await refreshRuntime();
    refreshUI();
  };
  $("apply-all").onclick = async () => {
    state.defaults = { ...settings, enabled: true, customCss: "" };
    await nrPatchMeta({ defaults: state.defaults });
  };
  $("global-enabled").onchange = async e => {
    state.globalEnabled = e.target.checked;
    renderControls();
    await nrPatchMeta({ globalEnabled: state.globalEnabled });
    await refreshRuntime();
    refreshUI();
  };
  $("auto-skip").onchange = async e => {
    state.autoSkipDark = e.target.checked;
    await nrPatchMeta({ autoSkipDark: state.autoSkipDark });
    await refreshRuntime();
    refreshUI();
  };
  const saveSchedule = async () => {
    state.schedule = {
      enabled: $("schedule-enabled").checked,
      start: $("schedule-start").value || "19:00",
      end: $("schedule-end").value || "07:00"
    };
    await nrPatchMeta({ schedule: state.schedule });
    await refreshRuntime();
    refreshUI();
  };
  $("schedule-enabled").onchange = saveSchedule;
  $("schedule-start").onchange = saveSchedule;
  $("schedule-end").onchange = saveSchedule;

  $("export").onclick = () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "night-wrider-settings.json";
    a.click();
    URL.revokeObjectURL(a.href);
  };
  $("import").onclick = () => $("import-file").click();
  $("import-file").onchange = async e => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      const clean = normalizeImported(parsed);
      if (!clean) { showNote("That file doesn't look like Night Wrider settings."); return; }
      state = clean;
      await nrReplaceAll(state);
      settings = nrSettingsFor(state, hostname || "example.com");
      await refreshRuntime();
      refreshUI();
      showNote("Settings imported.");
    } catch { showNote("Couldn't import that file — it isn't valid settings JSON."); }
  };

  window.addEventListener("pagehide", () => {
    if (!saveTimer) return;
    clearTimeout(saveTimer);
    saveTimer = null;
    if (hostname) nrSaveSite(hostname, { ...settings }).catch(() => {});
  });
}

// Validate an imported settings file instead of trusting its shape:
// clamp sliders, check enums/times, drop anything unrecognizable.
function normalizeImported(parsed) {
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  if (!parsed.sites || typeof parsed.sites !== "object" || Array.isArray(parsed.sites)) return null;
  const num = (v, lo, hi, fallback) =>
    typeof v === "number" && isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;
  const cleanSite = s => {
    if (!s || typeof s !== "object") return null;
    return {
      enabled: s.enabled !== false,
      mode: s.mode === "filter" ? "filter" : "dynamic",
      brightness: num(s.brightness, 50, 150, 100),
      contrast: num(s.contrast, 50, 150, 100),
      sepia: num(s.sepia, 0, 100, 0),
      grayscale: num(s.grayscale, 0, 100, 0),
      customCss: typeof s.customCss === "string" ? s.customCss : ""
    };
  };
  const sites = {};
  for (const [host, s] of Object.entries(parsed.sites)) {
    const clean = cleanSite(s);
    if (clean && /^[a-z0-9.-]+$/i.test(host)) sites[host.toLowerCase()] = clean;
  }
  const time = v => (typeof v === "string" && /^\d{2}:\d{2}$/.test(v) ? v : null);
  const sch = parsed.schedule && typeof parsed.schedule === "object" ? parsed.schedule : {};
  return {
    globalEnabled: parsed.globalEnabled !== false,
    autoSkipDark: parsed.autoSkipDark !== false,
    schedule: {
      enabled: sch.enabled === true,
      start: time(sch.start) || "19:00",
      end: time(sch.end) || "07:00"
    },
    defaults: cleanSite(parsed.defaults) || { ...NR_DEFAULTS.defaults },
    sites
  };
}

init();


function bindTabs() {
  document.querySelectorAll("#tabs button").forEach(btn => {
    btn.onclick = () => {
      document.querySelectorAll("#tabs button").forEach(b => b.classList.toggle("active", b === btn));
      for (const page of ["site", "sites", "settings"])
        $("tab-" + page).hidden = page !== btn.dataset.tab;
      if (btn.dataset.tab === "sites") $("site-search").focus();
    };
  });
  $("site-search").oninput = renderSiteList;
}

// Wrider family style: paint the crimson fill of pill range sliders up to the current value.
(function () {
  function paint(el) {
    var min = parseFloat(el.min || '0'), max = parseFloat(el.max || '100'), v = parseFloat(el.value);
    var pct = max > min && isFinite(v) ? ((v - min) / (max - min)) * 100 : 0;
    el.style.setProperty('--wr-fill', Math.max(0, Math.min(100, pct)) + '%');
  }
  function paintAll() { document.querySelectorAll('input[type="range"]').forEach(paint); }
  document.addEventListener('input', function (e) { if (e.target && e.target.matches && e.target.matches('input[type="range"]')) paint(e.target); }, true);
  document.addEventListener('change', function (e) { if (e.target && e.target.matches && e.target.matches('input[type="range"]')) paint(e.target); }, true);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', paintAll); else paintAll();
  // Values set from storage land after load; repaint when attributes/DOM settle.
  window.addEventListener('load', function () { paintAll(); setTimeout(paintAll, 300); setTimeout(paintAll, 1200); });
  new MutationObserver(paintAll).observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['value', 'min', 'max', 'hidden'] });
  // Popup scripts assign slider values as properties, which fire no event; keep the fill in sync.
  setInterval(paintAll, 400);
})();
