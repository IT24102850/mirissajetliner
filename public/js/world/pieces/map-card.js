/**
 * MapCard — the Sri Lanka outline from the home page's map, with glowing pins for the
 * places the encyclopedia talks about. One pin can be "active" (pulsing, labelled
 * large); a dashed sea route can run from the harbour out to the grounds.
 *
 *   createMapCard({
 *     pins: ['mirissa', 'trincomalee'],   // ids from PLACES, or {name, lat, lon}
 *     active: 'mirissa',
 *     caption: 'Where to see them',
 *     route: true,                        // Mirissa → offshore grounds (south)
 *   }) → { el, setActive(id), play() }
 *
 * Positions use a projection fitted to the outline's own towns (error < 0.6 units in
 * a 160×285 box), so any lat/lon lands where it should.
 */
export const LAND = 'M45.9 13.6C49.2 15.6 53.1 22.4 57 26.7C60.9 30.9 65.3 35.5 69.4 39.1C73.5 42.7 78.1 43.9 81.8 48.4C85.5 52.9 88.6 60.9 91.8 66.3C95.0 71.7 98.5 76.3 101.1 80.6C103.7 84.8 105.5 88.2 107.3 91.8C109.0 95.4 109.6 98.2 111.6 102.3C113.5 106.4 116.2 111.8 119 116.6C121.8 121.4 125.4 126.8 128.3 131.4C131.2 136.1 133.9 139.2 136.4 144.5C138.9 149.8 141.5 157.0 143.2 163.1C144.8 169.2 146.0 175.4 146.3 181C146.6 186.6 146.2 191.2 145.1 196.5C144.0 201.8 141.8 207.9 139.5 212.7C137.2 217.5 134.8 221.5 131.4 225.1C128.0 228.7 122.6 231.9 119 234.4C115.4 236.9 112.8 238.4 109.7 239.9C106.6 241.4 103.6 242.4 100.4 243.7C97.2 244.9 93.8 246.4 90.5 247.4C87.2 248.4 83.7 248.9 80.6 249.9C77.5 250.9 74.1 252.6 71.9 253.6C69.7 254.6 69.7 255.9 67.6 256.1C65.5 256.3 62.2 255.4 59.5 254.8C56.8 254.2 54.0 253.2 51.5 252.3C49.0 251.4 47.0 250.8 44.6 249.2C42.2 247.5 39.2 245.0 37.2 242.4C35.3 239.8 34.0 236.6 32.9 233.7C31.8 230.8 31.4 228.9 30.4 225.1C29.4 221.3 28.1 216.1 26.7 210.8C25.3 205.5 22.7 199.2 21.7 193.4C20.7 187.6 21.0 181.5 20.5 176.1C20.0 170.7 19.0 165.0 18.6 161.2C18.2 157.4 18.0 157.2 18 153.1C18.0 149.0 19.0 141.3 18.6 136.4C18.2 131.6 16.3 128.1 15.5 124C14.7 119.9 13.1 115.7 13.6 111.6C14.1 107.5 16.9 103.0 18.6 99.2C20.3 95.4 22.3 92.3 23.6 88.7C25.0 85.1 27.7 80.9 26.7 77.5C25.7 74.1 19.8 71.1 17.4 68.2C15.0 65.3 11.4 61.1 12.4 60.1C13.4 59.1 20.0 61.4 23.6 62C27.2 62.6 31.8 66.0 34.1 63.9C36.4 61.8 36.7 54.6 37.2 49.6C37.7 44.6 38.1 38.3 37.2 34.1C36.3 29.9 32.8 27.1 31.6 24.2C30.4 21.3 28.9 18.3 29.8 16.7C30.7 15.1 34.5 15.4 37.2 14.9C39.9 14.4 42.6 11.6 45.9 13.6Z';

/** lat/lon → map units (viewBox 0 0 160 285) */
export const project = (lat, lon) => [61.576 * lon - 4895.21, -62.319 * lat + 625.32];

// label side: which way the name sits from its pin, so neighbours don't collide
export const PLACES = {
  mirissa: { name: 'Mirissa', at: [59.5, 254.2], side: 'below' },
  galle: { name: 'Galle', at: [44.6, 248.6], side: 'left' },
  rekawa: { name: 'Rekawa', at: [83.1, 248.4], side: 'right' },
  trincomalee: { name: 'Trincomalee', at: [105.7, 90.2], side: 'right' },
  kalpitiya: { name: 'Kalpitiya', at: [16.5, 112.2], side: 'right' },
  colombo: { name: 'Colombo', at: [22.3, 193.4], side: 'right' },
};

const NS = 'http://www.w3.org/2000/svg';
const LABEL = { right: [6, 1.5, 'start'], left: [-6, 1.5, 'end'], below: [0, 11, 'middle'], above: [0, -7, 'middle'] };

export function createMapCard({ pins = ['mirissa'], active = null, caption = '', route = false } = {}) {
  const list = pins.map((p) => {
    if (typeof p === 'string') return { id: p, ...PLACES[p] };
    return { id: p.id || p.name.toLowerCase(), name: p.name, at: p.at || project(p.lat, p.lon), side: p.side || 'right' };
  }).filter((p) => p.at);

  const el = document.createElement('figure');
  el.className = 'map-piece';
  const names = list.map((p) => p.name).join(', ');
  el.innerHTML = `
    ${caption ? `<figcaption class="card-label">${caption}</figcaption>` : ''}
    <svg viewBox="0 0 160 285" role="img" aria-label="Map of Sri Lanka marking ${names}">
      <defs>
        <filter id="mp-glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="2.2" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
        <radialGradient id="mp-spot"><stop offset="0" stop-color="#f59e0b" stop-opacity=".5"/><stop offset="1" stop-color="#f59e0b" stop-opacity="0"/></radialGradient>
      </defs>
      <path class="map-piece__land" d="${LAND}"/>
      ${route ? `<path class="map-piece__route" pathLength="1" d="M59.5 256.5 C60 262 61 266 62 271"/><circle cx="62" cy="273" r="10" fill="url(#mp-spot)"/>` : ''}
      <g class="map-piece__pins"></g>
    </svg>`;
  const g = el.querySelector('.map-piece__pins');
  const nodes = {};
  for (const p of list) {
    const [x, y] = p.at;
    const [dx, dy, anchor] = LABEL[p.side] || LABEL.right;
    const pin = document.createElementNS(NS, 'g');
    pin.setAttribute('class', 'map-piece__pin');
    pin.innerHTML = `<circle class="map-piece__pulse" cx="${x}" cy="${y}" r="3"/>
      <circle class="map-piece__dot" cx="${x}" cy="${y}" r="2.1" filter="url(#mp-glow)"/>
      <text class="map-piece__name" x="${x + dx}" y="${y + dy}" text-anchor="${anchor}">${p.name}</text>`;
    g.appendChild(pin);
    nodes[p.id] = pin;
  }
  const setActive = (id) => { for (const k in nodes) nodes[k].classList.toggle('is-active', k === id); };
  setActive(active);
  const play = () => { el.classList.remove('is-played'); void el.offsetWidth; el.classList.add('is-played'); };
  return { el, setActive, play };
}
