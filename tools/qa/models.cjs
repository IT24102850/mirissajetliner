// Render each creature GLB on its own, lit the way the site lights them, and shoot it.
// Nothing is written into public/: the harness page is served by route interception, so
// /vendor and /models still come from the dev server.
//   PW_PATH=… node tools/qa/models.cjs [--out=tools/out/models] [--base=http://localhost:4173]
//   [--w=900 --h=520] [kind=/models/file.glb …]   (default: the cast in creatures.js)
const fs = require('fs');
const path = require('path');
const { chromium } = require(process.env.PW_PATH || 'playwright');
const args = process.argv.slice(2);
const opt = (k, d) => (args.find((a) => a.startsWith(`--${k}=`)) || '').split('=').slice(1).join('=') || d;
const base = opt('base', 'http://localhost:4173');
const out = opt('out', 'tools/out/models');
const W = +opt('w', 900), H = +opt('h', 520);
const pairs = args.filter((a) => !a.startsWith('--')).map((a) => a.split('='));
const MODELS = pairs.length ? Object.fromEntries(pairs) : {
  blue: '/models/blue-whale-web.glb',
  humpback: '/models/humpback-whale.glb',
  sperm: '/models/sperm-whale.glb',
  bryde: '/models/whale.glb',
  dolphin: '/models/dolphin.glb',
};
fs.mkdirSync(out, { recursive: true });

const page_html = `<!doctype html><html><head><meta charset="utf-8">
<style>html,body{margin:0;background:#0b2f44;overflow:hidden}canvas{display:block}</style>
<script type="importmap">{"imports":{"three":"/vendor/three@0.160.0/build/three.module.min.js","three/addons/":"/vendor/three@0.160.0/addons/"}}</script>
</head><body><script type="module">
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(2); renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.15;
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color('#0b2f44');
scene.fog = new THREE.FogExp2('#0b2f44', 0.0025);
// the site's underwater key light: sun from above-behind, cool fill, warm rim
const sun = new THREE.DirectionalLight('#dff3ff', 2.6); sun.position.set(0.4, 1, 0.35); scene.add(sun);
scene.add(new THREE.HemisphereLight('#bfe9ff', '#06283a', 1.1));
const rim = new THREE.DirectionalLight('#9fd8ff', 1.1); rim.position.set(-1, 0.2, -0.8); scene.add(rim);
const gradient = new THREE.Scene();
gradient.add(new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), new THREE.ShaderMaterial({ side: THREE.BackSide,
  vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
  fragmentShader: 'varying vec3 vD; void main(){ float y = vD.y; vec3 c = mix(vec3(0.02,0.08,0.12), vec3(0.5,0.85,1.0), smoothstep(-0.6, 0.9, y)); gl_FragColor = vec4(c,1.0); }' })));
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(gradient, 0.03).texture; pmrem.dispose();
const camera = new THREE.PerspectiveCamera(38, innerWidth / innerHeight, 0.1, 5000);
window.shoot = async (url, lengthM) => {
  [...scene.children].filter((o) => o.userData.model).forEach((o) => scene.remove(o));
  const gltf = await new GLTFLoader().loadAsync(url);
  const model = gltf.scene; model.userData.model = true;
  // the same normalisation Body.fill() does: size from the skeleton (several of these
  // GLBs carry a stray plane that would wreck a mesh-only box), length along z
  model.updateMatrixWorld(true);
  const v = new THREE.Vector3();
  const box = new THREE.Box3(); let bones = 0;
  model.traverse((n) => { if (n.isBone) { box.expandByPoint(n.getWorldPosition(v)); bones++; } });
  if (bones < 2) box.setFromObject(model);
  const size = box.getSize(new THREE.Vector3());
  const k = lengthM / Math.max(1e-4, size.z);
  model.scale.multiplyScalar(k);
  model.position.copy(box.getCenter(new THREE.Vector3())).multiplyScalar(-k);
  model.rotation.y = -0.55;   // three-quarter view
  const r = lengthM * 0.78;
  camera.position.set(r * 0.9, r * 0.33, r * 1.35); camera.lookAt(0, 0, 0);
  const wrap = new THREE.Group(); wrap.add(model); scene.add(wrap); wrap.userData.model = true;
  if (gltf.animations.length) {
    const mixer = new THREE.AnimationMixer(model);
    mixer.clipAction(gltf.animations[0]).play();
    mixer.update(gltf.animations[0].duration * 0.3);
  }
  renderer.render(scene, camera);
  let tris = 0;
  model.traverse((o) => { if (o.geometry) tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3; });
  return { tris: Math.round(tris), anims: gltf.animations.map((a) => a.name) };
};
window.ready = true;
</script></body></html>`;

const LENGTH = { blue: 24, humpback: 14, sperm: 13, bryde: 12, dolphin: 2.6, orca: 7, turtle: 1.1 };

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  await page.route('**/_model-harness.html', (r) => r.fulfill({ body: page_html, contentType: 'text/html' }));
  page.on('pageerror', (e) => console.log('  pageerror:', e.message));
  await page.goto(base + '/_model-harness.html', { waitUntil: 'load' });
  await page.waitForFunction(() => window.ready, null, { timeout: 20000 });
  for (const [kind, url] of Object.entries(MODELS)) {
    const info = await page.evaluate(([u, l]) => window.shoot(u, l), [url, LENGTH[kind] || 10]).catch((e) => ({ err: e.message }));
    if (info.err) { console.log(`FAIL ${kind.padEnd(10)} ${url} — ${info.err}`); continue; }
    const file = path.join(out, `${kind}.png`);
    await page.screenshot({ path: file });
    console.log(`ok   ${kind.padEnd(10)} ${String(info.tris).padStart(7)} tris  ${url}`);
  }
  await browser.close();
})();
