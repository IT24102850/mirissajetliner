// Phone performance probe: scroll a page like a thumb would and measure the frame budget.
//   PW_PATH=<playwright dir> node tools/qa/perf.cjs [--base=http://localhost:4177] [--vp=390x844] [--cpu=4] [--secs=12] [/path ...]
// Per page: frame intervals (median / p95 / % over 33 ms), main-thread time split
// (script / style / layout / paint), long tasks, and — on world pages — draw calls per frame,
// renderer count and the quality tier the adaptive loop settled on.
const { chromium } = require(process.env.PW_PATH || 'playwright');
const args = process.argv.slice(2);
const opt = (k, d) => (args.find((a) => a.startsWith(`--${k}=`)) || '').split('=').slice(1).join('=') || d;
const base = opt('base', 'http://localhost:4177');
const [W, H] = opt('vp', '390x844').split('x').map(Number);
const CPU = +opt('cpu', 4);
const SECS = +opt('secs', 12);
const PROF = args.includes('--profile');
const WHO = new RegExp(opt('who', 'getProgramInfoLog|getShaderInfoLog|getProgramParameter'));
const PAGES = args.filter((a) => !a.startsWith('--'));
const pages = PAGES.length ? PAGES : ['/', '/gallery', '/activities', '/book-now', '/contact-us', '/research', '/about-us', '/whale-watching', '/blog'];

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  for (const path of pages) {
    const page = await ctx.newPage();
    page.setDefaultTimeout(120000);
    const cdp = await ctx.newCDPSession(page);
    await page.goto(base + path + (path.includes('?') ? '&' : '?') + 'debug', { waitUntil: 'load' });
    await page.waitForFunction('!document.body.dataset.world || window.__world?.ready', null, { timeout: 90000 }).catch(() => {});
    if (args.includes('--settle')) {
      await page.waitForFunction('!document.body.dataset.world || (window.__world?.loaded && (!window.__tour || window.__tour.full))', null, { timeout: 120000 }).catch(() => console.log('  (never fully loaded)'));
      await page.waitForTimeout(4000);
    } else await page.waitForTimeout(2500);
    await cdp.send('Performance.enable');
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU });
    if (PROF) { await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 200 }); await cdp.send('Profiler.start'); }
    const m0 = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
    const res = await page.evaluate(async (secs) => {
      const ints = []; let last = performance.now(), on = true, longs = 0, longMs = 0;
      try { new PerformanceObserver((l) => l.getEntries().forEach((e) => { longs++; longMs += e.duration; })).observe({ type: 'longtask' }); } catch (e) {}
      const tick = (t) => { ints.push(t - last); last = t; if (on) requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
      const H = document.documentElement.scrollHeight - innerHeight;
      const t0 = performance.now(), dur = secs * 1000;
      let calls = 0, n = 0;
      await new Promise((done) => {
        const step = () => {
          const k = Math.min(1, (performance.now() - t0) / dur);
          scrollTo(0, H * k * 0.97);
          const r = window.__stage?.renderer;
          if (r) { calls += r.info.render.calls; n++; }
          if (k < 1) setTimeout(step, 16); else done();
        };
        step();
      });
      on = false;
      ints.shift(); ints.sort((a, b) => a - b);
      const q = (f) => ints[Math.min(ints.length - 1, Math.floor(ints.length * f))] || 0;
      return {
        frames: ints.length, fps: ints.length / secs, med: q(0.5), p95: q(0.95), slow: ints.filter((x) => x > 34).length / Math.max(1, ints.length),
        longs, longMs, calls: n ? calls / n : null, tier: window.__world?.tier ?? null,
        canvases: document.querySelectorAll('canvas').length,
        dpr: window.__stage?.renderer.getPixelRatio() ?? null,
        backdrop: [...document.querySelectorAll('*')].filter((e) => { const s = getComputedStyle(e); return (s.backdropFilter && s.backdropFilter !== 'none') || (s.webkitBackdropFilter && s.webkitBackdropFilter !== 'none'); }).length,
      };
    }, SECS);
    if (PROF) {
      const { profile } = await cdp.send('Profiler.stop');
      const byId = new Map(profile.nodes.map((n) => [n.id, n]));
      const self = new Map(); const dt = profile.timeDeltas; let tot = 0;
      profile.samples.forEach((id, i) => { const n = byId.get(id); const f = n.callFrame; const k = `${f.functionName || '(anon)'} ${f.url.split('/').slice(-2).join('/')}:${f.lineNumber + 1}`; self.set(k, (self.get(k) || 0) + (dt[i] || 0)); tot += dt[i] || 0; });
      const top = [...self.entries()].sort((a, b) => b[1] - a[1]).slice(0, 25);
      console.log(`-- ${path} self time (total ${(tot / 1000).toFixed(0)} ms)`);
      top.forEach(([k, v]) => console.log(`  ${(v / 1000).toFixed(0).padStart(6)} ms  ${(100 * v / tot).toFixed(1).padStart(5)}%  ${k}`));
      // who calls the shader compile: nearest app frame (outside three) above each compile sample
      const parent = new Map(); profile.nodes.forEach((n) => (n.children || []).forEach((c) => parent.set(c, n.id)));
      const via = new Map();
      profile.samples.forEach((id, i) => {
        const n = byId.get(id); if (!WHO.test(n.callFrame.functionName)) return;
        const chain = []; for (let x = parent.get(id); x; x = parent.get(x)) { const f = byId.get(x).callFrame; if (f.url && !/three\.module|vendor/.test(f.url)) chain.push(`${f.functionName || '(anon)'}:${f.lineNumber + 1}`); if (chain.length === 4) break; }
        const k = chain.join(' < '); via.set(k, (via.get(k) || 0) + (dt[i] || 0));
      });
      // hottest lines inside app code
      const lines = new Map();
      profile.nodes.forEach((n) => { const f = n.callFrame; if (!f.url || /three\.module|vendor/.test(f.url)) return; (n.positionTicks || []).forEach((t) => { const k = `${f.url.split('/').slice(-2).join('/')}:${t.line}`; lines.set(k, (lines.get(k) || 0) + t.ticks); }); });
      console.log('-- hot lines (ticks)'); [...lines.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).forEach(([k, v]) => console.log(`  ${String(v).padStart(6)}  ${k}`));
      console.log('-- compile callers');
      [...via.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).forEach(([k, v]) => console.log(`  ${(v / 1000).toFixed(0).padStart(6)} ms  ${k}`));
    }
    const m1 = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    const d = (k) => ((m1[k] - m0[k]) * 1000 / SECS).toFixed(0);
    console.log(`${path.padEnd(16)} fps ${res.fps.toFixed(1).padStart(5)}  med ${res.med.toFixed(1).padStart(5)}ms  p95 ${res.p95.toFixed(1).padStart(6)}ms  >34ms ${(res.slow * 100).toFixed(0).padStart(3)}%  long ${res.longs}/${res.longMs.toFixed(0)}ms` +
      `  | per s: script ${d('ScriptDuration')} style ${d('RecalcStyleDuration')} layout ${d('LayoutDuration')} task ${d('TaskDuration')}ms` +
      (res.calls !== null ? `  | calls ${res.calls.toFixed(0)} tier ${res.tier} dpr ${res.dpr}` : '') + `  canvases ${res.canvases} backdrop ${res.backdrop}`);
    await page.close();
  }
  await browser.close();
})();
