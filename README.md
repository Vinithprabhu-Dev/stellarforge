# Stellarforge

Real-time gravitational N-body galaxy simulation that runs in the browser.

**Stack:** TypeScript, Vite, WebGPU (WGSL compute + render pipelines), WebGL2, Web Workers.

## How it works
- **WebGPU path:** 16,384 bodies. An O(n²) softened-gravity compute shader (workgroup size 128) ping-pongs two storage buffers every frame. Bodies are drawn as instanced additive glow sprites into an `rgba16float` feedback texture (light trails), then tone-mapped with a vignette.
- **WebGL2 fallback:** the same physics runs on a Web Worker (typed arrays, transferable buffers), drawn as point sprites.
- **Canvas 2D fallback:** a light orbital starfield for browsers with neither.
- **Adaptive quality:** if FPS stays under 45, the particle count sheds automatically.
- **Interaction:** hold to forge a gravity well, swipe fast to repel. Presets: Galaxy, Collision, Cluster.
- Force an engine with `?engine=webgl` or `?engine=canvas`.

## Run
```
npm install
npm run dev
npm run build
```
