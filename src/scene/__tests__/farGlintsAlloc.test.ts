/**
 * farGlintsAlloc.test.ts: a frame of the far glints allocates nothing while
 * nothing changes, nor when a few shards cross 2 px (scene/
 * FarShardGlints.tsx FarGlints; review of 0b6c2e42: rebuilding the whole
 * list each such frame cost 24 KB to 830 KB a frame).
 *
 * In a file of its own, as farCullAlloc.test.ts is: the compiler, sharing what
 * it learns across a file, would otherwise leave the pass less optimised than
 * the app's.
 */
import inspector from 'node:inspector'
import { describe, expect, it } from 'vitest'
import { Group, Scene } from 'three'
import { newShard, type ShardModel } from 'sno-core/shards'
import { projScaleOf } from '../../lib/markerSize'
import { FOV } from '../camera'
import { FarCull, farCullEntry, setShard, type FarCullEntry } from '../farCull'
import { FarGlints, publishCulledGlints, type GlintEye, type GlintShard } from '../FarShardGlints'
import { farCullUnits } from '../WorldShards'

const PROJ = projScaleOf(1000, FOV)
const NOW = 100_000
const theEye = { x: 0, y: 0, z: 0 }
const glintEye: GlintEye = { x: 0, y: 0, z: 0, radPerPx: 1 / PROJ }
const at = (d: number) => { theEye.z = d; glintEye.z = d; return theEye }

function cube(name: string, extent: number): ShardModel {
  const c: [number, number, number] = [1, 0.5, 0]
  return { ...newShard(name), unit: 0, extent, mode: 'solid', vertices: [{ p: [-extent, -extent, -extent], c }, { p: [extent, extent, extent], c }, { p: [0, extent, 0], c }], faces: [[0, 1, 2]] }
}

/** A world shard's entry as PlacedShard keeps one, a glint when hidden. */
function placed(cull: FarCull, scene: Scene, shard: ShardModel, key: string, x: number): FarCullEntry {
  const e = farCullEntry(key)
  e.container = undefined
  e.scale = 1
  e.moving = false
  e.birth = undefined
  e.glint = true
  setShard(e, shard, farCullUnits(shard))
  const a = new Group(), group = new Group(), drawn = new Group()
  a.position.set(x, 0, 0)
  group.add(drawn)
  a.add(group)
  scene.add(a)
  e.at = a; e.group = group; e.drawn = drawn
  cull.add(e)
  return e
}

describe('a frame of the far glints', () => {
  const post = <T>(sess: inspector.Session, method: string, params?: object): Promise<T> =>
    new Promise((resolve, reject) => { sess.post(method, params as never, (err, r) => (err ? reject(err) : resolve(r as T))) })
  interface SampledNode { selfSize: number; children: SampledNode[] }
  /** What `run` allocated in KB, by V8's sampling heap profiler (frameAlloc.test.ts). */
  async function allocatedKb(run: () => void): Promise<number> {
    const sess = new inspector.Session()
    sess.connect()
    try {
      await post(sess, 'HeapProfiler.startSampling', { samplingInterval: 256, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true })
      run()
      const { profile } = await post<{ profile: { head: SampledNode } }>(sess, 'HeapProfiler.stopSampling')
      const sum = (n: SampledNode): number => n.selfSize + n.children.reduce((t, c) => t + sum(c), 0)
      return sum(profile.head) / 1024
    } finally {
      sess.disconnect()
    }
  }

  // 500 hidden shards (tiny at both distances), 5 that cross 2 px each frame, and 3,000 WorldShards does not mount.
  const cull = new FarCull()
  const scene = new Scene()
  for (let i = 0; i < 500; i++) placed(cull, scene, cube(`h${i}`, 0.01), `h${String(i).padStart(3, '0')}`, i * 0.37)
  // Radius 2.8 px at 600 and 0.8 at 2,000: hidden and shown again on alternate frames.
  const crossing = Array.from({ length: 5 }, (_, i) => placed(cull, scene, cube(`c${i}`, 1), `x${i}`, 40 + i * 9))
  const culled: GlintShard[] = Array.from({ length: 3000 }, (_, i) => ({ key: `u${String(i).padStart(4, '0')}`, centre: [Math.sin(i) * 300, Math.cos(i * 1.7) * 300, -500 - i], color: [1, 1, 1] }))
  const glints = new FarGlints()
  let now = NOW

  it('allocates nothing while nothing changes: 3,500 glints, 5,000 frames', async () => {
    publishCulledGlints(culled, 20)
    const run = (frames: number): void => {
      for (let f = 0; f < frames; f++) {
        now += 16
        cull.frame(at(2_000), PROJ, now)
        glints.frame(cull, glintEye, now)
      }
    }
    run(3000)
    expect(glints.used).toBe(3505)
    await allocatedKb(() => run(500))
    // 5,000 frames: under 12 KB is under 3 bytes a frame, the profiler's own.
    expect(await allocatedKb(() => run(5000))).toBeLessThan(12)
  })

  it('allocates nothing when 5 shards cross 2 px every frame, and never writes in full', async () => {
    const base = glints.buf.base
    const run = (frames: number): void => {
      for (let f = 0; f < frames; f++) {
        now += 16
        cull.frame(at(f % 2 ? 2_000 : 600), PROJ, now)
        glints.frame(cull, glintEye, now)
      }
    }
    run(3000)
    expect(crossing.every((e) => e.glintSlot >= 0) || crossing.every((e) => e.glintSlot < 0)).toBe(true)
    await allocatedKb(() => run(500))
    const kb = await allocatedKb(() => run(1000))
    const t0 = performance.now()
    run(1000)
    const ms = (performance.now() - t0) / 1000
    // Measured about 10 bytes a frame (the profiler's own share) and well under a millisecond, the size cull's pass included.
    console.log(`far glints: ${(kb * 1024 / 1000).toFixed(0)} bytes and ${ms.toFixed(3)} ms a frame with 5 crossing, 3,505 drawn`)
    expect(kb).toBeLessThan(12)
    // Never rebuilt: the clock's base is the first full write's.
    expect(glints.buf.base).toBe(base)
    expect(glints.used === 3500 || glints.used === 3505).toBe(true)
  })
})
