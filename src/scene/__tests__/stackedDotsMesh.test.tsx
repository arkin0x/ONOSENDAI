/**
 * stackedDotsMesh.test.tsx: when ShardMesh draws a world shard's vertex dots
 * one per place (scene/stackedDots.ts), in the real scene graph (R3F, no
 * WebGL).
 *
 * - A shard found this session merges its dots once it has decoded in: its
 *   birth stays set for the whole session (useCeremony `births`), so the
 *   birth alone must not keep it at one dot per corner. Nothing here reads
 *   what this device has seen before (`onosendai:seen`): a save of that
 *   failing at quota changes nothing.
 * - A placed object drawn many times shares one merged dots geometry, as it
 *   shares its other buffers (placedBuffers.ts).
 * - The placing ghost keeps its corners' own dots: it is cut again at every
 *   cursor step.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { createElement } from 'react'
import type { BufferGeometry, Object3D, Points } from 'three'
import { newShard, type ShardModel } from 'sno-core/shards'
import { r3fRoot, type R3fRoot } from '../../test/r3fRoot'
import { SHARD_DECODE_MS } from '../../lib/decode'
import { ShardMesh, buildPlaced, decodedAt } from '../ShardMesh'
import { placedBuffers } from '../placedBuffers'

/** A cube, every face its own colour: 36 corners on 8 places. */
function paintedCube(name = 'painted'): ShardModel {
  const vertices: ShardModel['vertices'] = []
  for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) vertices.push({ p: [x, y, z], c: [1, 1, 1] })
  const faces: [number, number, number][] = [[0, 2, 6], [0, 6, 4], [1, 5, 7], [1, 7, 3], [0, 1, 3], [0, 3, 2], [4, 6, 7], [4, 7, 5], [0, 4, 5], [0, 5, 1], [2, 3, 7], [2, 7, 6]]
  const facecolors = faces.map((_, i) => [i / 12, 0.5, 1 - i / 12] as [number, number, number])
  return { ...newShard(name), unit: 0, extent: 1, mode: 'solid', vertices, faces, facecolors }
}

/** Every vertex-dot points object drawn (not the hidden tap copy). */
function dots(scene: Object3D): Points[] {
  const out: Points[] = []
  scene.traverse((o) => { if ((o as Points).isPoints && o.name === '' && o.userData.lodDetail === true) out.push(o as Points) })
  return out
}
const merged = (g: BufferGeometry): boolean => g.getAttribute('aStack') !== undefined
const count = (g: BufferGeometry): number => g.getAttribute('position').count

let r: R3fRoot | null = null
afterEach(async () => { await r?.unmount(); r = null })

async function draw(props: Record<string, unknown>): Promise<R3fRoot> {
  r = await r3fRoot({ width: 800, height: 600 })
  await r.render(createElement('group', null, createElement(ShardMesh, { shard: paintedCube(), world: true, ...props })))
  await r.frame()
  return r
}

describe('a shard found this session', () => {
  it('decoded once SHARD_DECODE_MS has passed since its birth, however long ago that was', () => {
    expect(decodedAt(undefined, 0)).toBe(true)
    expect(decodedAt(1000, 1000 + SHARD_DECODE_MS - 1)).toBe(false)
    expect(decodedAt(1000, 1000 + SHARD_DECODE_MS)).toBe(true)
    expect(decodedAt(1000, 1000 + 3_600_000)).toBe(true)
  })

  it('found long ago this session (its birth still set): one dot per place', async () => {
    const root = await draw({ birth: performance.now() - SHARD_DECODE_MS - 1000 })
    const [d] = dots(root.state().scene)
    expect(merged(d.geometry)).toBe(true)
    expect(count(d.geometry)).toBe(8)
  })

  it('found just now: one dot per corner while it decodes in, then one per place the moment it is done', async () => {
    const root = await draw({ birth: performance.now() })
    expect(merged(dots(root.state().scene)[0].geometry)).toBe(false)
    expect(count(dots(root.state().scene)[0].geometry)).toBe(36)
    await new Promise((done) => setTimeout(done, SHARD_DECODE_MS + 100))
    await root.frame()
    const [d] = dots(root.state().scene)
    expect(merged(d.geometry)).toBe(true)
    expect(count(d.geometry)).toBe(8)
  }, 10_000)

  it('never found this session: one dot per place from the first frame', async () => {
    const root = await draw({})
    expect(merged(dots(root.state().scene)[0].geometry)).toBe(true)
  })
})

describe('what keeps its corners\' own dots', () => {
  it('the placing ghost', async () => {
    const root = await draw({ ghost: true })
    expect(merged(dots(root.state().scene)[0].geometry)).toBe(false)
  })

  it('anything off the world (the bench, a picture)', async () => {
    const root = await draw({ world: false })
    expect(merged(dots(root.state().scene)[0].geometry)).toBe(false)
  })
})

describe('a placed object drawn many times', () => {
  it('builds its merged dots once, kept with its other shared buffers and let go with them', () => {
    const model = paintedCube('part')
    const canvas = {}
    const a = placedBuffers(model, canvas, () => buildPlaced(model))
    const b = placedBuffers(model, canvas, () => buildPlaced(model))
    expect(a).toBe(b)
    const g = a.dots()!
    expect(merged(g)).toBe(true)
    expect(b.dots()).toBe(g)
    expect(a.geometries()).toContain(g)
  })

  it('every placement draws the same dots geometry', async () => {
    r = await r3fRoot({ width: 800, height: 600 })
    const model = paintedCube('shared')
    await r.render(createElement('group', null,
      ...[0, 1, 2].map((i) => createElement(ShardMesh, { key: i, shard: model, world: true, placed: true }))))
    await r.frame()
    const all = dots(r.state().scene)
    expect(all.length).toBe(3)
    expect(merged(all[0].geometry)).toBe(true)
    expect(all[1].geometry).toBe(all[0].geometry)
    expect(all[2].geometry).toBe(all[0].geometry)
  })
})
