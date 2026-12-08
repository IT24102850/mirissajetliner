import { bootDive, crossing } from './dive.js';

/**
 * /research — the species the crew records, met in the order of depth: a
 * spinner pod near the surface, a Bryde's and a sperm whale in open water,
 * a blue whale gliding through the deep.
 */
const CAST = [
  { pod: 6, path: crossing('shallow', { dir: -1, width: 44 }), speed: 6.5, vis: [0.14, 0.48], cue: { from: 0.18, to: 0.42, at: [16, -6.8, -44] }, spread: 2.6 },
  { kind: 'bryde', length: 13, path: crossing('mid', { width: 58, dy: 2 }), speed: 2.8, vis: [0.34, 0.74], cue: { from: 0.4, to: 0.68, at: [-22, -11.5, -74] } },
  { kind: 'sperm', length: 14, path: crossing('mid', { dir: -1, width: 64, dy: -4, dz: -14 }), speed: 2.2, vis: [0.4, 0.82], cue: { from: 0.46, to: 0.76, at: [26, -17.5, -88] } },
  { kind: 'blue', length: 24, path: crossing('deep', { width: 82, dz: -10 }), speed: 2.3, vis: [0.6, 1.01], cue: { from: 0.66, to: 0.98, at: [-30, -21, -108] } },
];

export async function boot() {
  return bootDive({
    env: 'dawn',
    cast: CAST,
    load: ['dolphin', 'bryde', 'blue'],
  });
}
