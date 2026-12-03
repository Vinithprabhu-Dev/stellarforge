// Last-resort engine: 2D canvas orbital starfield (no WebGPU / WebGL2).
import { Preset } from './shared';
import type { Engine } from './gpu';

interface Star { r: number; a: number; speed: number; size: number; hue: number }

export function createCanvasEngine(canvas: HTMLCanvasElement): Engine {
  const ctx = canvas.getContext('2d')!;
  const N = 900;
  let stars: Star[] = [];
  let fps = 60;
  let last = performance.now();
  let attractor: { x: number; y: number } | null = null;

  function seed() {
    stars = [];
    for (let i = 0; i < N; i++) {
      const r = 0.05 + 0.8 * Math.pow(Math.random(), 0.6);
      stars.push({
        r,
        a: Math.random() * Math.PI * 2,
        speed: (0.25 + Math.random() * 0.4) / Math.sqrt(r + 0.05),
        size: 0.6 + Math.random() * 1.6,
        hue: Math.random(),
      });
    }
  }
  seed();

  return {
    step(att) {
      const now = performance.now();
      const frame = now - last;
      last = now;
      fps = fps * 0.95 + (1000 / Math.max(frame, 1)) * 0.05;
      const dt = Math.min(frame / 1000, 1 / 30);
      attractor = att && att.strength !== 0 ? att : null;

      ctx.fillStyle = 'rgba(5, 6, 15, 0.28)';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      const cx = canvas.width / 2, cy = canvas.height / 2;
      const scale = Math.min(canvas.width, canvas.height) / 2;

      for (const s of stars) {
        s.a += s.speed * dt * 0.4;
        let x = cx + Math.cos(s.a) * s.r * scale;
        let y = cy + Math.sin(s.a) * s.r * scale;
        if (attractor) {
          const ax = cx + attractor.x * scale, ay = cy + attractor.y * scale;
          const dx = ax - x, dy = ay - y;
          const d2 = dx * dx + dy * dy + 900;
          x += (dx / d2) * 60; y += (dy / d2) * 60;
        }
        const b = 0.35 + 0.65 * Math.min(1, s.speed * 0.5);
        ctx.fillStyle = s.hue > 0.85
          ? `rgba(255, 246, 220, ${b})`
          : `rgba(${Math.round(70 + 120 * b)}, ${Math.round(140 + 90 * b)}, 255, ${b})`;
        ctx.beginPath();
        ctx.arc(x, y, s.size, 0, Math.PI * 2);
        ctx.fill();
      }
    },
    setPreset(_p: Preset) { seed(); },
    resize() { /* uses canvas dims per-frame */ },
    stats() { return { particles: N, fps: Math.round(fps), engine: 'Canvas 2D (basic fallback)' }; },
    setQualityScale(_s: number) { /* fixed */ },
    dispose() { /* nothing */ },
  };
}
