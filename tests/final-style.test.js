const CSS_FILES = ['popup.css'];
const SCANNER_CLASS = 'wrider-scanner';
const ITALIC_RULE = 'header h1.brand span { color: #ff3131; font-style: italic; }';
const BLUE_TINTED = ['#1c1c2e', '#14142a', '#23233a', '#2a2a44', '#35355a'];
'use strict';
// Finalized Wrider Family Style Guide (Fred + Lumen, 2026-12-26):
// italic Wrider Red wordmark, cool crimson Wrider Scanner LEDs, Machined Soft-Square controls,
// finalized muted crimson CTA states, Neutral Obsidian surfaces, no text-shadow,
// and no third-party car-brand references anywhere in the repository.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === '.git' || e.name === 'node_modules') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}

test('no third-party car-brand names remain anywhere in the repository', () => {
  const banned = new RegExp(['k' + 'itt', 'knight' + '.?' + 'rider'].join('|'), 'i');
  const hits = [];
  for (const f of walk(ROOT)) {
    const buf = fs.readFileSync(f);
    if (banned.test(buf.toString('latin1'))) hits.push(path.relative(ROOT, f));
  }
  assert.deepStrictEqual(hits, []);
});

for (const f of CSS_FILES) {
  test(f + ': Wrider Scanner uses the cool crimson LED palette', () => {
    const css = read(f);
    const cls = SCANNER_CLASS;
    assert.ok(css.includes('.' + cls + ' { display: inline-flex; gap: 2px; background: #0a0a0c; border: 1px solid #2b1013;'), 'housing #0a0a0c / border #2b1013');
    assert.ok(css.includes('.' + cls + ' i { width: 5px; height: 8px; border-radius: 2px; background: #2e0a0d;'), 'idle LED #2e0a0d');
    assert.ok(css.includes('12% { background: #e62932; box-shadow: 0 0 8px 2px rgba(230, 41, 50, .75); }'), 'lit LED #e62932');
    assert.ok(css.includes('30% { background: #87161c; }'), 'trail LED #87161c');
    for (const old of ['#0a0a10', '#2a0a0c', '#3d0608', '#ff2a2a', '#7a0d10']) assert.ok(!css.toLowerCase().includes(old), f + ' old scanner color ' + old);
  });

  test(f + ': Machined Soft-Square controls, crimson checkboxes, pill sliders, Obsidian surfaces', () => {
    const css = read(f);
    assert.ok(css.includes('button, input, select, textarea { border-radius: 8px; }'), '8px controls');
    assert.ok(css.includes('.tabs button, .segmented button, .modes button, .modes .mode { border-radius: 6px; }'), '6px inner tab items');
    assert.ok(css.includes('select option, select optgroup { background: #1f1f1f; color: #f5f5f5; border-radius: 6px; }'), '6px dark menu items');
    assert.ok(/input\[type="checkbox"\] \{[^}]*border-radius: 4px;/.test(css), '4px rounded-square checkboxes');
    assert.ok(css.includes('input[type="checkbox"]:checked { background-color: #9e1b22; border-color: #87161c;'), 'crimson checked checkbox');
    assert.ok(css.includes('linear-gradient(to right, #9e1b22 0 var(--wr-fill, 50%), #2a2a2a var(--wr-fill, 50%) 100%)'), 'pill slider dark #2a2a2a track + crimson fill');
    assert.ok((css.match(/text-shadow\s*:\s*([^;}]*)/gi) || []).every((d) => /:\s*none\s*$/i.test(d.trim())), 'no text-shadow');
    for (const old of BLUE_TINTED) assert.ok(!css.toLowerCase().includes(old), f + ' blue-tinted dark ' + old);
  });
}

test('italic Wrider Red wordmark', () => {
  const css = read(CSS_FILES[0]);
  assert.ok(css.includes(ITALIC_RULE), ITALIC_RULE);
});

test('pill toggle uses muted crimson, sliders get the crimson fill script, 14px top padding', () => {
  const css = read('popup.css');
  assert.ok(css.includes('.switch input:checked + .track { background: #9e1b22; }'), 'crimson toggle track');
  assert.ok(css.includes('.switch .track { border-radius: 999px; }'), 'pill toggle');
  assert.ok(/body \{[^}]*padding: 14px 16px 16px;/.test(css), '14px top padding');
  assert.ok(css.includes('background: #121212;'), 'Obsidian canvas');
  assert.ok(read('popup.js').includes('--wr-fill'), 'slider fill helper');
  assert.ok(css.includes('.segmented button.active:hover { background: #c2353b; }'));
  assert.ok(css.includes('.tabs button.active:active { background: #b8252d; }'));
});
