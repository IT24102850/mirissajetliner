// Page-transition checks: native View Transitions and the JS fallback.
//   PW_PATH=… node tools/qa/transition.cjs [--base=http://localhost:4173] [--from=/styleguide] [--to=/]
const { chromium } = require(process.env.PW_PATH || 'playwright');
const args = process.argv.slice(2);
const opt = (k, d) => (args.find((a) => a.startsWith(`--${k}=`)) || '').split('=')[1] || d;
const base = opt('base', 'http://localhost:4173'), from = opt('from', '/styleguide'), to = opt('to', '/');

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
  let fail = 0;
  const ok = (c, msg) => { if (!c) fail++; console.log(`${c ? 'ok  ' : 'FAIL'} ${msg}`); };
  for (const mode of ['native', 'fallback']) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    if (mode === 'fallback') await ctx.addInitScript(() => { delete window.CSSViewTransitionRule; });
    const page = await ctx.newPage();
    const errors = [];
    let step = 'load';
    page.on('pageerror', (e) => errors.push(`[pageerror ${step} @ ${page.url().replace(base, '')}] ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(`[${step} @ ${page.url().replace(base, '')}] ${m.text()}`); });
    await page.goto(base + from, { waitUntil: 'load' });
    await page.waitForTimeout(600);
    // a link to the target page that is visible: the wordmark
    const link = page.locator(`a.wordmark[href="${to}"]`).first();
    const t0 = Date.now();
    await link.click();
    if (mode === 'fallback') {
      const leaving = await page.evaluate(() => document.documentElement.classList.contains('vt-leaving')).catch(() => true);
      ok(leaving, `${mode}: old page blurs + veils on click`);
    }
    step = 'forward';
    await page.waitForURL(base + to, { timeout: 3000, waitUntil: 'commit' });
    const navMs = Date.now() - t0;
    ok(navMs <= 650, `${mode}: navigation started after ${navMs} ms (≤ 500 ms + test overhead)`);
    const veil = await page.evaluate(() => ({ veil: document.documentElement.classList.contains('vt-veil'), colour: document.documentElement.style.getPropertyValue('--vt-color') }));
    ok(veil.veil && /^#/.test(veil.colour), `${mode}: arrives under the veil (${veil.colour || 'no colour'})`);
    await page.waitForFunction(() => !document.documentElement.classList.contains('vt-veil'), null, { timeout: 4000 }).then(() => ok(true, `${mode}: veil lifted`), () => ok(false, `${mode}: veil never lifted`));
    // back button: the previous page must not be stuck blurred/veiled
    step = 'back';
    await page.goBack({ waitUntil: 'load' });
    await page.waitForTimeout(400);
    const back = await page.evaluate(() => document.documentElement.className);
    ok(!/vt-leaving/.test(back), `${mode}: back button restores a clean page (${back.replace(/\s+/g, ' ')})`);
    // tel: and modifier clicks are not intercepted
    await page.waitForTimeout(800);
    step = 'tel';
    const telIntercepted = await page.evaluate(() => {
      const a = document.querySelector('a[href^="tel:"]');
      const ev = new MouseEvent('click', { bubbles: true, cancelable: true });
      a.addEventListener('click', (e) => e.preventDefault(), { once: true }); // keep the test page
      a.dispatchEvent(ev);
      return document.documentElement.classList.contains('vt-leaving');
    });
    ok(!telIntercepted, `${mode}: tel: links pass through`);
    const modIntercepted = await page.evaluate(() => {
      const a = document.querySelector('a.wordmark');
      let prevented = false;
      const ev = new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true });
      document.addEventListener('click', (e) => { prevented = e.defaultPrevented; e.preventDefault(); }, { once: true });
      a.dispatchEvent(ev);
      return prevented || document.documentElement.classList.contains('vt-leaving');
    });
    ok(!modIntercepted, `${mode}: ctrl-click passes through`);
    ok(!errors.length, `${mode}: no console errors ${errors.slice(0, 2).join(' | ')}`);
    await ctx.close();
  }
  await browser.close();
  process.exit(fail ? 1 : 0);
})();
