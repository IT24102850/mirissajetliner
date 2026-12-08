import { THREE } from './lib.js';

/**
 * A camera flight as data (world units = metres, y = 0 is the sea surface).
 * Each key: [progress, position, look-at, roll°]. Progress inside each segment
 * is eased with easeInOutSine, so the camera settles on every beat and
 * accelerates between them. Pages pass their own KEYS table.
 */
const easeInOutSine = (t) => -(Math.cos(Math.PI * t) - 1) / 2;

export function createPath(keys, { roll = true } = {}) {
  const pos = new THREE.CatmullRomCurve3(keys.map((k) => new THREE.Vector3(...k[1])), false, 'centripetal');
  const look = new THREE.CatmullRomCurve3(keys.map((k) => new THREE.Vector3(...k[2])), false, 'centripetal');
  const n = keys.length - 1;

  /** progress → { u along the curves, segment index, eased local t } */
  function locate(p) {
    if (p <= 0) return { u: 0, i: 0, t: 0 };
    if (p >= 1) return { u: 1, i: n - 1, t: 1 };
    let i = 0;
    while (i < n - 1 && p > keys[i + 1][0]) i++;
    const t = easeInOutSine((p - keys[i][0]) / (keys[i + 1][0] - keys[i][0]));
    return { u: (i + t) / n, i, t };
  }

  /** writes position + look-at for progress p; returns roll in radians */
  function sample(p, outPos, outLook) {
    const { u, i, t } = locate(p);
    pos.getPoint(u, outPos);
    look.getPoint(u, outLook);
    if (!roll) return 0;
    return THREE.MathUtils.degToRad((keys[i][3] || 0) + ((keys[i + 1][3] || 0) - (keys[i][3] || 0)) * t);
  }

  return { keys, sample };
}

/** Scene windows (nav highlight, anchors). `go` = where an anchor flies to. */
export function createScenes(scenes) {
  const at = (p) => scenes.find((s) => p >= s.from && p < s.to) || scenes[scenes.length - 1];
  return { list: scenes, at, byId: (id) => scenes.find((s) => s.id === id) };
}
