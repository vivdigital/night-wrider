// Night Wrider background: shortcuts, first-run defaults, toolbar badge.
importScripts("shared.js");

chrome.runtime.onInstalled.addListener(async () => {
  const stored = await chrome.storage.sync.get(NR_META_KEY);
  if (!stored[NR_META_KEY]) await nrSave({ ...NR_DEFAULTS });
});

async function activeHostname() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.url) return null;
  try { return { tab, hostname: new URL(tab.url).hostname }; } catch { return null; }
}

chrome.commands.onCommand.addListener(async (command) => {
  const state = await nrLoad();
  if (command === "toggle-global") {
    state.globalEnabled = !state.globalEnabled;
    await nrSave(state);
    return;
  }
  if (command !== "toggle-site") return;
  const found = await activeHostname();
  if (!found || !found.hostname) return;
  const current = nrSettingsFor(state, found.hostname);
  state.sites[found.hostname] = { ...current, enabled: !current.enabled };
  await nrSave(state);
});

// Badge shows ON when the current tab's site is themed. The content
// script reports the real state (it knows about schedule and
// already-dark skips); updateBadge is the fallback for tab switches
// before that report arrives.
async function setBadge(tabId, on) {
  try {
    await chrome.action.setBadgeText({ tabId, text: on ? "ON" : "" });
    await chrome.action.setBadgeBackgroundColor({ tabId, color: "#ff3131" });
  } catch { /* internal page */ }
}
async function updateBadge(tabId, url) {
  try {
    const hostname = new URL(url).hostname;
    const state = await nrLoadForHost(hostname);
    const s = nrSettingsFor(state, hostname);
    await setBadge(tabId, state.globalEnabled && s.enabled && nrWithinSchedule(state));
  } catch { /* internal page */ }
}
chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg && msg.type === "nw-state" && sender.tab && sender.tab.id != null) {
    setBadge(sender.tab.id, !!msg.active);
  }
});
chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (tab && tab.url) updateBadge(tabId, tab.url);
});
chrome.tabs.onUpdated.addListener((tabId, info, tab) => {
  if (info.status === "complete" && tab.url) updateBadge(tabId, tab.url);
});
chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area !== "sync" || !Object.keys(changes).some(nrIsOurKey)) return;
  const found = await activeHostname();
  if (found) updateBadge(found.tab.id, found.tab.url);
});
