import { createWorld } from '../kit.js';
import { blendLook } from '../stage.js';
import { smooth, clamp01, THREE } from '../lib.js';

/**
 * Home — "the voyage": dawn surface → through the window → under the surface →
 * the crossing, the vessel, the crew, aboard → the booking panel at the reef.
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

export const SCENES = [
  { id: 'surface', from: 0, to: 0.24, go: 0 },
  { id: 'crossing', from: 0.24, to: 0.36, go: 0.28 },
  { id: 'vessel', from: 0.36, to: 0.6, go: 0.4 },
  { id: 'crew', from: 0.6, to: 0.72, go: 0.62 },
  { id: 'aboard', from: 0.72, to: 1.01, go: 0.78 },
];

export const CAST = [
  // ---- Shallows (y 0…−12, z 0…−40): spinner pod streaking L→R just under the surface, blue whale deep behind
  { pod: 12, path: [[-46, -5, -22], [0, -4, -27], [46, -5.5, -22], [62, -9, -42], [32, -11, -62], [-32, -11, -62], [-62, -9, -42]],
    speed: 7.5, vis: [0.13, 0.4], cue: { from: 0.15, to: 0.36, at: [-18, -4.5, -25] }, spread: 3.6 },
  { kind: 'blue', length: 24, path: [[-80, -20, -75], [0, -22, -82], [80, -20, -75], [60, -25, -140], [-60, -25, -140]],
    speed: 2.2, vis: [0.2, 0.4], cue: { from: 0.22, to: 0.36, at: [-30, -21, -78] } },
  // ---- Mid-depth (y −12…−28, z −40…−90): blue whale close and huge, a second overhead at 55 %,
  //      sperm + Bryde's mid-ground, small dolphin groups in the shafts
  { kind: 'blue', length: 24, path: [[60, -17, -72], [0, -18, -76], [-60, -17, -72], [-70, -22, -135], [70, -22, -135]],
    speed: 3.2, vis: [0.33, 0.5], cue: { from: 0.35, to: 0.48, at: [26, -17.5, -74] } },
  { kind: 'blue', length: 24, path: [[-60, -13, -84], [0, -12.5, -88], [60, -13, -84], [60, -9, -150], [-60, -9, -150]],
    speed: 2.8, vis: [0.47, 0.63], cue: { from: 0.49, to: 0.6, at: [-20, -12.8, -86] } },
  { kind: 'orca', length: 8, path: [[-55, -24, -92], [0, -25, -97], [55, -24, -92], [40, -30, -150], [-40, -30, -150]],
    speed: 3.2, vis: [0.35, 0.62], cue: { from: 0.36, to: 0.58, at: [-20, -24.5, -95] } },
  { kind: 'humpback', length: 13, path: [[52, -12, -86], [0, -11, -91], [-52, -12, -86], [-40, -14, -140], [40, -14, -140]],
    speed: 2.6, vis: [0.35, 0.6], cue: { from: 0.36, to: 0.58, at: [18, -11.5, -89] } },
  { pod: 5, path: [[-22, -15, -58], [-6, -13, -64], [10, -16, -60], [24, -14, -70], [8, -17, -80], [-14, -15, -76]],
    speed: 6, vis: [0.33, 0.6], cue: { from: 0.35, to: 0.58, at: [-6, -13, -64] }, spread: 2.2, lift: 2 },
  // ---- Deep (y −28…−42, z −90…−140): humpback in the haze, two formations at different depths
  { kind: 'humpback', length: 14, path: [[-56, -33, -128], [0, -31, -133], [56, -33, -128], [56, -38, -185], [-56, -38, -185]],
    speed: 2.4, vis: [0.56, 0.76], cue: { from: 0.59, to: 0.74, at: [-20, -32, -131] } },
  { pod: 5, path: [[-38, -30, -110], [0, -28, -115], [38, -30, -110], [32, -33, -150], [-32, -33, -150]],
    speed: 7, vis: [0.56, 0.76], cue: { from: 0.59, to: 0.74, at: [-18, -29, -113] }, spread: 2.6 },
  { pod: 4, path: [[42, -38, -120], [0, -39, -125], [-42, -38, -120], [-32, -40, -160], [32, -40, -160]],
    speed: 6.5, vis: [0.56, 0.76], cue: { from: 0.59, to: 0.74, at: [20, -38.5, -123] }, spread: 2.4 },
  // ---- Reef & finale (z −140…−180): a gathering of dolphins, blue whale gliding overhead near the light
  { pod: 6, path: [[-30, -26, -145], [0, -24, -150], [30, -26, -145], [20, -30, -175], [-20, -30, -175]],
    speed: 6, vis: [0.72, 0.95], cue: { from: 0.74, to: 0.9, at: [-14, -25, -148] }, spread: 2.4 },
  { pod: 6, path: Array.from({ length: 10 }, (_, i) => { const a = (i / 10) * Math.PI * 2; return [12 + Math.cos(a) * 6, -18 + Math.sin(a * 2) * 2.2, -170 + Math.sin(a) * 6]; }),
    speed: 5.5, vis: [0.8, 1.01], spread: 1.4, lift: 1.6 },
  { kind: 'blue', length: 24, path: [[-62, -4, -172], [0, -3.5, -177], [62, -4, -172], [62, -2, -235], [-62, -2, -235]],
    speed: 2.6, vis: [0.82, 1.01], cue: { from: 0.85, to: 1.01, at: [-26, -3.8, -175] } },
];

// The finale (p > 0.72) lifts the deep water back to turquoise; the surface light warms to amber on the final hold.
const FINALE = ['#1f7fa0', 0.019, 1.5, 0.7, 0.72, 1.1, 0.95];
const AMBER = new THREE.Color('#ffc98a');
function look(p, L, under) {
  blendLook(L, FINALE, smooth(0.72, 0.86, p));
  if (p > 0.74) L.rayTint = '#8ff5ee';
  L.scatter = under ? 0.05 + 0.1 * smooth(0.8, 1, p) : 0;
  L.scatterCol.lerp(AMBER, smooth(0.9, 1, p));
}

const last = new WeakMap();
function put(el, k, v) {
  let m = last.get(el); if (!m) last.set(el, (m = {}));
  if (m[k] === v) return false;
  m[k] = v; el.style.setProperty(k, v); return true;
}

export async function boot() {
  const { createFleetViewer } = await import('../fleet-viewer.js');
  const timeline = document.getElementById('timeline');
  const tlRows = timeline ? [...timeline.children] : [];
  const map = document.querySelector('.map');
  const corner = document.querySelector('.cta-panel__corner');
  let fleet = null, small = false;

  const world = await createWorld({
    keys: KEYS, scenes: SCENES, env: 'dawn',
    cast: CAST, load: ['dolphin', 'blue', 'humpback', 'orca'],   // in order of first appearance
    above: { boat: { at: [11, -14], heading: 0.12 }, fluke: { from: 0.11, span: 0.1, at: [-3, -8] }, birds: 7 },
    look,
    cards: { root: '#world', chips: { gather: [0.7, 0.78], merge: [0.84, 0.9] }, iso: [0, 0.08] },
    onFrame(p, dt, time) {
      // custom properties restyle their whole subtree: write only on change, and only where seen
      if (timeline) {
        const f = clamp01((p - 0.245) / (0.34 - 0.245));
        if (put(timeline, '--fill', f.toFixed(3))) tlRows.forEach((li, i) => li.classList.toggle('is-reached', f >= i / (tlRows.length - 1) - 0.001));
      }
      if (map) put(map, '--draw', smooth(small ? 0.69 : 0.585, small ? 0.715 : 0.625, p).toFixed(3));
      if (corner && p > 0.8) put(corner, '--sweep', `${(90 + Math.sin(time * 0.6) * 40).toFixed(0)}deg`);
      fleet?.update(time, p > 0.34 && p < 0.55);
    },
  });
  small = world.flags.small;
  fleet = createFleetViewer(document.getElementById('fleetCanvas'), document.getElementById('fleetCard'), { small });
  return world;
}
