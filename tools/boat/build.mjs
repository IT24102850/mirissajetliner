/**
 * Boat asset pipeline — `npm run boat`
 *
 *   public/models/source/Mirissa_Jetliner_59ft.glb   (Blender export, 1,251 meshes; never loaded by the site)
 *     → public/models/web/jetliner-59ft.glb            full boat, interior included
 *     → public/models/web/jetliner-59ft-exterior.glb   what's visible from outside; every page's boat
 *     → public/data/boat-hotspots.json                 feature centres / sizes / anchors + interior lights
 *
 * Zone-preserving: each zone (tools/boat/zones.mjs) is a named node under
 * Boat_Root_SeaMotion; inside it, static parts are joined into one primitive per
 * material. Moving parts are kept: source pivots (hinges, wheel/rudder/throttle
 * pivots, propellers) keep their transform so they rotate about the real axle;
 * the rest are named leaves or named groups. Glass loses KHR_materials_transmission
 * (an extra full-scene render in three.js) for plain alpha blending.
 *
 * Model axes are kept: +X stern→bow, +Y up (waterline y = 0), Z across the beam.
 * The static tilt on Boat_Root_SeaMotion is reset: the site animates the sea motion.
 */
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { join, weld, dedup, prune, quantize, meshopt, simplifyPrimitive, getBounds } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder, MeshoptSimplifier } from 'meshoptimizer';
import fs from 'node:fs';
import path from 'node:path';
import { zoneOf, INTERIOR, PIVOTS, KEEP, GROUPS, GLASS, FEATURES, SEAT } from './zones.mjs';

await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready, MeshoptSimplifier.ready]);

const SRC = 'public/models/source/Mirissa_Jetliner_59ft.glb';
const OUT_FULL = 'public/models/web/jetliner-59ft.glb';
const OUT_EXT = 'public/models/web/jetliner-59ft-exterior.glb';
const HOTSPOTS = 'public/data/boat-hotspots.json';

// Simplification (meshopt; [ratio, error relative to the mesh extent, lockBorder]). The full
// model keeps what the interior stops see up close; the exterior is a distance model.
// The culled lettering is flat open caps, all border vertices: lockBorder would freeze it,
// so only the full model (seen up close inside) locks the hull's borders.
const FULL_SIMPLIFY = { Z_Hull: [0.7, 0.001, true] };
const EXT_SIMPLIFY = { '*': [0.5, 0.002, false], Z_Hull: [0.5, 0.001, false], Z_Boarding: [0.5, 0.001, false] };

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });

// ---------------------------------------------------------------- small mat4 helpers (column-major)
const mul = (a, b) => {
  const o = new Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  }
  return o;
};
const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const test = (list, name) => list.some((r) => r.test(name));

// ---------------------------------------------------------------- source → zoned document
async function load() {
  const doc = await io.read(SRC);
  const root = doc.getRoot();
  const scene = root.getDefaultScene() || root.listScenes()[0];
  const sea = scene.listChildren().find((n) => n.getName() === 'Boat_Root_SeaMotion');
  if (!sea) throw new Error('Boat_Root_SeaMotion not found');
  sea.setTranslation([0, 0, 0]).setRotation([0, 0, 0, 1]).setScale([1, 1, 1]);
  // loose props and the controls empty live under the motion root too
  for (const n of scene.listChildren()) if (n !== sea) { scene.removeChild(n); sea.addChild(n); }
  // no textures anywhere: drop UVs so more primitives share a layout and can join
  for (const mesh of root.listMeshes()) for (const prim of mesh.listPrimitives()) {
    for (const sem of prim.listSemantics()) if (sem !== 'POSITION' && sem !== 'NORMAL') prim.setAttribute(sem, null);
  }
  // transmission glass → alpha blend
  for (const m of root.listMaterials()) {
    const a = GLASS[m.getName()];
    if (a === undefined) continue;
    for (const ext of ['KHR_materials_transmission', 'KHR_materials_ior', 'KHR_materials_volume', 'KHR_materials_specular']) m.setExtension(ext, null);
    const c = m.getBaseColorFactor();
    m.setBaseColorFactor([c[0], c[1], c[2], a]).setAlphaMode('BLEND').setRoughnessFactor(0.05).setMetallicFactor(0).setDoubleSided(true);
  }
  return { doc, root, scene, sea };
}

/**
 * Hull lettering (names, banners, sign text) is extruded type glued to the hull:
 * ~300k of the source's 524k triangles. Its back faces sit against the hull and are
 * never seen → always dropped. Its side walls only read at grazing angles up close
 * → dropped from the exterior (distance) model too, leaving flat decal-like type.
 */
const LETTERING = /^(HullName_|HullLength|Banner_(Aft|Bow|Fwd)_[PS]_\d$|Banner_Stern_\d$|JetlinerSign_(Sub|Title)_)/;
function cullLettering(doc, sea, { keepSides }) {
  let before = 0, after = 0, flipped = 0;
  sea.traverse((node) => {
    const mesh = node.getMesh();
    if (!mesh || !LETTERING.test(node.getName() || '')) return;
    const W = node.getWorldMatrix();
    const name = node.getName();
    const stern = /Stern/.test(name);
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION');
      let ia = prim.getIndices();
      if (!pos || !ia) continue;
      // The export shares one index buffer between copies of the same text (port/starboard/
      // stern banners): each node picks its own cap, so each needs its own indices.
      if (ia.listParents().filter((p) => p !== doc.getRoot()).length > 1) { ia = ia.clone(); prim.setIndices(ia); }
      const p = pos.getArray(), idx = ia.getArray();
      const wp = (i) => { const x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2]; return [W[0] * x + W[4] * y + W[8] * z + W[12], W[1] * x + W[5] * y + W[9] * z + W[13], W[2] * x + W[6] * y + W[10] * z + W[14]]; };
      // outward: away from the hull's centreline (sides) or aft (stern)
      let cz = 0;
      for (let i = 0; i < pos.getCount(); i++) cz += wp(i)[2];
      const out = stern ? [-1, 0, 0] : [0, 0, Math.sign(cz) || 1];
      // Split faces into the two caps (facing ±out) and the side walls. Winding isn't
      // trusted (Blender's text→mesh flips some glyph objects), so the FRONT cap is the
      // one farther from the hull: larger |z| on the sides, smaller x at the stern.
      const caps = [[], []], sides = [], reach = [0, 0];
      for (let t = 0; t < idx.length; t += 3) {
        const a = wp(idx[t]), b = wp(idx[t + 1]), c = wp(idx[t + 2]);
        const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
        const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
        const l = Math.hypot(n[0], n[1], n[2]) || 1;
        const d = (n[0] * out[0] + n[1] * out[1] + n[2] * out[2]) / l;
        const tri = [idx[t], idx[t + 1], idx[t + 2]];
        if (Math.abs(d) <= 0.35) { sides.push(...tri); continue; }
        const k = d > 0 ? 0 : 1;
        caps[k].push(...tri);
        reach[k] += stern ? -(a[0] + b[0] + c[0]) / 3 : Math.abs(a[2] + b[2] + c[2]) / 3;
      }
      const mean = [caps[0].length ? reach[0] / (caps[0].length / 3) : -Infinity, caps[1].length ? reach[1] / (caps[1].length / 3) : -Infinity];
      const front = mean[0] >= mean[1] ? 0 : 1;
      const cap = caps[front];
      if (front === 1) {
        // the visible cap is wound inward (single-sided materials would cull it once its
        // back cap is gone): turn its triangles and normals to face out of the hull
        for (let t = 0; t < cap.length; t += 3) { const s = cap[t + 1]; cap[t + 1] = cap[t + 2]; cap[t + 2] = s; }
        const nrm = prim.getAttribute('NORMAL');
        if (nrm) {
          const na = nrm.getArray(), seen = new Set(cap);
          for (const vi of seen) {
            const x = na[vi * 3], y = na[vi * 3 + 1], z = na[vi * 3 + 2];
            const dn = (W[0] * x + W[4] * y + W[8] * z) * out[0] + (W[1] * x + W[5] * y + W[9] * z) * out[1] + (W[2] * x + W[6] * y + W[10] * z) * out[2];
            if (dn < 0) { na[vi * 3] *= -1; na[vi * 3 + 1] *= -1; na[vi * 3 + 2] *= -1; }
          }
          nrm.setArray(na);
        }
        flipped++;
      }
      // Lift the cap 4 mm off the hull. The white banner panels behind the type reach
      // the cap's depth (z 2.596 vs 2.597): with the side walls gone (exterior) the panel
      // z-fights the letters and wins on some of them. Local delta = Rᵀ·out (unit scale).
      const LIFT = 0.004;
      const dl = [W[0] * out[0] + W[1] * out[1] + W[2] * out[2], W[4] * out[0] + W[5] * out[1] + W[6] * out[2], W[8] * out[0] + W[9] * out[1] + W[10] * out[2]];
      const pa = pos.getArray();
      for (const vi of new Set(cap)) { pa[vi * 3] += dl[0] * LIFT; pa[vi * 3 + 1] += dl[1] * LIFT; pa[vi * 3 + 2] += dl[2] * LIFT; }
      pos.setArray(pa);
      const keep = cap.concat(keepSides ? sides : []);
      before += idx.length / 3; after += keep.length / 3;
      ia.setArray(new Uint32Array(keep));
    }
  });
  return { before, after, flipped };
}

function disposeTree(n) { n.listChildren().forEach(disposeTree); n.dispose(); }

/** Reparent every source node into zone nodes; returns the zones + the nodes join must skip. */
function zone(doc, sea, { dropInterior }) {
  const zones = new Map();
  const keepers = new Set();
  const getZone = (z) => {
    if (!zones.has(z)) { const n = doc.createNode(z); sea.addChild(n); zones.set(z, n); keepers.add(n); }
    return zones.get(z);
  };
  const groups = new Map();
  const getGroup = (zn, gname) => {
    const k = zn.getName() + '|' + gname;
    if (!groups.has(k)) { const g = doc.createNode(gname); zn.addChild(g); groups.set(k, g); keepers.add(g); }
    return groups.get(k);
  };
  let pivots = 0, kept = 0;
  const trash = [];

  // Move `node` under `target`. P = transform of node's current parent expressed in
  // target's space. Pivots/keepers keep their (re-expressed) transform and adopt their
  // own descendants; everything else lands flat in the zone, unnamed, ready to join.
  function place(node, P, target, z) {
    const name = node.getName() || '';
    const M = mul(P, node.getMatrix());
    const parent = node.getParentNode();
    const children = node.listChildren().slice();
    if (test(PIVOTS, name) || test(KEEP, name)) {
      if (parent !== target) { if (parent) parent.removeChild(node); target.addChild(node); }
      node.setMatrix(M);
      keepers.add(node);
      if (test(PIVOTS, name)) pivots++; else kept++;
      for (const c of children) place(c, I, node, z);
      return;
    }
    const g = GROUPS.find(([, rx]) => rx.test(name));
    const dest = g ? getGroup(getZone(z), g[0]) : target;
    if (node.getMesh()) {
      if (parent !== dest) { if (parent) parent.removeChild(node); dest.addChild(node); }
      node.setMatrix(M);
      node.setName('');
      node.getMesh().setName('');
      for (const c of children) place(c, M, dest, z);
    } else {
      for (const c of children) place(c, M, dest, z);
      trash.push(node);
    }
  }

  for (const top of sea.listChildren().slice()) {
    const z = zoneOf(top.getName() || '');
    if (dropInterior && INTERIOR.has(z)) { sea.removeChild(top); disposeTree(top); continue; }
    sea.removeChild(top);
    const zn = getZone(z);
    zn.addChild(top);
    place(top, I, zn, z);
  }
  for (const n of trash) { const p = n.getParentNode(); if (p) p.removeChild(n); n.dispose(); }
  return { zones, keepers, pivots, kept };
}

/** Name merged leaves "<zone>~<material>" so the runtime can find them (x-ray, clipping). */
function nameMerged(zones) {
  for (const [z, zn] of zones) {
    zn.traverse((n) => {
      const mesh = n.getMesh();
      if (!mesh || n.getName()) return;
      const mats = [...new Set(mesh.listPrimitives().map((p) => p.getMaterial()?.getName() || 'none'))];
      n.setName(`${z}~${mats.join('+')}`);
      mesh.setName(n.getName());
    });
  }
}

function simplifyZones(zones, rules) {
  let before = 0, after = 0;
  for (const [z, zn] of zones) {
    const rule = rules[z] || rules['*'];
    if (!rule) continue;
    const [ratio, error, lockBorder] = rule;
    zn.traverse((n) => {
      const mesh = n.getMesh();
      if (!mesh) return;
      // moving parts keep their full mesh (the hull shell is the exception: it's big)
      if (!n.getName().includes('~') && n.getName() !== 'Hull_Shell') return;
      for (const prim of mesh.listPrimitives()) {
        const t0 = prim.getIndices() ? prim.getIndices().getCount() / 3 : 0;
        simplifyPrimitive(prim, { simplifier: MeshoptSimplifier, ratio, error, lockBorder });
        before += t0; after += prim.getIndices() ? prim.getIndices().getCount() / 3 : 0;
      }
    });
  }
  return { before, after };
}

function stats(sea) {
  let tris = 0, dc = 0;
  const perZone = {};
  for (const zn of sea.listChildren()) {
    const s = (perZone[zn.getName()] = { tris: 0, dc: 0 });
    zn.traverse((n) => {
      const mesh = n.getMesh();
      if (!mesh) return;
      for (const p of mesh.listPrimitives()) {
        const t = (p.getIndices() ? p.getIndices().getCount() : p.getAttribute('POSITION').getCount()) / 3;
        s.tris += t; s.dc++; tris += t; dc++;
      }
    });
  }
  return { tris, dc, perZone };
}

async function build(out, { dropInterior, simplifyRules }) {
  const { doc, sea } = await load();
  const letters = cullLettering(doc, sea, { keepSides: !dropInterior });
  const z = zone(doc, sea, { dropInterior });
  await doc.transform(
    prune({ keepLeaves: true }),
    dedup(),
    weld(),
    join({ keepNamed: false, filter: (n) => !z.keepers.has(n) }),
  );
  nameMerged(z.zones);
  const simp = simplifyZones(z.zones, simplifyRules);
  const st = stats(sea);
  await doc.transform(
    prune({ keepLeaves: true }),
    quantize({ quantizePosition: 14, quantizeNormal: 10 }),
    meshopt({ encoder: MeshoptEncoder, level: 'high' }),
  );
  await io.write(out, doc);
  return { out, size: fs.statSync(out).size, ...st, pivots: z.pivots, kept: z.kept, simp, letters };
}

// ---------------------------------------------------------------- hotspots + seat count (from the source, reset pose)
async function hotspots() {
  const { sea } = await load();
  const leaves = [];
  sea.traverse((n) => { if (n.getMesh()) leaves.push(n); });
  const union = (nodes) => {
    const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
    for (const n of nodes) {
      const b = getBounds(n);
      for (let i = 0; i < 3; i++) { mn[i] = Math.min(mn[i], b.min[i]); mx[i] = Math.max(mx[i], b.max[i]); }
    }
    return { mn, mx };
  };
  const r3 = (v) => v.map((x) => +x.toFixed(3));
  const features = {};
  for (const [id, title, prefixes] of FEATURES) {
    const nodes = leaves.filter((n) => prefixes.some((p) => (n.getName() || '').startsWith(p)));
    if (!nodes.length) { features[id] = { title, nodes: 0 }; continue; }
    const { mn, mx } = union(nodes);
    const c = [(mn[0] + mx[0]) / 2, (mn[1] + mx[1]) / 2, (mn[2] + mx[2]) / 2];
    features[id] = { title, zone: zoneOf(nodes[0].getName()), nodes: nodes.length, center: r3(c), size: r3([mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]]), anchor: r3([c[0], mx[1], c[2]]) };
  }
  // lamps (Light_White) → the runtime's point lights
  const lights = leaves
    .filter((n) => n.getMesh().listPrimitives().some((p) => p.getMaterial()?.getName() === 'Light_White'))
    .map((n) => { const { mn, mx } = union([n]); return { name: n.getName(), zone: zoneOf(n.getName()), at: r3([(mn[0] + mx[0]) / 2, mn[1], (mn[2] + mx[2]) / 2]) }; });
  // seats: FB_Seat_<row>_<nn> leaves made of a seat/cushion material
  const rows = {};
  for (const n of leaves) {
    const m = SEAT.exec(n.getName() || '');
    if (!m) continue;
    const mats = n.getMesh().listPrimitives().map((p) => p.getMaterial()?.getName() || '');
    if (!mats.some((x) => /Seat|Cushion|Vinyl/.test(x))) continue;
    rows[m[1]] = (rows[m[1]] || 0) + 1;
  }
  const foredeck = leaves.filter((n) => /^Foredeck_Cushion_[PS]\d+$/.test(n.getName() || '')).length;
  const all = union(leaves);
  const out = {
    generatedFrom: path.basename(SRC),
    generatedBy: 'tools/boat/build.mjs',
    units: 'metres',
    axes: '+X stern→bow, +Y up (waterline y = 0), Z beam (port −Z, starboard +Z)',
    bounds: { min: r3(all.mn), max: r3(all.mx) },
    features,
    lights,
  };
  fs.mkdirSync(path.dirname(HOTSPOTS), { recursive: true });
  fs.writeFileSync(HOTSPOTS, JSON.stringify(out, null, 2) + '\n');
  return { features: Object.keys(features).length, lights: lights.length, rows, foredeck, bounds: out.bounds };
}

// ---------------------------------------------------------------- run + report
fs.mkdirSync(path.dirname(OUT_FULL), { recursive: true });
const t0 = Date.now();
const hs = await hotspots();
const full = await build(OUT_FULL, { dropInterior: false, simplifyRules: FULL_SIMPLIFY });
const ext = await build(OUT_EXT, { dropInterior: true, simplifyRules: EXT_SIMPLIFY });

const kb = (b) => `${(b / 1024).toFixed(0)} KB`;
console.log('\n==================== BOAT PIPELINE REPORT ====================');
console.log(`source   ${SRC}  ${(fs.statSync(SRC).size / 1048576).toFixed(1)} MB  bounds ${JSON.stringify(hs.bounds)}`);
for (const [label, r, budget] of [['FULL', full, [3 * 1024 * 1024, 250]], ['EXTERIOR', ext, [900 * 1024, 250]]]) {
  const ok = r.size <= budget[0] && r.dc <= budget[1];
  console.log(`\n${label.padEnd(9)} ${r.out}`);
  console.log(`  ${kb(r.size)} (budget ${kb(budget[0])}) · ${r.dc} draw calls (budget ${budget[1]}) · ${Math.round(r.tris).toLocaleString()} triangles  ${ok ? 'OK' : 'OVER BUDGET'}`);
  console.log(`  lettering ${Math.round(r.letters.before).toLocaleString()} → ${Math.round(r.letters.after).toLocaleString()} tris (hidden faces culled; ${r.letters.flipped} inward-wound caps turned out)`);
  console.log(`  pivots kept ${r.pivots} · moving leaves kept ${r.kept} · simplified ${Math.round(r.simp.before).toLocaleString()} → ${Math.round(r.simp.after).toLocaleString()} tris`);
  console.log('  zone             triangles  draws');
  Object.entries(r.perZone).sort((a, b) => b[1].tris - a[1].tris)
    .forEach(([zname, v]) => console.log(`  ${zname.padEnd(15)} ${String(Math.round(v.tris)).padStart(9)}  ${String(v.dc).padStart(5)}`));
}
const seatTotal = Object.values(hs.rows).reduce((a, b) => a + b, 0);
console.log(`\nhotspots ${HOTSPOTS}: ${hs.features} features, ${hs.lights} lamps`);
console.log(`SEATS (model): upper deck ${seatTotal} = ${Object.entries(hs.rows).map(([k, v]) => `${k} ${v}`).join(' + ')}; foredeck cushions ${hs.foredeck}`);
console.log('        (never shown on the page: the published figure is "max 120 passengers")');
console.log(`done in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
