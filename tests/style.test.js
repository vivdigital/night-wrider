'use strict';
// Wrider family standing style (Fred, 2026-12-26) + the duplicated
// "This page can't be themed" status fix.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

test('popup wordmark uses the Clip Wrider white + Wrider Red style', () => {
  assert.ok(read('popup.html').includes('<h1 class="brand">Night <span>Wrider</span></h1>'));
  const css = read('popup.css');
  assert.ok(css.includes('header h1.brand { font-family: system-ui, sans-serif; font-size: 19px; font-weight: 700; letter-spacing: .3px; color: #f5f5f5; }'));
  assert.ok(css.includes('header h1.brand span { color: #ff3131; font-style: italic; }'));
});

test('active tab and engine buttons use the muted crimson with white text', () => {
  const css = read('popup.css');
  for (const sel of ['.segmented button.active {', '.tabs button.active {']) {
    const block = css.slice(css.indexOf(sel), css.indexOf('}', css.indexOf(sel)));
    assert.ok(block.includes('#9e1b22') && block.includes('#f5f5f5'), sel + ' ' + block);
    assert.ok(!block.includes('#ff3131') && !block.includes('#121212'), sel);
  }
  assert.ok(css.includes('.segmented button.active:hover { background: #c2353b; }'));
  assert.ok(css.includes('.segmented button.active:active { background: #b8252d; }'));
  assert.ok((css.match(/text-shadow\s*:\s*([^;}]*)/gi) || []).every((d) => /:\s*none\s*$/i.test(d.trim())), 'no text-shadow');
});

test('"This page can\'t be themed" is shown only once on non-themeable pages', () => {
  const js = read('popup.js');
  const html = read('popup.html');
  assert.ok(js.includes('$("site-name").textContent = hostname || "This page can\'t be themed";'));
  assert.ok(read('shared.js').includes('label: "This page can\'t be themed"'));
  assert.ok(js.includes('const duplicate = !hostname && status.label === $("site-name").textContent;'));
  assert.ok(js.includes('$("site-status").hidden = duplicate;'));
  assert.ok(!/<p id="site-status"[^>]*hidden/.test(html), 'status visible by default for themeable pages');
  // Only the two known sources carry the phrase.
  const count = (s, re) => (s.match(re) || []).length;
  const code = js.split(String.fromCharCode(10)).filter(l => !l.trim().startsWith('//')).join(String.fromCharCode(10));
  assert.equal(count(code, /This page can't be themed/g), 1);
  assert.equal(count(html, /This page can't be themed/g), 0);
});
