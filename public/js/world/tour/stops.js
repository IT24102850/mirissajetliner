/**
 * "Step Aboard — The Jetliner Tour": the choreography.
 *
 * Everything here is in BOAT coordinates (metres; stern x≈0 → bow x≈18.7, +Y up with
 * the waterline at y = 0, port −Z / starboard +Z) and in TOUR time `t` (0..1, the spec's
 * stop table). The tour fills the first TOUR_END of the page's scroll; the Ocean Album
 * follows. Card text lives in /data/boat-tour.json, not here.
 */
export const TOUR_END = 0.66;
export const tp = (t) => t * TOUR_END;          // tour time → page progress
export const pt = (p) => p / TOUR_END;          // page progress → tour time

// Camera keys [t, position, look-at]. Two keys with the same pose make a stop hold
// (the path eases in and out of every key); waypoints thread doors and ladders.
export const TOUR_KEYS = [
  [0.000, [30, 8, 18], [9, 2, 0]],                    // 1 arrival
  [0.014, [29, 7.4, 17.2], [9, 2, 0]],
  [0.036, [-2, 1.6, 11.5], [3, 1.4, 0]],              // 2 along the starboard hull
  [0.084, [20, 1.6, 11.5], [15, 1.4, 0]],
  [0.097, [21, 3.5, 3], [17.4, 1.9, 0]],              // 3 bow
  [0.123, [21, 3.5, 3], [17.4, 1.9, 0]],
  [0.147, [17.2, 3.4, 0.2], [14.0, 2.0, 0]],          // 4 foredeck
  [0.173, [17.2, 3.4, 0.2], [14.0, 2.0, 0]],
  [0.197, [14.4, 3.3, 1.7], [11.4, 2.9, 0]],          // 5 up the stairs
  [0.225, [12.3, 4.5, 0.6], [9.6, 5.1, 0.2]],
  [0.257, [11.0, 5.6, 0], [3.5, 4.0, 0]],             // 6 the upper deck
  [0.283, [11.0, 5.6, 0], [3.5, 4.0, 0]],
  [0.312, [4.2, 5.0, 0.6], [11, 4.9, 0.6]],           // 7 a guest's view (the hook pans 360°)
  [0.348, [4.2, 5.0, 0.6], [11, 4.9, 0.6]],
  [0.377, [10.5, 5.15, 0.4], [9.0, 4.3, 1.5]],        // 8 upper helm
  [0.403, [10.5, 5.15, 0.4], [9.0, 4.3, 1.5]],
  [0.427, [3.2, 7.0, 1.9], [1.2, 6.25, 0]],           // 9 mast & radar (over the stern)
  [0.453, [3.2, 7.0, 1.9], [1.2, 6.25, 0]],
  [0.472, [3.6, 4.8, 1.5], [2.2, 2.6, 1.5]],          // 10 down the aft ladder…
  [0.490, [2.4, 3.2, 1.1], [3.4, 2.2, 0]],
  [0.503, [0.6, 3.2, 0], [4.0, 2.0, 0]],              //    …onto the aft deck
  [0.517, [0.6, 3.2, 0], [4.0, 2.0, 0]],
  [0.537, [-4, 1.6, 3], [0, 1.2, 0]],                 // 11 boarding at the stern
  [0.562, [-4, 1.6, 3], [0, 1.2, 0]],
  [0.580, [-1.2, 5.0, 0.0], [1.3, 1.0, 0]],           // 12 washrooms: the roof slices away…
  [0.614, [-0.9, 4.7, 0.0], [1.5, 1.0, 0]],           //    …both heads from above
  [0.621, [1.0, 3.0, -0.05], [4.2, 2.4, -0.2]],       //    drop to the corridor
  [0.627, [2.6, 2.5, -0.1], [4.2, 2.4, -0.2]],        // 13 through the sliding door
  [0.640, [3.9, 2.7, 0.3], [9.0, 2.3, 0]],            //    the salon
  [0.660, [3.9, 2.7, 0.3], [9.0, 2.3, 0]],
  [0.687, [6.6, 2.9, -0.2], [7.2, 2.4, 1.6]],         // 14 galley
  [0.713, [6.6, 2.9, -0.2], [7.2, 2.4, 1.6]],
  [0.730, [9.0, 2.55, -1.0], [11.4, 2.2, 0.3]],         // 15 lower helm
  [0.750, [9.0, 2.55, -1.0], [11.4, 2.2, 0.3]],
  [0.765, [10.3, 2.2, 0], [12.0, 1.5, 0]],            // 16 down the companionway…
  [0.785, [12.0, 1.5, 0], [15.0, 0.8, 0]],            //    …into the cabin
  [0.796, [12.0, 1.5, 0], [15.0, 0.8, 0]],
  [0.815, [5.6, 1.3, 4.8], [5.1, 0.2, 0]],            // 17 engine room, through the x-rayed hull
  [0.830, [5.6, 1.3, 4.8], [5.1, 0.2, 0]],
  [0.852, [8.8, 2.2, 3.6], [5.1, 0.1, 0]],            //    orbit round the twin engines
  [0.877, [7, -3.6, 6.5], [1.0, -0.9, 0]],            // 18 under the waterline
  [0.903, [7, -3.6, 6.5], [1.0, -0.9, 0]],
  [0.940, [-20, 6, 22], [10, 2, 0]],                  // 19 under way: pull back and up
  [0.965, [-14, 6, 26], [22, 2, -4]],
  [1.000, [-6, 5, 28], [34, 2, -12]],                 // 20 the boat runs toward the sun
];

// Each stop: id (URL hash #tour-<id>), t, the lens, and what the boat does there.
//   onboard: the camera rides the boat (bob × 0.3, no parallax)   inside: interior lights on
//   cut: section plane (boat space) {n, d} — keeps n·x < d          xray: hull goes x-ray
//   highlight: zones that pulse amber as the stop begins
export const STOPS = [
  { id: 'arrival', t: 0.00, fov: 40, deck: 'Waterline', highlight: [] },
  { id: 'hull', t: 0.05, fov: 40, deck: 'Waterline', highlight: ['Z_Hull'] },
  { id: 'bow', t: 0.11, fov: 40, deck: 'Main deck', highlight: ['Z_Bow'] },
  { id: 'foredeck', t: 0.16, fov: 50, deck: 'Main deck', onboard: true, highlight: ['Z_Foredeck'] },
  { id: 'stairs', t: 0.21, fov: 55, deck: 'Main deck', onboard: true, highlight: ['Z_Stairs'] },
  { id: 'upper-deck', t: 0.27, fov: 55, deck: 'Upper deck', onboard: true, canopy: true, highlight: ['Z_FBSeats'] },
  { id: 'guest-view', t: 0.33, fov: 60, deck: 'Upper deck', onboard: true, canopy: true, highlight: [] },
  { id: 'upper-helm', t: 0.39, fov: 55, deck: 'Upper deck', onboard: true, highlight: ['Z_FBHelm'] },
  { id: 'mast', t: 0.44, fov: 45, deck: 'Upper deck', onboard: true, highlight: ['Z_Mast'] },
  { id: 'aft-deck', t: 0.49, fov: 58, deck: 'Main deck', onboard: true, highlight: ['Z_AftDeck'] },
  { id: 'boarding', t: 0.55, fov: 40, deck: 'Waterline', highlight: ['Z_Boarding'] },
  { id: 'washrooms', t: 0.60, fov: 62, deck: 'Main deck', onboard: true, inside: true, cut: { n: [0, 1, 0], d: 2.8 }, highlight: ['Z_HeadP', 'Z_HeadS'] },
  { id: 'salon', t: 0.65, fov: 62, deck: 'Main deck', onboard: true, inside: true, cut: { n: [0, 0, 1], d: 2.05 }, highlight: ['Z_Salon'] },
  { id: 'galley', t: 0.70, fov: 62, deck: 'Main deck', onboard: true, inside: true, cut: { n: [0, 0, 1], d: 2.05 }, highlight: ['Z_Galley'] },
  { id: 'lower-helm', t: 0.74, fov: 62, deck: 'Main deck', onboard: true, inside: true, cut: { n: [0, 0, 1], d: 2.05 }, highlight: ['Z_LowerHelm'] },
  { id: 'cabin', t: 0.78, fov: 66, deck: 'Below deck', onboard: true, inside: true, cut: { n: [0, 0, 1], d: 1.5 }, highlight: ['Z_Cabin'] },
  { id: 'engine-room', t: 0.83, fov: 45, deck: 'Below deck', xray: true, highlight: ['Z_EngP', 'Z_EngS'] },
  { id: 'underwater', t: 0.89, fov: 50, deck: 'Underwater', highlight: ['Z_RunningGear'] },
  { id: 'under-way', t: 0.95, fov: 40, deck: 'Waterline', highlight: [] },
  { id: 'book', t: 1.00, fov: 40, deck: 'Waterline', highlight: [] },
];
// where each stop is "current": halfway to its neighbours
STOPS.forEach((s, i) => {
  s.n = i + 1;
  s.from = i ? (STOPS[i - 1].t + s.t) / 2 : -1;
  s.to = i < STOPS.length - 1 ? (s.t + STOPS[i + 1].t) / 2 : 2;
  // the hold: the stretch of scroll where its cards are up
  s.hold = [s.t - (i ? 0.02 : 0.5), s.t + (i < STOPS.length - 1 ? 0.022 : 0.5)];
});
STOPS.find((s) => s.id === 'hull').hold = [0.03, 0.088];        // the tracking shot is the stop
STOPS.find((s) => s.id === 'aft-deck').hold = [0.495, 0.522];
STOPS.find((s) => s.id === 'washrooms').hold = [0.585, 0.618];
STOPS.find((s) => s.id === 'cabin').hold = [0.78, 0.8];
STOPS.find((s) => s.id === 'engine-room').hold = [0.812, 0.858];
STOPS.find((s) => s.id === 'under-way').hold = [0.93, 0.975];
export const stopAt = (t) => STOPS.find((s) => t >= s.from && t < s.to) || STOPS[STOPS.length - 1];
export const stopById = (id) => STOPS.find((s) => s.id === id);

// 0..1 smooth membership of t in [a, b] with soft edges e
export function band(t, a, b, e = 0.01) {
  const s = (x) => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
  return Math.min(s((t - (a - e)) / e), s(((b + e) - t) / e));
}

// The rest of the choreography, as functions of t
export const ONBOARD = (t) => band(t, 0.14, 0.80, 0.012);          // camera rides the boat
export const INSIDE = (t) => band(t, 0.572, 0.80, 0.012);          // interior lights, env ×1.2
export const XRAY = (t) => band(t, 0.805, 0.862, 0.012);
export const CANOPY_OPEN = (t) => band(t, 0.25, 0.355, 0.015);
export const PAN = [0.316, 0.344];                                 // stop 7: the 360° pan
export const FULL_NEEDED = 0.455;                                  // hold at stop 9 until the interior has loaded
export const UNDER_WAY = (t) => band(t, 0.93, 1.6, 0.03);          // propellers, wake, the run toward the sun
export const RUN = (t) => Math.max(0, t - 0.93) / 0.07;           // 0 → 1 across stops 19–20 (and on)

/** zones that are worth drawing at t (the rest are hidden: draw calls, and no peeking) */
export function zoneVisible(z, t) {
  if (z === 'Z_EngineRoom') return t > 0.56 && t < 0.935;        // its hatches are the salon floor
  if (z === 'Z_EngP' || z === 'Z_EngS') return t > 0.78 && t < 0.935;
  if (z === 'Z_Cabin') return t > 0.72 && t < 0.84;
  if (z === 'Z_HeadP' || z === 'Z_HeadS') return t > 0.55 && t < 0.68;
  return true;
}

/** the lens for t: blends between the stops' FOVs */
export function fovAt(t) {
  let i = 0;
  while (i < STOPS.length - 2 && t > STOPS[i + 1].t) i++;
  const a = STOPS[i], b = STOPS[i + 1];
  const k = Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t)));
  const e = k * k * (3 - 2 * k);
  return a.fov + (b.fov - a.fov) * e;
}

/** section-cut amount and plane at t (the plane slides in from outside the hull) */
export function cutAt(t) {
  let best = null, amt = 0;
  for (const s of STOPS) {
    if (!s.cut) continue;
    const a = band(t, s.hold[0] - 0.005, s.hold[1], 0.012);
    if (a > amt) { amt = a; best = s.cut; }
  }
  return { amt, cut: best };
}

// The deck plan (minimap): which stops sit on which deck, and their rooms (from
// boat-hotspots.json feature ids) — tapping a room flies to its stop.
export const DECKS = {
  'Upper deck': [['fb_seats', 'upper-deck'], ['fb_helm', 'upper-helm'], ['stairs', 'stairs'], ['aft_ladder', 'aft-deck'], ['radar', 'mast']],
  'Main deck': [['aft_deck', 'aft-deck'], ['head_p', 'washrooms'], ['head_s', 'washrooms'], ['salon', 'salon'], ['galley', 'galley'], ['lower_helm', 'lower-helm'], ['foredeck', 'foredeck'], ['bow', 'bow'], ['transom_ladder', 'boarding']],
  'Below deck': [['engine_port', 'engine-room'], ['engine_stbd', 'engine-room'], ['fuel_tanks', 'engine-room'], ['generator', 'engine-room'], ['cabin', 'cabin'], ['propellers', 'underwater']],
};
