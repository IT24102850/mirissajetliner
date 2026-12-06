/**
 * Shared boot for every page: menu sheet, footer year, live sea data, the
 * "Simple view" switch, and the 3D world (if this page has one).
 *
 * The render mode is decided before first paint by the inline head snippet
 * (partials/head-mode.html): mode-world unless WebGL is missing, ?static=1, or
 * the visitor chose Simple view. Reduced motion keeps 3D (class motion-calm).
 *
 * <body data-world="home"> → import('/js/world/pages/home.js').boot()
 * If that fails it retries once after 1.5 s, then falls back to the static
 * layout and shows a notice that can try again.
 */
import '/js/world/transition.js';

const root = document.documentElement;
const VIEW_KEY = 'mj-view';

// ---------- menu sheet ----------
const sheet = document.getElementById('menuSheet');
const openBtn = document.getElementById('menuOpen');
const closeBtn = document.getElementById('menuClose');
if (sheet && openBtn && closeBtn) {
  const setMenu = (open) => {
    sheet.hidden = !open;
    openBtn.setAttribute('aria-expanded', String(open));
    document.body.classList.toggle('menu-open', open);
    if (open) closeBtn.focus(); else openBtn.focus();
  };
  openBtn.addEventListener('click', () => setMenu(true));
  closeBtn.addEventListener('click', () => setMenu(false));
  sheet.addEventListener('keydown', (e) => { if (e.key === 'Escape') setMenu(false); });
  sheet.addEventListener('click', (e) => { if (e.target.closest('a')) setMenu(false); });
}

// ---------- footer year ----------
document.querySelectorAll('[data-year]').forEach((el) => { el.textContent = String(new Date().getFullYear()); });

// ---------- Simple view switch (remembered) ----------
document.querySelectorAll('[data-view-toggle]').forEach((btn) => {
  const simple = root.classList.contains('mode-static');
  btn.setAttribute('aria-pressed', String(simple));
  btn.addEventListener('click', () => {
    try { localStorage.setItem(VIEW_KEY, simple ? '3d' : 'simple'); } catch (e) { /* private mode */ }
    const u = new URL(location.href);
    u.searchParams.delete('static');
    location.replace(u);
  });
});

// ---------- Template B: the nav turns solid once the panels scroll under it ----------
if (document.body.classList.contains('working')) {
  const nav = document.getElementById('siteNav');
  if (nav) {
    const stick = () => nav.classList.toggle('is-stuck', scrollY > 40);
    addEventListener('scroll', stick, { passive: true });
    stick();
  }
}

// ---------- shared components (tabs, lightbox, toast/copy, forms, count-up) ----------
if (document.querySelector('[data-copy], [role="tablist"], [data-lightbox], form[data-validate], [data-count]')) {
  import('/js/ui.js').then((m) => m.initUI(document)).catch((e) => console.warn('[ui]', e));
}

// ---------- live sea data (both modes) ----------
if (document.querySelector('[data-cond]')) {
  import('/js/world/conditions.js').then((m) => m.applyConditions(document)).catch(() => {});
}

// ---------- the 3D world ----------
const page = document.body.dataset.world;
if (page && root.classList.contains('mode-world')) bootWorld(page);

async function bootWorld(name) {
  const url = `/js/world/pages/${name}.js`;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const mod = await import(attempt ? `${url}?retry=${Date.now()}` : url);
      await mod.boot();
      return;
    } catch (e) {
      console.warn(`[world] boot attempt ${attempt + 1} failed`, e);
      if (attempt === 0) await new Promise((r) => setTimeout(r, 1500));
    }
  }
  root.classList.replace('mode-world', 'mode-static');
  root.classList.remove('is-rendering');
  showNotice();
}

function showNotice() {
  const n = document.createElement('div');
  n.className = 'notice glass';
  n.setAttribute('role', 'status');
  const u = new URL(location.href);
  u.searchParams.set('static', '0');
  n.innerHTML = `<span>3D view couldn’t start</span><a class="link-arrow" href="${u.pathname}${u.search}">Try again</a>`;
  document.body.appendChild(n);
}
