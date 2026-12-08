import { createWorld } from '../kit.js';
import { createPieces } from '../pieces/index.js';
import { THREE, GLTFLoader, smooth, clamp01 } from '../lib.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

/**
 * /gallery — Section A: "Step Aboard — The Jetliner Tour".
 * A scroll-driven 3D walkthrough of the real 59 ft vessel. This file covers
 * STOPS 1–9 (arrival → hull → bow → foredeck → up the stairs → upper deck →
 * a guest's view → upper helm → mast). Stops 10–20 (aft deck, boarding,
 * interior, engine room, underwater, CTA) arrive in a later step.
 *
 * The camera flies on the kit's path (metres, boat at the world origin, bow = +X,
 * y = 0 the sea surface). Glass fact cards are anchored to the model with amber
 * leaders via the shared pieces overlay, pointed at public/data/boat-hotspots.json.
 * Content obeys the spec's rule: only facts already published on the site.
 */

// Hotspot anchors (metres) — mirrors public/data/boat-hotspots.json so a card can
// point at the real part. Kept inline so the tour needs no extra fetch to place labels.
const A = {
  hull:       [4.53, 2.38, 0.01],
  bow:        [17.16, 2.18, 0.0],
  foredeck:   [14.81, 2.42, 0.02],
  stairs:     [11.46, 4.40, 0.04],
  fb_seats:   [4.22, 4.35, 0.06],
  canopy:     [5.13, 6.08, 0.08],
  life_rings: [4.04, 4.44, 0.05],
  fb_helm:    [8.72, 4.75, 1.50],
  mast:       [5.13, 8.30, 0.04],
};

// STOPS 1–9, re-spanned to fill this page's scroll (0..1). The spec's full-tour
// progress (0..0.44 for these) is preserved as pacing. [p, camPos, lookAt, roll°]
const KEYS = [
  [0.000, [30, 8, 18],   [9, 2, 0],     0],   // 1 · arrival at dawn, wide
  [0.114, [2, 1.9, 13],  [10, 1.4, 0],  0],   // 2 · along the starboard hull
  [0.250, [21, 3.6, 3.2],[17.6, 1.9, 0],0],   // 3 · the bow
  [0.364, [17.2, 3.5, 2.6],[14.0, 2.0, 0],0], // 4 · foredeck lounge
  [0.477, [13.6, 3.4, 3.4],[10.8, 4.3, 0.2],0],// 5 · up the stairs
  [0.614, [11.2, 5.7, 0.2],[3.6, 4.1, 0], 0], // 6 · the upper deck (canopy fades)
  [0.750, [4.3, 5.2, 0.7],[11.5, 5.0, 0.7],0],// 7 · a guest's view, forward
  [0.886, [10.4, 5.1, 2.8],[9.0, 4.3, 1.5],0],// 8 · upper helm
  [1.000, [8.2, 7.8, 4.4],[5.2, 5.9, 0],  0], // 9 · mast & electronics
];

const SCENES = [
  { id: 'arrival', from: 0.00, to: 0.19, go: 0.00 },
  { id: 'hull',    from: 0.19, to: 0.31, go: 0.114 },
  { id: 'bow',     from: 0.31, to: 0.42, go: 0.25 },
  { id: 'deck',    from: 0.42, to: 0.82, go: 0.614 },
  { id: 'helm',    from: 0.82, to: 1.01, go: 0.886 },
];

// Stop 7: a whale spout and a spinner pod off the starboard side, linking the
// tour to the ocean on the rest of the site. Positioned out to +Z (starboard).
const CAST = [
  { pod: 5, path: [[40, -2, 34], [55, -1.5, 30], [70, -3, 38], [58, -4, 54], [36, -3, 50]],
    speed: 4.5, vis: [0.66, 0.84], spread: 2.2, lift: 1.2 },
  { kind: 'humpback', length: 13, path: [[90, -6, 60], [60, -5, 66], [30, -6, 60], [40, -9, 110], [100, -9, 110]],
    speed: 1.8, vis: [0.66, 0.86] },
];

const MODEL = '/models/jetliner-59ft-full.glb';   // the original 59ft model, unprocessed (full vessel)

function loadBoat() {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  return loader.loadAsync(MODEL);
}

export async function boot() {
  const small = matchMedia('(max-width: 759px)').matches;
  let pieces = null, boat = null, canopyMats = [], radar = null, deckEl = null, hud = {};
  const t = { bobT: 0 };

  const world = await createWorld({
    keys: KEYS,
    scenes: SCENES,
    env: 'dawn',
    cast: CAST,
    load: ['dolphin', 'humpback'],
    above: { boat: false, fluke: false, birds: 6 },   // no built-in home-page boat; ours is the subject
    below: { seabed: false },
    cards: { root: '#world' },
    scroll: { mode: 'intro', introVh: small ? 700 : 900, scrub: small ? 1.1 : 1.5 },   // the tour owns the first 900vh; Section B follows
    onFrame(p, dt, time) {
      // past the tour: fade its overlay/HUD as Section B (the photos) scrolls in
      const past = scrollY > (small ? 7 : 9) * innerHeight - innerHeight * 0.15;
      if (past !== t.past) { document.documentElement.classList.toggle('tour-past', past); t.past = past; }
      // living sea: gentle heave / pitch / roll on the whole vessel
      if (boat) {
        t.bobT += dt;
        boat.position.y = Math.sin(t.bobT * 1.1) * 0.04 + Math.sin(t.bobT * 0.7 + 1.3) * 0.02;
        boat.rotation.z = THREE.MathUtils.degToRad(1.2) * Math.sin(t.bobT * 0.8);
        boat.rotation.x = THREE.MathUtils.degToRad(0.8) * Math.sin(t.bobT * 0.6 + 0.5);
      }
      if (radar) radar.rotation.y += dt * (Math.PI * 2 / 8);           // 8 s per turn
      // canopy fades at the upper-deck stops so the camera sees the seats
      if (canopyMats.length) {
        const open = smooth(0.55, 0.64, p) * (1 - smooth(0.80, 0.90, p)); // open across stop 6–7
        const op = 1 - 0.85 * open;
        for (const m of canopyMats) m.opacity = op;
      }
      pieces?.update(p, dt, time);
      // minimal deck-level HUD
      if (deckEl) {
        const y = world.stage.camera.position.y;
        const lvl = y > 5 ? 'Upper deck' : y > 2 ? 'Main deck' : y > 0 ? 'Waterline' : 'Underwater';
        if (hud.lvl !== lvl) { deckEl.textContent = lvl; hud.lvl = lvl; }
      }
    },
  });

  // ---- load the vessel and drop it at the origin ----
  try {
    const gltf = await loadBoat();
    boat = new THREE.Group();
    boat.name = 'JetlinerTour';
    boat.add(gltf.scene);
    world.stage.scene.add(boat);
    gltf.scene.traverse((o) => {
      if (!o.isMesh) return;
      const nm = o.name || '';
      if (/Canopy_Canvas/i.test(nm)) [].concat(o.material).forEach((m) => { if (m) { m.transparent = true; m.depthWrite = false; canopyMats.push(m); } });
      if (/Radar_Dome/i.test(nm)) radar = o;
    });
    // radar may be a parent node rather than the mesh
    if (!radar) gltf.scene.traverse((o) => { if (/^Radar_Dome/i.test(o.name || '')) radar = o; });
  } catch (e) {
    console.warn('[gallery] boat model failed to load', e);
  }

  // ---- HUD refs ----
  deckEl = document.getElementById('deckLevel');

  // ---- anchored fact cards (stops 2–9) ----
  pieces = createPieces(world);
  const at = (k) => (o) => o.set(A[k][0], A[k][1], A[k][2]);
  const label = (k, html, show, side = 'right') => pieces.label({ anchor: at(k), html, show, side });

  // stop 2 · the hull, end to end — a length ruler counting 0 → 59 ft
  pieces.ruler({
    from: (o) => o.set(0.2, 0.6, 2.8), to: (o) => o.set(18.6, 0.6, 2.8),
    meters: 18, label: 'length', show: [0.05, 0.22], grow: [0.07, 0.19], step: 3,
  });
  label('hull', '<b>Purpose-built</b><span>Not a repurposed fishing boat — a dedicated whale-watching vessel.</span>', [0.06, 0.2], 'left');

  // stop 3 · bow
  label('bow', '<b>Bow gear</b><span>Windlass, anchor and bow roller.</span>', [0.19, 0.31]);
  // stop 4 · foredeck
  label('foredeck', '<b>Foredeck lounge</b><span>Cushioned seating up forward.</span>', [0.31, 0.43]);
  // stop 5 · stairs
  label('stairs', '<b>Handrails on every step</b><span>A safe climb to the upper deck.</span>', [0.42, 0.54]);
  // stop 6 · upper deck
  label('fb_seats', '<b>The best seats on the ocean</b><span>Purpose-built upper-deck sightlines.</span>', [0.55, 0.69], 'left');
  label('canopy', '<b>Shade canopy</b><span>Cover from the midday sun.</span>', [0.55, 0.69]);
  label('life_rings', '<b>Life ring stations</b><span>A life jacket for every seat, too.</span>', [0.57, 0.70]);
  // stop 7 · a guest's view
  label('fb_seats', '<b>Open on all sides</b><span>No cabin roof in your way — whales to the horizon.</span>', [0.69, 0.82]);
  // stop 8 · upper helm
  label('fb_helm', '<b>At the helm</b><span>Coxswains ×2, Sri Lanka Tourist Board certified.</span>', [0.82, 0.93], 'left');
  // stop 9 · mast & electronics
  label('mast', '<b>Eyes on the sea</b><span>Radar, GPS and VHF on board.</span>', [0.92, 1.01]);

  // "Skip the tour → Photos"
  document.querySelector('[data-skip-photos]')?.addEventListener('click', (e) => {
    e.preventDefault();
    document.getElementById('photos')?.scrollIntoView({ behavior: world.flags.calm ? 'auto' : 'smooth' });
  });

  return world;
}
