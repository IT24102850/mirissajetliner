// Page tour for review: viewport screenshots every screen-height down the page, plus a
// recorded scroll-through video (webm). Template B pages (normal scrolling).
//   PW_PATH=… node tools/qa/tour.cjs <outDir> [--path=/book-now] [--w=1440 --h=900] [--mobile] [--secs=40] [--novideo]
const fs = require('fs');
const path = require('path');
const { chromium } = require(process.env.PW_PATH || 'playwright');
const args = process.argv.slice(2);
const opt = (k, d) => (args.find((a) => a.startsWith(`--${k}=`)) || '').split('=').slice(1).join('=') || d;
const out = args.find((a) => !a.startsWith('--'));
const base = opt('base', 'http://localhost:4173'), route = opt('path', '/book-now');
const w = +opt('w', 1440), h = +opt('h', 900), mobile = args.includes('--mobile'), secs = +opt('secs', 40);
fs.mkdirSync(out, { recursive: true });

const ctxOpts = (extra = {}) => ({ viewport: { width: w, height: h }, ...(mobile ? { deviceScaleFactor: 2, isMobile: true, hasTouch: true } : {}), ...extra });
const settle = (page) => page.waitForFunction(() => document.documentElement.classList.contains('mode-static') || (window.__world && window.__world.loaded), null, { timeout: 30000 }).catch(() => {});

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });

  // ---- screenshots ----
  {
    const ctx = await browser.newContext(ctxOpts());
    const page = await ctx.newPage();
    await page.goto(base + route, { waitUntil: 'load' });
    await settle(page); await page.waitForTimeout(2500);
    const total = await page.evaluate(() => document.documentElement.scrollHeight);
    const files = [];
    for (let y = 0, i = 0; ; y += h, i++) {
      const top = Math.min(y, total - h);
      await page.evaluate((t) => scrollTo(0, t), top);
      await page.waitForTimeout(1800);   // scrub + reveal settle
      const f = path.join(out, `shot-${String(i).padStart(2, '0')}.png`);
      await page.screenshot({ path: f });
      files.push(f);
      if (top >= total - h) break;
    }
    fs.writeFileSync(path.join(out, 'shots.json'), JSON.stringify(files));
    console.log(`${files.length} screenshots, page ${total}px`);
    await ctx.close();
  }

  // ---- video ----
  if (!args.includes('--novideo')) {
    const ctx = await browser.newContext(ctxOpts({ recordVideo: { dir: out, size: { width: Math.min(w, 1280), height: Math.round(h * Math.min(w, 1280) / w) } } }));
    const page = await ctx.newPage();
    await page.goto(base + route, { waitUntil: 'load' });
    await settle(page); await page.waitForTimeout(2000);
    await page.evaluate((ms) => new Promise((done) => {
      const total = document.documentElement.scrollHeight - innerHeight;
      const t0 = performance.now();
      const ease = (k) => k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      (function step(now) {
        const k = Math.min(1, (now - t0) / ms);
        scrollTo(0, ease(k) * total);
        if (k < 1) requestAnimationFrame(step); else setTimeout(done, 1500);
      })(t0);
    }), secs * 1000);
    const v = page.video();
    await ctx.close();
    const dest = path.join(out, `tour-${mobile ? 'mobile' : 'desktop'}.webm`);
    fs.renameSync(await v.path(), dest);
    console.log('video', dest);
  }
  await browser.close();
})();
