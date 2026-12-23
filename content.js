// Night Wrider content script v2.4.6 — performance-first.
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
  // Obsidian palette sampled from Grok Bot: canvas #121212, elevated
  // surfaces #1f1f1f/#202020, hairlines ~#2e2e30, text #f5f5f5.
  const BASE_L = 18 / 255; // #121212
  // Pale blue/blue-grey UI chrome (Google #f0f4f9, #edf2fa, #e8f0fe ...)
  // is very light with little actual chroma. Kept blue it turns into dark
  // navy slabs, so it is neutralised to graphite. Stronger tints (pale
  // red alerts, yellow warnings, saturated badges) keep their hue.
  function isPaleCoolChrome(h, l, chroma) {
    return l >= 0.86 && chroma <= 0.12 && h >= 180 && h <= 265;
  }
  function chromaOf(c) { return (Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b)) / 255; }
  function surfaceL(l) {
    // White -> #121212; slightly darker light greys step up to elevated
    // graphite (#f5f5f5 -> ~#1f1f1f, #eee -> ~#282828), capped at #383838.
    return Math.min(0.22, BASE_L + (1 - l) * 1.3);
  }
  function darkenBg(c) {
    const { h, s, l } = rgbToHsl(c.r, c.g, c.b);
    const sat = isPaleCoolChrome(h, l, chromaOf(c)) ? 0 : Math.min(s, 0.45);
    return hslCss(h, sat, surfaceL(l), c.a);
  }
  // Filter mode inverts the rendered page, so a pale blue chrome that is
  // repainted neutral light grey ends up neutral dark graphite.
  function neutralLightFor(c) {
    const { l } = rgbToHsl(c.r, c.g, c.b);
    const v = Math.round(l * 255);
    return `rgb(${v}, ${v}, ${v})`;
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
  // Sheets grid canvas. Dynamic mode: invert(0.914) maps a white cell to
  // ~rgb(22,22,22), close to the #121212 obsidian base, and black text to ~233.
  // Filter mode: <html> already applies invert(1) hue-rotate(180deg), so
  // the grid canvas gets a small invert(0.086) that lands white cells on
  // the same obsidian while keeping hues (no hue-rotate here).
  const SHEETS_CANVAS_DYNAMIC = "invert(0.914) hue-rotate(180deg)";
  const SHEETS_CANVAS_FILTER = "invert(0.086)";

  function effectiveBg(el) {
    for (let n = el; n && n.nodeType === 1; n = n.parentElement || (n.getRootNode() && n.getRootNode().host)) {
      const c = parseRGB(getComputedStyle(n).backgroundColor);
      if (c && c.a > 0.5) return c;
    }
    return { r: 18, g: 18, b: 18, a: 1 }; // #121212 base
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
      html { background: #121212 !important; color-scheme: dark !important;
             ${filterRule} }
      body { background-color: #121212 !important; color: #f5f5f5 !important; }
      /* Hyperlinks are bright white (Fred, v2.4.5) instead of lightened
         blue/lavender; underlines/decorations are left to the site so
         links stay distinguishable from body text. */
      a:any-link, a:any-link * { color: #ffffff !important; }
      input, textarea, select, button { color-scheme: dark !important; }
      input::placeholder, textarea::placeholder { color: #8a8a8a !important; }
      ::selection { background: #3c5a99 !important; color: #fff !important; }
      ::-webkit-scrollbar { width: 12px; height: 12px; }
      ::-webkit-scrollbar-thumb { background: #3e3e40 !important; border-radius: 6px; }
      ::-webkit-scrollbar-track { background: #181819 !important; }
      hr { border-color: #2e2e30 !important; }${IS_SHEETS ? `
      ${GRID_CANVAS} { filter: ${SHEETS_CANVAS_DYNAMIC} !important; }` : ""}
      /* Rows/items whose :hover background lives in a stylesheet are not
         seen by the resting scan, so hovering flashed them white under
         light text. Keep table rows on elevated graphite while hovered. */
      tr:hover, tr:hover > td, tr:hover > th { background-color: #242424 !important; }
      ${hoverOverrides}`;
  }
  function filterSheet(s) {
    const adj = nrSliderFilterValue(s);
    // Plain CSS inversion only. v2.4.3 appended an SVG reference filter
    // here to lift black to charcoal; Chromium mis-painted Google Sheets
    // with it (menu bar/toolbar vanished, sheet tab bar drawn twice), so
    // <html> must keep a CSS-only filter.
    const inv = `invert(1) hue-rotate(180deg)${adj ? " " + adj : ""}`;
    return `
      html { filter: ${inv} !important; background: #ffffff !important; color-scheme: dark !important; }
      /* iframes are NOT re-inverted: embedded light content should darken
         with the page, and subframes skip theming in Filter mode so
         nothing double-inverts. Photos/video are re-inverted to normal. */
      img, video, canvas, picture { filter: invert(1) hue-rotate(180deg) !important; }${IS_SHEETS ? `
      /* Sheets grid: the page inversion darkens the cells; a slight
         invert on the canvas lifts white cells from black to the
         #121212 obsidian base without touching hues. */
      ${GRID_CANVAS} { filter: ${SHEETS_CANVAS_FILTER} !important; }` : ""}
      /* Hyperlinks: black before inversion renders as white after it. */
      a:any-link, a:any-link * { color: #000000 !important; }
      .nw-photo-bg { filter: invert(1) hue-rotate(180deg) !important; }
      .nw-photo-bg img, .nw-photo-bg video { filter: none !important; }`;
  }

  // ---------- hover backgrounds ----------
  const HOVER_BG = "#242424";
  let hoverOverrides = "";
  function parseCssColor(str) {
    if (!str) return null;
    str = str.trim().toLowerCase();
    if (str === "white") return { r: 255, g: 255, b: 255, a: 1 };
    let m = /^#([0-9a-f]{3,8})$/.exec(str);
    if (m) {
      let h = m[1];
      if (h.length === 3 || h.length === 4) h = h.split("").map(ch => ch + ch).join("");
      if (h.length !== 6 && h.length !== 8) return null;
      return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16), a: h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1 };
    }
    const rgb = parseRGB(str);
    if (rgb) return rgb;
    // Named colours / hsl(): resolve through the browser.
    try {
      const probe = document.createElement("span");
      probe.style.color = str;
      if (!probe.style.color) return null;
      probe.style.display = "none";
      (document.body || document.documentElement).appendChild(probe);
      const c = parseRGB(getComputedStyle(probe).color);
      probe.remove();
      return c;
    } catch (e) { return null; }
  }
  function lightOpaque(c) {
    if (!c || c.a < 0.5) return false;
    return rgbToHsl(c.r, c.g, c.b).l > 0.6;
  }
  function bgFromStyle(st) {
    const bc = st.getPropertyValue("background-color");
    if (bc) return parseCssColor(bc);
    const b = st.getPropertyValue("background");
    if (!b || /url\(|gradient/i.test(b)) return null;
    // First colour token in the shorthand.
    const m = /(#[0-9a-f]{3,8}|rgba?\([^)]*\)|hsla?\([^)]*\)|\b[a-z]+\b)/i.exec(b);
    return m ? parseCssColor(m[1]) : null;
  }
  // Stylesheet rules with :hover that paint a light background are
  // rewritten with the same selector and a graphite background.
  function collectHoverRules(rules, out) {
    for (const rule of rules) {
      if (rule.selectorText && rule.style) {
        if (!rule.selectorText.includes(":hover")) continue;
        const c = bgFromStyle(rule.style);
        if (!lightOpaque(c)) continue;
        const sels = rule.selectorText.split(",").map(x => x.trim()).filter(x => x.includes(":hover"));
        if (sels.length) out.push(`${sels.join(", ")} { background-color: ${HOVER_BG} !important; background-image: none !important; }`);
      } else if (rule.cssRules && !(rule instanceof CSSKeyframesRule)) {
        try { collectHoverRules(rule.cssRules, out); } catch (e) {}
      }
    }
  }
  function buildHoverOverrides() {
    const out = [];
    for (const sheet of document.styleSheets) {
      let rules;
      try { rules = sheet.cssRules; } catch (e) { continue; } // cross-origin
      if (!rules) continue;
      try { collectHoverRules(rules, out); } catch (e) {}
    }
    for (const sheet of document.adoptedStyleSheets || []) {
      try { collectHoverRules(sheet.cssRules, out); } catch (e) {}
    }
    hoverOverrides = out.join("\n      ");
  }
  function refreshHoverOverrides() {
    if (!currentKey || !currentKey.startsWith("dynamic|")) return;
    const before = hoverOverrides;
    buildHoverOverrides();
    if (before === hoverOverrides || !lastState) return;
    const el = document.getElementById(STYLE_ID);
    if (el) el.textContent = baseSheet(nrSettingsFor(lastState, HOST));
  }
  // Late-loaded stylesheets (SPAs) can add :hover rules after start.
  let hoverRefreshTimer = null;
  function scheduleHoverRefresh() {
    if (hoverRefreshTimer) return;
    hoverRefreshTimer = setTimeout(() => { hoverRefreshTimer = null; refreshHoverOverrides(); }, 500);
  }

  // Cross-origin stylesheets can't be read, so also watch the hovered
  // element chain: if :hover paints a light background there, pin it to
  // graphite inline (restored on mouseout / when theming turns off).
  const hoverFixed = new Map();
  function hoverChain(target) {
    const chain = [];
    for (let n = target; n && n.nodeType === 1 && chain.length < 6; n = n.parentElement) {
      chain.push(n);
      if (n.tagName === "TR" || n.tagName === "TABLE") break;
    }
    // A hovered row paints its cells too (tr:hover td).
    const tr = target && target.closest ? target.closest("tr") : null;
    if (tr) for (const cell of tr.children) if (cell.tagName === "TD" || cell.tagName === "TH") chain.push(cell);
    return chain;
  }
  function onHoverOver(e) {
    if (!currentKey || !currentKey.startsWith("dynamic|")) return;
    for (const el of hoverChain(e.target)) {
      if (hoverFixed.has(el)) continue;
      const c = parseRGB(getComputedStyle(el).backgroundColor);
      if (!lightOpaque(c)) continue;
      hoverFixed.set(el, { value: el.style.getPropertyValue("background-color"), priority: el.style.getPropertyPriority("background-color") });
      el.style.setProperty("background-color", HOVER_BG, "important");
      ownStyles.set(el, el.getAttribute("style"));
    }
  }
  function releaseHover(el) {
    const o = hoverFixed.get(el);
    if (!o) return;
    hoverFixed.delete(el);
    if (o.value) el.style.setProperty("background-color", o.value, o.priority);
    else el.style.removeProperty("background-color");
    ownStyles.set(el, el.getAttribute("style"));
    // Let the resting scan re-evaluate this element.
    scanned.delete(el);
    enqueue([el]);
  }
  function onHoverOut(e) {
    if (!hoverFixed.size) return;
    const to = e.relatedTarget;
    for (const el of [...hoverFixed.keys()]) {
      if (to && (el === to || el.contains(to) || (el.parentElement && el.parentElement.contains(to) && el.tagName === "TD"))) continue;
      releaseHover(el);
    }
  }
  let hoverListening = false;
  function startHoverWatch() {
    if (hoverListening) return;
    hoverListening = true;
    document.addEventListener("mouseover", onHoverOver, true);
    document.addEventListener("mouseout", onHoverOut, true);
  }
  function stopHoverWatch() {
    for (const el of [...hoverFixed.keys()]) releaseHover(el);
    if (!hoverListening) return;
    hoverListening = false;
    document.removeEventListener("mouseover", onHoverOver, true);
    document.removeEventListener("mouseout", onHoverOut, true);
  }

  // ---------- filter mode: neutralise pale blue chrome ----------
  // Pale blue chrome inverted with hue kept turns dark navy. Repaint it
  // neutral light grey before inversion so it comes out graphite.
  let chromeObserver = null;
  const chromeFixed = [];
  function neutralizeChrome(nodes) {
    for (const el of nodes) {
      if (!el || el.nodeType !== 1 || el.hasAttribute("data-nw-chrome")) continue;
      if (SKIP.has(el.tagName)) continue;
      const c = parseRGB(getComputedStyle(el).backgroundColor);
      if (!c || c.a < 0.5) continue;
      const { h, l } = rgbToHsl(c.r, c.g, c.b);
      if (!isPaleCoolChrome(h, l, chromaOf(c))) continue;
      el.setAttribute("data-nw-chrome", "1");
      setProp(el, "background-color", neutralLightFor(c));
      chromeFixed.push(new WeakRef(el));
    }
  }
  function startChromeNeutralize() {
    const all = () => { if (document.body) neutralizeChrome([document.body, ...document.body.querySelectorAll("*")]); };
    all();
    if (chromeObserver) return;
    let pending = false;
    chromeObserver = new MutationObserver(() => {
      if (pending) return;
      pending = true;
      scheduleIdle(() => { pending = false; if (chromeObserver) all(); });
    });
    chromeObserver.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "style"] });
  }
  function clearChromeNeutralize() {
    if (chromeObserver) { chromeObserver.disconnect(); chromeObserver = null; }
    for (const ref of chromeFixed) {
      const el = ref.deref();
      if (!el) continue;
      const o = originals.get(el) || {};
      const orig = o["background-color"];
      if (orig) {
        if (orig.value) el.style.setProperty("background-color", orig.value, orig.priority);
        else el.style.removeProperty("background-color");
      }
      originals.delete(el);
      ownStyles.delete(el);
      el.removeAttribute("data-nw-chrome");
    }
    chromeFixed.length = 0;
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
        // Hyperlinks are forced white by the stylesheet; don't pin a
        // lightened hue inline (inline !important would beat it).
        const link = el.closest ? el.closest("a:any-link") : null;
        if (!link) { setProp(el, "color", lightenText(fg)); touched = true; }
      }
    }
    const bc = parseRGB(cs.borderTopColor);
    if (bc && bc.a > 0.05) {
      const { s, l } = rgbToHsl(bc.r, bc.g, bc.b);
      if (l > 0.6 && s < 0.4) { setProp(el, "border-color", "#2e2e30"); touched = true; }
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
  // into the surface behind. Black on the #121212 base differs by ~0.07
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
      if (mutations.some(m => m.type === "childList" && [...m.addedNodes].some(n =>
          n.nodeType === 1 && (n.tagName === "STYLE" || n.tagName === "LINK" || (n.querySelector && n.querySelector("style,link")))))) {
        scheduleHoverRefresh();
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
    stopHoverWatch();
    clearChromeNeutralize();
    hoverOverrides = "";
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
    pre.textContent = "html{background:#121212!important;color-scheme:dark!important}";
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
      if (s.mode === "dynamic") {
        buildHoverOverrides();
        const st = document.getElementById(STYLE_ID);
        if (st) st.textContent = baseSheet(s);
        enqueue(document.body.querySelectorAll("*")); startObserver(); startHoverWatch();
      }
      else { tagPhotoBackgrounds(); startChromeNeutralize(); }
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
