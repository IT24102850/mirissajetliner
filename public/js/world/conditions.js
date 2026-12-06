/**
 * Live sea conditions off Mirissa from Open-Meteo. The cards ship empty (—);
 * nothing is shown that wasn't measured.
 */
const LAT = 5.944, LON = 80.459;

const seaState = (h) => (h < 0.5 ? 'Calm' : h < 1.25 ? 'Slight' : h < 2.5 ? 'Moderate' : h < 4 ? 'Rough' : 'Very rough');
const visWord = (m) => (m >= 10000 ? 'Clear' : m >= 4000 ? 'Good' : m >= 1000 ? 'Hazy' : 'Poor');

export async function fetchConditions(signal) {
  const tz = 'Asia%2FColombo';
  const [wx, sea] = await Promise.all([
    fetch(`https://api.open-meteo.com/v1/forecast?latitude=${LAT}&longitude=${LON}&current=wind_speed_10m,visibility&wind_speed_unit=kn&timezone=${tz}`, { signal }).then((r) => (r.ok ? r.json() : null)),
    fetch(`https://marine-api.open-meteo.com/v1/marine?latitude=${LAT}&longitude=${LON}&current=wave_height,sea_surface_temperature&timezone=${tz}`, { signal }).then((r) => (r.ok ? r.json() : null)),
  ]);
  if (!wx?.current || !sea?.current) return null;
  const c = { ...wx.current, ...sea.current };
  return {
    wind: Math.round(c.wind_speed_10m),
    vis: visWord(c.visibility),
    wave: c.wave_height,
    sea: seaState(c.wave_height),
    temp: Math.round(c.sea_surface_temperature),
    time: (c.time || '').slice(11, 16),
  };
}

export function applyConditions(root = document) {
  const ctl = new AbortController();
  setTimeout(() => ctl.abort(), 6000);
  fetchConditions(ctl.signal).then((c) => {
    if (!c || !Number.isFinite(c.wind)) { fail(root); return; }
    const set = (k, v) => root.querySelectorAll(`[data-cond="${k}"]`).forEach((el) => { el.textContent = v; });
    set('wind', `${c.wind} kn`);
    set('sea', c.sea);
    set('vis', c.vis);
    set('wave', `${c.wave.toFixed(1)} m`);
    if (Number.isFinite(c.temp)) set('temp', `${c.temp} °C`);
    set('hour', c.time.slice(0, 2));
    set('src', `Live · Open-Meteo · ${c.time} local`);
    root.querySelectorAll('[data-cond-bar="wind"]').forEach((el) => el.style.setProperty('--v', Math.min(1, c.wind / 30).toFixed(2)));
  }).catch(() => fail(root));
}

// No invented numbers: if the live feed is unreachable, say so.
function fail(root) {
  root.querySelectorAll('[data-cond="src"]').forEach((el) => { el.textContent = 'Live sea data unavailable right now'; });
}
