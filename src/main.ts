import { createGpuEngine, Engine } from './gpu';
import { createWebglEngine } from './webgl';
import { createCanvasEngine } from './canvas2d';
import { Preset } from './shared';

const canvas = document.getElementById('view') as HTMLCanvasElement;
const statsEl = document.getElementById('stats')!;
const badgeEl = document.getElementById('engine-badge')!;
const hintEl = document.getElementById('hint')!;
const noteEl = document.getElementById('fallback-note')!;

function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.floor(canvas.clientWidth * dpr);
  canvas.height = Math.floor(canvas.clientHeight * dpr);
}
resize();

async function boot() {
  let engine: Engine | null = null;
  const force = new URLSearchParams(location.search).get('engine');
  try {
    engine = force === 'webgl' || force === 'canvas' ? null : await createGpuEngine(canvas);
  } catch (e) {
    console.warn('WebGPU init failed, falling back', e);
    engine = null;
  }
  if (!engine) {
    try { engine = force === 'canvas' ? null : createWebglEngine(canvas); } catch { engine = null; }
  }
  if (!engine) {
    engine = createCanvasEngine(canvas);
    noteEl.style.display = 'block';
    noteEl.textContent = 'This browser has no WebGPU or WebGL2, so you are seeing the basic starfield. Try Chrome, Edge or a recent Safari for the full simulation.';
  }

  badgeEl.textContent = engine.stats().engine;

  // --- pointer interaction: world coords in [-aspect, aspect] x [-1, 1] ---
  let attractor: { x: number; y: number; strength: number } | null = null;
  let downAt = 0;
  let lastX = 0, lastY = 0;
  let lastT = 0;

  function toWorld(clientX: number, clientY: number) {
    const r = canvas.getBoundingClientRect();
    const nx = ((clientX - r.left) / r.width) * 2 - 1;
    const ny = -(((clientY - r.top) / r.height) * 2 - 1);
    const aspect = r.width / r.height;
    // sim space: y in [-1,1], x in [-aspect, aspect]... compress to square sim space
    return { x: nx * Math.min(aspect, 1), y: ny * Math.min(1 / aspect, 1) * aspect / Math.max(aspect, 1) || ny };
  }
  // simpler: sim draws in clip space [-1,1] both axes; map directly
  function toClip(clientX: number, clientY: number) {
    const r = canvas.getBoundingClientRect();
    const sx = Math.min(1, r.height / r.width), sy = Math.min(1, r.width / r.height);
    return {
      x: (((clientX - r.left) / r.width) * 2 - 1) / sx,
      y: (-(((clientY - r.top) / r.height) * 2 - 1)) / sy,
    };
  }
  void toWorld;

  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    downAt = performance.now();
    const p = toClip(e.clientX, e.clientY);
    lastX = p.x; lastY = p.y; lastT = performance.now();
    attractor = { x: p.x, y: p.y, strength: 1 };
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!attractor) return;
    const p = toClip(e.clientX, e.clientY);
    const now = performance.now();
    const dt = Math.max(now - lastT, 1);
    const vx = (p.x - lastX) / dt, vy = (p.y - lastY) / dt;
    const speed = Math.sqrt(vx * vx + vy * vy);
    // fast swipes repel (fling), slow holds attract
    attractor.x = p.x;
    attractor.y = p.y;
    attractor.strength = speed > 0.004 ? -0.8 : 1;
    lastX = p.x; lastY = p.y; lastT = now;
  });
  const release = () => { attractor = null; void downAt; };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);

  // --- presets ---
  const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>('#presets button'));
  for (const b of buttons) {
    b.addEventListener('click', () => {
      buttons.forEach((x) => x.classList.toggle('active', x === b));
      engine!.setPreset(b.dataset.preset as Preset);
    });
  }

  window.addEventListener('resize', () => { resize(); engine!.resize(); });

  // --- adaptive quality ---
  let lowStreak = 0;
  let quality = 1;
  let statTick = 0;

  function frame() {
    engine!.step(attractor);
    const s = engine!.stats();
    if (++statTick % 15 === 0) {
      statsEl.innerHTML = `<b>${s.particles.toLocaleString()}</b> particles<br><b>${s.fps}</b> fps`;
    }
    if (s.fps < 45 && quality > 0.15) {
      if (++lowStreak > 90) {
        quality *= 0.7;
        engine!.setQualityScale(quality);
        lowStreak = 0;
      }
    } else {
      lowStreak = Math.max(0, lowStreak - 2);
    }
    requestAnimationFrame(frame);
  }
  hintEl.style.opacity = '1';
  requestAnimationFrame(frame);
}

boot();
