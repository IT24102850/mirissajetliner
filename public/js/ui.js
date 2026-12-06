/**
 * Behaviour for the shared components (see /styleguide). No dependencies.
 *   tabs:      [role=tablist] with [role=tab][aria-controls] → arrow keys, roving tabindex
 *   lightbox:  [data-lightbox="group"] links to images → full-screen viewer (arrows, swipe, Esc, counter, caption from alt)
 *   toast(msg) and [data-copy="text"] buttons ("Copied" toast)
 *   forms:     form[data-validate] → inline errors from the constraint API, disabled submit while sending
 *   count-up:  [data-count] numbers outside the 3D world animate when they scroll into view
 */

// ---------- toast ----------
let host = null;
export function toast(msg, ms = 2400) {
  if (!host) { host = document.createElement('div'); host.className = 'toast-host'; host.setAttribute('aria-live', 'polite'); document.body.appendChild(host); }
  const t = document.createElement('div');
  t.className = 'toast'; t.textContent = msg;
  host.appendChild(t);
  setTimeout(() => { t.classList.add('is-out'); setTimeout(() => t.remove(), 320); }, ms);
}

// ---------- copy buttons ----------
export function initCopy(root = document) {
  root.querySelectorAll('[data-copy]').forEach((b) => b.addEventListener('click', async () => {
    const text = b.dataset.copy;
    try { await navigator.clipboard.writeText(text); toast(`Copied ${text}`); }
    catch (e) { toast('Copy not available — select the text instead'); }
  }));
}

// ---------- tabs ----------
export function initTabs(root = document) {
  root.querySelectorAll('[role="tablist"]').forEach((list) => {
    const tabs = [...list.querySelectorAll('[role="tab"]')];
    const select = (tab, focus) => {
      tabs.forEach((t) => {
        const on = t === tab;
        t.setAttribute('aria-selected', String(on));
        t.tabIndex = on ? 0 : -1;
        const panel = document.getElementById(t.getAttribute('aria-controls'));
        if (panel) panel.hidden = !on;
      });
      if (focus) tab.focus();
      list.dispatchEvent(new CustomEvent('tabchange', { detail: tab, bubbles: true }));
    };
    tabs.forEach((t, i) => {
      t.addEventListener('click', () => select(t));
      t.addEventListener('keydown', (e) => {
        const k = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
        if (k) { e.preventDefault(); select(tabs[(i + k + tabs.length) % tabs.length], true); }
        if (e.key === 'Home') { e.preventDefault(); select(tabs[0], true); }
        if (e.key === 'End') { e.preventDefault(); select(tabs[tabs.length - 1], true); }
      });
    });
    select(tabs.find((t) => t.getAttribute('aria-selected') === 'true') || tabs[0]);
  });
}

// ---------- lightbox ----------
let box = null;
function buildBox() {
  box = document.createElement('div');
  box.className = 'lightbox';
  box.hidden = true;
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.setAttribute('aria-label', 'Image viewer');
  box.innerHTML = `
    <figure class="lightbox__fig"><img alt=""></figure>
    <div class="lightbox__bar"><span class="lightbox__cap"></span><span class="lightbox__count"></span></div>
    <button class="glass-icon-btn lightbox__btn lightbox__btn--prev" type="button" aria-label="Previous image">‹</button>
    <button class="glass-icon-btn lightbox__btn lightbox__btn--next" type="button" aria-label="Next image">›</button>
    <button class="glass-icon-btn lightbox__close" type="button" aria-label="Close">✕</button>`;
  document.body.appendChild(box);
  return box;
}
export function openLightbox(items, index = 0, opener = null) {
  if (!box) buildBox();
  const img = box.querySelector('img'), cap = box.querySelector('.lightbox__cap'), count = box.querySelector('.lightbox__count');
  let i = index;
  const show = () => {
    const it = items[i];
    img.src = it.src; img.alt = it.alt || '';
    cap.textContent = it.alt || '';
    count.textContent = `${i + 1} / ${items.length}`;
  };
  const go = (d) => { i = (i + d + items.length) % items.length; show(); };
  const close = () => {
    box.hidden = true;
    document.removeEventListener('keydown', onKey);
    document.body.classList.remove('lightbox-open');
    opener?.focus();
  };
  const onKey = (e) => {
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowRight') go(1);
    else if (e.key === 'ArrowLeft') go(-1);
    else if (e.key === 'Tab') { // keep focus inside
      const f = [...box.querySelectorAll('button')];
      const k = f.indexOf(document.activeElement);
      e.preventDefault();
      f[(k + (e.shiftKey ? -1 : 1) + f.length) % f.length].focus();
    }
  };
  box.querySelector('.lightbox__btn--prev').onclick = () => go(-1);
  box.querySelector('.lightbox__btn--next').onclick = () => go(1);
  box.querySelector('.lightbox__close').onclick = close;
  box.onclick = (e) => { if (e.target === box || e.target.classList.contains('lightbox__fig')) close(); };
  let x0 = null;
  box.ontouchstart = (e) => { x0 = e.touches[0].clientX; };
  box.ontouchend = (e) => { if (x0 === null) return; const dx = e.changedTouches[0].clientX - x0; if (Math.abs(dx) > 40) go(dx < 0 ? 1 : -1); x0 = null; };
  show();
  box.hidden = false;
  document.body.classList.add('lightbox-open');
  document.addEventListener('keydown', onKey);
  box.querySelector('.lightbox__close').focus();
}
export function initLightbox(root = document) {
  const groups = {};
  root.querySelectorAll('[data-lightbox]').forEach((a) => (groups[a.dataset.lightbox] = groups[a.dataset.lightbox] || []).push(a));
  Object.values(groups).forEach((links) => {
    const items = links.map((a) => ({ src: a.getAttribute('href'), alt: a.querySelector('img')?.alt || a.getAttribute('aria-label') || '' }));
    links.forEach((a, i) => a.addEventListener('click', (e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey) return;
      e.preventDefault();
      openLightbox(items, i, a);
    }));
  });
}

// ---------- forms ----------
export function fieldError(field) {
  const v = field.validity;
  if (v.valid) return '';
  if (v.valueMissing) return 'Please fill this in.';
  if (v.typeMismatch && field.type === 'email') return 'Please enter a valid email address.';
  if (v.patternMismatch) return field.dataset.patternMsg || 'Please check the format.';
  if (v.rangeUnderflow) return `Must be at least ${field.min}.`;
  if (v.rangeOverflow) return `Must be at most ${field.max}.`;
  return field.validationMessage;
}
export function initForms(root = document) {
  root.querySelectorAll('form[data-validate]').forEach((form) => {
    form.noValidate = true;
    const show = (field) => {
      const wrap = field.closest('.form-field');
      if (!wrap) return true;
      const msg = fieldError(field);
      let err = wrap.querySelector('.form-field__err');
      if (!err) { err = document.createElement('p'); err.className = 'form-field__err'; err.id = `${field.id || field.name}-err`; wrap.appendChild(err); }
      err.textContent = msg;
      wrap.classList.toggle('is-invalid', !!msg);
      field.setAttribute('aria-invalid', String(!!msg));
      if (msg) field.setAttribute('aria-describedby', err.id);
      return !msg;
    };
    form.querySelectorAll('input, select, textarea').forEach((f) => {
      f.addEventListener('blur', () => { if (f.value) show(f); });
      f.addEventListener('input', () => { if (f.closest('.form-field')?.classList.contains('is-invalid')) show(f); });
    });
    form.addEventListener('submit', (e) => {
      const fields = [...form.querySelectorAll('input, select, textarea')].filter((f) => !f.disabled && f.type !== 'hidden');
      const bad = fields.filter((f) => !show(f));
      if (bad.length) { e.preventDefault(); e.stopImmediatePropagation(); bad[0].focus(); }
    }, true);
  });
}
/** disable a form's submit button while `work` runs */
export async function sending(form, work) {
  const btn = form.querySelector('[type="submit"]');
  const label = btn?.textContent;
  if (btn) { btn.disabled = true; btn.textContent = btn.dataset.sending || 'Sending…'; }
  try { return await work(); } finally { if (btn) { btn.disabled = false; btn.textContent = label; } }
}

// ---------- count-up outside the 3D world ----------
export function initCountUp(root = document) {
  const els = [...root.querySelectorAll('[data-count]')].filter((el) => !el.closest('[data-at]'));
  if (!els.length || !('IntersectionObserver' in window)) return;
  const io = new IntersectionObserver((entries) => entries.forEach((en) => {
    if (!en.isIntersecting) return;
    io.unobserve(en.target);
    const el = en.target, target = +el.dataset.count, t0 = performance.now();
    const step = (now) => { const k = Math.min(1, (now - t0) / 1200); el.textContent = Math.round(target * (1 - Math.pow(1 - k, 3))); if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }), { threshold: 0.6 });
  els.forEach((el) => io.observe(el));
}

export function initUI(root = document) {
  initCopy(root); initTabs(root); initLightbox(root); initForms(root); initCountUp(root);
}
