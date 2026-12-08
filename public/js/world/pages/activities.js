import { bootDive, crossing } from './dive.js';

/**
 * /activities — the Jetliner on the surface in the opening shot, then a dive past
 * what the tours go out for: spinner dolphins just under the surface, a humpback in
 * open water, a blue whale and a second pod in the deep.
 */
const CAST = [
  { pod: 8, path: crossing('shallow', { width: 46 }), speed: 7, vis: [0.14, 0.5], cue: { from: 0.18, to: 0.42, at: [-18, -6.8, -44] }, spread: 3 },
  { kind: 'humpback', length: 13, path: crossing('mid', { dir: -1, width: 56, dy: 1 }), speed: 2.6, vis: [0.36, 0.78], cue: { from: 0.42, to: 0.7, at: [20, -13.3, -74] } },
  { kind: 'blue', length: 24, path: crossing('deep', { width: 80, dz: -12 }), speed: 2.4, vis: [0.62, 1.01], cue: { from: 0.66, to: 0.95, at: [-28, -21, -110] } },
  { pod: 5, path: crossing('deep', { dir: -1, width: 40, dy: 3, dz: 6 }), speed: 6, vis: [0.66, 1.01], cue: { from: 0.7, to: 0.95, at: [14, -18, -92] }, spread: 2.2, lift: 1.6 },
];

export async function boot() {
  return bootDive({
    env: 'dawn',
    cast: CAST,
    load: ['dolphin', 'humpback', 'blue'],
    above: { boat: { at: [10, -16], heading: 0.18 }, birds: 6 },
  });
}
