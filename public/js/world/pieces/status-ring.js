/**
 * StatusRing — the IUCN Red List scale as a 270° gauge: seven segments from Least
 * Concern to Extinct, the animal's own category lit in its official colour, the code
 * large in the middle. Data Deficient sits off the scale as a separate pill, the way
 * the Red List treats it.
 *
 *   createStatusRing({ status: 'EN', caption: 'IUCN Red List' }) → { el, play(), reset() }
 *
 * Plain SVG + HTML, no WebGL: the same element works in a 3D page's overlay, inside a
 * glass panel and in the static fallback. `play()` sweeps the lit segment in (the CSS
 * transition is skipped under reduced motion).
 */
export const IUCN = [
  { code: 'LC', name: 'Least Concern', color: '#60C659' },
  { code: 'NT', name: 'Near Threatened', color: '#CCE226' },
  { code: 'VU', name: 'Vulnerable', color: '#F9E814' },
  { code: 'EN', name: 'Endangered', color: '#FC7F3F' },
  { code: 'CR', name: 'Critically Endangered', color: '#D81E05' },
  { code: 'EW', name: 'Extinct in the Wild', color: '#542344' },
  { code: 'EX', name: 'Extinct', color: '#000000' },
];
export const DD = { code: 'DD', name: 'Data Deficient', color: '#D1D1C6' };

const R = 46, C = 60, SWEEP = 270, GAP = 3;          // radius, centre, arc degrees, gap between segments
const rad = (d) => ((d - 90) * Math.PI) / 180;
const pt = (d, r = R) => `${(C + r * Math.cos(rad(d))).toFixed(2)} ${(C + r * Math.sin(rad(d))).toFixed(2)}`;
const arc = (a0, a1, r = R) => `M${pt(a0, r)} A${r} ${r} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${pt(a1, r)}`;

export function createStatusRing({ status, caption = 'IUCN Red List status' } = {}) {
  const code = String(status || 'DD').toUpperCase();
  const isDD = code === 'DD';
  const cat = isDD ? DD : IUCN.find((c) => c.code === code) || DD;
  const start = -SWEEP / 2, seg = SWEEP / IUCN.length;

  const segs = IUCN.map((c, i) => {
    const a0 = start + i * seg + GAP / 2, a1 = start + (i + 1) * seg - GAP / 2;
    const on = c.code === code;
    return `<path class="status-ring__seg${on ? ' is-on' : ''}${i >= 5 ? ' status-ring__seg--dark' : ''}" d="${arc(a0, a1)}" style="--c:${c.color}" pathLength="1"/>
      <text class="status-ring__tick${on ? ' is-on' : ''}" x="${pt((a0 + a1) / 2, R + 13).split(' ')[0]}" y="${pt((a0 + a1) / 2, R + 13).split(' ')[1]}" text-anchor="middle" dominant-baseline="middle">${c.code}</text>`;
  }).join('');

  const el = document.createElement('figure');
  el.className = 'status-ring' + (isDD ? ' status-ring--dd' : '');
  el.style.setProperty('--status', cat.color);
  if (code === 'EX' || code === 'EW') el.style.setProperty('--status-text', '#f4f7fa');   // black/aubergine text would vanish on the night water
  el.innerHTML = `
    <svg viewBox="-6 -6 132 132" role="img" aria-label="${caption}: ${cat.name} (${cat.code})">
      <path class="status-ring__track" d="${arc(start, start + SWEEP)}"/>
      ${segs}
      <text class="status-ring__code" x="60" y="58" text-anchor="middle" dominant-baseline="middle">${cat.code}</text>
      <text class="status-ring__name" x="60" y="78" text-anchor="middle">${cat.name}</text>
    </svg>
    <figcaption><span class="status-ring__cap">${caption}</span><span class="status-ring__dd${isDD ? ' is-on' : ''}">DD · Data Deficient</span></figcaption>`;

  const play = () => { el.classList.remove('is-played'); void el.offsetWidth; el.classList.add('is-played'); };
  const reset = () => el.classList.remove('is-played');
  return { el, play, reset, category: cat };
}
