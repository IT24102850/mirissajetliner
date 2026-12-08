import { GLTFLoader } from './lib.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

/** The vessel on every page: the 59 ft model's exterior build (tools/boat/build.mjs, meshopt). */
export const BOAT_URL = '/models/web/jetliner-59ft-exterior.glb';
/** The full build, interior included: the gallery tour only. */
export const BOAT_FULL_URL = '/models/web/jetliner-59ft.glb';

// Approximate sizes (bytes) so the hairline moves by weight, not file count.
const SIZE = {
  '/models/web/jetliner-59ft-exterior.glb': 0.84e6,
  '/models/web/jetliner-59ft.glb': 2.29e6,
  '/models/dolphin.glb': 2.22e6,
  '/models/humpback-whale.glb': 0.5e6,
  '/models/sperm-whale.glb': 0.53e6,
  '/models/blue-whale-web.glb': 2.72e6,
};

const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);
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
