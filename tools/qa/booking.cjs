// QA 5 — /book-now booking must keep working.
//   PW_PATH=<playwright dir> node tools/qa/booking.cjs [--base=http://localhost:4173]
// Checks: widget mounts (live Unify) in 3D and ?static=1, iframe height follows
// postMessage, fallback appears when embed.js is blocked and builds the WhatsApp
// link, validation, ?charter / ?activity deep links, no blur/transform above the
// iframe, render pause on field focus, phone Book bar, slow phone (4× CPU, slow net).
const { chromium } = require(process.env.PW_PATH || 'playwright');
const args = process.argv.slice(2);
const base = (args.find((a) => a.startsWith('--base=')) || '--base=http://localhost:4173').slice(7);
const results = [];
const check = (name, ok, info = '') => { results.push(ok); console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${info ? ' — ' + info : ''}`); };

async function open(browser, path, { phone = false, block = false, slow = false } = {}) {
  const ctx = await browser.newContext(phone
    ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true }
    : { viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/se-3090|onrender|ERR_FAILED|blocked/i.test(m.text())) errors.push(m.text()); });
  if (block) await page.route(/se-3090-se-002\.vercel\.app\/embed\.js/, (r) => r.abort());
  if (slow) {
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 });
  }
  await page.addInitScript(() => {
    window.__msgs = [];
    addEventListener('message', (e) => { const d = e.data || {}; if (d.source === 'unify-booking') window.__msgs.push({ type: d.type, height: d.height, origin: e.origin }); });
  });
  const t0 = Date.now();
  await page.goto(base + path, { waitUntil: 'domcontentloaded' });
  return { ctx, page, errors, t0 };
}

async function widgetMounts(page, t0, label) {
  const ok = await page.waitForFunction(() => !!document.querySelector('#unifyWidget iframe'), null, { timeout: 30000 }).then(() => true).catch(() => false);
  check(`${label}: widget iframe mounts`, ok, ok ? `${Date.now() - t0} ms` : 'no iframe in 30 s');
  if (!ok) return;
  // 1) does the deployed widget report its own height? (known widget bug: it doesn't)
  const real = await page.waitForFunction(() => window.__msgs.some((m) => m.type === 'unify-booking:height'), null, { timeout: 15000 }).then(() => true).catch(() => false);
  console.log(`${real ? 'ok  ' : 'WARN'} ${label}: widget posts its own height — ${real ? 'yes' : 'no (Unify widget bug; stopgap in use)'}`);
  // 2) not clipped: the iframe is at least as tall as the form inside it
  const frame = page.frames().find((f) => /se-3090-se-002/.test(f.url()));
  await page.waitForTimeout(1500);
  const fit = await page.evaluate(() => document.querySelector('#unifyWidget iframe').getBoundingClientRect().height);
  const content = await frame.evaluate(() => document.documentElement.scrollHeight).catch(() => 0);
  check(`${label}: form not clipped`, fit + 2 >= content, `iframe ${Math.round(fit)}px, form ${content}px`);
  // 3) host contract: a height message from the widget frame resizes the iframe and clears the note
  await frame.evaluate(() => parent.postMessage({ source: 'unify-booking', type: 'unify-booking:height', height: 1234 }, '*'));
  await page.waitForTimeout(600);
  const info = await page.evaluate(() => ({ h: document.querySelector('#unifyWidget iframe').getBoundingClientRect().height, note: document.getElementById('unifyLoading').hidden, fallback: !document.getElementById('bookingFallback').hidden }));
  check(`${label}: iframe resizes from message events`, Math.abs(info.h - 1242) < 2, `posted 1234 → iframe ${Math.round(info.h)}px`);
  check(`${label}: loading note hidden, fallback stays hidden`, info.note && !info.fallback);
}

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });

  // 1. 3D mode, desktop
  {
    const { ctx, page, errors, t0 } = await open(browser, '/book-now');
    await widgetMounts(page, t0, '3D desktop');
    // nothing above the iframe may blur or transform it
    const bad = await page.evaluate(() => {
      const out = [];
      for (let el = document.querySelector('#unifyWidget iframe'); el && el !== document.documentElement; el = el.parentElement) {
        const cs = getComputedStyle(el);
        if (cs.transform !== 'none' || (cs.backdropFilter && cs.backdropFilter !== 'none') || (cs.webkitBackdropFilter && cs.webkitBackdropFilter !== 'none') || cs.filter !== 'none') out.push(el.id || el.className || el.tagName);
      }
      const bg = getComputedStyle(document.getElementById('unifyWidget')).backgroundColor;
      return { out, bg };
    });
    check('iframe ancestors: no transform / filter / backdrop-filter', bad.out.length === 0, bad.out.join(', ') || 'clean');
    check('widget container is solid rgba(8,27,41,.92)', bad.bg === 'rgba(8, 27, 41, 0.92)', bad.bg);
    check('one h1', (await page.locator('h1').count()) === 1);
    check('call + WhatsApp links', (await page.locator('a[href="tel:+94777728439"]').count()) >= 2 && (await page.locator('a[href^="https://wa.me/94777728439"]').count()) >= 3);
    const ld = await page.evaluate(() => JSON.parse(document.querySelector('script[type="application/ld+json"]').textContent)['@graph'].filter((n) => n['@type'] === 'TouristTrip').length);
    check('TouristTrip JSON-LD', ld === 5, `${ld} trips`);
    // render pause while a field has focus (the charter form lives on this page)
    await page.waitForFunction(() => window.__world && window.__world.ready, null, { timeout: 15000 });
    await page.click('#tabPrivate');
    await page.focus('#cName');
    const f0 = await page.evaluate(() => window.__world.frames); await page.waitForTimeout(800);
    const f1 = await page.evaluate(() => window.__world.frames);
    await page.focus('#tabShared');
    const resume = await page.evaluate(async (f1) => {
      const t0 = performance.now(), trace = [];
      while (performance.now() - t0 < 3000) {
        await new Promise((r) => setTimeout(r, 100));
        trace.push(`${Math.round(performance.now() - t0)}:${window.__world.frames - f1}`);
        if (window.__world.frames - f1 > 5) return { ms: Math.round(performance.now() - t0), trace };
      }
      return { ms: null, trace };
    }, f1);
    check('3D pauses while a field has focus, resumes after', f1 - f0 <= 1 && resume.ms !== null && resume.ms < 1000, `focused +${f1 - f0} frames; resumed (+5 frames) after ${resume.ms} ms [${resume.trace.slice(0, 8).join(' ')}]`);
    const fps = await page.evaluate(async () => { const a = window.__world.frames; await new Promise((r) => setTimeout(r, 2000)); return (window.__world.frames - a) / 2; });
    check('background capped at 30 fps', fps <= 32, `${fps.toFixed(1)} fps`);
    check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
    await ctx.close();
  }

  // 2. ?static=1
  {
    const { ctx, page, errors, t0 } = await open(browser, '/book-now?static=1');
    check('static: mode-static', await page.evaluate(() => document.documentElement.classList.contains('mode-static')));
    await widgetMounts(page, t0, 'static');
    check('static: no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
    await ctx.close();
  }

  // 3. embed.js blocked → WhatsApp fallback
  {
    const { ctx, page, errors } = await open(browser, '/book-now', { block: true });
    const shown = await page.waitForFunction(() => !document.getElementById('bookingFallback').hidden && document.getElementById('unifyWidget').hidden, null, { timeout: 8000 }).then(() => true).catch(() => false);
    check('blocked embed.js: fallback form shown, widget hidden', shown);
    await page.click('#previewBtn');
    check('fallback: empty submit shows #formError', await page.isVisible('#formError'));
    await page.fill('#fullName', 'QA Test'); await page.fill('#email', 'qa@example.com'); await page.fill('#phone', '+94770000000');
    await page.fill('#tourDate', '2027-01-15'); await page.selectOption('#adultCount', '2'); await page.selectOption('#childCount', '1');
    await page.click('#previewBtn');
    const s = await page.evaluate(() => ({ active: document.getElementById('bookingSummary').classList.contains('active'), total: document.getElementById('sTotal').textContent, wa: document.getElementById('whatsappBtn').href, err: getComputedStyle(document.getElementById('formError')).display }));
    check('fallback: summary + total', s.active && s.total === 'LKR 27,500' && s.err === 'none', `${s.total}`);
    check('fallback: WhatsApp link built', /^https:\/\/wa\.me\/94777728439\?text=.*QA/.test(s.wa), s.wa.slice(0, 70) + '…');
    check('fallback: no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
    await ctx.close();
  }

  // 4. deep links
  {
    const { ctx, page } = await open(browser, '/book-now?charter=fishing#booking-form');
    await page.waitForLoadState('load');
    const r = await page.evaluate(() => ({ priv: !document.getElementById('panePrivate').hidden, shared: document.getElementById('paneShared').hidden, type: document.getElementById('cType').value, max: document.getElementById('cGuests').options.length, sel: document.getElementById('tabPrivate').getAttribute('aria-selected') }));
    check('?charter=fishing opens the private pane on fishing', r.priv && r.shared && r.type === 'fishing' && r.max === 10 && r.sel === 'true', JSON.stringify(r));
    await page.click('#cPreviewBtn');
    check('charter: validation message', await page.isVisible('#charterError'));
    await ctx.close();
  }
  {
    const { ctx, page } = await open(browser, '/book-now?activity=Snorkeling#booking-form');
    await page.waitForLoadState('load');
    const r = await page.evaluate(() => ({ tours: !document.getElementById('paneTours').hidden, shared: document.getElementById('paneShared').hidden, snorkel: document.getElementById('tTourSnorkel').checked, svc: document.querySelector('#unifyWidget [data-unify-booking]').getAttribute('data-service') }));
    check('?activity=Snorkeling opens the snorkeling & diving form (not Unify)', r.tours && r.shared && r.snorkel && r.svc === 'Whale Watching', JSON.stringify(r));
    await page.click('label[for="tTourScuba"]');
    const s = await page.evaluate(() => ({ kids: document.getElementById('tChildrenWrap').hidden, label: document.getElementById('tAdultsLabel').textContent }));
    check('toggle to Scuba Diving hides children, relabels adults', s.kids && s.label === 'Divers (12+)', JSON.stringify(s));
    await page.click('label[for="tTourSnorkel"]');
    await page.fill('#tDate', '2027-01-15'); await page.fill('#tName', 'QA Test'); await page.fill('#tPhone', '+94770000000');
    await page.selectOption('#tAdults', '2'); await page.selectOption('#tChildren', '1');
    await page.click('#tPreviewBtn');
    const t = await page.evaluate(() => ({ active: document.getElementById('tSummary').classList.contains('active'), total: document.getElementById('tsTotal').textContent, wa: document.getElementById('tWhatsappBtn').href }));
    check('snorkeling: summary total + WhatsApp link', t.active && /^\$62\.50/.test(t.total) && /^https:\/\/wa\.me\/94777728439\?text=Snorkeling/.test(t.wa), t.total);
    await ctx.close();
  }
  {
    const { ctx, page } = await open(browser, '/book-now');
    await page.waitForLoadState('load');
    await page.click('#private-charters a[data-charter="whale"]');
    await page.waitForTimeout(1200);
    const r = await page.evaluate(() => ({ priv: !document.getElementById('panePrivate').hidden, type: document.getElementById('cType').value, top: Math.round(document.getElementById('booking-form').getBoundingClientRect().top), tab: document.getElementById('tabPrivate').tabIndex }));
    check('"Request this boat" switches to the charter form and scrolls to it', r.priv && r.type === 'whale' && Math.abs(r.top) < 140 && r.tab === 0, JSON.stringify(r));
    await ctx.close();
  }

  // 5. slow phone: 4× CPU, ~1.6 Mbps, 150 ms RTT
  {
    const { ctx, page, errors, t0 } = await open(browser, '/book-now', { phone: true, slow: true });
    await page.waitForLoadState('load', { timeout: 60000 });
    const barShown = await page.isVisible('#bookBar');
    check('phone: sticky Book bar visible', barShown);
    await widgetMounts(page, t0, 'slow phone');
    await page.tap('#bookBar .btn-amber');
    await page.waitForTimeout(1500);
    const r = await page.evaluate(() => ({ top: Math.round(document.getElementById('booking-form').getBoundingClientRect().top), away: document.getElementById('bookBar').classList.contains('is-away'), tier: window.__world && window.__world.tier, mode: document.documentElement.className }));
    check('phone: Book bar jumps to the widget and steps aside', Math.abs(r.top) < 140 && r.away, JSON.stringify(r));
    check('slow phone: no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
    await ctx.close();
  }

  await browser.close();
  const bad = results.filter((x) => !x).length;
  console.log(`\n${results.length - bad}/${results.length} passed`);
  process.exit(bad ? 1 : 0);
})();
