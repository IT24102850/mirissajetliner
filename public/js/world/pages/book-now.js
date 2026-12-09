import { createWorld } from '../kit.js';

/**
 * /book-now — Template B. The intro (first 120vh, 80vh on phones) is a short
 * flight from the calm surface into the water; after that the camera holds
 * and drifts while the glass panels scroll over it. 30 fps, paused while a
 * form field (or the booking iframe) has focus. Nothing here may touch the
 * booking section: it sits in a solid container outside this canvas.
 */
const KEYS = [
  [0.00, [0, 2.6, 26], [0, 1.4, -20], 0],     // calm surface, looking out to sea
  [0.40, [0, 1.2, 14], [0, -1, -20], 0],      // gliding down toward the water
  [0.60, [0, 0, 8], [0, -1.5, -24], 0],       // breaking the surface
  [1.00, [0, -7, -8], [0, -8, -40], 0],       // open blue water, where the page holds
];

const CAST = [
  // a small pod crossing in front of the hold position, looping slowly
  { pod: 5, path: [[-34, -8, -30], [-8, -6.5, -34], [18, -8.5, -31], [36, -10, -44], [10, -12, -56], [-22, -11, -52]],
    speed: 4.2, vis: [0.5, 1.01], cue: { from: 0.55, to: 0.8, at: [-8, -6.5, -34] }, spread: 2.4, lift: 1.4 },
  // a humpback far out in the haze
  { kind: 'humpback', length: 14, path: [[60, -16, -80], [0, -15, -86], [-60, -16, -80], [-60, -20, -130], [60, -20, -130]],
    speed: 1.6, vis: [0.6, 1.01] },
];

export async function boot() {
  const small = matchMedia('(max-width: 759px), (max-height: 500px) and (pointer: coarse)').matches;
  await createWorld({
    keys: KEYS,
    env: 'calm',
    cast: CAST,
    load: ['dolphin', 'humpback'],
    above: { boat: false, fluke: false, birds: 4 },
    below: { seabed: false, bubbles: [[-6, -20], [7, -28], [-11, -40], [12, -52]] },
    scroll: { mode: 'intro', introVh: small ? 80 : 120, scrub: 1 },
    fps: 30,
    pauseOnInput: true,
    drift: 0.6,
  });
}
