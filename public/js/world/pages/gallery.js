import { createWorld } from '../kit.js';

/**
 * /gallery — a 3D gallery. The tour photos are CSS3D frames hung in the ocean
 * (the [data-at] figures in gallery.html); scrolling flies the camera past them:
 * the vessel shots above the water around the Jetliner, the shots from on board
 * through open blue water, then the booking panel at the end. Every frame opens
 * the lightbox (js/ui.js). The opening shot matches home's, so the hero poster
 * covers the load on both pages.
 */
const KEYS = [
  [0.00, [0, 4, 40], [0, 3, 0], 0],            // dawn surface, the Jetliner off to the right
  [0.10, [0, 3.2, 28], [0, 2, -10], 0],        // the vessel gallery, above water
  [0.22, [0, 2.2, 16], [0, 0.5, -20], 0],
  [0.30, [0, 0, 6], [0, -1, -20], 0],          // breaking the surface
  [0.45, [0, -6, -14], [2, -7, -50], 0],       // aboard gallery, open water
  [0.62, [-2, -11, -40], [0, -13, -76], 0],
  [0.80, [2, -16, -66], [0, -17, -102], 0],
  [1.00, [0, -20, -88], [0, -11, -124], 0],    // final hold, turned up toward the light
];

const SCENES = [
  { id: 'vessel', from: 0, to: 0.3, go: 0.06 },
  { id: 'aboard', from: 0.3, to: 0.9, go: 0.4 },
  { id: 'book', from: 0.9, to: 1.01, go: 1 },
];

const CAST = [
  { pod: 10, path: [[-46, -5, -30], [0, -4, -35], [46, -5.5, -30], [60, -9, -55], [-60, -9, -55]],
    speed: 7.5, vis: [0.26, 0.55], cue: { from: 0.3, to: 0.5, at: [-18, -4.5, -33] }, spread: 3.4 },
  { kind: 'blue', length: 24, path: [[70, -15, -78], [0, -16, -84], [-70, -15, -78], [-70, -20, -140], [70, -20, -140]],
    speed: 2.8, vis: [0.42, 0.75], cue: { from: 0.48, to: 0.7, at: [26, -15.5, -80] } },
  { kind: 'humpback', length: 13, path: [[-56, -19, -100], [0, -18, -106], [56, -19, -100], [50, -24, -150], [-50, -24, -150]],
    speed: 2.5, vis: [0.62, 1.01], cue: { from: 0.68, to: 0.95, at: [-20, -18.5, -103] } },
  { pod: 5, path: [[40, -12, -112], [0, -11, -118], [-40, -12, -112], [-34, -15, -150], [34, -15, -150]],
    speed: 6.5, vis: [0.75, 1.01], cue: { from: 0.8, to: 1.01, at: [16, -11.5, -115] }, spread: 2.2, lift: 1.6 },
];

export async function boot() {
  return createWorld({
    keys: KEYS, scenes: SCENES, env: 'dawn',
    cast: CAST, load: ['dolphin', 'blue', 'humpback'],
    above: { boat: { at: [11, -14], heading: 0.12 }, fluke: { from: 0.12, span: 0.1, at: [-3, -8] }, birds: 7 },
    cards: { root: '#world', chips: { gather: [0.9, 0.95], merge: null }, iso: [0, 0] },
  });
}
