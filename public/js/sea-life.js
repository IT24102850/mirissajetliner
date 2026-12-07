import * as THREE from 'three';

/**
 * Procedural cetaceans and the whale shark for the landing-page voyage.
 *
 * Each species is a lofted body (cross-sections along its length, authored
 * as fractions of body length L) plus airfoil fins, flukes and eyes, merged
 * into one BufferGeometry. The material is MeshPhysicalMaterial with:
 *   - a swim wave in the vertex shader: vertical for whales and dolphins,
 *     side to side for the whale shark (a fish), strongest at the tail
 *   - the species' markings in the fragment shader (orca eye patch, whale
 *     shark spots, humpback white flippers, Risso's scars ...)
 *
 * Model space matches the rest of the cast: nose at +Z, back at +Y, the body
 * running z = -L/2 (tail stock) to +L/2 (snout).
 */

// Body stations: [t (0 tail -> 1 snout), half-width, half-height above, half-height below, centre y, superellipse n]
// Fins: { at: t, kind, span, c0, c1, sweep, dir: [x,y,z] span direction, y: attach height (xL), x: attach side (xL), v: [top, bottom] colour coord, pair }
const P = {
  rorqual: [[0, .012, .018, .018], [.08, .025, .045, .04], [.2, .045, .06, .055], [.35, .065, .07, .07], [.5, .075, .075, .08],
    [.65, .075, .07, .085], [.8, .065, .055, .07], [.9, .05, .035, .05, -.005], [.97, .03, .02, .03, -.004], [1, .004, .004, .004, -.004]],
  humpback: [[0, .012, .02, .02], [.08, .03, .05, .045], [.2, .06, .075, .07], [.35, .085, .09, .095], [.5, .095, .09, .11],
    [.65, .095, .08, .115], [.8, .08, .06, .095, -.004], [.9, .06, .04, .065, -.01], [.97, .035, .022, .035, -.01], [1, .004, .004, .004, -.01]],
  sperm: [[0, .012, .02, .02], [.08, .03, .055, .05], [.2, .06, .085, .075], [.35, .085, .1, .09], [.5, .09, .1, .1],
    [.62, .085, .1, .1, 0, 2.5], [.72, .085, .105, .095, 0, 3.4], [.85, .08, .105, .085, .003, 4], [.95, .075, .1, .072, .006, 4],
    [.985, .066, .088, .06, .006, 4], [1, .03, .05, .03, .006, 4]],
  orca: [[0, .012, .02, .02], [.08, .03, .06, .05], [.2, .06, .09, .08], [.35, .085, .105, .1], [.5, .09, .105, .105],
    [.65, .085, .09, .1], [.8, .07, .07, .08], [.9, .05, .05, .055, -.005], [.97, .03, .03, .03, -.006], [1, .004, .004, .004, -.006]],
  pilot: [[0, .012, .022, .02], [.08, .03, .06, .05], [.2, .055, .085, .075], [.35, .075, .1, .09], [.5, .085, .105, .1],
    [.65, .085, .1, .1], [.8, .078, .09, .09], [.9, .07, .085, .075], [.96, .055, .07, .055], [.99, .03, .04, .03], [1, .004, .006, .004]],
  falseKiller: [[0, .01, .018, .018], [.08, .025, .05, .045], [.2, .045, .07, .065], [.35, .06, .08, .075], [.5, .065, .08, .08],
    [.65, .062, .075, .075], [.8, .055, .06, .06], [.9, .045, .045, .045], [.97, .028, .028, .026], [1, .004, .004, .004]],
  risso: [[0, .012, .02, .02], [.08, .03, .055, .05], [.2, .055, .085, .075], [.35, .08, .1, .095], [.5, .088, .105, .105],
    [.65, .085, .1, .1], [.8, .075, .085, .085], [.9, .065, .07, .07], [.96, .05, .055, .05], [.99, .028, .03, .028], [1, .004, .005, .004]],
  spinner: [[0, .01, .016, .016], [.08, .022, .045, .04], [.2, .04, .065, .06], [.35, .055, .075, .07], [.5, .06, .075, .075],
    [.65, .057, .07, .07], [.78, .048, .055, .055], [.85, .035, .04, .038, -.004], [.885, .018, .016, .018, -.012], [.95, .011, .009, .011, -.013], [1, .003, .003, .003, -.013]],
  bottlenose: [[0, .012, .018, .018], [.08, .026, .05, .045], [.2, .048, .072, .066], [.35, .065, .085, .08], [.5, .07, .085, .085],
    [.65, .066, .08, .08], [.78, .056, .065, .065], [.87, .04, .048, .045, -.004], [.91, .022, .02, .024, -.014], [.97, .014, .011, .014, -.015], [1, .003, .003, .003, -.015]],
  cuvier: [[0, .012, .02, .02], [.08, .03, .055, .05], [.2, .055, .08, .075], [.35, .075, .095, .09], [.5, .08, .095, .095],
    [.65, .078, .09, .09], [.8, .066, .07, .072], [.9, .05, .048, .05, -.004], [.96, .03, .025, .028, -.008], [.99, .016, .012, .014, -.009], [1, .003, .003, .003, -.009]],
  whaleShark: [[0, .025, .018, .018], [.1, .04, .04, .035], [.25, .07, .075, .065], [.4, .09, .095, .08], [.55, .1, .1, .085],
    [.7, .105, .09, .08, 0, 2.2], [.82, .105, .07, .07, 0, 2.6], [.92, .1, .05, .055, 0, 3], [.98, .085, .035, .04, 0, 3], [1, .06, .02, .025, 0, 3]],
};

const UP = [0, 1, 0];
const flukes = (span, c0, c1 = c0 * 0.45, sweep = 0.55) => ({ at: 0, kind: 'fluke', span, c0, c1, sweep, dir: [1, 0, -0.28], x: 0.004, y: 0, pair: true, v: [1, -1] });
const pecs = (at, span, c0, c1, sweep = 0.35, dir = [0.7, -0.5, -0.45]) => ({ at, kind: 'pec', span, c0, c1, sweep, dir, side: 0.85, low: 0.45, pair: true, v: [0.5, -0.7] });
const dorsal = (at, span, c0, c1, sweep = 0.5, lean = -0.45) => ({ at, kind: 'dorsal', span, c0, c1, sweep, dir: [0, 1, lean], top: 0.9, v: [1, 1] });

// Facts are from the Sri Lanka marine-mammal record (Mirissa / Trincomalee boats).
export const SPECIES = {
  bryde: { name: "Bryde's whale", latin: 'Balaenoptera edeni', size: 'up to 15 m', L: 13, prof: P.rorqual, id: 9,
    back: '#3b454d', belly: '#c9c6c1', line: -0.15, fins: [dorsal(.32, .035, .05, .012, .7, -.7), pecs(.7, .1, .035, .012), flukes(.13, .06)], eye: [.86, -.02], pleats: true },
  fin: { name: 'Fin whale', latin: 'Balaenoptera physalus', size: 'up to 24 m', L: 20, prof: P.rorqual, widthScale: 0.86, id: 10,
    back: '#47515a', belly: '#e9ece9', line: -0.2, fins: [dorsal(.28, .025, .045, .01, .7, -.7), pecs(.7, .09, .03, .01), flukes(.12, .055)], eye: [.86, -.02], pleats: true },
  humpback: { name: 'Humpback whale', latin: 'Megaptera novaeangliae', size: 'up to 16 m', L: 14, prof: P.humpback, id: 1,
    back: '#1f2529', belly: '#dfe3e3', line: -0.45,
    fins: [dorsal(.34, .028, .06, .015, .4, -.6), pecs(.66, .31, .07, .028, .12, [0.62, -0.5, -0.6]), flukes(.18, .075, .03, .45)], eye: [.82, -.04], pleats: true },
  sperm: { name: 'Sperm whale', latin: 'Physeter macrocephalus', size: 'up to 16 m', L: 15, prof: P.sperm, id: 2,
    back: '#3a3632', belly: '#5a544e', line: -0.6,
    fins: [dorsal(.33, .022, .08, .02, .2, -.8), pecs(.64, .07, .035, .015, .3), flukes(.145, .085, .04, .5)], eye: [.64, -.04], jaw: true },
  orca: { name: 'Killer whale (orca)', latin: 'Orcinus orca', size: 'up to 9 m', L: 7.5, prof: P.orca, id: 3,
    back: '#0d0f12', belly: '#f2f4f2', line: -0.45,
    fins: [dorsal(.47, .22, .13, .02, .05, -.08), pecs(.7, .14, .075, .06, .1, [0.7, -0.6, -0.3]), flukes(.11, .07)], eye: [.84, .0] },
  pilot: { name: 'Short-finned pilot whale', latin: 'Globicephala macrorhynchus', size: 'up to 7 m', L: 5.5, prof: P.pilot, id: 4,
    back: '#15181b', belly: '#2a2e31', line: -0.7,
    fins: [dorsal(.6, .07, .15, .02, .9, -.9), pecs(.72, .18, .05, .012, .6), flukes(.11, .065)], eye: [.9, .0] },
  falseKiller: { name: 'False killer whale', latin: 'Pseudorca crassidens', size: 'up to 6 m', L: 5.5, prof: P.falseKiller, id: 5,
    back: '#16191c', belly: '#23272a', line: -0.7,
    fins: [dorsal(.5, .1, .09, .015, .7, -.6), pecs(.72, .12, .045, .015, .45), flukes(.11, .06)], eye: [.9, .0] },
  risso: { name: "Risso's dolphin", latin: 'Grampus griseus', size: 'up to 4 m', L: 3.6, prof: P.risso, id: 6,
    back: '#7d868b', belly: '#c9cfd1', line: -0.5,
    fins: [dorsal(.5, .13, .1, .015, .6, -.35), pecs(.72, .16, .05, .012, .5), flukes(.11, .06)], eye: [.9, .0] },
  spinner: { name: 'Spinner dolphin', latin: 'Stenella longirostris', size: 'up to 2.2 m', L: 2.0, prof: P.spinner, id: 7,
    back: '#3c4650', belly: '#f1f1ee', line: -0.35,
    fins: [dorsal(.5, .1, .1, .012, .25, -.25), pecs(.73, .1, .045, .012, .4), flukes(.11, .06)], eye: [.84, -.01] },
  bottlenose: { name: 'Bottlenose dolphin', latin: 'Tursiops truncatus', size: 'up to 4 m', L: 2.9, prof: P.bottlenose, id: 8,
    back: '#59646b', belly: '#e9e4e1', line: -0.4,
    fins: [dorsal(.5, .1, .1, .012, .6, -.45), pecs(.73, .1, .045, .012, .4), flukes(.11, .06)], eye: [.86, -.01] },
  cuvier: { name: "Cuvier's beaked whale", latin: 'Ziphius cavirostris', size: 'up to 7 m', L: 6, prof: P.cuvier, id: 11,
    back: '#6b6156', belly: '#8a8076', line: -0.5,
    fins: [dorsal(.3, .04, .06, .012, .6, -.7), pecs(.72, .06, .03, .012, .3), flukes(.11, .06, .03, .4)], eye: [.9, -.01] },
  whaleShark: { name: 'Whale shark', latin: 'Rhincodon typus', size: 'up to 18 m · a fish', L: 9, prof: P.whaleShark, id: 12, fish: true,
    back: '#34505f', belly: '#e6ebea', line: -0.35,
    fins: [
      { at: .4, kind: 'dorsal', span: .085, c0: .11, c1: .02, sweep: .65, dir: [0, 1, -.6], top: 0.9, v: [1, 1] },
      { at: .18, kind: 'dorsal', span: .03, c0: .04, c1: .01, sweep: .5, dir: [0, 1, -.6], top: 0.9, v: [1, 1] },
      { at: .67, kind: 'pec', span: .17, c0: .075, c1: .015, sweep: .45, dir: [0.8, -0.35, -0.45], side: 0.85, low: 0.6, pair: true, v: [1, -0.4] },
      { at: 0, kind: 'caudal', span: .21, c0: .085, c1: .02, sweep: .55, dir: [0, 1, -0.65], v: [1, 1] },
      { at: 0, kind: 'caudal', span: .12, c0: .06, c1: .015, sweep: .4, dir: [0, -1, -0.45], v: [1, 1] },
    ], eye: [.95, .0] },
};

// ---------------------------------------------------------------------------
function profileAt(prof, t, scaleW = 1) {
  let i = 0;
  while (i < prof.length - 2 && t > prof[i + 1][0]) i++;
  const a = prof[i], b = prof[i + 1];
  const u = THREE.MathUtils.clamp((t - a[0]) / (b[0] - a[0]), 0, 1);
  // Catmull-Rom on each column for a smooth, fair outline.
  const pa = prof[Math.max(0, i - 1)], pb = prof[Math.min(prof.length - 1, i + 2)];
  const cr = (k, def) => {
    const v0 = pa[k] ?? def, v1 = a[k] ?? def, v2 = b[k] ?? def, v3 = pb[k] ?? def;
    const u2 = u * u, u3 = u2 * u;
    return 0.5 * ((2 * v1) + (-v0 + v2) * u + (2 * v0 - 5 * v1 + 4 * v2 - v3) * u2 + (-v0 + 3 * v1 - 3 * v2 + v3) * u3);
  };
  return { w: Math.max(0.001, cr(1)) * scaleW, hu: Math.max(0.001, cr(2)), hd: Math.max(0.001, cr(3)), yc: cr(4, 0), n: cr(5, 2) };
}

class Builder {
  constructor() { this.pos = []; this.nrm = []; this.v = []; this.part = []; this.idx = []; }
  add(geo, v, part) {
    const base = this.pos.length / 3;
    const p = geo.attributes.position.array, n = geo.attributes.normal.array;
    for (let i = 0; i < p.length; i++) { this.pos.push(p[i]); this.nrm.push(n[i]); }
    const cnt = p.length / 3;
    for (let i = 0; i < cnt; i++) { this.v.push(typeof v === 'function' ? v(i, n[i * 3 + 1]) : v); this.part.push(part); }
    const ix = geo.index.array;
    for (let i = 0; i < ix.length; i++) this.idx.push(ix[i] + base);
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('aV', new THREE.Float32BufferAttribute(this.v, 1));
    g.setAttribute('aPart', new THREE.Float32BufferAttribute(this.part, 1));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}

function bodyGeometry(sp, L, rings, seg) {
  const pos = [], vv = [], idx = [];
  const ts = [];
  for (let i = 0; i <= rings; i++) ts.push(0.5 - 0.5 * Math.cos((Math.PI * i) / rings)); // denser at both ends
  for (const t of ts) {
    const s = profileAt(sp.prof, t, sp.widthScale || 1);
    const e = 2 / s.n;
    for (let j = 0; j < seg; j++) {
      const a = (j / seg) * Math.PI * 2;
      const c = Math.cos(a), sn = Math.sin(a);
      const x = Math.sign(c) * Math.pow(Math.abs(c), e) * s.w;
      const y = s.yc + Math.sign(sn) * Math.pow(Math.abs(sn), e) * (sn > 0 ? s.hu : s.hd);
      pos.push(x * L, y * L, (t - 0.5) * L);
      vv.push(sn);
    }
  }
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < seg; j++) {
      const a = i * seg + j, b = i * seg + ((j + 1) % seg), c = a + seg, d = b + seg;
      idx.push(a, c, b, b, c, d);
    }
  }
  // End caps (tail stock and snout).
  const capTail = pos.length / 3; const s0 = profileAt(sp.prof, 0, sp.widthScale || 1);
  pos.push(0, s0.yc * L, -0.5 * L - 0.002 * L); vv.push(0);
  const capNose = pos.length / 3; const s1 = profileAt(sp.prof, 1, sp.widthScale || 1);
  pos.push(0, s1.yc * L, 0.5 * L + Math.min(s1.w, s1.hu) * 0.6 * L); vv.push(0);
  for (let j = 0; j < seg; j++) {
    idx.push(capTail, j, (j + 1) % seg);
    const o = rings * seg;
    idx.push(capNose, o + ((j + 1) % seg), o + j);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return { geo: g, v: vv };
}

// A tapered airfoil plate: leading edge swept back, rounded tip.
function finGeometry(root, spanDir, chordDir, f, L, mirrorX) {
  const S = new THREE.Vector3(...spanDir).normalize();
  if (mirrorX) S.x *= -1;
  const C = new THREE.Vector3(...chordDir).normalize();
  // make chord perpendicular to span
  C.addScaledVector(S, -C.dot(S)).normalize();
  const N = new THREE.Vector3().crossVectors(S, C).normalize();
  const steps = 14, around = 18;
  const pos = [], idx = [], up = [];
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const chord = ((f.c0 + (f.c1 - f.c0) * u) * Math.sqrt(Math.max(0.0, 1 - Math.pow(u, 3))) + 0.004) * L;
    const le = root.clone().addScaledVector(S, u * f.span * L).addScaledVector(C, -f.sweep * Math.pow(u, 1.4) * f.span * L);
    // leading edge sits slightly forward of the root point at u=0
    le.addScaledVector(C, (1 - u) * 0.25 * f.c0 * L);
    for (let j = 0; j < around; j++) {
      const th = (j / around) * Math.PI * 2;
      const xi = 0.5 * (1 - Math.cos(th));                 // 0 leading edge -> 1 trailing edge
      const thick = 0.13 * chord * 2.4 * Math.sqrt(xi) * (1 - xi) * (j < around / 2 ? 1 : -1);
      const p = le.clone().addScaledVector(C, -xi * chord).addScaledVector(N, thick * (mirrorX ? -1 : 1));
      pos.push(p.x, p.y, p.z);
      up.push(N.y * thick * (mirrorX ? -1 : 1));
    }
  }
  for (let i = 0; i < steps; i++) for (let j = 0; j < around; j++) {
    const a = i * around + j, b = i * around + ((j + 1) % around), c = a + around, d = b + around;
    if (mirrorX) idx.push(a, b, c, b, d, c); else idx.push(a, c, b, b, c, d);
  }
  const tip = pos.length / 3;
  const last = steps * around;
  let cx = 0, cy = 0, cz = 0;
  for (let j = 0; j < around; j++) { cx += pos[(last + j) * 3]; cy += pos[(last + j) * 3 + 1]; cz += pos[(last + j) * 3 + 2]; }
  pos.push(cx / around, cy / around, cz / around); up.push(0);
  for (let j = 0; j < around; j++) {
    if (mirrorX) idx.push(last + j, last + ((j + 1) % around), tip); else idx.push(last + ((j + 1) % around), last + j, tip);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.userData.up = up;
  return g;
}

const PART = { body: 0, dorsal: 1, pec: 2, fluke: 3, caudal: 3, eye: 4, jaw: 5 };

function speciesGeometry(sp, detail) {
  const L = sp.L;
  const B = new Builder();
  const rings = Math.round(72 * detail), seg = Math.round(44 * detail);
  const body = bodyGeometry(sp, L, rings, seg);
  B.add(body.geo, (i) => body.v[i] ?? 0, PART.body);

  for (const f of sp.fins) {
    const s = profileAt(sp.prof, f.at, sp.widthScale || 1);
    const z = (f.at - 0.5) * L;
    const sides = f.pair ? [1, -1] : [1];
    for (const side of sides) {
      let root;
      if (f.kind === 'dorsal') root = new THREE.Vector3(0, (s.yc + s.hu * (f.top ?? 0.9)) * L, z);
      else if (f.kind === 'pec') root = new THREE.Vector3(side * s.w * (f.side ?? 0.85) * L, (s.yc - s.hd * (f.low ?? 0.45)) * L, z);
      else root = new THREE.Vector3(side * (f.x ?? 0) * L, (s.yc + (f.y ?? 0)) * L, -0.5 * L + 0.01 * L);
      const g = finGeometry(root, f.dir, [0, 0, 1], f, L, side < 0);
      const [vt, vb] = f.v;
      B.add(g, (i) => (g.userData.up[i] >= -1e-6 ? vt : vb), PART[f.kind]);
    }
  }
  if (sp.jaw) {
    // Sperm whale: the narrow, pale lower jaw tucked under the box head.
    const jaw = { prof: [[0, .012, .008, .01], [.5, .02, .01, .012], [1, .01, .006, .008]] };
    const jg = bodyGeometry(jaw, L * 0.36, 20, 18).geo;
    const s = profileAt(sp.prof, 0.8);
    jg.translate(0, (s.yc - s.hd * 0.93) * L, 0.31 * L);
    B.add(jg, -1, PART.jaw);
  }
  if (sp.eye) {
    const [t, dy] = sp.eye;
    const s = profileAt(sp.prof, t, sp.widthScale || 1);
    const r = Math.max(0.012, 0.0065 * L);
    for (const side of [1, -1]) {
      const g = new THREE.SphereGeometry(r, 12, 8);
      g.translate(side * s.w * 0.93 * L, (s.yc + dy) * L, (t - 0.5) * L);
      B.add(g, 0, PART.eye);
    }
  }
  return B.build();
}

// ---------------------------------------------------------------------------
const sharedTime = { value: 0 };

const SKIN_GLSL = /* glsl */`
  uniform float uSpecies, uLine, uLen;
  uniform vec3 uBack, uBelly;
  varying vec3 vQ; varying float vV; varying float vPart;
  float h3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float n3(vec3 x) {
    vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y), f.z);
  }
  float ell(vec2 p, vec2 c, vec2 r) { vec2 d = (p - c) / r; return 1.0 - smoothstep(0.85, 1.0, dot(d, d)); }
  vec3 skin() {
    vec3 q = vQ; float v = vV; int sp = int(uSpecies + 0.5);
    float nB = n3(q * 9.0), nF = n3(q * 46.0);
    float shade = smoothstep(uLine - 0.22, uLine + 0.22, v + (nB - 0.5) * 0.25);
    vec3 col = mix(uBelly, uBack, shade);
    col *= 0.92 + 0.16 * nF;
    if (vPart > 3.5 && vPart < 4.5) return vec3(0.02);
    if (sp == 1) { // humpback: mottled white belly, white flippers, white fluke underside
      if (vPart > 1.5 && vPart < 2.5) col = mix(vec3(0.9), uBack, step(0.62, n3(q * 30.0)) * step(0.0, v));
      if (vPart > 2.5 && vPart < 3.5 && v < 0.0) col = mix(vec3(0.92), uBack, step(0.66, n3(q * 26.0)) + smoothstep(0.03, 0.0, abs(q.z + 0.56)));
      if (q.z > 0.3 && v > 0.2) col *= 1.0 - 0.45 * step(0.82, n3(q * 70.0)); // tubercles
    } else if (sp == 2) { // sperm whale: wrinkled, white lips
      col *= 0.85 + 0.3 * n3(vec3(q.z * 60.0, q.y * 6.0, q.x * 6.0));
      if (vPart > 4.5) col = vec3(0.86, 0.84, 0.8);
    } else if (sp == 3) { // orca
      float white = 0.0;
      white = max(white, step(v, -0.5) * step(-0.12, q.z));
      white = max(white, ell(vec2(q.z, v), vec2(-0.17, -0.25), vec2(0.13, 0.36)) * step(0.0, -0.06 - q.z + 0.3));
      white = max(white, ell(vec2(q.z, v), vec2(0.335, 0.42), vec2(0.06, 0.13)) * step(vPart, 0.5));
      if (vPart > 2.5 && vPart < 3.5 && v < 0.0) white = 1.0;
      if (vPart > 0.5 && vPart < 2.5) white = 0.0;
      col = mix(col, vec3(0.94), white);
      float saddle = ell(vec2(q.z, v), vec2(-0.08, 1.0), vec2(0.1, 0.35)) * step(vPart, 0.5);
      col = mix(col, vec3(0.36, 0.38, 0.4), saddle * 0.6);
    } else if (sp == 4 || sp == 5) { // pilot & false killer: chest blaze
      col = mix(col, vec3(0.42, 0.44, 0.45), ell(vec2(q.z, v), vec2(0.27, -0.95), vec2(0.1, 0.3)) * step(vPart, 0.5));
      if (sp == 4) col = mix(col, vec3(0.22, 0.24, 0.25), ell(vec2(q.z, v), vec2(0.0, 0.95), vec2(0.12, 0.3)) * 0.5 * step(vPart, 0.5));
    } else if (sp == 6) { // Risso's: covered in white scars, paler head
      float sc = smoothstep(0.985, 0.998, sin(q.z * 140.0 + q.y * 70.0 + n3(q * 5.0) * 22.0));
      float sc2 = smoothstep(0.988, 0.999, sin(q.z * 90.0 - q.y * 110.0 + n3(q * 7.0 + 3.0) * 25.0));
      col = mix(col, vec3(0.93), max(sc, sc2) * 0.8 * smoothstep(0.35, 0.6, n3(q * 14.0)));
      col = mix(col, vec3(0.86), smoothstep(0.32, 0.45, q.z) * 0.6);
      if (vPart > 0.5 && vPart < 1.5) col *= 0.6;
    } else if (sp == 7) { // spinner: dark cape, grey flank, white belly
      vec3 flank = vec3(0.55, 0.59, 0.62);
      col = mix(mix(uBelly, flank, smoothstep(-0.45, -0.3, v)), uBack, smoothstep(0.25, 0.4, v + 0.15 * sin(q.z * 9.0)));
      if (q.z > 0.43) col *= 0.55;
    } else if (sp == 8) { // bottlenose: soft cape
      col = mix(col, uBack * 0.85, smoothstep(0.55, 0.8, v) * smoothstep(-0.2, 0.2, q.z));
    } else if (sp == 9 || sp == 10) { // Bryde's / fin: head ridges, pleats
      if (q.z > 0.3 && v > 0.7) col *= 1.0 - 0.5 * smoothstep(0.003, 0.0, min(abs(q.x), abs(abs(q.x) - 0.016)));
      if (sp == 10 && q.x > 0.0 && q.z > 0.28 && v < 0.2) col = mix(col, vec3(0.9), 0.85); // fin whale's white right jaw
      if (sp == 10) col = mix(col, uBack * 1.5, ell(vec2(q.z, v), vec2(0.22, 0.55), vec2(0.06, 0.3)) * 0.5);
    } else if (sp == 11) { // Cuvier's: pale head, linear and cookie-cutter scars
      col = mix(col, vec3(0.86, 0.82, 0.74), smoothstep(0.18, 0.4, q.z));
      float sc = smoothstep(0.975, 0.997, sin(q.z * 120.0 + q.y * 30.0 + n3(q * 4.0) * 18.0));
      vec3 c = q * 55.0; float cell = n3(floor(c));
      float oval = step(0.9, cell) * (1.0 - smoothstep(0.18, 0.3, length(fract(c.zy) - 0.5)));
      col = mix(col, vec3(0.92, 0.9, 0.84), max(sc * smoothstep(0.4, 0.65, n3(q * 10.0)), oval) * 0.75);
    } else if (sp == 12) { // whale shark: a loose checkerboard of pale spots between wavering pale bars
      // the grid is warped by noise and every cell's spot is jittered, resized or left out,
      // so it reads as skin, not a lattice; finer spots on the head, as on the real fish
      float head = smoothstep(0.24, 0.36, q.z);
      vec2 g = vec2(q.z * mix(44.0, 64.0, head), atan(q.x, q.y) * mix(5.5, 7.5, head));   // rows by angle round the body: no smear on the flat top
      g += vec2(n3(q * 7.0) - 0.5, n3(q * 7.0 + 11.0) - 0.5) * 1.6;
      vec2 cid = floor(g);
      float hA = h3(vec3(cid, 1.0)), hB = h3(vec3(cid, 2.0)), hC = h3(vec3(cid, 3.0));
      vec2 f = fract(g) - 0.5 + (vec2(hA, hB) - 0.5) * 0.62;
      float rad = mix(0.07, 0.17, hC) * mix(1.0, 0.8, head);
      float spot = (1.0 - smoothstep(rad * 0.7, rad, length(f * vec2(1.0, 1.0 + 0.4 * (hA - 0.5))))) * step(0.14, hB);
      // bars: wavy, broken into dashes, behind the head only
      float wave = q.z * 20.0 + (n3(q * 9.0) - 0.5) * 0.9 + (n3(q * 31.0) - 0.5) * 0.25;
      float bar = (1.0 - smoothstep(0.012, 0.03, abs(fract(wave) - 0.5))) * (1.0 - head) * smoothstep(0.35, 0.55, n3(q * vec3(4.0, 26.0, 4.0)));
      float dorsalSide = smoothstep(-0.55, -0.15, v + (n3(q * 5.0) - 0.5) * 0.2);
      col = mix(col, vec3(0.7, 0.74, 0.72), max(spot * 0.9, bar * 0.34) * dorsalSide);
      if (q.z > 0.495 && abs(v + 0.05) < 0.2 && vPart < 0.5) col = vec3(0.04, 0.05, 0.06); // mouth
      if (vPart < 0.5 && q.z > 0.27 && q.z < 0.33 && v > -0.4 && v < 0.35) col *= 1.0 - 0.6 * smoothstep(0.004, 0.0, abs(fract(q.z * 110.0) - 0.5) - 0.4); // gill slits
    }
    return col;
  }`;

function speciesMaterial(sp) {
  const mat = new THREE.MeshPhysicalMaterial({ roughness: 0.48, metalness: 0, clearcoat: 0.45, clearcoatRoughness: 0.35, side: THREE.DoubleSide });
  const u = {
    uTime: sharedTime, uSwim: { value: 1 }, uSeed: { value: Math.random() * 6.28 }, uRate: { value: 1 },
    uSpecies: { value: sp.id }, uLine: { value: sp.line }, uLen: { value: sp.L }, uFish: { value: sp.fish ? 1 : 0 },
    uBack: { value: new THREE.Color(sp.back) }, uBelly: { value: new THREE.Color(sp.belly) },
  };
  mat.userData.u = u;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', /* glsl */`#include <common>
        attribute float aV; attribute float aPart;
        uniform float uTime, uSwim, uSeed, uRate, uLen, uFish;
        varying vec3 vQ; varying float vV; varying float vPart;
        // Swim wave: head steady, amplitude growing toward the flukes.
        float swimOff(float z) {
          float zt = z / uLen;
          float env = pow(clamp((0.32 - zt) / 0.85, 0.0, 1.3), 1.8);
          return uSwim * uLen * (0.045 + uFish * 0.03) * env * sin(uTime * uRate * 2.2 + uSeed - (0.5 - zt) * 4.2)
               + uFish * uSwim * uLen * 0.012 * sin(uTime * uRate * 2.2 + uSeed + 1.2) * (1.0 - env);
        }`)
      .replace('#include <beginnormal_vertex>', /* glsl */`#include <beginnormal_vertex>
        {
          float e = 0.01 * uLen;
          float sl = (swimOff(position.z + e) - swimOff(position.z - e)) / (2.0 * e);
          if (uFish > 0.5) objectNormal.z -= sl * objectNormal.x; else objectNormal.z -= sl * objectNormal.y;
          objectNormal = normalize(objectNormal);
        }`)
      .replace('#include <begin_vertex>', /* glsl */`#include <begin_vertex>
        vQ = position / uLen; vV = aV; vPart = aPart;
        if (uFish > 0.5) transformed.x += swimOff(position.z); else transformed.y += swimOff(position.z);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${SKIN_GLSL}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n diffuseColor.rgb = skin();`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n if (vPart > 3.5 && vPart < 4.5) roughnessFactor = 0.12;`);
  };
  mat.customProgramCacheKey = () => 'sea-life-v1';
  return mat;
}

const geoCache = new Map();
/** A swimming animal: Object3D nose +Z, with .userData.swim (0..2 amplitude) and .userData.rate. */
export function createAnimal(key, { detail = 1, rate = 1 } = {}) {
  const sp = SPECIES[key];
  const ck = key + detail;
  if (!geoCache.has(ck)) geoCache.set(ck, speciesGeometry(sp, detail));
  const mat = speciesMaterial(sp);
  mat.userData.u.uRate.value = rate * (sp.L < 4 ? 1.9 : sp.L < 8 ? 1.25 : 0.75);
  const mesh = new THREE.Mesh(geoCache.get(ck), mat);
  mesh.frustumCulled = false;
  const holder = new THREE.Group();
  holder.add(mesh);
  holder.userData = { key, species: sp, u: mat.userData.u, length: sp.L };
  holder.visible = false;
  return holder;
}

export function setSeaTime(t) { sharedTime.value = t; }
