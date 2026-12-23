#!/usr/bin/env python3
"""Browser fixture for tests/contrast.test.js.

Loads shared.js + content.js into headless Chrome pages, exercises the
contrast fixes, and prints one JSON line with the measured results.
Exit code 3 means Chrome/Playwright is unavailable (tests skip).
"""
import asyncio, io, json, os, shutil, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

try:
    from playwright.async_api import async_playwright
except Exception:
    sys.exit(3)

CHROME = shutil.which("google-chrome") or shutil.which("chromium") or shutil.which("chromium-browser")

MOCK = """
window.__store = {};
window.chrome = { storage: { sync: {
  get: async (k) => { const s = window.__store; if (k == null) return {...s}; const l = Array.isArray(k) ? k : [k]; const o = {}; for (const x of l) if (x in s) o[x] = s[x]; return o; },
  set: async () => {}, remove: async () => {} },
  local: { get: async () => ({}), set: async () => {} },
  onChanged: { addListener(f) { window.__chg = f; } } },
  runtime: { sendMessage: async () => {}, onMessage: { addListener() {} } } };
"""

PAGE = """<!doctype html><html><body style="background:#fff;color:#111">
<div style="background:#f3f3f3;padding:30px">
  <div id="alert" style="background:transparent;color:#222;padding:10px">Late alert</div>
  <button id="black" style="background:#000;color:#fff;border:1px solid #000;width:300px;height:44px">Login</button>
  <button id="blue" style="background:#1d4ed8;color:#fff;border:0;width:300px;height:44px">Blue</button>
  <a id="nav" href="#" style="color:#000">Stores</a>
  <input id="email" value="a@b.c" style="background:#fff;color:#000">
</div></body></html>"""

CHARCOAL_PAGE = """<!doctype html><html><body style="margin:0;background:#fff;color:#111;height:3000px">
<div id="alert" style="background:rgb(253,231,231);color:#222;padding:10px">Alert</div>
<div id="fx" style="position:fixed;top:0;right:0;width:40px;height:20px;background:#fff"></div>
</body></html>"""

SHEETS = """<!doctype html><html><body style="background:#fff">
<div id="waffle-grid-container" class="grid-container"><canvas id="grid" width="400" height="200"></canvas></div>
</body></html>"""

LUM = """(c => { const m = /rgba?\\(([^)]+)\\)/.exec(c); if (!m) return null; const p = m[1].split(',').map(parseFloat); const a = p.length > 3 ? p[3] : 1; if (a < 0.5) return 1; return (0.2126*p[0] + 0.7152*p[1] + 0.0722*p[2]) / 255; })"""

def pixel(png, x, y):
    try:
        from PIL import Image
    except Exception:
        return None
    return list(Image.open(io.BytesIO(png)).convert("RGB").getpixel((x, y)))

async def inject(pg):
    await pg.add_script_tag(path=os.path.join(ROOT, "shared.js"))
    await pg.add_script_tag(path=os.path.join(ROOT, "content.js"))
    await pg.wait_for_timeout(1200)

async def main():
    out = {}
    async with async_playwright() as p:
        kwargs = {"headless": True}
        if CHROME:
            kwargs["executable_path"] = CHROME
        try:
            browser = await p.chromium.launch(**kwargs)
        except Exception:
            sys.exit(3)
        ctx = await browser.new_context()
        await ctx.add_init_script(MOCK)

        pg = await ctx.new_page()
        await pg.set_content(PAGE)
        await inject(pg)
        # Late changes on already-scanned elements.
        await pg.evaluate("""(() => {
          document.getElementById('alert').style.backgroundColor = 'rgb(253, 231, 231)';
          document.getElementById('email').disabled = true;
          const s = document.createElement('style');
          s.textContent = '#email:disabled { background: rgb(250, 250, 250); }';
          document.head.appendChild(s);
        })()""")
        await pg.wait_for_timeout(1200)
        out.update(await pg.evaluate("""(() => {
          const lum = """ + LUM + """;
          const cs = id => getComputedStyle(document.getElementById(id));
          const nav = cs('nav').color.match(/\\d+/g).map(Number);
          return {
            alertLate: { bgLum: lum(cs('alert').backgroundColor), textLum: lum(cs('alert').color) },
            disabledInput: { bgLum: lum(cs('email').backgroundColor) },
            blackButton: { outlined: cs('black').outlineStyle !== 'none' && parseFloat(cs('black').outlineWidth) > 0 },
            blueButton: { outlined: cs('blue').outlineStyle !== 'none' && parseFloat(cs('blue').outlineWidth) > 0 },
            navLink: { color: nav }
          };
        })()"""))
        # Turn off: globalEnabled false.
        await pg.evaluate("window.__store['nightWrider:meta'] = { globalEnabled: false }; window.__chg({'nightWrider:meta': {}}, 'sync')")
        await pg.wait_for_timeout(800)
        out["restored"] = await pg.evaluate("({ buttonOutline: document.getElementById('black').style.getPropertyValue('outline'), alertBg: document.getElementById('alert').style.getPropertyValue('background-color') })")

        sheets = {}
        for mode in ("dynamic", "filter"):
            sp = await ctx.new_page()
            await sp.route("https://docs.google.com/**", lambda route: route.fulfill(status=200, content_type="text/html", body=SHEETS))
            await sp.goto("https://docs.google.com/spreadsheets/d/fixture/edit")
            if mode == "dynamic":
                await sp.evaluate("window.__store['nightWrider:site:docs.google.com'] = { enabled: true, mode: 'dynamic' }")
            await inject(sp)
            sheets[mode + "CanvasFilter"] = await sp.evaluate("getComputedStyle(document.getElementById('grid')).filter")
            sheets[mode + "HtmlFilter"] = await sp.evaluate("getComputedStyle(document.documentElement).filter")
            await sp.close()
        out["sheets"] = sheets

        charcoal = {}
        for mode in ("dynamic", "filter"):
            cp = await ctx.new_page()
            await cp.set_content(CHARCOAL_PAGE)
            await cp.evaluate("m => window.__store['nightWrider:site:' + location.hostname] = { enabled: true, mode: m }", mode)
            await inject(cp)
            shot = await cp.screenshot()
            res = {
                "bodyBg": await cp.evaluate("getComputedStyle(document.body).backgroundColor"),
                "alertBg": await cp.evaluate("getComputedStyle(document.getElementById('alert')).backgroundColor"),
                "renderedBody": pixel(shot, 850, 500),
            }
            await cp.evaluate("scrollTo(0,1500)")
            res["fixedTopAfterScroll"] = await cp.evaluate("document.getElementById('fx').getBoundingClientRect().top")
            await cp.evaluate("window.__store['nightWrider:meta'] = { globalEnabled: false }; window.__chg({'nightWrider:meta': {}}, 'sync')")
            await cp.wait_for_timeout(800)
            res["offBody"] = pixel(await cp.screenshot(), 850, 500)
            res["svgCount"] = await cp.evaluate("document.querySelectorAll('svg').length")
            res["htmlFilter"] = await cp.evaluate("getComputedStyle(document.documentElement).filter")
            res["fixedTopWhileOn"] = None
            charcoal[mode] = res
            await cp.close()
        for mode in ("dynamic", "filter"):
            sp = await ctx.new_page()
            await sp.route("https://docs.google.com/**", lambda route: route.fulfill(status=200, content_type="text/html", body=SHEETS))
            await sp.goto("https://docs.google.com/spreadsheets/d/fixture/edit")
            if mode == "dynamic":
                await sp.evaluate("window.__store['nightWrider:site:docs.google.com'] = { enabled: true, mode: 'dynamic' }")
            await inject(sp)
            await sp.evaluate("(()=>{const c=document.getElementById('grid').getContext('2d');['#ffffff','#000000','#1155cc','#e1e1e1'].forEach((col,i)=>{c.fillStyle=col;c.fillRect(i*100,0,100,200)});})()")
            b = await sp.locator("#grid").screenshot()
            charcoal["sheets" + mode.capitalize()] = {
                "whiteCell": pixel(b, 50, 100), "blackText": pixel(b, 150, 100),
                "blueLink": pixel(b, 250, 100), "gridline": pixel(b, 350, 100),
                "htmlFilter": await sp.evaluate("getComputedStyle(document.documentElement).filter"),
                "svgCount": await sp.evaluate("document.querySelectorAll('svg').length"),
            }
            await sp.close()
        out["charcoal"] = charcoal
        await browser.close()
    print(json.dumps(out))

asyncio.run(main())
