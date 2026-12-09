// Load pages in phone portrait, rotate to landscape, screenshot both.
//   PW_PATH=… node tools/qa/rotate.cjs [--base=…] [--out=tools/out/rotate] path@p …
const fs = require('fs');
const { chromium } = require(process.env.PW_PATH || 'playwright');
const args = process.argv.slice(2);
const opt = (k, d) => (args.find((a) => a.startsWith(`--${k}=`)) || '').split('=').slice(1).join('=') || d;
const base = opt('base', 'http://localhost:4173'), out = opt('out', 'tools/out/rotate');
fs.mkdirSync(out, { recursive: true });
(async () => {
  const b = await chromium.launch({ args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
  for (const spec of args.filter((a) => !a.startsWith('--'))) {
    const [path, p] = spec.split('@');
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => console.log('pageerror', e.message));
    await page.goto(base + path + (p ? `?p=${p}` : ''), { waitUntil: 'load' });
    await page.waitForFunction('!document.body.dataset.world || window.__world?.ready', null, { timeout: 60000 }).catch(() => {});
    await page.waitForTimeout(1500);
    const slug = (path.replace(/\//g, '') || 'home') + (p ? '-' + p : '');
    await page.setViewportSize({ width: 844, height: 390 });
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `${out}/${slug}-land.png` });
    await ctx.close();
  }
  await b.close();
})();
