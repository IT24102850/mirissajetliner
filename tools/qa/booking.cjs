// QA 5 — /book-now booking must keep working.
//   PW_PATH=<playwright dir> node tools/qa/booking.cjs [--base=http://localhost:4173]
// Checks: three WhatsApp forms behind one toggle switch (shared seats, snorkeling &
// diving, private speed boat), validation, totals, WhatsApp links, no third-party
// booking requests, ?activity / ?tour / ?charter deep links, arrow keys on the
// switch, render pause on field focus, phone Book bar, slow phone (4× CPU, slow net).
const { chromium } = require(process.env.PW_PATH || 'playwright');
const args = process.argv.slice(2);
const base = (args.find((a) => a.startsWith('--base=')) || '--base=http://localhost:4173').slice(7);
const results = [];
const check = (name, ok, info = '') => { results.push(ok); console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${info ? ' — ' + info : ''}`); };
const PANES = ['paneShared', 'paneTours', 'panePrivate'];
const openPane = (page) => page.evaluate((ids) => ids.find((id) => !document.getElementById(id).hidden), PANES);
const waText = async (page, sel) => decodeURIComponent((await page.getAttribute(sel, 'href')).split('text=')[1] || '');

async function open(browser, path, { phone = false, slow = false } = {}) {
  const ctx = await browser.newContext(phone
    ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true }
    : { viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const errors = [], thirdParty = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('request', (r) => { if (/se-3090|onrender|unify/i.test(r.url())) thirdParty.push(r.url()); });
  if (slow) {
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 });
  }
  await page.goto(base + path, { waitUntil: 'domcontentloaded' });
  return { ctx, page, errors, thirdParty };
}

async function seatsForm(page, label) {
  check(`${label}: shared seats form open by default`, (await openPane(page)) === 'paneShared');
  await page.click('#previewBtn');
  check(`${label}: empty submit shows #formError`, await page.isVisible('#formError'));
  await page.fill('#tourDate', '2027-01-15'); await page.fill('#fullName', 'QA Test'); await page.fill('#phone', '+94770000000');
  await page.selectOption('#adultCount', '2'); await page.selectOption('#childCount', '1'); await page.selectOption('#infantCount', '1');
  await page.click('#previewBtn');
  const s = await page.evaluate(() => ({ active: document.getElementById('bookingSummary').classList.contains('active'), total: document.getElementById('sTotal').textContent, err: getComputedStyle(document.getElementById('formError')).display }));
  check(`${label}: seats summary + total`, s.active && /^LKR 27,500/.test(s.total) && s.err === 'none', s.total);
  const wa = await waText(page, '#whatsappBtn');
  check(`${label}: seats WhatsApp message`, /^Whale Watching Booking/.test(wa) && /Infants \(free\): 1/.test(wa) && /QA Test/.test(wa), wa.split('\n')[0]);
}

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });

  // 1. 3D mode, desktop
  {
    const { ctx, page, errors, thirdParty } = await open(browser, '/book-now');
    await page.waitForLoadState('load');
    await seatsForm(page, '3D desktop');
    check('no booking iframe on the page', (await page.locator('#booking-form iframe').count()) === 0);
    check('one h1', (await page.locator('h1').count()) === 1);
    check('call + WhatsApp links', (await page.locator('a[href="tel:+94777728439"]').count()) >= 2 && (await page.locator('a[href^="https://wa.me/94777728439"]').count()) >= 3);
    const ld = await page.evaluate(() => JSON.parse(document.querySelector('script[type="application/ld+json"]').textContent)['@graph'].filter((n) => n['@type'] === 'TouristTrip').length);
    check('TouristTrip JSON-LD', ld === 5, `${ld} trips`);

    // toggle switch: click, arrow keys, roving tab stop
    await page.click('#tabTours');
    check('switch: click opens Snorkeling & diving', (await openPane(page)) === 'paneTours');
    await page.focus('#tabTours'); await page.keyboard.press('ArrowRight');
    const k = await page.evaluate(() => ({ focus: document.activeElement.id, tab: document.getElementById('tabPrivate').tabIndex }));
    check('switch: ArrowRight moves to Private speed boat', (await openPane(page)) === 'panePrivate' && k.focus === 'tabPrivate' && k.tab === 0, JSON.stringify(k));

    // snorkeling & diving form + its own toggle
    await page.click('#tabTours');
    await page.click('label[for="tTourScuba"]');
    const sc = await page.evaluate(() => ({ kids: document.getElementById('tChildrenWrap').hidden, label: document.getElementById('tAdultsLabel').textContent }));
    check('tour toggle: Scuba hides children, relabels adults', sc.kids && sc.label === 'Divers (12+)', JSON.stringify(sc));
    await page.fill('#tDate', '2027-01-15'); await page.fill('#tName', 'QA Test'); await page.fill('#tPhone', '+94770000000');
    await page.click('#tPreviewBtn');
    check('scuba: price confirmed on WhatsApp', (await page.textContent('#tsTotal')) === 'Confirmed on WhatsApp' && /^Scuba Diving Booking/.test(await waText(page, '#tWhatsappBtn')));
    await page.click('label[for="tTourSnorkel"]');
    await page.selectOption('#tAdults', '2'); await page.selectOption('#tChildren', '1');
    await page.click('#tPreviewBtn');
    const st = await page.textContent('#tsTotal');
    check('snorkeling: total $62.50', /^\$62\.50/.test(st), st);

    // render pause while a field has focus
    await page.waitForFunction(() => window.__world && window.__world.ready, null, { timeout: 15000 });
    await page.click('#tabPrivate');
    await page.focus('#cName');
    const f0 = await page.evaluate(() => window.__world.frames); await page.waitForTimeout(800);
    const f1 = await page.evaluate(() => window.__world.frames);
    await page.focus('#tabShared');
    const resume = await page.evaluate(async (f1) => {
      const t0 = performance.now();
      while (performance.now() - t0 < 3000) {
        await new Promise((r) => setTimeout(r, 100));
        if (window.__world.frames - f1 > 5) return Math.round(performance.now() - t0);
      }
      return null;
    }, f1);
    check('3D pauses while a field has focus, resumes after', f1 - f0 <= 1 && resume !== null && resume < 1000, `focused +${f1 - f0} frames; resumed after ${resume} ms`);
    const fps = await page.evaluate(async () => { const a = window.__world.frames; await new Promise((r) => setTimeout(r, 2000)); return (window.__world.frames - a) / 2; });
    check('background capped at 30 fps', fps <= 32, `${fps.toFixed(1)} fps`);
    check('no third-party booking requests', thirdParty.length === 0, thirdParty.slice(0, 2).join(', '));
    check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
    await ctx.close();
  }

  // 2. ?static=1
  {
    const { ctx, page, errors } = await open(browser, '/book-now?static=1');
    await page.waitForLoadState('load');
    check('static: mode-static', await page.evaluate(() => document.documentElement.classList.contains('mode-static')));
    await seatsForm(page, 'static');
    check('static: no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
    await ctx.close();
  }

  // 3. deep links
  for (const [q, pane, extra] of [
    ['?activity=Whale%20Watching', 'paneShared'],
    ['?activity=Snorkeling', 'paneTours', () => document.getElementById('tTourSnorkel').checked],
    ['?tour=scuba', 'paneTours', () => document.getElementById('tTourScuba').checked],
    ['?charter=fishing', 'panePrivate', () => document.getElementById('cType').value === 'fishing' && document.getElementById('cGuests').options.length === 10],
    ['?charter=coastal', 'panePrivate', () => document.getElementById('cType').value === 'coastal']
  ]) {
    const { ctx, page } = await open(browser, '/book-now' + q + '#booking-form');
    await page.waitForLoadState('load');
    const p = await openPane(page);
    const ok = p === pane && (!extra || await page.evaluate(extra));
    check(`${q} opens ${pane}`, ok, p);
    await ctx.close();
  }
  {
    const { ctx, page } = await open(browser, '/book-now');
    await page.waitForLoadState('load');
    await page.click('#private-charters a[data-charter="whale"]');
    await page.waitForTimeout(1200);
    const r = await page.evaluate(() => ({ type: document.getElementById('cType').value, top: Math.round(document.getElementById('booking-form').getBoundingClientRect().top), tab: document.getElementById('tabPrivate').tabIndex }));
    check('"Request this boat" switches to the charter form and scrolls to it', (await openPane(page)) === 'panePrivate' && r.type === 'whale' && Math.abs(r.top) < 140 && r.tab === 0, JSON.stringify(r));
    await page.click('#cPreviewBtn');
    check('charter: validation message', await page.isVisible('#charterError'));
    await page.click('#other-tours a[data-tour="snorkel"]');
    await page.waitForTimeout(800);
    check('Snorkeling "Book Now" opens the Snorkeling & diving form', (await openPane(page)) === 'paneTours');
    await ctx.close();
  }

  // 4. slow phone: 4× CPU, ~1.6 Mbps, 150 ms RTT
  {
    const { ctx, page, errors } = await open(browser, '/book-now', { phone: true, slow: true });
    await page.waitForLoadState('load', { timeout: 60000 });
    check('phone: sticky Book bar visible', await page.isVisible('#bookBar'));
    const fits = await page.evaluate(() => { const el = document.querySelector('.booking-switch'); return el.scrollWidth <= el.clientWidth + 1; });
    check('phone: toggle switch fits the width', fits);
    await page.tap('#bookBar .btn-amber');
    await page.waitForTimeout(1500);
    const r = await page.evaluate(() => ({ top: Math.round(document.getElementById('booking-form').getBoundingClientRect().top), away: document.getElementById('bookBar').classList.contains('is-away') }));
    check('phone: Book bar jumps to the form and steps aside', Math.abs(r.top) < 140 && r.away, JSON.stringify(r));
    check('slow phone: no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
    await ctx.close();
  }

  await browser.close();
  const bad = results.filter((x) => !x).length;
  console.log(`\n${results.length - bad}/${results.length} passed`);
  process.exit(bad ? 1 : 0);
})();
