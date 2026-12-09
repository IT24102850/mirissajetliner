import { createWorld } from '../kit.js';
import { createPieces } from '../pieces/index.js';
import { THREE, smooth } from '../lib.js';
import { loadGLB, onLoadProgress, JETLINER_URL, JETLINER_FULL_URL } from '../assets.js';
import { TOUR_END, TOUR_KEYS, STOPS, tp, pt, stopAt, band, ONBOARD, INSIDE, XRAY, CANOPY_OPEN, PAN, FULL_NEEDED, UNDER_WAY, RUN, zoneVisible, fovAt, cutAt } from '../tour/stops.js';
import { createRig } from '../tour/rig.js';
import { createTourUI } from '../tour/ui.js';

/**
 * /gallery — Section A "Step Aboard — The Jetliner Tour", then Section B "The Ocean Album".
 *
 * One world, one scroll. The first TOUR_END of the page walks the real 59 ft model
 * through 20 stops (choreography: tour/stops.js; boat behaviour: tour/rig.js; chrome:
 * tour/ui.js; card text: /data/boat-tour.json, published facts only). Then the camera
 * slips under the surface and the album's photo frames (the [data-at] cards in
 * gallery.html) hang in the open water down to the booking panel.
 *
 * Loading: the exterior build (~0.8 MB) starts the tour; the full build with the
 * interior streams in behind it and swaps in before stop 10 (the tour holds at stop 9
 * with a progress ring if it hasn't arrived).
 */
const ALBUM_KEYS = [
  [0.700, [-8, 1.4, 22], [-8, 0.4, -2]],           // turn away from the boat, sea level
  [0.735, [-8, 0.0, 10], [-8, -1, -14]],           // through the surface
  [0.780, [-8, -6, -10], [-6, -7, -46]],           // the album, in open blue water
  [0.850, [-10, -11, -36], [-8, -13, -72]],
  [0.920, [-6, -16, -62], [-8, -17, -98]],
  [1.000, [-8, -20, -84], [-8, -11, -120]],        // turned up toward the light: book
];
const KEYS = [...TOUR_KEYS.map(([t, pos, look]) => [tp(t), pos, look, 0]), ...ALBUM_KEYS.map(([p, pos, look]) => [p, pos, look, 0])];

const SCENES = [
  { id: 'boat', from: 0, to: tp(0.185), go: 0 },
  { id: 'upper', from: tp(0.185), to: tp(0.465), go: tp(0.27) },
  { id: 'inside', from: tp(0.465), to: tp(0.805), go: tp(0.65) },
  { id: 'engine', from: tp(0.805), to: tp(0.865), go: tp(0.83) },
  { id: 'below', from: tp(0.865), to: TOUR_END + 0.02, go: tp(0.89) },
  { id: 'album', from: TOUR_END + 0.02, to: 0.965, go: 0.75 },
  { id: 'book', from: 0.965, to: 1.01, go: 1 },
];

const CAST = [
  // stop 7, a guest's view: a spinner pod and a humpback off the starboard side
  { pod: 5, path: [[40, -2, 34], [55, -1.5, 30], [70, -3, 38], [58, -4, 54], [36, -3, 50]],
    speed: 4.5, vis: [tp(0.3), tp(0.37)], spread: 2.2, lift: 1.2 },
  { kind: 'humpback', length: 13, path: [[90, -6, 60], [60, -5, 66], [30, -6, 60], [40, -9, 110], [100, -9, 110]],
    speed: 1.8, vis: [tp(0.3), tp(0.38)] },
  // the album: dolphins and whales in the blue between the frames
  { pod: 10, path: [[-54, -5, -30], [-8, -4, -35], [38, -5.5, -30], [52, -9, -55], [-68, -9, -55]],
    speed: 7.5, vis: [0.69, 0.82], cue: { from: 0.72, to: 0.8, at: [-26, -4.5, -33] }, spread: 3.4 },
  { kind: 'blue', length: 24, path: [[62, -15, -78], [-8, -16, -84], [-78, -15, -78], [-78, -20, -140], [62, -20, -140]],
    speed: 2.8, vis: [0.76, 0.9], cue: { from: 0.8, to: 0.88, at: [18, -15.5, -80] } },
  { kind: 'humpback', length: 13, path: [[-64, -19, -100], [-8, -18, -106], [48, -19, -100], [42, -24, -150], [-58, -24, -150]],
    speed: 2.5, vis: [0.85, 1.01], cue: { from: 0.86, to: 0.98, at: [-28, -18.5, -103] } },
];

export async function boot() {
  const small = matchMedia('(max-width: 759px), (max-height: 500px) and (pointer: coarse)').matches;
  const html = document.documentElement;
  const calm = html.classList.contains('motion-calm');
  const [content, hotspots] = await Promise.all([
    fetch('/data/boat-tour.json').then((r) => r.json()),
    fetch('/data/boat-hotspots.json').then((r) => r.json()),
  ]);

  let rig = null, ui = null, pieces = null, controls = null;
  let fullReady = false, held = false, loadF = 0;
  const ov = { w: 0, want: 0, pos: new THREE.Vector3(), look: new THREE.Vector3() };   // pin "Focus" flight
  const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0);
  let explore = false, pulsed = '';
  window.__tour = { ready: false, full: false, stop: '' };
  if (new URLSearchParams(location.search).has('debug')) window.__tour.dbg = () => ({ rig, world });

  const world = await createWorld({
    keys: KEYS,
    scenes: SCENES,
    env: 'dawn',
    cast: CAST,
    load: ['dolphin', 'humpback', 'blue'],
    above: { boat: false, fluke: false, birds: 6 },
    cards: { root: '#world', chips: { gather: [0.95, 0.97], merge: null }, iso: [0, 0], fovAt: (p) => (pt(p) > 1.01 ? 42 : fovAt(Math.min(1, pt(p)))) },
    cam(p, pos, look, dt, time) {
      const t = pt(p);
      if (explore) return { manual: true, fov: 50 };
      if (t > 1.01) return { fov: 42, parallax: 1 };            // the album flies like the other pages
      // hold at stop 9 until the inside of the boat has loaded
      held = !fullReady && t > FULL_NEEDED;
      let tt = t;
      if (held) { tt = FULL_NEEDED; world.path.sample(tp(FULL_NEEDED), pos, look); }
      // stop 1: a slow orbit while the visitor reads the title
      const orbit = 1 - smooth(0, 0.03, tt);
      if (orbit > 0 && !calm) pos.sub(look).applyAxisAngle(Y, Math.sin(time * 0.06) * (small ? 0.05 : 0.22) * orbit).add(look);   // phones: the title card fills the width, so barely
      // stop 7: a guest's view, panned 360° (180° on phones; a still view in calm mode)
      if (!calm && tt > PAN[0] - 0.01 && tt < PAN[1] + 0.01) {
        const a = -smooth(PAN[0], PAN[1], tt) * Math.PI * (small ? 1 : 2);
        look.sub(pos).applyAxisAngle(Y, a).add(pos);
      }
      // aboard: the camera rides the boat (its bob is cut to 30 % there)
      const ob = ONBOARD(tt);
      if (rig && ob > 0) {
        tmp.copy(pos).applyMatrix4(rig.matrix); pos.lerp(tmp, ob);
        tmp.copy(look).applyMatrix4(rig.matrix); look.lerp(tmp, ob);
      }
      // pin "Focus": fly to the part, hold until the visitor scrolls again
      ov.w += (ov.want - ov.w) * (1 - Math.exp(-dt * 3));
      if (ov.w > 0.001) { pos.lerp(ov.pos, ov.w); look.lerp(ov.look, ov.w); }
      // never through a wall while inside
      if (rig && INSIDE(tt) > 0.3 && XRAY(tt) < 0.05 && cutAt(tt).amt < 0.05) pos.add(rig.collide(pos, tmp2));
      return { fov: fovAt(Math.min(1, tt)), parallax: 1 - 0.92 * ob };
    },
    onFrame(p, dt, time) {
      const t = Math.min(pt(p), 1.5);
      const tt = held ? FULL_NEEDED : t;
      const past = p > TOUR_END + 0.012;
      const stop = stopAt(Math.min(tt, 1));
      window.__tour.stop = stop.id; window.__tour.t = tt; window.__tour.held = held;
      if (rig) {
        rig.update({
          t: tt, time, dt, camPos: world.stage.camera.position,
          onboard: ONBOARD(tt), inside: INSIDE(tt), xray: XRAY(tt), cut: cutAt(tt), canopy: CANOPY_OPEN(tt),
          underway: UNDER_WAY(tt), run: RUN(tt), visible: (z) => zoneVisible(z, tt),
        });
        pulseOnArrival(stop, tt);
      }
      if (controls && explore) { clampTarget(); controls.update(); }
      ui?.update({ stop, t: tt, past, dt });
      ui?.setLoading(held, loadF);
      pieces?.update(p, dt, time);
    },
  });

  // ---------- the boat: exterior first, full build behind it ----------
  rig = createRig({ stage: world.stage, small, calm, hotspots });
  onLoadProgress((f) => { loadF = f; });
  try {
    await rig.setModel(await loadGLB(JETLINER_URL), 'exterior');
    window.__tour.ready = true;
  } catch (e) { console.warn('[tour] exterior failed', e); }
  loadGLB(JETLINER_FULL_URL).then((g) => rig.setModel(g, 'full')).then(() => {
    fullReady = true; window.__tour.full = true;
    ui?.setOutline(rig.outline());
    rig.prewarm();
  }).catch((e) => { console.warn('[tour] full model failed', e); fullReady = true; });

  // ---------- cards: one glass card per fact, leader to the real part ----------
  pieces = createPieces(world);
  const H = hotspots.features;
  const placeOf = (id) => (content.places || []).find((x) => x.id === id);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  for (const s of content.stops) {
    const stop = STOPS.find((x) => x.id === s.id);
    if (!stop) continue;
    s.cards.forEach((c, i) => {
      const at = c.at || (c.feature && H[c.feature] && H[c.feature].anchor);
      if (!at) return;
      let title = c.title, body = c.body || '';
      if (c.place) { const pl = placeOf(c.place); title = pl ? pl.title : c.place; body = pl && pl.confirmed ? pl.body : ''; }
      const [a, b] = stop.hold;
      const stagger = i * 0.004;
      pieces.label({
        anchor: (o) => rig.toWorld(at, o),
        html: `<b>${esc(title)}</b>${body ? `<span>${esc(body)}</span>` : ''}`,
        side: c.side || 'right',
        gap: small ? 90 : 130,
        when: (p) => (explore ? 0 : band(held ? FULL_NEEDED : pt(p), a + stagger, b, 0.006)),
      });
    });
  }
  // stop 2: the length ruler, 0 → 59 ft along the waterline
  pieces.ruler({
    from: (o) => rig.toWorld([-0.3, 0.32, 2.5], o), to: (o) => rig.toWorld([18.7, 0.32, 2.5], o),
    meters: 59, unit: 'ft', step: 5, label: 'length',
    show: [tp(0.03), tp(0.09)], grow: [tp(0.037), tp(0.082)],
  });

  // ---------- chrome ----------
  ui = createTourUI({
    world, rig, hotspots, content, small, calm,
    onFocus(at) {
      rig.toWorld(at, ov.look);
      const cam = world.stage.camera.position;
      ov.pos.copy(cam).sub(ov.look).normalize().multiplyScalar(2.4).add(ov.look);
      if (explore && controls) { controls.target.copy(ov.look); world.stage.camera.position.copy(ov.pos); return; }
      ov.want = 1;
    },
    onExplore: setExplore,
    isExplore: () => explore,
  });
  // a focus flight lasts until the visitor scrolls on
  const release = () => { if (ov.want) ov.want = 0; };
  addEventListener('wheel', release, { passive: true });
  addEventListener('touchmove', release, { passive: true });
  addEventListener('keydown', (e) => { if (/Arrow|Page|Space|Home|End/.test(e.code)) release(); });

  // ---------- Explore freely: orbit the boat, scroll paused ----------
  const lo = new THREE.Vector3(-3, -2, -6), hi = new THREE.Vector3(21, 9, 6);
  function clampTarget() {
    const x0 = rig.root.position.x;
    controls.target.x = Math.min(hi.x + x0, Math.max(lo.x + x0, controls.target.x));
    controls.target.y = Math.min(hi.y, Math.max(lo.y, controls.target.y));
    controls.target.z = Math.min(hi.z, Math.max(lo.z, controls.target.z));
  }
  async function setExplore(on) {
    if (on === explore) return;
    const cam = world.stage.camera;
    const btn = document.querySelector('#tourHud [data-explore]');
    if (on) {
      const { OrbitControls } = await import('three/addons/controls/OrbitControls.js');
      cam.getWorldDirection(tmp2);
      controls = controls || new OrbitControls(cam, document.getElementById('oceanCanvas'));
      controls.enabled = true;
      controls.enableDamping = true; controls.dampingFactor = 0.08;
      controls.minDistance = 2; controls.maxDistance = 45;
      controls.target.copy(cam.position).addScaledVector(tmp2, 6);
      explore = true;
      html.classList.add('tour-explore');
      world.lenis?.stop();
      btn.setAttribute('aria-pressed', 'true'); btn.querySelector('span').textContent = 'Resume tour'; btn.setAttribute('aria-label', 'Resume tour');
    } else {
      explore = false;
      if (controls) controls.enabled = false;
      html.classList.remove('tour-explore');
      world.lenis?.start();
      btn.setAttribute('aria-pressed', 'false'); btn.querySelector('span').textContent = 'Explore freely'; btn.setAttribute('aria-label', 'Explore freely');
      // back to the nearest stop
      let best = STOPS[0], bd = Infinity;
      const a = new THREE.Vector3(), b = new THREE.Vector3();
      for (const s of STOPS) {
        world.path.sample(tp(s.t), a, b);
        const d = a.distanceTo(cam.position);
        if (d < bd) { bd = d; best = s; }
      }
      ui.goStop(best.id);
    }
  }

  // ---------- the amber pulse as each stop begins ----------
  function pulseOnArrival(stop, t) {
    if (Math.abs(t - stop.t) < 0.012 && pulsed !== stop.id) { pulsed = stop.id; if (stop.highlight.length) rig.highlight(stop.highlight); }
    if (Math.abs(t - stop.t) > 0.03 && pulsed === stop.id) pulsed = '';
  }

  // ---------- open at a stop: /gallery#tour-engine-room ----------
  const m = /^#tour-([\w-]+)$/.exec(location.hash);
  const s0 = m && STOPS.find((s) => s.id === m[1]);
  if (s0 && world.flags.pinned === null && !world.flags.tour) requestAnimationFrame(() => scrollTo(0, world.pToY(tp(s0.t))));

  // "Skip the tour → Photos"
  document.querySelector('[data-skip-photos]')?.addEventListener('click', (e) => {
    e.preventDefault();
    world.goTo(SCENES.find((x) => x.id === 'album').go, calm ? 0.01 : 2.4);
  });

  return world;
}
