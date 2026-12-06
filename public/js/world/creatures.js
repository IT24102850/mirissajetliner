import { THREE, SkeletonUtils, rng, mergeVertices } from './lib.js';
import { createAnimal, setSeaTime } from '../sea-life.js';
import { addCaustics } from './underwater.js';
import { loadGLB } from './assets.js';

/**
 * The cast. Every animal follows its own closed path on its OWN clock (time,
 * not scroll), so the sea stays alive when the reader stops. Scroll only
 * decides which scene is on: when a scene's window opens and its star is
 * off-screen, the star is re-phased to its entrance — composition is
 * guaranteed without ever teleporting anything the reader can see.
 *
 * Until a GLB arrives, each actor shows a procedural stand-in from
 * sea-life.js (same silhouette, same path), so there is never an empty sea.
 */
const MODELS = {
  blue: { url: '/models/blue-whale-web.glb', rate: 0.35, fallback: 'fin' },
  humpback: { url: '/models/humpback-whale.glb', clip: /^SWIM-/, rate: 0.3, fallback: 'humpback', unlit: true },
  sperm: { url: '/models/sperm-whale.glb', clip: /^SWIM-/, rate: 0.28, fallback: 'sperm', unlit: true },
  dolphin: { url: '/models/dolphin.glb', rate: 1.2, fallback: 'spinner' },
  // whale.glb, darkened to a Bryde's grey-brown; its facets are welded into smooth normals on load.
  bryde: { url: '/models/whale.glb', rate: 0.6, fallback: 'bryde', tint: '#5b5650', smooth: true },
};
export const MODEL_ORDER = ['dolphin', 'humpback', 'sperm', 'bryde', 'blue'];

const UP = new THREE.Vector3(0, 1, 0);
const _v = new THREE.Vector3(), _t = new THREE.Vector3(), _t2 = new THREE.Vector3(), _s = new THREE.Vector3();

const wrap01 = (u) => ((u % 1) + 1) % 1;

function makePath(points) {
  const c = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), true, 'centripetal');
  c.arcLengthDivisions = 400;
  c.len = c.getLength();
  return c;
}
function nearestU(curve, at) {
  const target = new THREE.Vector3(...at);
  let best = 0, bd = Infinity;
  for (let i = 0; i < 400; i++) { const d = curve.getPointAt(i / 400, _v).distanceToSquared(target); if (d < bd) { bd = d; best = i / 400; } }
  return best;
}

// ---------------------------------------------------------------------------
class Body {
  constructor(kind, length, parent) {
    this.kind = kind; this.length = length;
    this.holder = new THREE.Group();
    this.inner = new THREE.Group();
    this.holder.add(this.inner);
    this.holder.visible = false;
    parent.add(this.holder);
    this.mixer = null; this.rate = MODELS[kind].rate || 1;
    this.roll = 0;
    const fb = createAnimal(MODELS[kind].fallback, { detail: length > 8 ? 1.2 : 0.8 });
    fb.visible = true;
    fb.scale.setScalar(length / fb.userData.length);
    this.inner.add(fb);
    this.fallback = fb;
  }
  fill(gltf) {
    const model = SkeletonUtils.clone(gltf.scene);
    const wrap = new THREE.Group();
    wrap.add(model);
    wrap.updateMatrixWorld(true);
    const box = new THREE.Box3(); let bones = 0;
    model.traverse((n) => { if (n.isBone) { box.expandByPoint(n.getWorldPosition(_v)); bones++; } });
    if (bones < 2) box.setFromObject(model);
    const size = box.getSize(new THREE.Vector3());
    const k = this.length / Math.max(1e-4, size.z);
    model.scale.multiplyScalar(k);
    model.position.copy(box.getCenter(new THREE.Vector3())).multiplyScalar(-k);
    model.traverse((o) => { if (o.isMesh) o.frustumCulled = false; });
    if (this.fallback) { this.inner.remove(this.fallback); this.fallback = null; }
    this.inner.add(wrap);
    const def = MODELS[this.kind];
    if (gltf.animations.length) {
      const clip = (def.clip && gltf.animations.find((a) => def.clip.test(a.name))) || gltf.animations[0];
      this.mixer = new THREE.AnimationMixer(model);
      const a = this.mixer.clipAction(clip);
      a.time = Math.random() * clip.duration;
      a.play();
    }
  }
  tick(dt) { if (this.mixer && this.holder.visible) this.mixer.update(dt * this.rate); }
}

/** Orient a holder along a tangent, with banking from curvature. */
function orient(holder, pos, tan, tanAhead, bankK = 1) {
  holder.position.copy(pos);
  _v.copy(pos).add(tan);
  holder.lookAt(_v);
  const turn = _s.copy(tan).cross(tanAhead).y;
  holder.rotateZ(THREE.MathUtils.clamp(-turn * 18 * bankK, -0.6, 0.6));
}

class Actor {
  constructor(def, parent) {
    this.def = def;
    this.path = makePath(def.path);
    this.u = def.u0 ?? 0;
    this.speed = def.speed;
    this.body = new Body(def.kind, def.length, parent);
    this.cueU = def.cue ? nearestU(this.path, def.cue.at) : null;
    this.wasIn = false;
  }
  bodies() { return [this.body]; }
  update(dt, time, p, frustum) {
    const d = this.def;
    this.u = wrap01(this.u + (this.speed * dt) / this.path.len);
    if (d.cue) {
      const inside = p >= d.cue.from && p <= d.cue.to;
      if (inside && !this.wasIn && (!this.seen || !frustum.containsPoint(this.path.getPointAt(this.u, _v)))) this.u = this.cueU;
      this.wasIn = inside;
    }
    const vis = p >= d.vis[0] && p <= d.vis[1];
    this.body.holder.visible = vis;
    this.seen = true;
    if (!vis) return;
    this.path.getPointAt(this.u, _v);
    this.path.getTangentAt(this.u, _t);
    this.path.getTangentAt((this.u + 0.01) % 1, _t2);
    const pos = _v.clone();
    pos.y += Math.sin(time * 0.35 + this.u * 20) * 0.25;
    orient(this.body.holder, pos, _t, _t2, d.bank ?? 0.5);
    this.body.tick(dt);
  }
}

class Pod {
  constructor(def, count, parent, R) {
    this.def = def;
    this.path = makePath(def.path);
    this.u = def.u0 ?? 0;
    this.speed = def.speed;
    this.cueU = def.cue ? nearestU(this.path, def.cue.at) : null;
    this.wasIn = false;
    this.members = [];
    for (let i = 0; i < count; i++) {
      const b = new Body('dolphin', 2.0 + R() * 0.35, parent);
      // formation: back along the path, side (depth on a crossing leg), up
      const row = Math.floor(i / 3);
      b.off = { back: row * 3.2 + R() * 1.8, side: ((i % 3) - 1) * (def.spread || 3.2) + (R() - 0.5) * 1.6, up: (R() - 0.5) * (def.lift || 3.4), ph: R() * 6.28 };
      b.rollAt = -1;
      this.members.push(b);
    }
    this.nextRoll = 2 + R() * 3;
    this.R = R;
  }
  bodies() { return this.members; }
  update(dt, time, p, frustum) {
    const d = this.def;
    this.u = wrap01(this.u + (this.speed * dt) / this.path.len);
    if (d.cue) {
      const inside = p >= d.cue.from && p <= d.cue.to;
      if (inside && !this.wasIn && (!this.seen || !frustum.containsPoint(this.path.getPointAt(this.u, _v)))) this.u = this.cueU;
      this.wasIn = inside;
    }
    const vis = p >= d.vis[0] && p <= d.vis[1];
    this.seen = true;
    // spinners spin: every few seconds one or two do a full barrel roll
    if (time > this.nextRoll) {
      this.nextRoll = time + 2.5 + this.R() * 3.5;
      const n = this.R() > 0.6 ? 2 : 1;
      for (let k = 0; k < n; k++) { const m = this.members[Math.floor(this.R() * this.members.length)]; if (m.rollAt < 0) m.rollAt = time; }
    }
    for (const m of this.members) {
      m.holder.visible = vis;
      if (!vis) continue;
      const o = m.off;
      const uu = wrap01(this.u - o.back / this.path.len);
      this.path.getPointAt(uu, _v);
      this.path.getTangentAt(uu, _t);
      this.path.getTangentAt((uu + 0.012) % 1, _t2);
      _s.copy(_t).cross(UP).normalize();
      const pos = _v.clone()
        .addScaledVector(_s, o.side + Math.sin(time * 0.7 + o.ph) * 0.7)
        .addScaledVector(UP, o.up + Math.sin(time * 1.6 + o.ph) * 0.45);
      // porpoising: pitch follows the vertical weave
      const tan = _t.clone(); tan.y += Math.cos(time * 1.6 + o.ph) * 0.12;
      orient(m.holder, pos, tan.normalize(), _t2, 1);
      if (m.rollAt >= 0) {
        const k = (time - m.rollAt) / 1.15;
        if (k >= 1) { m.rollAt = -1; m.inner.rotation.z = 0; } else m.inner.rotation.z = (k * k * (3 - 2 * k)) * Math.PI * 2;
      }
      m.tick(dt);
    }
  }
}

// ---------------------------------------------------------------------------
export function createCreatures({ quality }) {
  const group = new THREE.Group();
  const R = rng(21);
  const small = quality.small;
  const pod = (n) => Math.max(3, Math.round(n * (small ? 0.5 : 1)));

  const actors = [
    // ---- Shallows (y 0…−12, z 0…−40): spinner pod streaking L→R just under the surface, blue whale deep behind
    new Pod({ path: [[-46, -5, -22], [0, -4, -27], [46, -5.5, -22], [62, -9, -42], [32, -11, -62], [-32, -11, -62], [-62, -9, -42]],
      speed: 7.5, vis: [0.13, 0.4], cue: { from: 0.15, to: 0.36, at: [-18, -4.5, -25] }, spread: 3.6 }, pod(12), group, R),
    new Actor({ kind: 'blue', length: 24, path: [[-80, -20, -75], [0, -22, -82], [80, -20, -75], [60, -25, -140], [-60, -25, -140]],
      speed: 2.2, vis: [0.2, 0.4], cue: { from: 0.22, to: 0.36, at: [-30, -21, -78] } }, group),

    // ---- Mid-depth (y −12…−28, z −40…−90): blue whale close and huge, a second passing overhead at 55 %,
    //      sperm + Bryde's mid-ground, small dolphin groups in the shafts
    new Actor({ kind: 'blue', length: 24, path: [[60, -17, -72], [0, -18, -76], [-60, -17, -72], [-70, -22, -135], [70, -22, -135]],
      speed: 3.2, vis: [0.33, 0.5], cue: { from: 0.35, to: 0.48, at: [26, -17.5, -74] } }, group),
    new Actor({ kind: 'blue', length: 24, path: [[-60, -13, -84], [0, -12.5, -88], [60, -13, -84], [60, -9, -150], [-60, -9, -150]],
      speed: 2.8, vis: [0.47, 0.63], cue: { from: 0.49, to: 0.6, at: [-20, -12.8, -86] } }, group),
    new Actor({ kind: 'sperm', length: 13, path: [[-55, -24, -92], [0, -25, -97], [55, -24, -92], [40, -30, -150], [-40, -30, -150]],
      speed: 1.9, vis: [0.35, 0.62], cue: { from: 0.36, to: 0.58, at: [-20, -24.5, -95] } }, group),
    new Actor({ kind: 'bryde', length: 12, path: [[52, -12, -86], [0, -11, -91], [-52, -12, -86], [-40, -14, -140], [40, -14, -140]],
      speed: 2.6, vis: [0.35, 0.6], cue: { from: 0.36, to: 0.58, at: [18, -11.5, -89] } }, group),
    new Pod({ path: [[-22, -15, -58], [-6, -13, -64], [10, -16, -60], [24, -14, -70], [8, -17, -80], [-14, -15, -76]],
      speed: 6, vis: [0.33, 0.6], cue: { from: 0.35, to: 0.58, at: [-6, -13, -64] }, spread: 2.2, lift: 2 }, pod(5), group, R),

    // ---- Deep (y −28…−42, z −90…−140): humpback in the haze, two formations at different depths
    new Actor({ kind: 'humpback', length: 14, path: [[-56, -33, -128], [0, -31, -133], [56, -33, -128], [56, -38, -185], [-56, -38, -185]],
      speed: 2.4, vis: [0.56, 0.76], cue: { from: 0.59, to: 0.74, at: [-20, -32, -131] } }, group),
    new Pod({ path: [[-38, -30, -110], [0, -28, -115], [38, -30, -110], [32, -33, -150], [-32, -33, -150]],
      speed: 7, vis: [0.56, 0.76], cue: { from: 0.59, to: 0.74, at: [-18, -29, -113] }, spread: 2.6 }, pod(5), group, R),
    new Pod({ path: [[42, -38, -120], [0, -39, -125], [-42, -38, -120], [-32, -40, -160], [32, -40, -160]],
      speed: 6.5, vis: [0.56, 0.76], cue: { from: 0.59, to: 0.74, at: [20, -38.5, -123] }, spread: 2.4 }, pod(4), group, R),

    // ---- Reef & finale (z −140…−180): a gathering of dolphins, blue whale gliding overhead near the light
    new Pod({ path: [[-30, -26, -145], [0, -24, -150], [30, -26, -145], [20, -30, -175], [-20, -30, -175]],
      speed: 6, vis: [0.72, 0.95], cue: { from: 0.74, to: 0.9, at: [-14, -25, -148] }, spread: 2.4 }, pod(6), group, R),
    new Pod({ path: Array.from({ length: 10 }, (_, i) => { const a = (i / 10) * Math.PI * 2; return [12 + Math.cos(a) * 6, -18 + Math.sin(a * 2) * 2.2, -170 + Math.sin(a) * 6]; }),
      speed: 5.5, vis: [0.8, 1.01], spread: 1.4, lift: 1.6 }, pod(6), group, R),
    new Actor({ kind: 'blue', length: 24, path: [[-62, -4, -172], [0, -3.5, -177], [62, -4, -172], [62, -2, -235], [-62, -2, -235]],
      speed: 2.6, vis: [0.82, 1.01], cue: { from: 0.85, to: 1.01, at: [-26, -3.8, -175] } }, group),
  ];

  // GLBs drop into every body of their kind as they arrive.
  const bodiesByKind = {};
  actors.forEach((a) => a.bodies().forEach((b) => (bodiesByKind[b.kind] = bodiesByKind[b.kind] || []).push(b)));

  const prepared = new WeakSet();
  function prepare(kind, gltf) {
    if (prepared.has(gltf)) return;
    prepared.add(gltf);
    const swap = new Map();
    // humpback-whale.glb and sperm-whale.glb ship a 25–60 m flat "transp.*"
    // shadow card; opaque, it shows up as a floating slab. Drop it.
    const cards = [];
    gltf.scene.traverse((o) => {
      if (o.isMesh && [].concat(o.material).some((m) => m && /^transp/i.test(m.name || ''))) cards.push(o);
    });
    cards.forEach((o) => o.parent && o.parent.remove(o));
    if (MODELS[kind].smooth) {
      gltf.scene.traverse((o) => {
        if (!o.isMesh) return;
        const g = o.geometry.clone();
        g.deleteAttribute('normal');
        const w = mergeVertices(g, 1e-4);
        w.computeVertexNormals();
        o.geometry = w;
      });
    }
    gltf.scene.traverse((o) => {
      if (!o.isMesh) return;
      const conv = (m) => {
        if (!m) return m;
        if (swap.has(m)) return swap.get(m);
        let out = m;
        if (MODELS[kind].tint) { out = m.clone(); out.color.set(MODELS[kind].tint); out.flatShading = false; out.roughness = 0.5; }
        if (MODELS[kind].unlit || m.isMeshBasicMaterial) {
          out = new THREE.MeshStandardMaterial({ map: m.map || null, color: m.color, roughness: 0.55, metalness: 0, side: m.side });
          if (out.map) out.map.colorSpace = THREE.SRGBColorSpace;
        }
        if ('transmission' in out) { out.transmission = 0; out.thickness = 0; }  // dolphin.glb: no extra transmission pass
        out.transparent = false; out.depthWrite = true;
        if ('roughness' in out) out.roughness = Math.min(out.roughness, 1) * 0.8;
        if ('envMapIntensity' in out) out.envMapIntensity = 1.1;
        addCaustics(out);
        swap.set(m, out);
        return out;
      };
      o.material = Array.isArray(o.material) ? o.material.map(conv) : conv(o.material);
    });
  }

  function load(kind) {
    const def = MODELS[kind];
    if (!def.url || !bodiesByKind[kind]) return Promise.resolve();
    return loadGLB(def.url).then((gltf) => {
      prepare(kind, gltf);
      bodiesByKind[kind].forEach((b) => b.fill(gltf));
    }).catch((e) => console.warn(`[world] ${kind} model failed, keeping the procedural stand-in`, e));
  }

  const frustum = new THREE.Frustum(), m4 = new THREE.Matrix4();
  function update(dt, time, p, camera) {
    setSeaTime(time);
    m4.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(m4);
    for (const a of actors) a.update(dt, time, p, frustum);
  }

  /** every material the cast renders with (the occlusion pass toggles stencil on them) */
  function materials() {
    const set = new Set();
    group.traverse((o) => { if (o.isMesh || o.isSkinnedMesh) [].concat(o.material).forEach((m) => m && set.add(m)); });
    return [...set];
  }

  return { group, update, load, materials };
}
