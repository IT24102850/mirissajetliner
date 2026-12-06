import { THREE } from './lib.js';

/**
 * One ocean, different hours. A preset sets the sky/sun above the surface and
 * the underwater look by camera depth. Pages pick one by name and may override
 * fields. `depth` rows: [y, fog colour, fog density, rays, snow, surface glow,
 * dome lift, exposure]; rows are interpolated by camera height.
 */
export const ENVIRONMENTS = {
  // Golden sun low on the right, amber sun path. (home, whale-watching)
  dawn: {
    sun: { elev: 2.6, azim: 152 },
    sky: { turbidity: 11, rayleigh: 0.85, mie: 0.007, mieG: 0.88 },
    clouds: true,
    water: { color: 0x0a2a36, sunColor: 0xffd59a, distortion: 3.2 },
    lights: { sun: ['#ffd2a0', 4.5], hemi: ['#a9bed2', '#0a2a36', 2.2] },
    fogAbove: { rgb: [1.05, 0.78, 0.6], density: 0.0022 },
    aboveExposure: 0.46,
    depth: [
      [0, '#1a6a8a', 0.018, 1.2, 0.5, 1.05, 1.15, 0.95],
      [-15, '#0b2a3d', 0.024, 1.25, 1.0, 0.9, 1.0, 0.95],
      [-35, '#040c14', 0.03, 0.4, 1.0, 0.7, 0.8, 0.92],
    ],
    rayTint: '#bfeeff',
    scatter: '#9fe6ff',
  },
  // Starts under water; mid-blue that never goes darker than #0b2a3d. (research, blog)
  deep: {
    sun: { elev: 38, azim: 160 },
    sky: { turbidity: 6, rayleigh: 1.2, mie: 0.005, mieG: 0.85 },
    clouds: false,
    water: { color: 0x0e3a52, sunColor: 0xfff1d6, distortion: 2.6 },
    lights: { sun: ['#fff1d6', 3.2], hemi: ['#bcd6e6', '#0e3a52', 2.0] },
    fogAbove: { rgb: [0.85, 0.92, 1.0], density: 0.0016 },
    aboveExposure: 0.4,
    depth: [
      [0, '#145a78', 0.02, 1.3, 0.7, 1.0, 1.15, 1.0],
      [-15, '#0e3a52', 0.024, 1.1, 1.0, 0.9, 1.0, 1.0],
      [-35, '#0b2a3d', 0.027, 0.6, 1.0, 0.75, 0.9, 0.98],
    ],
    rayTint: '#bfeeff',
    scatter: '#9fe6ff',
  },
  // Book-now background: a slow, even #145a78 drift; few animals, 30 fps.
  calm: {
    sun: { elev: 38, azim: 160 },
    sky: { turbidity: 6, rayleigh: 1.2, mie: 0.005, mieG: 0.85 },
    clouds: false,
    water: { color: 0x0e3a52, sunColor: 0xfff1d6, distortion: 2.0 },
    lights: { sun: ['#fff1d6', 3.2], hemi: ['#bcd6e6', '#0e3a52', 2.0] },
    fogAbove: { rgb: [0.85, 0.92, 1.0], density: 0.0016 },
    aboveExposure: 0.4,
    depth: [
      [0, '#1a6a8a', 0.02, 1.2, 0.6, 1.0, 1.15, 1.0],
      [-8, '#145a78', 0.024, 1.1, 0.8, 0.9, 1.05, 1.0],
      [-30, '#145a78', 0.026, 0.9, 0.8, 0.85, 1.0, 1.0],
    ],
    rayTint: '#bfeeff',
    scatter: '#9fe6ff',
  },
};

export function resolveEnvironment(env) {
  if (typeof env === 'string') env = { preset: env };
  const base = ENVIRONMENTS[env.preset || 'dawn'];
  if (!base) throw new Error(`unknown environment "${env.preset}"`);
  return { ...base, ...env };
}

export function sunVector({ elev, azim }) {
  return new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - elev), THREE.MathUtils.degToRad(azim));
}
