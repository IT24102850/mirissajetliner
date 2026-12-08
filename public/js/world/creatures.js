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
/**
 * Only scanned/sculpted models belong here — a whale filling the screen shows every
 * facet. The 450-650 triangle "marine mammals series" props that used to stand in for
 * humpback, sperm and Bryde's read as folded paper up close, so they are gone; the
 * species they played are now cast from the models below (see pages/home.js).
 * Credits and licences: public/models/credits.json.
 */
const MODELS = {
  blue: { url: '/models/blue-whale-web.glb', rate: 0.35, fallback: 'fin' },          // 21.9k tris
  humpback: { url: '/models/humpback.glb', rate: 0.45, fallback: 'humpback' },        // 6.6k tris
  orca: { url: '/models/orca.glb', rate: 0.9, fallback: 'orca' },                     // 3.1k tris
  dolphin: { url: '/models/dolphin.glb', rate: 1.2, fallback: 'spinner' },            // 31.8k tris
  turtle: { url: '/models/sea-turtle.glb', rate: 0.6, fallback: null },               // 19.7k tris; no stand-in, it simply arrives
  // Bryde's: the blue whale's mesh, half the size, smoky charcoal, and the three
  // rostrum ridges that tell it apart at sea (variant materials, see variantMaterial)
  bryde: { url: '/models/blue-whale-web.glb', of: 'blue', rate: 0.5, fallback: 'bryde', variant: { tint: '#3b4148', ridges: 3 } },
  // No realistic model with a licence that allows a commercial site (the 99A whale shark
  // scan is CC BY-NC), so these two are the procedural bodies from sea-life.js — the
  // whale shark's spot pattern is shader work; the sperm whale is a stand-in until a
  // CC-BY scan exists (drop it in assets-src/models and add it to tools/glb/models.json).
  sperm: { rate: 0.7, fallback: 'sperm' },
  whaleShark: { rate: 0.6, fallback: 'whaleShark' },
};
export const SPECIES = Object.keys(MODELS);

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
    this.fallback = null;
    if (MODELS[kind].fallback) {
      const fb = createAnimal(MODELS[kind].fallback, { detail: length > 8 ? 1.2 : 0.8 });
      fb.visible = true;
      fb.scale.setScalar(length / fb.userData.length);
      this.inner.add(fb);
      this.fallback = fb;
    }
    this.variantU = null;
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
    if (def.variant) {
      // own materials per body (clones share the prepared ones): the shader reads this
      // body's holder matrix, so its markings stay put on the animal
      this.variantU = { uHolderInv: { value: new THREE.Matrix4() }, uLen: { value: this.length } };
      const made = new Map();
      model.traverse((o) => {
        if (!o.isMesh) return;
        const conv = (m) => { if (!made.has(m)) made.set(m, variantMaterial(m, def.variant, this.variantU)); return made.get(m); };
        o.material = Array.isArray(o.material) ? o.material.map(conv) : conv(o.material);
      });
    }
    if (gltf.animations.length) {
      const clip = (def.clip && gltf.animations.find((a) => def.clip.test(a.name))) || gltf.animations[0];
      this.mixer = new THREE.AnimationMixer(model);
      const a = this.mixer.clipAction(clip);
      a.time = Math.random() * clip.duration;
      a.play();
    }
  }
  tick(dt) {
    if (this.mixer && this.holder.visible) this.mixer.update(dt * this.rate);
    if (this.variantU) { this.holder.updateMatrixWorld(); this.variantU.uHolderInv.value.copy(this.holder.matrixWorld).invert(); }
  }
  /**
   * A point on the body, in world space — what fact labels and rulers pin to.
   * u runs 0 (tail) → 1 (snout) along the length; v is up (dorsal +, belly −) and
   * w is to the animal's left, both as fractions of the length. Bodies swim along
   * their holder's +z, so this is model-agnostic: no bone names to know.
   */
  point(u, v = 0, w = 0, out = new THREE.Vector3()) {
    const L = this.length;
    return this.holder.localToWorld(out.set(w * L, v * L, (u - 0.5) * L));
  }
}

/**
 * A species variant drawn on another species' mesh (Bryde's on the blue whale):
 * recolour by luminance into `tint` — keeping the texture's mottling and the pale
 * belly — and cut `ridges` bright crests with dark grooves along the top of the
 * rostrum. Positions come from the caustic hook's world position (vCWorld) taken into
 * the body's holder space, where z runs tail → snout and y is up, so it works on any
 * model whatever its node rotations. One program for every body (shared cache key).
 */
function variantMaterial(base, v, u) {
  const m = base.clone();
  const tint = { value: new THREE.Color(v.tint) };
  const prev = base.onBeforeCompile;
  m.onBeforeCompile = (shader, r) => {
    if (prev) prev.call(m, shader, r);
    Object.assign(shader.uniforms, u, { uTint: tint });
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform mat4 uHolderInv; uniform float uLen; uniform vec3 uTint;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          float lum = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
          diffuseColor.rgb = uTint * clamp(0.35 + lum * 5.5, 0.35, 3.2);
          ${v.ridges ? `
          vec3 hp = (uHolderInv * vec4(vCWorld, 1.0)).xyz / uLen;           // body space, units of length
          vec3 hn = normalize(mat3(uHolderInv) * cross(dFdx(vCWorld), dFdy(vCWorld)));   // facet normal, toward the viewer
          float head = smoothstep(0.27, 0.31, hp.z) * (1.0 - smoothstep(0.47, 0.5, hp.z)) * smoothstep(0.45, 0.8, hn.y);
          float t = clamp((hp.z - 0.29) / 0.2, 0.0, 1.0);
          float side = mix(0.024, 0.012, t);                                   // the outer ridges converge to the tip
          float d = min(abs(hp.x), abs(abs(hp.x) - side));
          float crest = exp(-pow(d / 0.0022, 2.0)), groove = exp(-pow((d - 0.0045) / 0.0025, 2.0));
          diffuseColor.rgb *= 1.0 + head * (0.6 * crest - 0.4 * groove);` : ''}
        }`);
  };
  const key = base.customProgramCacheKey ? base.customProgramCacheKey.bind(base) : () => '';
  m.customProgramCacheKey = () => `${key()}|variant-${v.tint}-${v.ridges || 0}`;
  m.needsUpdate = true;
  return m;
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
/**
 * cast: an array of entries, built in order (pods draw from one seeded PRNG):
 *   { kind, length, path, speed, vis: [p0, p1], cue?: { from, to, at }, bank?, u0? }   → a single animal
 *   { pod: n, path, speed, vis, cue?, spread?, lift?, u0? }                           → a dolphin pod (halved on phones)
 * timeScale slows every clock (reduced motion runs at 0.6).
 */
export function createCreatures({ quality, cast = [], timeScale = 1 }) {
  const group = new THREE.Group();
  const R = rng(21);
  const small = quality.small;
  const pod = (n) => Math.max(3, Math.round(n * (small ? 0.5 : 1)));
  const actors = cast.map((d) => (d.pod ? new Pod(d, pod(d.pod), group, R) : new Actor(d, group)));

  // GLBs drop into every body of their kind as they arrive.
  const bodiesByKind = {};
  actors.forEach((a) => a.bodies().forEach((b) => (bodiesByKind[b.kind] = bodiesByKind[b.kind] || []).push(b)));

  const prepared = new WeakSet();
  function prepare(kind, gltf) {
    if (prepared.has(gltf)) return;
    prepared.add(gltf);
    const swap = new Map();
    // Some exports ship a big flat "transp.*" shadow card; opaque, it reads as a
    // floating slab, so drop it.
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
      prepare(def.of || kind, gltf);   // a variant shares its source's prepared glTF
      bodiesByKind[kind].forEach((b) => b.fill(gltf));
    }).catch((e) => console.warn(`[world] ${kind} model failed, keeping the procedural stand-in`, e));
  }

  const frustum = new THREE.Frustum(), m4 = new THREE.Matrix4();
  function update(dt, time, p, camera) {
    dt *= timeScale; time *= timeScale;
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

  /** a cast entry by its id (entries may carry `id: 'hero'`); pods resolve to the pod */
  const byId = (id) => actors.find((a) => a.def.id === id) || null;

  return { group, update, load, materials, actors, byId };
}
