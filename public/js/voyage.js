import * as THREE from 'https://esm.sh/three@0.160.0';
import { GLTFLoader } from 'https://esm.sh/three@0.160.0/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'https://esm.sh/three@0.160.0/examples/jsm/utils/SkeletonUtils.js';
import { createAnimal, SPECIES, setSeaTime } from './sea-life.js';
import { buildDeckSeats } from './deck-seats.js';

/**
 * Mirissa Jetliner — the landing-page voyage.
 *
 * One sticky WebGL stage, scrubbed by scroll through three acts:
 *   1. Cast off   (0.00-0.27)  daytime ocean, the Jetliner under way,
 *                              dolphins riding the bow, whales surfacing
 *   2. Deck tour  (0.27-0.65)  the camera walks the boat stop by stop
 *   3. The dive   (0.65-1.00)  through the surface and down to the animals
 *
 * The boat never moves: the water flows past it (uTravel), so the camera
 * path can be authored in boat coordinates. Bow points down -X.
 *
 * Debug / screenshots: ?voyage=0.42 pins the progress.
 */
(function voyage() {
  const section = document.getElementById('hero');
  const canvas = document.getElementById('voyageCanvas');
  if (!section || !canvas) return;

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const isSmall = window.matchMedia('(max-width: 760px)').matches;
  const pinned = new URLSearchParams(location.search).get('voyage');

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: !isSmall, powerPreference: 'high-performance' });
  } catch (err) {
    section.classList.add('voyage--static');
    return;
  }
  section.classList.add('voyage--live');
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isSmall ? 1.5 : 1.75));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.92;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 4000);

  // ===========================================================================
  // 1. SKY, SUN AND LIGHT — a mid-morning sky off the south coast
  // ===========================================================================
  const SUN_DIR = new THREE.Vector3(-0.55, 0.42, -0.72).normalize();
  const C = {
    zenith: new THREE.Color('#2f7cc9'),
    horizon: new THREE.Color('#c4e2f0'),
    sun: new THREE.Color('#fff1d6'),
    deep: new THREE.Color('#0a3f57'),
    shallow: new THREE.Color('#1c8ea6'),
    hazeAbove: new THREE.Color('#bcdde9'),
    underTop: new THREE.Color('#1a7f98'),
    underDeep: new THREE.Color('#062c3d'),
    // Under water the fog and the backdrop are mixed after tone mapping, so
    // these are display values stored as-is (no sRGB decode).
    waterNear: new THREE.Color().setRGB(0.11, 0.5, 0.6, THREE.LinearSRGBColorSpace),
    waterDeep: new THREE.Color().setRGB(0.04, 0.25, 0.33, THREE.LinearSRGBColorSpace),
  };

  const skyGLSL = /* glsl */`
    uniform vec3 uZenith, uHorizon, uSunColor, uSunDir;
    vec3 skyColor(vec3 dir) {
      float h = clamp(dir.y, 0.0, 1.0);
      vec3 c = mix(uHorizon, uZenith, pow(h, 0.55));
      if (dir.y < 0.0) c = mix(uHorizon, uHorizon * 0.82, clamp(-dir.y * 6.0, 0.0, 1.0));
      float s = max(dot(normalize(dir), uSunDir), 0.0);
      c += uSunColor * (pow(s, 6.0) * 0.22 + pow(s, 64.0) * 0.5 + smoothstep(0.9993, 0.9997, s) * 8.0);
      return c;
    }`;

  const skyUniforms = {
    uZenith: { value: C.zenith }, uHorizon: { value: C.horizon },
    uSunColor: { value: C.sun }, uSunDir: { value: SUN_DIR },
    uUnder: { value: 0 }, uUnderCol: { value: new THREE.Color() },
  };
  const skyMat = new THREE.ShaderMaterial({
    uniforms: skyUniforms,
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = p.xyww;
      }`,
    fragmentShader: /* glsl */`
      varying vec3 vDir;
      uniform float uUnder; uniform vec3 uUnderCol;
      ${skyGLSL}
      void main() {
        if (uUnder > 0.5) {
          // Under water the dome is the water itself: the same colour the
          // fog fades everything to, so nothing has a visible far edge.
          gl_FragColor = vec4(uUnderCol * (1.0 + 0.35 * clamp(vDir.y, 0.0, 1.0)), 1.0);
        } else {
          gl_FragColor = vec4(skyColor(normalize(vDir)), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      }`,
    side: THREE.BackSide, depthWrite: false, fog: false,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1500, 48, 24), skyMat);
  sky.frustumCulled = false;
  sky.renderOrder = -1;
  scene.add(sky);

  // Image-based light from the same sky, so the boat's paint and rails pick
  // up the blue overhead and the bright horizon instead of looking pasted on.
  {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envScene = new THREE.Scene();
    envScene.add(new THREE.Mesh(new THREE.SphereGeometry(500, 32, 16), skyMat));
    scene.environment = pmrem.fromScene(envScene, 0.02, 0.1, 1000).texture;
    pmrem.dispose();
  }

  const sunLight = new THREE.DirectionalLight(C.sun, 2.1);
  sunLight.position.copy(SUN_DIR).multiplyScalar(100);
  scene.add(sunLight);
  const hemi = new THREE.HemisphereLight('#cfe9ff', '#1f5566', 0.55);
  scene.add(hemi);

  const fogAbove = new THREE.FogExp2(C.hazeAbove, 0.0008);
  const fogUnder = new THREE.FogExp2(C.underTop, 0.038);
  scene.fog = fogAbove;

  // ===========================================================================
  // 2. OCEAN — Gerstner swell, evaluated identically on the GPU (surface)
  //    and the CPU (boat heave, animals breaking the surface)
  // ===========================================================================
  const BOAT_SPEED = 5.2; // m/s, ~10 knots
  const WAVES = [
    { dir: [1.0, 0.35], steep: 0.085, len: 44 },
    { dir: [0.55, 1.0], steep: 0.07, len: 23 },
    { dir: [-0.4, 1.0], steep: 0.06, len: 12.5 },
    { dir: [1.0, -0.7], steep: 0.05, len: 6.8 },
  ].map((w) => {
    const d = new THREE.Vector2(...w.dir).normalize();
    const k = (2 * Math.PI) / w.len;
    return { d, k, a: w.steep / k, c: Math.sqrt(9.8 / k), steep: w.steep, len: w.len };
  });

  let time = 0;
  let travel = 0;

  function waveHeight(x, z) {
    const px = x - travel;
    let y = 0;
    for (const w of WAVES) y += w.a * Math.sin(w.k * (w.d.x * px + w.d.y * z - w.c * time));
    return y;
  }

  // Hull footprint in boat coordinates (filled in once the model is measured):
  // water inside it is discarded so the sea never shows through the deck.
  const hull = { cx: -1.8, halfLen: 7.0, halfBeam: 1.95, sternX: 5.6, bowX: -9.3 };

  const oceanUniforms = {
    uTime: { value: 0 }, uTravel: { value: 0 },
    uWaves: { value: WAVES.map((w) => new THREE.Vector4(w.d.x, w.d.y, w.steep, w.len)) },
    uSunDir: { value: SUN_DIR }, uSunColor: { value: C.sun },
    uZenith: { value: C.zenith }, uHorizon: { value: C.horizon },
    uDeep: { value: C.deep }, uShallow: { value: C.shallow },
    uUnderTop: { value: C.underTop }, uUnderDeep: { value: C.underDeep },
    uFogColor: { value: C.hazeAbove.clone() }, uFogDensity: { value: 0.0008 },
    // halfLen starts tiny so no hole is cut in the sea before the boat arrives.
    uHull: { value: new THREE.Vector4(hull.cx, 1e-4, hull.halfBeam, hull.sternX) },
    uFoamSpots: { value: [0, 1, 2, 3, 4, 5].map(() => new THREE.Vector4(0, 0, 1, 0)) },
    uUnder: { value: 0 },
  };

  const oceanMat = new THREE.ShaderMaterial({
    uniforms: oceanUniforms,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */`
      uniform float uTime, uTravel;
      uniform vec4 uWaves[4];
      varying vec3 vWorld; varying vec3 vNormal; varying float vHeight; varying vec2 vFlow;
      vec3 gerstner(vec4 w, vec2 p, inout vec3 tg, inout vec3 bn) {
        float k = 6.2831853 / w.w;
        float c = sqrt(9.8 / k);
        vec2 d = normalize(w.xy);
        float f = k * (dot(d, p) - c * uTime);
        float a = w.z / k;
        float s = sin(f), co = cos(f);
        tg += vec3(-d.x * d.x * w.z * s, d.x * w.z * co, -d.x * d.y * w.z * s);
        bn += vec3(-d.x * d.y * w.z * s, d.y * w.z * co, -d.y * d.y * w.z * s);
        return vec3(d.x * a * co, a * s, d.y * a * co);
      }
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vec2 p = vec2(wp.x - uTravel, wp.z);
        vec3 tg = vec3(1.0, 0.0, 0.0), bn = vec3(0.0, 0.0, 1.0), disp = vec3(0.0);
        for (int i = 0; i < 4; i++) disp += gerstner(uWaves[i], p, tg, bn);
        wp.xyz += disp;
        vWorld = wp.xyz; vNormal = normalize(cross(bn, tg)); vHeight = disp.y; vFlow = p;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */`
      uniform float uTime;
      uniform vec3 uDeep, uShallow, uUnderTop, uUnderDeep, uFogColor;
      uniform float uFogDensity;
      uniform vec4 uHull;
      uniform vec4 uFoamSpots[6];
      uniform float uUnder;
      varying vec3 vWorld; varying vec3 vNormal; varying float vHeight; varying vec2 vFlow;
      ${skyGLSL}
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
      }
      float fbm(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.03 + 7.1; a *= 0.5; } return v; }
      void main() {
        vec2 e = vec2((vWorld.x - uHull.x) / uHull.y, vWorld.z / uHull.z);
        float hullR = length(e);
        if (hullR < 0.97) discard;

        // Capillary ripples on top of the swell.
        vec2 q = vFlow * 0.8 + vec2(uTime * 0.35, uTime * 0.2);
        float n0 = fbm(q), nx = fbm(q + vec2(0.07, 0.0)), nz = fbm(q + vec2(0.0, 0.07));
        vec3 N = normalize(vNormal + vec3(-(nx - n0), 0.0, -(nz - n0)) * 4.0);
        vec3 V = normalize(cameraPosition - vWorld);
        float dist = length(cameraPosition - vWorld);

        // Foam: the Kelvin wake behind the stern, the wash along the hull,
        // and a little on the steepest crests.
        float nf = fbm(vFlow * 0.6 + vec2(uTime * 0.25, 0.0));
        float behind = vWorld.x - uHull.w;
        float lat = abs(vWorld.z);
        float wake = 0.0;
        if (behind > -2.0) {
          float b = max(behind, 0.0);
          float arm = smoothstep(0.7 + b * 0.03, 0.0, abs(lat - (b * 0.35 + 1.8)));
          float wash = smoothstep(1.5 + b * 0.05, 0.0, lat);
          wake = (arm * 0.45 + wash * 0.75) * exp(-b / 45.0) * smoothstep(0.38, 0.72, nf + 0.15);
        }
        float hullFoam = smoothstep(1.1, 1.0, hullR) * smoothstep(0.35, 0.7, nf + 0.1) * 0.45;
        float crest = smoothstep(0.78, 1.05, vHeight * 0.9 + nf * 0.45) * 0.35;
        // Splash patches from breaches and dives, fading as they drift astern.
        float splash = 0.0;
        for (int i = 0; i < 6; i++) {
          vec4 f = uFoamSpots[i];
          float d = length(vWorld.xz - f.xy) / f.z;
          splash += f.w * smoothstep(1.0, 0.35, d) * smoothstep(0.3, 0.65, nf + 0.25 * (1.0 - d));
        }
        float foam = clamp(wake + hullFoam + crest + splash, 0.0, 1.0);

        vec3 col;
        if (gl_FrontFacing) {
          float fres = 0.02 + 0.98 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
          vec3 R = reflect(-V, N); R.y = abs(R.y);
          vec3 body = mix(uDeep, uShallow, clamp(vHeight * 0.55 + 0.4, 0.0, 1.0));
          body += uShallow * 0.35 * pow(max(dot(-V, uSunDir), 0.0), 3.0);
          col = mix(body, skyColor(R), fres);
          col += uSunColor * pow(max(dot(R, uSunDir), 0.0), 520.0) * 5.0;
          col = mix(col, vec3(0.93, 0.97, 0.98), foam);
        } else {
          // From below: Snell's window straight up, mirror-dark outside it.
          vec3 Nu = -N;
          float up = -V.y + Nu.x * 0.12 + Nu.z * 0.12;
          float window = smoothstep(0.62, 0.74, up);
          col = mix(uUnderTop * 0.55, uHorizon * 1.15 + uSunColor * 0.35, window);
          col += uSunColor * pow(max(dot(-V, uSunDir), 0.0), 40.0) * 1.2 * window;
          col = mix(col, vec3(0.75, 0.88, 0.9), foam * 0.5);
        }
        float fogF = 1.0 - exp(-pow(dist * uFogDensity, 1.6));
        if (uUnder < 0.5) col = mix(col, uFogColor, fogF);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        // Under water, fog like three's own (after tone mapping) so the
        // surface, the animals and the backdrop all fade to one colour.
        if (uUnder > 0.5) gl_FragColor.rgb = mix(gl_FragColor.rgb, uFogColor, 1.0 - exp(-pow(dist * uFogDensity, 2.0)));
      }`,
  });

  const OCEAN_SIZE = 1400;
  const OCEAN_SEG = isSmall ? 180 : 280;
  const oceanGeo = new THREE.PlaneGeometry(OCEAN_SIZE, OCEAN_SIZE, OCEAN_SEG, OCEAN_SEG);
  oceanGeo.rotateX(-Math.PI / 2);
  const ocean = new THREE.Mesh(oceanGeo, oceanMat);
  ocean.frustumCulled = false;
  scene.add(ocean);
  const OCEAN_CELL = OCEAN_SIZE / OCEAN_SEG;

  // ===========================================================================
  // 3. UNDERWATER — light shafts, drifting particles, bubbles
  // ===========================================================================
  const underwater = new THREE.Group();
  scene.add(underwater);

  const rayMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
    vertexShader: /* glsl */`
      varying vec2 vUv; varying float vFacing;
      void main() {
        vUv = uv;
        vec3 n = normalize(normalMatrix * normal);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vFacing = abs(dot(n, normalize(-mv.xyz)));
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      uniform float uTime; varying vec2 vUv; varying float vFacing;
      void main() {
        float a = pow(vUv.y, 2.2) * smoothstep(1.0, 0.8, vUv.y) * pow(vFacing, 2.0) * (0.75 + 0.25 * sin(uTime * 0.7 + vUv.x * 18.0));
        gl_FragColor = vec4(vec3(0.62, 0.9, 0.95) * a * 0.16, 1.0);
      }`,
  });
  const rays = [];
  for (let i = 0; i < 9; i++) {
    const ray = new THREE.Mesh(new THREE.CylinderGeometry(1.0 + Math.random(), 4 + Math.random() * 3, 70, 20, 1, true), rayMat);
    ray.position.set(-30 + Math.random() * 45, -35, -22 + Math.random() * 40);
    ray.rotation.set((Math.random() - 0.5) * 0.25, 0, SUN_DIR.x * 0.35 + (Math.random() - 0.5) * 0.15);
    ray.userData.phase = Math.random() * 6.28;
    underwater.add(ray);
    rays.push(ray);
  }

  function makeDrift(count, size, color, opacity) {
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count * 3; i++) pos[i] = Math.random() * size;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.ShaderMaterial({
      uniforms: { uCam: { value: new THREE.Vector3() }, uSize: { value: size }, uTime: { value: 0 }, uColor: { value: new THREE.Color(color) }, uOpacity: { value: opacity } },
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
      vertexShader: /* glsl */`
        uniform vec3 uCam; uniform float uSize, uTime;
        void main() {
          vec3 p = position + vec3(sin(uTime * 0.2 + position.y) * 0.6, uTime * 0.12, cos(uTime * 0.15 + position.x) * 0.6);
          p = mod(p - uCam + uSize * 0.5, uSize) - uSize * 0.5 + uCam;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_PointSize = 60.0 / -mv.z;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */`
        uniform vec3 uColor; uniform float uOpacity;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          gl_FragColor = vec4(uColor, smoothstep(0.5, 0.0, d) * uOpacity);
        }`,
    });
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    return pts;
  }
  const drift = makeDrift(isSmall ? 700 : 1400, 44, '#bfeef2', 0.55);
  underwater.add(drift);

  // Bubbles rising past the camera where it breaks through the surface.
  const bubbleCount = 160;
  const bubbleGeo = new THREE.BufferGeometry();
  const bubblePos = new Float32Array(bubbleCount * 3);
  const bubbleSeed = new Float32Array(bubbleCount * 3);
  for (let i = 0; i < bubbleCount; i++) {
    bubbleSeed[i * 3] = (Math.random() - 0.5) * 7;
    bubbleSeed[i * 3 + 1] = Math.random();
    bubbleSeed[i * 3 + 2] = (Math.random() - 0.5) * 7;
  }
  bubbleGeo.setAttribute('position', new THREE.BufferAttribute(bubblePos, 3));
  const bubbles = new THREE.Points(bubbleGeo, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false,
    vertexShader: /* glsl */`
      void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = 9.0 / -mv.z * 10.0; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: /* glsl */`
      void main() {
        float d = length(gl_PointCoord - 0.5);
        float ring = smoothstep(0.5, 0.38, d) * (0.35 + 0.65 * smoothstep(0.2, 0.42, d));
        gl_FragColor = vec4(vec3(0.9, 0.98, 1.0), ring * 0.8);
      }`,
  }));
  bubbles.frustumCulled = false;
  underwater.add(bubbles);

  // ===========================================================================
  // 4. SPRAY — whale blows and dolphin splashes share one particle pool
  // ===========================================================================
  const SPRAY_MAX = 700;
  const sprayGeo = new THREE.BufferGeometry();
  const sprayPos = new Float32Array(SPRAY_MAX * 3).fill(-9999);
  const sprayAlpha = new Float32Array(SPRAY_MAX);
  sprayGeo.setAttribute('position', new THREE.BufferAttribute(sprayPos, 3));
  sprayGeo.setAttribute('alpha', new THREE.BufferAttribute(sprayAlpha, 1));
  const spray = new THREE.Points(sprayGeo, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false,
    vertexShader: /* glsl */`
      attribute float alpha; varying float vA;
      void main() { vA = alpha; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = (2.0 + 9.0 * (1.0 - alpha)) * 60.0 / -mv.z; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: /* glsl */`
      varying float vA;
      void main() { float d = length(gl_PointCoord - 0.5); gl_FragColor = vec4(vec3(0.97, 0.99, 1.0), smoothstep(0.5, 0.05, d) * vA * 0.7); }`,
  }));
  spray.frustumCulled = false;
  scene.add(spray);
  const sprayParticles = Array.from({ length: SPRAY_MAX }, () => ({ life: 0, max: 1, p: new THREE.Vector3(), v: new THREE.Vector3() }));
  let sprayCursor = 0;
  function emitSpray(origin, count, up, spread, life) {
    for (let i = 0; i < count; i++) {
      const s = sprayParticles[sprayCursor];
      sprayCursor = (sprayCursor + 1) % SPRAY_MAX;
      s.p.copy(origin);
      s.v.set((Math.random() - 0.5) * spread, up * (0.7 + Math.random() * 0.5), (Math.random() - 0.5) * spread);
      s.max = life * (0.7 + Math.random() * 0.6);
      s.life = s.max;
    }
  }
  function updateSpray(dt) {
    for (let i = 0; i < SPRAY_MAX; i++) {
      const s = sprayParticles[i];
      if (s.life <= 0) { sprayAlpha[i] = 0; continue; }
      s.life -= dt;
      s.v.y -= 9.8 * dt * 0.55;
      s.v.multiplyScalar(1 - dt * 0.6);
      s.p.addScaledVector(s.v, dt);
      s.p.x += BOAT_SPEED * dt; // the spray stays behind in the water as the boat moves on
      sprayPos[i * 3] = s.p.x; sprayPos[i * 3 + 1] = s.p.y; sprayPos[i * 3 + 2] = s.p.z;
      sprayAlpha[i] = Math.max(0, s.life / s.max);
    }
    sprayGeo.attributes.position.needsUpdate = true;
    sprayGeo.attributes.alpha.needsUpdate = true;
  }

  // ===========================================================================
  // 5. THE JETLINER
  // ===========================================================================
  const loadingEl = section.querySelector('[data-voyage-loading]');
  const manager = new THREE.LoadingManager();
  const loader = new GLTFLoader(manager);
  const BOAT_LENGTH = 15; // metres
  const DRAFT = 0.95;     // metres of hull below the waterline

  const boat = new THREE.Group();
  scene.add(boat);
  let boatReady = false;
  let boatAppear = 0;

  loader.load('/models/jetliner.glb', (gltf) => {
    const model = gltf.scene;
    const box = new THREE.Box3().setFromObject(model);
    const size = box.getSize(new THREE.Vector3());
    const s = BOAT_LENGTH / size.x;
    model.scale.setScalar(s);
    box.setFromObject(model);
    const centreZ = (box.min.z + box.max.z) / 2;
    model.position.set(0, -box.min.y - DRAFT, -centreZ);
    // Keep the bow where the scene expects it: x = bowX.
    box.setFromObject(model);
    model.position.x += -9.3 - box.min.x;
    box.setFromObject(model);

    hull.bowX = box.min.x; hull.sternX = box.max.x;
    hull.cx = (box.min.x + box.max.x) / 2;
    hull.halfLen = (box.max.x - box.min.x) / 2 * 0.93;
    hull.halfBeam = (box.max.z - box.min.z) / 2 * 0.9;
    oceanUniforms.uHull.value.set(hull.cx, hull.halfLen, hull.halfBeam, hull.sternX);

    model.traverse((o) => {
      if (!o.isMesh) return;
      const m = o.material;
      // Generated scans ship metallic=1 everywhere; real paint and GRP are
      // dielectric. Let the roughness map carry the variation instead.
      m.metalness = 0.15;
      m.envMapIntensity = 0.9;
      m.transparent = true;
      m.opacity = 0;
    });
    boat.add(model);
    // The scan's upper-deck seats are cut out of the GLB; these are the real
    // ones. Never let a failure here keep the boat itself from appearing.
    try { boat.add(buildDeckSeats(model, boat)); } catch (err) { /* deck stays bare */ }
    boatReady = true;
    if (pinned !== null) {
      boatAppear = 0.999;
      // Marker for the screenshot tool: a pinned frame is only worth keeping
      // once the boat is in. Headless Chrome's virtual clock often outruns
      // the model load, and the sea alone looks like a valid frame.
      const dot = document.createElement('div');
      dot.style.cssText = 'position:fixed;left:0;top:0;width:6px;height:6px;background:#f0f;z-index:99';
      document.body.appendChild(dot);
    }
    if (loadingEl) loadingEl.hidden = true;
  }, (ev) => {
    if (loadingEl && ev.total) loadingEl.textContent = `Bringing the Jetliner alongside · ${Math.round((ev.loaded / ev.total) * 100)}%`;
  }, () => {
    if (loadingEl) loadingEl.textContent = 'The 3D boat could not load — the tour still runs.';
  });

  // Heave, pitch and roll from the same swell the shader draws.
  const boatMotion = { y: 0, pitch: 0, roll: 0 };
  function updateBoat(dt) {
    const L = hull.sternX - hull.bowX;
    const hb = waveHeight(hull.bowX + 1.5, 0), hs = waveHeight(hull.sternX - 1.5, 0);
    const hp = waveHeight(hull.cx, -1.8), hstb = waveHeight(hull.cx, 1.8);
    const k = 1 - Math.exp(-dt * 2.2);
    boatMotion.y += ((hb + hs + hp + hstb) / 4 * 0.8 - boatMotion.y) * k;
    boatMotion.pitch += (Math.atan2(hb - hs, L) * 0.7 - boatMotion.pitch) * k;
    boatMotion.roll += (Math.atan2(hp - hstb, 3.6) * 0.6 - boatMotion.roll) * k;
    boat.position.y = boatMotion.y;
    boat.rotation.set(boatMotion.roll, 0, -boatMotion.pitch);
    if (boatReady && boatAppear < 1) {
      boatAppear = Math.min(1, boatAppear + dt * 1.5);
      boat.traverse((o) => { if (o.isMesh) { o.material.opacity = boatAppear; if (boatAppear >= 1) o.material.transparent = false; } });
    }
  }

  // ===========================================================================
  // 6. THE CAST — downloaded, rigged models only. Nothing here is modelled in
  //    code: every animal is a real artist's GLB, cleaned by
  //    tools/glb/build-models.py (sources + CC-BY credits: tools/glb/models.json,
  //    public/models/credits.json). Every file is processed to face nose-first
  //    down +Z.
  //    Holders exist from the first frame, so the choreography below can run
  //    before the models arrive; each model drops into its holders on load.
  // ===========================================================================
  const mixers = [];
  const holdersByModel = {};

  function measureRig(root) {
    root.updateMatrixWorld(true);
    const box = new THREE.Box3();
    const v = new THREE.Vector3();
    let bones = 0;
    // Box3.setFromObject() on a SkinnedMesh measures the bind-pose geometry,
    // not the animal; bone positions give its real length.
    root.traverse((n) => { if (n.isBone) { box.expandByPoint(n.getWorldPosition(v)); bones++; } });
    if (bones < 2) box.setFromObject(root);
    return box;
  }

  // Keep the artists' PBR materials: their texture, normal and roughness maps
  // ARE the realism. Just seat them in this scene: wetter, never see-through.
  function dressAnimal(root) {
    root.traverse((o) => {
      if (!o.isMesh) return;
      o.frustumCulled = false;   // skinned bounds go stale once the body bends
      (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => {
        if (!m) return;
        m.transparent = false;
        m.depthWrite = true;
        if ('roughness' in m) m.roughness = Math.min(m.roughness, 1) * 0.82;   // wet skin
        if ('envMapIntensity' in m) m.envMapIntensity = 1.1;
      });
    });
  }

  // Swim-cycle speed per model at amplitude 1 (clip lengths differ: the
  // humpback's cycle is 10 s, the dolphin's 2.3 s, the turtle's 1.5 s).
  const SWIM_RATE = { humpback: 1.0, blue: 0.9, dolphin: 1.0, turtle: 0.55, orca: 0.9 };

  // length / fallback in metres; fallback applies while the blue whale role
  // is played by the 14 m humpback stand-in (so a 24 m role becomes 15 m).
  function holder(model, length, fallback) {
    const h = new THREE.Group();
    h.visible = false;
    h.userData = { model, length, fallback: fallback || length, action: null };
    scene.add(h);
    (holdersByModel[model] = holdersByModel[model] || []).push(h);
    return h;
  }

  function fill(h, gltf, length) {
    const model = SkeletonUtils.clone(gltf.scene);
    dressAnimal(model);
    const inner = new THREE.Group();
    inner.add(model);
    const size = measureRig(inner).getSize(new THREE.Vector3());
    model.scale.multiplyScalar(length / Math.max(1e-4, size.z));
    model.position.sub(measureRig(inner).getCenter(new THREE.Vector3()));
    h.add(inner);
    h.userData.length = length;
    if (gltf.animations.length) {
      const mixer = new THREE.AnimationMixer(model);
      const clip = gltf.animations[0];
      const action = mixer.clipAction(clip);
      action.time = Math.random() * clip.duration;   // no two in lockstep
      action.setEffectiveTimeScale(SWIM_RATE[h.userData.model] || 1);
      action.play();
      h.userData.action = action;
      mixers.push({ mixer, h });
    }
  }

  const SPECIES_INFO = {
    dolphin: { name: 'Bottlenose dolphin', latin: 'Tursiops truncatus', size: 'up to 4 m' },
    humpback: { name: 'Humpback whale', latin: 'Megaptera novaeangliae', size: 'up to 16 m' },
    blue: { name: 'Blue whale', latin: 'Balaenoptera musculus', size: 'up to 30 m' },
    orca: { name: 'Orca', latin: 'Orcinus orca', size: 'up to 8 m' },
    turtle: { name: 'Green sea turtle', latin: 'Chelonia mydas', size: 'up to 1.2 m' },
  };

  const cast = {
    bowDolphins: Array.from({ length: isSmall ? 2 : 4 }, () => holder('dolphin', 2.3)),
    pod: Array.from({ length: isSmall ? 4 : 6 }, (_, i) => holder('dolphin', 2.2 + (i % 3) * 0.2)),
    surfaceWhales: [holder('blue', 17, 13), holder('blue', 12, 10)],
    deepWhale: holder('blue', 24, 15),
    deepCalf: holder('blue', 9, 6.5),
    humpback: holder('humpback', 14),          // the breach
    fluker: holder('humpback', 13.5),          // the fluke-up dive
  };

  // Animals load on their own loader, so they never hold up the boat's
  // "Bringing the Jetliner alongside" loading state.
  const animalLoader = new GLTFLoader();
  const loadGLB = (url) => new Promise((res, rej) => animalLoader.load(url, res, undefined, rej));
  const MODEL_URL = {
    dolphin: '/models/dolphin.glb',
    humpback: '/models/humpback.glb',
    orca: '/models/orca.glb',
    turtle: '/models/sea-turtle.glb',
    blue: '/models/blue-whale.glb',
  };
  let blueStandIn = false;

  // Called once the parade (below) exists. credits.json lists the models
  // actually built, so a species not downloaded yet is skipped, not 404'd.
  function loadCast() {
    fetch('/models/credits.json').then((r) => (r.ok ? r.json() : [])).catch(() => []).then((credits) => {
      const have = new Set(credits.map((c) => c.file));
      const humpbackGLB = loadGLB(MODEL_URL.humpback);
      Object.keys(holdersByModel).forEach((model) => {
        let glb;
        if (model === 'humpback') glb = humpbackGLB;
        else if (model === 'blue' && !have.has('blue-whale.glb')) {
          blueStandIn = true;
          useHumpbackForBlue();
          glb = humpbackGLB;
        } else glb = loadGLB(MODEL_URL[model]);
        glb.then((g) => holdersByModel[model].forEach((h) => fill(h, g, blueStandIn && model === 'blue' ? h.userData.fallback : h.userData.length)))
          .catch((err) => console.warn(`${model} model could not load:`, err));
      });
    });
  }

  // Until a commercial-licence blue whale is in public/models, the humpback
  // plays the role, and the labels say so. Never call a humpback a blue whale.
  function useHumpbackForBlue() {
    const g = PARADE.find((x) => x.key === 'blue');
    if (g && g.tag) {
      const info = SPECIES_INFO.humpback;
      g.tag.querySelector('b').textContent = info.name;
      g.tag.querySelector('i').textContent = info.latin;
      g.tag.querySelector('small').textContent = 'mother and calf';
    }
    const cap = section.querySelector('[data-species-caption="blue"]');
    if (cap) {
      cap.querySelector('.voyage__kicker').textContent = 'Humpback whale · up to 16 m';
      cap.querySelector('h3').textContent = 'A mother and her calf';
      cap.querySelector('p').textContent = 'Humpbacks travel as cow and calf, the calf tucked in by its mother’s flank. Off Mirissa, the same water is the blue whale’s feeding ground.';
    }
  }

  const tmpA = new THREE.Vector3();
  const tmpB = new THREE.Vector3();
  // Nose down the velocity, but never steeper than maxPitch: a whale that
  // climbs as fast as it swims reads as standing on its tail.
  function place(holder, pos, vel, maxPitch = 0.3) {
    if (!holder) return;
    holder.visible = true;
    holder.position.copy(pos);
    const horiz = Math.hypot(vel.x, vel.z);
    const maxY = Math.tan(maxPitch) * Math.max(horiz, 1e-3);
    tmpB.set(vel.x, THREE.MathUtils.clamp(vel.y, -maxY, maxY), vel.z).add(pos);
    holder.lookAt(tmpB);
  }
  // Explicit attitude: heading h (horizontal unit vector), pitch (+ = nose up), roll about the body axis.
  function pose(holder, pos, h, pitch, roll = 0) {
    holder.visible = true;
    holder.position.copy(pos);
    tmpB.set(h.x * Math.cos(pitch), Math.sin(pitch), h.z * Math.cos(pitch)).add(pos);
    holder.lookAt(tmpB);
    if (roll) holder.rotateZ(roll);
  }
  const swim = (holder, amp) => { if (holder && holder.userData.u) holder.userData.u.uSwim.value = amp; };

  // Ellipse cruise: position and heading on a slow loop.
  function loop(holder, t, { cx, cy, cz, rx, rz, w, phase = 0, bob = 0.8, bobRate = 0.4 }) {
    const a = t * w + phase;
    tmpA.set(cx + Math.cos(a) * rx, cy + Math.sin(t * bobRate + phase) * bob, cz + Math.sin(a) * rz);
    const vel = new THREE.Vector3(-Math.sin(a) * rx * w, Math.cos(t * bobRate + phase) * bob * bobRate, Math.cos(a) * rz * w);
    place(holder, tmpA, vel);
  }

  // A scripted pass: glide along d through c, from -span to +span as u goes 0 -> 1.
  function pass(holder, u, { c, d, span, lag = 0, rise = 0 }) {
    if (!holder) return;
    const k = THREE.MathUtils.lerp(-span, span, u) - lag;
    tmpA.set(c[0] + d[0] * k, c[1] + Math.sin(u * Math.PI) * rise, c[2] + d[2] * k);
    place(holder, tmpA, new THREE.Vector3(d[0], Math.cos(u * Math.PI) * rise * 0.05, d[2]));
  }

  // --- Foam patches left on the sea by splashes (drawn by the ocean shader).
  const foamSpots = oceanUniforms.uFoamSpots.value;
  let foamCursor = 0;
  function addFoam(x, z, r, s = 1) { foamSpots[foamCursor].set(x, z, r, s); foamCursor = (foamCursor + 1) % foamSpots.length; }
  function updateFoam(dt) {
    for (const f of foamSpots) { f.x += BOAT_SPEED * dt; f.w = Math.max(0, f.w - dt * 0.12); }
  }

  // --- Surface shows: a humpback breach and a sperm whale's fluke-up dive,
  //     staged in front of the camera on a loop while we're above water.
  //     ?show=breach:2.1 or ?show=fluke:5 pins one for screenshots.
  const SHOWS = [{ kind: 'breach', dur: 6.5 }, { kind: 'fluke', dur: 9.5 }];
  const forcedShow = (() => { const m = /^(breach|fluke):([\d.]+)$/.exec(new URLSearchParams(location.search).get('show') || ''); return m ? { kind: m[1], t: parseFloat(m[2]) } : null; })();
  const show = { i: -1, start: -99, kind: null, A: new THREE.Vector3(), h: new THREE.Vector3(), fired: {} };
  const camFwd = new THREE.Vector3(), camRight = new THREE.Vector3(), camUp = new THREE.Vector3();

  function stageShow(kind, t) {
    show.kind = kind; show.start = t; show.fired = {};
    camera.getWorldDirection(camFwd); camFwd.y = 0; camFwd.normalize();
    const dist = kind === 'breach' ? 58 : 46;
    // Try a fan of spots across the view; keep the one that lands on screen
    // and furthest (on screen) from the boat, so the show never plays out
    // behind the hull on any aspect ratio.
    const boatScr = tmpB.set(hull.cx, 2, 0).project(camera);
    const bx = boatScr.x, by = boatScr.y;
    let best = -1;
    for (const ang of [-0.42, -0.28, -0.14, 0, 0.14, 0.28, 0.42]) {
      const c = Math.cos(ang), sn = Math.sin(ang);
      tmpC.set(camFwd.x * c - camFwd.z * sn, 0, camFwd.x * sn + camFwd.z * c).multiplyScalar(dist).add(camera.position);
      tmpC.y = 0;
      const scr = tmpB.set(tmpC.x, 4, tmpC.z).project(camera);
      if (Math.abs(scr.x) > 0.72 || scr.z > 1) continue;
      const score = Math.hypot(scr.x - bx, (scr.y - by) * 0.5);
      if (score > best) { best = score; show.A.copy(tmpC); }
    }
    if (best < 0) { show.A.copy(camera.position).addScaledVector(camFwd, dist); show.A.y = 0; }
    // Keep clear of the boat (it sits around the origin).
    const off = Math.hypot(show.A.x - hull.cx, show.A.z);
    if (off < 26) { show.A.x += (show.A.x - hull.cx) / Math.max(off, 1) * (26 - off); show.A.z += show.A.z / Math.max(off, 1) * (26 - off); }
    // Swim across the view so the whole body shows in profile.
    show.h.set(-camFwd.z, 0, camFwd.x);
    if (kind === 'fluke') show.h.negate();
  }

  function runBreach(w, tau, A, h) {
    const L = 14;
    const pos = tmpA;
    if (tau < 1.2) {
      const s = tau / 1.2;
      pos.copy(A).addScaledVector(h, THREE.MathUtils.lerp(-11, -2, s)); pos.y = THREE.MathUtils.lerp(-15, -4, s);
      pose(w, pos, h, 0.95, 0); swim(w, 1.6);
    } else if (tau < 3.4) {
      const s = tau - 1.2, T = 2.2;
      pos.copy(A).addScaledVector(h, -2 + 3.5 * s); pos.y = -4 + 11.7 * s - 4.9 * s * s;
      const k = s / T;
      const pitch = THREE.MathUtils.lerp(1.05, -0.35, THREE.MathUtils.smoothstep(k, 0.25, 1));
      const roll = THREE.MathUtils.lerp(0, 2.4, THREE.MathUtils.smoothstep(k, 0.12, 0.95));
      pose(w, pos, h, pitch, roll); swim(w, 0.5);
      if (!show.fired.out && s > 0.12) {
        show.fired.out = true;
        emitSpray(tmpB.copy(A).addScaledVector(h, -1).setY(0.2), 140, 6, 4.5, 1.8); addFoam(A.x, A.z, 9, 0.8);
      }
      // Water streaming off the body on the way up.
      if (s > 0.2 && s < 1.0) emitSpray(tmpB.copy(pos).addScaledVector(h, -L * 0.3).setY(Math.max(0.3, pos.y - 3)), 3, 1, 1.5, 1.4);
    } else {
      const s = tau - 3.4;
      if (!show.fired.land) {
        show.fired.land = true;
        const c = tmpB.copy(A).addScaledVector(h, 6);
        emitSpray(c.setY(0.3), 420, 11, 9, 3.2); addFoam(c.x, c.z, 16, 1);
      }
      pos.copy(A).addScaledVector(h, 5.7 + 2 * s); pos.y = -2 - 3.2 * s;
      pose(w, pos, h, -0.35 - 0.1 * s, 2.4 + 0.25 * s); swim(w, 0.8);
    }
  }

  function runFluke(w, tau, A, h) {
    const L = 15, R = 5.4, y0 = -0.8;
    const pos = tmpA;
    if (tau < 3.2) {
      // Logging at the surface, then a forward-angled blow (sperm whales blow
      // to the front-left).
      pos.copy(A).addScaledVector(h, -3 + tau); pos.y = y0 + waveHeight(pos.x, pos.z) * 0.6;
      pose(w, pos, h, 0.02, 0.05 * Math.sin(tau)); swim(w, 0.25);
      if (!show.fired.blow && tau > 0.6) {
        show.fired.blow = true;
        const head = tmpB.copy(pos).addScaledVector(h, L * 0.48).setY(0.9);
        for (let i = 0; i < 4; i++) emitSpray(head, 40, 6.5, 1.6, 2.4);
      }
    } else {
      const s = tau - 3.2;
      const th = 1.45 * THREE.MathUtils.smoothstep(s, 0, 3.2);
      const slide = Math.max(0, s - 3.0);
      const piv = tmpB.copy(A).addScaledVector(h, 0.2); piv.y = y0 - R;
      pos.copy(piv).addScaledVector(h, R * Math.sin(th)); pos.y = piv.y + R * Math.cos(th);
      pos.addScaledVector(h, Math.cos(th) * slide * 3.2); pos.y -= Math.sin(th) * slide * 3.2;
      pose(w, pos, h, -th, 0); swim(w, 0.12);
      // Flukes in the air: water pouring off the trailing edge.
      const tail = tmpB.copy(pos).addScaledVector(h, -Math.cos(th) * L * 0.55); tail.y = pos.y + Math.sin(th) * L * 0.55;
      if (tail.y > 0.3 && s > 1.4) emitSpray(tail, 5, 0.4, 1.2, 1.6);
      if (!show.fired.foam && s > 2.4) { show.fired.foam = true; addFoam(pos.x, pos.z, 6, 0.6); }
    }
  }

  function updateShows(t, above) {
    const w = { breach: cast.humpback, fluke: cast.sperm };
    if (forcedShow) {
      if (show.kind !== forcedShow.kind) stageShow(forcedShow.kind, t);
      show.start = t - forcedShow.t;
    } else if (show.kind === null || t - show.start > SHOWS.find((s) => s.kind === show.kind).dur + 1.5) {
      if (!above) { cast.humpback.visible = cast.sperm.visible = false; show.kind = null; return; }
      show.i = (show.i + 1) % SHOWS.length;
      stageShow(SHOWS[show.i].kind, t);
    }
    cast.humpback.visible = cast.sperm.visible = false;
    const tau = t - show.start;
    const dur = SHOWS.find((s) => s.kind === show.kind).dur;
    if (tau > dur) return;
    // The sea carries the show astern a little as the boat steams on.
    const A = tmpC.copy(show.A); A.x += BOAT_SPEED * 0.35 * tau;
    if (show.kind === 'breach') runBreach(w.breach, tau, A, show.h); else runFluke(w.fluke, tau, A, show.h);
  }
  const tmpC = new THREE.Vector3();

  // --- The deep parade: while the content column scrolls over the sea, each
  //     species crosses the open (right-hand) side of the frame with a name tag.
  const PARADE = [
    { key: 'spinner', n: 6, depth: 13, y: 0.18, dir: -1, spread: 1.6 },
    { key: 'bottlenose', n: 3, depth: 14, y: -0.12, dir: 1, spread: 2.2 },
    { key: 'blue', n: 2, depth: 40, y: 0.05, dir: -1, spread: 9 },
    { key: 'bryde', n: 1, depth: 27, y: -0.1, dir: 1 },
    { key: 'humpback', n: 1, depth: 27, y: 0.12, dir: -1 },
    { key: 'whaleShark', n: 1, depth: 20, y: -0.05, dir: 1 },
    { key: 'orca', n: 3, depth: 19, y: 0.08, dir: -1, spread: 5 },
    { key: 'pilot', n: 4, depth: 16, y: -0.1, dir: 1, spread: 3.2 },
    { key: 'fin', n: 1, depth: 36, y: 0.1, dir: -1 },
    { key: 'risso', n: 3, depth: 13, y: -0.08, dir: 1, spread: 2.6 },
    { key: 'falseKiller', n: 3, depth: 16, y: 0.12, dir: -1, spread: 3 },
    { key: 'sperm', n: 1, depth: 30, y: -0.08, dir: 1 },
    { key: 'cuvier', n: 2, depth: 17, y: 0.1, dir: -1, spread: 4 },
    { key: 'manta', n: 2, depth: 15, y: -0.05, dir: 1, spread: 5 },
  ];
  const GLB_INFO = {
    blue: { name: 'Blue whale', latin: 'Balaenoptera musculus', size: 'up to 30 m' },
    manta: { name: 'Oceanic manta ray', latin: 'Mobula birostris', size: 'up to 7 m across' },
  };
  const PARADE_SPAN = 0.15;
  const tagLayer = section.querySelector('.voyage__tags');
  function makeTag(info) {
    if (!tagLayer) return null;
    const el = document.createElement('div');
    el.className = 'voyage-tag';
    el.innerHTML = `<b></b><i></i><small></small>`;
    el.querySelector('b').textContent = info.name;
    el.querySelector('i').textContent = info.latin;
    el.querySelector('small').textContent = info.size;
    tagLayer.appendChild(el);
    return el;
  }
  PARADE.forEach((g, gi) => {
    g.at = 0.02 + gi * ((0.98 - PARADE_SPAN - 0.02) / (PARADE.length - 1));
    g.members = (g.key === 'blue' || g.key === 'manta') ? null : Array.from({ length: g.n }, () => animal(g.key));
    g.tag = makeTag(GLB_INFO[g.key] || SPECIES[g.key]);
    g.lead = null;
  });
  const showTags = {
    breach: makeTag({ name: 'Humpback whale', latin: 'Megaptera novaeangliae', size: 'breaching' }),
    fluke: makeTag({ name: 'Sperm whale', latin: 'Physeter macrocephalus', size: 'fluke-up dive' }),
  };

  function paradeMembers(g) {
    if (g.members) return g.members;
    if (g.key === 'blue') return [cast.deepWhale, cast.deepCalf].filter(Boolean);
    return cast.mantas;
  }

  function updateParade(t, deepP) {
    camera.getWorldDirection(camFwd);
    camRight.crossVectors(camFwd, camera.up).normalize();
    camUp.crossVectors(camRight, camFwd).normalize();
    const tanH = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const busy = new Set();
    for (const g of PARADE) {
      const u = (deepP - g.at) / PARADE_SPAN;
      const members = paradeMembers(g);
      g.lead = null;
      if (!(deepP > 0 && u > 0 && u < 1)) continue;
      const halfH = g.depth * tanH, halfW = halfH * camera.aspect;
      // Desktop: enter from the right edge and cross the open half; phones: the full width.
      const x0 = isSmall ? 1.5 : 1.3, x1 = isSmall ? -1.5 : -0.05;
      const xs = g.dir < 0 ? THREE.MathUtils.lerp(x0, x1, u) : THREE.MathUtils.lerp(x1, x0, u);
      members.forEach((m, i) => {
        if (!m) return;
        busy.add(m);
        const row = i - (members.length - 1) / 2;
        const sp = g.spread || 0;
        const lag = (i % 2) * sp * 0.8 + Math.abs(row) * sp * 0.6;
        tmpA.copy(camera.position).addScaledVector(camFwd, g.depth + row * sp * 0.9)
          .addScaledVector(camRight, xs * halfW - g.dir * lag)
          .addScaledVector(camUp, g.y * halfH * 2 + row * sp * 0.35 + Math.sin(t * 0.6 + i * 1.7) * 0.25 * (sp ? 1 : 0.4));
        const v = tmpB.copy(camRight).multiplyScalar(g.dir);
        v.y += Math.cos(t * 0.6 + i * 1.7) * 0.03;
        place(m, tmpA, v, 0.2);
        swim(m, 1);
        if (i === (g.key === 'blue' ? 0 : Math.floor((members.length - 1) / 2))) g.lead = m;
      });
    }
    return busy;
  }

  const whaleState = [{ blew: false }, { blew: false }];
  const heroWhale = { blew: false };
  const dolphinAir = [false, false, false, false];
  function updateCast(t, p, deepP, above) {
    const paradeBusy = updateParade(t, deepP);
    const inParade = (m) => paradeBusy.has(m);

    // "Then the blows": while that caption is up, the lead whale's surfacing
    // is driven by scroll, so it always happens in front of the camera.
    const hw = cast.surfaceWhales[0];
    const hu = (p - 0.145) / 0.14;
    if (hw && hu > 0 && hu < 1) {
      const env = THREE.MathUtils.smoothstep(hu, 0.0, 0.3) * (1 - THREE.MathUtils.smoothstep(hu, 0.72, 1.0));
      const x = THREE.MathUtils.lerp(-16, -40, hu), z = -26;
      tmpA.set(x, THREE.MathUtils.lerp(-10, -3.3, env) + waveHeight(x, z) * env, z);
      const dEnv = THREE.MathUtils.smoothstep(hu + 0.01, 0.0, 0.3) * (1 - THREE.MathUtils.smoothstep(hu + 0.01, 0.72, 1.0)) - env;
      place(hw, tmpA, new THREE.Vector3(-2.4, dEnv * 8.2 * 6, 0), 0.22);
      if (hu > 0.28 && !heroWhale.blew) {
        heroWhale.blew = true;
        emitSpray(new THREE.Vector3(x - 6, 0.4, z), 160, 9.5, 2.2, 2.6);
      }
      if (hu < 0.2) heroWhale.blew = false;
    }

    // Otherwise two blue whales loop off the port bow, breathing every ~25 s.
    cast.surfaceWhales.forEach((wh, i) => {
      if (i === 0 && hu > 0 && hu < 1) return;
      const period = 24 + i * 5;
      const u = ((t + i * 11) % period) / period;
      const env = THREE.MathUtils.smoothstep(u, 0.0, 0.1) * (1 - THREE.MathUtils.smoothstep(u, 0.3, 0.42));
      const a = t * 0.045 + i * 2.2;
      const cx = -34 + i * 8, cz = -46 + i * 14, rx = 22, rz = 12;
      const x = cx + Math.cos(a) * rx, z = cz + Math.sin(a) * rz;
      const y = THREE.MathUtils.lerp(-11, -3.4 - i * 0.2, env);
      const dEnv = (THREE.MathUtils.smoothstep(u + 0.004, 0.0, 0.1) * (1 - THREE.MathUtils.smoothstep(u + 0.004, 0.3, 0.42)) - env) / (0.004 * period);
      tmpA.set(x, y + waveHeight(x, z) * env, z);
      const vel = new THREE.Vector3(-Math.sin(a) * rx * 0.045, dEnv * 9.1 * 0.25, Math.cos(a) * rz * 0.045);
      place(wh, tmpA, vel);
      if (u > 0.08 && u < 0.12 && !whaleState[i].blew) {
        whaleState[i].blew = true;
        const head = tmpA.clone().add(vel.clone().normalize().multiplyScalar(i ? 4 : 6));
        head.y = Math.max(head.y, 0.3);
        emitSpray(head, 140, 9.5, 2.2, 2.6);
      }
      if (u > 0.5) whaleState[i].blew = false;
    });

    updateShows(t, above);

    // Spinner dolphins riding the bow wave; the odd ones spin as they leap.
    cast.bowDolphins.forEach((d, i) => {
      const side = i % 2 ? 1 : -1;
      const period = 2.6 + i * 0.35;
      const u = ((t + i * 0.9) % period) / period;
      const air = 0.4;
      let y, vy;
      if (u < air) { const s = u / air; y = Math.sin(Math.PI * s) * 1.9 - 0.3; vy = Math.cos(Math.PI * s) * Math.PI * 1.9 / (air * period); }
      else { const s = (u - air) / (1 - air); y = -0.3 - Math.sin(Math.PI * s) * 1.1; vy = -Math.cos(Math.PI * s) * Math.PI * 1.1 / ((1 - air) * period); }
      const x = hull.bowX - 2.5 - i * 1.9 + Math.sin(t * 0.5 + i) * 1.2;
      const z = side * (2.4 + Math.floor(i / 2) * 1.7) + Math.sin(t * 0.7 + i) * 0.4;
      tmpA.set(x, y + waveHeight(x, z) * 0.6, z);
      place(d, tmpA, new THREE.Vector3(-BOAT_SPEED, vy, Math.cos(t * 0.7 + i) * 0.3), 0.9);
      const airborne = u < air;
      if (airborne && i % 2 === 0) d.rotateZ(THREE.MathUtils.smoothstep(u / air, 0.1, 0.9) * Math.PI * 4);
      swim(d, airborne ? 0.2 : 1.2);
      if (airborne !== dolphinAir[i]) { dolphinAir[i] = airborne; emitSpray(new THREE.Vector3(x, 0.1, z), 26, 2.8, 1.6, 0.9); }
    });

    // Act 3: the blue whale and her calf make a scroll-driven pass while that
    // caption is up; the spinner pod crosses under the next one.
    const wu = (p - 0.77) / 0.15;
    if (!inParade(cast.deepWhale)) {
      if (wu > 0 && wu < 1) {
        pass(cast.deepWhale, wu, { c: [-9.4, -15.8, -6], d: [-0.906, 0, 0.423], span: 38, rise: 1.5 });
        pass(cast.deepCalf, wu, { c: [-7.6, -13.2, -3.2], d: [-0.906, 0, 0.423], span: 38, lag: 4, rise: 1.2 });
      } else {
        loop(cast.deepWhale, t, { cx: -12, cy: -17, cz: -10, rx: 46, rz: 20, w: 0.04, bob: 1.5, bobRate: 0.15 });
        loop(cast.deepCalf, t, { cx: -12, cy: -14, cz: -6, rx: 44, rz: 18, w: 0.04, phase: -0.18, bob: 1.2, bobRate: 0.2 });
      }
    }
    const pu = (p - 0.875) / 0.12;
    cast.pod.forEach((d, i) => {
      if (pu > 0 && pu < 1) {
        pass(d, pu, { c: [-14.8 + (i % 3) * 1.4 - 1.4, -19.2 + (i % 2) * 1.6 - 0.8 + Math.sin(t * 1.3 + i) * 0.3, -0.7 + Math.floor(i / 3) * 2 - 1], d: [0.897, 0, -0.44], span: 16, lag: (i % 3) * 1.2 });
      } else {
        loop(d, t, { cx: -8 + (i % 3) * 1.6, cy: -8 - (i % 2) * 1.8, cz: 6 + Math.floor(i / 3) * 1.8, rx: 20, rz: 11, w: 0.2, phase: i * 0.12, bob: 0.6, bobRate: 0.9 });
      }
    });
    cast.mantas.forEach((m, i) => { if (!inParade(m)) loop(m, t, { cx: -20 + i * 5, cy: -22 - i * 2, cz: -12 + i * 6, rx: 14, rz: 9, w: 0.08 + i * 0.02, phase: i * 2.5, bob: 1.4, bobRate: 0.25 }); });
    loop(cast.shark, t, { cx: -6, cy: -25, cz: -16, rx: 16, rz: 11, w: 0.11, phase: 1.0, bob: 0.6, bobRate: 0.3 });
    // Parade-only species stay hidden outside their crossing.
    for (const g of PARADE) if (g.members) g.members.forEach((m) => { if (!paradeBusy.has(m)) m.visible = false; });
  }

  // Name tags: parade leads under water, and the breach / fluke on the surface.
  function placeTag(el, obj, lift, opacity, w, h) {
    if (!el) return;
    if (!obj || !obj.visible || opacity <= 0.01) { el.style.visibility = 'hidden'; return; }
    proj.copy(obj.position); proj.y += lift;
    proj.project(camera);
    if (proj.z > 1 || Math.abs(proj.x) > 0.95 || Math.abs(proj.y) > 0.9) { el.style.visibility = 'hidden'; return; }
    el.style.visibility = 'visible';
    el.style.opacity = opacity.toFixed(3);
    // Keep the card clear of the depth rail and social dock on the right.
    const x = Math.min((proj.x * 0.5 + 0.5) * w, w - el.offsetWidth - (isSmall ? 12 : 110));
    el.style.transform = `translate(${Math.max(8, x).toFixed(1)}px, ${((-proj.y * 0.5 + 0.5) * h).toFixed(1)}px)`;
  }
  function updateTags(deepP, above) {
    const w = stage.clientWidth, h = stage.clientHeight;
    for (const g of PARADE) {
      const u = (deepP - g.at) / PARADE_SPAN;
      const o = THREE.MathUtils.smoothstep(u, 0.08, 0.2) * (1 - THREE.MathUtils.smoothstep(u, 0.8, 0.92));
      const L = g.lead ? (g.lead.userData.length || 4) : 4;
      placeTag(g.tag, g.lead, L * 0.16 + 0.8, deepP > 0 ? o : 0, w, h);
    }
    const tau = time - show.start;
    const dur = show.kind ? SHOWS.find((s) => s.kind === show.kind).dur : 0;
    const so = above && show.kind ? THREE.MathUtils.smoothstep(tau, 0.6, 1.4) * (1 - THREE.MathUtils.smoothstep(tau, dur - 1.2, dur)) : 0;
    placeTag(showTags.breach, cast.humpback, 9, show.kind === 'breach' ? so : 0, w, h);
    placeTag(showTags.fluke, cast.sperm, 5, show.kind === 'fluke' ? so : 0, w, h);
  }

  // ===========================================================================
  // 7. CAMERA PATH — keyframes in boat coordinates (bow -X, starboard +Z)
  // ===========================================================================
  const KEYS = [
    // Act 1 — cast off
    { p: 0.00, pos: [-26, 7.5, 30], look: [-14, 1, 4], fov: 42 },
    { p: 0.08, pos: [-21, 5, 22], look: [-9, 1.2, 2], fov: 42 },
    { p: 0.15, pos: [-20, 4.2, 19], look: [-12, 0.8, 0], fov: 44 },
    { p: 0.23, pos: [16, 10, 36], look: [-22, 0, -22], fov: 44 },
    // Act 2 — deck tour (each stop holds for a stretch of scroll)
    { p: 0.29, pos: [-19, 5.2, 7.5], look: [-6.8, 1.4, 0], fov: 42 },
    { p: 0.34, pos: [-18, 4.8, 6.5], look: [-6.6, 1.4, 0], fov: 42 },
    { p: 0.38, pos: [-2.5, 2.6, 10], look: [-0.8, 1.9, 0], fov: 44 },
    { p: 0.43, pos: [-1.8, 2.5, 9.6], look: [-0.6, 1.9, 0], fov: 44 },
    // Under the canopy at the after end, looking forward down the seat rows.
    { p: 0.47, pos: [4.7, 3.86, 0.95], look: [-3.4, 3.02, 0.1], fov: 54 },
    { p: 0.52, pos: [3.2, 3.80, 0.70], look: [-3.8, 3.02, 0.05], fov: 54 },
    { p: 0.56, pos: [-3.6, 3.9, 7.2], look: [-0.7, 3.1, 1.9], fov: 40 },
    { p: 0.60, pos: [-3.3, 3.8, 6.8], look: [-0.7, 3.1, 1.9], fov: 40 },
    { p: 0.63, pos: [-8, 5.0, 4.5], look: [0, 3.6, 0], fov: 44 },
    // Act 3 — over the side and down
    { p: 0.68, pos: [13, 2.2, 12], look: [4, -1, 2], fov: 50 },
    { p: 0.715, pos: [10.5, 0.15, 13.5], look: [4, -2, 1], fov: 54 },
    { p: 0.75, pos: [8, -5, 14], look: [0, -1, 0], fov: 55 },
    { p: 0.82, pos: [4, -13, 20], look: [-8, -16, -6], fov: 52 },
    { p: 0.90, pos: [-6, -19, 16], look: [-18, -19, -8], fov: 52 },
    { p: 1.00, pos: [-14, -24, 10], look: [-28, -22, -18], fov: 50 },
  ];
  const posCurve = new THREE.CatmullRomCurve3(KEYS.map((k) => new THREE.Vector3(...k.pos)), false, 'centripetal');
  const lookCurve = new THREE.CatmullRomCurve3(KEYS.map((k) => new THREE.Vector3(...k.look)), false, 'centripetal');
  const lookAt = new THREE.Vector3();

  function cameraAt(p, deepP = 0) {
    let i = KEYS.length - 2;
    for (let k = 0; k < KEYS.length - 1; k++) if (p <= KEYS[k + 1].p) { i = k; break; }
    const a = KEYS[i], b = KEYS[i + 1];
    const local = THREE.MathUtils.smoothstep(p, a.p, b.p);
    const t = (i + local) / (KEYS.length - 1);
    posCurve.getPoint(t, camera.position);
    lookCurve.getPoint(t, lookAt);
    // Ride the boat's motion while aboard, so the deck tour feels like standing on it.
    const aboard = THREE.MathUtils.smoothstep(p, 0.26, 0.3) * (1 - THREE.MathUtils.smoothstep(p, 0.63, 0.68));
    camera.position.y += boatMotion.y * aboard;
    lookAt.y += boatMotion.y * aboard;
    // The deep column: keep sinking slowly, framing the open water ahead.
    if (deepP > 0) {
      const sink = deepP * 20;
      camera.position.y -= sink; lookAt.y -= sink;
      camera.position.x += Math.sin(deepP * 3) * 2; lookAt.x += Math.sin(deepP * 3) * 2;
    }
    camera.lookAt(lookAt);
    camera.rotateZ(boatMotion.roll * 0.5 * aboard);
    const fov = THREE.MathUtils.lerp(a.fov, b.fov, local);
    if (Math.abs(camera.fov - fov) > 0.01) { camera.fov = fov; camera.updateProjectionMatrix(); }
  }

  // ===========================================================================
  // 8. DOM — captions, pins on the boat, depth readout
  // ===========================================================================
  const captions = Array.from(section.querySelectorAll('.voyage__caption[data-from], .voyage__cue[data-from]')).map((el) => ({
    el, from: parseFloat(el.dataset.from), to: parseFloat(el.dataset.to),
  }));
  const PIN_ANCHORS = {
    bow: new THREE.Vector3(-6.8, 1.5, 0),
    cabin: new THREE.Vector3(-0.6, 1.9, 1.9),
    deck: new THREE.Vector3(1.0, 3.4, 0),
    safety: new THREE.Vector3(-0.7, 3.1, 1.95),
    crew: new THREE.Vector3(-1.2, 3.7, 0),
  };
  const pins = Array.from(section.querySelectorAll('[data-pin]')).map((el) => ({
    el, anchor: PIN_ANCHORS[el.dataset.pin], from: parseFloat(el.dataset.from), to: parseFloat(el.dataset.to),
  }));
  const splashEl = section.querySelector('.voyage__splash');
  const depthReadout = document.getElementById('railDepthReadout');
  const stage = section.querySelector('.voyage__stage');
  const proj = new THREE.Vector3();

  function fade(p, from, to, edge = 0.018) {
    return THREE.MathUtils.smoothstep(p, from - edge, from) * (1 - THREE.MathUtils.smoothstep(p, to, to + edge));
  }

  function updateDom(p, camWater, deepP = 0) {
    for (const c of captions) {
      const o = (c.from <= 0 ? 1 - THREE.MathUtils.smoothstep(p, c.to, c.to + 0.02) : fade(p, c.from, c.to))
        * (1 - THREE.MathUtils.smoothstep(deepP, 0.0, 0.025));
      c.el.style.opacity = o.toFixed(3);
      c.el.style.transform = `translateY(${((1 - o) * 18).toFixed(1)}px)`;
      c.el.style.visibility = o > 0.01 ? 'visible' : 'hidden';
    }
    const w = stage.clientWidth, h = stage.clientHeight;
    for (const pin of pins) {
      const o = fade(p, pin.from, pin.to, 0.012);
      if (o <= 0.01 || !pin.anchor) { pin.el.style.visibility = 'hidden'; continue; }
      proj.copy(pin.anchor).applyMatrix4(boat.matrixWorld).project(camera);
      const visible = proj.z < 1 && Math.abs(proj.x) < 1.1 && Math.abs(proj.y) < 1.1;
      pin.el.style.visibility = visible ? 'visible' : 'hidden';
      pin.el.style.opacity = o.toFixed(3);
      pin.el.style.transform = `translate(${((proj.x * 0.5 + 0.5) * w).toFixed(1)}px, ${((-proj.y * 0.5 + 0.5) * h).toFixed(1)}px)`;
    }
    if (splashEl) splashEl.style.opacity = Math.max(0, 1 - Math.abs(camWater) / 0.9).toFixed(3);
    if (depthReadout) depthReadout.textContent = camWater >= 0 ? 'SURFACE' : `${String(Math.round(-camWater)).padStart(3, '0')}m`;
  }

  // ===========================================================================
  // 9. LOOP — scroll progress, above/below water, render
  // ===========================================================================
  // p: 0-1 across the scroll track (the three acts). deep: 0-1 while the
  // content column scrolls over the sea after that. ?voyage=1.4 pins deep=0.4.
  const track = section.querySelector('.voyage__track');
  const deepCol = section.querySelector('.voyage__deep');
  let deep = 0;
  function scrollProgress() {
    if (pinned !== null) {
      const v = Math.max(0, parseFloat(pinned) || 0);
      deep = THREE.MathUtils.clamp(v - 1, 0, 1);
      return Math.min(v, 1);
    }
    const scrolled = -section.getBoundingClientRect().top;
    const trackH = track ? track.offsetHeight : section.offsetHeight - window.innerHeight;
    const deepH = deepCol ? deepCol.offsetHeight : 0;
    deep = deepH > 0 ? THREE.MathUtils.clamp((scrolled - trackH) / deepH, 0, 1) : 0;
    return trackH > 0 ? THREE.MathUtils.clamp(scrolled / trackH, 0, 1) : 0;
  }

  function resize() {
    const w = stage.clientWidth, h = stage.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);
  resize();

  let progress = scrollProgress();
  // Screenshots of the deep column (?voyage=1.3): headless Chrome won't
  // capture a scrolled sticky canvas, so slide the column into place instead.
  if (pinned !== null && deep > 0 && track && deepCol) {
    deepCol.style.transform = `translateY(${-(track.offsetHeight + deep * deepCol.offsetHeight)}px)`;
    deepCol.querySelectorAll('.reveal').forEach((el) => el.classList.add('in-view'));
  }

  let running = false;
  let last = performance.now();
  const timeScale = reduceMotion ? 0.4 : 1;

  let deepView = 0;
  function frame(now) {
    if (!running) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    time += dt * timeScale;
    travel += BOAT_SPEED * dt * timeScale;

    const target = scrollProgress();
    const ease = 1 - Math.exp(-dt * 7);
    progress = reduceMotion || pinned !== null ? target : progress + (target - progress) * ease;
    deepView = reduceMotion || pinned !== null ? deep : deepView + (deep - deepView) * ease;

    updateBoat(dt);
    cameraAt(progress, deepView);
    const camWater = camera.position.y - waveHeight(camera.position.x, camera.position.z);
    setSeaTime(time);
    updateCast(time, progress, deepView, camWater > 0);
    updateSpray(dt);
    updateFoam(dt);
    mixers.forEach((m) => m.update(dt * timeScale));

    // Ocean follows the camera on a grid-snapped step so vertices never swim.
    ocean.position.set(Math.round(camera.position.x / OCEAN_CELL) * OCEAN_CELL, 0, Math.round(camera.position.z / OCEAN_CELL) * OCEAN_CELL);
    oceanUniforms.uTime.value = time;
    oceanUniforms.uTravel.value = travel;

    const under = camWater < 0;
    const depth = Math.max(0, -camera.position.y);
    skyUniforms.uUnder.value = under ? 1 : 0;
    oceanUniforms.uUnder.value = under ? 1 : 0;
    underwater.visible = under || camWater < 2;
    if (under) {
      const deepMix = THREE.MathUtils.clamp(depth / 30, 0, 1);
      fogUnder.color.copy(C.waterNear).lerp(C.waterDeep, deepMix);
      // Clearer water for the deep parade so whole animals read at 20-40 m.
      fogUnder.density = THREE.MathUtils.lerp(0.03 + deepMix * 0.015, 0.017, THREE.MathUtils.smoothstep(deepView, 0, 0.04));
      scene.fog = fogUnder;
      scene.background = null;
      skyUniforms.uUnderCol.value.copy(fogUnder.color);
      oceanUniforms.uFogColor.value.copy(fogUnder.color);
      oceanUniforms.uFogDensity.value = fogUnder.density;
      hemi.color.set('#7fd3e0'); hemi.intensity = 0.9 - deepMix * 0.15;
      sunLight.intensity = 1.2 - deepMix * 0.6;
    } else {
      scene.fog = fogAbove;
      scene.background = null;
      oceanUniforms.uFogColor.value.copy(C.hazeAbove);
      oceanUniforms.uFogDensity.value = fogAbove.density;
      hemi.color.set('#cfe9ff'); hemi.intensity = 0.55;
      sunLight.intensity = 2.1;
    }
    rayMat.uniforms.uTime.value = time;
    rays.forEach((r) => { r.rotation.y = Math.sin(time * 0.1 + r.userData.phase) * 0.2; });
    drift.material.uniforms.uCam.value.copy(camera.position);
    drift.material.uniforms.uTime.value = time;

    // Bubbles: a column streaming up from the dive point.
    for (let i = 0; i < bubbleCount; i++) {
      const life = (bubbleSeed[i * 3 + 1] + time * 0.22) % 1;
      bubblePos[i * 3] = 9.5 + bubbleSeed[i * 3] + Math.sin(time * 2 + i) * 0.15;
      bubblePos[i * 3 + 1] = -9 + life * 9;
      bubblePos[i * 3 + 2] = 13 + bubbleSeed[i * 3 + 2];
    }
    bubbleGeo.attributes.position.needsUpdate = true;

    updateDom(progress, camWater, deepView);
    updateTags(deepView, camWater > 0);
    renderer.render(scene, camera);
    requestAnimationFrame(frame);
  }

  // Only spend GPU time while the voyage is on screen.
  const io = new IntersectionObserver(([entry]) => {
    const vis = entry.isIntersecting;
    if (vis && !running) { running = true; last = performance.now(); requestAnimationFrame(frame); }
    if (!vis) running = false;
  }, { rootMargin: '100px' });
  io.observe(section);

  window.__voyage = { setProgress: (p) => { progress = p; }, cameraAt, scene, camera };
})();
