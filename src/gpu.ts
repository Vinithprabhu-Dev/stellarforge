// WebGPU engine: O(n^2) gravity in a compute shader, instanced glow-sprite
// rendering, and a ping-pong feedback buffer for light trails.

import { G, SOFTENING, PARTICLE_MASS, Preset, seedPreset, speedColor } from './shared';

const COMPUTE_WGSL = /* wgsl */`
struct Params {
  dt: f32,
  n: u32,
  attractor: vec4f, // xy pos, z strength, w unused
  center: vec4f,    // xy pos, z mass, w enabled
};
struct Particle { pos: vec2f, vel: vec2f };

@group(0) @binding(0) var<storage, read> src : array<Particle>;
@group(0) @binding(1) var<storage, read_write> dst : array<Particle>;
@group(0) @binding(2) var<uniform> params : Params;

const G : f32 = ${G};
const EPS : f32 = ${SOFTENING};
const PMASS : f32 = ${PARTICLE_MASS};

@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i >= params.n) { return; }
  var p = src[i];
  var acc = vec2f(0.0);
  for (var j = 0u; j < params.n; j = j + 1u) {
    if (j == i) { continue; }
    let d = src[j].pos - p.pos;
    let r2 = dot(d, d) + EPS * EPS;
    acc += d * (G * PMASS / (r2 * sqrt(r2)));
  }
  if (params.center.w > 0.5) {
    let d = params.center.xy - p.pos;
    let r2 = dot(d, d) + EPS * EPS * 4.0;
    acc += d * (G * params.center.z / (r2 * sqrt(r2)));
  }
  if (params.attractor.z != 0.0) {
    let d = params.attractor.xy - p.pos;
    let r2 = dot(d, d) + EPS * EPS * 16.0;
    acc += d * (G * abs(params.attractor.z) * 30.0 * sign(params.attractor.z) / (r2 * sqrt(r2)));
  }
  // mild global drag keeps the system bounded
  let v = p.vel + acc * params.dt;
  p.vel = v * (1.0 - 0.012 * params.dt);
  p.pos = p.pos + p.vel * params.dt;
  dst[i] = p;
}
`;

const DRAW_WGSL = /* wgsl */`
struct Particle { pos: vec2f, vel: vec2f };
@group(0) @binding(0) var<storage, read> parts : array<Particle>;
@group(0) @binding(1) var<uniform> view : vec4f; // xy = aspect scale

struct VOut {
  @builtin(position) pos: vec4f,
  @location(0) uv: vec2f,
  @location(1) speed: f32,
};

@vertex
fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VOut {
  var quad = array<vec2f, 6>(
    vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(-1.0, 1.0),
    vec2f(-1.0, 1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0));
  let p = parts[ii];
  let size = 0.0035 + min(length(p.vel) * 0.004, 0.004);
  var o: VOut;
  o.pos = vec4f((p.pos + quad[vi] * size * vec2f(1.0 / view.x, 1.0 / view.y)) * view.xy, 0.0, 1.0);
  o.uv = quad[vi];
  o.speed = length(p.vel);
  return o;
}

@fragment
fn fs(v: VOut) -> @location(0) vec4f {
  let d = length(v.uv);
  let glow = exp(-d * d * 3.5) * (1.0 - smoothstep(0.75, 1.0, d));
  let t = clamp(v.speed * 0.55, 0.0, 1.0);
  let c1 = vec3f(0.16, 0.23, 0.62);
  let c2 = vec3f(0.28, 0.76, 0.98);
  let c3 = vec3f(1.0, 0.97, 0.88);
  var col = mix(c1, c2, clamp(t * 2.0, 0.0, 1.0));
  col = mix(col, c3, clamp(t * 2.0 - 1.0, 0.0, 1.0));
  return vec4f(col * glow * 0.55, 1.0);
}
`;

const FADE_WGSL = /* wgsl */`
@group(0) @binding(0) var prevTex: texture_2d<f32>;
@group(0) @binding(1) var samp: sampler;

struct VOut { @builtin(position) pos: vec4f, @location(0) uv: vec2f };

@vertex
fn vs(@builtin(vertex_index) vi: u32) -> VOut {
  var quad = array<vec2f, 6>(
    vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(-1.0, 1.0),
    vec2f(-1.0, 1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0));
  var o: VOut;
  let q = quad[vi];
  o.pos = vec4f(q, 0.0, 1.0);
  o.uv = q * 0.5 + 0.5;
  return o;
}

@fragment
fn fs(v: VOut) -> @location(0) vec4f {
  let c = textureSample(prevTex, samp, v.uv);
  return vec4f(c.rgb * 0.94, 1.0);
}
`;

const BLIT_WGSL = /* wgsl */`
@group(0) @binding(0) var tex: texture_2d<f32>;
@group(0) @binding(1) var samp: sampler;

struct VOut { @builtin(position) pos: vec4f, @location(0) uv: vec2f };

@vertex
fn vs(@builtin(vertex_index) vi: u32) -> VOut {
  var quad = array<vec2f, 6>(
    vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(-1.0, 1.0),
    vec2f(-1.0, 1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0));
  var o: VOut;
  let q = quad[vi];
  o.pos = vec4f(q, 0.0, 1.0);
  o.uv = vec2f(q.x * 0.5 + 0.5, 1.0 - (q.y * 0.5 + 0.5));
  return o;
}

@fragment
fn fs(v: VOut) -> @location(0) vec4f {
  let c = textureSample(tex, samp, v.uv).rgb;
  // soft tonemap + subtle vignette
  let mapped = 1.0 - exp(-c * 1.6);
  let d = distance(v.uv, vec2f(0.5));
  let vig = 1.0 - d * d * 0.7;
  return vec4f(mapped * vig, 1.0);
}
`;

export interface Engine {
  step(attractor: { x: number; y: number; strength: number } | null): void;
  setPreset(p: Preset): void;
  resize(): void;
  stats(): { particles: number; fps: number; engine: string };
  setQualityScale(s: number): void; // 1 = full, lower sheds particles
  dispose(): void;
}

export async function createGpuEngine(canvas: HTMLCanvasElement): Promise<Engine | null> {
  if (!navigator.gpu) return null;
  let adapter: GPUAdapter | null = null;
  try {
    adapter = await navigator.gpu.requestAdapter();
  } catch { return null; }
  if (!adapter) return null;
  const device = await adapter.requestDevice();
  device.addEventListener('uncapturederror', (e) => console.error('WEBGPU ERROR', (e as GPUUncapturedErrorEvent).error.message));
  const ctx = canvas.getContext('webgpu') as GPUCanvasContext | null;
  if (!ctx) return null;
  const format = navigator.gpu.getPreferredCanvasFormat();
  ctx.configure({ device, format, alphaMode: 'opaque' });

  const MAX_N = 16384;
  let activeN = MAX_N;
  let preset: Preset = 'galaxy';
  let particles = seedPreset(preset, MAX_N);

  const mkBuf = () => device.createBuffer({
    size: MAX_N * 16,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  });
  let bufA = mkBuf();
  let bufB = mkBuf();
  device.queue.writeBuffer(bufA, 0, particles);

  const viewBuf = device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const paramBuf = device.createBuffer({ size: 64, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });

  const computeMod = device.createShaderModule({ code: COMPUTE_WGSL });
  const drawMod = device.createShaderModule({ code: DRAW_WGSL });
  const fadeMod = device.createShaderModule({ code: FADE_WGSL });
  const blitMod = device.createShaderModule({ code: BLIT_WGSL });

  const computePipe = device.createComputePipeline({
    layout: 'auto',
    compute: { module: computeMod, entryPoint: 'main' },
  });

  const trailFormat: GPUTextureFormat = 'rgba16float';
  let trailA: GPUTexture, trailB: GPUTexture;

  const sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });

  const additive: GPUBlendState = {
    color: { srcFactor: 'one', dstFactor: 'one', operation: 'add' },
    alpha: { srcFactor: 'one', dstFactor: 'one', operation: 'add' },
  };

  const drawPipe = device.createRenderPipeline({
    layout: 'auto',
    vertex: { module: drawMod, entryPoint: 'vs' },
    fragment: { module: drawMod, entryPoint: 'fs', targets: [{ format: trailFormat, blend: additive }] },
    primitive: { topology: 'triangle-list' },
  });
  const fadePipe = device.createRenderPipeline({
    layout: 'auto',
    vertex: { module: fadeMod, entryPoint: 'vs' },
    fragment: { module: fadeMod, entryPoint: 'fs', targets: [{ format: trailFormat }] },
    primitive: { topology: 'triangle-list' },
  });
  const blitPipe = device.createRenderPipeline({
    layout: 'auto',
    vertex: { module: blitMod, entryPoint: 'vs' },
    fragment: { module: blitMod, entryPoint: 'fs', targets: [{ format }] },
    primitive: { topology: 'triangle-list' },
  });

  function makeTrailTex(): GPUTexture {
    const w = Math.max(1, Math.floor(canvas.width / 2));
    const h = Math.max(1, Math.floor(canvas.height / 2));
    return device.createTexture({
      size: { width: w, height: h },
      format: trailFormat,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
  }
  trailA = makeTrailTex();
  trailB = makeTrailTex();

  const mkComputeBind = (src: GPUBuffer, dst: GPUBuffer) => device.createBindGroup({
    layout: computePipe.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: src } },
      { binding: 1, resource: { buffer: dst } },
      { binding: 2, resource: { buffer: paramBuf } },
    ],
  });
  const mkDrawBind = (buf: GPUBuffer) => device.createBindGroup({
    layout: drawPipe.getBindGroupLayout(0),
    entries: [{ binding: 0, resource: { buffer: buf } }, { binding: 1, resource: { buffer: viewBuf } }],
  });
  const mkFadeBind = (tex: GPUTexture) => device.createBindGroup({
    layout: fadePipe.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: tex.createView() },
      { binding: 1, resource: sampler },
    ],
  });
  const mkBlitBind = (tex: GPUTexture) => device.createBindGroup({
    layout: blitPipe.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: tex.createView() },
      { binding: 1, resource: sampler },
    ],
  });

  const params = new Float32Array(new ArrayBuffer(64));
  const paramsU32 = new Uint32Array(params.buffer);
  let fps = 60;
  let last = performance.now();
  let disposed = false;

  const engine: Engine = {
    step(attractor) {
      if (disposed) return;
      const now = performance.now();
      const frame = now - last;
      last = now;
      fps = fps * 0.95 + (1000 / Math.max(frame, 1)) * 0.05;

      params[0] = Math.min(frame / 1000, 1 / 30) * 0.9;
      paramsU32[1] = activeN;
      params[4] = attractor?.x ?? 0;
      params[5] = attractor?.y ?? 0;
      params[6] = attractor?.strength ?? 0;
      params[8] = 0; params[9] = 0;
      params[10] = preset === 'galaxy' ? 6.0 : preset === 'collision' ? 3.0 : 0.0;
      params[11] = preset === 'cluster' ? 0 : 1;
      device.queue.writeBuffer(paramBuf, 0, params);
      const w = canvas.width, h = canvas.height;
      device.queue.writeBuffer(viewBuf, 0, new Float32Array([Math.min(1, h / w), Math.min(1, w / h), 0, 0]));

      const enc = device.createCommandEncoder();
      // physics
      const cp = enc.beginComputePass();
      cp.setPipeline(computePipe);
      cp.setBindGroup(0, mkComputeBind(bufA, bufB));
      cp.dispatchWorkgroups(Math.ceil(activeN / 128));
      cp.end();
      // fade previous trail into B, draw particles into B
      const rp = enc.beginRenderPass({
        colorAttachments: [{
          view: trailB.createView(),
          loadOp: 'clear', clearValue: { r: 0, g: 0, b: 0, a: 1 }, storeOp: 'store',
        }],
      });
      rp.setPipeline(fadePipe);
      rp.setBindGroup(0, mkFadeBind(trailA));
      rp.draw(6);
      rp.setPipeline(drawPipe);
      rp.setBindGroup(0, mkDrawBind(bufB));
      rp.draw(6, activeN);
      rp.end();
      // blit to canvas
      const bp = enc.beginRenderPass({
        colorAttachments: [{
          view: ctx.getCurrentTexture().createView(),
          loadOp: 'clear', clearValue: { r: 0.02, g: 0.02, b: 0.05, a: 1 }, storeOp: 'store',
        }],
      });
      bp.setPipeline(blitPipe);
      bp.setBindGroup(0, mkBlitBind(trailB));
      bp.draw(6);
      bp.end();
      device.queue.submit([enc.finish()]);
      [trailA, trailB] = [trailB, trailA];
      [bufA, bufB] = [bufB, bufA];
    },
    setPreset(p) {
      preset = p;
      particles = seedPreset(p, MAX_N);
      device.queue.writeBuffer(bufA, 0, particles);
      // clear trails for a clean transition
      const enc = device.createCommandEncoder();
      for (const t of [trailA, trailB]) {
        const rp = enc.beginRenderPass({
          colorAttachments: [{ view: t.createView(), loadOp: 'clear', clearValue: { r: 0, g: 0, b: 0, a: 1 }, storeOp: 'store' }],
        });
        rp.end();
      }
      device.queue.submit([enc.finish()]);
    },
    resize() {
      trailA.destroy(); trailB.destroy();
      trailA = makeTrailTex();
      trailB = makeTrailTex();
    },
    stats() { return { particles: activeN, fps: Math.round(fps), engine: 'WebGPU compute' }; },
    setQualityScale(s) {
      activeN = Math.max(2048, Math.floor(MAX_N * s));
    },
    dispose() { disposed = true; device.destroy(); },
  };
  return engine;
}
