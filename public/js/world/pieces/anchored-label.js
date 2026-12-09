import { THREE } from '../lib.js';
import { windowFade, follow } from './overlay.js';

/**
 * AnchoredLabel — a glass fact card tied by a thin amber leader (with a glowing dot)
 * to a point on an animal's body. It tracks the point as the animal swims and fades
 * in and out with scroll progress.
 *
 *   createAnchoredLabel(overlay, {
 *     el | html,          // card content: an element (cloned — the original stays in the
 *                         // accessible article) or an HTML string
 *     anchor(out),        // writes the world point into `out`, e.g.
 *                         //   (o) => whale.body.point(0.62, -0.06, 0, o)   (the chest)
 *     side: 'right',      // which side of the point the card sits on (desktop)
 *     show: [p0, p1],     // progress window (fade: its soft edge width)
 *     when(p) → 0..1,     // or decide visibility yourself (overrides show)
 *     gap: 150,           // px from the point to the card (desktop; shorter on phones)
 *     rise: 0,            // px to lift the card above the point
 *     className,          // extra classes on the card
 *   }) → { card, update(camera, p, dt), visible }
 *
 * Phones: cards dock at the bottom of the screen, stacking upward when two are up at
 * once, and the leader runs up to the point.
 */
let serial = 0;
export function createAnchoredLabel(overlay, opt) {
  const { anchor, side = 'right', show = [0, 1], gap = 150, rise = 0, fade = 0.015 } = opt;
  const card = document.createElement('div');
  card.className = `glass-card glass-card--dark anchored ${opt.className || ''}`;
  if (opt.el) {
    const c = opt.el.cloneNode(true);
    c.removeAttribute('id');
    c.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'));
    card.appendChild(c);
  } else card.innerHTML = opt.html || '';
  overlay.root.appendChild(card);

  const leader = overlay.el('path', 'pieces__leader');
  const halo = overlay.el('circle', 'pieces__dot-halo', { r: 9 });
  const dot = overlay.el('circle', 'pieces__dot', { r: 3.2, filter: 'url(#pc-glow)' });
  card.dataset.pc = leader.dataset.pc = dot.dataset.pc = String(++serial);   // pairs them up for QA

  const world = new THREE.Vector3();
  const scr = {};
  let w = 0, h = 0, measured = false;
  let cx = null, cy = null, alpha = 0;
  // sized by a ResizeObserver: reading offsetWidth in the frame loop (after the frame's style
  // writes) forced a layout every frame for as long as a card measured 0
  new ResizeObserver(([e]) => {
    const b = e.borderBoxSize && e.borderBoxSize[0];
    w = b ? b.inlineSize : card.offsetWidth; h = b ? b.blockSize : card.offsetHeight; measured = w > 0;
  }).observe(card);

  function update(camera, p, dt = 1 / 60) {
    const want = opt.when ? opt.when(p) : windowFade(p, show, fade);
    if (want > 0) { anchor(world); overlay.project(world, camera, scr); }
    const target = want > 0 && scr.on ? want : 0;
    alpha = follow(alpha, target, dt, target > alpha ? 9 : 14);
    const vis = alpha > 0.01;
    card.style.visibility = leader.style.visibility = dot.style.visibility = halo.style.visibility = vis ? 'visible' : 'hidden';
    if (!vis) { cx = null; return; }

    const W = overlay.width, H = overlay.height, m = 16;
    let tx, ty, ax, ay;           // card top-left, leader attach point on the card
    if (overlay.small) {
      // dock: cards stack up from the bottom of the screen (overlay.dock is reset every
      // frame), centred under the point as far as the edges allow
      tx = Math.min(W - w - m, Math.max(m, scr.x - w / 2));
      ty = Math.max(scr.y + 40, overlay.dock - h);
      overlay.dock = ty - 10;
      ax = Math.min(tx + w - 24, Math.max(tx + 24, scr.x)); ay = ty;
    } else {
      const right = side === 'right' ? scr.x + gap : scr.x - gap - w;
      tx = Math.min(W - w - m, Math.max(m, right));
      ty = Math.min(H - h - m - 80, Math.max(m + 72, scr.y - h / 2 - rise));
      ax = side === 'right' ? tx : tx + w; ay = ty + Math.min(h - 18, Math.max(18, scr.y - ty));
    }
    // ease the card (the point itself is drawn exactly where it is)
    if (cx === null) { cx = tx; cy = ty; }
    cx = follow(cx, tx, dt, 10); cy = follow(cy, ty, dt, 10);
    const ddx = cx - tx, ddy = cy - ty;
    ax += ddx; ay += ddy;

    card.style.transform = `translate3d(${cx.toFixed(1)}px, ${cy.toFixed(1)}px, 0)`;
    card.style.opacity = alpha.toFixed(3);
    // elbow leader: from the dot, a short diagonal, then level into the card
    const ex = overlay.small ? scr.x : scr.x + (ax - scr.x) * 0.45;
    const ey = overlay.small ? ay - 10 : ay;
    leader.setAttribute('d', `M${scr.x.toFixed(1)} ${scr.y.toFixed(1)} L${ex.toFixed(1)} ${ey.toFixed(1)} L${ax.toFixed(1)} ${ay.toFixed(1)}`);
    leader.style.opacity = alpha.toFixed(3);
    for (const c of [dot, halo]) { c.setAttribute('cx', scr.x.toFixed(1)); c.setAttribute('cy', scr.y.toFixed(1)); c.style.opacity = alpha.toFixed(3); }
  }

  return { card, update, get visible() { return alpha > 0.01; }, get screen() { return scr; } };
}
