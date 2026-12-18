/**
 * wall-alloc-bench.ts - how much garbage WALK's terrain walls (src/lib/terrain/walls.ts) make in a Swarm Pod
 * style barrage: 27 surveyed chunks (TERRAIN's 3 by 3 by 3), strikes clearing small boxes near chunk borders,
 * and after each strike batch every chunk's walls asked for, as the render loop's wall publisher does.
 * Not run in CI. Run:
 *
 *   npx esbuild scripts/wall-alloc-bench.ts --bundle --platform=node --format=esm --outfile=/tmp/wall-alloc-bench.mjs
 *   node --expose-gc --min-semi-space-size=256 --max-semi-space-size=256 /tmp/wall-alloc-bench.mjs
 *
 * The young generation is made big enough that no collection runs inside a batch, so the heap's growth over a
 * batch is what it allocated; typed array storage is counted apart (arrayBuffers). It also counts blockCs calls.
 */

import { TerrainWorld } from '../src/lib/terrain/world'
import { terrainWallItems } from '../src/lib/terrain/walls'
import { generate } from '../src/lib/terrain/generate'
import { chunkOf } from '../src/lib/terrain/coords'
import { EMPTY } from '../src/lib/terrain/blocks'

const gc = (globalThis as { gc?: () => void }).gc
if (!gc) throw new Error('run node with --expose-gc')

const AXES = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } } as const
const world = new TerrainWorld(chunkOf(0x1234560n, 0x2345670n, 0x3456780n, 0), AXES as never)
for (let y = -1; y < 2; y++) for (let z = -1; z < 2; z++) for (let x = -1; x < 2; x++) {
  const slot = world.slotAt(x, y, z, true)!
  const g = generate(slot.base)
  world.setBlocks(slot.key, g.blocks, g.blocks.slice())
}

let calls = 0
const blockCs = TerrainWorld.prototype.blockCs
TerrainWorld.prototype.blockCs = function (this: TerrainWorld, dx: number, dy: number, dz: number): number {
  calls++
  return blockCs.call(this, dx, dy, dz)
}

terrainWallItems(world)
let seed = 7
const rnd = (): number => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff)
const rows: Array<{ heap: number; buffers: number; calls: number; ms: number }> = []
for (let batch = 0; batch < 30; batch++) {
  // A strike batch: three small boxes cleared, each on or near a chunk border (a chunk and its neighbours change).
  for (let k = 0; k < 3; k++) {
    const x = 32 * Math.floor(rnd() * 2) + Math.floor(rnd() * 4) - 2, y = Math.floor(rnd() * 60) - 30, z = Math.floor(rnd() * 60) - 30
    for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) for (let c = 0; c < 2; c++) world.setCs(x + a, y + b, z + c, EMPTY)
  }
  gc()
  calls = 0
  const m0 = process.memoryUsage()
  const t0 = performance.now()
  terrainWallItems(world)
  // The frames after it, with nothing changed: what every frame costs.
  for (let f = 0; f < 10; f++) terrainWallItems(world)
  const t1 = performance.now()
  const m1 = process.memoryUsage()
  rows.push({ heap: m1.heapUsed - m0.heapUsed, buffers: m1.arrayBuffers - m0.arrayBuffers, calls, ms: t1 - t0 })
}
const avg = (k: 'heap' | 'buffers' | 'calls' | 'ms'): number => rows.reduce((s, r) => s + r[k], 0) / rows.length
console.log(JSON.stringify({
  batches: rows.length,
  heapBytesPerBatch: Math.round(avg('heap')),
  arrayBufferBytesPerBatch: Math.round(avg('buffers')),
  blockCsCallsPerBatch: Math.round(avg('calls')),
  msPerBatch: +avg('ms').toFixed(2),
}))
