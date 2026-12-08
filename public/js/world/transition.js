/**
 * Page-to-page dive: the site should feel like one continuous ocean.
 *
 * Leaving: the page blurs and darkens to the current depth colour while
 * bubbles rise. Arriving: the new page starts under a veil of that same
 * colour (set before first paint by partials/head-mode.html from
 * sessionStorage) and lifts it once its first 3D frame is on screen.
 *
 *  - Browsers with cross-document View Transitions: the browser animates
 *    (css: @view-transition + ::view-transition-*); we only hand over the colour.
 *  - Others: internal link clicks play a 450 ms veil, then navigate.
 *    Never more than 500 ms; modifier clicks, new tabs, downloads, external,
 *    tel:/mailto: and same-page hash links are left alone.
 */
const root = document.documentElement;
const KEY = 'mj-vt';
const OUT_MS = 450;
const nativeVT = 'CSSViewTransitionRule' in window && 'onpagereveal' in window;

const depthColour = () => (window.__world && window.__world.colour) || getComputedStyle(root).getPropertyValue('--midnight').trim() || '#081b29';
const handOver = () => {
  try { sessionStorage.setItem(KEY, JSON.stringify({ t: Date.now(), c: depthColour() })); } catch (e) { /* storage off: no veil */ }
  // this page is leaving: stop its render loop so its frames don't compete with the
  // navigation (tearing down a live WebGL page is slow enough on its own)
  if (window.__world) window.__world.leaving = true;
};

function isInternalNav(a, e) {
  if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return false;
  if (a.target && a.target !== '_self') return false;
  if (a.hasAttribute('download') || a.dataset.noTransition !== undefined) return false;
  const href = a.getAttribute('href');
  if (!href || href.startsWith('#') || /^(mailto|tel|sms|javascript):/i.test(href)) return false;
  const u = new URL(a.href, location.href);
  if (u.origin !== location.origin) return false;
  if (u.pathname === location.pathname && u.search === location.search && u.hash) return false;   // in-page anchor
  if (/\.(jpe?g|png|webp|gif|svg|pdf|glb|mp4)$/i.test(u.pathname)) return false;                   // files, lightbox targets
  return true;
}

// A browser may skip a cross-document transition it already started (e.g. it
// can't capture a heavy page). That's fine — the veil still covers the cut —
// but its promises then reject, so never leave them unhandled.
const quiet = (vt) => { if (!vt) return; const no = () => {}; vt.ready?.catch(no); vt.finished?.catch(no); vt.updateCallbackDone?.catch(no); };

// ---------- leaving ----------
if (nativeVT) {
  // the browser runs the animation; hand the depth colour to the next page
  addEventListener('pageswap', (e) => { if (e.viewTransition) { quiet(e.viewTransition); handOver(); } });
  addEventListener('pagereveal', (e) => quiet(e.viewTransition));
} else {
  document.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('a[href]');
    if (!isInternalNav(a, e)) return;
    e.preventDefault();
    handOver();
    root.style.setProperty('--vt-color', depthColour());
    root.classList.add('vt-leaving', 'vt-veil');
    setTimeout(() => { location.href = a.href; }, root.classList.contains('motion-calm') ? 200 : OUT_MS);
  });
}

// back/forward cache restores the page exactly as it was left — clear the veil
addEventListener('pageshow', (e) => { if (e.persisted) root.classList.remove('vt-leaving', 'vt-veil', 'vt-lift'); });

// ---------- arriving ----------
export function liftVeil() {
  if (!root.classList.contains('vt-veil') || root.classList.contains('vt-leaving')) return;
  root.classList.add('vt-lift');
  setTimeout(() => root.classList.remove('vt-veil', 'vt-lift'), 700);
}
if (root.classList.contains('vt-veil')) {
  const world = document.body.dataset.world && root.classList.contains('mode-world');
  if (!world) requestAnimationFrame(() => requestAnimationFrame(liftVeil));
  else {
    // lift on the first rendered frame, but never hold the page longer than 1.5 s
    const done = () => { obs.disconnect(); liftVeil(); };
    const obs = new MutationObserver(() => { if (root.classList.contains('is-rendering') || root.classList.contains('mode-static')) done(); });
    obs.observe(root, { attributes: true, attributeFilter: ['class'] });
    setTimeout(done, 1500);
  }
}
