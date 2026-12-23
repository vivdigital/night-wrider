const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const ROOT = path.join(__dirname, "..");
const content = fs.readFileSync(path.join(ROOT, "content.js"), "utf8");

describe("contrast fixes (source)", () => {
  it("does not blanket-recolour every link blue", () => {
    assert.equal(/\ba\s*\{\s*color:\s*#8ab4f8/.test(content), false);
    assert.equal(/a:visited\s*\{\s*color:\s*#c58af9/.test(content), false);
  });

  it("re-checks elements when class/style/disabled attributes change", () => {
    assert.match(content, /attributes: true/);
    assert.match(content, /attributeFilter: \["class", "style", "disabled"/);
    assert.match(content, /scanned\.delete\(el\)/);
  });

  it("ignores its own inline-style writes to avoid observer feedback loops", () => {
    assert.match(content, /ownStyles\.set\(el, el\.getAttribute\("style"\)\)/);
    assert.match(content, /ownStyles\.get\(t\) === t\.getAttribute\("style"\)/);
  });

  it("adds a subtle outline to dark buttons that blend into a dark surface", () => {
    assert.match(content, /function fixButtonOutline/);
    assert.match(content, /setProp\(el, "outline", "1px solid rgba\(255, 255, 255, 0\.55\)"\)/);
  });

  it("never attaches an SVG url(#...) filter or injects an SVG filter (Sheets chrome regression)", () => {
    assert.doesNotMatch(content, /url\(\s*["']?#/);
    assert.doesNotMatch(content, /night-wrider-charcoal/);
    assert.doesNotMatch(content, /createElementNS/);
  });

  it("darkens the Google Sheets grid canvas in both engines", () => {
    assert.match(content, /IS_SHEETS/);
    assert.match(content, /GRID_CANVAS\} \{ filter: \$\{SHEETS_CANVAS_FILTER\} !important; \}/);
    assert.match(content, /GRID_CANVAS\} \{ filter: \$\{SHEETS_CANVAS_DYNAMIC\} !important; \}/);
    assert.match(content, /SHEETS_CANVAS_DYNAMIC = "invert\(0\.914\) hue-rotate\(180deg\)"/);
  });
});

// Behavioural tests run the real content script in headless Chrome via
// tools/contrast_fixture.py. They are skipped where Chrome or Playwright
// is unavailable (e.g. CI runners without them).
const fixture = path.join(ROOT, "tools", "contrast_fixture.py");
function runFixture() {
  const res = spawnSync("python3", [fixture], { encoding: "utf8", timeout: 120000 });
  if (res.status === 3) {
    // prerequisites missing: skip locally, but fail when CI requires them
    if (process.env.NW_REQUIRE_BROWSER === "1") throw new Error(`browser fixture unavailable: ${res.stderr || res.stdout}`);
    return null;
  }
  if (res.status !== 0) throw new Error(`fixture failed: ${res.stderr || res.stdout}`);
  return JSON.parse(res.stdout.trim().split("\n").pop());
}

describe("contrast fixes (browser)", () => {
  const r = runFixture();
  const skip = r === null;

  it("darkens a light alert whose background appears after the first scan", { skip }, () => {
    assert.ok(r.alertLate.bgLum < 0.25, JSON.stringify(r.alertLate));
    assert.ok(r.alertLate.textLum > 0.6, JSON.stringify(r.alertLate));
  });

  it("darkens an input that turns light when it becomes disabled", { skip }, () => {
    assert.ok(r.disabledInput.bgLum < 0.3, JSON.stringify(r.disabledInput));
  });

  it("outlines a black button on a dark card but not a blue button", { skip }, () => {
    assert.equal(r.blackButton.outlined, true);
    assert.equal(r.blueButton.outlined, false);
  });

  it("keeps black nav links neutral instead of link blue", { skip }, () => {
    const [cr, cg, cb] = r.navLink.color;
    assert.ok(cr > 180 && Math.abs(cr - cb) < 12 && Math.abs(cr - cg) < 12, JSON.stringify(r.navLink));
  });

  it("inverts the Sheets grid canvas in Dynamic mode and not in Filter mode", { skip }, () => {
    assert.equal(r.sheets.dynamicCanvasFilter, "invert(0.914) hue-rotate(180deg)");
    assert.equal(r.sheets.filterCanvasFilter, "invert(0.086)");
  });

  it("uses the neutral #121212 obsidian base in Dynamic mode", { skip }, () => {
    assert.equal(r.charcoal.dynamic.bodyBg, "rgb(18, 18, 18)");
    assert.deepEqual(r.charcoal.dynamic.renderedBody, [18, 18, 18]);
    // Pale red alert stays a deep, saturated red (saturation cap 0.45).
    const m = r.charcoal.dynamic.alertBg.match(/\d+/g).map(Number);
    assert.ok(m[0] > m[1] + 15 && m[1] === m[2] && m[0] < 70, r.charcoal.dynamic.alertBg);
  });

  it("keeps Filter mode CSS-only on <html> with no injected SVG, and fixed elements stay fixed", { skip }, () => {
    assert.equal(r.sheets.filterHtmlFilter, "invert(1) hue-rotate(180deg)");
    assert.doesNotMatch(r.sheets.filterHtmlFilter, /url\(/);
    assert.equal(r.charcoal.filter.svgCount, 0);
    assert.equal(r.charcoal.dynamic.svgCount, 0);
    assert.equal(r.charcoal.filter.fixedTopAfterScroll, 0);
    assert.equal(r.charcoal.dynamic.fixedTopAfterScroll, 0);
    assert.deepEqual(r.charcoal.filter.offBody, [255, 255, 255]);
  });

  it("renders crisp charcoal Sheets cells in both engines", { skip }, () => {
    for (const k of ["sheetsDynamic", "sheetsFilter"]) {
      const c = r.charcoal[k];
      for (const ch of c.whiteCell) assert.ok(ch >= 18 && ch <= 26, k + " white " + c.whiteCell);
      assert.ok(Math.max(...c.whiteCell) - Math.min(...c.whiteCell) <= 1, k + " neutral " + c.whiteCell);
      for (const ch of c.blackText) assert.ok(ch >= 225, k + " black " + c.blackText);
      const [br, bg, bb] = c.blueLink;
      assert.ok(bb > br + 80 && bb > bg + 40, k + " blue " + c.blueLink);
      // Gridlines stay distinguishable from the cell background.
      assert.ok(c.gridline[0] - c.whiteCell[0] >= 15, k + " gridline " + c.gridline);
      assert.equal(c.svgCount, 0);
      assert.doesNotMatch(c.htmlFilter, /url\(/);
    }
  });

  const neutral = (p) => Math.max(...p) - Math.min(...p) <= 2;

  it("neutralises pale blue Google chrome into neutral graphite in both modes", { skip }, () => {
    for (const m of ["dynamic", "filter"]) {
      const o = r.obsidian[m];
      assert.ok(neutral(o.paleBlueHeader), m + " header " + o.paleBlueHeader);
      assert.ok(neutral(o.paleBlueSide), m + " side " + o.paleBlueSide);
      assert.ok(m === "filter" || o.card[0] >= 26, m + " card elevated " + o.card + " vs " + o.body);
      assert.ok(o.alert[0] > o.alert[1] + 15, m + " alert keeps red " + o.alert);
      assert.ok(o.badge[1] > o.badge[0] + 15, m + " badge keeps green " + o.badge);
    }
    assert.deepEqual(r.charcoal.dynamic.renderedBody, [18, 18, 18]);
    assert.ok(r.obsidian.dynamic.card[0] >= 26, "card " + r.obsidian.dynamic.card);
  });

  it("renders hyperlinks bright white in both modes", { skip }, () => {
    assert.equal(r.obsidian.dynamic.link, "rgb(255, 255, 255)");
    assert.equal(r.obsidian.dynamic.visitedish, "rgb(255, 255, 255)");
    // Filter mode paints links black before inversion, which renders white.
    assert.equal(r.obsidian.filter.link, "rgb(0, 0, 0)");
    assert.deepEqual(r.obsidian.filter.linkShot, [255, 255, 255]);
    assert.deepEqual(r.obsidian.dynamic.linkShot, [255, 255, 255]);
    // Button-like link keeps its solid blue fill and white label.
    assert.equal(r.obsidian.dynamic.buttonLink[0], "rgb(255, 255, 255)");
    assert.equal(r.obsidian.dynamic.buttonLink[1], "rgb(26, 115, 232)");
  });

  it("keeps hovered table rows and list items dark in Dynamic mode", { skip }, () => {
    const o = r.obsidian.dynamic;
    for (const ch of o.hoverRow) assert.ok(ch >= 28 && ch <= 44, "hover row " + o.hoverRow);
    assert.ok(neutral(o.hoverRow), "hover row neutral " + o.hoverRow);
    for (const ch of o.hoverLi) assert.ok(ch <= 60, "hover li " + o.hoverLi);
    assert.ok(o.hoverBadge[1] > o.hoverBadge[0] + 15, "badge kept " + o.hoverBadge);
  });

  it("restores outlines and backgrounds when turned off", { skip }, () => {
    assert.equal(r.restored.buttonOutline, "");
    assert.equal(r.restored.alertBg, "rgb(253, 231, 231)");
  });
});
