// Screenshot a world page pinned at scroll positions (?p=).
//   PW_PATH=… node tools/qa/pins.cjs <path> <p1,p2,…> [--vp=360x780] [--base=…] [--out=tools/out/pins]
const fs = require('fs');
const { chromium } = require(process.env.PW_PATH || 'playwright');
const args = process.argv.slice(2);
const opt = (k, d) => (args.find((a) => a.startsWith(`--${k}=`)) || '').split('=').slice(1).join('=') || d;
const [path, list] = args.filter((a) => !a.startsWith('--'));
const base = opt('base', 'http://localhost:4173'), out = opt('out', 'tools/out/pins');
const [w, h] = opt('vp', '360x780').split('x').map(Number);
fs.mkdirSync(out, { recursive: true });
(async () => {
  const b = await chromium.launch({ args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const ctx = await b.newContext({ viewport: { width: w, height: h }, isMobile: w < 800, hasTouch: true });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  const slug = path.replace(/\//g, '') || 'home';
  for (const p of list.split(',')) {
    await page.goto(`${base}${path}?p=${p}`, { waitUntil: 'load' });
    await page.waitForFunction('window.__world?.ready', null, { timeout: 60000 }).catch(() => console.log('not ready', p));
    await page.waitForTimeout(1800);
    await page.screenshot({ path: `${out}/${slug}-${w}-${p}.png` });
  }
  await b.close();
})();
