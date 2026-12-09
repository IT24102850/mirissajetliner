import { THREE } from '../lib.js';

/**
 * The tour's boat rig: the 59 ft model from tools/boat/build.mjs at the world origin
 * (boat coordinates = world coordinates when it isn't bobbing or under way), and
 * everything the walkthrough does to it.
 *
 *   root      → moves the boat forward (stops 19–20)
 *   bob       → heave / pitch / roll (summed sines; × 0.3 while the camera is aboard)
 *   model     → gltf.scene (Boat_Root_SeaMotion → Z_* zones)
 *
 * Shell materials (hull, superstructure, rails, decks…) get one shader patch that does
 * both cutaways, so turning them on never recompiles anything:
 *   - section cut: fragments past a world-space plane are discarded; a ~2 px amber line
 *     marks the cut edge (desktop);
 *   - x-ray: a cyan fresnel (#7dd3fc, ~0.35) with depth-write off, additive on desktop.
 * The engine room and running gear keep their own materials and stay lit.
 */
const SHELL = new Set(['Z_Hull', 'Z_Structure', 'Z_Rails', 'Z_Boarding', 'Z_AftDeck', 'Z_FBSeats', 'Z_FBHelm', 'Z_Stairs', 'Z_Mast']);
const INNER = new Set(['Z_Salon', 'Z_Galley', 'Z_LowerHelm', 'Z_HeadP', 'Z_HeadS', 'Z_Cabin', 'Z_Foredeck', 'Z_Bow', 'Z_Props']);
const ENGINE = new Set(['Z_EngineRoom', 'Z_EngP', 'Z_EngS', 'Z_RunningGear']);
// what the collision ray tests while the camera is inside (small zones only: the hull is 170k triangles)
const WALLS = new Set(['Z_Structure', 'Z_Salon', 'Z_Galley', 'Z_LowerHelm', 'Z_HeadP', 'Z_HeadS', 'Z_Cabin', 'Z_AftDeck']);

const _v = new THREE.Vector3(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4(), _m2 = new THREE.Matrix4();

export function createRig({ stage, small, calm, hotspots }) {
  const root = new THREE.Group(); root.name = 'TourBoat';
  const bob = new THREE.Group(); root.add(bob);
  stage.scene.add(root);

  // ---------- shared uniforms for the shell patch ----------
  const U = {
    uCut: { value: new THREE.Vector4(0, 0, 1, 99) },    // world plane: n·x > w is cut away
    uBand: { value: small ? 0 : 2.0 },                   // cut-edge line width in px (0 = plain clipping)
    uXray: { value: 0 },
    uXrayCol: { value: new THREE.Color('#7dd3fc') },
  };
  function patch(mat, { cut }) {
    const m = mat.clone();
    m.userData.tour = { cutOn: { value: cut ? 1 : 0 }, op: { value: 1 }, base: { transparent: m.transparent, depthWrite: m.depthWrite, blending: m.blending, opacity: m.opacity } };
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U, { uCutOn: m.userData.tour.cutOn, uOp: m.userData.tour.op });
      sh.vertexShader = sh.vertexShader
        .replace('void main() {', 'varying vec3 vTourW;\nvoid main() {')
        .replace('#include <project_vertex>', '#include <project_vertex>\n  vTourW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader
        .replace('void main() {', 'varying vec3 vTourW;\nuniform vec4 uCut; uniform float uCutOn, uBand, uXray, uOp; uniform vec3 uXrayCol;\nvoid main() {\n  float tourD = dot(vTourW, uCut.xyz) - uCut.w;\n  if (uCutOn > 0.5 && tourD > 0.0) discard;')
        .replace('#include <opaque_fragment>', `#include <opaque_fragment>
  gl_FragColor.a = min(gl_FragColor.a, uOp);   // fades work even on materials compiled OPAQUE
  if (uCutOn > 0.5 && uBand > 0.0) { float bw = fwidth(tourD) * uBand; if (tourD > -bw) gl_FragColor = vec4(1.0, 0.66, 0.2, 1.0) * 1.7; }
  if (uXray > 0.001) {
    float fr = 1.0 - abs(dot(normalize(normal), normalize(vViewPosition)));
    vec3 xc = uXrayCol * (0.12 + 1.1 * fr * fr);
    gl_FragColor = mix(gl_FragColor, vec4(xc, 0.35 * (0.3 + fr)), uXray);
  }`);
    };
    m.customProgramCacheKey = () => 'tour-shell';
    return m;
  }

  // ---------- the amber pulse / zone highlight (one shared additive fresnel) ----------
  const pulseMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    uniforms: { uA: { value: 0 }, uCol: { value: new THREE.Color('#fbbf24') } },
    vertexShader: 'varying vec3 vN; varying vec3 vV; void main(){ vec4 mv = modelViewMatrix * vec4(position,1.); vN = normalize(normalMatrix * normal); vV = -mv.xyz; gl_Position = projectionMatrix * mv; }',
    fragmentShader: 'uniform float uA; uniform vec3 uCol; varying vec3 vN; varying vec3 vV; void main(){ float f = 1.0 - abs(dot(normalize(vN), normalize(vV))); gl_FragColor = vec4(uCol * (0.15 + 1.4 * f * f * f), uA); }',
  });

  // ---------- life jackets (the locker's contents: simple orange capsules) ----------
  const jackets = new THREE.Group();
  const jacketMat = new THREE.MeshStandardMaterial({ color: '#f97316', roughness: 0.7 });
  const jg = new THREE.CapsuleGeometry(0.07, 0.24, 4, 8);
  for (let i = 0; i < 4; i++) { const j = new THREE.Mesh(jg, jacketMat); j.rotation.z = Math.PI / 2; j.position.set(3.05 + i * 0.1, 1.75, 1.25); jackets.add(j); }
  jackets.visible = false;
  bob.add(jackets);

  // ---------- interior lamps: a fixed pool of point lights (never changes the light count) ----------
  const LAMPS = (hotspots.lights || []).filter((l) => /Salon|Head|Cabin/.test(l.name));
  const pool = Array.from({ length: small ? 3 : 6 }, () => { const l = new THREE.PointLight('#ffe8c8', 0, 3.6, 2); bob.add(l); return l; });
  const fillHemi = new THREE.HemisphereLight('#fff3e0', '#3a3530', 0);   // soft daylight inside (stands in for window area lights)
  bob.add(fillHemi);

  // ---------- chartplotter screens (a moving dot along a route, drawn to a canvas) ----------
  const chart = document.createElement('canvas'); chart.width = 256; chart.height = 160;
  const chartTex = new THREE.CanvasTexture(chart); chartTex.colorSpace = THREE.SRGBColorSpace;
  const chartMat = new THREE.MeshBasicMaterial({ map: chartTex, toneMapped: false });
  const route = [[0.12, 0.8], [0.3, 0.62], [0.5, 0.55], [0.7, 0.38], [0.86, 0.2]];
  function drawChart(time) {
    const g = chart.getContext('2d'), W = chart.width, H = chart.height;
    g.fillStyle = '#071a26'; g.fillRect(0, 0, W, H);
    g.strokeStyle = 'rgba(125,211,252,.18)'; g.lineWidth = 1;
    for (let i = 1; i < 8; i++) { g.beginPath(); g.moveTo(i * W / 8, 0); g.lineTo(i * W / 8, H); g.stroke(); }
    for (let i = 1; i < 5; i++) { g.beginPath(); g.moveTo(0, i * H / 5); g.lineTo(W, i * H / 5); g.stroke(); }
    g.fillStyle = '#d6c08a'; g.beginPath(); g.moveTo(0, H); g.lineTo(0, H * 0.78); g.quadraticCurveTo(W * 0.18, H * 0.86, W * 0.3, H); g.fill();   // the coast
    g.strokeStyle = '#fbbf24'; g.lineWidth = 2; g.setLineDash([6, 4]); g.beginPath();
    route.forEach(([x, y], i) => (i ? g.lineTo(x * W, y * H) : g.moveTo(x * W, y * H))); g.stroke(); g.setLineDash([]);
    const k = (time * 0.05) % 1, seg = k * (route.length - 1), i = Math.floor(seg), f = seg - i;
    const a = route[i], b = route[Math.min(i + 1, route.length - 1)];
    g.fillStyle = '#34d399'; g.beginPath(); g.arc((a[0] + (b[0] - a[0]) * f) * W, (a[1] + (b[1] - a[1]) * f) * H, 5, 0, 7); g.fill();
    g.fillStyle = '#e0f2fe'; g.font = '600 13px Inter, sans-serif'; g.fillText('Whale Watching Spot', W * 0.42, H * 0.13);
    g.fillStyle = '#fbbf24'; g.beginPath(); g.arc(route[4][0] * W, route[4][1] * H, 4, 0, 7); g.fill();
    chartTex.needsUpdate = true;
  }

  // ---------- dry hull: no sea surface inside the boat's waterplane (seen during the x-ray) ----------
  const water = stage.above && stage.above.water;
  const dry = { m: { value: new THREE.Matrix4() }, on: { value: 0 } };
  if (water) {
    const wm = water.material;
    wm.uniforms.uDryM = dry.m; wm.uniforms.uDry = dry.on;
    wm.fragmentShader = wm.fragmentShader
      .replace('void main() {', 'uniform mat4 uDryM; uniform float uDry;\nvoid main() {\n  if (uDry > 0.5) { vec3 bl = (uDryM * vec4(worldPosition.xyz, 1.0)).xyz; float hb = 2.35 * pow(clamp((18.4 - bl.x) / 7.5, 0.0, 1.0), 0.55); if (bl.x > -0.15 && bl.x < 18.4 && abs(bl.z) < hb) discard; }');
    wm.needsUpdate = true;
  }

  // ---------- wake + bow wave (only while under way) ----------
  const wakeMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uT: { value: 0 }, uA: { value: 0 } },
    vertexShader: 'varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
    fragmentShader: /* glsl */`uniform float uT, uA; varying vec2 vP;
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
      void main(){
        float x = -vP.x, z = abs(vP.y);                       // x: metres astern of the transom
        float spread = 2.2 + x * 0.34;                          // the V (Kelvin-ish arms)
        float arm = exp(-pow((z - spread) / (0.6 + x * 0.05), 2.0));
        float trough = exp(-pow(z / (1.6 + x * 0.06), 2.0)) * 0.8;  // the churned prop wash
        float fade = smoothstep(0.0, 2.0, x) * (1.0 - smoothstep(18.0, 60.0, x));
        float foam = (arm + trough) * fade * (0.55 + 0.45 * n(vec2(x * 0.7 - uT * 3.0, z * 1.3)));
        gl_FragColor = vec4(vec3(0.93, 0.97, 1.0), clamp(foam, 0.0, 1.0) * 0.75 * uA);
      }`,
  });
  const wake = new THREE.Mesh(new THREE.PlaneGeometry(60, 40, 1, 1).translate(-30, 0, 0), wakeMat);
  wake.rotation.x = -Math.PI / 2; wake.position.set(-0.2, 0.03, 0); wake.renderOrder = 2; wake.visible = false;
  root.add(wake);

  // ---------- model state ----------
  let cur = null;          // { kind, scene, zones, meshes, shellMats, canopyMats, collide, parts }
  const pulse = { meshes: [], t: 0 };

  function build(gltf, kind) {
    const scene = gltf.scene;
    const zones = new Map();
    scene.traverse((o) => { if (o.name && o.name.startsWith('Z_') && !o.name.includes('~')) zones.set(o.name, o); });
    const zoneOf = (o) => { while (o && !(o.name && zones.get(o.name) === o)) o = o.parent; return o ? o.name : ''; };
    const meshes = [], collide = [], canopy = { cloth: [], frame: [] }, matCache = new Map();
    const shellMats = new Set();
    scene.traverse((o) => {
      if (!o.isMesh) return;
      const z = zoneOf(o);
      o.userData.zone = z;
      meshes.push(o);
      if (ENGINE.has(z)) return;
      const cls = z === 'Z_Canopy' ? (isCloth(o) ? 'cloth' : 'frame') : SHELL.has(z) ? 'shell' : (z === 'Z_HeadP' || z === 'Z_HeadS') ? 'head' : INNER.has(z) ? 'inner' : 'shell';
      const key = (m) => `${m.uuid}|${cls}`;
      const swap = (m) => {
        if (!matCache.has(key(m))) { const pm = patch(m, { cut: cls === 'shell' || cls === 'head' }); matCache.set(key(m), pm); shellMats.add(pm); if (cls === 'cloth') canopy.cloth.push(pm); if (cls === 'frame') canopy.frame.push(pm); }
        return matCache.get(key(m));
      };
      o.material = Array.isArray(o.material) ? o.material.map(swap) : swap(o.material);
      // interior light fixtures: a soft glow, not a bloom flare in a 1.7 m cabin (the pool lights do the lighting)
      if (INNER.has(z)) for (const m of [].concat(o.material)) if (/^Light_White/.test(m.name) && m.emissiveIntensity > 0.4) m.emissiveIntensity = 0.4;
      if (WALLS.has(z)) collide.push(o);
    });
    // screens: a chart plane over each chartplotter's display face
    scene.traverse((o) => {
      if (!/Chartplotter$/.test(o.name || '')) return;
      const box = new THREE.Box3().setFromObject(o);
      const c = box.getCenter(new THREE.Vector3()), s = box.getSize(new THREE.Vector3());
      // the display faces aft and up: put a plane on the aft face, tilted like the console
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(Math.max(s.z, 0.12) * 0.82, Math.max(s.y, 0.1) * 0.78), chartMat);
      plane.position.set(box.min.x - 0.004, c.y, c.z);
      plane.rotation.y = -Math.PI / 2;
      scene.add(plane);
    });
    const parts = findParts(scene);
    return { kind, scene, zones, zoneOf, meshes, collide, canopy, shellMats, parts };
  }
  const isCloth = (o) => { for (let p = o; p; p = p.parent) if (p.name === 'Canopy_Canvas_Cloth') return true; return false; };

  /** moving parts: [node, pivot point (parent space), axis (parent space), base matrix] */
  function findParts(scene) {
    const parts = {};
    const add = (key, o, pivot, axis) => {
      o.updateMatrix();
      (parts[key] = parts[key] || []).push({ o, pivot, axis, base: o.matrix.clone() });
      o.matrixAutoUpdate = false;
    };
    const centreIn = (o) => { const b = new THREE.Box3().setFromObject(o); const c = b.getCenter(new THREE.Vector3()); return o.parent.worldToLocal(c); };
    const boxIn = (o) => {
      // bounds in the parent's space (the scene is unmoved while the rig is built)
      const b = new THREE.Box3().setFromObject(o);
      const inv = new THREE.Matrix4().copy(o.parent.matrixWorld).invert();
      return b.applyMatrix4(inv);
    };
    scene.updateMatrixWorld(true);
    scene.traverse((o) => {
      const n = o.name || '';
      if (/^Radar_Dome$/.test(n)) add('radar', o, centreIn(o), new THREE.Vector3(0, 1, 0));
      else if (/^Propeller_(Port|Stbd)_Blades$/.test(n)) add('props', o, new THREE.Vector3().setFromMatrixPosition(o.matrix), new THREE.Vector3(1, -0.09, 0).normalize());
      else if (/^Rudder_(Port|Stbd)_Pivot$/.test(n)) add('rudders', o, new THREE.Vector3().setFromMatrixPosition(o.matrix), new THREE.Vector3(0, 1, 0));
      else if (/^(FB_Helm|LowerHelm)_Wheel_Pivot$/.test(n)) add(n.startsWith('FB') ? 'wheelFB' : 'wheelLower', o, new THREE.Vector3().setFromMatrixPosition(o.matrix), new THREE.Vector3(1, 0, 0));
      else if (/^EngineHatch_Hinge_\d+$/.test(n)) add('hatches', o, new THREE.Vector3().setFromMatrixPosition(o.matrix), new THREE.Vector3(0, 0, 1));
      else if (/^Head_[PS]_Door_Hinge$/.test(n)) add(n.includes('_P_') ? 'doorP' : 'doorS', o, new THREE.Vector3().setFromMatrixPosition(o.matrix), new THREE.Vector3(0, 1, 0));
      else if (/^Engine_(Port|Stbd)_Pulley_\d$/.test(n)) add('pulleys', o, centreIn(o), new THREE.Vector3(1, 0, 0));
      else if (/^Windshield_Wiper_\d$/.test(n)) { const b = boxIn(o); add('wipers', o, new THREE.Vector3((b.min.x + b.max.x) / 2, b.min.y, (b.min.z + b.max.z) / 2), new THREE.Vector3(1, 0.5, 0).normalize()); }
      else if (n === 'Salon_SlidingDoor') add('salonDoor', o, null, null);
      else if (n === 'Foredeck_HatchLid') { const b = boxIn(o); add('hatchLid', o, new THREE.Vector3(b.min.x, b.max.y, 0), new THREE.Vector3(0, 0, 1)); }
      else if (n === 'LifeJacket_Locker_Lid') { const b = boxIn(o); add('lockerLid', o, new THREE.Vector3(0, b.max.y, b.max.z), new THREE.Vector3(1, 0, 0)); }
    });
    return parts;
  }
  function turn(list, a, i0 = 0) {
    if (!list) return;
    list.forEach((p, i) => {
      const ang = typeof a === 'function' ? a(i + i0) : a;
      _m.makeTranslation(p.pivot.x, p.pivot.y, p.pivot.z)
        .multiply(_m2.makeRotationAxis(p.axis, ang))
        .multiply(new THREE.Matrix4().makeTranslation(-p.pivot.x, -p.pivot.y, -p.pivot.z));
      p.o.matrix.multiplyMatrices(_m, p.base);
    });
  }
  function slide(list, dx, dy, dz) {
    if (!list) return;
    list.forEach((p) => { p.o.matrix.copy(p.base); p.o.matrix.elements[12] += dx; p.o.matrix.elements[13] += dy; p.o.matrix.elements[14] += dz; });
  }

  /** install a parsed glTF (exterior first, then the full build); resolves once it's on screen */
  async function setModel(gltf, kind) {
    const next = build(gltf, kind);
    // the exterior build is swapped out for the full one before the tour dives: above-water set only
    try { await stage.precompile(next.scene, kind === 'exterior' ? ['above'] : undefined); } catch (e) { /* compiles on first sight instead */ }
    if (cur) { bob.remove(cur.scene); }
    bob.add(next.scene);
    cur = next;
    pulse.meshes.forEach((m) => m.parent && m.parent.remove(m)); pulse.meshes = [];
    return cur;
  }
  /** compile the cutaway/x-ray/pulse states once up front, so the first time they show doesn't hitch */
  function prewarm() {
    if (!cur) return;
    // Compile the model, the jackets and a pulse probe — not `bob`: bob holds the lamp pool and is
    // already in the scene, and compiling an object that's in its target scene counts its lights
    // twice, so every program came out with the wrong light count and compiled again on first sight.
    const probe = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.01, 0.01), pulseMat);
    const solid = Promise.all([cur.scene, jackets, probe].map((o) => stage.precompile(o)));
    // The x-ray and the canopy fade switch shell materials to transparent, which is another program
    // (no OPAQUE define; double-sided ones draw in two passes) — link that state too, or each compiles
    // on the main thread the first time it fades. Programs are created synchronously, so the flag is
    // only flipped around the call; one dressing per task keeps frames flowing in between.
    const seeThrough = (mode) => {
      const keep = [...cur.shellMats].map((m) => [m, m.transparent]);
      keep.forEach(([m]) => { m.transparent = true; });
      const pr = stage.precompile(cur.scene, [mode]);
      keep.forEach(([m, t]) => { m.transparent = t; });
      return pr;
    };
    const nextTask = () => new Promise((r) => setTimeout(r, 0));
    solid.then(nextTask).then(() => seeThrough('above')).then(nextTask).then(() => seeThrough('below')).catch(() => {});
  }

  function highlight(zoneNames) {
    if (!cur) return;
    pulse.meshes.forEach((m) => m.parent && m.parent.remove(m)); pulse.meshes = [];
    for (const z of zoneNames) {
      const zn = cur.zones.get(z);
      if (!zn) continue;
      zn.traverse((o) => {
        if (!o.isMesh || o.userData.pulse) return;
        const m = new THREE.Mesh(o.geometry, pulseMat);
        m.userData.pulse = true; m.renderOrder = 5;
        m.position.copy(o.position); m.quaternion.copy(o.quaternion); m.scale.copy(o.scale);
        if (!o.matrixAutoUpdate) { m.matrixAutoUpdate = false; m.matrix.copy(o.matrix); }
        o.parent.add(m); pulse.meshes.push(m);
      });
    }
    pulse.t = 0;
  }

  // ---------- per frame ----------
  const st = { wipeT: -1, lastT: 0, run: 0, lampT: 0, chartAt: -1 };
  /**
   * k: { t, time, dt, onboard, inside, xray, cut:{amt,cut}, canopy, run, underway, visible(z), camPos }
   */
  function update(k) {
    const { t, time, dt } = k;
    // sea motion: heave ±4 cm, pitch ±0.8°, roll ±1.2° (summed sines); 30 % while aboard
    const amp = (calm ? 0.5 : 1) * (1 - 0.7 * k.onboard);
    bob.position.y = amp * (0.028 * Math.sin(time * 1.05) + 0.012 * Math.sin(time * 1.9 + 1.3));
    bob.rotation.z = amp * THREE.MathUtils.degToRad(0.8) * (0.7 * Math.sin(time * 0.62 + 0.5) + 0.3 * Math.sin(time * 1.31));   // pitch (bow up/down: about Z)
    bob.rotation.x = amp * THREE.MathUtils.degToRad(1.2) * (0.75 * Math.sin(time * 0.81) + 0.25 * Math.sin(time * 1.7 + 2.1));  // roll (about the keel, X)
    // under way: the boat runs forward toward the sun
    root.position.x = 36 * Math.min(1, k.run) * Math.min(1, k.run) * 0.9 + (k.run > 1 ? (k.run - 1) * 30 : 0);
    root.updateMatrixWorld(true);
    _m.copy(bob.matrixWorld).invert(); dry.m.value.copy(_m);
    dry.on.value = k.xray > 0.02 ? 1 : 0;

    if (!cur) return;
    const P = cur.parts;
    // zones worth drawing
    for (const [z, node] of cur.zones) node.visible = k.visible(z);
    // canopy fade (upper-deck stops): canvas → 15 %, bows and posts → 40 %
    const co = k.canopy;
    const fadeMat = (m, op) => {
      const b = m.userData.tour.base;
      m.userData.tour.op.value = b.opacity * op;
      if (m.userData.tour.xr) return;              // the x-ray owns the blend state while it's on
      m.transparent = op < 0.995 || b.transparent;
      m.depthWrite = op > 0.995 ? b.depthWrite : false;
    };
    cur.canopy.cloth.forEach((m) => fadeMat(m, 1 - 0.85 * co));
    cur.canopy.frame.forEach((m) => fadeMat(m, 1 - 0.6 * co));
    // section cut: the plane slides in from beyond the hull
    if (k.cut.amt > 0.001 && k.cut.cut) {
      const c = k.cut.cut;
      _v.set(...c.n).transformDirection(bob.matrixWorld);
      const d = c.d + (1 - k.cut.amt) * 4;
      const pnt = new THREE.Vector3(...c.n).multiplyScalar(d).applyMatrix4(bob.matrixWorld);
      U.uCut.value.set(_v.x, _v.y, _v.z, _v.dot(pnt));
    } else U.uCut.value.set(0, 0, 1, 99);
    // x-ray: shell goes see-through, the engine room stays lit
    const xr = k.xray;
    U.uXray.value = xr;
    for (const m of cur.shellMats) {
      if (m.userData.tour.xr === (xr > 0.001)) continue;
      m.userData.tour.xr = xr > 0.001;
      const b = m.userData.tour.base;
      if (m.userData.tour.xr) { m.transparent = true; m.depthWrite = false; m.blending = small ? THREE.NormalBlending : THREE.AdditiveBlending; }
      else { m.transparent = b.transparent; m.depthWrite = b.depthWrite; m.blending = b.blending; }
    }
    // moving parts
    if (P.radar) turn(P.radar, (time * Math.PI * 2) / 8);
    const spin = k.underway;
    st.run += dt * (2 + 26 * spin);
    if (P.props) turn(P.props, (i) => (i ? -1 : 1) * st.run);
    const helmT = Math.max(band01(t, 0.37, 0.41), band01(t, 0.72, 0.76));
    const steer = Math.sin(time * 0.7) * 0.35 * Math.max(helmT, band01(t, 0.87, 0.91));
    if (P.wheelFB) turn(P.wheelFB, steer * 2.2);
    if (P.wheelLower) turn(P.wheelLower, steer * 2.2);
    if (P.rudders) turn(P.rudders, steer * 0.5);
    if (P.pulleys) turn(P.pulleys, t > 0.8 ? time * 14 : 0);
    if (P.hatches) turn(P.hatches, 1.05 * k.xray);
    const doors = band01(t, 0.574, 0.622);
    if (P.doorP) turn(P.doorP, -1.25 * doors);
    if (P.doorS) turn(P.doorS, 1.25 * doors);
    if (P.salonDoor) slide(P.salonDoor, 0, 0, 0.82 * band01(t, 0.615, 0.79));
    if (P.hatchLid) turn(P.hatchLid, -0.22 * band01(t, 0.15, 0.18));
    const lid = band01(t, 0.485, 0.53);
    if (P.lockerLid) turn(P.lockerLid, -1.4 * lid);
    jackets.visible = lid > 0.02;
    jackets.children.forEach((j, i) => { j.position.y = 1.72 + 0.3 * lid; j.position.z = 1.25 - 0.55 * lid * (0.6 + i * 0.15); });
    // wipers: one sweep when the camera reaches the lower helm
    if (t > 0.722 && st.lastT <= 0.722) st.wipeT = 0;
    if (st.wipeT >= 0) { st.wipeT += dt; const w = Math.min(1, st.wipeT / 2.4); if (P.wipers) turn(P.wipers, Math.sin(w * Math.PI) * 1.4); if (w >= 1) st.wipeT = -1; }
    st.lastT = t;
    // interior lamps: nearest lamps of the camera's room
    const inside = k.inside;
    fillHemi.intensity = 0.9 * inside;
    st.lampT -= dt;
    if (st.lampT <= 0 && LAMPS.length) {
      st.lampT = 0.25;
      const cam = bob.worldToLocal(_v.copy(k.camPos));
      const near = LAMPS.slice().sort((a, b) => dist2(a.at, cam) - dist2(b.at, cam));
      pool.forEach((l, i) => { const L = near[i]; if (L) l.position.set(L.at[0], L.at[1] - 0.35, L.at[2]); });   // well under the fixture: no hot spot on the headliner
    }
    pool.forEach((l) => { l.intensity = 2.4 * inside; });
    for (const m of cur.shellMats) m.envMapIntensity = 1 + 0.2 * inside;
    // pulse
    if (pulse.meshes.length) {
      pulse.t += dt;
      const a = pulse.t < 1.2 ? Math.sin(Math.min(1, pulse.t / 1.2) * Math.PI) * 0.9 : 0;
      pulseMat.uniforms.uA.value = a;
      if (pulse.t >= 1.2) { pulse.meshes.forEach((m) => m.parent && m.parent.remove(m)); pulse.meshes = []; }
    }
    // screens
    // the dot crawls (one lap per 20 s): 10 redraws a second look identical and skip 5 of 6 canvas uploads
    if ((t > 0.36 && t < 0.42 || t > 0.7 && t < 0.77) && time - st.chartAt > 0.1) { st.chartAt = time; drawChart(time); }
    // wake
    wake.visible = k.underway > 0.01;
    wakeMat.uniforms.uA.value = k.underway; wakeMat.uniforms.uT.value = time;
  }
  const dist2 = (a, b) => (a[0] - b.x) ** 2 + (a[1] - b.y) ** 2 + (a[2] - b.z) ** 2;
  const band01 = (t, a, b, e = 0.012) => {
    const s = (x) => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
    return Math.min(s((t - (a - e)) / e), s(((b + e) - t) / e));
  };

  // ---------- collisions: keep the camera ≥ 0.35 m from every wall while inside ----------
  // Short probe rays out of the camera (fore/aft, port/starboard, up/down, in boat space);
  // a wall closer than 0.35 m pushes the camera back off it. Throttled; the push is smoothed.
  const ray = new THREE.Raycaster();
  const DIRS = [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0], [0, -1, 0], [0.7, 0, 0.7], [0.7, 0, -0.7], [-0.7, 0, 0.7], [-0.7, 0, -0.7]].map((d) => new THREE.Vector3(...d).normalize());
  const push = new THREE.Vector3(), pushNow = new THREE.Vector3(), _d = new THREE.Vector3();
  let frameNo = 0;
  /** writes the push (world metres) that keeps `pos` clear of the walls into `out` */
  function collide(pos, out, every = 2) {
    if (!cur || !cur.collide.length) return out.set(0, 0, 0);
    if (++frameNo % every === 0) {
      const list = cur.collide.filter((o) => o.visible && o.parent && o.parent.visible);
      pushNow.set(0, 0, 0);
      for (const d of DIRS) {
        _d.copy(d).transformDirection(bob.matrixWorld);
        ray.set(pos, _d); ray.near = 0; ray.far = 0.35;
        const hit = ray.intersectObjects(list, false)[0];
        if (hit) pushNow.addScaledVector(_d, -(0.35 - hit.distance));
      }
    }
    push.lerp(pushNow, 0.35);
    return out.copy(push);
  }

  /** boat-space point → world (follows the bob and the run) */
  const toWorld = (p, out = new THREE.Vector3()) => out.set(p[0], p[1], p[2]).applyMatrix4(bob.matrixWorld);

  return {
    root, bob, setModel, prewarm, highlight, update, collide, toWorld,
    get model() { return cur; },
    get matrix() { return bob.matrixWorld; },
    /** the boat's waterplane outline at y≈0.6 (minimap): [[x, halfBeam], …] from the hull mesh */
    outline() {
      if (!cur) return null;
      const hull = cur.zones.get('Z_Hull');
      if (!hull) return null;
      const bins = new Array(40).fill(0), x0 = -0.4, x1 = 18.8;
      hull.updateMatrixWorld(true);
      _m.copy(bob.matrixWorld).invert();
      hull.traverse((o) => {
        if (!o.isMesh) return;
        const pa = o.geometry.attributes.position;
        _m2.multiplyMatrices(_m, o.matrixWorld);
        for (let i = 0; i < pa.count; i += 3) {
          _v.fromBufferAttribute(pa, i).applyMatrix4(_m2);
          if (_v.y < 0.3) continue;
          const b = Math.floor(((_v.x - x0) / (x1 - x0)) * bins.length);
          if (b >= 0 && b < bins.length) bins[b] = Math.max(bins[b], Math.abs(_v.z));
        }
      });
      return bins.map((h, i) => [x0 + ((i + 0.5) / bins.length) * (x1 - x0), h]);
    },
  };
}
