import { THREE, Sky, Water, GLSL_NOISE, mergeGeometries, smooth, clamp01, lerp, rng } from './lib.js';

/**
 * Above the surface: sky, cloud banks, the Water.js ocean, the Jetliner under
 * way with its wake, a few seabirds, and an optional fluke-up dive scrubbed by
 * scroll (so it reverses cleanly). Look comes from the environment preset;
 * the props are per page:
 *   boat:  { at: [x, z], heading } | false
 *   fluke: { from, span, at: [x, z] } | false   (progress window of the dive)
 *   birds: count (desktop; halved-ish on phones)
 */
export function createAbove({ quality, env, sun: SUN, boat: boatOpt = { at: [11, -14], heading: 0.12 }, fluke: flukeOpt = false, birds: birdCount = 7 }) {
  const group = new THREE.Group();

  // ---------- Sky ----------
  const sky = new Sky();
  sky.scale.setScalar(10000);
  const su = sky.material.uniforms;
  su.turbidity.value = env.sky.turbidity;
  su.rayleigh.value = env.sky.rayleigh;
  su.mieCoefficient.value = env.sky.mie;
  su.mieDirectionalG.value = env.sky.mieG;
  su.sunPosition.value.copy(SUN);
  group.add(sky);

  // ---------- Cloud banks: scrolling FBM on a dome, peach toward the sun, slate away ----------
  const clouds = new THREE.Mesh(
    new THREE.SphereGeometry(4200, 48, 24),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, transparent: true, depthWrite: false,
      uniforms: { uTime: { value: 0 }, uSun: { value: SUN } },
      vertexShader: /* glsl */`varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }`,
      fragmentShader: /* glsl */`
        ${GLSL_NOISE}
        uniform float uTime; uniform vec3 uSun; varying vec3 vDir;
        void main(){
          vec3 d = normalize(vDir);
          if (d.y < -0.01) discard;
          vec2 uv = d.xz / (d.y + 0.06);
          float n = fbm(uv * 1.15 + vec2(uTime * 0.006, uTime * 0.002));
          float n2 = fbm(uv * 3.1 - vec2(uTime * 0.01, 0.0));
          float dens = smoothstep(0.52, 0.86, n * 0.75 + n2 * 0.35);
          float band = smoothstep(0.0, 0.035, d.y) * (1.0 - smoothstep(0.10, 0.36, d.y));
          float toSun = max(dot(normalize(vec3(d.x, 0.0, d.z)), normalize(vec3(uSun.x, 0.0, uSun.z))), 0.0);
          vec3 slate = vec3(0.42, 0.42, 0.5);
          vec3 peach = vec3(1.9, 1.05, 0.55);
          vec3 col = mix(slate, peach, pow(toSun, 2.0) * 0.95 + 0.12);
          col *= 0.75 + 0.5 * n2;
          // silver lining near the sun
          col += vec3(1.6, 1.1, 0.7) * pow(toSun, 24.0) * (1.0 - dens) * 0.6;
          gl_FragColor = vec4(col, dens * band * 0.8);
        }`,
    }),
  );
  clouds.renderOrder = -1;
  clouds.visible = !!env.clouds;
  group.add(clouds);

  // ---------- Ocean ----------
  const normals = new THREE.TextureLoader().load('/textures/waternormals.jpg', (t) => { t.wrapS = t.wrapT = THREE.RepeatWrapping; });
  const water = new Water(new THREE.PlaneGeometry(10000, 10000), {
    textureWidth: quality.small ? 256 : 512,
    textureHeight: quality.small ? 256 : 512,
    waterNormals: normals,
    sunDirection: SUN.clone(),
    sunColor: env.water.sunColor,
    waterColor: env.water.color,
    distortionScale: env.water.distortion,
    fog: true,
  });
  water.rotation.x = -Math.PI / 2;
  water.material.uniforms.size.value = 1.6;
  group.add(water);

  // ---------- Lights for this half ----------
  const sun = new THREE.DirectionalLight(...env.lights.sun);
  sun.position.copy(SUN).multiplyScalar(100);
  const hemi = new THREE.HemisphereLight(...env.lights.hemi);

  // ---------- The Jetliner + wake ----------
  const boat = new THREE.Group();
  boat.visible = !!boatOpt;
  if (boatOpt) { boat.position.set(boatOpt.at[0], 0, boatOpt.at[1]); boat.rotation.y = boatOpt.heading ?? 0; }
  const hull = { bowX: -7.5, sternX: 7.5, beam: 2.4 };
  const wake = makeWake(hull);
  boat.add(wake);

  function setBoat(gltf) {
    // The real 59 ft model: metres, stern x≈0 → bow x≈18.7, +Y up, waterline at y≈0.
    // The scene (wake shader, framing) expects the bow toward −X, so turn it round.
    const model = gltf.scene.clone(true);
    const box = new THREE.Box3().setFromObject(model);
    const size = box.getSize(new THREE.Vector3());
    const L = 15;
    model.scale.setScalar(L / size.x);
    model.rotation.y = Math.PI;
    model.updateMatrixWorld(true);
    box.setFromObject(model);
    model.position.set(-(box.min.x + box.max.x) / 2, 0, -(box.min.z + box.max.z) / 2);   // keep its own waterline
    box.setFromObject(model);
    hull.bowX = box.min.x; hull.sternX = box.max.x; hull.beam = (box.max.z - box.min.z) / 2;
    wake.material.uniforms.uHull.value.set(hull.bowX, hull.sternX, hull.beam);
    model.traverse((o) => {
      if (!o.isMesh) return;
      o.material = o.material.clone();   // the fleet viewer shares the source materials
      o.material.envMapIntensity = 1.0;  // its own PBR materials (stainless stays metallic)
    });
    boat.add(model);
  }

  // ---------- Seabirds ----------
  const birds = makeBirds(quality.small ? Math.max(2, Math.round(birdCount * 0.57)) : birdCount);   // 7 → 4 on phones
  group.add(birds.group);
  // keep the birds out of the mirror pass — reflected, they read as debris
  const mirror = water.onBeforeRender;
  water.onBeforeRender = function (...args) { birds.group.visible = false; mirror.apply(this, args); birds.group.visible = true; };

  // ---------- Fluke-up dive + splash ----------
  const fluke = makeFluke();
  const fAt = flukeOpt ? flukeOpt.at : [-3, -8];
  const splash = makeSplash(quality.small ? 160 : 320, fAt);
  splash.points.visible = false;
  if (flukeOpt) group.add(splash.points);

  const tmp = new THREE.Vector3();
  function update(time, dt, p) {
    water.material.uniforms.time.value = time * 0.55;
    clouds.material.uniforms.uTime.value = time;
    wake.material.uniforms.uTime.value = time;
    // heave / pitch / roll from a sum of sines
    boat.position.y = Math.sin(time * 0.9) * 0.12 + Math.sin(time * 1.7 + 1.3) * 0.05;
    boat.rotation.z = Math.sin(time * 0.8 + 0.4) * 0.018;
    boat.rotation.x = Math.sin(time * 1.1) * 0.025;
    birds.update(time);
    if (!flukeOpt) return;
    // Fluke-up dive, scrubbed across its progress window
    const u = clamp01((p - flukeOpt.from) / flukeOpt.span);
    fluke.visible = u > 0 && u < 1;
    if (fluke.visible) {
      const rise = smooth(0, 0.42, u), sink = smooth(0.55, 1, u);
      fluke.position.set(fAt[0], lerp(-4.6, 0.55, rise) - sink * 7.5, fAt[1]);
      fluke.rotation.set(-lerp(1.15, 0.05, rise) + sink * 0.25, 0.5, 0);
      fluke.updateMatrixWorld();
    }
    splash.update(u, time);
  }

  return { group, sky, water, sun, hemi, boat, fluke, setBoat, update, splash };
}

// ---------------------------------------------------------------------------
function makeWake(hull) {
  const len = 90, wid = 46;
  const geo = new THREE.PlaneGeometry(len, wid, 1, 1);
  geo.rotateX(-Math.PI / 2);
  geo.translate(len / 2 - 9, 0.04, 0);
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uTime: { value: 0 }, uHull: { value: new THREE.Vector3(hull.bowX, hull.sternX, hull.beam) } },
    vertexShader: /* glsl */`varying vec2 vP; void main(){ vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }`,
    fragmentShader: /* glsl */`
      ${GLSL_NOISE}
      uniform float uTime; uniform vec3 uHull; varying vec2 vP;
      void main(){
        float x = vP.x - uHull.x;            // metres from bow, + toward stern and beyond
        float y = abs(vP.y);
        float behind = vP.x - uHull.y;       // metres behind the stern
        float n = fbm(vec2(vP.x * 0.35 - uTime * 1.6, vP.y * 0.9));
        float n2 = fbm(vec2(vP.x * 1.3 - uTime * 3.0, vP.y * 2.6 + 3.0));
        // Kelvin arms (19.5°) from the bow
        float arm = x * 0.354 + uHull.z * 0.6;
        float armW = 0.5 + x * 0.04;
        float kel = exp(-pow((y - arm) / armW, 2.0)) * exp(-x * 0.03) * step(0.0, x);
        // hull-hugging foam and the bow wave
        float hullF = exp(-pow((y - uHull.z * 1.05) / 0.45, 2.0)) * step(0.0, x) * step(x, uHull.y - uHull.x) * 0.8;
        // turbulent wash behind the stern
        float wash = exp(-y * y / (1.2 + behind * 0.35)) * exp(-max(behind, 0.0) * 0.035) * step(0.0, behind);
        float f = max(kel * (0.55 + 0.7 * n2), max(hullF * n2 * 1.4, wash * (0.5 + 0.9 * n)));
        f = smoothstep(0.18, 0.85, f);
        gl_FragColor = vec4(vec3(0.94, 0.96, 0.97), f * 0.9);
      }`,
  });
  return new THREE.Mesh(geo, mat);
}

function makeBirds(count) {
  // body + two wings; aWing = 0 at the body, 1 at the tips
  const pos = [], wing = [];
  const tri = (a, b, c, wa, wb, wc) => { pos.push(...a, ...b, ...c); wing.push(wa, wb, wc); };
  const s = 0.7; // half span
  tri([0, 0, 0.35], [-s, 0.05, -0.05], [0, 0, -0.15], 0, 1, 0);
  tri([0, 0, 0.35], [0, 0, -0.15], [s, 0.05, -0.05], 0, 0, 1);
  tri([-s * 0.55, 0.02, 0.02], [-s, 0.05, -0.05], [-s * 1.05, 0.03, -0.18], 0.6, 1, 1);
  tri([s * 0.55, 0.02, 0.02], [s * 1.05, 0.03, -0.18], [s, 0.05, -0.05], 0.6, 1, 1);
  tri([0, 0, 0.42], [-0.07, 0, -0.35], [0.07, 0, -0.35], 0, 0, 0); // body sliver
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('aWing', new THREE.Float32BufferAttribute(wing, 1));
  const group = new THREE.Group();
  const birds = [];
  const R = rng(7);
  for (let i = 0; i < count; i++) {
    const mat = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: { uTime: { value: 0 }, uPhase: { value: R() * 6.28 } },
      vertexShader: /* glsl */`attribute float aWing; uniform float uTime, uPhase; void main(){ vec3 p = position; float f = sin(uTime * 7.5 + uPhase); p.y += f * aWing * 0.42; p.x *= 1.0 - 0.18 * aWing * max(f, 0.0); gl_Position = projectionMatrix * modelViewMatrix * vec4(p,1.); }`,
      fragmentShader: /* glsl */`void main(){ gl_FragColor = vec4(0.07, 0.08, 0.1, 1.0); }`,
    });
    const m = new THREE.Mesh(geo, mat);
    m.scale.setScalar(2.6 + R() * 1.2);
    m.userData = { cx: -10 + R() * 34, cy: 16 + R() * 12, cz: -95 + R() * 35, r: 5 + R() * 9, sp: 0.12 + R() * 0.1, ph: R() * 6.28, dir: R() > 0.5 ? 1 : -1 };
    birds.push(m); group.add(m);
  }
  const t2 = new THREE.Vector3();
  return {
    group,
    update(time) {
      for (const b of birds) {
        const u = b.userData, a = u.ph + time * u.sp * u.dir;
        b.position.set(u.cx + Math.cos(a) * u.r, u.cy + Math.sin(time * 0.5 + u.ph) * 0.6, u.cz + Math.sin(a) * u.r * 0.45);
        t2.set(u.cx + Math.cos(a + 0.05 * u.dir) * u.r, b.position.y, u.cz + Math.sin(a + 0.05 * u.dir) * u.r * 0.45);
        b.lookAt(t2);
        b.rotateZ(-0.35 * u.dir);
        b.material.uniforms.uTime.value = time;
      }
    },
  };
}

function makeFluke() {
  // Humpback fluke outline in metres: notch at (0,0), tips at ±2.2, peduncle down −Y.
  const sh = new THREE.Shape();
  sh.moveTo(0, -0.05);
  sh.bezierCurveTo(-0.35, 0.18, -1.2, 0.08, -1.7, 0.2);
  sh.bezierCurveTo(-1.95, 0.26, -2.15, 0.36, -2.25, 0.42);   // tip
  sh.bezierCurveTo(-2.0, 0.02, -1.5, -0.55, -0.8, -0.78);
  sh.bezierCurveTo(-0.45, -0.9, -0.25, -1.0, -0.2, -1.15);
  sh.lineTo(0.2, -1.15);
  sh.bezierCurveTo(0.25, -1.0, 0.45, -0.9, 0.8, -0.78);
  sh.bezierCurveTo(1.5, -0.55, 2.0, 0.02, 2.25, 0.42);
  sh.bezierCurveTo(2.15, 0.36, 1.95, 0.26, 1.7, 0.2);
  sh.bezierCurveTo(1.2, 0.08, 0.35, 0.18, 0, -0.05);
  const blade = new THREE.ExtrudeGeometry(sh, { depth: 0.1, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.05, bevelSegments: 2, curveSegments: 18 });
  blade.translate(0, 0, -0.05);
  const stock = new THREE.CylinderGeometry(0.22, 0.62, 4.2, 18, 1);
  stock.scale(1, 1, 0.62);
  stock.translate(0, -3.15, 0);
  blade.deleteAttribute('uv'); stock.deleteAttribute('uv');
  const geo = mergeGeometries([blade.index ? blade.toNonIndexed() : blade, stock.toNonIndexed()]);
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ color: '#2a3036', roughness: 0.32, metalness: 0.05 });
  const m = new THREE.Mesh(geo, mat);
  m.scale.setScalar(1.15);
  m.visible = false;
  return m;
}

function makeSplash(count, [sx, sz]) {
  const R = rng(11);
  const base = new Float32Array(count * 3), vel = new Float32Array(count * 3), meta = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const drip = i % 5 === 0;
    const late = i % 3 === 0;
    base[i * 3] = sx + (R() - 0.5) * (drip ? 4.4 : 3.2);
    base[i * 3 + 1] = drip ? 1.2 + R() * 1.6 : 0.05;
    base[i * 3 + 2] = sz + (R() - 0.5) * 1.4;
    const out = (R() - 0.5) * 2;
    vel[i * 3] = drip ? 0 : out * 3.2;
    vel[i * 3 + 1] = drip ? -0.5 : 3 + R() * 6.5;
    vel[i * 3 + 2] = drip ? 0 : (R() - 0.5) * 3.5 + 1.2;
    meta[i * 3] = drip ? 0.34 + R() * 0.24 : late ? 0.6 + R() * 0.16 : 0.12 + R() * 0.22; // launch (in u)
    meta[i * 3 + 1] = 0.9 + R() * 0.8;   // life (s)
    meta[i * 3 + 2] = 0.025 + R() * R() * 0.11; // size (m)
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(base, 3));
  geo.setAttribute('aVel', new THREE.BufferAttribute(vel, 3));
  geo.setAttribute('aMeta', new THREE.BufferAttribute(meta, 3));
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uU: { value: 0 }, uScale: { value: 800 } },
    vertexShader: /* glsl */`
      attribute vec3 aVel, aMeta; uniform float uU, uScale; varying float vA;
      void main(){
        float age = (uU - aMeta.x) * 4.2;  // u → seconds of "film time"
        vec3 p = position + aVel * age + vec3(0.0, -4.9 * age * age, 0.0);
        float alive = step(0.0, age) * step(age, aMeta.y) * step(-0.2, p.y);
        vA = alive * (1.0 - age / aMeta.y);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = alive * aMeta.z * uScale / -mv.z * (1.0 + age * 0.8);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`varying float vA; void main(){ vec2 d = gl_PointCoord - 0.5; float r = length(d); float a = smoothstep(0.5, 0.15, r) * vA; if (a < 0.01) discard; gl_FragColor = vec4(vec3(0.95, 0.97, 1.0) * 1.2, a * 0.7); }`,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  return { points, mat, update(u) { mat.uniforms.uU.value = u; points.visible = u > 0.05 && u < 0.99; } };
}
