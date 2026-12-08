import { THREE } from '../lib.js';
import { windowFade, follow } from './overlay.js';

/**
 * ScaleRuler — a glowing amber measuring line laid along an animal (or any two moving
 * points), drawn out from the tail as the camera travels and counting up as it grows:
 * "0 → 30 m". Ticks every `step` metres, a readout riding the growing tip.
 *
 *   createScaleRuler(overlay, {
 *     from(out), to(out),   // world end points (they may move every frame)
 *     meters: 30,           // what the full length stands for (in `unit`, default 'm')
 *     show: [p0, p1],       // visible window
 *     grow: [p0, p1],       // the line extends from 0 to full across this window
 *     step: 5,              // tick spacing in metres (major tick every 2 steps)
 *     label: 'up to',       // small caption in the readout
 *   }) → { update(camera, p, dt), value }
 *
 * Drawn in the overlay: a straight segment stays straight under perspective, so
 * projecting its points is exact, and SVG gives a crisp glow at any width.
 */
export function createScaleRuler(overlay, opt) {
  const { from, to, meters, show = [0, 1], grow = show, step = 5, label = '', unit = 'm' } = opt;
  const line = overlay.el('line', 'pieces__ruler');
  const ends = [overlay.el('line', 'pieces__ruler-end'), overlay.el('line', 'pieces__ruler-end')];
  const nTicks = Math.floor(meters / step);
  const ticks = Array.from({ length: nTicks + 1 }, (_, i) => overlay.el('line', i % 2 ? 'pieces__tick' : 'pieces__tick pieces__tick--major'));
  const read = document.createElement('div');
  read.className = 'pieces__readout';
  read.innerHTML = `<small>${label}</small><b>0</b><span>${unit}</span>`;
  overlay.root.appendChild(read);
  const num = read.querySelector('b');

  const A = new THREE.Vector3(), B = new THREE.Vector3(), P = new THREE.Vector3();
  const a = {}, b = {}, t = {};
  let alpha = 0, shown = -1;

  function update(camera, p, dt = 1 / 60) {
    const want = windowFade(p, show);
    alpha = follow(alpha, want, dt, 10);
    const vis = alpha > 0.01;
    const all = [line, ...ends, ...ticks];
    if (!vis) { all.forEach((n) => (n.style.visibility = 'hidden')); read.style.visibility = 'hidden'; return; }
    from(A); to(B);
    const k = Math.min(1, Math.max(0, (p - grow[0]) / (grow[1] - grow[0])));
    const e = k * k * (3 - 2 * k);
    P.lerpVectors(A, B, e);
    overlay.project(A, camera, a); overlay.project(P, camera, b);
    if (a.behind || b.behind) { all.forEach((n) => (n.style.visibility = 'hidden')); read.style.visibility = 'hidden'; return; }
    all.forEach((n) => { n.style.visibility = 'visible'; n.style.opacity = alpha.toFixed(3); });
    read.style.visibility = 'visible';
    set(line, a, b);
    // perpendicular in screen space for ticks and end bars
    let nx = -(b.y - a.y), ny = b.x - a.x; const len = Math.hypot(nx, ny) || 1; nx /= len; ny /= len;
    const bar = (n, s, L) => { n.setAttribute('x1', (s.x - nx * L).toFixed(1)); n.setAttribute('y1', (s.y - ny * L).toFixed(1)); n.setAttribute('x2', (s.x + nx * L).toFixed(1)); n.setAttribute('y2', (s.y + ny * L).toFixed(1)); };
    bar(ends[0], a, 11); bar(ends[1], b, 11);
    ticks.forEach((n, i) => {
      const f = (i * step) / meters;
      if (f > e + 1e-4) { n.style.visibility = 'hidden'; return; }
      overlay.project(P.lerpVectors(A, B, f), camera, t);
      bar(n, t, i % 2 ? 4 : 7);
    });
    const v = Math.round(e * meters);
    if (v !== shown) { num.textContent = String(v); shown = v; }
    read.style.transform = `translate3d(${(b.x + nx * 22).toFixed(1)}px, ${(b.y + ny * 22 - 18).toFixed(1)}px, 0)`;
    read.style.opacity = alpha.toFixed(3);
  }
  const set = (n, s, e) => { n.setAttribute('x1', s.x.toFixed(1)); n.setAttribute('y1', s.y.toFixed(1)); n.setAttribute('x2', e.x.toFixed(1)); n.setAttribute('y2', e.y.toFixed(1)); };

  return { update, get value() { return shown; } };
}
