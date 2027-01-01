/**
 * `npm run tour:html` — writes the tour's text copy into public/gallery.html, between
 * <!-- @tour --> and <!-- /@tour -->, from public/data/boat-tour.json (the same file the
 * 3D cards read). Each stop is a real <section> with an <h3>, its text and its facts, so
 * screen readers and the static fallback ("Deck by deck", ?static=1) get the whole tour;
 * in 3D it's visually hidden. Stop images: public/images/tour/stop-XX.webp
 * (tools/record-tour.mjs). Unconfirmed places show their neutral name only.
 */
import fs from 'node:fs';

const PAGE = 'public/gallery.html';
const data = JSON.parse(fs.readFileSync('public/data/boat-tour.json', 'utf8'));
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const place = (id) => (data.places || []).find((p) => p.id === id);

const facts = (s) => s.cards.map((c) => {
  if (c.place) {
    const p = place(c.place);
    if (!p) return '';
    return p.confirmed ? `<li><b>${esc(p.title)}</b>${p.body ? ` — ${esc(p.body)}` : ''}</li>` : `<li>${esc(p.title)}</li>`;
  }
  return `<li><b>${esc(c.title)}</b>${c.body ? ` — ${esc(c.body)}` : ''}</li>`;
}).filter(Boolean).join('');

const sections = data.stops.map((s) => {
  const n = String(s.n).padStart(2, '0');
  const f = facts(s);
  return `    <section class="tour-stop" id="tour-${s.id}" aria-labelledby="h-tour-${s.id}">
      <img class="tour-stop__img" src="/images/tour/stop-${n}.webp" alt="Mirissa Jetliner 3D boat tour: ${esc(s.title)}" width="1440" height="900" loading="lazy" decoding="async">
      <div class="tour-stop__text">
        <p class="eyebrow">${n} · ${esc(s.deck)}</p>
        <h3 id="h-tour-${s.id}">${esc(s.title)}</h3>
        <p>${esc(s.text)}</p>${f ? `\n        <ul>${f}</ul>` : ''}
      </div>
    </section>`;
}).join('\n');

const block = `<!-- @tour (generated from public/data/boat-tour.json by tools/boat/tour-html.mjs — edit the JSON, then npm run tour:html) -->
  <article class="tour-deck" id="tour" aria-labelledby="h-tour">
    <header class="tour-deck__head">
      <p class="eyebrow">Step Aboard</p>
      <h2 id="h-tour">The Jetliner, deck by deck</h2>
      <p>Twenty stops around and through our 59 ft whale-watching vessel, from the bow to the engine room and under the waterline.</p>
    </header>
${sections}
  </article>
  <!-- /@tour -->`;

const page = fs.readFileSync(PAGE, 'utf8');
const re = /<!-- @tour[\s\S]*?<!-- \/@tour -->/;
if (!re.test(page)) throw new Error(`${PAGE}: no <!-- @tour --> … <!-- /@tour --> block`);
const out = page.replace(re, block);
if (process.argv.includes('--check')) {
  if (out !== page) { console.error(`${PAGE}: the tour copy is out of date — run npm run tour:html`); process.exit(1); }
  console.log('tour copy up to date');
} else {
  fs.writeFileSync(PAGE, out);
  console.log(`${PAGE}: ${data.stops.length} tour stops written`);
}
