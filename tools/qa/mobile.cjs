// Mobile layout audit: every public page at phone / tablet sizes.
//   PW_PATH=<playwright dir> node tools/qa/mobile.cjs [--base=http://localhost:4173] [--vp=360x780,390x844]
//     [--out=tools/out/mobile] [--shots=8] [--static] [/path ...]
// At several scroll positions per page it records:
//   - horizontal overflow (page scrolls sideways) and the elements sticking out of the viewport
//   - visible text under 12 px
//   - tap targets (links, buttons, inputs) smaller than 32 px on either side
//   - console / page errors
// plus a viewport screenshot per position (<out>/<page>-<w>-<i>.png) and, with a nav toggle, the
// open phone menu. Writes <out>/report.json; exit code 1 on overflow or errors.
const fs = require('fs');
const { chromium } = require(process.env.PW_PATH || 'playwright');
const args = process.argv.slice(2);
const opt = (k, d) => (args.find((a) => a.startsWith(`--${k}=`)) || '').split('=').slice(1).join('=') || d;
const base = opt('base', 'http://localhost:4173');
const out = opt('out', 'tools/out/mobile');
const SHOTS = +opt('shots', 8);
const VPS = opt('vp', '360x780,390x844').split(',').map((s) => s.split('x').map(Number));
const PAGES = args.filter((a) => !a.startsWith('--'));
const pages = PAGES.length ? PAGES : ['/', '/about-us', '/activities', '/blog', '/book-now', '/contact-us', '/gallery', '/out-activities', '/research', '/whale-watching'];
const q = args.includes('--static') ? '?static=1' : '';
fs.mkdirSync(out, { recursive: true });

function probe() {
  const vw = innerWidth, vh = innerHeight;
  const vis = (el) => {
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none' || +cs.opacity === 0) return false;
    for (let p = el; p; p = p.parentElement) { const c = getComputedStyle(p); if (+c.opacity === 0 || c.display === 'none') return false; }
    return true;
  };
  const name = (el) => {
    let s = el.tagName.toLowerCase();
    if (el.id) s += '#' + el.id;
    else if (el.classList.length) s += '.' + [...el.classList].slice(0, 2).join('.');
    const p = el.parentElement;
    if (p && !el.id) s = (p.id ? '#' + p.id : p.classList.length ? '.' + p.classList[0] : p.tagName.toLowerCase()) + ' > ' + s;
    return s;
  };
  // clipped by an overflow:hidden/clip ancestor that itself fits the viewport?
  const clipped = (el, r) => {
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const c = getComputedStyle(p);
      if (/hidden|clip|auto|scroll/.test(c.overflowX)) { const pr = p.getBoundingClientRect(); if (pr.right <= vw + 1 && pr.left >= -1) return true; }
    }
    return false;
  };
  const sticking = [], small = [], taps = [];
  for (const el of document.body.querySelectorAll('*')) {
    if (/^(SCRIPT|STYLE|svg|path|CANVAS|BR|TEMPLATE)$/i.test(el.tagName)) continue;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    if (r.bottom < 0 || r.top > vh) continue;
    if ((r.right > vw + 1 || r.left < -1) && !clipped(el, r) && vis(el)) {
      const cs = getComputedStyle(el);
      if (cs.position !== 'fixed' || (r.left < vw && r.right > 0))
        sticking.push(`${name(el)} [${Math.round(r.left)}…${Math.round(r.right)}]`);
    }
    const hasText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim().length > 1);
    if (hasText && r.left < vw && r.right > 0 && vis(el)) {
      const fs = parseFloat(getComputedStyle(el).fontSize);
      if (fs < 12) small.push(`${name(el)} ${fs}px "${el.textContent.trim().slice(0, 24)}"`);
    }
    if (el.matches('a[href],button,input:not([type=hidden]),select,textarea,[role=button],summary') && r.left < vw && r.right > 0 && vis(el)) {
      if (getComputedStyle(el).pointerEvents === 'none') continue;
      // inline links inside running text are exempt (WCAG 2.5.8)
      if (el.tagName === 'A' && getComputedStyle(el).display === 'inline' && el.parentElement && /^(P|LI|SPAN|DD|TD)$/.test(el.parentElement.tagName) && el.parentElement.textContent.trim().length > el.textContent.trim().length + 8) continue;
      if (r.width < 32 || r.height < 32) taps.push(`${name(el)} ${Math.round(r.width)}×${Math.round(r.height)} "${(el.getAttribute('aria-label') || el.textContent || el.value || '').trim().slice(0, 20)}"`);
    }
  }
  return { sw: document.documentElement.scrollWidth, bw: document.body.scrollWidth, vw, sticking, small, taps };
}

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const report = {};
  let bad = 0;
  for (const [w, h] of VPS) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, isMobile: w < 800, hasTouch: true });
    for (const path of pages) {
      const page = await ctx.newPage();
      page.setDefaultTimeout(90000);
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)); });
      page.on('response', (r) => { if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`); });
      const slug = (path.replace(/\//g, '') || 'home') + (q ? '-static' : '');
      await page.goto(base + path + q, { waitUntil: 'load' });
      await page.waitForFunction('!document.body.dataset.world || window.__world?.ready || document.documentElement.classList.contains("mode-static")', null, { timeout: 60000 }).catch(() => errors.push('world never ready'));
      await page.waitForTimeout(1500);
      const H = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
      const n = Math.max(1, Math.min(SHOTS, Math.ceil(H / h) + 1));
      const agg = { overflow: 0, sticking: new Set(), small: new Set(), taps: new Set() };
      for (let i = 0; i < n; i++) {
        const y = n === 1 ? 0 : Math.round((H * i) / (n - 1));
        await page.evaluate((y) => scrollTo(0, y), y);
        await page.waitForTimeout(900);
        const r = await page.evaluate(probe);
        if (r.sw > r.vw + 1) agg.overflow = Math.max(agg.overflow, r.sw - r.vw);
        r.sticking.forEach((s) => agg.sticking.add(s.replace(/\[.*\]/, '').trim() + ' ' + s.match(/\[.*\]/)[0]));
        r.small.forEach((s) => agg.small.add(s));
        r.taps.forEach((s) => agg.taps.add(s));
        await page.screenshot({ path: `${out}/${slug}-${w}-${i}.png` }).catch(() => {});
      }
      // phone menu
      const toggle = await page.$('.nav-toggle, .nav__toggle, [aria-controls][aria-expanded], .hamburger, #navToggle');
      if (toggle && (await toggle.isVisible())) {
        await page.evaluate(() => scrollTo(0, 0));
        await toggle.click().catch(() => {});
        await page.waitForTimeout(700);
        await page.screenshot({ path: `${out}/${slug}-${w}-menu.png` }).catch(() => {});
        await page.keyboard.press('Escape');
      }
      const res = { overflow: agg.overflow, sticking: [...agg.sticking].slice(0, 25), small: [...agg.small].slice(0, 25), taps: [...agg.taps].slice(0, 40), errors: [...new Set(errors)] };
      report[`${slug}@${w}`] = res;
      if (res.overflow || res.errors.length) bad++;
      console.log(`${(slug + '@' + w).padEnd(24)} overflow ${res.overflow}px  sticking ${res.sticking.length}  small ${res.small.length}  taps ${res.taps.length}  errors ${res.errors.length}`);
      await page.close();
    }
    await ctx.close();
  }
  fs.writeFileSync(`${out}/report.json`, JSON.stringify(report, null, 1));
  await browser.close();
  process.exitCode = bad ? 1 : 0;
})();
