// Fallback engine: CPU physics in a worker + WebGL2 point sprites.
import { Preset } from './shared';
import type { Engine } from './gpu';

export function createWebglEngine(canvas: HTMLCanvasElement): Engine | null {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false });
  if (!gl) return null;
  const g: WebGL2RenderingContext = gl;

  const MAX_N = 4096;
  let activeN = MAX_N;
  let fps = 60;
  let last = performance.now();
  let latest: Float32Array | null = null;

  const vs = `#version 300 es
  layout(location=0) in vec2 pos;
  layout(location=1) in vec2 vel;
  uniform vec2 uScale;
  out float speed;
  void main() {
    speed = length(vel);
    gl_Position = vec4(pos * uScale, 0.0, 1.0);
    gl_PointSize = 2.0 + min(speed * 2.0, 3.0);
  }`;
  const fs = `#version 300 es
  precision mediump float;
  in float speed;
  out vec4 frag;
  void main() {
    vec2 q = gl_PointCoord * 2.0 - 1.0;
    float d = length(q);
    float glow = exp(-d * d * 3.0) * (1.0 - smoothstep(0.7, 1.0, d));
    float t = clamp(speed * 0.55, 0.0, 1.0);
    vec3 c1 = vec3(0.16, 0.23, 0.62);
    vec3 c2 = vec3(0.28, 0.76, 0.98);
    vec3 c3 = vec3(1.0, 0.97, 0.88);
    vec3 col = mix(c1, c2, clamp(t * 2.0, 0.0, 1.0));
    col = mix(col, c3, clamp(t * 2.0 - 1.0, 0.0, 1.0));
    frag = vec4(col * glow * 0.22, 1.0);
  }`;

  function shader(type: number, src: string): WebGLShader {
    const s = g.createShader(type)!;
    g.shaderSource(s, src);
    g.compileShader(s);
    if (!g.getShaderParameter(s, g.COMPILE_STATUS)) throw new Error(g.getShaderInfoLog(s) ?? 'shader');
    return s;
  }
  const prog = gl.createProgram()!;
  gl.attachShader(prog, shader(gl.VERTEX_SHADER, vs));
  gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(prog);
  gl.useProgram(prog);
  const uScale = gl.getUniformLocation(prog, 'uScale');

  const vao = gl.createVertexArray()!;
  gl.bindVertexArray(vao);
  const vbo = gl.createBuffer()!;
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, MAX_N * 16, gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 16, 0);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 16, 8);

  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE);
  gl.clearColor(0.02, 0.024, 0.06, 1);

  const worker = new Worker(new URL('./sim.worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = (e: MessageEvent) => {
    if (e.data.type === 'frame') latest = e.data.data as Float32Array;
  };
  worker.postMessage({ type: 'init', n: MAX_N, preset: 'galaxy' });

  let disposed = false;

  return {
    step(attractor) {
      if (disposed) return;
      const now = performance.now();
      const frame = now - last;
      last = now;
      fps = fps * 0.95 + (1000 / Math.max(frame, 1)) * 0.05;

      worker.postMessage(attractor
        ? { type: 'attractor', x: attractor.x, y: attractor.y, strength: attractor.strength }
        : { type: 'attractor', x: 0, y: 0, strength: 0 });
      worker.postMessage({ type: 'step', dt: Math.min(frame / 1000, 1 / 30) * 0.9 });

      if (latest) {
        gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, latest);
        latest = null;
      }
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(uScale, Math.min(1, canvas.height / canvas.width), Math.min(1, canvas.width / canvas.height));
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.POINTS, 0, activeN);
    },
    setPreset(p: Preset) { worker.postMessage({ type: 'preset', preset: p }); },
    resize() { /* viewport set per-frame */ },
    stats() { return { particles: activeN, fps: Math.round(fps), engine: 'WebGL2 + worker physics' }; },
    setQualityScale(s: number) {
      activeN = Math.max(1024, Math.floor(MAX_N * s));
      worker.postMessage({ type: 'count', n: activeN });
    },
    dispose() { disposed = true; worker.terminate(); },
  };
}
