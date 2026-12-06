// node shots.js <outPrefix> <w> <h> <delayMs> p1 p2 ...
const pw = require(process.env.PW_PATH);
(async () => {
  const [prefix, w, h, delay, ...ps] = process.argv.slice(2);
  const browser = await pw.chromium.launch({ headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
  for (const p of ps) {
    const page = await browser.newPage({ viewport: { width: +w, height: +h }, deviceScaleFactor: 1 });
    const logs = [];
    page.on('console', (m) => { if (m.type() !== 'log' || /cinema/.test(m.text())) logs.push(`[${m.type()}] ${m.text().slice(0, 400)}`); });
    page.on('pageerror', (e) => logs.push(`[pageerror] ${e.stack}`));
    await page.goto(`http://localhost:4173/?p=${p}`, { waitUntil: 'load', timeout: 90000 });
    try { await page.waitForFunction('window.__world && window.__world.ready && window.__world.loaded', null, { timeout: 90000, polling: 250 }); } catch (e) { logs.push('[timeout waiting for ready/loaded] ' + await page.evaluate('JSON.stringify(window.__world)')); }
    await page.waitForTimeout(+delay);
    const fps = await page.evaluate(() => new Promise((r) => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < 1000) requestAnimationFrame(f); else r(n); }; requestAnimationFrame(f); }));
    await page.screenshot({ path: `${prefix}-p${p}.png` });
    console.log(`p=${p} fps~${fps}\n` + [...new Set(logs)].slice(0, 25).join('\n'));
    await page.close();
  }
  await browser.close();
})();
