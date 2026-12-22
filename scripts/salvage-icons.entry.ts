/**
 * salvage-icons.entry.ts - what scripts/salvage-icons.mjs draws: the bag's pictures of Salvage I, II and III from their
 * own model (src/lib/salvage/salvageModel.ts), and the Compiler's and the Swarm Pod's hotbar pictures
 * (src/assets/compiler-head.png, swarm-pod.png) with the rings each wears laid over them, hidden where the tool stands
 * in front. The rings are drawn from where each picture was drawn, so they sit on the tool as the model wears them, and
 * the pictures themselves are not drawn again. A small painter in plain code, lit as a shard is
 * (src/scene/shardLight.tsx), so no browser and no server is needed.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { compilerModel } from '../src/lib/blueprint/compilerModel'
import { podModel } from '../src/lib/blueprint/podModel'
import { prizeGeometry } from '../src/lib/blueprint/prizeViews'
import { salvageGeometry, wornRings } from '../src/lib/salvage/salvageModel'
import { AMBIENT_SHARE, FILL_POSITION, FILL_SHARE, KEY_POSITION, KEY_SHARE } from '../src/scene/shardLight'

const ROOT = process.argv[2], OUT = process.argv[3]
const { PNG } = createRequire(join(ROOT, 'package.json'))('pngjs') as { PNG: { new (o: { width: number; height: number }): { data: Buffer }; sync: { read: (b: Buffer) => { data: Buffer; width: number }; write: (p: unknown) => Buffer } } }

type V = [number, number, number]
interface Mesh { positions: ArrayLike<number>; colors: ArrayLike<number>; index: ArrayLike<number> }
interface Eye { from: V; at: V; up: V; fov: number }
const minus = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const dot = (a: V, b: V): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const unit = (a: V): V => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l] }
const linear = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
const screen = (c: number): number => (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.min(1, c) ** (1 / 2.4) - 0.055)
const KEY = unit(KEY_POSITION), FILL = unit(FILL_POSITION)
/** Each picture drawn this many times over each way and brought down, so its edges are smooth. */
const OVER = 6

/** `meshes` seen from `eye`, `size` px square, RGBA; `hidden` ones only stand in the way. */
function draw(meshes: Mesh[], hidden: Mesh[], eye: Eye, size: number): Float64Array {
  const N = size * OVER
  const f = unit(minus(eye.at, eye.from)), r = unit(cross(f, eye.up)), u = cross(r, f)
  const k = 1 / Math.tan((eye.fov * Math.PI) / 360)
  const depth = new Float32Array(N * N).fill(Infinity), colour = new Float32Array(N * N * 3), shown = new Uint8Array(N * N)
  for (const [mesh, seen] of [...hidden.map((m) => [m, 0] as const), ...meshes.map((m) => [m, 1] as const)]) {
    const { positions: p, colors: c, index } = mesh
    for (let i = 0; i < index.length; i += 3) {
      const at = [index[i], index[i + 1], index[i + 2]]
      const w = at.map((j): V => [p[j * 3], p[j * 3 + 1], p[j * 3 + 2]])
      let n = unit(cross(minus(w[1], w[0]), minus(w[2], w[0])))
      if (dot(n, minus(eye.from, w[0])) < 0) n = [-n[0], -n[1], -n[2]]
      const light = AMBIENT_SHARE + KEY_SHARE * Math.max(0, dot(n, KEY)) + FILL_SHARE * Math.max(0, dot(n, FILL))
      const [a, b, d] = w.map((v): V => { const e = minus(v, eye.from), z = dot(e, f); return [((dot(e, r) * k) / z + 1) * N / 2, (1 - (dot(e, u) * k) / z) * N / 2, z] })
      const area = (b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0])
      if (!area || Math.min(a[2], b[2], d[2]) < 0.01) continue
      const rgb = [0, 1, 2].map((h) => linear(c[at[0] * 3 + h]) * light)
      const lo = (h: 0 | 1): number => Math.max(0, Math.floor(Math.min(a[h], b[h], d[h]))), hi = (h: 0 | 1): number => Math.min(N - 1, Math.ceil(Math.max(a[h], b[h], d[h])))
      for (let y = lo(1); y <= hi(1); y++) for (let x = lo(0); x <= hi(0); x++) {
        const X = x + 0.5, Y = y + 0.5
        const s = ((d[0] - b[0]) * (Y - b[1]) - (d[1] - b[1]) * (X - b[0])) / area, t = ((a[0] - d[0]) * (Y - d[1]) - (a[1] - d[1]) * (X - d[0])) / area
        if (s < 0 || t < 0 || s + t > 1) continue
        const z = 1 / (s / a[2] + t / b[2] + (1 - s - t) / d[2]), m = y * N + x
        if (z >= depth[m]) continue
        depth[m] = z
        shown[m] = seen
        for (let h = 0; h < 3; h++) colour[m * 3 + h] = rgb[h]
      }
    }
  }
  const out = new Float64Array(size * size * 4)
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const sum = [0, 0, 0, 0]
    for (let j = 0; j < OVER; j++) for (let i = 0; i < OVER; i++) {
      const m = (y * OVER + j) * N + x * OVER + i
      if (!shown[m]) continue
      sum[3]++
      for (let h = 0; h < 3; h++) sum[h] += screen(colour[m * 3 + h])
    }
    const q = (y * size + x) * 4
    for (let h = 0; h < 3; h++) out[q + h] = sum[3] ? (sum[h] / sum[3]) * 255 : 0
    out[q + 3] = sum[3] / (OVER * OVER)
  }
  return out
}

/** Save a drawing, over the picture `under` when given. */
function save(name: string, top: Float64Array, size: number, under?: Buffer): void {
  const png = new PNG({ width: size, height: size })
  for (let q = 0; q < size * size * 4; q += 4) {
    const a = top[q + 3], b = under ? (under[q + 3] / 255) * (1 - a) : 0
    for (let h = 0; h < 3; h++) png.data[q + h] = a + b ? Math.round((top[q + h] * a + (under ? under[q + h] : 0) * b) / (a + b)) : 0
    png.data[q + 3] = Math.round((a + b) * 255)
  }
  writeFileSync(join(OUT, name), PNG.sync.write(png))
}

/** Where compiler-head.png was drawn from: found by matching its outline and its light, block for block. */
const HAMMER = { az: -0.363, el: 0.215, roll: -0.733, far: 17.4, right: -0.806, up: -0.394, fov: 30.412 }
function hammerEye(): Eye {
  const { az, el, roll, far, right, up, fov } = HAMMER
  const e: V = [Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)]
  const r: V = [Math.cos(az), 0, -Math.sin(az)], u = cross(e, r)
  const at = [0, 1, 2].map((i) => [0, 5, 0][i] + r[i] * right + u[i] * up) as V
  return { at, from: at.map((v, i) => v + e[i] * far) as V, up: u.map((v, i) => v * Math.cos(roll) + r[i] * Math.sin(roll)) as V, fov }
}

/** Where swarm-pod.png was drawn from (scripts/swarm-pod-icon.entry.tsx). */
function podEye(g: Mesh): Eye {
  const lo: V = [Infinity, Infinity, Infinity], hi: V = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < g.positions.length; i++) { lo[i % 3] = Math.min(lo[i % 3], g.positions[i]); hi[i % 3] = Math.max(hi[i % 3], g.positions[i]) }
  const at = lo.map((v, i) => (v + hi[i]) / 2) as V
  let reach = 0
  for (let i = 0; i < g.positions.length; i += 3) reach = Math.max(reach, Math.hypot(g.positions[i] - at[0], g.positions[i + 1] - at[1], g.positions[i + 2] - at[2]))
  const far = FRAMED(reach, 30) * 0.66, dir = unit([0.9, 0.45, 0.3])
  return { at, from: at.map((v, i) => v + dir[i] * far) as V, up: [0, 1, 0], fov: 30 }
}
/** src/scene/ThumbStage.tsx framedDistance. */
const FRAMED = (reach: number, fov: number): number => (reach / Math.sin((fov / 2) * (Math.PI / 180))) * 1.08

async function main(): Promise<void> {
  // Each in the same frame, so three rings are bigger than one.
  for (const t of [1, 2, 3] as const) save(`salvage-${t}.png`, draw([salvageGeometry(t)], [], { from: [3.2, 2.5, 4.6], at: [0, t === 1 ? 0.05 : 0, 0], up: [0, 1, 0], fov: [24, 30.5, 33.5][t - 1] }, 256), 256)
  const tools = [
    { tool: 'compiler', file: 'compiler-head', model: await compilerModel(), eye: hammerEye as (g: Mesh) => Eye, tiers: [1, 2, 3] },
    { tool: 'pod', file: 'swarm-pod', model: await podModel(), eye: podEye, tiers: [2, 3] },
  ] as const
  for (const { tool, file, model, eye, tiers } of tools) {
    if (!model) throw new Error(`the ${tool}'s model did not read`)
    const under = PNG.sync.read(readFileSync(join(ROOT, `src/assets/${file}.png`)))
    const g = await prizeGeometry(model)
    for (const t of tiers) save(`${file}-salvage-${t}.png`, draw([wornRings(tool, t)], [g], eye(g), under.width), under.width, under.data)
  }
}
main().catch((e: unknown) => { console.error(e); process.exit(1) })
