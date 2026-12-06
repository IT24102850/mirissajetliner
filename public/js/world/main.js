import { SCENES, sceneAt } from './camera-path.js';
import { applyConditions } from './conditions.js';

/**
 * Boot. One number drives everything: `progress` (0..1), the scroll position
 * over the 1000vh body, smoothed by ScrollTrigger's scrub (the film-camera
 * trail). The camera samples its path from it; the CSS3D cards fade by their
 * distance to that camera; animals, water and light run on their own clock.
 *
 * Debug pin: ?p=0.35 locks the journey there (?voyage= still works).
 */
const root = document.documentElement;
const world = root.classList.contains('mode-world');
const q = new URLSearchParams(location.search);
const pinRaw = q.get('p') ?? q.get('voyage');
const pinned = pinRaw !== null && pinRaw !== '' && Number.isFinite(+pinRaw) ? Math.min(1, Math.max(0, +pinRaw)) : null;
const small = matchMedia('(max-width: 759px)').matches;
const calm = root.classList.contains('motion-calm');   // prefers-reduced-motion: keep 3D, tame the motion

window.__world = { ready: false, loaded: false, p: 0 };

// ---------- menu sheet (both modes) ----------
const sheet = document.getElementById('menuSheet');
const openBtn = document.getElementById('menuOpen');
const closeBtn = document.getElementById('menuClose');
function setMenu(open) {
  sheet.hidden = !open;
  openBtn.setAttribute('aria-expanded', String(open));
  if (open) closeBtn.focus(); else openBtn.focus();
}
openBtn.addEventListener('click', () => setMenu(true));
closeBtn.addEventListener('click', () => setMenu(false));
sheet.addEventListener('keydown', (e) => { if (e.key === 'Escape') setMenu(false); });
sheet.addEventListener('click', (e) => { if (e.target.closest('a')) setMenu(false); });

applyConditions(document);

if (world) boot().catch((e) => {
  console.error('[world] falling back to the static page', e);
  root.classList.replace('mode-world', 'mode-static');
});

async function boot() {
  const canvas = document.getElementById('oceanCanvas');
  const loadBar = document.getElementById('loadBar');
  const anchors = [...document.querySelectorAll('[data-anchor]')];

  const [{ createStage }, { createCards }, { createFleetViewer }, { onLoadProgress }] = await Promise.all([
    import('./stage.js'), import('./cards3d.js'), import('./fleet-viewer.js'), import('./assets.js'),
  ]);

  const state = { p: pinned ?? 0, target: pinned ?? 0 };
  const scrollLen = () => Math.max(1, document.documentElement.scrollHeight - innerHeight);
  const pToY = (p) => p * scrollLen();

  // ---------- the world ----------
  const stage = createStage(canvas, { small, onFirstFrame: () => { root.classList.add('is-rendering'); window.__world.ready = true; } });
  const cards = createCards({ layer: document.getElementById('cssLayer'), camera: stage.camera, small, scene: stage.scene });
  stage.setupOcclusion(document.getElementById('occludeCanvas'), cards.occluders);
  cards.layout();
  addEventListener('resize', () => requestAnimationFrame(() => { stage.resize(); cards.layout(); }));
  onLoadProgress((f) => { loadBar.style.setProperty('--load', f.toFixed(3)); if (f >= 0.999) loadBar.classList.add('is-done'); });
  stage.allLoaded.then(() => { window.__world.loaded = true; });
  const fleetCard = document.getElementById('fleetCard');
  const fleet = createFleetViewer(document.getElementById('fleetCanvas'), fleetCard, { small });

  // ---------- scroll → progress ----------
  const gsap = window.gsap, ST = window.ScrollTrigger, LenisCtor = window.Lenis;
  let lenis = null;
  if (pinned !== null) {
    requestAnimationFrame(() => scrollTo(0, pToY(pinned)));
  } else if (gsap && ST) {
    gsap.registerPlugin(ST);
    if (LenisCtor) {
      lenis = new LenisCtor({ lerp: 0.085, smoothWheel: true, syncTouch: false });   // native touch on phones
      lenis.on('scroll', ST.update);
      gsap.ticker.add((t) => lenis.raf(t * 1000));
      gsap.ticker.lagSmoothing(0);
    }
    gsap.to(state, { p: 1, ease: 'none', scrollTrigger: { trigger: document.body, start: 'top top', end: 'bottom bottom', scrub: calm ? 0.4 : 1.5, invalidateOnRefresh: true } });
  } else {
    const read = () => { state.target = Math.min(1, Math.max(0, scrollY / scrollLen())); };
    addEventListener('scroll', read, { passive: true });
    read(); state.p = state.target; state.manual = true;
  }

  function goTo(p, duration = 2.4) {
    const y = pToY(p);
    if (lenis) lenis.scrollTo(y, { duration, easing: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2) });
    else scrollTo({ top: y, behavior: 'smooth' });
  }
  anchors.forEach((a) => a.addEventListener('click', (e) => {
    const s = SCENES.find((x) => x.id === a.dataset.anchor);
    if (!s) return;
    e.preventDefault();
    goTo(s.go);
    history.replaceState(null, '', `#${s.id}`);
  }));
  const hashScene = SCENES.find((s) => `#${s.id}` === location.hash);
  if (hashScene && pinned === null) requestAnimationFrame(() => scrollTo(0, pToY(hashScene.go)));
  document.querySelector('.skip-link')?.addEventListener('click', (e) => { e.preventDefault(); goTo(SCENES[1].go, 1.2); });

  // Tab onto a card that isn't in view → fly the camera to it
  document.getElementById('cssLayer').addEventListener('focusin', (e) => {
    const card = e.target.closest('[data-at]');
    if (!card || +card.style.opacity > 0.6) return;
    const at = cards.anchorOf(card);
    if (at === null) return;
    if (lenis) lenis.scrollTo(pToY(at), { immediate: true }); else scrollTo(0, pToY(at));
  });

  // ---------- pointer parallax ----------
  if (!calm && matchMedia('(hover: hover) and (pointer: fine)').matches) {
    addEventListener('pointermove', (e) => stage.setPointer((e.clientX / innerWidth) * 2 - 1, -((e.clientY / innerHeight) * 2 - 1)), { passive: true });
  }

  // ---------- nav highlight ----------
  let lastScene = '';
  function chrome(p) {
    const sc = sceneAt(p);
    if (sc.id === lastScene) return;
    lastScene = sc.id;
    anchors.forEach((a) => {
      const on = a.dataset.anchor === sc.id;
      a.classList.toggle('is-active', on);
      if (on) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current');
    });
  }

  // ---------- loop ----------
  let last = performance.now(), time = 0, running = true;
  document.addEventListener('visibilitychange', () => { running = !document.hidden; if (running) { last = performance.now(); requestAnimationFrame(frame); } });
  function frame(now) {
    if (!running) return;
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now; time += dt;
    if (pinned !== null) state.p = pinned;
    else if (state.manual) state.p += (state.target - state.p) * (1 - Math.exp(-dt * 4));
    const p = state.p;
    window.__world.p = p;
    chrome(p);
    stage.render(p, dt, time);           // camera + ocean + animals
    cards.update(p, dt, time);           // CSS3D cards with the same camera
    stage.setFocus(cards.focus);
    stage.renderOcclusion(cards.anyVisible());
    fleet.update(time, p > 0.34 && p < 0.55);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
