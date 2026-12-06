import { THREE } from './lib.js';

/**
 * The single unbroken camera flight, as data (world units = metres,
 * y = 0 is the sea surface). Each key: [progress, position, look-at, roll°].
 * Progress inside each segment is eased with easeInOutSine, so the camera
 * settles on every beat and accelerates between them.
 */
export const KEYS = [
  [0.00, [0, 4, 40], [0, 3, 0], 0],            // Scene 1 · dawn surface, hero window at z = 20
  [0.08, [0, 3, 26], [0, 1, -10], 0],          // push-in through the window
  [0.15, [0, 1, 12], [0, -2, -20], 0],         // tilting down to the water
  [0.20, [0, 0, 6], [0, -1, -20], 0],          // breaking the surface: waterline across mid-screen
  [0.28, [0, -5, -10], [2, -3, -40], 0],       // Scene 2 · the crossing
  [0.40, [4, -14, -45], [0, -18, -80], 0],     // Scene 3 · the vessel
  [0.55, [-3, -22, -75], [0, -24, -110], 3],   // whale overhead, a 3° roll
  [0.62, [-4, -30, -95], [0, -32, -130], 0],   // Scene 4 · the crew
  [0.78, [0, -36, -130], [0, -20, -160], 0],   // Scene 5 · the shallows of the reef
  [0.90, [0, -30, -150], [0, -10, -175], 0],   // turning up toward the light
  [1.00, [0, -26, -158], [0, -5, -178], 0],    // final hold
];

const pos = new THREE.CatmullRomCurve3(KEYS.map((k) => new THREE.Vector3(...k[1])), false, 'centripetal');
const look = new THREE.CatmullRomCurve3(KEYS.map((k) => new THREE.Vector3(...k[2])), false, 'centripetal');
const n = KEYS.length - 1;
const easeInOutSine = (t) => -(Math.cos(Math.PI * t) - 1) / 2;

/** progress → { u along the curves, segment index, eased local t } */
function locate(p) {
  if (p <= 0) return { u: 0, i: 0, t: 0 };
  if (p >= 1) return { u: 1, i: n - 1, t: 1 };
  let i = 0;
  while (i < n - 1 && p > KEYS[i + 1][0]) i++;
  const t = easeInOutSine((p - KEYS[i][0]) / (KEYS[i + 1][0] - KEYS[i][0]));
  return { u: (i + t) / n, i, t };
}

export function sampleCamera(p, outPos, outLook) {
  const { u, i, t } = locate(p);
  pos.getPoint(u, outPos);
  look.getPoint(u, outLook);
  return THREE.MathUtils.degToRad(KEYS[i][3] + (KEYS[i + 1][3] - KEYS[i][3]) * t); // roll
}

/** Scene windows (nav highlight, anchors, look). `go` = where an anchor flies to. */
export const SCENES = [
  { id: 'surface', from: 0, to: 0.24, go: 0 },
  { id: 'crossing', from: 0.24, to: 0.36, go: 0.28 },
  { id: 'vessel', from: 0.36, to: 0.6, go: 0.4 },
  { id: 'crew', from: 0.6, to: 0.72, go: 0.62 },
  { id: 'aboard', from: 0.72, to: 1.01, go: 0.78 },
];
export const sceneAt = (p) => SCENES.find((s) => p >= s.from && p < s.to) || SCENES[SCENES.length - 1];
