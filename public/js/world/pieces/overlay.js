import { THREE } from '../lib.js';

/**
 * The overlay: one fixed layer above the 3D stage for everything that has to stay
 * crisp while it tracks something moving in the water — fact cards pinned to an
 * animal, their leader lines, rulers, depth ticks.
 *
 * It is screen space on purpose. A CSS3D card riding a swimming whale shears its
 * text with every turn of the body; here a world point is projected each frame and
 * flat HTML/SVG is drawn at it, the way documentary graphics are.
 *
 * The layer is aria-hidden: pages keep the real text in the DOM (articles, <dl>s),
 * and the overlay shows visual copies of it.
 */
const NS = 'http://www.w3.org/2000/svg';
const _v = new THREE.Vector3();

export function createOverlay(parent = document.body) {
  const root = document.createElement('div');
  root.className = 'pieces';
  root.setAttribute('aria-hidden', 'true');
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'pieces__svg');
  svg.innerHTML = `<defs><filter id="pc-glow" x="-50%" y="-50%" width="200%" height="200%">
      <feGaussianBlur stdDeviation="2.2" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
    </filter></defs>`;
  root.appendChild(svg);
  parent.appendChild(root);

  let W = innerWidth, H = innerHeight;
  // phones: docked cards sit this far above the bottom edge (CSS --pieces-dock on <body>, default
  // clears the booking bar; pages with more bottom chrome raise it)
  let dockInset = 96;
  const size = () => {
    W = innerWidth; H = innerHeight; svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    dockInset = parseFloat(getComputedStyle(document.body).getPropertyValue('--pieces-dock')) || 96;
  };
  size();
  addEventListener('resize', size);

  /** world → screen px. `on` is false behind the camera or well off-screen. */
  function project(world, camera, out = {}) {
    _v.copy(world).project(camera);
    out.x = (_v.x * 0.5 + 0.5) * W;
    out.y = (-_v.y * 0.5 + 0.5) * H;
    out.behind = _v.z > 1 || _v.z < -1;
    out.on = !out.behind && _v.x > -1.15 && _v.x < 1.15 && _v.y > -1.15 && _v.y < 1.15;
    return out;
  }

  const el = (tag, cls, attrs = {}) => {
    const n = document.createElementNS(NS, tag);
    if (cls) n.setAttribute('class', cls);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    svg.appendChild(n);
    return n;
  };

  return {
    root, svg, project, el,
    /** phones: the y the next docked card sits above (reset each frame by createPieces) */
    dock: 0,
    resetDock() { this.dock = H - dockInset; },
    get width() { return W; }, get height() { return H; },
    get small() { return W < 760; },
  };
}

/** smoothstep fade for a progress window [a, b] with soft edges of width f */
export function windowFade(p, [a, b], f = 0.015) {
  if (p <= a - f || p >= b + f) return 0;
  const i = Math.min(1, (p - (a - f)) / f), o = Math.min(1, ((b + f) - p) / f);
  const k = Math.min(i, o);
  return k * k * (3 - 2 * k);
}

/** frame-rate independent follow */
export const follow = (cur, target, dt, rate = 12) => cur + (target - cur) * (1 - Math.exp(-dt * rate));
