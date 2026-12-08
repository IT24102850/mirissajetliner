// "Step Aboard" tour — visual QA and the static-fallback stills.
//   PW_PATH=<playwright dir> node tools/record-tour.mjs gallery [--base=http://localhost:3000] [--no-mobile] [--no-video] [--stills]
//
// Against a server of this repo's public/ (npm start → :3000):
//   tools/out/tour/d-XX-<id>.png   every stop at 1440×900   (pinned with ?p=, after the full build has loaded)
//   tools/out/tour/m-XX-<id>.png   every stop at 390×844
//   tools/out/tour/tour.webm       a scroll-through of the whole tour (≈60 s)
//   --stills  → public/images/tour/stop-XX.webp (chrome hidden; the "Deck by deck" fallback images)
// Checks (exit code 1 on failure):
//   - no console errors, page errors or 4xx/5xx; /models/jetliner.glb is never requested
//   - interior stops: perceptual mean luminance of the frame ≥ 0.18
//   - stops 8, 13, 17: while the camera moves through them, every visible leader line starts on its
//     dot and ends on its card's edge, in the same frame (no detached leaders)
import { createRequire } from 'node:module';
import { mkdirSync, renameSync, rmSync } from 'node:fs';
import { STOPS, tp } from '../public/js/world/tour/stops.js';
const require = createRequire(import.meta.url);
const pw = require(process.env.PW_PATH || 'playwright');
const sharp = require('sharp');

const arg = (k, d) => (process.argv.find((a) => a.startsWith(`--${k}=`)) || '').split('=').slice(1).join('=') || d;
const has = (k) => process.argv.includes(`--${k}`);
const target = process.argv.slice(2).find((a) => !a.startsWith('--')) || 'gallery';
if (target !== 'gallery') throw new Error(`only the gallery tour is recorded (got "${target}")`);
const base = arg('base', 'http://localhost:3000');
const out = 'tools/out/tour';
mkdirSync(out, { recursive: true });

const fails = [];
const pad = (n) => String(n).padStart(2, '0');
const CHROME = '#siteNav,.anchors,.book-bar,.skip-link,.load-bar,#cssLayer,#tourHud,.tour-skip,#tourPins,#tourPop,#tourMap,#tourLoading,.anchored,[class*="pieces__"]{visibility:hidden!important}';

const browser = await pw.chromium.launch({ headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
async function open(w, h, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, ...opts });
  const page = await ctx.newPage();
  page.setDefaultTimeout(120000);                 // a cold load of the full build on a slow GPU is ~1–2 min
  const tag = `[${w}×${h}]`;
  page.on('console', (m) => { if (m.type() === 'error') fails.push(`${tag} console: ${m.text().slice(0, 300)}`); });
  page.on('pageerror', (e) => fails.push(`${tag} pageerror: ${e.message}`));
  page.on('response', (r) => { if (r.status() >= 400) fails.push(`${tag} ${r.status()} ${r.url()}`); });
  page.on('request', (r) => { if (/\/models\/jetliner\.glb/.test(r.url())) fails.push(`${tag} old model requested: ${r.url()}`); });
  return { ctx, page };
}
// big WebGL frames read back slowly, and a shader compile can stall one: long timeout + one retry
const snap = (page, opts = {}) => page.screenshot({ timeout: 90000, ...opts }).catch(() => page.screenshot({ timeout: 90000, ...opts }));
async function pin(page, s, extra = '') {
  await page.goto(`${base}/gallery?p=${tp(s.t).toFixed(4)}${extra}`, { waitUntil: 'load' });
  await page.waitForFunction('window.__world?.ready && window.__tour?.full', null, { timeout: 90000 })
    .catch(() => fails.push(`${s.id}: the full build never loaded`));
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(2200);
}
// perceptual (cube root of relative luminance ≈ L*/100), so 0.18 is "dim", not linear light
async function luminance(buf) {
  const { data, info } = await sharp(buf).resize(160, 100, { fit: 'fill' }).raw().toBuffer({ resolveWithObject: true });
  const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  let sum = 0;
  for (let i = 0; i < data.length; i += info.channels) sum += 0.2126 * lin(data[i]) + 0.7152 * lin(data[i + 1]) + 0.0722 * lin(data[i + 2]);
  return Math.cbrt(sum / (data.length / info.channels));
}

// ---- desktop: every stop, luminance, stills
{ const { ctx, page } = await open(1440, 900);
  for (const s of STOPS) {
    await pin(page, s);
    const buf = await snap(page, { path: `${out}/d-${pad(s.n)}-${s.id}.png` });
    const lum = await luminance(buf);
    const st = await page.evaluate(() => window.__tour.stop);
    const dark = s.inside && lum < 0.18;
    if (dark) fails.push(`${s.id}: interior too dark (luminance ${lum.toFixed(3)} < 0.18)`);
    if (st !== s.id) fails.push(`${s.id}: the pinned page reports stop "${st}"`);
    console.log(`${pad(s.n)} ${s.id.padEnd(12)} lum ${lum.toFixed(3)}${s.inside ? ' (interior)' : ''}${dark ? '  ✗ dark' : ''}`);
    if (has('stills')) {
      await page.addStyleTag({ content: CHROME });
      await page.waitForTimeout(150);
      mkdirSync('public/images/tour', { recursive: true });
      await sharp(await snap(page)).resize(1200, 750).webp({ quality: 68 }).toFile(`public/images/tour/stop-${pad(s.n)}.webp`);
    }
  }

  // ---- leaders stay attached while the camera moves through stops 8, 13, 17
  for (const n of [8, 13, 17]) {
    const s = STOPS[n - 1];
    await pin(page, s, '&debug');
    const res = await page.evaluate(async ([a, b]) => {
      const { world } = window.__tour.dbg();
      const y0 = world.pToY(a), y1 = world.pToY(b);
      const worst = { d: 0, at: '' };
      let frames = 0, seen = 0;
      const t0 = performance.now(), dur = 2600;
      await new Promise((done) => {
        const tick = (now) => {
          const k = Math.min(1, (now - t0) / dur);
          scrollTo(0, y0 + (y1 - y0) * k);
          setTimeout(() => {                    // after the world has drawn this frame
            frames++;
            for (const card of document.querySelectorAll('.anchored[data-pc]')) {
              if (card.style.visibility === 'hidden' || +card.style.opacity < 0.2) continue;
              const id = card.dataset.pc;
              const path = document.querySelector(`.pieces__leader[data-pc="${id}"]`);
              const dot = document.querySelector(`.pieces__dot[data-pc="${id}"]`);
              if (!path || !path.getAttribute('d')) continue;
              const pts = path.getAttribute('d').match(/-?[\d.]+/g).map(Number);
              const [ex, ey] = pts.slice(-2);
              const r = card.getBoundingClientRect();
              const dx = Math.max(r.left - ex, 0, ex - r.right), dy = Math.max(r.top - ey, 0, ey - r.bottom);
              let d = Math.hypot(dx, dy);
              if (dot) d = Math.max(d, Math.hypot(+dot.getAttribute('cx') - pts[0], +dot.getAttribute('cy') - pts[1]));
              seen++;
              if (d > worst.d) { worst.d = d; worst.at = `"${card.textContent.trim().slice(0, 30)}" at ${(k * 100) | 0}%`; }
            }
            if (k < 1) requestAnimationFrame(tick); else done();
          }, 0);
        };
        requestAnimationFrame(tick);
      });
      return { frames, seen, worst };
    }, [tp(s.hold[0]), tp(s.hold[1])]);
    const ok = res.seen > 0 && res.worst.d <= 3;
    if (!ok) fails.push(`stop ${n} ${s.id}: leader detached by ${res.worst.d.toFixed(1)} px (${res.worst.at}; ${res.seen} samples)`);
    console.log(`leaders @${pad(n)} ${s.id.padEnd(12)} ${res.frames} frames, ${res.seen} samples, worst ${res.worst.d.toFixed(1)} px ${ok ? '✓' : '✗'}`);
    await snap(page, { path: `${out}/leaders-${pad(n)}-${s.id}.png` });
  }
  await ctx.close(); }

// ---- phone
if (!has('no-mobile')) { const { ctx, page } = await open(390, 844, { isMobile: true, hasTouch: true });
  for (const s of STOPS) { await pin(page, s); await snap(page, { path: `${out}/m-${pad(s.n)}-${s.id}.png` }); }
  console.log('phone: 20 stops');
  await ctx.close(); }

// ---- the scroll-through
if (!has('no-video')) {
  const dir = `${out}/vid`; rmSync(dir, { recursive: true, force: true });
  const { ctx, page } = await open(1440, 900, { recordVideo: { dir, size: { width: 1440, height: 900 } } });
  await page.goto(`${base}/gallery?debug`, { waitUntil: 'load' });
  await page.waitForFunction('window.__world?.ready && window.__tour?.full', null, { timeout: 90000 })
    .catch(() => fails.push('video: the full build never loaded'));
  await page.evaluate(async () => {
    const { world } = window.__tour.dbg();
    const y1 = world.pToY(0.665), t0 = performance.now(), dur = 60000;
    await new Promise((done) => {
      const tick = (now) => { const k = Math.min(1, (now - t0) / dur); scrollTo(0, y1 * k); if (k < 1) requestAnimationFrame(tick); else done(); };
      requestAnimationFrame(tick);
    });
  });
  await page.waitForTimeout(1500);
  const v = page.video(); await ctx.close(); renameSync(await v.path(), `${out}/tour.webm`);
  rmSync(dir, { recursive: true, force: true });
  console.log(`video: ${out}/tour.webm`);
}

await browser.close();
if (fails.length) { console.log(`\n✗ ${fails.length} problem(s):\n` + [...new Set(fails)].join('\n')); process.exitCode = 1; }
else console.log('\n✓ all checks passed');
