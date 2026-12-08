import { THREE, GLTFLoader } from './lib.js';

// Approximate sizes (bytes) so the hairline moves by weight, not file count.
const SIZE = {
  '/models/jetliner.glb?v=59ft-2': 8.79e6,
  '/models/dolphin.glb': 2.22e6,
  '/models/humpback-whale.glb': 0.5e6,
  '/models/sperm-whale.glb': 0.53e6,
  '/models/blue-whale-web.glb': 2.72e6,
};

const loader = new GLTFLoader();
const cache = new Map();
const progress = new Map();
const listeners = new Set();

function emit() {
  let tot = 0, got = 0;
  for (const [url, v] of progress) { const s = SIZE[url] || 1e6; tot += s; got += s * v; }
  const f = tot ? got / tot : 1;
  listeners.forEach((fn) => fn(f));
}
export function onLoadProgress(fn) { listeners.add(fn); emit(); }

/** Memoised: every caller gets the same parsed glTF. */
export function loadGLB(url) {
  if (cache.has(url)) return cache.get(url);
  progress.set(url, 0);
  const pr = new Promise((resolve, reject) => {
    loader.load(url, (g) => { progress.set(url, 1); emit(); resolve(g); },
      (ev) => { if (ev.total) { progress.set(url, Math.min(0.99, ev.loaded / ev.total)); emit(); } },
      (e) => { progress.set(url, 1); emit(); reject(e); });
  });
  cache.set(url, pr);
  emit();
  return pr;
}

/**
 * The Jetliner (built by tools/glb/jetliner59.py: bow -X, waterline y = 0, real metres).
 * Returns a fitted clone: `length` m long, centred on x/z, waterline kept at y = 0.
 * Own material clones (callers tweak them per renderer); emissive lamps capped so
 * daylight bloom doesn't turn the deck lights into blobs.
 */
// The ?v= tag busts any browser/CDN copy of an older boat; bump it whenever the GLB is
// rebuilt, and keep index.html's <link rel="preload"> on the same URL so the fetch is reused.
export const JETLINER_URL = '/models/jetliner.glb?v=59ft-2';
export function fitJetliner(gltf, length = 15) {
  const model = gltf.scene.clone(true);
  const box = new THREE.Box3().setFromObject(model);
  const k = length / (box.max.x - box.min.x);
  model.scale.setScalar(k);
  model.position.set(-(box.min.x + box.max.x) / 2 * k, 0, -(box.min.z + box.max.z) / 2 * k);
  model.traverse((o) => {
    if (!o.isMesh) return;
    o.material = o.material.clone();
    if (o.material.emissiveIntensity > 1.2) o.material.emissiveIntensity = 1.2;
  });
  model.updateMatrixWorld(true);
  return model;
}
