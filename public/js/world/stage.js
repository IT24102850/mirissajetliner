import { THREE, EffectComposer, Pass, FullScreenQuad, UnrealBloomPass, ShaderPass, OutputPass, BokehPass, Sky, smooth, clamp01, lerp, lensFov } from './lib.js';
import { createAbove } from './sky-ocean.js';
import { createBelow } from './underwater.js';
import { createCreatures } from './creatures.js';
import { loadGLB, JETLINER_URL } from './assets.js';
import { resolveEnvironment, sunVector } from './environments.js';

/**
 * Renderer, composer, render loop and quality tiers.
 *
 * The over-under shot: while the camera is within ~0.5 m of the surface the
 * scene is rendered twice — once dressed for above (sky, Water.js, no fog) and
 * once for below (Snell's window, fog, rays) — and composited through a
 * virtual dome port 0.6 m in front of the lens, with a wobbling meniscus band.
 * Everywhere else only one render runs.
 */

// Underwater look by camera depth (y), from the environment's depth table:
// fog colour/density, rays, snow, surface glow, dome lift, exposure.
const _c1 = new THREE.Color(), _c2 = new THREE.Color();
function lookFor(depth, y) {
  let i = 0;
  while (i < depth.length - 2 && y < depth[i + 1][0]) i++;
  const A = depth[i], B = depth[i + 1];
  const t = clamp01((y - A[0]) / (B[0] - A[0]));
  return { fog: _c1.set(A[1]).lerp(_c2.set(B[1]), t).clone(), density: lerp(A[2], B[2], t), rays: lerp(A[3], B[3], t), snow: lerp(A[4], B[4], t), glow: lerp(A[5], B[5], t), lift: lerp(A[6], B[6], t), exposure: lerp(A[7], B[7], t) };
}
/** blend a look toward another row ([colour, density, rays, snow, glow, lift, exposure]) by f — pages use it for finales */
export function blendLook(L, row, f) {
  if (f <= 0) return L;
  L.fog.lerp(_c2.set(row[0]), f);
  L.density = lerp(L.density, row[1], f); L.rays = lerp(L.rays, row[2], f); L.snow = lerp(L.snow, row[3], f);
  L.glow = lerp(L.glow, row[4], f); L.lift = lerp(L.lift, row[5], f); L.exposure = lerp(L.exposure, row[6], f);
  return L;
}

class SplitPass extends Pass {
  constructor(st) {
    super();
    this.st = st;
    this.needsSwap = false;
    const opt = { type: THREE.HalfFloatType };
    this.rtA = new THREE.WebGLRenderTarget(1, 1, opt);
    this.rtB = new THREE.WebGLRenderTarget(1, 1, opt);
    this.u = {
      tA: { value: this.rtA.texture }, tB: { value: this.rtB.texture },
      uInvProj: { value: new THREE.Matrix4() }, uCamWorld: { value: new THREE.Matrix4() },
      uCam: { value: new THREE.Vector3() }, uTime: { value: 0 }, uLens: { value: 0.6 }, uBand: { value: 0.006 },
    };
    this.quad = new FullScreenQuad(new THREE.ShaderMaterial({
      uniforms: this.u,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: /* glsl */`
        uniform sampler2D tA, tB; uniform mat4 uInvProj, uCamWorld; uniform vec3 uCam; uniform float uTime, uLens, uBand;
        varying vec2 vUv;
        void main(){
          vec4 v = uInvProj * vec4(vUv * 2.0 - 1.0, -1.0, 1.0); v /= v.w;
          vec3 dirW = normalize((uCamWorld * vec4(normalize(v.xyz), 0.0)).xyz);
          vec3 P = uCam + dirW * uLens;                       // point on the dome port
          float wave = 0.026 * sin(P.x * 7.0 + uTime * 1.7) + 0.016 * sin(P.x * 13.0 - uTime * 2.3 + 1.3) + 0.01 * sin(P.z * 9.0 + uTime * 1.1);
          float h = P.y - wave;                               // > 0: above water
          vec2 off = vec2(sin(vUv.y * 60.0 + uTime * 2.0), cos(vUv.x * 50.0 + uTime * 1.7)) * 0.0022;
          vec3 a = texture2D(tA, vUv).rgb;
          vec3 b = texture2D(tB, vUv + off).rgb;
          float below = smoothstep(uBand * 0.35, -uBand * 0.35, h);
          vec3 col = mix(a, b, below);
          // the meniscus: a thick, refracting band — sky smeared down into it
          float m = 1.0 - smoothstep(0.0, uBand, abs(h));
          vec3 smear = texture2D(tA, vUv + vec2(0.0, 0.03 * m) + off * 4.0).rgb;
          col = mix(col, smear * 0.9 + vec3(0.06, 0.14, 0.17), m * 0.8);
          col = mix(col, vec3(0.95, 0.97, 1.0), exp(-pow((h - uBand * 0.55) / (uBand * 0.22), 2.0)) * 0.55);  // bright upper edge
          col *= 1.0 - 0.4 * exp(-pow((h + uBand * 0.6) / (uBand * 0.3), 2.0));                     // dark lower lip
          gl_FragColor = vec4(col, 1.0);
        }`,
    }));
  }
  setSize(w, h) { this.rtA.setSize(w, h); this.rtB.setSize(w, h); }
  render(renderer, writeBuffer, readBuffer) {
    const { scene, camera } = this.st;
    const mode = this.st.mode;
    const target = this.renderToScreen ? null : readBuffer;
    if (mode !== 'split') {
      this.st.dress(mode);
      renderer.setRenderTarget(target); renderer.clear(); renderer.render(scene, camera);
      return;
    }
    // A half-submerged dome port: the top half sees from just above the
    // water, the bottom half from just below it.
    const y0 = camera.position.y;
    camera.position.y = Math.max(y0, 0.12); camera.updateMatrixWorld();
    this.st.dress('above'); renderer.setRenderTarget(this.rtA); renderer.clear(); renderer.render(scene, camera);
    camera.position.y = Math.min(y0, -0.12); camera.updateMatrixWorld();
    this.st.dress('below'); renderer.setRenderTarget(this.rtB); renderer.clear(); renderer.render(scene, camera);
    camera.position.y = y0; camera.updateMatrixWorld();
    this.u.uInvProj.value.copy(camera.projectionMatrixInverse);
    this.u.uCamWorld.value.copy(camera.matrixWorld);
    this.u.uCam.value.copy(camera.position);
    renderer.setRenderTarget(target);
    this.quad.render(renderer);
  }
}

const GradeShader = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uUnder: { value: 0 }, uCA: { value: 0.0025 }, uScatter: { value: 0 }, uScatterCol: { value: new THREE.Color('#9fe6ff') }, uVig: { value: 0.5 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse; uniform float uTime, uUnder, uCA, uScatter, uVig; uniform vec3 uScatterCol; varying vec2 vUv;
    void main(){
      vec2 uv = vUv;
      uv += uUnder * vec2(sin(uv.y * 22.0 + uTime * 1.3), cos(uv.x * 18.0 + uTime * 1.1)) * 0.0011;
      vec2 c = uv - 0.5;
      float ca = uCA * dot(c, c) * 4.0;
      vec3 col = vec3(texture2D(tDiffuse, uv + c * ca).r, texture2D(tDiffuse, uv).g, texture2D(tDiffuse, uv - c * ca).b);
      col += uScatterCol * uScatter * smoothstep(0.4, 1.05, uv.y) * (0.65 + 0.35 * sin(uv.x * 5.0 + uTime * 0.25));
      col *= mix(1.0, smoothstep(0.98, 0.22, length(c * vec2(1.0, 1.2))), uVig);
      float g = fract(sin(dot(uv * 913.7 + fract(uTime * 7.31), vec2(12.9898, 78.233))) * 43758.5453);
      col += (g - 0.5) * 0.03;
      gl_FragColor = vec4(col, 1.0);
    }`,
};

/**
 * createStage(canvas, {
 *   small, path,                 // camera path from createPath()
 *   env,                         // preset name or { preset, ...overrides }
 *   cast, load,                  // creatures (see creatures.js) and the GLB load order
 *   above, below,                // props for sky-ocean / underwater (boat, fluke, birds, seabed, bubbles)
 *   look(p, L, under),           // per-frame hook to adjust the look (finales, tints, scatter)
 *   timeScale, minTier,          // reduced motion → 0.6; saveData → tier 3 from the start
 *   onFirstFrame })
 */
export function createStage(canvas, { small, path, env: envIn = 'dawn', cast = [], load = [], above: aboveOpts = {}, below: belowOpts = {}, look: lookHook, cam: camHook, timeScale = 1, minTier = 0, drift = 0, onFirstFrame }) {
  const env = resolveEnvironment(envIn);
  const SUN = sunVector(env.sun);
  const quality = { small, tier: 0 };
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !small, powerPreference: 'high-performance', stencil: false });
  // the per-program error check forces a synchronous link wait on first use; shaders are
  // fixed and tested, so only pay for it while debugging
  renderer.debug.checkShaderErrors = new URLSearchParams(location.search).has('glcheck');
  const maxDpr = small ? 1.25 : 1.75;
  let dpr = Math.min(devicePixelRatio || 1, maxDpr);
  renderer.setPixelRatio(dpr);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.95;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 20000);

  const above = createAbove({ quality, env, sun: SUN, ...aboveOpts });
  const below = createBelow({ quality, sun: SUN, rayTint: env.rayTint, ...belowOpts });
  const creatures = createCreatures({ quality, cast, timeScale });
  const both = new THREE.Group();
  both.add(above.boat, above.fluke, creatures.group);
  // Lights live outside the above/below groups so the occlusion pass can keep them.
  const lightsAbove = new THREE.Group(), lightsBelow = new THREE.Group();
  lightsAbove.add(above.sun, above.hemi);
  lightsBelow.add(below.sun, below.hemi, below.rim);
  scene.add(above.group, below.group, both, lightsAbove, lightsBelow);

  const fog = new THREE.FogExp2('#1a6a8a', 0.02);
  // above water: warm haze toward the horizon, clear air near the camera
  const fogAbove = new THREE.FogExp2(new THREE.Color().setRGB(...env.fogAbove.rgb), env.fogAbove.density);

  // Environment maps: the dawn sky above, a blue gradient below.
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  const envSky = new Sky(); envSky.scale.setScalar(1000);
  Object.keys(above.sky.material.uniforms).forEach((k) => { envSky.material.uniforms[k].value = above.sky.material.uniforms[k].value; });
  envScene.add(envSky);
  const envAbove = pmrem.fromScene(envScene, 0.02).texture;
  const gScene = new THREE.Scene();
  gScene.add(new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), new THREE.ShaderMaterial({ side: THREE.BackSide,
    vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
    fragmentShader: 'varying vec3 vD; void main(){ float y = vD.y; vec3 c = mix(vec3(0.02,0.08,0.12), vec3(0.5,0.85,1.0), smoothstep(-0.6, 0.9, y)); gl_FragColor = vec4(c, 1.0); }' })));
  const envBelow = pmrem.fromScene(gScene, 0.03).texture;
  pmrem.dispose();

  const st = {
    scene, camera, mode: 'above',
    dress(m) {
      const up = m === 'above';
      above.group.visible = up;
      below.group.visible = !up;
      lightsAbove.visible = up; lightsBelow.visible = !up;
      scene.fog = up ? fogAbove : fog;
      scene.environment = up ? envAbove : envBelow;
    },
  };

  // ---------- Composer ----------
  const composer = new EffectComposer(renderer);
  const split = new SplitPass(st);
  composer.addPass(split);
  // depth of field: the nearest card stays sharp, the sea behind softens
  const bokeh = new BokehPass(scene, camera, { focus: 14, aperture: 0.00006, maxblur: 0.004 });
  bokeh.enabled = !small;
  composer.addPass(bokeh);
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.5, 0.6, 0.82);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  const grade = new ShaderPass(GradeShader);
  composer.addPass(grade);

  // ---------- Sizing ----------
  let W = 0, H = 0;
  // Landscape uses `base` as the vertical FOV; portrait phones keep the matching horizontal
  // angle (at least ~64°), so a shot frames the same width on every screen.
  let baseFov = 42, fovNow = 0;
  function applyFov(base, force) {
    const f = lensFov(base, camera.aspect || 1);
    if (!force && Math.abs(f - fovNow) < 0.01) return;
    fovNow = f; camera.fov = f; camera.updateProjectionMatrix();
  }
  function resize() {
    const w = canvas.clientWidth || innerWidth, h = canvas.clientHeight || innerHeight;
    if (w === W && h === H) return;
    W = w; H = h;
    renderer.setSize(w, h, false);
    composer.setPixelRatio(dpr);
    composer.setSize(w, h);
    const aspect = w / h;
    camera.aspect = aspect;
    applyFov(baseFov, true);
    const pxPerM = (h * dpr) / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
    below.setScale(pxPerM);
    above.splash.mat.uniforms.uScale.value = pxPerM;
  }
  new ResizeObserver(resize).observe(canvas);
  resize();

  // ---------- Quality tiers (adaptive) ----------
  let acc = 0, frames = 0, settle = 3;
  function adapt(dt) {
    if (settle > 0) { settle -= dt; return; }
    acc += dt; frames++;
    if (acc < 2) return;
    const ms = (acc / frames) * 1000;
    acc = 0; frames = 0;
    if (ms > 20 && quality.tier < 3) { setTier(quality.tier + 1); settle = 2; }
  }
  // order: depth of field → bloom → particles → pixel ratio
  function setTier(n) {
    while (quality.tier < n) {
      quality.tier++;
      if (quality.tier === 1) bokeh.enabled = false;
      if (quality.tier === 2) { bloom.enabled = false; below.halfParticles(); }
      if (quality.tier === 3) { dpr = 1; renderer.setPixelRatio(1); W = 0; resize(); }
    }
  }
  quality.setTier = setTier;
  setTier(minTier);

  // ---------- Loading: the cast one model at a time in the page's order;
  //            the boat (if the page has one) streams alongside from the start ----------
  // Link an object's shader variants without blocking (KHR_parallel_shader_compile).
  // Above and below water are different programs (the underwater rig has an extra rim light),
  // and programs are keyed on the bound render target, so each is compiled in its own dressing
  // into the target it's drawn into. Without the underwater set, the first dive — or a dolphin
  // breaking the surface — compiled every material on the main thread mid-scroll.
  const uploaded = new WeakSet();
  function upload(obj) {
    // compileAsync links programs but leaves textures to their first draw: a 2048² map then
    // uploads (and mipmaps) mid-scroll the moment its animal swims into view
    obj.traverse((o) => {
      if (!o.material) return;
      for (const m of [].concat(o.material)) for (const k in m) {
        const t = m[k];
        if (t && t.isTexture && !t.isRenderTargetTexture && t.image && !uploaded.has(t)) { uploaded.add(t); try { renderer.initTexture(t); } catch (e) { /* uploads on first draw */ } }
      }
    });
  }
  const inScene = (o) => { for (let q = o; q; q = q.parent) if (q === scene) return true; return false; };
  // one dressing, now: programs are created synchronously (the shader text is built on the main
  // thread), the link runs in the background; resolves once linked
  function compileFor(obj, m) {
    const wasAbove = scene.fog === fogAbove, rt = renderer.getRenderTarget();
    const prs = [];
    try {
      st.dress(m); renderer.setRenderTarget(m === 'above' ? split.rtA : split.rtB);
      if (!inScene(obj)) prs.push(renderer.compileAsync(obj, camera, scene));
      else {
        // An object already in the scene is compiled as the whole scene: compileAsync(obj, cam, scene)
        // counts obj's lights once for the scene and again for obj, so its programs came out keyed for
        // the wrong light count. (Cached programs are a lookup; hidden objects — the splash, the wake —
        // get linked too.) The other half's group sits out so it isn't compiled for the wrong lights.
        const other = m === 'above' ? below.group : above.group, i = scene.children.indexOf(other);
        if (i >= 0) scene.children.splice(i, 1);
        try { prs.push(renderer.compileAsync(scene, camera)); } finally { if (i >= 0) scene.children.splice(i, 0, other); }
      }
      // the over-under composite: its quad is drawn on its own (no lights) the first time the camera meets the surface
      if (m === 'below') prs.push(renderer.compileAsync(split.quad._mesh, camera));
    } catch (e) { /* first sight compiles instead */ }
    renderer.setRenderTarget(rt);
    st.dress(wasAbove ? 'above' : 'below');
    return Promise.all(prs.map((p) => p.catch(() => {})));
  }
  const capped = (p) => Promise.race([p, new Promise((r) => setTimeout(r, 4000))]);
  /**
   * precompile(obj)          → above water now (resolves once linked, capped at 4 s), underwater in a
   *                            later task — building both sets of shader text at once was one ~2× longer freeze
   * precompile(obj, modes)   → exactly these dressings, now (for callers that flip material state around it)
   */
  function precompile(obj, modes) {
    upload(obj);
    if (modes) return capped(Promise.all(modes.map((m) => compileFor(obj, m))));
    const first = compileFor(obj, 'above');
    first.then(() => setTimeout(() => compileFor(obj, 'below'), 0));
    return capped(first);
  }
  // The boat goes first and alone: it is in the opening shot, the animals only show up
  // further down the journey, so they must not split its bandwidth.
  let boatReady = false;
  const boatP = above.boat.visible
    ? loadGLB(JETLINER_URL).then((g) => {
      const model = above.prepBoat(g);
      return precompile(model).then(() => { above.boat.add(model); boatReady = true; });
    }).catch((e) => console.warn('[world] boat failed', e))
    : Promise.resolve();
  // each animal links its programs (both dressings) as soon as it arrives — on a slow phone the
  // visitor is often already scrolling toward it while the rest of the cast downloads
  const castP = load.reduce((chain, kind) => chain.then(() => creatures.load(kind)).then(() => precompile(creatures.group)), boatP);
  // Keep the poster up until the opening shot is complete (boat in), capped so a slow
  // network still gets the live ocean after a few seconds.
  let revealOk = !above.boat.visible;
  boatP.then(() => { revealOk = true; });
  setTimeout(() => { revealOk = true; }, 6000);
  const allLoaded = Promise.all([boatP, castP]);
  // Compile the underwater world, the boat and every animal once they're loaded, so the
  // first dive or an animal's first appearance doesn't block the main thread on a shader
  // link mid-scroll (~1 s on some GPUs).
  // The variants must match how they're drawn: lit and fogged as underwater, into
  // a composer render target (linear, no tone mapping), plus the bokeh depth pass.
  allLoaded.then(() => {
    const wasAbove = scene.fog === fogAbove, rt = renderer.getRenderTarget();
    try {
      st.dress('below');
      renderer.setRenderTarget(split.rtB);
      const groups = [below.group, both];   // both = boat, fluke and the cast
      const ready = groups.map((g) => renderer.compileAsync(g, camera, scene));
      if (bokeh.enabled) {
        const swap = [];
        groups.forEach((g) => g.traverse((o) => { if (o.material) { swap.push([o, o.material]); o.material = bokeh.materialDepth; } }));
        groups.forEach((g) => ready.push(renderer.compileAsync(g, camera, scene)));
        swap.forEach(([o, m]) => { o.material = m; });
      }
      // and above water: the boat, the fluke and anything that breaches
      st.dress('above'); renderer.setRenderTarget(split.rtA);
      ready.push(renderer.compileAsync(both, camera, scene));
      Promise.all(ready).catch(() => {});
    } catch (e) { /* first sight compiles instead */ }
    renderer.setRenderTarget(rt);
    st.dress(wasAbove ? 'above' : 'below');
  });

  // ---------- Occlusion pass: animals in FRONT of a glass card are redrawn on a
  //            transparent canvas above the CSS3D layer, limited by stencil to the
  //            cards' own quads and depth-tested against them. Behind a card they
  //            stay on the main canvas, seen through the card's frosted glass. ----------
  let occ = null;
  function setupOcclusion(occCanvas, occluders) {
    let r2;
    try { r2 = new THREE.WebGLRenderer({ canvas: occCanvas, alpha: true, antialias: !small, stencil: true, premultipliedAlpha: true }); } catch (e) { return; }
    r2.setPixelRatio(dpr);
    r2.outputColorSpace = THREE.SRGBColorSpace;
    r2.toneMapping = THREE.ACESFilmicToneMapping;
    r2.setClearColor(0x000000, 0);
    const pm = new THREE.PMREMGenerator(r2);
    const env = { above: pm.fromScene(envScene, 0.02).texture, below: pm.fromScene(gScene, 0.03).texture };
    pm.dispose();
    occ = { r2, occluders, env, mats: [], matsAt: 0, w: 0, h: 0 };
    // r2 is its own GL context: nothing compiled on the main renderer carries over. Link the
    // boat's and the cast's programs here too, off the main thread, or the first animal to
    // cross a card stalls the scroll for ~0.5 s per material.
    allLoaded.then(() => {
      const keep = { a: above.group.visible, b: below.group.visible, env: scene.environment, fog: scene.fog, la: lightsAbove.visible, lb: lightsBelow.visible };
      try {
        above.group.visible = false; below.group.visible = false;
        for (const up of [true, false]) {
          lightsAbove.visible = up; lightsBelow.visible = !up;
          scene.fog = up ? fogAbove : fog;
          scene.environment = up ? occ.env.above : occ.env.below;
          r2.compileAsync(both, camera, scene).catch(() => {});
        }
      } catch (e) { /* first sight compiles instead */ }
      above.group.visible = keep.a; below.group.visible = keep.b; scene.environment = keep.env; scene.fog = keep.fog;
      lightsAbove.visible = keep.la; lightsBelow.visible = keep.lb;
    });
  }
  function renderOcclusion(active) {
    if (!occ) return;
    const { r2 } = occ;
    const w = W, h = H;   // the main canvas size from resize() — reading clientWidth here forced a layout every frame
    if (w !== occ.w || h !== occ.h) { occ.w = w; occ.h = h; r2.setPixelRatio(dpr); r2.setSize(w, h, false); }
    if (!active || quality.tier >= 3) { if (occ.dirty) { r2.clear(); occ.dirty = false; } return; }
    if (performance.now() - occ.matsAt > 2000) { occ.mats = creatures.materials().concat(boatMaterials()); occ.matsAt = performance.now(); }
    const up = st.mode === 'above';
    const keep = { a: above.group.visible, b: below.group.visible, env: scene.environment, fog: scene.fog };
    above.group.visible = false; below.group.visible = false;
    lightsAbove.visible = up; lightsBelow.visible = !up;
    scene.fog = up ? fogAbove : fog;
    scene.environment = up ? occ.env.above : occ.env.below;
    occ.occluders.visible = true;
    for (const m of occ.mats) { m.stencilWrite = true; m.stencilRef = 1; m.stencilFunc = THREE.EqualStencilFunc; m.stencilZPass = THREE.KeepStencilOp; }
    r2.toneMappingExposure = renderer.toneMappingExposure;
    r2.clear(true, true, true);
    r2.render(scene, camera);
    for (const m of occ.mats) { m.stencilWrite = false; m.stencilFunc = THREE.AlwaysStencilFunc; }
    occ.occluders.visible = false;
    above.group.visible = keep.a; below.group.visible = keep.b; scene.environment = keep.env; scene.fog = keep.fog;
    occ.dirty = true;
  }
  function boatMaterials() {
    const out = [];
    above.boat.traverse((o) => { if (o.isMesh) [].concat(o.material).forEach((m) => m && out.push(m)); });
    above.fluke.traverse((o) => { if (o.isMesh) out.push(o.material); });
    return out;
  }

  // ---------- Per-frame ----------
  const camPos = new THREE.Vector3(), camLook = new THREE.Vector3();
  const pointer = { x: 0, y: 0, sx: 0, sy: 0 };
  let first = true;

  function render(p, dt, time) {
    pointer.sx += (pointer.x - pointer.sx) * 0.05;
    pointer.sy += (pointer.y - pointer.sy) * 0.05;
    const roll = path.sample(p, camPos, camLook);
    if (drift) {
      // Template B backgrounds: a slow, time-based sway so a still page keeps breathing
      camPos.x += Math.sin(time * 0.11) * drift; camPos.y += Math.sin(time * 0.07 + 1) * drift * 0.5;
      camLook.x += Math.sin(time * 0.05 + 2) * drift * 2.5; camLook.y += Math.sin(time * 0.06) * drift;
    }
    // page hook: may move the shot (focus flights, 360° pans, collisions), change the
    // lens, damp the parallax, or take the camera over entirely (explore mode)
    const shot = camHook ? camHook(p, camPos, camLook, dt, time) : null;
    if (shot && shot.fov && shot.fov !== baseFov) { baseFov = shot.fov; applyFov(baseFov); }
    if (!shot || !shot.manual) {
      const par = shot && shot.parallax !== undefined ? shot.parallax : 1;
      const right = camLook.clone().sub(camPos).cross(camera.up).normalize();
      // mouse parallax: ±0.5 units toward the pointer, smoothed
      camPos.addScaledVector(right, pointer.sx * 0.5 * par).y += pointer.sy * 0.5 * par * (Math.abs(camPos.y) > 1 ? 1 : 0.15);
      camera.position.copy(camPos);
      camera.lookAt(camLook);
      if (roll) camera.rotateZ(roll);
    }
    camera.updateMatrixWorld();

    const y = camera.position.y;
    st.mode = y > 0.5 ? 'above' : y < -0.5 ? 'below' : 'split';
    const under = st.mode === 'above' ? 0 : 1;
    const lk = lookFor(env.depth, Math.min(0, camera.position.y));
    lk.rayTint = env.rayTint; lk.scatter = under ? 0.05 : 0; lk.scatterCol = _c1.set(env.scatter);
    if (lookHook) lookHook(p, lk, under);
    fog.color.copy(lk.fog);
    fog.density = lk.density;
    below.setLook(lk);
    below.rayMat.uniforms.uTint.value.set(lk.rayTint);
    // Sky.js radiance is physical: above water wants ~0.45 (three's own ocean demo runs 0.5)
    renderer.toneMappingExposure = st.mode === 'below' ? lk.exposure : env.aboveExposure;
    bloom.strength = (st.mode === 'below' ? 0.5 : 0.35) * (quality.tier >= 1 ? 0.7 : 1);
    bloom.threshold = st.mode === 'below' ? 0.85 : 2.2;
    bloom.radius = st.mode === 'below' ? 0.6 : 0.35;
    bokeh.uniforms.aperture.value = st.mode === 'below' ? 0.00006 : 0.000012;

    above.update(time, dt, p);
    below.update(time, dt, camera, camLook);
    creatures.update(dt, time, p, camera);

    const g = grade.uniforms;
    g.uTime.value = time;
    g.uUnder.value = under;
    g.uScatter.value = lk.scatter;
    g.uScatterCol.value.copy(lk.scatterCol);
    g.uVig.value = under ? 0.6 : 0.4;

    composer.render(dt);
    adapt(dt);
    if (first && revealOk) { first = false; onFirstFrame && onFirstFrame(); }
  }

  if (new URLSearchParams(location.search).has('debug')) window.__stage = { scene, camera, above, below, creatures, bloom, bokeh, grade, renderer };
  return {
    render, resize, allLoaded, quality, camera, scene, renderer, setupOcclusion, renderOcclusion, creatures, above,
    /** compile an object's shaders off the main thread before it's first seen (above + below dressings) */
    precompile: (obj, modes) => precompile(obj, modes),
    /** the underwater group: page-added 3D (sonar rings…) goes here so it's precompiled and hidden above the surface */
    water: below.group,
    setFocus(d) { bokeh.uniforms.focus.value = d; },
    get boatReady() { return boatReady; },
    setPointer(x, y) { pointer.x = x; pointer.y = y; },
    depthInfo() { return { under: camera.position.y < 0 ? 1 : 0, deep: clamp01(-camera.position.y / 30) }; },
    /** the colour of the water around the camera (page transitions start in it) */
    colour() { return st.mode === 'above' ? '#0e3a52' : `#${fog.color.getHexString()}`; },
  };
}
