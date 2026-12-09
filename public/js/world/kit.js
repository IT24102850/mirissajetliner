import { createPath, createScenes } from './camera-path.js';

/**
 * The world kit: one call turns a page config into a running 3D journey.
 *
 *   createWorld({
 *     keys, scenes,                 // camera flight + scene windows (see camera-path.js)
 *     env, cast, load,              // environment preset, creatures, GLB load order
 *     above, below, look,           // sky/ocean props, underwater props, per-frame look hook
 *     cards: { root, chips, iso },  // CSS3D card options (see cards3d.js)
 *     scroll: { scrub, mode },      // mode 'journey' (whole page drives p) | 'intro' (first introVh only)
 *     fps,                          // cap (Template B backgrounds run at 30)
 *     pauseOnInput,                 // stop rendering while a form field (or an embedded iframe) has focus
 *     drift,                        // slow camera sway in world units (Template B backgrounds)
 *     cam(p, pos, look, dt, time),  // page camera hook (see stage.js): { fov, parallax, manual }
 *     onFrame(p, dt, time),         // page hook after the cards update
 *   }) → { stage, cards, path, scenes, goTo, get progress() }
 *
 * One number drives everything: progress (0..1), smoothed by ScrollTrigger's
 * scrub. Animals, water and light run on their own clock.
 *
 * URL switches: ?p=0.35 pins the journey; ?tour[=seconds] autoplays it once
 * (QA recordings); ?debug exposes window.__stage.
 */
const root = document.documentElement;
const q = new URLSearchParams(location.search);

export function worldFlags() {
  const pinRaw = q.get('p') ?? q.get('voyage');
  return {
    small: matchMedia('(max-width: 759px), (max-height: 500px) and (pointer: coarse)').matches,
    calm: root.classList.contains('motion-calm'),
    saveData: !!(navigator.connection && navigator.connection.saveData),
    pinned: pinRaw !== null && pinRaw !== '' && Number.isFinite(+pinRaw) ? Math.min(1, Math.max(0, +pinRaw)) : null,
    tour: q.has('tour') ? (+q.get('tour') || 36) : 0,
  };
}

export async function createWorld(cfg) {
  const flags = worldFlags();
  const { small, calm, saveData, pinned, tour } = flags;
  const $ = (s) => (typeof s === 'string' ? document.querySelector(s) : s);
  const canvas = $(cfg.canvas || '#oceanCanvas');
  const cssLayer = $(cfg.cssLayer || '#cssLayer');
  const occCanvas = $(cfg.occlude || '#occludeCanvas');
  const loadBar = document.getElementById('loadBar');
  const anchors = [...document.querySelectorAll('[data-anchor]')];
  const scrollMode = cfg.scroll?.mode || 'journey';

  window.__world = { ready: false, loaded: false, p: 0, tier: 0, tourDone: false, leaving: false };

  const [{ createStage }, { createCards }, { onLoadProgress }] = await Promise.all([
    import('./stage.js'), import('./cards3d.js'), import('./assets.js'),
  ]);

  const path = createPath(cfg.keys, { roll: !calm });
  const scenes = createScenes(cfg.scenes || [{ id: 'top', from: 0, to: 1.01, go: 0 }]);
  const state = { p: pinned ?? 0, target: pinned ?? 0 };

  // ---------- scroll geometry ----------
  // journey: the whole document drives 0..1. intro: only the first `introVh` (the pinned intro flight).
  const introLen = () => ((cfg.scroll?.introVh ?? 120) / 100) * innerHeight;
  const scrollLen = () => (scrollMode === 'intro' ? introLen() : Math.max(1, document.documentElement.scrollHeight - innerHeight));
  const pToY = (p) => p * scrollLen();

  // ---------- the world ----------
  const stage = createStage(canvas, {
    small, path, env: cfg.env, cast: cfg.cast, load: cfg.load, above: cfg.above, below: cfg.below, look: cfg.look, cam: cfg.cam,
    // phones start without bloom and with half the particles (desktop reaches that tier only when it's slow)
    timeScale: calm ? 0.6 : 1, minTier: saveData ? 3 : small ? 2 : 0, drift: (cfg.drift || 0) * (calm ? 0.5 : 1),
    onFirstFrame: () => { root.classList.add('is-rendering'); window.__world.ready = true; },
  });
  const cards = cssLayer
    ? createCards({ layer: cssLayer, camera: stage.camera, small, scene: stage.scene, path, ...(cfg.cards || {}) })
    : null;
  // Animals drawn over the cards need a second GL context and a third render of the scene per
  // frame. Phones show one screen-fixed card at a time, so they skip it (and drop the canvas layer).
  if (cards && occCanvas && !small) stage.setupOcclusion(occCanvas, cards.occluders);
  else if (occCanvas) occCanvas.remove();
  cards?.layout();
  addEventListener('resize', () => requestAnimationFrame(() => { stage.resize(); cards?.layout(); }));
  if (loadBar) onLoadProgress((f) => { loadBar.style.setProperty('--load', f.toFixed(3)); if (f >= 0.999) loadBar.classList.add('is-done'); });
  stage.allLoaded.then(() => { window.__world.loaded = true; });

  // ---------- scroll → progress ----------
  const gsap = window.gsap, ST = window.ScrollTrigger, LenisCtor = window.Lenis;
  let lenis = null;
  if (pinned !== null) {
    requestAnimationFrame(() => scrollTo(0, pToY(pinned)));
  } else if (tour) {
    state.manual = false;
  } else if (gsap && ST) {
    gsap.registerPlugin(ST);
    if (LenisCtor && scrollMode === 'journey') {
      lenis = new LenisCtor({ lerp: 0.085, smoothWheel: true, syncTouch: false });   // native touch on phones
      lenis.on('scroll', ST.update);
      gsap.ticker.add((t) => lenis.raf(t * 1000));
      gsap.ticker.lagSmoothing(0);
    }
    const trigger = scrollMode === 'intro'
      ? { trigger: document.body, start: 'top top', end: () => `+=${introLen()}`, scrub: calm ? 0.4 : (cfg.scroll?.scrub ?? 1.5), invalidateOnRefresh: true }
      : { trigger: document.body, start: 'top top', end: 'bottom bottom', scrub: calm ? 0.4 : (cfg.scroll?.scrub ?? 1.5), invalidateOnRefresh: true };
    gsap.to(state, { p: 1, ease: 'none', scrollTrigger: trigger });
  } else {
    const read = () => { state.target = Math.min(1, Math.max(0, scrollY / scrollLen())); };
    addEventListener('scroll', read, { passive: true });
    read(); state.p = state.target; state.manual = true;
  }

  function goTo(p, duration = 2.4) {
    const y = pToY(p);
    if (lenis) lenis.scrollTo(y, { duration, easing: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2) });
    else scrollTo({ top: y, behavior: calm ? 'auto' : 'smooth' });
  }
  anchors.forEach((a) => a.addEventListener('click', (e) => {
    const s = scenes.byId(a.dataset.anchor);
    if (!s) return;
    e.preventDefault();
    goTo(s.go);
    history.replaceState(null, '', `#${s.id}`);
  }));
  const hashScene = scenes.list.find((s) => `#${s.id}` === location.hash);
  if (hashScene && pinned === null && !tour) requestAnimationFrame(() => scrollTo(0, pToY(hashScene.go)));
  document.querySelector('.skip-link[data-skip-scene]')?.addEventListener('click', (e) => {
    const s = scenes.byId(e.currentTarget.dataset.skipScene);
    if (!s) return;
    e.preventDefault(); goTo(s.go, 1.2);
  });

  // Tab onto a card that isn't in view → fly the camera to it
  cssLayer?.addEventListener('focusin', (e) => {
    const card = e.target.closest('[data-at]');
    if (!card || +card.style.opacity > 0.6) return;
    const at = cards.anchorOf(card);
    if (at === null) return;
    if (lenis) lenis.scrollTo(pToY(at), { immediate: true }); else scrollTo(0, pToY(at));
  });

  // ---------- pointer parallax (not in calm mode) ----------
  if (!calm && matchMedia('(hover: hover) and (pointer: fine)').matches) {
    addEventListener('pointermove', (e) => stage.setPointer((e.clientX / innerWidth) * 2 - 1, -((e.clientY / innerHeight) * 2 - 1)), { passive: true });
  }

  // ---------- nav highlight ----------
  let lastScene = '';
  function chrome(p) {
    const sc = scenes.at(p);
    if (sc.id === lastScene) return;
    lastScene = sc.id;
    anchors.forEach((a) => {
      const on = a.dataset.anchor === sc.id;
      a.classList.toggle('is-active', on);
      if (on) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current');
    });
    document.dispatchEvent(new CustomEvent('world:scene', { detail: sc }));
  }

  // ---------- pause: hidden tab, or (Template B) a focused form field ----------
  let running = true, inputPaused = false;
  if (cfg.pauseOnInput) {
    const isField = (el) => el && el.matches && el.matches('input, select, textarea, [contenteditable="true"]');
    document.addEventListener('focusin', (e) => { inputPaused = isField(e.target); });
    document.addEventListener('focusout', () => { setTimeout(() => { inputPaused = isField(document.activeElement); if (!inputPaused) kick(); }, 0); });
    // typing inside an embedded form (e.g. the booking iframe) blurs this window with the iframe active
    addEventListener('blur', () => { setTimeout(() => { if (document.activeElement && document.activeElement.tagName === 'IFRAME') inputPaused = true; }, 0); });
    addEventListener('focus', () => { if (inputPaused && !isField(document.activeElement)) { inputPaused = false; kick(); } });
  }

  // ---------- loop ----------
  let last = performance.now(), time = 0, lastDraw = 0, tourT = 0, frameNo = 0;
  // phones on 120 Hz screens: draw every other refresh (60 fps). Rendering the sea at 120 doubles
  // the GPU load and the phone heats up and throttles within a minute — lag that builds as you scroll.
  // 90 Hz screens (11.1 ms) still draw every frame.
  const minFrame = cfg.fps ? 1000 / cfg.fps - 2 : small ? 10 : 0;
  function kick() { last = performance.now(); requestAnimationFrame(frame); }
  document.addEventListener('visibilitychange', () => { running = !document.hidden; if (running) kick(); });
  function frame(now) {
    if (!running || inputPaused || window.__world.leaving) return;
    if (minFrame && now - lastDraw < minFrame) { requestAnimationFrame(frame); return; }
    lastDraw = now;
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now; time += dt;
    if (pinned !== null) state.p = pinned;
    else if (tour) {
      if (window.__world.loaded) tourT += dt;
      const k = Math.min(1, tourT / tour);
      state.p = k;
      if (k >= 1 && !window.__world.tourDone) window.__world.tourDone = true;
    } else if (state.manual) state.p += (state.target - state.p) * (1 - Math.exp(-dt * 4));
    const p = state.p;
    window.__world.p = p;
    window.__world.tier = stage.quality.tier;
    window.__world.frames = ++frameNo;
    if ((frameNo % 20) === 0) window.__world.colour = stage.colour();
    chrome(p);
    stage.render(p, dt, time);           // camera + ocean + animals
    if (cards) {
      cards.update(p, dt, time);         // CSS3D cards with the same camera
      stage.setFocus(cards.focus);
      stage.renderOcclusion(cards.anyVisible());
    }
    cfg.onFrame?.(p, dt, time);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  return { stage, cards, path, scenes, goTo, flags, pToY, get lenis() { return lenis; }, get progress() { return state.p; } };
}
