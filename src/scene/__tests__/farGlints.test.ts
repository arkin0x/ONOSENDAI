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
import { createElement } from 'react'
import { Euler, Group, Quaternion, Vector3, type BufferAttribute, type Points } from 'three'
import { projScaleOf } from '../../lib/markerSize'
import { r3fRoot } from '../../test/r3fRoot'
import { FOV } from '../camera'
import { DOT_STEP_PX, DOT_STEPS_MIN, FarCull, farCullEntry, setShard, shardColour, type FarCullEntry } from '../farCull'
import { FIRST_GLINTS, FarGlints, GLINT_CHANGES_MAX, GLINT_CLOCK_SPAN, publishCulledGlints, GLINT_FLARE_GLSL, GLINT_RAMP_MS, GROUP_PX, glintClock, MAX_CATCHES, STAR_PX, glintBuffers, glintCatches, glintFlare, glintMaterial, glintRamp, groupGlints, writeGlints, type GlintBuffers, type GlintEye, type GlintShard } from '../FarShardGlints'
import { glintsRamping } from '../glintRamp'
import { FarShardDots } from '../FarShardDots'
import { DOTS_ORDER } from '../shardFaces'
import { GLINT_LIFT_GLSL, MAX_BLOCK_SHELLS, blockShells, glintLiftShare } from '../blockShells'
import { farCullDoublings } from '../TapTarget'
import { culledForSize, drawableShards, farCullUnits, farGlintShards, nearEdge, placeShard } from '../WorldShards'

/** The attributes a glint writes. */
const ATTRS = ['position', 'aColor', 'aSteps', 'aCatch0', 'aCatch1', 'aCatch2', 'aBirth'] as const

/** A shuffle key for a string. */
function fnvLike(s: string): number { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0 }

/** GLSL's smoothstep, for running the shader's text. */
function smoothstepRef(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)))
  return t * t * (3 - 2 * t)
}

/** The id newShard gives a shard named `name` in these fixtures: the shard's own (cube keeps newShard's id). */
const ids = new Map<string, string>()
function cubeId(name: string): string { return ids.get(name)! }

const axes = viewAxes(canonicalQuaternion())
const anchor: Position = { x: 1n << 60n, y: 1n << 60n, z: 1n << 60n }
const REACH = 768

/** A solid shard `extent` units each way at `unit`, in one colour. */
function cube(name: string, extent = 16, unit = 0, c: [number, number, number] = [1, 0.5, 0]): ShardModel {
  const v = (x: number, y: number, z: number) => ({ p: [x, y, z] as [number, number, number], c })
  const base = newShard(name)
  ids.set(name, base.id)
  return {
    ...base, unit, extent, mode: 'solid',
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
  const versions = (b: GlintBuffers): number[] => ATTRS.map((a) => (b.geometry.getAttribute(a) as BufferAttribute).version)

  it('are reused while the glints fit, as shards come and go', () => {
    const buf = glintBuffers(FIRST_GLINTS)
    const { geometry, positions, colors, sizes, catches } = buf
    for (const n of [10, 3, 0, 40, FIRST_GLINTS, 1]) {
      const now = writeGlints(list(n), buf)
      expect(now).toBe(buf)
      expect(now.geometry).toBe(geometry)
      expect(now.positions).toBe(positions)
      expect(now.colors).toBe(colors)
      expect(now.sizes).toBe(sizes)
      expect(now.catches).toBe(catches)
      expect(geometry.getAttribute('position').array).toBe(positions)
      expect(geometry.drawRange.count).toBe(n)
    }
  })

  it('send only the part in use', () => {
    const buf = writeGlints(list(5), glintBuffers(FIRST_GLINTS))
    for (const a of ATTRS) {
      const attr = buf.geometry.getAttribute(a) as BufferAttribute
      expect(attr.updateRanges, a).toEqual([{ start: 0, count: 5 * attr.itemSize }])
    }
  })

  it('are not written at all when there were no glints and are none', () => {
    const buf = glintBuffers(FIRST_GLINTS)
    const before = versions(buf)
    writeGlints([], buf)
    expect(versions(buf)).toEqual(before)
    writeGlints(list(2), buf)
    const some = versions(buf)
    expect(some.every((v, i) => v > before[i]!)).toBe(true)
    // From some to none is written (the draw range goes to 0); none to none again is not.
    writeGlints([], buf)
    expect(buf.geometry.drawRange.count).toBe(0)
    const none = versions(buf)
    writeGlints([], buf)
    expect(versions(buf)).toEqual(none)
  })

  it('grow by doubling when outgrown, and are kept at that size when the glints are fewer again', () => {
    let buf = glintBuffers(FIRST_GLINTS)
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

  it('hold each glint\'s place, colour and catch lines, every one the far dot at its smallest (2 CSS px)', () => {
    const buf = writeGlints(list(3), glintBuffers(FIRST_GLINTS))
    expect(Array.from(buf.positions.subarray(0, 9)).map((x) => x + 0)).toEqual([0, 0, 0, 1, -1, 2, 2, -2, 4])
    expect(Array.from(buf.colors.subarray(0, 9)).map((x) => +x.toFixed(3))).toEqual([0, 0.5, 1, 0.01, 0.5, 1, 0.02, 0.5, 1])
    expect(Array.from(buf.sizes.subarray(0, 3))).toEqual([DOT_STEPS_MIN, DOT_STEPS_MIN, DOT_STEPS_MIN])
    expect(DOT_STEPS_MIN * DOT_STEP_PX).toBe(2)
    const c = glintCatches('g1')
    for (let k = 0; k < MAX_CATCHES; k++) expect(Array.from(buf.catches[k]!.subarray(4, 8))).toEqual(Array.from(c.subarray(k * 4, k * 4 + 4)))
  })
})

describe('the flare', () => {
  const keysN = Array.from({ length: 200 }, (_, i) => (i * 2654435761 >>> 0).toString(16).padStart(64, '0'))
  /** A desktop's aspect and a tall phone's. */
  const ASPECTS = [1440 / 900, 390 / 844]
  /** How far the screen reaches along a line's normal at `angle`, at `aspect`. */
  const reach = (angle: number, aspect: number) => Math.abs(Math.cos(angle)) * aspect + Math.abs(Math.sin(angle))
  /** The point of catch `k` nearest the screen's centre. */
  const onLine = (c: Float32Array, k: number, aspect: number): [number, number] => {
    const a = c[k * 4]!, o = c[k * 4 + 1]! * reach(a, aspect)
    return [o * Math.cos(a), o * Math.sin(a)]
  }

  it('the shader\'s text and glintFlare give the same answers', () => {
    // GLINT_FLARE_GLSL run as JavaScript: its types dropped, its built-ins named.
    const js = GLINT_FLARE_GLSL
      .replace(/\b(?:float|vec2|vec4)\s+(\w+)\s*\(/g, 'function $1(')
      .replace(/\b(?:float|vec2|vec4)\s+(\w+)/g, '$1')
      .replace(/\b(abs|cos|sin)\(/g, 'Math.$1(')
    const run = new Function('smoothstep', `${js}\nreturn glintFlare`)(smoothstepRef) as (p: { x: number; y: number }, a: object, b: object, c: object, aspect: number) => number
    const v4 = (c: Float32Array, k: number) => ({ x: c[k * 4]!, y: c[k * 4 + 1]!, z: c[k * 4 + 2]!, w: c[k * 4 + 3]! })
    let flared = 0
    for (const aspect of ASPECTS) {
      for (const key of keysN) {
        const c = glintCatches(key)
        for (let i = 0; i < 40; i++) {
          const x = Math.sin(i * 12.9898) * aspect, y = Math.cos(i * 78.233)
          const a = glintFlare(x, y, c, aspect)
          const b = run({ x, y }, v4(c, 0), v4(c, 1), v4(c, 2), aspect)
          expect(Math.abs(a - b)).toBeLessThan(1e-9)
          if (a > 0) flared++
        }
        const [x, y] = onLine(c, 0, aspect)
        expect(Math.abs(glintFlare(x, y, c, aspect) - run({ x, y }, v4(c, 0), v4(c, 1), v4(c, 2), aspect))).toBeLessThan(1e-9)
      }
    }
    expect(flared).toBeGreaterThan(0)
  })

  it('is a full star on a glint\'s first catch line, and 0 away from all of them', () => {
    for (const aspect of ASPECTS) {
      for (const key of keysN.slice(0, 50)) {
        const c = glintCatches(key)
        const [px, py] = onLine(c, 0, aspect)
        expect(glintFlare(px, py, c, aspect)).toBeCloseTo(1, 5)
        // Far off every line: a point.
        const far = (x: number, y: number) => [0, 1, 2].every((k) => c[k * 4 + 3] === 0 || Math.abs(x * Math.cos(c[k * 4]!) + y * Math.sin(c[k * 4]!) - c[k * 4 + 1]! * reach(c[k * 4]!, aspect)) >= c[k * 4 + 2]!)
        let found = 0
        for (let i = 0; i < 200 && found < 5; i++) {
          const x = Math.sin(i * 3.1) * aspect * 0.95, y = Math.cos(i * 1.7) * 0.95
          if (!far(x, y)) continue
          expect(glintFlare(x, y, c, aspect)).toBe(0)
          found++
        }
        expect(found).toBeGreaterThan(0)
      }
    }
  })

  it('every catch line crosses the screen, a tall phone\'s too, so every glint can flare', () => {
    for (const aspect of [...ASPECTS, 0.3, 3]) {
      for (let i = 0; i < 300; i++) {
        const c = glintCatches(`shard-${i}`)
        for (let k = 0; k < MAX_CATCHES; k++) {
          const strength = c[k * 4 + 3]!
          if (strength === 0) continue
          // Along the line, some place on screen is its full catch.
          const [px, py] = onLine(c, k, aspect)
          const tx = -Math.sin(c[k * 4]!), ty = Math.cos(c[k * 4]!)
          let best = 0
          for (let t = -4; t <= 4; t += 0.005) {
            const x = px + t * tx, y = py + t * ty
            if (Math.abs(x) > aspect || Math.abs(y) > 1) continue
            const one = new Float32Array(12)
            one.set(c.subarray(k * 4, k * 4 + 4))
            one[6] = 1; one[10] = 1
            best = Math.max(best, glintFlare(x, y, one, aspect))
          }
          expect(best, `shard-${i} line ${k} at aspect ${aspect}`).toBeCloseTo(strength, 3)
        }
      }
    }
  })

  it('leaves most of the screen a point: a glint is a star over a small share of where it can stand', () => {
    for (const aspect of ASPECTS) {
      let star = 0, total = 0
      for (const key of keysN) {
        const c = glintCatches(key)
        for (let y = -0.95; y <= 0.95; y += 0.05) for (let x = -aspect * 0.97; x <= aspect * 0.97; x += 0.05) { total++; if (glintFlare(x, y, c, aspect) > 0) star++ }
      }
      expect(star / total).toBeGreaterThan(0.01)
      expect(star / total).toBeLessThan(0.2)
    }
  })

  it('rises and falls smoothly as a glint crosses its line: no step between nearby places', () => {
    const c = glintCatches(keysN[3]!)
    const [px, py] = onLine(c, 0, 1)
    const nx = Math.cos(c[0]!), ny = Math.sin(c[0]!)
    let last = glintFlare(px - 0.2 * nx, py - 0.2 * ny, c)
    for (let t = -0.2; t <= 0.2; t += 0.001) {
      const f = glintFlare(px + t * nx, py + t * ny, c)
      expect(Math.abs(f - last)).toBeLessThan(0.05)
      last = f
    }
  })
})

describe('easing in', () => {
  it('is 0 at birth and the whole flare from GLINT_RAMP_MS, rising smoothly between', () => {
    expect(glintRamp(0)).toBe(0)
    expect(glintRamp(-50)).toBe(0)
    expect(glintRamp(GLINT_RAMP_MS)).toBe(1)
    expect(glintRamp(GLINT_RAMP_MS * 10)).toBe(1)
    let last = 0
    for (let t = 0; t <= GLINT_RAMP_MS; t += 5) {
      const r = glintRamp(t)
      expect(r).toBeGreaterThanOrEqual(last)
      expect(r - last).toBeLessThan(0.05)
      last = r
    }
    // The shader's ramp is the same smoothstep.
    expect(glintMaterial().vertexShader).toContain('smoothstep(0.0, uRampMs, uNow - aBirth)')
  })

  it('starts when a glint appears and when the zoom changes; a glint that stays keeps its birth', () => {
    const g = (key: string): GlintShard => ({ key, centre: [0, 0, 0], color: [1, 1, 1] })
    // Births are written as ms from the write (the clock's base).
    let buf = writeGlints([g('a'), g('b')], glintBuffers(FIRST_GLINTS), { now: 1000, zoom: 22 })
    expect(Array.from(buf.births.subarray(0, 2))).toEqual([0, 0])
    expect(glintsRamping(1000 + GLINT_RAMP_MS - 1)).toBe(true)
    buf = writeGlints([g('b'), g('a'), g('c')], buf, { now: 2000, zoom: 22 })
    expect(Array.from(buf.births.subarray(0, 3))).toEqual([-1000, -1000, 0])
    expect(glintsRamping(2000 + GLINT_RAMP_MS - 1)).toBe(true)
    expect(glintsRamping(2000 + GLINT_RAMP_MS)).toBe(false)
    buf = writeGlints([g('b'), g('a'), g('c')], buf, { now: 3000, zoom: 23 })
    expect(Array.from(buf.births.subarray(0, 3))).toEqual([0, 0, 0])
    // Gone and back: born again.
    buf = writeGlints([g('a')], buf, { now: 4000, zoom: 23 })
    buf = writeGlints([g('a'), g('b')], buf, { now: 5000, zoom: 23 })
    expect(Array.from(buf.births.subarray(0, 2))).toEqual([-2000, 0])
  })

  it('works the same after 30 days up: the clock counts from the last write, small and whole', () => {
    const DAY = 86_400_000
    const base = 30 * DAY + 0.37
    const buf = writeGlints([{ key: 'a', centre: [0, 0, 0], color: [1, 1, 1] }], glintBuffers(FIRST_GLINTS), { now: base, zoom: 1 })
    expect(buf.births[0]).toBe(0)
    for (const t of [0, 1, 100, 175, 349, 350, 400]) {
      // As the GPU sees them: floats.
      const age = Math.fround(glintClock(base + t + 0.37, buf.base)) - Math.fround(buf.births[0]!)
      expect(Math.abs(glintRamp(age) - glintRamp(t))).toBeLessThan(0.01)
    }
    // Held small and never below 0, however long since the write.
    expect(glintClock(base + 90 * DAY, buf.base)).toBe(GLINT_CLOCK_SPAN)
    expect(glintClock(base - 5, buf.base)).toBe(0)
    expect(Number.isInteger(glintClock(base + 123.9, buf.base))).toBe(true)
  })
})

describe('glints stacked on one spot', () => {
  const eye: GlintEye = { x: 0, y: 0, z: 10, radPerPx: 1 / projScaleOf(900, FOV) }
  const stack = Array.from({ length: 30 }, (_, i): GlintShard => ({ key: `town-${i}`, centre: [1e-6 * i, -1e-6 * i, 0], color: [1, 1, 1] }))

  it('flare as one: at any place on screen, at most one of 30 is a star', () => {
    const buf = writeGlints(stack, glintBuffers(FIRST_GLINTS), { eye })
    const own = (i: number): Float32Array => {
      const out = new Float32Array(12)
      for (let k = 0; k < MAX_CATCHES; k++) out.set(buf.catches[k]!.subarray(i * 4, i * 4 + 4), k * 4)
      return out
    }
    let somewhere = 0
    for (const aspect of [1.6, 0.46]) {
      for (let y = -0.98; y <= 0.98; y += 0.02) {
        for (let x = -aspect; x <= aspect; x += 0.02) {
          let stars = 0
          for (let i = 0; i < stack.length; i++) if (glintFlare(x, y, own(i), aspect) > 0) stars++
          expect(stars).toBeLessThanOrEqual(1)
          if (stars) somewhere++
        }
      }
    }
    // The leader still flares.
    expect(somewhere).toBeGreaterThan(0)
  })

  const leaderOf = (buf: GlintBuffers, list: GlintShard[]): string[] => list.filter((_, i) => buf.catches[0]![i * 4 + 3]! > 0).map((g) => g.key)

  it('keep the same leader, the lowest key, however the list is ordered or written again', () => {
    let buf = writeGlints(stack, glintBuffers(FIRST_GLINTS), { now: 1000, zoom: 25, eye })
    expect(leaderOf(buf, stack)).toEqual(['town-0'])
    const shuffled = [...stack].sort((a, b) => (fnvLike(a.key) - fnvLike(b.key)))
    buf = writeGlints(shuffled, buf, { now: 2000, zoom: 25, eye })
    expect(leaderOf(buf, shuffled)).toEqual(['town-0'])
    // Its birth kept: no new ease, no pop.
    expect(buf.births[shuffled.findIndex((g) => g.key === 'town-0')]).toBe(-1000)
  })

  it('ease in again when the leader changes, never take over at full flare', () => {
    let buf = writeGlints(stack, glintBuffers(FIRST_GLINTS), { now: 1000, zoom: 25, eye })
    const rest = stack.slice(1)
    buf = writeGlints(rest, buf, { now: 5000, zoom: 25, eye })
    expect(leaderOf(buf, rest)).toEqual(['town-1'])
    // The new leader is born now (0 from the write), not 4 s ago.
    expect(buf.births[0]).toBe(0)
    expect(glintRamp(Math.fround(glintClock(5000, buf.base)) - buf.births[0]!)).toBe(0)
    expect(glintsRamping(5000 + GLINT_RAMP_MS - 1)).toBe(true)
  })

  it('are one group across a grid cell\'s edge: 30 glints within a pixel, one flare', () => {
    const cell = eye.radPerPx * GROUP_PX
    // Straddling the edge between cells 3 and 4 in x, 10 units out along -z.
    const edge = 4 * cell
    const across = Array.from({ length: 30 }, (_, i): GlintShard => {
      const ux = edge + (i - 15) * cell * 0.01
      const t = 10 / Math.sqrt(1 - ux * ux)
      return { key: `edge-${String(i).padStart(2, '0')}`, centre: [eye.x + ux * t, eye.y, eye.z - Math.sqrt(1 - ux * ux) * t], color: [1, 1, 1] }
    })
    const ix = across.map((g) => Math.floor((g.centre[0] - eye.x) / Math.hypot(g.centre[0] - eye.x, g.centre[2] - eye.z) / cell))
    expect(new Set(ix).size).toBe(2)
    const lead = groupGlints(across, eye)
    expect(new Set(Array.from(lead)).size).toBe(1)
    const buf = writeGlints(across, glintBuffers(FIRST_GLINTS), { now: 0, zoom: 25, eye })
    expect(leaderOf(buf, across)).toEqual(['edge-00'])
  })

  it('apart, every glint keeps its own lines', () => {
    const apart = Array.from({ length: 10 }, (_, i): GlintShard => ({ key: `far-${i}`, centre: [i - 5, (i % 3) - 1, 0], color: [1, 1, 1] }))
    expect(Array.from(groupGlints(apart, eye))).toEqual(apart.map((_, i) => i))
    expect(new Set(Array.from(groupGlints(stack, eye))).size).toBe(1)
    // Without a camera, nothing is grouped.
    expect(Array.from(groupGlints(stack, undefined))).toEqual(stack.map((_, i) => i))
  })
})

describe('each glint\'s catch lines', () => {
  it('are the same for the same shard every time, and its own', () => {
    expect(Array.from(glintCatches('abc'))).toEqual(Array.from(glintCatches('abc')))
    expect(Array.from(glintCatches('abc'))).not.toEqual(Array.from(glintCatches('abd')))
    // The same shard keeps its lines wherever it falls in the list.
    const a = writeGlints([{ key: 'x', centre: [0, 0, 0], color: [1, 1, 1] }, { key: 'y', centre: [1, 1, 1], color: [1, 1, 1] }], glintBuffers(FIRST_GLINTS))
    const b = writeGlints([{ key: 'y', centre: [1, 1, 1], color: [1, 1, 1] }, { key: 'x', centre: [0, 0, 0], color: [1, 1, 1] }], glintBuffers(FIRST_GLINTS))
    expect(Array.from(a.catches[0]!.subarray(0, 4))).toEqual(Array.from(b.catches[0]!.subarray(4, 8)))
  })

  it('are one to three, spread over every direction and place, never on a grid', () => {
    const counts = [0, 0, 0, 0]
    const angles = new Set<number>()
    for (let i = 0; i < 300; i++) {
      const c = glintCatches(`shard-${i}`)
      let n = 0
      for (let k = 0; k < MAX_CATCHES; k++) if (c[k * 4 + 3]! > 0) { n++; angles.add(Math.round(c[k * 4]! * 1000)) }
      counts[n]!++
      expect(c[3]).toBe(1)
    }
    expect(counts[0]).toBe(0)
    expect(counts[1]).toBeGreaterThan(50)
    expect(counts[2]).toBeGreaterThan(50)
    expect(counts[3]).toBeGreaterThan(50)
    expect(angles.size).toBeGreaterThan(500)
  })
})

describe('the glints\' material', () => {
  it('is the far dot at rest: the disc\'s measures are against the core, which is the dot\'s own size', () => {
    const m = glintMaterial()
    expect(m.vertexShader).toContain('float glintFlare(')
    expect(m.vertexShader).toContain(': corePx;')
    expect(m.fragmentShader).toContain('* (vPx / vCorePx)')
    expect(m.fragmentShader).toContain('if (vFlare > 0.0)')
    expect(m.uniforms.uStarPx!.value).toBe(STAR_PX)
    m.dispose()
  })
})

describe('a frame', () => {
  it('writes nothing: the glints are sent when the list changes, and the flare is the shader\'s', async () => {
    const root = await r3fRoot()
    const list: GlintShard[] = [{ key: 'a', centre: [0, 0, -5], color: [1, 1, 1] }, { key: 'b', centre: [1, 0, -5], color: [1, 0, 0] }]
    await root.render(createElement(FarShardDots))
    publishCulledGlints(list, 0)
    await root.frame()
    let pts: Points | undefined
    root.state().scene.traverse((o) => { if (o.name === 'far-shard-glints') pts = o as Points })
    expect(pts).toBeDefined()
    expect(pts!.visible).toBe(true)
    const ver = (): number[] => ATTRS.map((a) => (pts!.geometry.getAttribute(a) as BufferAttribute).version)
    const before = ver()
    expect(before.every((v) => v > 0)).toBe(true)
    for (let i = 0; i < 10; i++) {
      root.state().camera.rotation.y += 0.1
      await root.frame()
    }
    expect(ver()).toEqual(before)
    publishCulledGlints([], undefined)
    await root.frame()
    expect(pts!.visible).toBe(false)
    await root.unmount()
  })
})

/**
 * Real shard sizes, not fixtures: the kit pieces the world's towns are built
 * from are unit 0 (one unit, one gibson), from extent 2 (a sign, a lamp) to
 * extent 46 (the tallest tower); the dungeon kits' tiles are extent 4.
 */
const REAL_EXTENTS = [2, 4, 8, 13, 24, 32, 46]

/** A world shard's size-cull entry (a glint when hidden) for `shard` placed at `centre` (render frame) at `scale`, as PlacedShard makes one. */
function liveEntry(cull: FarCull, key: string, shard: ShardModel, centre: readonly [number, number, number], scale: number, glint = true): FarCullEntry {
  const e = farCullEntry(key)
  setShard(e, shard, farCullUnits(shard))
  e.scale = scale
  e.glint = glint
  const at = new Group(), group = new Group(), drawn = new Group()
  at.position.set(centre[0], centre[1], centre[2])
  group.add(drawn); at.add(group)
  e.at = at; e.group = group; e.drawn = drawn
  cull.add(e)
  return e
}

/** The keys with a glint now, by slot. */
function glintKeys(g: FarGlints): string[] {
  const out: string[] = []
  for (let i = 0; i < g.buf.capacity; i++) { const k = g.keyAt(i); if (k !== null) out.push(k) }
  return out
}

const PROJ = projScaleOf(900, FOV)
const eyeAt = (z: number): GlintEye => ({ x: 0, y: 0, z, radPerPx: 1 / PROJ })

describe('the hand-off from a shard to its glint', () => {
  it('is at 2 px across on screen: the frame a shard\'s drawing is hidden, its glint is drawn, as wide as it was', () => {
    publishCulledGlints([], undefined)
    for (const extent of REAL_EXTENTS) {
      const cull = new FarCull()
      const g = new FarGlints()
      const shard = cube(`h${extent}`, extent)
      const e = liveEntry(cull, 'k', shard, [0, 0, 0], 2 ** -12)
      const r = farCullUnits(shard) * 2 ** -12
      let handed = -1
      // The camera backing away, a little each frame, then coming back.
      const ds: number[] = []
      for (let d = r * 2; d < r * PROJ * 4; d *= 1.01) ds.push(d)
      for (const d of [...ds, ...ds.reverse()]) {
        cull.frame({ x: 0, y: 0, z: d }, PROJ, 100_000)
        g.frame(cull, eyeAt(d), 1000)
        const across = (2 * r * PROJ) / d
        expect(glintKeys(g).includes('k'), `glint at ${across.toFixed(2)} px`).toBe(e.hidden)
        expect(e.group!.visible).toBe(!e.hidden)
        if (e.hidden && handed < 0) {
          handed = across
          expect(g.buf.sizes[e.glintSlot]).toBe(DOT_STEPS_MIN)
        }
      }
      expect(handed, `extent ${extent}`).toBeLessThan(2)
      expect(handed).toBeGreaterThan(1.97)
      expect(g.used).toBe(0)
    }
  })

  it('leaves no gap at any zoom for real sizes: each shard is drawn at 2 px or more, or is a glint, never both', () => {
    for (const d of [2, 8, 24, 96]) {
      for (let scaleExp = 0; scaleExp <= 40; scaleExp++) {
        const items = REAL_EXTENTS.map((x) => item(`r${x}`, cube(`r${x}`, x)))
        const cull = new FarCull()
        const g = new FarGlints()
        const mounted = drawableShards(items, anchor, 0, scaleExp, axes, REACH)
        const entries = mounted.map((w) => liveEntry(cull, w.key, w.shard, w.centre, w.scale))
        publishCulledGlints(farGlintShards(items, anchor, 0, scaleExp, axes, REACH), scaleExp)
        // The camera `d` cells from the anchor's cell, looking at it; twice, the second on the fast path.
        for (let f = 0; f < 2; f++) { cull.frame({ x: 0, y: 0, z: d }, PROJ, 100_000); g.frame(cull, eyeAt(d), 1000 + f) }
        const glints = new Set(glintKeys(g))
        expect(glints.size).toBe(g.used)
        for (const w of items) {
          const e = entries.find((x) => x.key === w.key)
          const drawn = e !== undefined && !e.hidden
          expect(drawn && glints.has(w.key), `both: ${w.key} at 2^${scaleExp}, ${d} away`).toBe(false)
          expect(drawn || glints.has(w.key), `neither: ${w.key} at 2^${scaleExp}, ${d} away`).toBe(true)
          if (drawn) {
            const p = e!.at!.position
            const across = (2 * cull.radius(e!) * PROJ) / Math.hypot(p.x, p.y, p.z - d)
            expect(across, `${w.key} drawn under 2 px at 2^${scaleExp}`).toBeGreaterThanOrEqual(2)
          }
        }
      }
    }
  })

  it('happens for a town\'s shards between 2^7 and 2^12 from a VIEW orbit, so at 2^13 and 2^14 they are all glints', () => {
    const items = REAL_EXTENTS.map((x) => item(`t${x}`, cube(`t${x}`, x)))
    const glintsAt = (scaleExp: number): number => {
      const cull = new FarCull()
      const g = new FarGlints()
      for (const w of drawableShards(items, anchor, 0, scaleExp, axes, REACH)) liveEntry(cull, w.key, w.shard, w.centre, w.scale)
      publishCulledGlints(farGlintShards(items, anchor, 0, scaleExp, axes, REACH), scaleExp)
      // A VIEW orbit 24 cells out (camera.ts ORBIT_MAX_DISTANCE is 96).
      cull.frame({ x: 0, y: 0, z: 24 }, PROJ, 100_000)
      g.frame(cull, eyeAt(24), 1000)
      return g.used
    }
    expect(glintsAt(4)).toBe(0)
    expect(glintsAt(13)).toBe(items.length)
    expect(glintsAt(14)).toBe(items.length)
    // Before the old hand-off (WorldShards' cull at 22 doublings), every one of them a glint already.
    expect(farGlintShards(items, anchor, 0, 14, axes, REACH)).toEqual([])
  })

  it('a seed keeps its plain dot: only a world shard is a glint', () => {
    publishCulledGlints([], undefined)
    const cull = new FarCull()
    const g = new FarGlints()
    const shard = liveEntry(cull, 'shard', cube('s1', 4), [0, 0, 0], 2 ** -20)
    const seed = liveEntry(cull, 'seed', cube('s2', 4), [1, 0, 0], 2 ** -20, false)
    expect(cull.frame({ x: 0, y: 0, z: 30 }, PROJ, 100_000)).toBe(true)
    expect(cull.glintsChanged).toBe(true)
    g.frame(cull, eyeAt(30), 1000)
    expect([shard.hidden, seed.hidden]).toEqual([true, true])
    expect(cull.dots.slice(0, cull.dotCount)).toEqual([seed])
    expect(glintKeys(g)).toEqual(['shard'])
    // Nothing moved: neither set changed.
    expect(cull.frame({ x: 0, y: 0, z: 30 }, PROJ, 100_000)).toBe(false)
    expect(cull.glintsChanged).toBe(false)
  })

  it('moves a hidden shard\'s glint with it, sending only its place, and only its slot', () => {
    publishCulledGlints([], undefined)
    const cull = new FarCull()
    const g = new FarGlints()
    for (let i = 0; i < 8; i++) liveEntry(cull, `m${i}`, cube(`m${i}`, 8), [i * 0.5, 0, 0], 2 ** -14)
    cull.frame({ x: 0, y: 0, z: 30 }, PROJ, 100_000)
    g.frame(cull, eyeAt(30), 1000)
    expect(g.used).toBe(8)
    const attr = (a: string) => g.buf.geometry.getAttribute(a) as BufferAttribute
    // Sent, as three sends a drawn frame's ranges and clears them.
    for (const a of ATTRS) attr(a).clearUpdateRanges()
    const before = Object.fromEntries(ATTRS.map((a) => [a, attr(a).version]))
    const e = cull.entries[3]!
    e.at!.position.set(1, 2, 3)
    cull.frame({ x: 0, y: 0, z: 30 }, PROJ, 100_000)
    g.frame(cull, eyeAt(30), 1016)
    const j = e.glintSlot * 3
    expect([...g.buf.positions.subarray(j, j + 3)]).toEqual([1, 2, 3])
    expect(attr('position').version).toBe(before.position! + 1)
    expect(attr('position').updateRanges).toEqual([{ start: j, count: 3 }])
    for (const a of ATTRS) if (a !== 'position') expect(attr(a).version, a).toBe(before[a])
    g.frame(cull, eyeAt(30), 1032)
    expect(attr('position').version).toBe(before.position! + 1)
  })

  it('draws a shard both hidden and handed over by WorldShards once', () => {
    const cull = new FarCull()
    const g = new FarGlints()
    liveEntry(cull, 'same', cube('same', 4), [0, 0, 0], 2 ** -20)
    publishCulledGlints([{ key: 'same', centre: [0, 0, 0], color: [1, 1, 1] }, { key: 'other', centre: [1, 0, 0], color: [1, 1, 1] }], 20)
    cull.frame({ x: 0, y: 0, z: 30 }, PROJ, 100_000)
    g.frame(cull, eyeAt(30), 1000)
    expect(glintKeys(g).sort()).toEqual(['other', 'same'])
  })
})

describe('shards crossing 2 px a few at a time (the fast path)', () => {
  /** 20 shards in a stack the camera sees as one spot, the first 5 small (always glints here), the rest big (drawn again at MID); and 4 apart, 2 small and 2 big. */
  function scene() {
    publishCulledGlints([], undefined)
    const cull = new FarCull()
    const g = new FarGlints()
    const big = cube('big', 46), small = cube('small', 2)
    const list: FarCullEntry[] = []
    for (let i = 0; i < 20; i++) list.push(liveEntry(cull, `stack${String(i).padStart(2, '0')}`, i < 5 ? small : big, [i * 1e-7, 0, 0], 2 ** -15))
    const apart: Array<[number, number]> = [[-0.9, 0.3], [0.9, 0.3], [-0.3, 0], [0.3, 0]]
    apart.forEach(([x, y], i) => list.push(liveEntry(cull, `apart${i}`, i < 2 ? small : big, [x, y, 0], 2 ** -15)))
    return { cull, g, list }
  }
  /** Where a big one (extent 46 at 2^-16) is 5 px across: drawn again (over SHOW_ABOVE_PX), the small ones well under 2. */
  const MID = (2 * farCullUnits(cube('x', 46)) * 2 ** -15 * PROJ) / 5
  /** Far enough out that every one is hidden, and the apart ones are each more than GROUP_PX from the rest. */
  const FAR = 40

  it('keeps every other glint in its slot, with its birth and group, as the big ones go and come back', () => {
    const { cull, g, list } = scene()
    // Far: everything hidden, written once in full and grouped.
    cull.frame({ x: 0, y: 0, z: FAR }, PROJ, 100_000)
    g.frame(cull, eyeAt(FAR), 1000)
    expect(g.used).toBe(24)
    const slots = list.map((e) => e.glintSlot)
    const births = slots.map((i) => g.buf.births[i]!)
    // The stack is one group, led by its lowest key; the apart ones lead themselves.
    const stackLead = g.leaderOf(list[0]!.glintSlot)
    for (let i = 0; i < 20; i++) expect(g.leaderOf(list[i]!.glintSlot)).toBe(stackLead)
    for (let i = 20; i < 24; i++) expect(g.leaderOf(list[i]!.glintSlot)).toBe(list[i]!.glintSlot)
    // Nearer: the big ones are drawn again (or stay glints), the small stay hidden; the small 5 of each half come and go below.
    const small = list.filter((e) => e.ownUnits < 10)
    const big = list.filter((e) => e.ownUnits >= 10)
    cull.frame({ x: 0, y: 0, z: MID }, PROJ, 100_000)
    g.frame(cull, eyeAt(MID), 2000)
    // The fast path: the clock's base is the full write's.
    expect(g.buf.base).toBe(1000)
    expect(big.every((e) => !e.hidden && e.glintSlot < 0)).toBe(true)
    expect(small.every((e) => e.hidden && e.glintSlot >= 0)).toBe(true)
    // The small ones kept their slots and births.
    for (const e of small) {
      const k = list.indexOf(e)
      expect(e.glintSlot).toBe(slots[k])
      expect(g.buf.births[e.glintSlot]).toBe(births[k])
    }
    // The stack's leader (stack00, small) stays and still leads the small ones left in its stack.
    expect(g.leaderOf(list[0]!.glintSlot)).toBe(list[0]!.glintSlot)
    for (let i = 1; i < 5; i++) expect(g.leaderOf(list[i]!.glintSlot)).toBe(list[0]!.glintSlot)
    // Back out: the big ones come back into free slots and join the stack's leader, with no catch lines of their own.
    cull.frame({ x: 0, y: 0, z: FAR }, PROJ, 100_000)
    g.frame(cull, eyeAt(FAR), 3000)
    expect(g.used).toBe(24)
    expect(g.buf.base).toBe(1000)
    for (let i = 5; i < 20; i++) {
      const s = list[i]!.glintSlot
      expect(g.leaderOf(s)).toBe(list[0]!.glintSlot)
      expect(g.buf.catches[0][s * 4 + 3]).toBe(0)
    }
    // Apart, each big one leads itself again, easing in from its new birth.
    for (let i = 22; i < 24; i++) {
      const s = list[i]!.glintSlot
      expect(g.leaderOf(s)).toBe(s)
      expect(g.buf.births[s]).toBe(3000 - g.buf.base)
    }
  })

  it('hands a group to the lowest key left in it when its leader is drawn again, easing its flare in', () => {
    publishCulledGlints([], undefined)
    const cull = new FarCull()
    const g = new FarGlints()
    const small = cube('ls', 2), big = cube('lb', 46)
    // The leader (lowest key) is big: it comes back first.
    const lead = liveEntry(cull, 'a0', big, [0, 0, 0], 2 ** -15)
    const rest = [1, 2, 3].map((i) => liveEntry(cull, `a${i}`, small, [i * 1e-7, 0, 0], 2 ** -15))
    cull.frame({ x: 0, y: 0, z: FAR }, PROJ, 100_000)
    g.frame(cull, eyeAt(FAR), 1000)
    expect(g.leaderOf(rest[0]!.glintSlot)).toBe(lead.glintSlot)
    expect(g.buf.catches[0][rest[0]!.glintSlot * 4 + 3]).toBe(0)
    cull.frame({ x: 0, y: 0, z: MID }, PROJ, 100_000)
    g.frame(cull, eyeAt(MID), 5000)
    expect(lead.glintSlot).toBe(-1)
    const now = rest[0]!.glintSlot
    for (const e of rest) expect(g.leaderOf(e.glintSlot)).toBe(now)
    expect(g.buf.catches[0][now * 4 + 3]).toBe(1)
    expect(g.buf.births[now]).toBe(5000 - g.buf.base)
    expect(glintsRamping(5000 + GLINT_RAMP_MS - 1)).toBe(true)
  })

  it('writes in full instead when more than GLINT_CHANGES_MAX come or go at once, and when WorldShards hands over new glints', () => {
    publishCulledGlints([], undefined)
    const cull = new FarCull()
    const g = new FarGlints()
    for (let i = 0; i < GLINT_CHANGES_MAX + 10; i++) liveEntry(cull, `w${i}`, cube(`w${i}`, 2), [i, 0, 0], 1)
    cull.frame({ x: 0, y: 0, z: 1 }, PROJ, 100_000)
    g.frame(cull, eyeAt(1), 1000)
    expect(g.used).toBe(0)
    cull.frame({ x: 0, y: 0, z: 1e6 }, PROJ, 100_000)
    g.frame(cull, eyeAt(1e6), 2000)
    // Written in full: compact from slot 0, the clock's base moved.
    expect(g.used).toBe(GLINT_CHANGES_MAX + 10)
    expect(g.buf.base).toBe(2000)
    expect(g.buf.geometry.drawRange.count).toBe(GLINT_CHANGES_MAX + 10)
  })
})

describe('freed slots and remounts', () => {
  /** What the GPU holds of each attribute, sent as three sends it: the pending ranges, or all of it, then the ranges cleared. */
  function gpu(g: FarGlints) {
    const held = new Map<string, Float32Array>()
    const seen = new Map<string, number>()
    return {
      send(): void {
        for (const name of ATTRS) {
          const attr = g.buf.geometry.getAttribute(name) as BufferAttribute
          const arr = attr.array as Float32Array
          let h = held.get(name)
          if (!h || h.length !== arr.length) { h = new Float32Array(arr.length); held.set(name, h); seen.set(name, -1) }
          if (attr.version === seen.get(name)) continue
          if (attr.updateRanges.length === 0) h.set(arr)
          for (const r of attr.updateRanges) h.set(arr.subarray(r.start, r.start + r.count), r.start)
          attr.clearUpdateRanges()
          seen.set(name, attr.version)
        }
      },
      steps: () => held.get('aSteps')!,
    }
  }

  it('leaves no ghost: every glint freed while the points were not drawn, then one shard hidden again, only its slot drawn', () => {
    publishCulledGlints([], undefined)
    const cull = new FarCull()
    const g = new FarGlints()
    const big = cube('gb', 46), small = cube('gs', 2)
    const list = Array.from({ length: 10 }, (_, i) => liveEntry(cull, `g${i}`, i === 7 ? small : big, [i * 0.01, 0, 0], 2 ** -10))
    const card = gpu(g)
    const step = (d: number, t: number) => { cull.frame({ x: 0, y: 0, z: d }, PROJ, 100_000); g.frame(cull, eyeAt(d), t) }
    // Far: all ten glints, sent.
    step(200, 1000)
    expect(g.used).toBe(10)
    card.send()
    // Near: every shard drawn again, every slot freed; the points still drawn, so the freed widths will be sent.
    step(0.5, 1100)
    expect(g.used).toBe(0)
    expect(g.slots).toBe(10)
    // Not sent (as if the points were not drawn), and the small one hidden again.
    step(10, 1200)
    expect(list.map((e) => e.hidden)).toEqual(list.map((_, i) => i === 7))
    card.send()
    const live = [...card.steps().subarray(0, g.slots)].map((w, i) => (w > 0 ? i : -1)).filter((i) => i >= 0)
    expect(live).toEqual([list[7]!.glintSlot])
  })

  it('a shard hidden after the far pass is mounted again gets its glint (its old slot let go)', () => {
    publishCulledGlints([], undefined)
    const cull = new FarCull()
    const e = liveEntry(cull, 'again', cube('again', 2), [0, 0, 0], 2 ** -10)
    const g1 = new FarGlints()
    cull.frame({ x: 0, y: 0, z: 200 }, PROJ, 100_000)
    g1.frame(cull, eyeAt(200), 1000)
    expect(e.glintSlot).toBeGreaterThanOrEqual(0)
    // FarShardDots gone (restore) and back with a new pass: first drawn, then hidden again on the fast path.
    cull.restore()
    expect(e.glintSlot).toBe(-1)
    const g2 = new FarGlints()
    cull.frame({ x: 0, y: 0, z: 0.5 }, PROJ, 100_000)
    g2.frame(cull, eyeAt(0.5), 2000)
    expect(g2.used).toBe(0)
    cull.frame({ x: 0, y: 0, z: 200 }, PROJ, 100_000)
    g2.frame(cull, eyeAt(200), 2100)
    expect(glintKeys(g2)).toEqual(['again'])
    // Taken out of the pass, its slot is let go too.
    cull.remove(e)
    expect(e.glintSlot).toBe(-1)
  })

  it('a new glint near any glint of a group joins that group, not only near its leader', () => {
    publishCulledGlints([], undefined)
    const cull = new FarCull()
    const g = new FarGlints()
    // At 100 away one group is about 0.46 across: j1 is near j0, j2 near j1 but not j0.
    const tiny = cube('jt', 2)
    const lead = liveEntry(cull, 'j0', tiny, [0, 0, 0], 2 ** -20)
    const follow = liveEntry(cull, 'j1', tiny, [0.35, 0, 0], 2 ** -20)
    const late = liveEntry(cull, 'j2', tiny, [0.7, 0, 0], 2 ** -20)
    late.at!.visible = false
    cull.frame({ x: 0, y: 0, z: 100 }, PROJ, 100_000)
    g.frame(cull, eyeAt(100), 1000)
    expect(g.leaderOf(follow.glintSlot)).toBe(lead.glintSlot)
    late.at!.visible = true
    cull.frame({ x: 0, y: 0, z: 100 }, PROJ, 100_000)
    g.frame(cull, eyeAt(100), 1100)
    expect(g.buf.base).toBe(1000)
    expect(g.leaderOf(late.glintSlot)).toBe(lead.glintSlot)
    expect(g.buf.catches[0][late.glintSlot * 4 + 3]).toBe(0)
  })
})

describe('a glint inside a hyperjump block\'s cube', () => {
  /** A cube at `c`, edge `side`, turned by `q` (x, y, z, w), as StopCubes adds it. */
  function shells(...cubes: Array<{ c: [number, number, number]; side: number; q?: [number, number, number, number] }>) {
    const boxes = new Float32Array(MAX_BLOCK_SHELLS * 4), turns = new Float32Array(MAX_BLOCK_SHELLS * 4)
    cubes.forEach(({ c, side, q = [0, 0, 0, 1] }, i) => { boxes.set([...c, side / 2], i * 4); turns.set([-q[0], -q[1], -q[2], q[3]], i * 4) })
    return { boxes, turns, n: cubes.length }
  }
  /** Where a line of sight from `eye` to `p` first meets the cube (in its own frame, turned by q), as a distance, or Infinity. */
  function cubeEntry(eye: number[], p: number[], c: number[], side: number, q: [number, number, number, number] = [0, 0, 0, 1]): number {
    const inv = new Quaternion(-q[0], -q[1], -q[2], q[3])
    const o = new Vector3(eye[0]! - c[0]!, eye[1]! - c[1]!, eye[2]! - c[2]!).applyQuaternion(inv)
    const t = new Vector3(p[0]! - c[0]!, p[1]! - c[1]!, p[2]! - c[2]!).applyQuaternion(inv)
    const len = t.clone().sub(o).length()
    const d = t.clone().sub(o).divideScalar(len)
    let t0 = -Infinity, t1 = Infinity
    for (const k of ['x', 'y', 'z'] as const) {
      const lo = (-side / 2 - o[k]) / d[k], hi = (side / 2 - o[k]) / d[k]
      t0 = Math.max(t0, Math.min(lo, hi)); t1 = Math.min(t1, Math.max(lo, hi))
    }
    return t0 <= t1 && t1 > 0 ? t0 : Infinity
  }

  it('is drawn in front of the cube\'s face, on the same pixel, for a square cube and a turned one', () => {
    const eye = [2, 1, 30]
    const c: [number, number, number] = [0.3, -0.2, 0]
    const turned = new Quaternion().setFromEuler(new Euler(0.7, 1.1, 0.3))
    for (const q of [[0, 0, 0, 1], [turned.x, turned.y, turned.z, turned.w]] as Array<[number, number, number, number]>) {
      const s = shells({ c, side: 1, q })
      const rot = new Quaternion(...q)
      for (let i = 0; i < 400; i++) {
        // Shards round the block's port, inside its cube.
        const local = new Vector3(Math.sin(i * 1.3) * 0.49, Math.cos(i * 0.7) * 0.49, Math.sin(i * 2.9) * 0.49).applyQuaternion(rot)
        const p = [c[0] + local.x, c[1] + local.y, c[2] + local.z]
        const share = glintLiftShare(eye, p, s.boxes, s.turns, s.n)
        const dist = Math.hypot(p[0]! - eye[0]!, p[1]! - eye[1]!, p[2]! - eye[2]!)
        // Along its own line of sight (the same pixel), nearer than the face it is behind.
        expect(share).toBeLessThan(1)
        expect(share * dist).toBeLessThan(cubeEntry(eye, p, c, 1, q))
        expect(share * dist).toBeGreaterThan(cubeEntry(eye, p, c, 1, q) - 0.02)
      }
    }
  })

  it('stays where it is outside the cube, even just behind it, and with the eye inside the cube', () => {
    const s = shells({ c: [0, 0, 0], side: 1 })
    const eye = [0, 0, 20]
    // Just behind the far face, inside what a sphere round the cube would hold: still hidden by the cube.
    expect(glintLiftShare(eye, [0, 0, -0.6], s.boxes, s.turns, s.n)).toBe(1)
    // Off to a side, past a corner.
    expect(glintLiftShare(eye, [0.55, 0.55, 0], s.boxes, s.turns, s.n)).toBe(1)
    expect(glintLiftShare(eye, [5, 0, 0], s.boxes, s.turns, s.n)).toBe(1)
    expect(glintLiftShare([0, 0, 0.3], [0, 0, -0.2], s.boxes, s.turns, s.n)).toBe(1)
    expect(glintLiftShare(eye, [0, 0, 0.2], s.boxes, s.turns, 0)).toBe(1)
    // A turned cube: a point inside its square twin but outside it is not moved.
    const q = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI / 4)
    const t = shells({ c: [0, 0, 0], side: 1, q: [q.x, q.y, q.z, q.w] })
    expect(glintLiftShare(eye, [0.45, 0.45, 0], t.boxes, t.turns, t.n)).toBe(1)
    expect(glintLiftShare(eye, [0.45, 0, 0], t.boxes, t.turns, t.n)).toBeLessThan(1)
  })

  it('the shader projects the moved place from the shells StopCubes writes, skips a free slot, and draws after the cubes', () => {
    const m = glintMaterial()
    expect(m.vertexShader).toContain(GLINT_LIFT_GLSL)
    expect(m.vertexShader).toContain('gl_Position = aSteps > 0.0 ? projectionMatrix * vec4(mv.xyz * glintLift((modelMatrix * vec4(position, 1.0)).xyz), 1.0) : vec4(0.0, 0.0, 2.0, 1.0);')
    expect(m.vertexShader).not.toContain('gl_Position = projectionMatrix * mv;')
    expect(m.uniforms.uBlockBoxes!.value).toBe(blockShells.boxes)
    expect(m.uniforms.uBlockTurns!.value).toBe(blockShells.turns)
    // Fog and the headlamp still go by the shard's own distance.
    expect(m.vertexShader).toContain('vHeadlampDistance = length(mv.xyz);')
    m.dispose()
    // Drawn after the fleet's cubes (renderOrder 0, transparent) and before the cursor (10).
    expect(DOTS_ORDER).toBeGreaterThan(0)
    expect(DOTS_ORDER).toBeLessThan(10)
  })

  it('the shader\'s rule takes the same steps as glintLiftShare', () => {
    const body = GLINT_LIFT_GLSL.slice(GLINT_LIFT_GLSL.indexOf('float glintLift'))
    expect(body).toContain('if (any(greaterThanEqual(abs(lp), vec3(b.w)))) continue;')
    expect(body).toContain('if (all(lessThan(abs(lo), vec3(b.w)))) continue;')
    expect(body).toContain('float enter = max(max(near.x, near.y), near.z) - b.w * 0.01;')
    expect(body).toContain('if (enter > 0.0 && enter < t) t = enter;')
  })
})

describe('the far dot of a shard that shows nothing', () => {
  function entry(cull: FarCull, shard: ShardModel): FarCullEntry {
    const e = farCullEntry(shard.id)
    setShard(e, shard, farCullUnits(shard))
    const at = new Group(), group = new Group(), drawn = new Group()
    group.add(drawn); at.add(group)
    e.at = at; e.group = group; e.drawn = drawn
    cull.add(e)
    return e
  }

  it('is not drawn: opacity 0, or points of size 0, with no glow; a glow still gets one', () => {
    const cull = new FarCull()
    const plain = entry(cull, cube('plain', 1))
    const clear = entry(cull, { ...cube('clear', 1), opacity: 0 } as ShardModel)
    const none = entry(cull, withPointSize({ ...cube('none', 1), mode: 'points' } as ShardModel, 0))
    const glowing = entry(cull, withGlow({ ...cube('glowing', 1), mode: 'points', opacity: 0 } as ShardModel, { style: 'light', radius: 4, strength: 80 }))
    cull.frame({ x: 0, y: 0, z: 1e7 }, projScaleOf(1000, FOV), 100_000)
    expect([plain, clear, none, glowing].map((e) => e.hidden)).toEqual([true, true, true, true])
    expect([plain, clear, none, glowing].map((e) => e.dotted)).toEqual([true, false, false, true])
    expect(cull.dots.slice(0, cull.dotCount).map((e) => e!.key).sort()).toEqual(['glowing', 'plain'].map((n) => cubeId(n)).sort())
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
