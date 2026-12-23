// Night Wrider content script v2.4.3 — performance-first.
// Fixes for Gmail-class heavy apps:
//  - Slider changes update ONLY the stylesheet text, never a rescan.
//  - Scanning is chunked across idle frames (no long blocking task).
//  - Elements are scanned at most once (WeakSet), even across rescans.
//  - The MutationObserver ignores our own style writes (no feedback loop)
//    and only watches childList, not attributes.
//  - mail.google.com gets a lite profile: smaller scan budget.
// Shared defaults/presets/storage live in shared.js (loaded before this).
(() => {
  "use strict";
  const IS_TOP = window.top === window;
  // Embedded frames follow the top page's settings, not the embed's host:
  // a comments/payment iframe inside a themed page should match the page.
  let HOST = location.hostname;
  if (!IS_TOP) {
    try {
      const origins = location.ancestorOrigins;
      if (origins && origins.length) HOST = new URL(origins[origins.length - 1]).hostname;
    } catch (e) {}
  }
  const STYLE_ID = "night-wrider-style";
  const CUSTOM_ID = "night-wrider-custom";
  const ATTR = "data-nw-fixed";
  const FLASH_KEY = "nightWrider:flash:" + HOST;
  const LITE = HOST === "mail.google.com" || HOST === "calendar.google.com";
  const MAX_FIX = LITE ? 2500 : 9000;
  const CHUNK = LITE ? 250 : 600;

  // ---------- colors ----------
  function parseRGB(str) {
    const m = /rgba?\(([^)]+)\)/.exec(str || "");
    if (!m) return null;
    const p = m[1].split(",").map(s => parseFloat(s));
    if (p.length < 3 || p.some(isNaN)) return null;
    return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
  }
  function rgbToHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    let h = 0; const l = (mx + mn) / 2, d = mx - mn;
    const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
    if (d !== 0) {
      if (mx === r) h = ((g - b) / d) % 6;
      else if (mx === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h *= 60; if (h < 0) h += 360;
    }
    return { h, s, l };
  }
  const hslCss = (h, s, l, a) =>
    a !== undefined && a < 1
      ? `hsla(${Math.round(h)},${Math.round(s * 100)}%,${Math.round(l * 100)}%,${a})`
      : `hsl(${Math.round(h)},${Math.round(s * 100)}%,${Math.round(l * 100)}%)`;
  function darkenBg(c) {
    const { h, s, l } = rgbToHsl(c.r, c.g, c.b);
    // White lands on the #1e1e1e charcoal base (L 0.118); tinted light
    // backgrounds (pale alerts) are lifted a little by their saturation so
    // they read as deep muted colours instead of near-black.
    return hslCss(h, Math.min(s, 0.30), 0.1176 + (1 - l) * 0.14 + Math.min(s, 1) * 0.04, c.a);
  }
  function lightenText(c) {
    const { h, s, l } = rgbToHsl(c.r, c.g, c.b);
    return hslCss(h, Math.min(s, 0.6), 0.90 - l * 0.35, c.a);
  }
  const luminance = c => (0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b) / 255;

  // Google Sheets paints its cell grid on <canvas>. Filter mode re-inverts
  // every canvas (so photos drawn on canvas stay normal), which left the
  // grid white; Dynamic mode never touches canvas at all. Scope the grid
  // rules to Sheets so other canvas apps (Docs, games, charts) keep the
  // existing behaviour.
  const IS_SHEETS = /(^|\.)docs\.google\.com$/.test(HOST) && location.pathname.startsWith("/spreadsheets");
  const GRID_CANVAS = ".grid-container canvas, #waffle-grid-container canvas";
  // invert(0.882) maps white to #1e1e1e (1 - 0.882 = 0.118 = 30/255).
  const CHARCOAL_INVERT = "invert(0.882) hue-rotate(180deg)";
  const CHARCOAL_ID = "night-wrider-charcoal";

  // Filter mode inverts the whole page on <html>. An SVG filter referenced
  // after the inversion raises the black floor to #1e1e1e. It stays on
  // <html> because a filter on <body> would break position:fixed.
  function ensureCharcoalFilter() {
    if (document.getElementById(CHARCOAL_ID)) return;
    const NS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(NS, "svg");
    svg.id = CHARCOAL_ID;
    svg.setAttribute("aria-hidden", "true");
    svg.style.cssText = "position:absolute!important;width:0!important;height:0!important;overflow:hidden!important;pointer-events:none!important";
    const filter = document.createElementNS(NS, "filter");
    filter.id = CHARCOAL_ID + "-f";
    filter.setAttribute("color-interpolation-filters", "sRGB");
    const flood = document.createElementNS(NS, "feFlood");
    flood.setAttribute("flood-color", "#1e1e1e");
    flood.setAttribute("result", "nw-base");
    const blend = document.createElementNS(NS, "feBlend");
    blend.setAttribute("in", "SourceGraphic");
    blend.setAttribute("in2", "nw-base");
    blend.setAttribute("mode", "lighten");
    filter.append(flood, blend);
    svg.appendChild(filter);
    document.documentElement.appendChild(svg);
  }
  function removeCharcoalFilter() {
    const svg = document.getElementById(CHARCOAL_ID);
    if (svg) svg.remove();
  }

  function effectiveBg(el) {
    for (let n = el; n && n.nodeType === 1; n = n.parentElement || (n.getRootNode() && n.getRootNode().host)) {
      const c = parseRGB(getComputedStyle(n).backgroundColor);
      if (c && c.a > 0.5) return c;
    }
    return { r: 30, g: 30, b: 30, a: 1 }; // #1e1e1e base
  }
  function isButtonLike(el) {
    const tag = el.tagName;
    if (tag === "BUTTON") return true;
    if (tag === "INPUT") return /^(submit|button|reset)$/i.test(el.type || "");
    if (el.getAttribute("role") === "button") return true;
    if (tag === "A") {
      const d = getComputedStyle(el).display;
      return d === "inline-block" || d === "block" || d === "flex" || d === "inline-flex";
    }
    return false;
  }

  // ---------- sheets ----------
  function baseSheet(s) {
    const adj = nrSliderFilterValue(s);
    const filterRule = adj ? `filter: ${adj} !important;` : "";
    return `
      html { background: #1e1e1e !important; color-scheme: dark !important;
             ${filterRule} }
      body { background-color: #1e1e1e !important; color: #e0e0e0 !important; }
      /* Links are not blanket-recoloured: the scanner lightens dark link
         text while keeping its hue, so neutral nav links (black text)
         stay neutral instead of turning link-blue. */
      input, textarea, select, button { color-scheme: dark !important; }
      input::placeholder, textarea::placeholder { color: #8a8a8a !important; }
      ::selection { background: #3c5a99 !important; color: #fff !important; }
      ::-webkit-scrollbar { width: 12px; height: 12px; }
      ::-webkit-scrollbar-thumb { background: #4a4a4a !important; border-radius: 6px; }
      ::-webkit-scrollbar-track { background: #252526 !important; }
      hr { border-color: #3e3e42 !important; }${IS_SHEETS ? `
      ${GRID_CANVAS} { filter: ${CHARCOAL_INVERT} !important; }` : ""}`;
  }
  function filterSheet(s) {
    const adj = nrSliderFilterValue(s);
    // Full inversion turns white into pure black. The charcoal SVG filter
    // then lightens every channel to at least #1e1e1e (per-channel
    // "lighten"), so white pages become charcoal while light text and
    // photo highlights are untouched.
    const inv = `invert(1) hue-rotate(180deg) url("#${CHARCOAL_ID}-f")${adj ? " " + adj : ""}`;
    return `
      html { filter: ${inv} !important; background: #1e1e1e !important; color-scheme: dark !important; }
      /* iframes are NOT re-inverted: embedded light content should darken
         with the page, and subframes skip theming in Filter mode so
         nothing double-inverts. Photos/video are re-inverted to normal. */
      img, video, canvas, picture { filter: invert(1) hue-rotate(180deg) !important; }${IS_SHEETS ? `
      /* Sheets grid: cancel the canvas re-inversion so the page
         inversion darkens the cells too. */
      ${GRID_CANVAS} { filter: none !important; }` : ""}
      .nw-photo-bg { filter: invert(1) hue-rotate(180deg) !important; }
      .nw-photo-bg img, .nw-photo-bg video { filter: none !important; }`;
  }

  // ---------- dynamic engine (chunked, scan-once) ----------
  const SKIP = new Set(["IMG","VIDEO","CANVAS","PICTURE","IFRAME","SOURCE","TRACK","EMBED","OBJECT","SCRIPT","STYLE","LINK","META","HEAD","TITLE"]);
  let scanned = new WeakSet();
  let fixedCount = 0;
  let observer = null;
  let queue = [];
  let pumping = false;
  let scanToken = 0;
  let photoToken = 0;
  // Original inline styles, so toggling off restores the page exactly
  // instead of deleting styles the site itself set. WeakRefs so detached
  // nodes (Gmail churn) can still be garbage-collected.
  const originals = new WeakMap();
  let fixedRefs = [];
  // Last style attribute WE wrote on each element, so the attribute
  // observer can ignore our own writes (see startObserver).
  const ownStyles = new WeakMap();
  const counted = new WeakSet();

  function scheduleIdle(fn) {
    (window.requestIdleCallback || (cb => requestAnimationFrame(() => cb())))(fn, { timeout: 200 });
  }

  function setProp(el, prop, value) {
    let o = originals.get(el);
    if (!o) { o = {}; originals.set(el, o); }
    if (!(prop in o)) {
      o[prop] = { value: el.style.getPropertyValue(prop), priority: el.style.getPropertyPriority(prop) };
    }
    el.style.setProperty(prop, value, "important");
    ownStyles.set(el, el.getAttribute("style"));
  }

  function fixElement(el) {
    if (!el || el.nodeType !== 1 || SKIP.has(el.tagName) || scanned.has(el)) return;
    scanned.add(el);
    if (fixedCount >= MAX_FIX) return;
    const cs = getComputedStyle(el);
    let touched = false;
    // The site may have rewritten its style attribute since our last
    // visit; our recorded write is stale if so.
    if (ownStyles.has(el) && ownStyles.get(el) !== el.getAttribute("style")) ownStyles.delete(el);
    const bg = parseRGB(cs.backgroundColor);
    if (bg && bg.a > 0.05) {
      const { s, l } = rgbToHsl(bg.r, bg.g, bg.b);
      // Darken light backgrounds; very light saturated ones too (pale
      // yellow banners), but leave saturated mid-tone brand buttons.
      if (l > 0.45 && (s < 0.6 || l > 0.68)) { setProp(el, "background-color", darkenBg(bg)); touched = true; }
    }
    if (cs.backgroundImage && cs.backgroundImage.includes("gradient")) {
      const stop = parseRGB(cs.backgroundImage);
      if (stop && rgbToHsl(stop.r, stop.g, stop.b).l > 0.45) {
        setProp(el, "background-image", "none");
        setProp(el, "background-color", darkenBg(stop));
        touched = true;
      }
    }
    const fg = parseRGB(cs.color);
    if (fg) {
      const { l } = rgbToHsl(fg.r, fg.g, fg.b);
      if (l < 0.5) {
        // Lighten dark text, saturated included (dark blue links, red
        // errors) — hue is preserved, saturation capped in lightenText.
        setProp(el, "color", lightenText(fg)); touched = true;
      }
    }
    const bc = parseRGB(cs.borderTopColor);
    if (bc && bc.a > 0.05) {
      const { s, l } = rgbToHsl(bc.r, bc.g, bc.b);
      if (l > 0.6 && s < 0.4) { setProp(el, "border-color", "#3e3e42"); touched = true; }
    }
    if (el.namespaceURI === "http://www.w3.org/2000/svg") {
      for (const prop of ["fill", "stroke"]) {
        const c = parseRGB(cs.getPropertyValue(prop));
        if (c && c.a > 0.05) {
          const { s, l } = rgbToHsl(c.r, c.g, c.b);
          if (l < 0.4 && s < 0.35) { setProp(el, prop, "#d8d8d8"); touched = true; }
        }
      }
    }
    if (fixButtonOutline(el, cs)) touched = true;
    if (touched) {
      if (!el.hasAttribute(ATTR)) { el.setAttribute(ATTR, "1"); fixedRefs.push(new WeakRef(el)); }
      if (!counted.has(el)) { counted.add(el); fixedCount++; }
    }
    if (el.shadowRoot) enqueue(el.shadowRoot.querySelectorAll("*"));
  }

  // Luminance gap below which a dark fill/border is treated as blending
  // into the surface behind. Black on the #1e1e1e base differs by ~0.118
  // yet is only ~1.2:1 contrast, so the old 0.1 cut-off is raised.
  const BTN_BLEND = 0.16;

  // Dark buttons (black CTAs) on a dark card lose their shape: their
  // border is usually the same dark colour as the fill. Give them a
  // subtle light outline when neither fill nor border separates them
  // from the surface behind. Outline never changes layout.
  function fixButtonOutline(el, cs) {
    if (!isButtonLike(el)) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 24 || r.height < 16) return false;
    const bg = parseRGB(cs.backgroundColor);
    if (!bg || bg.a < 0.5) return false;
    if (luminance(bg) > 0.12) return false;
    const behind = effectiveBg(el.parentElement || el);
    // Contrast ratios exaggerate tiny differences between near-black
    // colours (black on #121212 is ~1.1:1 yet invisible), so compare
    // luminance directly for the fill-vs-surface check.
    if (Math.abs(luminance(bg) - luminance(behind)) >= BTN_BLEND) return false;
    const bw = parseFloat(cs.borderTopWidth) || 0;
    const bc = parseRGB(cs.borderTopColor);
    if (bw >= 1 && cs.borderTopStyle !== "none" && bc && bc.a > 0.3 &&
        (Math.abs(luminance(bc) - luminance(behind)) >= BTN_BLEND ||
         Math.abs(luminance(bc) - luminance(bg)) >= BTN_BLEND)) return false;
    if (cs.outlineStyle !== "none" && (parseFloat(cs.outlineWidth) || 0) > 0) return false;
    setProp(el, "outline", "1px solid rgba(255, 255, 255, 0.55)");
    setProp(el, "outline-offset", "-1px");
    return true;
  }

  function enqueue(nodes) {
    for (const n of nodes) if (n.nodeType === 1 && !scanned.has(n)) queue.push(n);
    pump();
  }
  function pump() {
    if (pumping || queue.length === 0) return;
    pumping = true;
    const token = scanToken;
    const step = () => {
      if (token !== scanToken) return;
      const batch = queue.splice(0, CHUNK);
      for (const el of batch) fixElement(el);
      if (token !== scanToken) return;
      if (queue.length) scheduleIdle(step);
      else pumping = false;
    };
    scheduleIdle(step);
  }

  function startObserver() {
    if (observer) return;
    observer = new MutationObserver(mutations => {
      const fresh = [];
      const restyle = new Set();
      for (const m of mutations) {
        if (m.type === "attributes") {
          const t = m.target;
          if (m.attributeName === "style" && ownStyles.has(t) && ownStyles.get(t) === t.getAttribute("style")) continue;
          // Sites toggle classes/styles/disabled on existing nodes (error
          // banners appearing, inputs becoming disabled). Those nodes were
          // scanned once already, so re-check them and their subtree.
          if (t.nodeType === 1) restyle.add(t);
          continue;
        }
        for (const node of m.addedNodes) {
          if (node.nodeType !== 1) continue;
          fresh.push(node);
          if (node.querySelectorAll) fresh.push(...node.querySelectorAll("*"));
        }
      }
      if (restyle.size) {
        const redo = [];
        for (const el of restyle) {
          redo.push(el);
          if (el.querySelectorAll) redo.push(...el.querySelectorAll("*"));
          // A parent's class can change a child's background.
          if (el.parentElement && el.parentElement !== document.documentElement) redo.push(el.parentElement);
        }
        for (const el of redo) scanned.delete(el);
        fresh.push(...redo);
      }
      if (fresh.length) enqueue(fresh);
    });
    // Attribute changes are watched too, but our own inline-style writes
    // are recognised via ownStyles so they can't cause a feedback loop.
    observer.observe(document.documentElement, {
      childList: true, subtree: true, attributes: true,
      attributeFilter: ["class", "style", "disabled", "hidden", "readonly", "aria-disabled"]
    });
  }

  function clearDynamic() {
    scanToken++;
    if (observer) { observer.disconnect(); observer = null; }
    queue = []; pumping = false; fixedCount = 0; scanned = new WeakSet();
    for (const ref of fixedRefs) {
      const el = ref.deref();
      if (!el) continue;
      const o = originals.get(el) || {};
      for (const [prop, orig] of Object.entries(o)) {
        if (orig.value) el.style.setProperty(prop, orig.value, orig.priority);
        else el.style.removeProperty(prop);
      }
      originals.delete(el);
      ownStyles.delete(el);
      el.removeAttribute(ATTR);
    }
    fixedRefs = [];
  }

  function tagPhotoBackgrounds() {
    const token = ++photoToken;
    const els = document.querySelectorAll("div,section,article,header,footer,li,a,span");
    let i = 0;
    const step = () => {
      if (token !== photoToken) return;
      const end = Math.min(i + CHUNK, els.length);
      for (; i < end; i++) {
        const el = els[i];
        if (el.classList.contains("nw-photo-bg")) continue;
        const cs = getComputedStyle(el);
        if (cs.backgroundImage && cs.backgroundImage.includes("url(")) {
          const r = el.getBoundingClientRect();
          if (r.width > 120 && r.height > 80) el.classList.add("nw-photo-bg");
        }
      }
      if (token !== photoToken) return;
      if (i < els.length) scheduleIdle(step);
    };
    step();
  }

  // ---------- apply ----------
  let currentKey = null; // signature of structural settings (not sliders)
  let isActive = false;
  let skippedDark = false;
  let applySeq = 0;

  function remove() {
    photoToken++;
    for (const id of [STYLE_ID, CUSTOM_ID]) {
      const el = document.getElementById(id);
      if (el) el.remove();
    }
    document.querySelectorAll(".nw-photo-bg").forEach(el => el.classList.remove("nw-photo-bg"));
    removeCharcoalFilter();
    clearDynamic();
    currentKey = null;
  }

  function pageIsAlreadyDark() {
    if (!document.body) return false;
    // Sample what is actually on screen, not just <body>: dashboards like
    // SMTP2GO have a dark sidebar/body but a white main area, which fooled
    // the old body-only check into skipping the page entirely.
    const pts = [[0.5, 0.5], [0.65, 0.4], [0.35, 0.6], [0.5, 0.25], [0.75, 0.65]];
    let dark = 0, light = 0;
    for (const [fx, fy] of pts) {
      let el = document.elementFromPoint(innerWidth * fx, innerHeight * fy);
      while (el && el !== document.documentElement) {
        const bg = parseRGB(getComputedStyle(el).backgroundColor);
        if (bg && bg.a > 0.05) {
          if (luminance(bg) < 0.3) dark++; else light++;
          break;
        }
        el = el.parentElement;
      }
    }
    if (dark + light === 0) {
      const bg = parseRGB(getComputedStyle(document.body).backgroundColor);
      return !!(bg && bg.a > 0.05 && luminance(bg) < 0.25);
    }
    return dark > light;
  }

  function waitForBody() {
    if (document.body) return Promise.resolve();
    return new Promise(resolve => {
      const finish = () => {
        if (!document.body) return;
        obs.disconnect();
        resolve();
      };
      const obs = new MutationObserver(finish);
      obs.observe(document.documentElement, { childList: true, subtree: true });
      document.addEventListener("DOMContentLoaded", () => {
        obs.disconnect();
        resolve();
      }, { once: true });
      setTimeout(() => { obs.disconnect(); resolve(); }, 4000);
    });
  }

  function injectPreStyle() {
    if (document.getElementById(STYLE_ID)) return;
    const pre = document.createElement("style");
    pre.id = STYLE_ID;
    pre.textContent = "html{background:#1e1e1e!important;color-scheme:dark!important}";
    (document.head || document.documentElement).appendChild(pre);
    currentKey = "pre";
  }

  function writeFlashFlag(on) {
    try { chrome.storage.local.set({ [FLASH_KEY]: !!on }); } catch (e) {}
  }

  function apply(state) {
    const s = nrSettingsFor(state, HOST);
    // Already-dark detection must not run on a page WE darkened: sampling
    // our own output reads "dark" and used to switch the theme off on the
    // next slider move or storage change. Only judge an unthemed page.
    // An explicit per-site "on" also overrides the skip, so toggling a
    // site on in the popup always does something. Filter mode skips dark
    // pages too — inverting one turns it light.
    const alreadyActive = currentKey && currentKey !== "off" && currentKey !== "pre";
    const explicitOn = !!(state.sites[HOST] && state.sites[HOST].enabled === true);
    const skipDark = state.autoSkipDark && !alreadyActive && !explicitOn && pageIsAlreadyDark();
    skippedDark = !!skipDark;
    const inSchedule = nrWithinSchedule(state);
    const active = state.globalEnabled && s.enabled && inSchedule && !skipDark &&
      // Subframes in Filter mode: the top page's inversion darkens the
      // frame; theming inside it as well would double-invert.
      (IS_TOP || s.mode !== "filter");
    const key = active ? s.mode + "|" + (s.customCss || "") : "off";
    isActive = !!active;

    if (key === currentKey) {
      // Only sliders moved: update the sheet text, no rescan. This was
      // the big Gmail slowdown — every slider tick used to rescan the page.
      const el = document.getElementById(STYLE_ID);
      if (el && active) el.textContent = s.mode === "filter" ? filterSheet(s) : baseSheet(s);
      writeFlashFlag(isActive);
      return;
    }
    remove();
    currentKey = key;
    writeFlashFlag(isActive);
    if (!active) return;
    if (s.mode === "filter") ensureCharcoalFilter();

    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = s.mode === "filter" ? filterSheet(s) : baseSheet(s);
    (document.head || document.documentElement).appendChild(style);
    if (s.customCss) {
      const custom = document.createElement("style");
      custom.id = CUSTOM_ID;
      custom.textContent = s.customCss;
      (document.head || document.documentElement).appendChild(custom);
    }
    const run = () => {
      if (currentKey !== key) return;
      if (s.mode === "dynamic") { enqueue(document.body.querySelectorAll("*")); startObserver(); }
      else tagPhotoBackgrounds();
    };
    if (document.body) run();
    else document.addEventListener("DOMContentLoaded", run, { once: true });
  }

  let lastState = null;
  async function loadAndApply() {
    const seq = ++applySeq;
    try {
      lastState = await nrLoadForHost(HOST);
      if (seq !== applySeq) return;
      const s = nrSettingsFor(lastState, HOST);
      const explicitOn = !!(lastState.sites[HOST] && lastState.sites[HOST].enabled === true);
      const maySkipDark = lastState.autoSkipDark && !explicitOn;
      // document_start has no <body> yet, so already-dark sampling would
      // always miss. Keep flash-prevention up, then judge once body exists.
      if (maySkipDark && !document.body) {
        if (lastState.globalEnabled && s.enabled && nrWithinSchedule(lastState)) injectPreStyle();
        await waitForBody();
        if (seq !== applySeq) return;
      }
      apply(lastState);
      if (IS_TOP) {
        // Truthful toolbar badge: reflects schedule and already-dark
        // skips, which the background script can't see on its own.
        chrome.runtime.sendMessage({ type: "nw-state", active: isActive }).catch(() => {});
      }
    } catch (e) {}
  }

  // Anti-flash on reload for sites themed last time. Extension storage is
  // invisible to the page. storage.session is not exposed to content
  // scripts by default, so the flag lives in storage.local.
  try {
    chrome.storage.local.get(FLASH_KEY).then(data => {
      if (data && data[FLASH_KEY]) injectPreStyle();
    }).catch(() => {});
  } catch (e) {}

  loadAndApply();
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "sync") return;
    // Only react to the meta item or this page's own site item — moving a
    // slider for another site shouldn't touch this page.
    if (changes[NR_META_KEY] || changes[NR_SITE_PREFIX + HOST]) loadAndApply();
  });
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg && msg.type === "nw-get-state") {
      sendResponse({ active: isActive, skippedDark, inSchedule: lastState ? nrWithinSchedule(lastState) : true });
    }
  });
  // Schedule windows are time-based, so every frame must re-check — not
  // just the top frame — or iframes stay themed after hours.
  setInterval(() => { if (lastState && lastState.schedule && lastState.schedule.enabled) loadAndApply(); }, 5 * 60 * 1000);
})();
