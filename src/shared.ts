// Shared simulation constants, presets and helpers used by every engine path.

export const G = 1.0;            // gravitational constant (sim units)
export const SOFTENING = 0.015;  // Plummer softening length
export const CENTER_MASS = 6.0;  // galaxy preset central mass
export const PARTICLE_MASS = 0.0004;

export type Preset = 'galaxy' | 'collision' | 'cluster';

export interface SimParams {
  dt: number;
  attractorX: number;
  attractorY: number;
  attractorStrength: number; // 0 = off
}

/** Fill a particle buffer with a preset. Layout: [x, y, vx, vy] * n */
export function seedPreset(preset: Preset, n: number): Float32Array<ArrayBuffer> {
  const p = new Float32Array(n * 4);
  if (preset === 'galaxy') {
    seedDisk(p, 0, n, 0, 0, 0.75, CENTER_MASS, 1);
  } else if (preset === 'collision') {
    const half = n >> 1;
    seedDisk(p, 0, half, -0.45, 0.1, 0.32, CENTER_MASS * 0.28, 1, 0.55, 0.05);
    seedDisk(p, half, n, 0.45, -0.1, 0.32, CENTER_MASS * 0.28, -1, -0.55, -0.05);
  } else {
    // cluster: cold spherical cloud, no central mass, gentle global rotation
    for (let i = 0; i < n; i++) {
      const r = 0.6 * Math.pow(Math.random(), 0.4);
      const a = Math.random() * Math.PI * 2;
      const x = r * Math.cos(a), y = r * Math.sin(a);
      const v = 0.12 + Math.random() * 0.08;
      p[i * 4] = x; p[i * 4 + 1] = y;
      p[i * 4 + 2] = -y / (r + 1e-4) * v; p[i * 4 + 3] = x / (r + 1e-4) * v;
    }
  }
  return p;
}

function seedDisk(
  p: Float32Array<ArrayBuffer>, from: number, to: number,
  cx: number, cy: number, radius: number, centerMass: number, spin: number,
  bulkVx = 0, bulkVy = 0,
) {
  const count = to - from;
  for (let i = from; i < to; i++) {
    // density profile ~ exponential disk
    const r = radius * Math.pow(Math.random(), 0.62) + 0.035;
    // 4 spiral arms: bias angle by radius
    const arm = (i % 4) * (Math.PI / 2);
    const a = arm + r * 3.2 + (Math.random() - 0.5) * 0.55;
    const x = cx + r * Math.cos(a);
    const y = cy + r * Math.sin(a);
    // circular orbit speed around enclosed mass, with jitter
    const v = Math.sqrt((G * centerMass) / r) * (0.82 + Math.random() * 0.3);
    const tx = -Math.sin(a) * spin, ty = Math.cos(a) * spin;
    p[i * 4] = x;
    p[i * 4 + 1] = y;
    p[i * 4 + 2] = tx * v + bulkVx + (Math.random() - 0.5) * 0.06;
    p[i * 4 + 3] = ty * v + bulkVy + (Math.random() - 0.5) * 0.06;
    void count;
  }
}

/** Speed -> color. Returns [r,g,b] 0..1, deep indigo -> cyan -> white-hot. */
export function speedColor(t: number): [number, number, number] {
  const c1 = [0.16, 0.23, 0.62], c2 = [0.28, 0.76, 0.98], c3 = [1.0, 0.97, 0.88];
  if (t < 0.5) {
    const u = t / 0.5;
    return [c1[0] + (c2[0] - c1[0]) * u, c1[1] + (c2[1] - c1[1]) * u, c1[2] + (c2[2] - c1[2]) * u];
  }
  const u = (t - 0.5) / 0.5;
  return [c2[0] + (c3[0] - c2[0]) * u, c2[1] + (c3[1] - c2[1]) * u, c2[2] + (c3[2] - c2[2]) * u];
}
