// Load pages in different browser modes and report render mode, readiness and console errors.
//   PW_PATH=<playwright dir> node tools/qa/modes.cjs [--base=http://localhost:4173] [--mode=default,reduce,savedata,nocdn,static] [/path ...]
// Exit code 1 if any page logs errors, or (outside ?static=1) fails to reach mode-world + __world.ready.
const { chromium } = require(process.env.PW_PATH || 'playwright');

const args = process.argv.slice(2);
const opt = (k, d) => (args.find((a) => a.startsWith(`--${k}=`)) || '').split('=')[1] || d;
const base = opt('base', 'http://localhost:4173');
const modes = opt('mode', 'default,reduce,savedata,nocdn').split(',');
const paths = args.filter((a) => !a.startsWith('--'));
const pages = paths.length ? paths : ['/'];
const CDN = /esm\.sh|jsdelivr|unpkg|cdnjs|skypack/;

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
  let bad = 0;
  for (const mode of modes) {
    for (const path of pages) {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: mode === 'reduce' ? 'reduce' : 'no-preference' });
      if (mode === 'savedata') await ctx.addInitScript(() => Object.defineProperty(navigator, 'connection', { value: { saveData: true, effectiveType: '4g', addEventListener() {} } }));
      const page = await ctx.newPage();
      const errors = [], cdnHits = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
      if (mode === 'nocdn') await page.route(CDN, (r) => { cdnHits.push(r.request().url()); r.abort(); });
      else page.on('request', (r) => { if (CDN.test(r.url())) cdnHits.push(r.url()); });
      const url = base + path + (mode === 'static' ? (path.includes('?') ? '&' : '?') + 'static=1' : '');
      await page.goto(url, { waitUntil: 'load' });
      await page.waitForFunction(() => window.__world?.ready || document.documentElement.classList.contains('mode-static'), null, { timeout: 15000 }).catch(() => {});
      await page.waitForTimeout(800);
      const r = await page.evaluate(() => ({
        cls: document.documentElement.className,
        world: window.__world ? { ready: window.__world.ready, tier: window.__world.tier } : null,
        h1: document.querySelectorAll('h1').length,
      }));
      const expectWorld = mode !== 'static' && r.world !== null;
      const fail = errors.length || (expectWorld && !(r.world.ready && /mode-world/.test(r.cls)));
      if (fail) bad++;
      console.log(`${fail ? 'FAIL' : 'ok  '} ${mode.padEnd(8)} ${path.padEnd(18)} ${r.cls.padEnd(44)} world=${JSON.stringify(r.world)} h1=${r.h1} cdn=${cdnHits.length} errors=${errors.length}${errors.length ? ' → ' + errors.slice(0, 3).join(' | ') : ''}`);
      await ctx.close();
    }
  }
  await browser.close();
  process.exit(bad ? 1 : 0);
})();
