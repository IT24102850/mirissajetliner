// /blog visual QA.
//   PW_PATH=<playwright dir> node tools/blog-frames.mjs [--base=http://localhost:4173] [--shots] [--mobile] [--video]
//   --shots   1280×720 stills at the reference-video times (0.3 … 9.6 s ↔ scroll 3 % … 96 %)
//   --mobile  390×844: hero, one carousel row, the Book section
//   --video   10 s top→bottom scroll recorded to tools/out/blog.webm
// Output: tools/out/blog-*.png. Console errors are printed and make the exit code 1.
import { createRequire } from 'node:module';
import { mkdirSync, renameSync } from 'node:fs';
const require = createRequire(import.meta.url);
const pw = require(process.env.PW_PATH || 'playwright');
const arg = (k, d) => (process.argv.find((a) => a.startsWith(`--${k}=`)) || '').split('=').slice(1).join('=') || d;
const has = (k) => process.argv.includes(`--${k}`);
const base = arg('base', 'http://localhost:4173');
const out = 'tools/out';
mkdirSync(out, { recursive: true });
const TIMES = [0.3, 1.2, 2.0, 3.0, 4.2, 5.5, 6.8, 8.0, 9.6];
const errors = [];

const browser = await pw.chromium.launch({ headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
async function open(w, h, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, ...opts });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`[${w}] ${m.text().slice(0, 300)}`); });
  page.on('pageerror', (e) => errors.push(`[${w}] pageerror ${e.message}`));
  await page.goto(`${base}/blog${arg('q', '')}`, { waitUntil: 'load' });
  await page.waitForFunction('window.__blog && window.__blog.ready');
  await page.evaluate(() => document.fonts.ready);
  return { ctx, page };
}
// jump without smoothing, let entrances finish
async function at(page, frac, settle = 1300) {
  await page.evaluate((f) => {
    const y = f * (document.documentElement.scrollHeight - innerHeight);
    if (window.__blog.lenis) window.__blog.lenis.scrollTo(y, { immediate: true }); else scrollTo(0, y);
  }, frac);
  await page.waitForTimeout(settle);
}

if (has('shots') || !(has('mobile') || has('video'))) {
  const { ctx, page } = await open(1280, 720);
  for (const t of TIMES) {
    await at(page, t / 10);
    await page.screenshot({ path: `${out}/blog-t${t.toFixed(1)}.png` });
  }
  await at(page, 0, 300);
  await page.screenshot({ path: `${out}/blog-full.png`, fullPage: true });
  await ctx.close();
}

if (has('mobile')) {
  const { ctx, page } = await open(390, 844, { isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await page.screenshot({ path: `${out}/blog-m-hero.png` });
  await page.evaluate(() => document.querySelector('#sperm-whale').scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(1300);
  await page.screenshot({ path: `${out}/blog-m-row.png` });
  await page.evaluate(() => document.querySelector('#book-your-adventure').scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(1300);
  await page.screenshot({ path: `${out}/blog-m-book.png` });
  await ctx.close();
}

if (has('video')) {
  const { ctx, page } = await open(1280, 720, { recordVideo: { dir: `${out}/vid`, size: { width: 1280, height: 720 } } });
  await page.evaluate(() => new Promise((done) => {
    const max = document.documentElement.scrollHeight - innerHeight, t0 = performance.now();
    const step = (now) => {
      const k = Math.min(1, (now - t0) / 10000);
      scrollTo(0, k * max);
      if (k < 1) requestAnimationFrame(step); else done();
    };
    requestAnimationFrame(step);
  }));
  await page.waitForTimeout(500);
  const v = page.video();
  await ctx.close();
  renameSync(await v.path(), `${out}/blog.webm`);
}

await browser.close();
if (errors.length) { console.log([...new Set(errors)].join('\n')); process.exitCode = 1; }
else console.log('no console errors');
