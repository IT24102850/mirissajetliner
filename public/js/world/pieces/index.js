/**
 * The 3D pieces every page and blog chapter builds on.
 *
 *   import { createPieces } from '/js/world/pieces/index.js';
 *   const pieces = createPieces(world);              // after createWorld() resolves
 *   pieces.label({ anchor: (o) => whale.body.point(0.6, -0.05, 0, o), html: '…', show: [0.1, 0.2] });
 *   pieces.ruler({ from, to, meters: 30, show: [0.1, 0.25], grow: [0.12, 0.2] });
 *   pieces.depth({ at: [x, z], map: [[0, 0], [1000, -40], [3000, -70]] });
 *   pieces.sonar({ anchor, dir, show: [0.3, 0.4] });
 *   …and in the page's onFrame: pieces.update(p, dt, time)
 *
 * StatusRing and MapCard are plain DOM (no WebGL) — import them directly where a page
 * or the static fallback needs them, or hand their `el` to pieces.label({ el }).
 */
import { createOverlay } from './overlay.js';
import { createAnchoredLabel } from './anchored-label.js';
import { createScaleRuler } from './scale-ruler.js';
import { createDepthColumn } from './depth-column.js';
import { createSonarRings } from './sonar-rings.js';

export { createStatusRing, IUCN } from './status-ring.js';
export { createMapCard, PLACES, project as mapProject } from './map-card.js';
export { createOverlay, createAnchoredLabel, createScaleRuler, createDepthColumn, createSonarRings };

export function createPieces(world, { parent = document.body } = {}) {
  const { stage } = world;
  const camera = stage.camera;
  const overlay = createOverlay(parent);
  const flat = [];   // overlay pieces: update(camera, p, dt)
  const deep = [];   // 3D pieces: update(camera, p, dt, time)
  const add = (list, piece) => { list.push(piece); return piece; };

  return {
    overlay,
    label: (o) => add(flat, createAnchoredLabel(overlay, o)),
    ruler: (o) => add(flat, createScaleRuler(overlay, o)),
    depth: (o) => add(flat, createDepthColumn(overlay, o)),
    sonar: (o) => add(deep, createSonarRings(stage.water || stage.scene, o)),
    /** anything else with update(camera, p, dt, time) */
    add: (piece) => add(flat, piece),
    update(p, dt, time) {
      for (const x of deep) x.update(camera, p, dt, time);
      // the overlay reads the camera after stage.render() moved it this frame
      overlay.resetDock();
      for (const x of flat) x.update(camera, p, dt, time);
    },
  };
}
