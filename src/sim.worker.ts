// CPU n-body worker: same physics as the WebGPU path, typed arrays, transferable output.
import { G, SOFTENING, PARTICLE_MASS, Preset, seedPreset } from './shared';

let p: Float32Array = new Float32Array(0);
let n = 0;
let preset: Preset = 'galaxy';
let attractor = { x: 0, y: 0, strength: 0 };

function centerMass(): number {
  return preset === 'galaxy' ? 6.0 : preset === 'collision' ? 3.0 : 0.0;
}

function step(dt: number) {
  const eps2 = SOFTENING * SOFTENING;
  const cm = centerMass();
  for (let i = 0; i < n; i++) {
    const ix = i * 4;
    const x = p[ix], y = p[ix + 1];
    let ax = 0, ay = 0;
    for (let j = 0; j < n; j++) {
      if (j === i) continue;
      const jx = j * 4;
      const dx = p[jx] - x, dy = p[jx + 1] - y;
      const r2 = dx * dx + dy * dy + eps2;
      const f = (G * PARTICLE_MASS) / (r2 * Math.sqrt(r2));
      ax += dx * f; ay += dy * f;
    }
    if (cm > 0) {
      const dx = -x, dy = -y;
      const r2 = dx * dx + dy * dy + eps2 * 4;
      const f = (G * cm) / (r2 * Math.sqrt(r2));
      ax += dx * f; ay += dy * f;
    }
    if (attractor.strength !== 0) {
      const dx = attractor.x - x, dy = attractor.y - y;
      const r2 = dx * dx + dy * dy + eps2 * 16;
      const f = (G * Math.abs(attractor.strength) * 30 * Math.sign(attractor.strength)) / (r2 * Math.sqrt(r2));
      ax += dx * f; ay += dy * f;
    }
    p[ix + 2] = (p[ix + 2] + ax * dt) * (1 - 0.012 * dt);
    p[ix + 3] = (p[ix + 3] + ay * dt) * (1 - 0.012 * dt);
  }
  for (let i = 0; i < n; i++) {
    p[i * 4] += p[i * 4 + 2] * dt;
    p[i * 4 + 1] += p[i * 4 + 3] * dt;
  }
}

self.onmessage = (e: MessageEvent) => {
  const m = e.data;
  if (m.type === 'init') {
    n = m.n;
    preset = m.preset as Preset;
    p = seedPreset(preset, n);
  } else if (m.type === 'preset') {
    preset = m.preset as Preset;
    p = seedPreset(preset, n);
  } else if (m.type === 'attractor') {
    attractor = { x: m.x, y: m.y, strength: m.strength };
  } else if (m.type === 'count') {
    if (m.n !== n) {
      n = m.n;
      p = seedPreset(preset, n);
    }
  } else if (m.type === 'step') {
    step(m.dt);
    const out = p.slice(0, n * 4);
    (self as unknown as Worker).postMessage({ type: 'frame', data: out }, [out.buffer]);
  }
};
