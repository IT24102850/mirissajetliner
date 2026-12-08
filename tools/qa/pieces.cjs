// The 3D pieces on a live stage: a humpback swims past with two fact cards pinned to
// it, a scale ruler along its body, sonar rings from its head, a depth column, and the
// StatusRing + MapCard in a panel. Shots at 3 moments 1 s apart (labels must stay on
// the animal), and a numeric check that each label's dot sits on its body point.
// Nothing is written into public/: the harness page is served by route interception.
//   PW_PATH=… node tools/qa/pieces.cjs [--kind=humpback --len=14] [--only=desktop|mobile] [--bare [--zoom=1]]
//     [--out=tools/out/pieces] [--base=http://localhost:4173]
const fs = require('fs');
const path = require('path');
const { chromium } = require(process.env.PW_PATH || 'playwright');
const args = process.argv.slice(2);
const opt = (k, d) => (args.find((a) => a.startsWith(`--${k}=`)) || '').split('=').slice(1).join('=') || d;
const base = opt('base', 'http://localhost:4173');
const out = opt('out', 'tools/out/pieces');
const kind = opt('kind', 'humpback'), len = opt('len', '14'), only = opt('only', ''), bare = args.includes('--bare'), zoom = opt('zoom', '1');
fs.mkdirSync(out, { recursive: true });

const html = `<!doctype html><html lang="en" class="mode-world"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="/css/site.css"><link rel="stylesheet" href="/css/pieces.css">
<script type="importmap">{"imports":{"three":"/vendor/three@0.160.0/build/three.module.min.js","three/addons/":"/vendor/three@0.160.0/addons/"}}</script>
<style>
  body { height: 400vh; }
  .demo { position: fixed; right: 90px; top: 24px; z-index: 31; display: flex; gap: 18px; align-items: end; padding: 16px; }
  @media (max-width: 759px) { .demo { left: 8px; right: auto; top: 8px; gap: 8px; padding: 10px; transform: scale(.62); transform-origin: top left; } }
</style></head>
<body class="journey">
<div class="load-bar" id="loadBar" aria-hidden="true"><span></span></div>
<div class="stage" aria-hidden="true"><canvas id="oceanCanvas"></canvas></div>
<div class="demo glass-card glass-card--dark" id="demo"></div>
<script type="module">
import { createWorld } from '/js/world/kit.js';
import { createPieces, createStatusRing, createMapCard } from '/js/world/pieces/index.js';
import { THREE } from '/js/world/lib.js';
const q = new URLSearchParams(location.search);
const KIND = q.get('kind') || 'humpback', LEN = +(q.get('len') || 14), BARE = q.has('bare');
// bare: no overlay, the animal held broadside at the centre, the camera over its head
const Z = +(q.get('zoom') || 1);
const CAM = BARE ? [[LEN * 0.55 * Z, -9 + LEN * 0.35 * Z, -22 + LEN * 0.45 * Z], [LEN * 0.25, -9, -22]] : [[0, -5, 6], [0, -8, -30]];
let pieces = null;
const world = await createWorld({
  keys: [[0, CAM[0], CAM[1], 0], [1, CAM[0], CAM[1], 0]],
  env: 'calm',
  cast: [{ id: 'hb', kind: KIND, length: LEN, speed: BARE ? 0.0001 : 1.6, u0: BARE ? 0.163 : 0.1, vis: [0, 1.01],
    path: [[-34, -8, -24], [0, -9, -22], [34, -8, -24], [34, -10, -60], [-34, -10, -60]] }],
  load: [KIND],
  above: { boat: false, fluke: false, birds: 0 },
  below: { seabed: false, bubbles: [] },
  onFrame: (p, dt, t) => pieces && pieces.update(p, dt, t),
});
const hb = world.stage.creatures.byId('hb');
const b = hb.body;
if (BARE) { window.__check = () => []; document.getElementById('demo').remove(); }
else {
pieces = createPieces(world);
const fin = pieces.label({ anchor: (o) => b.point(0.62, -0.07, 0.04, o), side: 'right', show: [0, 1],
  html: '<h3>Pectoral fin</h3><span class="fact-num">≈ 5 m</span>Harness text — the real cards come from the article.' });
const head = pieces.label({ anchor: (o) => b.point(0.95, 0.04, 0, o), side: 'left', show: [0, 1], rise: 60,
  html: '<h3>Head</h3><dl><dt>Test</dt><dd>Second label, left side</dd></dl>' });
pieces.ruler({ from: (o) => b.point(0, -0.16, 0, o), to: (o) => b.point(1, -0.16, 0, o), meters: LEN, step: LEN > 6 ? 2 : 0.5, label: 'length', show: [0, 1], grow: [0, +(q.get('grow') || 0.5)] });
pieces.depth({ at: [16, -34], map: [[0, 0], [100, -3], [500, -7], [1000, -10], [2000, -14], [3000, -17]], show: [0, 1] });
const fwd = new THREE.Vector3();
pieces.sonar({ anchor: (o) => b.point(1.02, 0.02, 0, o), dir: (o) => o.set(0, 0, 1).applyQuaternion(b.holder.quaternion), show: [0, 1] });
const ring = createStatusRing({ status: q.get('status') || 'EN' });
const map = createMapCard({ pins: ['trincomalee', 'kalpitiya', 'colombo', 'galle', 'mirissa', 'rekawa'], active: 'mirissa', route: true, caption: 'Where to see them' });
document.getElementById('demo').append(ring.el, map.el);
ring.play(); map.play();
// the check: dot centre vs. the freshly projected anchor
window.__check = () => {
  const cam = world.stage.camera, v = new THREE.Vector3();
  return [fin, head].map((l, i) => {
    (i ? b.point(0.95, 0.04, 0, v) : b.point(0.62, -0.07, 0.04, v)).project(cam);
    const x = (v.x * 0.5 + 0.5) * innerWidth, y = (-v.y * 0.5 + 0.5) * innerHeight;
    const d = [...document.querySelectorAll('.pieces__dot')][i];
    const dx = +d.getAttribute('cx') - x, dy = +d.getAttribute('cy') - y;
    const r = l.card.getBoundingClientRect();
    return { visible: l.visible, err: Math.hypot(dx, dy), card: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)], dot: [Math.round(x), Math.round(y)] };
  });
};
}
window.__h = { world, hb };
</script></body></html>`;

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
  let fail = 0;
  for (const [name, vp] of [['desktop', { width: 1440, height: 900 }], ['mobile', { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }]].filter(([n]) => !only || n === only)) {
    const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: vp.deviceScaleFactor || 1, isMobile: !!vp.isMobile, hasTouch: !!vp.hasTouch });
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
    await page.route('**/_pieces.html*', (r) => r.fulfill({ body: html, contentType: 'text/html' }));
    await page.goto(`${base}/_pieces.html?p=0.5&kind=${kind}&len=${len}${bare ? '&bare' : ''}&zoom=${zoom}`, { waitUntil: 'load' });
    await page.waitForFunction(() => window.__world && window.__world.loaded && window.__check, null, { timeout: 30000 });
    await page.waitForTimeout(1500);
    for (let i = 0; i < 3; i++) {
      const c = await page.evaluate(() => window.__check());
      const file = path.join(out, `${kind}${bare ? '-bare' : ''}-${name}-${i}.png`);
      await page.screenshot({ path: file });
      const bad = c.filter((x) => x.visible && x.err > 1.5);
      if (bad.length) fail++;
      console.log(`${bad.length ? 'FAIL' : 'ok  '} ${name} t+${i}s  ${c.map((x, k) => `label${k} vis=${x.visible} err=${x.err.toFixed(2)}px dot=${x.dot} card=${x.card}`).join('  |  ')}`);
      if (i < 2) await page.waitForTimeout(1000);
    }
    if (errs.length) { fail++; console.log('  errors:', errs.slice(0, 5).join(' / ')); }
    await ctx.close();
  }
  await browser.close();
  console.log(fail ? `\n${fail} problem(s)` : '\nall pieces attached');
  process.exitCode = fail ? 1 : 0;
})();
