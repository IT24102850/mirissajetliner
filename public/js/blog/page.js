/**
 * /blog — the document layer: everything that works without WebGL.
 * Nav, hero parallax, chapter dashes, card entrance + tilt, carousels, "Our Commitment",
 * read-more drawer, search, deep links. The 3D layers (js/blog/ocean.js) hook in through
 * window.__blog and the `blog:*` events.
 */
const root = document.documentElement;
const calm = root.classList.contains('motion-calm');
const finePointer = matchMedia('(hover: hover) and (pointer: fine)').matches;
const phone = matchMedia('(max-width: 759px), (max-height: 500px) and (pointer: coarse)').matches;
const deblur = !calm && !phone;   // the de-blur entrance re-rasters each card per frame: desktop only
const gsap = window.gsap, ST = window.ScrollTrigger;
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const navH = () => parseFloat(getComputedStyle(root).getPropertyValue('--nav-h')) || 66;

// ---------- smooth scroll ----------
let lenis = null;
if (window.Lenis && !calm) {
  lenis = new window.Lenis({ lerp: 0.08, smoothWheel: true, syncTouch: false });
  if (gsap && ST) {
    lenis.on('scroll', ST.update);
    gsap.ticker.add((t) => lenis.raf(t * 1000));
    gsap.ticker.lagSmoothing(0);
  } else {
    const raf = (t) => { lenis.raf(t); requestAnimationFrame(raf); };
    requestAnimationFrame(raf);
  }
}
function scrollToEl(el, { offset = 24, immediate = false } = {}) {
  if (!el) return;
  const r = el.getBoundingClientRect();
  // centre short targets, top-align tall ones
  const room = innerHeight - navH();
  const y = scrollY + r.top - navH() - (r.height < room - offset * 2 ? (room - r.height) / 2 : offset);
  if (lenis) lenis.scrollTo(Math.max(0, y), { immediate, duration: 1.4 });
  else scrollTo({ top: Math.max(0, y), behavior: immediate || calm ? 'auto' : 'smooth' });
}
function flash(card) {
  if (!card) return;
  card.classList.add('is-found');
  setTimeout(() => card.classList.remove('is-found'), 2200);
}

// ---------- nav + sheet ----------
const nav = $('#siteNav');
const sheet = $('#menuSheet'), sheetOpen = $('#menuOpen'), sheetClose = $('#menuClose');
function setSheet(open) {
  sheet.hidden = !open;
  sheetOpen.setAttribute('aria-expanded', String(open));
  document.body.classList.toggle('menu-open', open);
  (open ? sheetClose : sheetOpen).focus();
}
sheetOpen.addEventListener('click', () => setSheet(true));
sheetClose.addEventListener('click', () => setSheet(false));
sheet.addEventListener('keydown', (e) => { if (e.key === 'Escape') setSheet(false); });
sheet.addEventListener('click', (e) => { if (e.target.closest('a')) setSheet(false); });

// ---------- scroll-driven bits: nav glass, depth, hero parallax, chapter dashes ----------
const heroInner = $('#heroInner');
const chapters = $('#chapters');
const dashes = $$('a', chapters);
const chapterTargets = [$('#species'), $('#responsible-whale-watching'), $('.row--final')];
const footer = $('.bfoot');
let ticking = false;
// --depth lives on the CSS ocean layer, its only reader: set on <html> it was inherited by every
// element, so each scroll frame restyled the whole page (~30 ms a frame on a mid-range phone).
const oceanCss = $('.ocean-css') || root;
function onScroll() {
  ticking = false;
  // all layout reads first, then the writes — a read after a write forces a synchronous restyle
  const y = scrollY, vh = innerHeight;
  const max = Math.max(1, root.scrollHeight - vh);
  const footTop = footer.getBoundingClientRect().top;
  let on = 0;
  chapterTargets.forEach((t, i) => { if (t && t.getBoundingClientRect().top < vh * 0.55) on = i; });

  oceanCss.style.setProperty('--depth', (y / max).toFixed(4));
  nav.classList.toggle('is-stuck', y > 10);

  // hero title drifts up at half speed and fades; the dashes ride with it, then dock
  const k = Math.min(1, y / (vh * 0.55));
  if (!calm) heroInner.style.transform = `translate3d(0, ${(y * 0.5).toFixed(1)}px, 0)`;
  heroInner.style.opacity = String(1 - k);
  const docked = y > vh * 0.42;
  chapters.classList.toggle('is-docked', docked);
  chapters.classList.toggle('is-hidden', (y > vh * 0.22 && !docked) || footTop < vh - 40);
  chapters.style.transform = docked || calm ? 'translateX(-50%)' : `translate3d(-50%, ${(y * 0.5).toFixed(1)}px, 0)`;

  dashes.forEach((d, i) => {
    if (d.classList.toggle('is-on', i === on)) { if (d.getAttribute('aria-current') !== 'step') d.setAttribute('aria-current', 'step'); }
    else if (d.hasAttribute('aria-current')) d.removeAttribute('aria-current');
  });
}
addEventListener('scroll', () => { if (!ticking) { ticking = true; requestAnimationFrame(onScroll); } }, { passive: true });
addEventListener('resize', onScroll);
onScroll();

// in-page links go through the smooth scroller
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href^="#"]');
  if (!a) return;
  const t = document.getElementById(a.getAttribute('href').slice(1));
  if (!t) return;
  e.preventDefault();
  scrollToEl(t);
  if (a.hasAttribute('data-goto')) setTimeout(() => flash(t), 700);
  history.replaceState(null, '', a.getAttribute('href'));
});

// ---------- card entrance (opacity, rise, scale, de-blur; 90 ms apart) ----------
const rows = $$('.log .row');
if (gsap && ST) {
  gsap.registerPlugin(ST);
  rows.forEach((row) => {
    const cards = $$('.card', row);
    gsap.set(cards, { opacity: 0, y: 40, scale: 0.96, filter: deblur ? 'blur(6px)' : 'none' });
    cards.forEach((c) => c.classList.add('is-in'));
    gsap.to(cards, {
      opacity: 1, y: 0, scale: 1, filter: deblur ? 'blur(0px)' : 'none',
      duration: calm ? 0.4 : 0.85, ease: 'power3.out', stagger: 0.09,
      scrollTrigger: { trigger: row, start: 'top 88%', toggleActions: 'play none none reverse' },
      // a filtered card can't backdrop-blur what's behind it: drop the filter once it's in
      onComplete: () => gsap.set(cards, { clearProps: 'filter' }),
    });
  });
} else {
  $$('.log .card').forEach((c) => c.classList.add('is-in'));
}
root.classList.add('blog-ready');

// ---------- mouse tilt (≤ 5°) ----------
if (finePointer && !calm) {
  $$('.log .card').forEach((card) => {
    card.setAttribute('data-tilt', '');
    card.addEventListener('pointermove', (e) => {
      const r = card.getBoundingClientRect();
      const nx = ((e.clientX - r.left) / r.width) * 2 - 1, ny = ((e.clientY - r.top) / r.height) * 2 - 1;
      const m = Math.hypot(nx, ny) || 1;
      card.classList.add('is-tilting');
      card.style.setProperty('--tx', (-ny / m).toFixed(3));
      card.style.setProperty('--ty', (nx / m).toFixed(3));
      card.style.setProperty('--ta', `${Math.min(5, 5 * Math.hypot(nx, ny) / Math.SQRT2 * 1.4).toFixed(2)}deg`);
    });
    card.addEventListener('pointerleave', () => { card.classList.remove('is-tilting'); card.style.setProperty('--ta', '0deg'); });
  });
}

// ---------- carousels (swipe rows on phones; on desktop the arrows step between rows) ----------
const rowList = $$('.log .row');
function stepRow(row, dir) {
  const i = rowList.indexOf(row);
  const t = rowList[Math.min(rowList.length - 1, Math.max(0, i + dir))];
  scrollToEl(t);
}
$$('[data-carousel]').forEach((row, n) => {
  const track = $('[data-track]', row);
  const cards = $$('.card', track);
  const dots = $('[data-dots]', row);
  dots.innerHTML = cards.map(() => '<i></i>').join('');
  const dotEls = $$('i', dots);
  const scrollable = () => track.scrollWidth > track.clientWidth + 4;
  const index = () => {
    const mid = track.scrollLeft + track.clientWidth / 2;
    let best = 0, bd = Infinity;
    cards.forEach((c, i) => { const d = Math.abs(c.offsetLeft + c.offsetWidth / 2 - mid); if (d < bd) { bd = d; best = i; } });
    return best;
  };
  const go = (i) => {
    const c = cards[Math.max(0, Math.min(cards.length - 1, i))];
    track.scrollTo({ left: c.offsetLeft - (track.clientWidth - c.offsetWidth) / 2, behavior: calm ? 'auto' : 'smooth' });
  };
  const sync = () => {
    const i = index();
    dotEls.forEach((d, k) => d.classList.toggle('is-on', k === i));
    track.dataset.index = String(i);
    row.dispatchEvent(new CustomEvent('blog:carousel', { bubbles: true, detail: { index: i, card: cards[i] } }));
  };
  track.addEventListener('scroll', () => requestAnimationFrame(sync), { passive: true });
  sync();
  $('[data-prev]', row).addEventListener('click', () => (scrollable() ? go(index() - 1) : stepRow(row, -1)));
  $('.row__arrow--next', row).addEventListener('click', () => (scrollable() ? go(index() + 1) : stepRow(row, 1)));
  track.setAttribute('role', 'region');
  track.setAttribute('aria-roledescription', 'carousel');
  track.setAttribute('aria-label', `Species, set ${n + 1}`);
  track.tabIndex = 0;
  track.addEventListener('keydown', (e) => {
    if (!scrollable()) return;
    if (e.key === 'ArrowRight') { e.preventDefault(); go(index() + 1); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); go(index() - 1); }
  });
});
// "Next ›" on the dolphin photo card → the next row
$$('.card [data-next]').forEach((b) => b.addEventListener('click', () => stepRow(b.closest('.row'), 1)));

// ---------- "Our Commitment" ----------
const cBtn = $('#commitmentBtn'), cBox = $('#commitment');
cBtn.addEventListener('click', () => {
  const open = cBtn.getAttribute('aria-expanded') !== 'true';
  cBtn.setAttribute('aria-expanded', String(open));
  cBox.classList.toggle('is-open', open);
  setTimeout(() => ST && ST.refresh(), 480);
});

// ---------- read-more drawer ----------
const drawer = $('#drawer'), panel = $('.drawer__panel', drawer);
const IUCN = { en: 'Endangered', vu: 'Vulnerable', lc: 'Least Concern', dd: 'Data Deficient' };
let opener = null;
function openDrawer(card, from) {
  opener = from || document.activeElement;
  const title = $('h2', card).textContent.trim();
  const status = $('.facts__status dd', card);
  $('#drawerTitle').textContent = title;
  $('#drawerIntro').textContent = $('.card__intro', card).textContent.trim();
  const badge = $('#drawerBadge');
  badge.className = `iucn iucn--${card.dataset.iucn || 'dd'}`;
  badge.textContent = `IUCN: ${IUCN[card.dataset.iucn] || ''}`;
  const facts = $('#drawerFacts');
  facts.innerHTML = '';
  $$('.facts > div', card).forEach((g) => {
    const d = document.createElement('div');
    const dt = document.createElement('dt'), dd = document.createElement('dd');
    dt.textContent = $('dt', g).textContent.replace(/[:›]/g, '').trim();
    dd.textContent = $('dd', g).textContent.trim();
    d.append(dt, dd);
    facts.append(d);
  });
  const img = $('img', card);
  const photo = $('#drawerPhoto');
  photo.src = card.dataset.photo || (img && img.src) || '';
  photo.alt = img ? img.alt : title;
  drawer.hidden = false;
  document.body.classList.add('drawer-open');
  if (lenis) lenis.stop();
  requestAnimationFrame(() => { drawer.classList.add('is-open'); panel.focus(); });
  history.replaceState(null, '', `#${card.id}`);
  dispatchEvent(new CustomEvent('blog:drawer', { detail: { open: true, card, animal: card.dataset.animal, viewer: $('#drawerViewer'), status: status && status.textContent } }));
}
function closeDrawer() {
  if (drawer.hidden) return;
  drawer.classList.remove('is-open');
  document.body.classList.remove('drawer-open');
  if (lenis) lenis.start();
  setTimeout(() => { drawer.hidden = true; }, calm ? 0 : 450);
  dispatchEvent(new CustomEvent('blog:drawer', { detail: { open: false } }));
  if (opener && opener.focus) opener.focus();
}
$$('[data-read]').forEach((b) => b.addEventListener('click', () => openDrawer(b.closest('.card'), b)));
$$('[data-close]', drawer).forEach((b) => b.addEventListener('click', closeDrawer));
drawer.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { e.preventDefault(); closeDrawer(); return; }
  if (e.key !== 'Tab') return;
  const f = $$('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])', panel).filter((x) => x.offsetParent);
  if (!f.length) return;
  const first = f[0], last = f[f.length - 1];
  if (e.shiftKey && (document.activeElement === first || document.activeElement === panel)) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
});

// ---------- search (jumps to the matching card) ----------
const live = document.createElement('p');
live.className = 'sr-only';
live.setAttribute('aria-live', 'polite');
document.body.append(live);
const norm = (s) => s.toLowerCase().normalize('NFKD').replace(/[’'"“”()]/g, '').replace(/\s+/g, ' ').trim();
const searchable = $$('.log .card[id]');
function search(q) {
  q = norm(q);
  if (!q) return null;
  return searchable.find((c) => norm($('h2', c).textContent).includes(q)) || searchable.find((c) => norm(c.textContent).includes(q)) || null;
}
$$('#logSearch, [data-search]').forEach((form) => form.addEventListener('submit', (e) => {
  e.preventDefault();
  const input = $('input', form);
  const hit = search(input.value);
  if (form.closest('#menuSheet')) setSheet(false);
  if (!hit) { live.textContent = `Nothing in the log matches “${input.value}”.`; input.select(); return; }
  live.textContent = `${$('h2', hit).textContent.trim()}.`;
  // a card inside a phone carousel: bring it to the front of its track first
  const track = hit.closest('[data-track]');
  if (track && track.scrollWidth > track.clientWidth + 4) track.scrollTo({ left: hit.offsetLeft - (track.clientWidth - hit.offsetWidth) / 2 });
  scrollToEl(hit);
  setTimeout(() => flash(hit), 600);
  history.replaceState(null, '', `#${hit.id}`);
  dispatchEvent(new CustomEvent('blog:entrance', { detail: { card: hit } }));
}));

// ---------- deep links (/blog#blue-whale …) ----------
function fromHash() {
  const id = decodeURIComponent(location.hash.slice(1));
  const card = id && document.getElementById(id);
  if (!card || !card.classList.contains('card')) return;
  const track = card.closest('[data-track]');
  if (track && track.scrollWidth > track.clientWidth + 4) track.scrollLeft = card.offsetLeft - (track.clientWidth - card.offsetWidth) / 2;
  scrollToEl(card, { immediate: true });
  flash(card);
  dispatchEvent(new CustomEvent('blog:entrance', { detail: { card } }));
}
if (location.hash) {
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  (document.fonts ? document.fonts.ready : Promise.resolve()).then(() => requestAnimationFrame(fromHash));
}

$$('[data-year]').forEach((el) => { el.textContent = String(new Date().getFullYear()); });

window.__blog = { lenis, scrollToEl, openDrawer, closeDrawer, ready: true };
