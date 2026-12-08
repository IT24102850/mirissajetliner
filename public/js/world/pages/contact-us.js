import { bootDive, crossing } from './dive.js';

/**
 * /contact-us — calm water off the harbour with the Jetliner waiting on the
 * surface; a dolphin pod and a humpback under the panels. Kept light: the form
 * and the map are the point of this page.
 */
const CAST = [
  { pod: 6, path: crossing('shallow', { width: 44 }), speed: 6, vis: [0.14, 0.6], cue: { from: 0.2, to: 0.5, at: [-16, -6.8, -44] }, spread: 2.6 },
  { kind: 'humpback', length: 13, path: crossing('mid', { dir: -1, width: 56, dy: 1 }), speed: 2.4, vis: [0.42, 1.01], cue: { from: 0.5, to: 0.95, at: [20, -13.3, -74] } },
];

export async function boot() {
  return bootDive({
    env: 'dawn',
    cast: CAST,
    load: ['dolphin', 'humpback'],
    above: { boat: { at: [9, -15], heading: 0.22 }, birds: 4 },
  });
}
