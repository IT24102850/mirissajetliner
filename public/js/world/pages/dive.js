import { createWorld } from '../kit.js';

/**
 * Template B, scroll-driven: the glass panels scroll over a live ocean and the
 * WHOLE page scroll flies the camera (calm surface → through the waterline →
 * open blue water → the deep), so every content page is a dive, not a backdrop.
 * Used by /activities, /research, /contact-us. Forms keep working: rendering
 * pauses while a field has focus.
 *
 * The camera reaches the waterline at ~16 %, which is inside the 120vh intro on
 * every page these configs are written for; panels ride over open water after that.
 */
export const DIVE = [
  [0.00, [0, 2.6, 26], [0, 1.4, -20], 0],      // calm surface, looking out to sea
  [0.10, [0, 1.2, 14], [0, -1, -20], 0],       // gliding down toward the water
  [0.16, [0, 0, 8], [0, -1.5, -24], 0],        // breaking the surface
  [0.35, [0, -6, -10], [2, -7, -45], 0],       // just under: the first animals cross
  [0.60, [-3, -13, -38], [0, -15, -75], 0],    // open blue water
  [0.85, [2, -20, -62], [0, -21, -100], 0],    // deeper, the light thinning
  [1.00, [0, -24, -76], [0, -22, -115], 0],    // final hold, looking up toward the light
];

/** Animal paths cross the camera's view at three depth bands of the DIVE path. */
export const BANDS = {
  shallow: { y: -6.5, z: -42 },    // seen from p ≈ 0.2 – 0.5
  mid: { y: -14, z: -72 },         // p ≈ 0.45 – 0.75
  deep: { y: -21, z: -98 },        // p ≈ 0.7 – 1
};

/** A left↔right loop across a band: out in front, back behind (out of view). */
export function crossing(band, { dir = 1, width = 60, dy = 0, dz = 0 } = {}) {
  const { y, z } = BANDS[band];
  const s = dir;
  return [[-width * s, y + dy, z + dz], [0, y + dy - 0.5, z + dz - 4], [width * s, y + dy, z + dz],
    [width * 0.9 * s, y + dy - 4, z + dz - 50], [-width * 0.9 * s, y + dy - 4, z + dz - 50]];
}

export function bootDive({ keys = DIVE, env = 'calm', cast = [], load = [], above = {}, below = {}, scenes, look, onFrame }) {
  const small = matchMedia('(max-width: 759px), (max-height: 500px) and (pointer: coarse)').matches;
  return createWorld({
    keys, scenes, env, cast, load, look, onFrame,
    above: { boat: false, fluke: false, birds: 4, ...above },
    below: { seabed: false, bubbles: [[-6, -20], [7, -28], [-11, -40], [12, -52], [-4, -70], [9, -88]], ...below },
    scroll: { mode: 'journey', scrub: small ? 0.8 : 1.2 },
    fps: small ? 30 : 0,
    pauseOnInput: true,
    drift: 0.45,
  });
}
