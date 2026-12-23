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
    assert.match(content, /SHEETS_CANVAS_DYNAMIC = "invert\(0\.902\) hue-rotate\(180deg\)"/);
  });
});

// Behavioural tests run the real content script in headless Chrome via
// tools/contrast_fixture.py. They are skipped where Chrome or Playwright
// is unavailable (e.g. CI runners without them).
const fixture = path.join(ROOT, "tools", "contrast_fixture.py");
function runFixture() {
  const res = spawnSync("python3", [fixture], { encoding: "utf8", timeout: 120000 });
  if (res.status === 3) return null; // prerequisites missing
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
    assert.equal(r.sheets.dynamicCanvasFilter, "invert(0.902) hue-rotate(180deg)");
    assert.equal(r.sheets.filterCanvasFilter, "invert(0.098)");
  });

  it("uses the #181a1b charcoal base in Dynamic mode", { skip }, () => {
    assert.equal(r.charcoal.dynamic.bodyBg, "rgb(24, 26, 27)");
    assert.deepEqual(r.charcoal.dynamic.renderedBody, [24, 26, 27]);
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
      for (const ch of c.whiteCell) assert.ok(ch >= 20 && ch <= 30, k + " white " + c.whiteCell);
      for (const ch of c.blackText) assert.ok(ch >= 225, k + " black " + c.blackText);
      const [br, bg, bb] = c.blueLink;
      assert.ok(bb > br + 80 && bb > bg + 40, k + " blue " + c.blueLink);
      // Gridlines stay distinguishable from the cell background.
      assert.ok(c.gridline[0] - c.whiteCell[0] >= 15, k + " gridline " + c.gridline);
      assert.equal(c.svgCount, 0);
      assert.doesNotMatch(c.htmlFilter, /url\(/);
    }
  });

  it("restores outlines and backgrounds when turned off", { skip }, () => {
    assert.equal(r.restored.buttonOutline, "");
    assert.equal(r.restored.alertBg, "rgb(253, 231, 231)");
  });
});
