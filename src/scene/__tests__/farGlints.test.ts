/**
 * farGlints.test.ts: one glint for each world shard WorldShards no longer
 * draws for size (owner, 2026-12-15: "one glint per shard since their
 * geometry won't be drawn (too small to see)").
 *
 * Pinned here: the glints are exactly the shards left out for size, so a
 * shard in the plane and within the reach is always drawn or a glint, never
 * both and never neither; what is not seen up close (muted, drawn by the
 * tutorial's mark, unseen, another plane, past the reach) gets no glint; and
 * the buffers are reused as shards come and go.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { newShard, type ShardModel } from 'sno-core/shards'
import { GLOW_REACH, withGlow, withPointSize } from 'sno-core/glow'
import { canonicalQuaternion, viewAxes, type Position } from '../../lib/space'
import { setGuideBags } from '../../tutorial/guideBags'
import { useShards } from '../../store/useShards'
import { useMutes } from '../../store/useMutes'
import { DOT_STEP_PX, DOT_STEPS_MIN, shardColour } from '../farCull'
import { dotBuffers } from '../FarShardDots'
import { FIRST_GLINTS, writeGlints, type GlintShard } from '../FarShardGlints'
import { farCullDoublings } from '../TapTarget'
import { culledForSize, drawableShards, farGlintShards, nearEdge, placeShard } from '../WorldShards'

const axes = viewAxes(canonicalQuaternion())
const anchor: Position = { x: 1n << 60n, y: 1n << 60n, z: 1n << 60n }
const REACH = 768

/** A solid shard `extent` units each way at `unit`, in one colour. */
function cube(name: string, extent = 16, unit = 0, c: [number, number, number] = [1, 0.5, 0]): ShardModel {
  const v = (x: number, y: number, z: number) => ({ p: [x, y, z] as [number, number, number], c })
  return {
    ...newShard(name), unit, extent, mode: 'solid',
    vertices: [v(-extent, -extent, -extent), v(extent, -extent, -extent), v(0, extent, -extent), v(0, 0, extent)],
    faces: [[0, 1, 2], [0, 1, 3], [1, 2, 3], [2, 0, 3]],
  }
}

type Item = { key: string; type: 'shard'; at: Position; height: number; plane: 0 | 1; author?: string; shard: ShardModel }

/** An item at `off` gibsons (each axis) from the anchor. */
function item(key: string, shard: ShardModel, off: [bigint, bigint, bigint] = [0n, 0n, 0n], plane: 0 | 1 = 0): Item {
  return { key, type: 'shard', at: { x: anchor.x + off[0], y: anchor.y + off[1], z: anchor.z + off[2] }, height: 8, plane, shard }
}

/** A spread of sizes: small, the usual bound, large, glowing, placing an object, and at coarser units. */
const spread: Item[] = [
  item('tiny', cube('tiny', 1)),
  item('usual', cube('usual', 64)),
  item('big', cube('big', 1024)),
  item('huge', cube('huge', 4096)),
  item('glow', withGlow({ ...cube('glow', 8), mode: 'points' }, { style: 'light', radius: GLOW_REACH, strength: 80 }) as ShardModel),
  item('placer', { ...cube('placer', 8), parts: [{ ref: 'a:33331:' + 'f'.repeat(64) + ':o', at: [0, 0, 0] }] } as unknown as ShardModel),
  item('coarse', cube('coarse', 16, 10)),
  item('coarser', cube('coarser', 16, 20)),
  // Far off: 2^40 gibsons each way, inside the reach only once zoomed far out.
  item('far', cube('far', 16), [1n << 40n, 0n, 0n]),
  item('farther', cube('farther', 16), [1n << 50n, 1n << 50n, 0n]),
]

const keys = (list: ReadonlyArray<{ key: string }>): string[] => list.map((w) => w.key).sort()

afterEach(() => {
  setGuideBags(null)
})

describe('the glint set', () => {
  it('is exactly the shards left out for size: each one in reach is drawn or a glint, never both, never neither', () => {
    for (let scaleExp = 0; scaleExp <= 64; scaleExp += 3) {
      const drawn = keys(drawableShards(spread, anchor, 0, scaleExp, axes, REACH))
      const glints = keys(farGlintShards(spread, anchor, 0, scaleExp, axes, REACH))
      // Every shard in the plane within the reach, by the same placement the world uses.
      const inReach = keys(spread.filter((w) => {
        const p = placeShard(w, anchor, scaleExp, axes)
        return Number.isFinite(p.scale) && nearEdge(p) <= REACH
      }))
      const culled = keys(spread.filter((w) => culledForSize(w.shard, scaleExp)))
      expect(glints.filter((k) => drawn.includes(k)), `both at 2^${scaleExp}`).toEqual([])
      expect([...drawn, ...glints].sort(), `neither at 2^${scaleExp}`).toEqual(inReach)
      expect(glints, `glints at 2^${scaleExp}`).toEqual(inReach.filter((k) => culled.includes(k)))
    }
  })

  it('takes over at the far cull, about 22 doublings out for a shard of the usual size, and for a larger shard later', () => {
    const near = [item('usual', cube('usual', 64)), item('big', cube('big', 1024))]
    const usual = farCullDoublings()
    const big = farCullDoublings(1024)
    expect(usual).toBe(22)
    expect(big).toBeGreaterThan(usual)
    expect(keys(farGlintShards(near, anchor, 0, usual - 1, axes, REACH))).toEqual([])
    expect(keys(drawableShards(near, anchor, 0, usual - 1, axes, REACH))).toEqual(['big', 'usual'])
    expect(keys(farGlintShards(near, anchor, 0, usual, axes, REACH))).toEqual(['usual'])
    expect(keys(drawableShards(near, anchor, 0, usual, axes, REACH))).toEqual(['big'])
    expect(keys(farGlintShards(near, anchor, 0, big, axes, REACH))).toEqual(['big', 'usual'])
    expect(keys(drawableShards(near, anchor, 0, big, axes, REACH))).toEqual([])
  })

  it('is never given a shard that places objects, at any zoom', () => {
    const placer = spread.filter((w) => w.key === 'placer')
    for (let scaleExp = 0; scaleExp <= 80; scaleExp += 8) expect(farGlintShards(placer, anchor, 0, scaleExp, axes, REACH)).toEqual([])
  })

  it('puts each glint where the shard would be drawn, in its own colour', () => {
    const shard = cube('o', 4, 0, [0.2, 0.4, 0.9])
    const w = item('o', shard, [5000n, -3000n, 700n])
    const [g] = farGlintShards([w], anchor, 0, 30, axes, REACH)
    const p = placeShard(w, anchor, 30, axes)
    expect(g!.centre).toEqual(p.centre)
    expect(g!.color).toEqual(shardColour(shard))
    const c = g!.color
    expect([c[0], c[1], c[2]].map((x) => +x.toFixed(3))).toEqual([0.2, 0.4, 0.9])
  })
})

describe('what gets no glint', () => {
  const FAR = 40

  it('a shard in another plane, or past the reach', () => {
    const other = item('other', cube('other', 4), [0n, 0n, 0n], 1)
    const away = item('away', cube('away', 4), [1n << 62n, 0n, 0n])
    expect(farGlintShards([other, away], anchor, 0, FAR, axes, REACH)).toEqual([])
    // Its own plane's view does show the first.
    expect(keys(farGlintShards([other], anchor, 1, FAR, axes, REACH))).toEqual(['other'])
  })

  it('a shard the tutorial\'s mark draws in its place', () => {
    const w = item('marked', cube('marked', 4))
    expect(keys(farGlintShards([w], anchor, 0, FAR, axes, REACH))).toEqual(['marked'])
    setGuideBags(null, { drawnByMark: ['marked'] })
    expect(farGlintShards([w], anchor, 0, FAR, axes, REACH)).toEqual([])
  })

  it('a shard no one can see up close: opacity 0, or points of size 0 with no glow', () => {
    const clear = item('clear', { ...cube('clear', 4), opacity: 0 } as ShardModel)
    const nothing = item('nothing', withPointSize({ ...cube('nothing', 4), mode: 'points' } as ShardModel, 0))
    expect(farGlintShards([clear, nothing], anchor, 0, FAR, axes, REACH)).toEqual([])
  })

  it('a muted author\'s shard: the world\'s list (drawnItems) leaves it out, as it does for the shards drawn', () => {
    const muted = 'b'.repeat(64)
    const other = 'c'.repeat(64)
    const find = (id: string, author: string) => ({ eventId: id, bagId: 'f'.repeat(64), lookupId: 'e'.repeat(64), author, at: anchor, plane: 0 as const, height: 8, createdAt: 1, type: 'shard' as const, shard: cube(id, 4) })
    const was = { discovered: useShards.getState().discovered, mine: useShards.getState().mine }
    const wasMuted = useMutes.getState().muted
    try {
      useShards.setState({ discovered: { m: find('m', muted), o: find('o', other) }, mine: [] })
      useMutes.setState({ muted: { pubkeys: new Set([muted]), items: new Set() } })
      expect(keys(farGlintShards(useShards.getState().drawnItems(), anchor, 0, FAR, axes, REACH))).toEqual(['o'])
      useMutes.setState({ muted: { pubkeys: new Set(), items: new Set(['o']) } })
      expect(keys(farGlintShards(useShards.getState().drawnItems(), anchor, 0, FAR, axes, REACH))).toEqual(['m'])
    } finally {
      useShards.setState(was)
      useMutes.setState({ muted: wasMuted })
    }
  })
})

describe('the glints\' buffers', () => {
  const glint = (i: number): GlintShard => ({ key: `g${i}`, centre: [i, -i, 2 * i], color: [i / 100, 0.5, 1] })
  const list = (n: number): GlintShard[] => Array.from({ length: n }, (_, i) => glint(i))

  it('are reused while the glints fit, as shards come and go', () => {
    const buf = dotBuffers(FIRST_GLINTS)
    const { geometry, positions, colors, sizes } = buf
    for (const n of [10, 3, 0, 40, FIRST_GLINTS, 1]) {
      const now = writeGlints(list(n), buf)
      expect(now).toBe(buf)
      expect(now.geometry).toBe(geometry)
      expect(now.positions).toBe(positions)
      expect(now.colors).toBe(colors)
      expect(now.sizes).toBe(sizes)
      expect(geometry.getAttribute('position').array).toBe(positions)
      expect(geometry.drawRange.count).toBe(n)
    }
  })

  it('grow by doubling when outgrown, and are kept at that size when the glints are fewer again', () => {
    let buf = dotBuffers(FIRST_GLINTS)
    buf = writeGlints(list(FIRST_GLINTS + 1), buf)
    expect(buf.capacity).toBe(FIRST_GLINTS * 2)
    const grown = buf
    buf = writeGlints(list(300), buf)
    expect(buf.capacity).toBe(FIRST_GLINTS * 8)
    const big = buf
    for (const n of [5, 200, 0, 512]) {
      buf = writeGlints(list(n), buf)
      expect(buf).toBe(big)
    }
    expect(grown).not.toBe(big)
  })

  it('hold each glint\'s place and colour, every one the far dot at its smallest (2 CSS px)', () => {
    const buf = writeGlints(list(3), dotBuffers(FIRST_GLINTS))
    expect(Array.from(buf.positions.subarray(0, 9)).map((x) => x + 0)).toEqual([0, 0, 0, 1, -1, 2, 2, -2, 4])
    expect(Array.from(buf.colors.subarray(0, 9)).map((x) => +x.toFixed(3))).toEqual([0, 0.5, 1, 0.01, 0.5, 1, 0.02, 0.5, 1])
    expect(Array.from(buf.sizes.subarray(0, 3))).toEqual([DOT_STEPS_MIN, DOT_STEPS_MIN, DOT_STEPS_MIN])
    expect(DOT_STEPS_MIN * DOT_STEP_PX).toBe(2)
  })
})

describe('a glowing shard', () => {
  it('keeps its geometry further out by its glow\'s reach, and its glint takes over only past that', () => {
    const glow = spread.find((w) => w.key === 'glow')!
    const plain = item('plain', cube('plain', 8))
    let plainAt = -1
    let glowAt = -1
    for (let e = 0; e <= 80 && (plainAt < 0 || glowAt < 0); e++) {
      if (plainAt < 0 && farGlintShards([plain], anchor, 0, e, axes, REACH).length > 0) plainAt = e
      if (glowAt < 0 && farGlintShards([glow], anchor, 0, e, axes, REACH).length > 0) glowAt = e
    }
    expect(plainAt).toBe(farCullDoublings())
    expect(glowAt).toBeGreaterThan(plainAt)
  })
})
