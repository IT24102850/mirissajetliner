// Deterministic snapshot of a journey page at pinned progress values: camera pose + every
// CSS3D card's screen rect / opacity / blur, plus a screenshot. Compare two runs with --diff.
//   PW_PATH=… node tools/qa/snapshot.cjs <outDir> [--path=/] [--w=1440 --h=900] p1 p2 …
//   PW_PATH=… node tools/qa/snapshot.cjs --diff <dirA> <dirB>
const fs = require('fs');
const path = require('path');
const args = process.argv.slice(2);
const opt = (k, d) => (args.find((a) => a.startsWith(`--${k}=`)) || '').split('=').slice(1).join('=') || d;
const pos = args.filter((a) => !a.startsWith('--'));

if (args.includes('--diff')) {
  const [a, b] = pos;
  let worst = 0, n = 0;
  for (const f of fs.readdirSync(a).filter((x) => x.endsWith('.json'))) {
    const A = JSON.parse(fs.readFileSync(path.join(a, f))), B = JSON.parse(fs.readFileSync(path.join(b, f)));
    const d = (x, y) => Math.abs(x - y);
    const cam = Math.max(...A.cam.map((v, i) => d(v, B.cam[i])));
    let card = 0, missing = [];
    for (const [id, ca] of Object.entries(A.cards)) {
      const cb = B.cards[id];
      if (!cb) { missing.push(id); continue; }
      card = Math.max(card, d(ca.x, cb.x), d(ca.y, cb.y), d(ca.w, cb.w), d(ca.h, cb.h), d(ca.o, cb.o) * 100, d(ca.blur, cb.blur) * 10);
    }
    const extra = Object.keys(B.cards).filter((id) => !A.cards[id]);
    worst = Math.max(worst, cam * 100, card); n++;
    console.log(`${f.padEnd(12)} camΔ=${cam.toFixed(4)}  cardΔ(px)=${card.toFixed(2)}  cards ${Object.keys(A.cards).length}/${Object.keys(B.cards).length}${missing.length ? ' missing:' + missing.join(',') : ''}${extra.length ? ' extra:' + extra.join(',') : ''}`);
  }
  console.log(worst < 1.5 ? `MATCH (${n} checkpoints)` : `DIFFERS (worst ${worst.toFixed(2)})`);
  process.exit(worst < 1.5 ? 0 : 1);
}

const { chromium } = require(process.env.PW_PATH || 'playwright');
const [out, ...ps] = pos;
const base = opt('base', 'http://localhost:4173'), route = opt('path', '/');
const w = +opt('w', 1440), h = +opt('h', 900);
fs.mkdirSync(out, { recursive: true });
(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
  for (const p of ps) {
    const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(`${base}${route}${route.includes('?') ? '&' : '?'}p=${p}&debug`, { waitUntil: 'load', timeout: 90000 });
    await page.waitForFunction('window.__world && window.__world.ready && window.__world.loaded', null, { timeout: 90000, polling: 250 }).catch(() => errors.push('timeout: not ready/loaded'));
    await page.waitForTimeout(1500);
    const snap = await page.evaluate(() => {
      const c = window.__stage.camera;
      const cards = {};
      document.querySelectorAll('#cssLayer [data-at]').forEach((el, i) => {
        const r = el.getBoundingClientRect();
        const key = el.id || `${el.className.split(' ').slice(0, 2).join('.')}#${i}`;
        const blur = +(/blur\(([\d.]+)px\)/.exec(el.style.filter || '') || [0, 0])[1];
        cards[key] = { x: +r.x.toFixed(2), y: +r.y.toFixed(2), w: +r.width.toFixed(2), h: +r.height.toFixed(2), o: +(+el.style.opacity || 0).toFixed(3), blur };
      });
      return { cam: [...c.position.toArray(), ...c.quaternion.toArray()].map((v) => +v.toFixed(5)), cards, p: window.__world.p };
    });
    snap.errors = errors;
    fs.writeFileSync(path.join(out, `p${p}.json`), JSON.stringify(snap, null, 1));
    await page.screenshot({ path: path.join(out, `p${p}.png`) });
    console.log(`p=${p} cards=${Object.keys(snap.cards).length} errors=${errors.length}${errors.length ? ' ' + errors.slice(0, 2).join(' | ') : ''}`);
    await page.close();
  }
  await browser.close();
})();
