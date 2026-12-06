import * as THREE from 'https://esm.sh/three@0.160.0';

/**
 * Upper-deck passenger seats for the Jetliner.
 *
 * The photogrammetry scan turns the real seats into unreadable blobs, so
 * tools/glb/jetliner-strip.json cuts them out of the GLB and these take their
 * place: moulded blue plastic shells with slotted backs on painted tube
 * frames, in rows either side of a centre aisle, facing the bow.
 *
 * ROWS/SEAT_Z/deck heights are in the scan's own units (the boat is 1.15
 * long, bow at -x, measured off the upper-deck floor); the geometry below is
 * in metres, which is what the scene uses once the model is scaled to 15 m.
 */

// Row x and the deck height under it, straight off the scan's floor plane.
const ROWS = [
  { x: -0.225, deck: 0.2743 },
  { x: -0.172, deck: 0.2733 },
  { x: -0.119, deck: 0.2714 },
  { x: -0.066, deck: 0.2687 },
  { x: -0.013, deck: 0.2660 },
  // The companionway and its surround break the rows amidships.
  { x: 0.078, deck: 0.2591 },
  { x: 0.131, deck: 0.2561 },
  { x: 0.184, deck: 0.2527 },
];
const SEAT_Z = [-0.0985, -0.0585, 0.0585, 0.0985]; // two a side, aisle down the middle

const W = 0.44;        // shell width
const PAN_Y = 0.41;    // seat pan top above the deck
const PAN_D = 0.40;    // pan depth
const BACK_H = 0.34;   // backrest height above the pan
const SINK = 0.015;    // base set into the deck so the slope never shows a gap

// ---------------------------------------------------------------------------
function roundedRect(w, h, r, cx = 0, cy = 0) {
  const s = new THREE.Shape();
  const x0 = cx - w / 2, x1 = cx + w / 2, y0 = cy - h / 2, y1 = cy + h / 2;
  s.moveTo(x0 + r, y0);
  s.lineTo(x1 - r, y0); s.quadraticCurveTo(x1, y0, x1, y0 + r);
  s.lineTo(x1, y1 - r); s.quadraticCurveTo(x1, y1, x1 - r, y1);
  s.lineTo(x0 + r, y1); s.quadraticCurveTo(x0, y1, x0, y1 - r);
  s.lineTo(x0, y0 + r); s.quadraticCurveTo(x0, y0, x0 + r, y0);
  return s;
}

function roundedHole(w, h, r, cx, cy) {
  const p = new THREE.Path();
  const x0 = cx - w / 2, x1 = cx + w / 2, y0 = cy - h / 2, y1 = cy + h / 2;
  p.moveTo(x0 + r, y0);
  p.lineTo(x1 - r, y0); p.quadraticCurveTo(x1, y0, x1, y0 + r);
  p.lineTo(x1, y1 - r); p.quadraticCurveTo(x1, y1, x1 - r, y1);
  p.lineTo(x0 + r, y1); p.quadraticCurveTo(x0, y1, x0, y1 - r);
  p.lineTo(x0, y0 + r); p.quadraticCurveTo(x0, y0, x0 + r, y0);
  return p;
}

const shell = (shape, thick) => new THREE.ExtrudeGeometry(shape, {
  depth: thick, bevelEnabled: true, bevelThickness: 0.016, bevelSize: 0.016, bevelSegments: 3, curveSegments: 8,
});

// Concatenate transformed parts into one non-indexed geometry.
function merge(parts) {
  let n = 0;
  for (const [g] of parts) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3);
  let o = 0;
  const nm = new THREE.Matrix3();
  for (const [g, m] of parts) {
    const gg = g.index ? g.toNonIndexed() : g;
    const p = gg.attributes.position.array, q = gg.attributes.normal.array;
    nm.getNormalMatrix(m);
    const v = new THREE.Vector3();
    for (let i = 0; i < p.length; i += 3) {
      v.set(p[i], p[i + 1], p[i + 2]).applyMatrix4(m);
      pos[o + i] = v.x; pos[o + i + 1] = v.y; pos[o + i + 2] = v.z;
      v.set(q[i], q[i + 1], q[i + 2]).applyMatrix3(nm).normalize();
      nrm[o + i] = v.x; nrm[o + i + 1] = v.y; nrm[o + i + 2] = v.z;
    }
    o += p.length;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  out.computeBoundingSphere();
  return out;
}

const M = (pos, rot) => {
  const m = new THREE.Matrix4();
  if (rot) m.makeRotationFromEuler(new THREE.Euler(rot[0], rot[1], rot[2]));
  m.setPosition(pos[0], pos[1], pos[2]);
  return m;
};

/** One seat, facing -x (the bow), its feet at y = 0. */
export function seatGeometries() {
  const panTop = PAN_Y - SINK;
  // Pan: drawn flat in (x = fore-aft, v = athwartships), then laid down.
  const panG = shell(roundedRect(PAN_D, W, 0.06, -PAN_D / 2 + 0.1, 0), 0.045);
  panG.rotateX(-Math.PI / 2);

  // Backrest: drawn in (u = athwartships, v = height) with the moulded slots
  // of the real seats, extruded through its thickness, stood up and leant back.
  const back = roundedRect(W - 0.01, BACK_H, 0.07, 0, BACK_H / 2);
  for (const z of [-0.105, 0, 0.105]) back.holes.push(roundedHole(0.035, BACK_H - 0.16, 0.017, z, BACK_H / 2));
  const backG = shell(back, 0.038);
  backG.rotateY(Math.PI / 2);
  const tilt = new THREE.Matrix4().makeRotationZ(-0.2);
  tilt.setPosition(0.15, panTop - 0.03, 0);

  // Low side cheeks along the pan edges, so a row reads as separate seats
  // rather than one long bench. Drawn in (fore-aft, height), thickness across.
  const cheek = shell(roundedRect(0.3, 0.075, 0.03, -0.04, 0), 0.026);

  const plastic = merge([
    [panG, M([0, panTop - 0.045, 0])],
    [backG, tilt],
    [cheek, M([0, panTop + 0.022, -W / 2])],
    [cheek, M([0, panTop + 0.022, W / 2 - 0.026])],
  ]);

  // Frame: four legs, a kick rail each side and a cross rail, in painted tube.
  const leg = new THREE.CylinderGeometry(0.017, 0.017, panTop, 10, 1);
  const side = new THREE.CylinderGeometry(0.013, 0.013, 0.26, 8, 1);
  const cross = new THREE.CylinderGeometry(0.013, 0.013, W - 0.1, 8, 1);
  const lz = W / 2 - 0.05;
  const parts = [];
  for (const z of [-lz, lz]) {
    for (const x of [-0.13, 0.13]) parts.push([leg, M([x, panTop / 2, z])]);
    parts.push([side, M([0, 0.12, z], [0, 0, Math.PI / 2])]);
  }
  parts.push([cross, M([-0.13, 0.12, 0], [Math.PI / 2, 0, 0])]);
  const frame = merge(parts);
  return { plastic, frame };
}

/**
 * Build the seat rows and return a group in `boat` space (metres).
 * `model` is the loaded GLB root, whose local space is the scan's units.
 */
export function buildDeckSeats(model, boat) {
  const { plastic, frame } = seatGeometries();
  const spots = [];
  const v = new THREE.Vector3();
  model.updateMatrixWorld(true);
  boat.updateMatrixWorld(true);
  for (const row of ROWS) {
    for (const z of SEAT_Z) {
      v.set(row.x, row.deck, z);
      model.localToWorld(v);
      boat.worldToLocal(v);
      spots.push(v.clone());
    }
  }

  const blue = new THREE.MeshPhysicalMaterial({
    color: '#2f5da4', roughness: 0.38, metalness: 0, clearcoat: 0.7, clearcoatRoughness: 0.25,
    transparent: true, opacity: 0,
  });
  const steel = new THREE.MeshPhysicalMaterial({
    color: '#cfd6d9', roughness: 0.42, metalness: 0.35, transparent: true, opacity: 0,
  });

  const group = new THREE.Group();
  group.name = 'deckSeats';
  const m = new THREE.Matrix4();
  for (const [geo, mat] of [[plastic, blue], [frame, steel]]) {
    const inst = new THREE.InstancedMesh(geo, mat, spots.length);
    inst.frustumCulled = false;
    spots.forEach((p, i) => inst.setMatrixAt(i, m.identity().setPosition(p)));
    inst.instanceMatrix.needsUpdate = true;
    group.add(inst);
  }
  return group;
}
