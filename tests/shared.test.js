const { describe, it, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { loadShared, mockChrome } = require("./helpers");

describe("nrHostMatches", () => {
  const { nrHostMatches } = loadShared();

  it("matches the exact host and subdomains", () => {
    assert.equal(nrHostMatches("github.com", ["github.com"]), true);
    assert.equal(nrHostMatches("gist.github.com", ["github.com"]), true);
    assert.equal(nrHostMatches("notgithub.com", ["github.com"]), false);
  });
});

describe("nrSettingsFor", () => {
  const shared = loadShared();
  const base = shared.nrAssemble(null, {});

  it("turns native-dark sites off unless the user overrides them", () => {
    assert.equal(shared.nrSettingsFor(base, "github.com").enabled, false);
    const overridden = shared.nrAssemble(null, { "github.com": { enabled: true, mode: "dynamic" } });
    assert.equal(shared.nrSettingsFor(overridden, "github.com").enabled, true);
  });

  it("prefers Filter mode on Google Docs even if defaults say Dynamic", () => {
    const state = shared.nrAssemble({ defaults: { mode: "dynamic" } }, {});
    assert.equal(shared.nrSettingsFor(state, "docs.google.com").mode, "filter");
  });

  it("lets explicit site settings beat presets", () => {
    const state = shared.nrAssemble(null, { "docs.google.com": { mode: "dynamic", enabled: true } });
    assert.equal(shared.nrSettingsFor(state, "docs.google.com").mode, "dynamic");
  });
});

describe("nrWithinSchedule", () => {
  const { nrWithinSchedule, nrAssemble } = loadShared();

  it("is always active when the schedule is off", () => {
    const state = nrAssemble({ schedule: { enabled: false, start: "19:00", end: "07:00" } }, {});
    assert.equal(nrWithinSchedule(state, new Date("2026-12-23T12:00:00")), true);
  });

  it("handles daytime windows", () => {
    const state = nrAssemble({ schedule: { enabled: true, start: "09:00", end: "17:00" } }, {});
    assert.equal(nrWithinSchedule(state, new Date("2026-12-23T10:00:00")), true);
    assert.equal(nrWithinSchedule(state, new Date("2026-12-23T17:00:00")), false);
    assert.equal(nrWithinSchedule(state, new Date("2026-12-23T08:59:00")), false);
  });

  it("handles overnight windows", () => {
    const state = nrAssemble({ schedule: { enabled: true, start: "19:00", end: "07:00" } }, {});
    assert.equal(nrWithinSchedule(state, new Date("2026-12-23T20:00:00")), true);
    assert.equal(nrWithinSchedule(state, new Date("2026-12-23T06:59:00")), true);
    assert.equal(nrWithinSchedule(state, new Date("2026-12-23T07:00:00")), false);
    assert.equal(nrWithinSchedule(state, new Date("2026-12-23T12:00:00")), false);
  });
});

describe("slider filter helpers", () => {
  const { nrSlidersNeutral, nrSliderFilterValue } = loadShared();

  it("treats default sliders as neutral so Dynamic mode skips a root filter", () => {
    assert.equal(nrSlidersNeutral({ brightness: 100, contrast: 100, sepia: 0, grayscale: 0 }), true);
    assert.equal(nrSliderFilterValue({ brightness: 100, contrast: 100, sepia: 0, grayscale: 0 }), "");
  });

  it("emits a filter when any slider leaves the default", () => {
    assert.equal(nrSlidersNeutral({ brightness: 90, contrast: 100, sepia: 0, grayscale: 0 }), false);
    assert.match(
      nrSliderFilterValue({ brightness: 90, contrast: 110, sepia: 10, grayscale: 20 }),
      /brightness\(0\.9\) contrast\(1\.1\) sepia\(0\.1\) grayscale\(0\.2\)/
    );
  });
});

describe("nrPopupStatus", () => {
  const shared = loadShared();

  it("distinguishes the per-site toggle from actual activity", () => {
    const offEverywhere = shared.nrAssemble({ globalEnabled: false }, {});
    assert.equal(shared.nrPopupStatus(offEverywhere, "example.com").label, "Off everywhere");

    const siteOff = shared.nrAssemble(null, { "example.com": { enabled: false } });
    assert.equal(shared.nrPopupStatus(siteOff, "example.com").label, "Off for this site");

    const on = shared.nrAssemble(null, {});
    assert.equal(shared.nrPopupStatus(on, "example.com", { active: true }).label, "Dark mode is on");
    assert.equal(shared.nrPopupStatus(on, "example.com", { skippedDark: true }).label, "Left alone (already dark)");
  });
});

describe("storage writes", () => {
  let env;
  let shared;

  beforeEach(() => {
    env = mockChrome({
      "nightWrider:meta": {
        globalEnabled: true,
        autoSkipDark: true,
        schedule: { enabled: false, start: "19:00", end: "07:00" },
        defaults: { enabled: true, mode: "dynamic", brightness: 100, contrast: 100, sepia: 0, grayscale: 0, customCss: "" }
      },
      "nightWrider:site:example.com": { enabled: true, mode: "dynamic", brightness: 100, contrast: 100, sepia: 0, grayscale: 0, customCss: "" },
      "nightWrider:site:other.com": { enabled: false, mode: "filter", brightness: 100, contrast: 100, sepia: 0, grayscale: 0, customCss: "" }
    });
    shared = loadShared(env.chrome);
  });

  it("nrSave writes only changed keys", async () => {
    const state = await shared.nrLoad();
    state.sites["example.com"] = { ...state.sites["example.com"], brightness: 90 };
    await shared.nrSave(state);
    assert.equal(env.writes.length, 1);
    assert.deepEqual(env.writes[0].keys, ["nightWrider:site:example.com"]);
    assert.equal(env.store["nightWrider:site:other.com"].mode, "filter");
  });

  it("nrSaveSite does not rewrite unrelated site or meta keys", async () => {
    await shared.nrSaveSite("example.com", {
      enabled: true, mode: "dynamic", brightness: 80, contrast: 100, sepia: 0, grayscale: 0, customCss: ""
    });
    assert.deepEqual(env.writes[0].keys, ["nightWrider:site:example.com"]);
    assert.equal(env.store["nightWrider:meta"].globalEnabled, true);
  });

  it("nrPatchMeta updates one field without dropping the rest", async () => {
    await shared.nrPatchMeta({ globalEnabled: false });
    assert.equal(env.store["nightWrider:meta"].globalEnabled, false);
    assert.equal(env.store["nightWrider:meta"].autoSkipDark, true);
    assert.equal(env.store["nightWrider:site:example.com"].enabled, true);
  });

  it("nrRemoveSite deletes only that host", async () => {
    await shared.nrRemoveSite("other.com");
    assert.equal(env.store["nightWrider:site:other.com"], undefined);
    assert.equal(env.store["nightWrider:site:example.com"].enabled, true);
  });
});
