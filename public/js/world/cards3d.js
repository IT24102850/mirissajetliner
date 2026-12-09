import { THREE, CSS3DRenderer, CSS3DObject, smooth, clamp01, lerp, rng, lensFov } from './lib.js';

/**
 * The UI lives in the world. Every [data-at] element becomes a CSS3DObject at
 * a real world position, rendered by CSS3DRenderer with the SAME camera as the
 * WebGL ocean, so the camera flies past cards exactly as it flies past whales.
 *
 * Placement is authored as "where on screen, how far ahead, at which progress":
 * the card is put at that spot in front of the camera pose at that progress,
 * scaled so that 1 CSS px = 1 screen px there (crisp text at the beat).
 *
 * Each card also gets an invisible quad (`occluder`) at the same transform;
 * the stage's occlusion pass uses them so animals can swim in front of cards.
 */
const UP = new THREE.Vector3(0, 1, 0);
const _p = new THREE.Vector3(), _l = new THREE.Vector3(), _f = new THREE.Vector3(), _r = new THREE.Vector3(), _u = new THREE.Vector3();
const _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3();

/**
 * createCards({ layer, camera, small, scene, path,
 *   root: selector of the content that floats in 3D (default '#world'),
 *   chips: { gather: [p0, p1], merge: [p0, p1] } — fx="chip" cards fly in from a scatter, then fold into the CTA,
 *   iso: [p0, p1] — fx="iso" cards lie tilted on the table until p1 })
 */
export function createCards({ layer, camera, small, scene, path, root = '#world', chips: chipOpt = { gather: [0.7, 0.78], merge: [0.84, 0.9] }, iso: isoOpt = [0, 0.08], fovAt = null }) {
  const css = new CSS3DRenderer();
  layer.appendChild(css.domElement);
  const cssScene = new THREE.Scene();

  const occluders = new THREE.Group();
  occluders.visible = false;
  scene.add(occluders);
  const occMat = new THREE.MeshBasicMaterial({
    colorWrite: false, depthWrite: true, side: THREE.DoubleSide,
    stencilWrite: true, stencilRef: 1, stencilFunc: THREE.AlwaysStencilFunc, stencilZPass: THREE.ReplaceStencilOp,
  });
  const occGeo = new THREE.PlaneGeometry(1, 1);

  const R = rng(5);
  const num = (el, k, d) => (el.dataset[k] !== undefined && el.dataset[k] !== '' ? parseFloat(el.dataset[k]) : d);
  const items = [...document.querySelectorAll(`${root} [data-at]`)].map((el) => {
    const it = {
      el,
      at: num(el, 'at', 0), x: num(el, 'x', 0), y: num(el, 'y', 0), d: num(el, 'd', 12), rot: num(el, 'rot', 0),
      m: el.dataset.m, mx: num(el, 'mx', 0), my: el.dataset.my !== undefined ? parseFloat(el.dataset.my) : null, mo: num(el, 'mo', null),
      fx: el.dataset.fx || '',
      pw: el.dataset.pw ? el.dataset.pw.split(',').map(Number) : null,   // optional progress window [from, to] (all screens)
      glass: el.classList.contains('glass'),
      count: el.querySelector('[data-count]'),
      home: new THREE.Vector3(), scatter: new THREE.Vector3(), scale: 1, w: 0, h: 0,
      op: -1, counted: false, win: null, tilt: { x: 0, y: 0, tx: 0, ty: 0 },
    };
    if (it.rot) it.rotQ = new THREE.Quaternion().setFromAxisAngle(UP, THREE.MathUtils.degToRad(it.rot));
    it.obj = new CSS3DObject(el);
    el.style.userSelect = '';            // keep the text selectable
    el.style.pointerEvents = 'none';
    cssScene.add(it.obj);
    if (it.glass) {
      it.occ = new THREE.Mesh(occGeo, occMat);
      it.occ.renderOrder = -10;
      occluders.add(it.occ);
    }
    it.hidden = small && it.m === '-';
    if (it.hidden) it.obj.visible = false;
    return it;
  });
  const cta = items.find((i) => i.el.classList.contains('cta-panel'));
  const chips = items.filter((i) => i.fx === 'chip');
  chips.forEach((c) => c.scatter.set((R() - 0.5) * 7, (R() - 0.5) * 5, (R() - 0.3) * 8));

  // ---------- phones: one card in focus at a time, lower half of the screen ----------
  if (small) {
    const seq = items.filter((i) => !i.hidden && i.my === null && i.fx !== 'window').sort((a, b) => +a.m - +b.m);
    const groups = [];
    seq.forEach((i) => { const g = groups[groups.length - 1]; if (g && Math.abs(+g.m - +i.m) < 1e-4) g.list.push(i); else groups.push({ m: +i.m, list: [i] }); });
    groups.forEach((g, k) => {
      const a = k ? (groups[k - 1].m + g.m) / 2 : g.m - 0.03;
      const b = k < groups.length - 1 ? (g.m + groups[k + 1].m) / 2 : g.m + 0.04;
      g.list.forEach((i) => { i.win = [a, b]; });
    });
    const fixed = items.filter((i) => !i.hidden && i.my !== null);
    fixed.forEach((i) => { i.win = [+i.m - 0.02, i.mo ?? 9]; });
    // a card in the sequence leaves when the next fixed card (hero, finale, footer) arrives,
    // instead of lingering over it — the gallery's last photo sat on its finale's buttons
    seq.forEach((i) => {
      const next = fixed.filter((f) => f.win[0] > +i.m).reduce((a, f) => Math.min(a, f.win[0]), 9);
      i.win[1] = Math.min(i.win[1], next);
    });
  }

  // ---------- placement ----------
  let W = innerWidth, H = innerHeight;
  function frameAt(p) {
    const roll = path.sample(p, _p, _l);
    _f.copy(_l).sub(_p).normalize();
    _r.copy(_f).cross(UP).normalize();
    _u.copy(_r).cross(_f).normalize();
    return roll;
  }
  const ctaParts = items.filter((i) => i.fx === 'cta' && i.mo != null);
  const ctaWin = ctaParts.length ? (Math.min(...ctaParts.map((i) => +i.m - 0.02)) + Math.max(...ctaParts.map((i) => i.mo))) / 2 : null;   // mid phone window
  function layout() {
    W = innerWidth; H = innerHeight;
    for (const it of items) if (it.el.style.display === 'none') it.el.style.display = '';   // measurable again (the next render re-hides)
    css.setSize(W, H);
    const tanH0 = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const aspect = W / H;
    const win = items.find((i) => i.fx === 'window');
    if (win) { win.el.style.width = `${Math.round(W * 0.93)}px`; win.el.style.height = `${Math.round(H * 0.88)}px`; }
    // phones: the cards live between the nav and the Book bar
    const band = [64, H - (W < 760 ? 86 : 12)];
    // the finale's pieces (panel, button, links) are placed by fractions of the screen height; on a
    // short screen those fractions overlap them, so if they would, stack them by their real heights
    const stackY = new Map();
    const parts = small ? ctaParts.filter((i) => !i.hidden && i.my !== null).sort((a, b) => b.my - a.my) : [];
    if (parts.length > 1) {
      const hs = parts.map((i) => i.el.offsetHeight), cs = parts.map((i) => H / 2 - (i.my * H) / 2);
      const clash = cs[0] - hs[0] / 2 < band[0] || cs[cs.length - 1] + hs[hs.length - 1] / 2 > band[1]
        || parts.some((_, k) => k && cs[k] - hs[k] / 2 < cs[k - 1] + hs[k - 1] / 2);
      if (clash) {
        const gap = 10, total = hs.reduce((a, b) => a + b, 0) + gap * (parts.length - 1);
        let t = Math.max(band[0], (band[0] + band[1]) / 2 - total / 2);
        parts.forEach((pt, k) => { stackY.set(pt, (H - 2 * (t + hs[k] / 2)) / H); t += hs[k] + gap; });
      }
    }
    for (const it of items) {
      const phone = small && it.fx !== 'window' && !it.hidden;
      // phones frame each card for the camera at its own hold (m). A finale with an end (mo) is only
      // on screen inside that window, so its pieces share one frame mid-window — framed for p=1 it
      // showed at ~55% size with ~8 px links. A finale without one keeps the p=1 framing.
      const at = !phone ? it.at : it.fx === 'cta' ? (it.mo != null && ctaWin ? ctaWin : it.at) : +it.m;
      const x = phone ? it.mx : it.x;
      let y = phone ? (it.my ?? -0.42) : it.y;
      if (stackY.has(it)) y = stackY.get(it);
      else if (phone) {
        // keep the card inside the band (a phone turned sideways is only ~390 px tall: the hero,
        // framed for portrait, ran up under the nav). Only moves cards that would overflow.
        const h = it.el.offsetHeight, [top, bottom] = band;
        const c = H / 2 - (y * H) / 2;
        const cc = h >= bottom - top ? (top + bottom) / 2 : Math.min(Math.max(c, top + h / 2), bottom - h / 2);
        y = (H - 2 * cc) / H;
      }
      const d = phone ? (it.fx === 'cta' ? 12 : 10) : it.d;
      frameAt(at);
      // pages whose lens changes along the path (fovAt: base FOV at p) lay each card out with the
      // lens it will be seen through, not whatever the camera has right now
      const tanH = fovAt ? Math.tan(THREE.MathUtils.degToRad(lensFov(fovAt(at), aspect) / 2)) : tanH0;
      it.home.copy(_p).addScaledVector(_f, d).addScaledVector(_r, x * d * tanH * aspect).addScaledVector(_u, y * d * tanH);
      it.scale = (d * 2 * tanH) / H;
      it.obj.scale.setScalar(it.scale);
      it.w = it.el.offsetWidth; it.h = it.el.offsetHeight;
    }
    for (const c of chips) c.ctaPos = cta ? cta.home : c.home;
  }

  // hover tilt + pointer sheen
  if (matchMedia('(hover: hover) and (pointer: fine)').matches) {
    for (const it of items) {
      if (!it.el.classList.contains('card')) continue;
      it.el.addEventListener('pointermove', (e) => {
        const r = it.el.getBoundingClientRect();
        const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
        it.tilt.tx = (0.5 - y) * 0.2; it.tilt.ty = (x - 0.5) * 0.2;
        it.el.style.setProperty('--mx', `${(x * 100).toFixed(1)}%`);
        it.el.style.setProperty('--my', `${(y * 100).toFixed(1)}%`);
      });
      it.el.addEventListener('pointerleave', () => { it.tilt.tx = 0; it.tilt.ty = 0; });
    }
  }

  function countUp(el) {
    const target = +el.dataset.count, t0 = performance.now();
    const step = (now) => { const k = clamp01((now - t0) / 1200); el.textContent = Math.round(target * (1 - Math.pow(1 - k, 3))); if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }

  const camF = new THREE.Vector3();
  let first = true, focus = 14;
  function update(p, dt, time) {
    camera.getWorldDirection(camF);
    const lag = first ? 1 : 1 - Math.exp(-dt * 5);
    let nearest = Infinity;
    for (const it of items) {
      if (it.hidden) continue;
      const o = it.obj;
      // ---- position (with the special behaviours) ----
      o.position.copy(it.home);
      let extra = 1;
      if (it.fx === 'chip') {
        const gather = small ? 1 : smooth(chipOpt.gather[0], chipOpt.gather[1], p);
        o.position.addScaledVector(it.scatter, 1 - gather);
        const merge = chipOpt.merge ? smooth(chipOpt.merge[0], chipOpt.merge[1], p) : 0;
        if (merge > 0 && it.ctaPos) o.position.lerp(it.ctaPos, merge);
        o.scale.setScalar(it.scale * (1 - 0.55 * merge));
        extra = 1 - merge;
      }
      // ---- orientation: face the camera, with a little lag ----
      _q.copy(camera.quaternion);
      if (it.rotQ) _q.multiply(it.rotQ);
      if (it.fx === 'iso' && !small) {
        const lie = 1 - smooth(isoOpt[0], isoOpt[1], p);
        _e.set(-1.0 * lie, 0, (it.x < 0 ? 0.45 : -0.45) * lie);
        _q.multiply(new THREE.Quaternion().setFromEuler(_e));
      }
      const t = it.tilt; t.x += (t.tx - t.x) * 0.12; t.y += (t.ty - t.y) * 0.12;
      if (t.x || t.y) _q.multiply(new THREE.Quaternion().setFromEuler(_e.set(t.x, t.y, 0)));
      if (first) o.quaternion.copy(_q); else o.quaternion.slerp(_q, lag);

      // ---- focus: fade + blur by distance, out once the camera passes ----
      _v.copy(o.position).sub(camera.position);
      const dist = _v.length();
      const depth = _v.dot(camF);
      let a, b;
      if (it.win) {
        // fades straddle each boundary, so neighbours crossfade instead of leaving a gap
        a = smooth(it.win[0] - 0.007, it.win[0] + 0.007, p);
        b = 1 - smooth(it.win[1] - 0.007, it.win[1] + 0.007, p);
        if (depth < 1) b = 0;
      } else {
        const d0 = it.d;
        a = 1 - smooth(d0 + 4, Math.max(25, d0 + 9), dist);
        b = it.fx === 'cta' ? (depth > 1 ? 1 : 0) : smooth(d0 * 0.35, d0 * 0.68, depth);
      }
      const pw = it.pw ? smooth(it.pw[0] - 0.008, it.pw[0] + 0.008, p) * (1 - smooth(it.pw[1] - 0.008, it.pw[1] + 0.008, p)) : 1;
      const op = Math.max(0, Math.min(a, b) * extra * pw);
      const blur = 10 * (1 - a) + 6 * (1 - b);
      const opR = Math.round(op * 1000) / 1000;
      if (opR !== it.op) {
        // phones: a card at 0 leaves the render (CSS3DRenderer sets display:none on invisible
        // objects) — no per-frame transform, no composited layer. Desktop keeps them in, so
        // tabbing onto an off-screen card can still fly the camera to it.
        if (small) o.visible = opR > 0;
        it.el.style.opacity = String(opR);
        if (!small) it.el.style.filter = blur > 0.3 && opR > 0 ? `blur(${blur.toFixed(1)}px)` : '';   // phones: opacity only (a moving filter re-rasters the card every frame)
        const live = opR > 0.6;
        it.el.classList.toggle('is-live', live);
        it.el.style.pointerEvents = live ? 'auto' : 'none';
        it.op = opR;
      }
      if (it.count) { if (op > 0.6 && !it.counted) { it.counted = true; countUp(it.count); } else if (op < 0.05) it.counted = false; }
      if (op > 0.6 && it.glass && depth > 0) nearest = Math.min(nearest, depth);

      // ---- half in the water ----
      if (it.fx === 'wet') {
        // same dome-port model as the over-under composite: a pixel is wet when
        // its ray, 0.6 m out from the lens, is below the surface
        const half = (it.h * it.scale) / 2;
        _u.set(0, 1, 0).applyQuaternion(o.quaternion);
        const cy = camera.position.y;
        const ht = cy + _v.copy(o.position).addScaledVector(_u, half).sub(camera.position).normalize().y * 0.6;
        const hb = cy + _v.copy(o.position).addScaledVector(_u, -half).sub(camera.position).normalize().y * 0.6;
        const wl = cy > -0.6 && cy < 0.6 && ht > 0 && hb < 0 ? clamp01(ht / (ht - hb)) : 1;
        it.el.classList.toggle('is-wet', wl < 1);
        it.el.style.setProperty('--wl', `${(wl * 100).toFixed(1)}%`);
      }
      // ---- occluder quad for the animals pass ----
      if (it.occ) {
        it.occ.visible = op > 0.35;
        it.occ.position.copy(o.position); it.occ.quaternion.copy(o.quaternion);
        it.occ.scale.set(it.w * o.scale.x, it.h * o.scale.y, 1);
      }
    }
    first = false;
    if (nearest < Infinity) focus += (nearest - focus) * 0.08;
    css.render(cssScene, camera);
  }

  /** the progress at which a card is framed (for focus → fly-to) */
  const anchorOf = (el) => { const it = items.find((i) => i.el === el || i.el.contains(el)); return it ? (small && it.m !== '-' ? +it.m : it.at) : null; };

  return { update, layout, items, occluders, anchorOf, get focus() { return focus; }, anyVisible: () => items.some((i) => i.op > 0.35 && i.occ) };
}
