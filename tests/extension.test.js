const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const read = rel => fs.readFileSync(path.join(ROOT, rel), "utf8");

describe("extension sources", () => {
  it("does not request redundant tabs or activeTab permissions", () => {
    const manifest = JSON.parse(read("manifest.json"));
    assert.deepEqual(manifest.permissions, ["storage"]);
    assert.deepEqual(manifest.host_permissions, ["<all_urls>"]);
  });

  it("ships the icon files referenced by the manifest", () => {
    const manifest = JSON.parse(read("manifest.json"));
    for (const size of ["16", "32", "48", "128"]) {
      const rel = manifest.icons[size];
      assert.equal(fs.existsSync(path.join(ROOT, rel)), true, rel);
    }
  });

  it("does not leave a page-visible sessionStorage marker", () => {
    const content = read("content.js");
    assert.equal(/\bsessionStorage\b/.test(content), false);
    assert.equal(content.includes("nw-on"), false);
  });

  it("waits for document.body before already-dark detection", () => {
    const content = read("content.js");
    assert.match(content, /waitForBody/);
    assert.match(content, /maySkipDark && !document\.body/);
  });

  it("cancels in-flight scans with a generation token", () => {
    const content = read("content.js");
    assert.match(content, /scanToken/);
    assert.match(content, /token !== scanToken/);
  });

  it("omits a no-op root filter in Dynamic mode", () => {
    const content = read("content.js");
    assert.match(content, /nrSliderFilterValue/);
    assert.equal(content.includes("filter: brightness(${s.brightness / 100})"), false);
  });

  it("rechecks the schedule in every frame", () => {
    const content = read("content.js");
    assert.equal(content.includes("if (IS_TOP) {\n    setInterval"), false);
    assert.match(content, /setInterval\(\(\) => \{ if \(lastState && lastState\.schedule && lastState\.schedule\.enabled\) loadAndApply\(\); \}/);
  });

  it("keeps a single site-list max-height", () => {
    const css = read("popup.css");
    const matches = css.match(/#site-list \{[^}]*max-height/g) || [];
    assert.equal(matches.length, 1);
  });
});
