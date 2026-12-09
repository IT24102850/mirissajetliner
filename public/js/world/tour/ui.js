import { THREE } from '../lib.js';
import { STOPS, DECKS, tp, stopById } from './stops.js';

/**
 * The tour's chrome, all plain DOM over the stage:
 *   HUD (deck level · stop n/20 · Explore · Deck plan · Index · Sound), hotspot pins with a
 *   glass popover and "Focus", the deck-plan minimap (SVG from the hull outline), the
 *   feature index drawer (ticks for visited stops), the "Loading the inside of the boat…"
 *   ring, keyboard (← → stops, E explore), the #tour-<stop> hash, and the ambient sound.
 * The markup lives in gallery.html (#tourHud, #tourPins, #tourMap, #tourIndex, #tourLoading).
 */
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export function createTourUI({ world, rig, hotspots, content, small, calm, onFocus, onExplore, isExplore }) {
  const H = hotspots.features;
  const html = document.documentElement;

  // ---------- HUD ----------
  const hud = $('#tourHud');
  const deckEl = $('[data-deck]', hud), stopNo = $('[data-stop-n]', hud), stopName = $('[data-stop-name]', hud);
  const titleOf = (s) => (content.stops.find((c) => c.id === s.id) || {}).title || s.id;

  // ---------- pins: an amber dot on every feature of the current stop ----------
  const pinLayer = $('#tourPins');
  const pop = $('#tourPop');
  const pins = [];
  const placeOf = (id) => (content.places || []).find((p) => p.id === id);
  function cardText(c) {
    if (c.place) { const pl = placeOf(c.place); if (pl && pl.confirmed) return { title: pl.title, body: pl.body }; return { title: (pl && pl.title) || c.place, body: '' }; }
    return { title: c.title, body: c.body || '' };
  }
  for (const s of content.stops) {
    for (const c of s.cards) {
      const at = c.at || (c.feature && H[c.feature] && H[c.feature].anchor);
      if (!at) continue;
      const { title, body } = cardText(c);
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'tour-pin'; b.hidden = true;
      b.setAttribute('aria-label', title);
      b.innerHTML = '<span></span>';
      pinLayer.appendChild(b);
      const pin = { el: b, stop: s.id, at, title, body, w: new THREE.Vector3(), on: false };
      b.addEventListener('click', (e) => { e.stopPropagation(); openPop(pin); });
      b.addEventListener('mouseenter', () => { if (matchMedia('(hover: hover)').matches) openPop(pin); });
      b.addEventListener('focus', () => openPop(pin));
      pins.push(pin);
    }
  }
  let popPin = null;
  function openPop(pin) {
    popPin = pin;
    pop.innerHTML = `<b>${esc(pin.title)}</b>${pin.body ? `<span>${esc(pin.body)}</span>` : ''}<button type="button" class="tour-pop__focus">Focus</button>`;
    pop.hidden = false;
    $('.tour-pop__focus', pop).addEventListener('click', () => { onFocus(pin.at); closePop(); });
  }
  function closePop() { pop.hidden = true; popPin = null; }
  document.addEventListener('click', (e) => { if (!pop.hidden && !pop.contains(e.target)) closePop(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closePop(); });

  // ---------- minimap: the deck plan ----------
  const map = $('#tourMap');
  const svg = $('svg', map);
  let deckTab = 'Main deck', outlinePath = '';
  const SX = 13, SZ = 13, OX = 10, OZ = 40;               // boat metres → svg units (bow points right)
  const mx = (x) => OX + (x + 0.4) * SX, mz = (z) => OZ + z * SZ;
  function drawMap() {
    const rooms = DECKS[deckTab].map(([f, stop]) => {
      const F = H[f]; if (!F || !F.center) return '';
      const [cx, , cz] = F.center, [sx, , sz] = F.size;
      const w = Math.max(10, sx * SX), h = Math.max(8, Math.min(sz, 4.6) * SZ);
      const s = stopById(stop);
      const label = (F.title || f).replace(/ \(.*\)$/, '');
      return `<g class="tour-map__room" data-go="${stop}" tabindex="0" role="button" aria-label="${esc(label)} — go to stop ${s ? s.n : ''}">
        <rect x="${(mx(cx) - w / 2).toFixed(1)}" y="${(mz(cz) - h / 2).toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="3"/>
        </g>`;
    }).join('');
    svg.innerHTML = `<path class="tour-map__hull" d="${outlinePath}"/>${rooms}
      <path class="tour-map__cone" d=""/><circle class="tour-map__me" r="4"/>`;
    svg.querySelectorAll('[data-go]').forEach((g) => {
      const go = () => goStop(g.dataset.go);
      g.addEventListener('click', go);
      g.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
    });
    map.querySelectorAll('[data-tab]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tab === deckTab)));
  }
  function setOutline(pts) {
    if (!pts) return;
    const top = pts.filter(([, h]) => h > 0.05);
    if (top.length < 3) return;
    outlinePath = `M${top.map(([x, h]) => `${mx(x).toFixed(1)} ${mz(-h).toFixed(1)}`).join(' L')} L${top.slice().reverse().map(([x, h]) => `${mx(x).toFixed(1)} ${mz(h).toFixed(1)}`).join(' L')} Z`;
    drawMap();
  }
  map.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => { deckTab = b.dataset.tab; manualTab = true; drawMap(); }));
  $('[data-map-toggle]', map)?.addEventListener('click', () => {
    const open = map.classList.toggle('is-collapsed');
    $('[data-map-toggle]', map).setAttribute('aria-expanded', String(!open));
  });
  let manualTab = false;
  if (small) { map.classList.add('is-collapsed'); $('[data-map-toggle]', map).setAttribute('aria-expanded', 'false'); }
  drawMap();

  // ---------- index drawer ----------
  const index = $('#tourIndex');
  const visited = new Set();
  function drawIndex() {
    const groups = {};
    for (const s of STOPS) (groups[s.deck] = groups[s.deck] || []).push(s);
    $('[data-list]', index).innerHTML = Object.entries(groups).map(([deck, list]) => `<li><p class="eyebrow">${esc(deck)}</p><ul>${list.map((s) =>
      `<li><button type="button" data-go="${s.id}" class="${visited.has(s.id) ? 'is-visited' : ''}"><span class="tour-index__tick" aria-hidden="true"></span><span class="tour-index__n">${String(s.n).padStart(2, '0')}</span>${esc(titleOf(s))}${visited.has(s.id) ? '<span class="sr-only"> (visited)</span>' : ''}</button></li>`).join('')}</ul></li>`).join('');
    index.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => { goStop(b.dataset.go); toggleIndex(false); }));
  }
  function toggleIndex(on) {
    const open = on ?? index.hidden;
    index.hidden = !open;
    $('[data-index-toggle]', hud).setAttribute('aria-expanded', String(open));
    if (open) { drawIndex(); index.querySelector('button')?.focus(); }
  }
  $('[data-index-toggle]', hud).addEventListener('click', () => toggleIndex());
  $('[data-index-close]', index).addEventListener('click', () => toggleIndex(false));

  // ---------- navigation ----------
  function goStop(id) {
    const s = stopById(id);
    if (!s) return;
    if (isExplore()) onExplore(false);
    world.goTo(tp(s.t), calm ? 0.01 : 1.8);
  }
  let curStop = null;
  addEventListener('keydown', (e) => {
    if (e.target.closest && e.target.closest('input, textarea, select, [contenteditable]')) return;
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (!curStop) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      const i = STOPS.indexOf(curStop) + (e.key === 'ArrowRight' ? 1 : -1);
      if (i >= 0 && i < STOPS.length) { e.preventDefault(); goStop(STOPS[i].id); }
    } else if (e.key === 'e' || e.key === 'E') { e.preventDefault(); onExplore(!isExplore()); }
  });
  $('[data-explore]', hud).addEventListener('click', () => onExplore(!isExplore()));

  // ---------- loading ring ----------
  const loading = $('#tourLoading');
  function setLoading(on, f = 0) {
    loading.hidden = !on;
    if (on) loading.style.setProperty('--f', f.toFixed(3));
  }

  // ---------- sound (off by default; built on first use) ----------
  let audio = null;
  const soundBtn = $('[data-sound]', hud);
  soundBtn.addEventListener('click', () => {
    if (!audio) audio = createAmbience();
    audio.on = !audio.on;
    audio.ctx.resume();
    soundBtn.setAttribute('aria-pressed', String(audio.on));
  });

  // ---------- per frame ----------
  const _p = new THREE.Vector3(), _f = new THREE.Vector3();
  const cam = world.stage.camera;
  let mapT = 0;
  // innerWidth/innerHeight force a style + layout flush when read after a style write — inside
  // the pin loop that was a full restyle per pin per frame. Read them on resize only.
  let VW = innerWidth, VH = innerHeight;
  addEventListener('resize', () => { VW = innerWidth; VH = innerHeight; });
  function update({ stop, t, past, dt }) {
    if (stop !== curStop) {
      curStop = stop;
      stopNo.textContent = `${String(stop.n).padStart(2, '0')} / ${STOPS.length}`;
      stopName.textContent = titleOf(stop);
      if (!past) history.replaceState(null, '', `#tour-${stop.id}`);
      if (!manualTab) { const d = stop.deck === 'Upper deck' ? 'Upper deck' : stop.deck === 'Below deck' || stop.deck === 'Underwater' ? 'Below deck' : 'Main deck'; if (d !== deckTab) { deckTab = d; drawMap(); } }
      closePop();
    }
    if (Math.abs(t - stop.t) < 0.02 && !visited.has(stop.id)) { visited.add(stop.id); if (!index.hidden) drawIndex(); }
    // deck level from where the camera really is
    const y = cam.position.y;
    const lvl = y < -0.4 ? 'Underwater' : t > 0.805 && t < 0.86 ? 'Below deck' : stop.deck === 'Below deck' ? 'Below deck' : y > 4.2 && t > 0.19 && t < 0.48 ? 'Upper deck' : y < 1.2 ? 'Waterline' : stop.deck;
    if (deckEl.textContent !== lvl) deckEl.textContent = lvl;
    hud.classList.toggle('is-past', past);
    html.classList.toggle('tour-past', past);
    // pins
    for (const pin of pins) {
      const on = !past && pin.stop === stop.id && Math.abs(t - stop.t) < 0.03 || isExplore() && pin.stop === stop.id;
      if (on) {
        rig.toWorld(pin.at, pin.w);
        _p.copy(pin.w).project(cam);
        const vis = _p.z < 1 && Math.abs(_p.x) < 1.05 && Math.abs(_p.y) < 1.05;
        pin.el.hidden = !vis;
        if (vis) pin.el.style.transform = `translate3d(${((_p.x * 0.5 + 0.5) * VW).toFixed(1)}px, ${((-_p.y * 0.5 + 0.5) * VH).toFixed(1)}px, 0)`;
        if (vis && popPin === pin) { pop.style.transform = `translate3d(${Math.min(VW - 280, (_p.x * 0.5 + 0.5) * VW + 16).toFixed(1)}px, ${((-_p.y * 0.5 + 0.5) * VH - 20).toFixed(1)}px, 0)`; }
      } else if (!pin.el.hidden) pin.el.hidden = true;
    }
    // minimap marker (10 Hz is plenty)
    mapT -= dt;
    if (mapT <= 0) {
      mapT = 0.1;
      const me = svg.querySelector('.tour-map__me'), cone = svg.querySelector('.tour-map__cone');
      if (me) {
        const inv = new THREE.Matrix4().copy(rig.matrix).invert();
        _p.copy(cam.position).applyMatrix4(inv);
        cam.getWorldDirection(_f); _f.transformDirection(inv);
        const x = mx(_p.x), z = mz(_p.z);
        me.setAttribute('cx', x.toFixed(1)); me.setAttribute('cy', z.toFixed(1));
        const a = Math.atan2(_f.z, _f.x), L = 26, w = 0.45;
        cone.setAttribute('d', `M${x.toFixed(1)} ${z.toFixed(1)} L${(x + Math.cos(a - w) * L).toFixed(1)} ${(z + Math.sin(a - w) * L).toFixed(1)} L${(x + Math.cos(a + w) * L).toFixed(1)} ${(z + Math.sin(a + w) * L).toFixed(1)} Z`);
      }
    }
    if (audio && audio.on) audio.mix({ t, y, inside: stop.onboard && t > 0.57 && t < 0.8, engine: t > 0.8 && t < 0.93 });
  }

  return { update, setOutline, setLoading, goStop, get stop() { return curStop; } };
}

/** Synthesised ambience: lapping water, a muffled interior, the engine hum, and underwater rumble. */
function createAmbience() {
  const ctx = new (window.AudioContext || window.webkitAudioContext)();
  const master = ctx.createGain(); master.gain.value = 0; master.connect(ctx.destination);
  const noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0); let last = 0;
  for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; }   // brown noise
  const noise = ctx.createBufferSource(); noise.buffer = noiseBuf; noise.loop = true;
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900;
  const lap = ctx.createGain(); lap.gain.value = 0.5;
  const lfo = ctx.createOscillator(); lfo.frequency.value = 0.23; const lfoG = ctx.createGain(); lfoG.gain.value = 0.25; lfo.connect(lfoG).connect(lap.gain);
  noise.connect(lp).connect(lap).connect(master);
  const hum = ctx.createGain(); hum.gain.value = 0; hum.connect(master);
  [43, 43.7, 86.3].forEach((f, i) => { const o = ctx.createOscillator(); o.type = i === 2 ? 'sine' : 'sawtooth'; o.frequency.value = f; const g = ctx.createGain(); g.gain.value = i === 2 ? 0.25 : 0.12; const f2 = ctx.createBiquadFilter(); f2.type = 'lowpass'; f2.frequency.value = 160; o.connect(f2).connect(g).connect(hum); o.start(); });
  noise.start(); lfo.start();
  const s = { ctx, on: false };
  s.mix = ({ y, inside, engine }) => {
    const now = ctx.currentTime;
    const under = y < 0;
    master.gain.setTargetAtTime(s.on ? 0.35 : 0, now, 0.3);
    lp.frequency.setTargetAtTime(under ? 260 : inside ? 420 : 900, now, 0.4);
    lap.gain.setTargetAtTime(under ? 0.9 : inside ? 0.25 : 0.5, now, 0.4);
    hum.gain.setTargetAtTime(engine ? 0.6 : 0, now, 0.5);
  };
  const off = () => master.gain.setTargetAtTime(0, ctx.currentTime, 0.2);
  Object.defineProperty(s, 'on', { get() { return s._on; }, set(v) { s._on = v; if (!v) off(); } });
  s._on = false;
  return s;
}
