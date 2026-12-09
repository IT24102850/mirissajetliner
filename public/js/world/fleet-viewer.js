import { THREE } from './lib.js';
import { loadGLB, fitJetliner, JETLINER_URL } from './assets.js';

/**
 * "Meet the Jetliner": a small, separate WebGL view inside the Fleet card.
 * It has to be its own canvas — drawing into the main canvas would put the
 * boat *behind* the card's frosted glass. It only renders while the card is
 * on screen, so the second context costs nothing the rest of the time.
 */
export function createFleetViewer(canvas, card, { small }) {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  } catch (e) { return { update() {} }; }
  renderer.debug.checkShaderErrors = false;
  renderer.setPixelRatio(Math.min(devicePixelRatio, small ? 1.5 : 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 2, 0.1, 200);
  camera.position.set(0, 5.5, 21);
  camera.lookAt(0, 1.4, 0);
  scene.add(new THREE.HemisphereLight('#cdeeff', '#0b2a3d', 1.6));
  const key = new THREE.DirectionalLight('#ffe2bf', 2.6); key.position.set(-12, 16, 10); scene.add(key);
  const rim = new THREE.DirectionalLight('#7dd3fc', 1.8); rim.position.set(10, 6, -14); scene.add(rim);

  // a soft contact disc so the boat sits on something
  const disc = new THREE.Mesh(new THREE.CircleGeometry(11, 48).rotateX(-Math.PI / 2),
    new THREE.ShaderMaterial({ transparent: true, depthWrite: false,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
      fragmentShader: 'varying vec2 vUv; void main(){ float r = length(vUv - 0.5) * 2.0; float a = smoothstep(1.0, 0.2, r); gl_FragColor = vec4(vec3(0.49,0.83,0.99) * 0.35, a * 0.35); float ring = smoothstep(0.03, 0.0, abs(r - 0.82)); gl_FragColor += vec4(0.96,0.62,0.04, ring * 0.7); }' }));
  disc.position.y = -0.95;
  scene.add(disc);

  const turn = new THREE.Group();
  scene.add(turn);
  let ready = false;
  loadGLB(JETLINER_URL).then((gltf) => {
    const model = fitJetliner(gltf, 15);
    // sit the keel on the contact disc
    model.position.y = -0.95 - new THREE.Box3().setFromObject(model).min.y;
    // link the boat's programs off the main thread before the first draw (a sync compile
    // here stalled the scroll ~0.7 s on phones the moment the Fleet card arrived)
    return Promise.race([renderer.compileAsync(model, camera, scene).catch(() => {}), new Promise((r) => setTimeout(r, 4000))])
      .then(() => { turn.add(model); ready = true; card.classList.add('has-3d'); });
  }).catch(() => {});

  let w = 0, h = 0, n = 0;
  return {
    update(time, active) {
      if (!active || !ready) return;
      if (small && (n++ & 1)) return;   // phones: a slowly turning boat reads the same at 30 fps
      const cw = canvas.clientWidth, ch = canvas.clientHeight;
      if (cw !== w || ch !== h) { w = cw; h = ch; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
      turn.rotation.y = time * 0.25;
      turn.position.y = Math.sin(time * 1.1) * 0.08;
      renderer.render(scene, camera);
    },
  };
}
