// /gallery "Step Aboard" tour — visual QA.
//   PW_PATH=<playwright dir> node tools/record-tour.mjs [--base=http://localhost:3000] [--mobile] [--video]
// Screenshots every tour stop (via the kit's ?p= pin) to tools/out/tour-*.png.
// --mobile adds a 390×844 pass; --video records a 20 s scroll-through to tools/out/tour.webm.
// Console/page errors are printed and make the exit code 1. Run it from the repo root
// against a server of this worktree (e.g. `npm start`, then --base=http://localhost:3000).
import { createRequire } from 'node:module';
import { mkdirSync, renameSync } from 'node:fs';
const require = createRequire(import.meta.url);
const pw = require(process.env.PW_PATH || 'playwright');
const arg = (k, d) => (process.argv.find((a) => a.startsWith(`--${k}=`)) || '').split('=').slice(1).join('=') || d;
const has = (k) => process.argv.includes(`--${k}`);
const base = arg('base', 'http://localhost:3000');
const out = 'tools/out';
mkdirSync(out, { recursive: true });

// the 9 stop progresses, matching KEYS in js/world/pages/gallery.js
const STOPS = [0, 0.114, 0.25, 0.364, 0.477, 0.614, 0.75, 0.886, 1.0];
const NAMES = ['arrival', 'hull', 'bow', 'foredeck', 'stairs', 'upper-deck', 'guest-view', 'upper-helm', 'mast'];
const errors = [];

const browser = await pw.chromium.launch({ headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
async function open(w, h, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, ...opts });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`[${w}] ${m.text().slice(0, 300)}`); });
  page.on('pageerror', (e) => errors.push(`[${w}] pageerror ${e.message}`));
  return { ctx, page };
}
async function shot(page, p, file, settle = 1600) {
  await page.goto(`${base}/gallery?p=${p}`, { waitUntil: 'load' });
  await page.waitForFunction('window.__world && window.__world.ready', { timeout: 15000 }).catch(() => {});
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(settle);
  await page.screenshot({ path: file });
}

{ const { ctx, page } = await open(1440, 900);
  for (let i = 0; i < STOPS.length; i++) await shot(page, STOPS[i], `${out}/tour-d-${i + 1}-${NAMES[i]}.png`);
  await ctx.close(); }

if (has('mobile')) { const { ctx, page } = await open(390, 844, { isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  for (let i = 0; i < STOPS.length; i++) await shot(page, STOPS[i], `${out}/tour-m-${i + 1}-${NAMES[i]}.png`);
  await ctx.close(); }

if (has('video')) { const { ctx, page } = await open(1440, 900, { recordVideo: { dir: `${out}/vid`, size: { width: 1440, height: 900 } } });
  await page.goto(`${base}/gallery?tour=20`, { waitUntil: 'load' });
  await page.waitForFunction('window.__world && window.__world.tourDone', { timeout: 45000 }).catch(() => {});
  await page.waitForTimeout(500);
  const v = page.video(); await ctx.close(); renameSync(await v.path(), `${out}/tour.webm`); }

await browser.close();
if (errors.length) { console.log([...new Set(errors)].join('\n')); process.exitCode = 1; } else console.log('no console errors');
