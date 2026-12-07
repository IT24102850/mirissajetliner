import { THREE } from '../lib.js';
import { windowFade, follow } from './overlay.js';

/**
 * DepthColumn — a vertical glowing ruler standing in the water, with depth ticks
 * (0, 100 m, 500 m, 1 km, 2 km, 3 km). The world is not to scale — 3 km straight down
 * would be a void — so real depth maps to world height through authored control
 * points, and the HUD's depth gauge reads the same mapping back (`depthAt`).
 *
 *   createDepthColumn(overlay, {
 *     at: [x, z],                          // where it stands
 *     map: [[0, 0], [100, -12], …],        // [metres, world y], increasing depth
 *     ticks: [0, 100, 500, 1000, 2000, 3000],
 *     show: [p0, p1],
 *   }) → { update(camera, p, dt), depthAt(worldY), yAt(metres) }
 */
const fmt = (m) => (m >= 1000 ? `${(m / 1000).toLocaleString('en', { maximumFractionDigits: 1 })} km` : `${m} m`);

export function createDepthColumn(overlay, opt) {
  const { at: [x, z], map, ticks = [0, 100, 500, 1000, 2000, 3000], show = [0, 1] } = opt;
  const line = overlay.el('line', 'pieces__column');
  const marks = ticks.map((m) => {
    const bar = overlay.el('line', 'pieces__depth-tick');
    const txt = document.createElement('div');
    txt.className = 'pieces__depth';
    txt.textContent = fmt(m);
    overlay.root.appendChild(txt);
    return { m, bar, txt };
  });

  const yAt = (m) => {
    if (m <= map[0][0]) return map[0][1];
    for (let i = 1; i < map.length; i++) {
      if (m <= map[i][0]) { const [m0, y0] = map[i - 1], [m1, y1] = map[i]; return y0 + ((m - m0) / (m1 - m0)) * (y1 - y0); }
    }
    return map[map.length - 1][1];
  };
  const depthAt = (y) => {
    if (y >= map[0][1]) return map[0][0];
    for (let i = 1; i < map.length; i++) {
      if (y >= map[i][1]) { const [m0, y0] = map[i - 1], [m1, y1] = map[i]; return m0 + ((y - y0) / (y1 - y0)) * (m1 - m0); }
    }
    return map[map.length - 1][0];
  };

  const top = new THREE.Vector3(x, yAt(ticks[0]), z), bot = new THREE.Vector3(x, yAt(ticks[ticks.length - 1]), z), V = new THREE.Vector3();
  const a = {}, b = {}, s = {};
  let alpha = 0;

  function update(camera, p, dt = 1 / 60) {
    alpha = follow(alpha, windowFade(p, show), dt, 8);
    const vis = alpha > 0.01;
    line.style.visibility = vis ? 'visible' : 'hidden';
    marks.forEach((k) => { k.bar.style.visibility = k.txt.style.visibility = vis ? 'visible' : 'hidden'; });
    if (!vis) return;
    overlay.project(top, camera, a); overlay.project(bot, camera, b);
    line.setAttribute('x1', a.x.toFixed(1)); line.setAttribute('y1', (a.behind ? -50 : a.y).toFixed(1));
    line.setAttribute('x2', b.x.toFixed(1)); line.setAttribute('y2', (b.behind ? overlay.height + 50 : b.y).toFixed(1));
    line.style.opacity = alpha.toFixed(3);
    for (const k of marks) {
      overlay.project(V.set(x, yAt(k.m), z), camera, s);
      const on = s.on;
      k.bar.style.opacity = k.txt.style.opacity = on ? alpha.toFixed(3) : '0';
      if (!on) continue;
      k.bar.setAttribute('x1', (s.x - 9).toFixed(1)); k.bar.setAttribute('y1', s.y.toFixed(1));
      k.bar.setAttribute('x2', (s.x + 9).toFixed(1)); k.bar.setAttribute('y2', s.y.toFixed(1));
      k.txt.style.transform = `translate3d(${(s.x + 16).toFixed(1)}px, ${(s.y - 9).toFixed(1)}px, 0)`;
    }
  }

  return { update, depthAt, yAt };
}
