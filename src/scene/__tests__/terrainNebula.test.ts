/**
 * terrainNebula.test.ts - the terrain's nebulas (arkinox, 2026-12-14): the
 * ruled tiers, the puffs a volume becomes, and a frame of the drawing.
 *
 * Tiers by hardness |K - 8|: faint haze K 3 / 13, soft 2 / 14, bright 1 / 15,
 * core 0 / 16; blue at low K, red at high K. Clouds are built from world
 * aligned 2x2x2 groups, so a walk that moves the volume finds each cloud as
 * it was; a frame draws into its buffer and allocates nothing.
 */

import inspector from 'node:inspector'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Camera, Color, InstancedBufferGeometry, Mesh, MeshBasicMaterial, UnsignedByteType, HalfFloatType, Vector2, Vector4, type ShaderMaterial, type WebGLRenderTarget } from 'three'
import {
  buildNebulaPuffs, COMPOSITE_FRAGMENT, COMPOSITE_FRONT_FRAGMENT, COMPOSITE_VERTEX, hash01, JITTER, makeNoise, MERGED_GROW, MERGED_LIGHT, NEBULA_COLOURS, NEBULA_PUFFS, NEBULA_TIERS,
  nebulaColour, nebulaImmersion, nebulaShown, nebulaSide, nebulaTier, NOISE_SIZE, NEBULA_WEAK, WEAK_LIGHT, WEAK_SATURATION, PUFF_STRIDE, PUFF_VERTEX, tierDepth,
} from '../nebulaPuffs'
import {
  ballOf, BLOOM_BLIND_ALPHA, FAR_BUDGET, FAR_DIM, farKeep, puffMaterial, LAST_FADE, NEAR_VIEW, NEAR_WALK, disposeNebulaRig, drawNebulaBuffer, INSIDE_FADE_S, INSIDE_OFF, INSIDE_ON,
  LOW_PRECISION_SCALE, NEBULA_DIV, NEBULA_EXPOSURE, NEBULA_FRONT, NEBULA_FRONT_ORDER, NEBULA_LAYER, NEBULA_LEVEL, NEBULA_ORDER, NEBULA_PRIORITY, nebulaFrontTargets, nebulaSky,
  newNebulaRig, ONLY_FADE, OUT_FADE, QUAD, setNebulaFrontTargets, shellOf, SKY_EDGE, SKY_LEVEL, FRONT_FADE_S, SKY_HUE_S, FADE_IN_S,
  type NebulaFrameState, type NebulaRenderer,
} from '../nebulaDraw'
import { FAR_LIGHT, FAR_MIN_TIER, farOptions, insideNebula, nebulaGeometry, newBirthBook } from '../TerrainNebula'
import { farCentre, farLevels, NEBULA_FAR_LEVELS } from '../../hooks/useNebulaFar'
import { MAX_SCALE_EXP } from '../../lib/space'
import { MARK_ORDER, OVERLAY_ORDER } from '../shardFaces'
import { UNKNOWN } from '../../lib/terrainUnknown'
import type { Position, ViewAxes } from '../../lib/space'
import { BG } from '../../lib/palette'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { mountSkyUnderlay, paintSkyUnderlay, retireSkyUnderlay, showSkyUnderlay, skyGradient, unmountSkyUnderlay } from '../nebulaSkyUnderlay'

const R = 9
const N = R * 2 + 1
const CANON: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: -1 } }

/** A volume whose cell at volume place (col, row, depth) has K `k(world x, y, z)`, as useTerrainVolume lays it out. */
function volumeOf(k: (x: bigint, y: bigint, z: bigint) => number, centre: Position = { x: 1000n, y: 2000n, z: 3000n }, axes: ViewAxes = CANON, scaleExp = 0) {
  const values = new Uint8Array(N * N * N)
  const step = 1n << BigInt(scaleExp)
  for (let d = 0; d < N; d++) for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
    const p = { ...centre }
    for (const [a, o] of [[axes.right, c - R], [axes.up, r - R], [axes.out, d - R]] as const) p[a.axis] += BigInt(o * a.dir) * step
    values[(d * N + r) * N + c] = k(p.x, p.y, p.z)
  }
  return { values, radius: R, centre, axes, scaleExp }
}

type Puff = { x: number; y: number; z: number; birth: number; level: number; side: number; boost: number; seed: number; radius: number }
function puffsOf(built: ReturnType<typeof buildNebulaPuffs>): Puff[] {
  const out: Puff[] = []
  for (let i = 0; i < built.count; i++) {
    const o = i * PUFF_STRIDE
    out.push({
      x: built.puff[o], y: built.puff[o + 1], z: built.puff[o + 2], birth: built.puff[o + 3],
      level: built.look[o], side: Math.sign(built.look[o + 1]), boost: Math.abs(built.look[o + 1]), seed: built.look[o + 2], radius: built.look[o + 3],
    })
  }
  return out
}

const neutral = (): number => 8

describe('the ruled tiers', () => {
  it('map every K to its tier and side: K 4 to 12 none, 3 and 13 faint haze, up to 0 and 16 core; blue low, red high', () => {
    const want: Record<number, [number, number]> = {
      0: [4, -1], 1: [3, -1], 2: [2, -1], 3: [1, -1],
      4: [0, 0], 5: [0, 0], 6: [0, 0], 7: [0, 0], 8: [0, 0], 9: [0, 0], 10: [0, 0], 11: [0, 0], 12: [0, 0],
      13: [1, 1], 14: [2, 1], 15: [3, 1], 16: [4, 1],
    }
    for (let k = 0; k <= 16; k++) {
      expect(nebulaTier(k), `K ${k}`).toBe(want[k][0])
      expect(nebulaSide(k), `K ${k}`).toBe(want[k][1])
    }
    // An unknown cell, or anything else off the scale, is never a nebula.
    for (const k of [UNKNOWN, -1, 17, NaN]) {
      expect(nebulaTier(k)).toBe(0)
      expect(nebulaSide(k)).toBe(0)
    }
  })

  it('are the owner\'s table: hardness |K - 8| of 5 to 8, blue and red K either side', () => {
    expect(NEBULA_TIERS.map((t) => [t.tier, t.blue, t.red])).toEqual([[1, 3, 13], [2, 2, 14], [3, 1, 15], [4, 0, 16]])
    for (const t of NEBULA_TIERS) {
      expect(nebulaTier(t.blue)).toBe(t.tier)
      expect(nebulaTier(t.red)).toBe(t.tier)
      expect(Math.abs(t.red - 8)).toBe(t.tier + 4)
      expect(t.blue + t.red).toBe(16)
    }
  })

  it('cover the share of dots the ruling expects: K is the popcount of 16 bits, so at least that tier is about 1 in 47, 240, 1,930 and 32,770', () => {
    const choose = (n: number, r: number): number => { let v = 1; for (let i = 0; i < r; i++) v = (v * (n - i)) / (i + 1); return v }
    let atLeast = 0
    const oneIn: number[] = []
    for (let t = 4; t >= 1; t--) {
      atLeast += 2 * choose(16, 8 - (t + 4))
      oneIn[t] = 65536 / atLeast
    }
    expect(Math.round(oneIn[1])).toBe(47)
    expect(Math.round(oneIn[2] / 10) * 10).toBe(240)
    expect(Math.round(oneIn[3] / 10) * 10).toBe(1930)
    expect(Math.round(oneIn[4] / 10) * 10).toBe(32770)
  })

  it('colour strong as the deep full hue and weak as a light tint of it, never white (owner, 2026-12-16: "A light blue to a full blue. A light red or pink to a full red.")', () => {
    // How much of its hue a colour is on the screen (sRGB, where a linear third reads as nearly two thirds): 1 the pure
    // hue, 0 grey or white.
    const srgb = (v: number): number => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)
    const purity = (c: readonly number[]): number => 1 - Math.min(...c.map(srgb)) / Math.max(...c.map(srgb))
    for (const side of [-1, 1] as const) {
      const hue = side < 0 ? 2 : 0
      let last = -1
      for (let tier = 1; tier <= 4; tier++) {
        const c = nebulaColour(tier, side)
        for (const v of c) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1) }
        // Its own hue at full, the brightest channel, at every tier: blue blue, red red.
        expect(c[hue]).toBeCloseTo(1, 9)
        expect(Math.max(...c)).toBe(c[hue])
        // Deeper with every tier from the soft one (the weak haze has its own stronger tint, below).
        if (tier >= 2) {
          expect(purity(c)).toBeGreaterThan(last)
          last = purity(c)
        }
        // Never toward white: on the screen the other channels under about seven tenths of the hue's, even the
        // faintest, and still so a tenth as bright (a dim tint must not read grey).
        expect(purity(c)).toBeGreaterThan(0.3)
        expect(purity(c.map((v) => v * 0.1))).toBeGreaterThan(0.3)
      }
      // The core is the full hue: almost nothing of the others.
      expect(purity(nebulaColour(4, side))).toBeGreaterThan(0.9)
      // The weak haze (owner, 2026-12-18: "about 100% more saturation so you can tell what they are"): twice as
      // saturated on the screen (HSV) as the ramp's faint end, its hue still at full.
      const ramp = side < 0 ? NEBULA_COLOURS.blue.faint : NEBULA_COLOURS.red.faint
      expect(purity(nebulaColour(1, side))).toBeCloseTo(WEAK_SATURATION * purity(ramp), 6)
      expect(WEAK_SATURATION).toBe(2)
      // Between the weak haze and the soft tier, between the two.
      const between = nebulaColour(1.5, side), soft = nebulaColour(2, side), weak = nebulaColour(1, side)
      for (let i = 0; i < 3; i++) expect(between[i]).toBeCloseTo((weak[i] + soft[i]) / 2, 9)
      // A merged group's mean tier sits between its whole tiers.
      const mid = purity(nebulaColour(2.5, side))
      expect(mid).toBeGreaterThan(purity(nebulaColour(2, side)))
      expect(mid).toBeLessThan(purity(nebulaColour(3, side)))
    }
    // Light blue leans to sky, not lavender; pink leans to rose, not orange.
    expect(NEBULA_COLOURS.blue.faint[1]).toBeGreaterThan(NEBULA_COLOURS.blue.faint[0])
    expect(NEBULA_COLOURS.red.faint[2]).toBeGreaterThan(NEBULA_COLOURS.red.faint[1])
    // The ends are the table's.
    expect(nebulaColour(1, -1)).toEqual([...NEBULA_WEAK.blue])
    expect(nebulaColour(4, 1)).toEqual([...NEBULA_COLOURS.red.core])
    // The shader mixes the same way: tint at tier 1 to full at 4, straight.
    expect(PUFF_VERTEX).toContain('float t = 1.0 - (1.0 - tl) * (1.0 - tl);')
    expect(PUFF_VERTEX).toContain('float tl = clamp((max(level, 2.0) - 1.0) / 3.0, 0.0, 1.0);')
    for (const l of [1, 1.7, 2, 2.5, 3, 4]) expect(tierDepth(l)).toBeCloseTo(1 - (1 - Math.min(1, (l - 1) / 3)) ** 2, 12)
    // The faint haze is the pale one: the soft tier is past half way to the core.
    expect(tierDepth(2)).toBeGreaterThan(0.5)
    expect(PUFF_VERTEX).toContain('mix(uBlueFaint, uBlueCore, t) : mix(uRedFaint, uRedCore, t)')
    expect(PUFF_VERTEX).toContain('colour = mix(colour, side < 0.0 ? uBlueWeak : uRedWeak, clamp(2.0 - level, 0.0, 1.0));')
  })

  it('shows the weak haze faint, about a tenth of what it was, and the strong cloud as it was; never white', () => {
    const srgb = (v: number): number => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)
    const purity = (c: readonly number[]): number => 1 - Math.min(...c.map(srgb)) / Math.max(...c.map(srgb))
    const shown = (tier: number, side: -1 | 1, amount: number): [number, number, number] => {
      const c = nebulaColour(tier, side), l = NEBULA_PUFFS[Math.round(tier)].light
      return nebulaShown([c[0] * amount * l, c[1] * amount * l, c[2] * amount * l], NEBULA_EXPOSURE, NEBULA_LEVEL)
    }
    // The weak haze at d20b00d2: light 0.5 a puff, lifted by the whole pale lift (twice the exposure, 1.8 times the
    // level) on its hue's channel, at full.
    const before = (amount: number): number => (1 - Math.exp(-amount * 0.5 * NEBULA_EXPOSURE * 2)) * NEBULA_LEVEL * 1.8
    for (const side of [-1, 1] as const) {
      const hue = side < 0 ? 2 : 0
      // From one puff's worth to a thick haze's: about a tenth of what it showed (the shoulder lets a thick haze keep a
      // little more of its share than a thin one).
      for (const amount of [1, 2, 3, 5]) {
        const ratio = shown(1, side, amount)[hue] / before(amount)
        expect(ratio).toBeGreaterThan(0.03)
        expect(ratio).toBeLessThan(0.15)
        expect(purity(shown(1, side, amount))).toBeGreaterThan(0.6)
      }
      // The strong cloud as it was: no lift ever reached it, and its shoulder is the same.
      for (const amount of [0.3, 1, 4, 20]) expect(purity(shown(4, side, amount))).toBeGreaterThan(0.9)
      expect(Math.max(...shown(4, side, 50))).toBeLessThanOrEqual(NEBULA_LEVEL * 1.0001)
      expect(Math.max(...shown(2, side, 50))).toBeLessThanOrEqual(NEBULA_LEVEL * 1.0001)
    }
    expect(WEAK_LIGHT).toBeLessThan(NEBULA_PUFFS[2].light / 5)
    expect(NEBULA_PUFFS[1].light).toBe(WEAK_LIGHT)
    // Both composites lay the same sum as nebulaShown, with no lift.
    for (const f of [COMPOSITE_FRAGMENT, COMPOSITE_FRONT_FRAGMENT]) {
      expect(f).toContain('vec3 shown = c.rgb * ((1.0 - exp(-m * uExposure)) / max(m, 1e-4)) * uLevel')
      expect(f).not.toContain('pale')
    }
  })

  it('every darkening (the shells, the fog, the births, the near fade) scales a puff\'s light, never its colour, so its tier reads at any distance', () => {
    // The colour is set once, from the tier, and only ever multiplied by one light: no darkening reaches the mix.
    const body = PUFF_VERTEX.slice(PUFF_VERTEX.indexOf('void main()'))
    expect(body.match(/vColour = /g)).toHaveLength(1)
    expect(body).toContain('vColour = colour * light;')
    expect(body).toContain('float light = mix(uLight[il], uLight[ih], f) * boost * fade;')
    for (const d of ['uShell', 'uDistance', 'uFade', 'uFog', 'uNearFade', 'uClear', 'grow']) expect(body).toMatch(new RegExp(`fade \\*?=[^;]*${d}`))
    // At any darkness, a weak cloud and a strong one keep their own mix of channels (linear, before the screen's
    // curve), so stay apart.
    for (const dark of [1, 0.5, 0.1, 0.01]) {
      for (const side of [-1, 1] as const) {
        const weak = nebulaColour(1, side).map((v) => v * dark), strong = nebulaColour(4, side).map((v) => v * dark)
        const purity = (c: number[]): number => 1 - Math.min(...c) / Math.max(...c)
        expect(purity(weak)).toBeCloseTo(purity(nebulaColour(1, side)), 9)
        expect(purity(strong)).toBeCloseTo(purity(nebulaColour(4, side)), 9)
        // Apart by their mix: some channel's share of the hue's differs by a tenth or more.
        const mix = (c: number[]): number[] => c.map((v) => v / Math.max(...c))
        expect(Math.max(...mix(weak).map((v, i) => Math.abs(v - mix(strong)[i])))).toBeGreaterThan(0.1)
      }
    }
  })

  it('grow brighter, wider and lumpier with the tier', () => {
    for (let t = 2; t <= 4; t++) {
      expect(NEBULA_PUFFS[t].light).toBeGreaterThan(NEBULA_PUFFS[t - 1].light)
      expect(NEBULA_PUFFS[t].radius).toBeGreaterThan(NEBULA_PUFFS[t - 1].radius)
      expect(NEBULA_PUFFS[t].puffs).toBeGreaterThanOrEqual(NEBULA_PUFFS[t - 1].puffs)
    }
    expect(NEBULA_PUFFS[0]).toEqual({ radius: 0, light: 0, puffs: 0 })
  })
})

describe('the puffs a volume becomes', () => {
  it('a volume with no extreme K is no puffs at all', () => {
    expect(buildNebulaPuffs(volumeOf(neutral), () => 0).count).toBe(0)
    expect(buildNebulaPuffs(volumeOf(() => UNKNOWN), () => 0).count).toBe(0)
  })

  it('one core cell alone (a spark far out) is a small cloud of five red puffs round it, the first on the cell', () => {
    const v = volumeOf((x, y, z) => (x === 1000n && y === 2000n && z === 3000n ? 16 : 8))
    const p = puffsOf(buildNebulaPuffs(v, () => 5))
    expect(p).toHaveLength(NEBULA_PUFFS[4].puffs)
    expect(p.every((q) => q.side === 1 && q.level === 4 && q.birth === 5)).toBe(true)
    expect([p[0].x, p[0].y, p[0].z]).toEqual([0, 0, 0])
    // Float32 in the instance arrays.
    expect(p[0].radius).toBeCloseTo(NEBULA_PUFFS[4].radius, 5)
    // The others within the jitter of the cell, smaller.
    for (const q of p.slice(1)) {
      for (const c of [q.x, q.y, q.z]) expect(Math.abs(c)).toBeLessThanOrEqual(JITTER / 2)
      expect(q.radius).toBeLessThan(NEBULA_PUFFS[4].radius)
    }
  })

  it('a faint haze cell is two dim blue puffs', () => {
    const v = volumeOf((x, y, z) => (x === 1003n && y === 2000n && z === 3000n ? 3 : 8))
    const p = puffsOf(buildNebulaPuffs(v, () => 0))
    expect(p).toHaveLength(NEBULA_PUFFS[1].puffs)
    expect(p.every((q) => q.side === -1 && q.level === 1)).toBe(true)
    expect([p[0].x, p[0].y, p[0].z]).toEqual([3, 0, 0])
  })

  it('a world aligned 2x2x2 group all extreme on one side is one wider, brighter puff at its middle, with the members\' mean tier', () => {
    // World x 1000..1001, y 2000..2001, z 3000..3001: aligned at 2 on every axis. Seven soft red and one bright.
    const inGroup = (x: bigint, y: bigint, z: bigint): boolean => x >= 1000n && x <= 1001n && y >= 2000n && y <= 2001n && z >= 3000n && z <= 3001n
    const v = volumeOf((x, y, z) => (inGroup(x, y, z) ? (x === 1001n && y === 2001n && z === 3001n ? 15 : 14) : 8))
    const built = buildNebulaPuffs(v, () => 0)
    const p = puffsOf(built)
    expect(p).toHaveLength(1)
    expect(built.merged).toBe(1)
    expect(built.cells).toEqual([0, 0, 7, 1, 0])
    const level = (7 * 2 + 3) / 8
    expect(p[0].level).toBeCloseTo(level, 6)
    expect(p[0].side).toBe(1)
    expect(p[0].boost).toBeCloseTo(MERGED_LIGHT, 6)
    const f = level - 2
    expect(p[0].radius).toBeCloseTo(NEBULA_PUFFS[2].radius + (NEBULA_PUFFS[3].radius - NEBULA_PUFFS[2].radius) * f + MERGED_GROW, 5)
    // Its middle, on screen: x right, y up, z out of the screen (world +z runs into it in this view).
    expect([p[0].x, p[0].y, p[0].z]).toEqual([0.5, 0.5, -0.5])
  })

  it('a group with both sides, or a neutral member, stays as each extreme member\'s own puffs', () => {
    const inGroup = (x: bigint, y: bigint, z: bigint): boolean => x >= 1000n && x <= 1001n && y >= 2000n && y <= 2001n && z >= 3000n && z <= 3001n
    const mixed = buildNebulaPuffs(volumeOf((x, y, z) => (inGroup(x, y, z) ? (x === 1000n ? 14 : 2) : 8)), () => 0)
    expect(mixed.merged).toBe(0)
    expect(mixed.count).toBe(8 * NEBULA_PUFFS[2].puffs)
    const holed = buildNebulaPuffs(volumeOf((x, y, z) => (inGroup(x, y, z) ? (x === 1000n && y === 2000n && z === 3000n ? 8 : 13) : 8)), () => 0)
    expect(holed.merged).toBe(0)
    expect(holed.count).toBe(7 * NEBULA_PUFFS[1].puffs)
  })

  it('a group still loading draws nothing until all of it is known, then all at once, born when its last cell was', () => {
    const inGroup = (x: bigint, y: bigint, z: bigint): boolean => x >= 1000n && x <= 1001n && y >= 2000n && y <= 2001n && z >= 3000n && z <= 3001n
    const v = volumeOf((x, y, z) => (inGroup(x, y, z) ? (x === 1000n ? 13 : 3) : 8))
    // One member not yet known.
    const i = ((R + 0) * N + R) * N + R + 1
    const loading = { ...v, values: v.values.slice() }
    loading.values[i] = UNKNOWN
    expect(buildNebulaPuffs(loading, () => 0).count).toBe(0)
    // Known: every member's puffs, each born at the group's latest birth.
    const p = puffsOf(buildNebulaPuffs(v, (j) => (j === i ? 7 : 2)))
    expect(p).toHaveLength(8 * NEBULA_PUFFS[1].puffs)
    expect(p.every((q) => q.birth === 7)).toBe(true)
  })

  it('nothing past the volume\'s radius, where the dots\' ball fade has already taken everything', () => {
    // An extreme corner cell only.
    const v = volumeOf((x, y, z) => (x === 1000n - 9n && y === 2000n - 9n && z === 3000n + 9n ? 16 : 8))
    expect(buildNebulaPuffs(v, () => 0).count).toBe(0)
  })

  it('a walk that moves the volume by a cell finds the same puffs at the same places in the world (no pop, no flicker)', () => {
    // A field with clouds and lone sparks, defined on the world.
    const k = (x: bigint, y: bigint, z: bigint): number => {
      const h = hash01(Number(x % 4096n), Number(y % 4096n), Number(z % 4096n), 99)
      const cloud = (x >> 2n) % 3n === 0n && (y >> 2n) % 2n === 0n ? 14 : 8
      return h < 0.04 ? 0 : h < 0.08 ? 16 : cloud
    }
    const a = volumeOf(k, { x: 1000n, y: 2000n, z: 3000n })
    for (const [dx, dy, dz] of [[1, 0, 0], [0, -1, 0], [0, 0, 1], [3, 2, -1]]) {
      const b = volumeOf(k, { x: 1000n + BigInt(dx), y: 2000n + BigInt(dy), z: 3000n + BigInt(dz) })
      // In a's frame: b's screen offsets plus the move (x right, y up, z into the screen).
      const shift = [dx, dy, -dz]
      const key = (q: Puff, s: number[]): string => [q.x + s[0], q.y + s[1], q.z + s[2], q.level, q.side, q.seed, q.radius].map((n) => n.toFixed(4)).join(',')
      const inner = (q: Puff, s: number[]): boolean => Math.hypot(q.x + s[0], q.y + s[1], q.z + s[2]) < 5
      const pa = puffsOf(buildNebulaPuffs(a, () => 0)).filter((q) => inner(q, [0, 0, 0])).map((q) => key(q, [0, 0, 0])).sort()
      const pb = puffsOf(buildNebulaPuffs(b, () => 0)).filter((q) => inner(q, shift)).map((q) => key(q, shift)).sort()
      expect(pa.length).toBeGreaterThan(20)
      expect(pb).toEqual(pa)
    }
  })

  it('a turn of the view keeps every puff\'s seed and tier: they belong to the world\'s cell, not the screen\'s', () => {
    // Inside 7 cells of the middle only, so a puff's jitter never takes it past the ball's edge in one view and not the other.
    const near = (x: bigint, y: bigint, z: bigint): boolean => Number((x - 1000n) ** 2n + (y - 2000n) ** 2n + (z - 3000n) ** 2n) < 49
    const k = (x: bigint, y: bigint, z: bigint): number => (near(x, y, z) && hash01(Number(x), Number(y), Number(z), 5) < 0.1 ? 15 : 8)
    const turned: ViewAxes = { right: { axis: 'z', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'x', dir: 1 } }
    const seeds = (axes: ViewAxes): string[] => puffsOf(buildNebulaPuffs(volumeOf(k, undefined, axes), () => 0)).map((q) => `${q.seed.toFixed(6)}:${q.level}`).sort()
    const a = seeds(CANON)
    expect(a.length).toBeGreaterThan(50)
    expect(seeds(turned)).toEqual(a)
  })

  it('a cell\'s puffs sit at the same places in the world under any view: canonical, flipped or turned', () => {
    const centre = { x: 1000n, y: 2000n, z: 3000n }
    // One core cell, off the middle on every axis.
    const k = (x: bigint, y: bigint, z: bigint): number => (x === 1002n && y === 1999n && z === 3003n ? 16 : 8)
    const views: ViewAxes[] = [
      CANON,
      { right: { axis: 'x', dir: -1 }, up: { axis: 'y', dir: -1 }, out: { axis: 'z', dir: 1 } },
      { right: { axis: 'z', dir: 1 }, up: { axis: 'x', dir: -1 }, out: { axis: 'y', dir: 1 } },
    ]
    const world = (axes: ViewAxes): string[] => puffsOf(buildNebulaPuffs(volumeOf(k, centre, axes), () => 0)).map((q) => {
      // Screen offset s from the middle lies along world axis axes[s].axis, running its dir.
      const at = { x: 0, y: 0, z: 0 }
      const screen = [axes.right, axes.up, axes.out]
      ;[q.x, q.y, q.z].forEach((v, s) => { at[screen[s].axis] += v * screen[s].dir })
      return [at.x, at.y, at.z].map((n) => n.toFixed(4)).join(',')
    }).sort()
    const canon = world(CANON)
    expect(canon).toHaveLength(NEBULA_PUFFS[4].puffs)
    expect(canon).toContain(['2.0000', '-1.0000', '3.0000'].join(','))
    for (const v of views.slice(1)) expect(world(v)).toEqual(canon)
  })

  it('a rebuild that fits reuses the same arrays: walking makes no new ones', () => {
    const v = volumeOf((x, y, z) => (hash01(Number(x), Number(y), Number(z), 1) < 0.05 ? 2 : 8))
    const first = buildNebulaPuffs(v, () => 0)
    const second = buildNebulaPuffs(v, () => 0)
    expect(second.puff).toBe(first.puff)
    expect(second.look).toBe(first.look)
  })

  it('at a coarse zoom the volume is far apart in the world, and still the same rules', () => {
    const v = volumeOf((x, y, z) => (x === 1n << 40n && y === 2n << 40n && z === 3n << 40n ? 0 : 8), { x: 1n << 40n, y: 2n << 40n, z: 3n << 40n }, CANON, 40)
    const p = puffsOf(buildNebulaPuffs(v, () => 0))
    expect(p).toHaveLength(NEBULA_PUFFS[4].puffs)
    expect(p.every((q) => q.side === -1 && q.level === 4)).toBe(true)
  })
})

describe('the far cloud (owner, 2026-12-16: "I\'d like to see them from a greater distance")', () => {
  const smooth = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
  /** A level's weight at `rim` render cells from the cursor, as PUFF_VERTEX takes it from its shell. */
  const weight = (s: Vector4, rim: number): number => smooth(s.x, s.y, rim) * (1 - smooth(s.z, s.w, rim))

  it('reaches 16 times as far as the volume in four coarser levels, none past the coarsest zoom, each centred on its own cell', () => {
    expect(NEBULA_FAR_LEVELS).toBe(4)
    expect(farLevels(0)).toEqual([1, 2, 3, 4])
    expect(farLevels(MAX_SCALE_EXP - 2)).toEqual([1, 2])
    expect(farLevels(MAX_SCALE_EXP)).toEqual([])
    expect(farCentre({ x: 1037n, y: 2048n, z: 3071n }, 4)).toEqual({ x: 1024n, y: 2048n, z: 3056n })
  })

  it('hands each level on to the next whole: wherever two levels overlap their light adds to one, and the outermost goes out to black', () => {
    for (const top of [1, 2, 4]) {
      const shells = Array.from({ length: top + 1 }, (_, l) => shellOf(l, top, R, new Vector4()))
      for (let rim = 0; rim <= R * 2 ** top * 1.2; rim += 0.25) {
        const sum = shells.reduce((t, s) => t + weight(s, rim), 0)
        const edge = R * 2 ** top
        if (rim < edge * LAST_FADE[0]) expect(sum, `top ${top}, rim ${rim}`).toBeCloseTo(1, 9)
        if (rim >= edge * LAST_FADE[1]) expect(sum).toBe(0)
        expect(sum).toBeLessThanOrEqual(1 + 1e-9)
      }
      // The volume is whole round you; the last level is gone before its ball's edge, whose middle may be its cell's width off yours.
      expect(weight(shells[0], 0)).toBe(1)
      expect(LAST_FADE[1] * R * 2 ** top + Math.sqrt(3) * 2 ** top).toBeLessThan(R * 2 ** top)
      expect(OUT_FADE[1] * R * 2 ** top + Math.sqrt(3) * 2 ** top).toBeLessThan(R * 2 ** top)
      expect(ballOf(top, R)).toBeGreaterThan(R * 2 ** top)
    }
    // With no far level the volume fades as it always did, with the dots.
    expect(shellOf(0, 0, R, new Vector4()).toArray()).toEqual([-2, -1, R * ONLY_FADE[0], R * ONLY_FADE[1]])
  })

  it('a far level\'s puffs are its cells\' width apart and wide, and carry that much more light, at most two to a cell', () => {
    const v = volumeOf((x, y, z) => (x === 1003n && y === 2000n && z === 3000n ? 16 : 8))
    const near = puffsOf(buildNebulaPuffs(v, () => 0))
    const far = puffsOf(buildNebulaPuffs(v, () => 0, farOptions(3)))
    expect(near).toHaveLength(NEBULA_PUFFS[4].puffs)
    expect(far).toHaveLength(2)
    expect([far[0].x, far[0].y, far[0].z]).toEqual([3 * 8, 0, 0])
    expect(far[0].radius).toBeCloseTo(near[0].radius * 8, 4)
    expect(far[0].boost).toBeCloseTo(near[0].boost * 8 * FAR_LIGHT, 4)
    expect(far.every((q) => q.side === 1 && q.level === 4)).toBe(true)
  })

  it('from afar only the deeper cloud: a faint cell, or a merged group faint on the whole, makes no far puff; the near volume keeps them', () => {
    expect(FAR_MIN_TIER).toBe(2)
    expect(FAR_LIGHT).toBeGreaterThan(0.1)
    expect(FAR_LIGHT).toBeLessThan(0.6)
    // One faint cell (K 3, tier 1) and one soft (K 2, tier 2), apart.
    const v = volumeOf((x, y, z) => (x === 1003n && y === 2000n && z === 3000n ? 3 : x === 997n && y === 2000n && z === 3000n ? 2 : 8))
    const near = puffsOf(buildNebulaPuffs(v, () => 0))
    const far = puffsOf(buildNebulaPuffs(v, () => 0, farOptions(2)))
    expect(near.some((q) => q.level === 1)).toBe(true)
    expect(near.some((q) => q.level === 2)).toBe(true)
    expect(far.length).toBeGreaterThan(0)
    expect(far.every((q) => q.level === 2)).toBe(true)
    // A whole group of faint cells merges near, and is left out far.
    const faint = volumeOf(() => 3)
    expect(buildNebulaPuffs(faint, () => 0).merged).toBeGreaterThan(0)
    expect(buildNebulaPuffs(faint, () => 0, farOptions(2)).count).toBe(0)
  })

  it('past the volume round you the cloud darkens with distance from your cursor, the far levels\' with it', () => {
    expect(FAR_DIM).toBeGreaterThan(1)
    expect(PUFF_VERTEX).toContain('fade *= pow(min(1.0, uDistance.x / max(rim, 1e-3)), uDistance.y);')
    const m = puffMaterial(1, R)
    expect((m.uniforms.uDistance.value as Vector2).toArray()).toEqual([R, FAR_DIM])
    m.dispose()
  })

  it('when the far cloud is all round draws only a share of its puffs, the same ones every frame, never fewer of the near cloud\'s', () => {
    expect(farKeep(0)).toBe(1)
    expect(farKeep(FAR_BUDGET)).toBe(1)
    expect(farKeep(FAR_BUDGET * 4)).toBeCloseTo(0.25, 9)
    // Left out by its own seed (a collapsed quad, no pixels), its light untouched.
    expect(PUFF_VERTEX).toContain('float r = light * fogged > 0.002 && fract(seed * 91.7) < uFarKeep ? radius : 0.0;')
    expect(PUFF_VERTEX).not.toMatch(/fade \*?=[^;]*uFarKeep/)
    const rig = newNebulaRig(R)
    const { gl } = fakeRenderer(undefined, true, false)
    const { puffs, composite } = meshes()
    const farGeometry = new InstancedBufferGeometry()
    farGeometry.instanceCount = FAR_BUDGET * 2
    const far = new Mesh(farGeometry, new MeshBasicMaterial()); far.userData.nebulaLevel = 3
    drawNebulaBuffer(rig, gl, new Camera(), 0, [puffs, far], composite, 1)
    expect((puffs.material as unknown as ShaderMaterial).uniforms.uFarKeep.value).toBe(1)
    expect((far.material as unknown as ShaderMaterial).uniforms.uFarKeep.value).toBeCloseTo(0.5, 9)
  })
})

describe('a zoom out', () => {
  it('fades every newly shown level in from nothing over FADE_IN_S, as the volume round you always has, even when its grid was loaded already', () => {
    vi.stubGlobal('window', {})
    const clock = vi.spyOn(performance, 'now')
    let t = 4_000_000
    clock.mockImplementation(() => t)
    const births = (made: ReturnType<typeof nebulaGeometry>): number[] => {
      const a = made!.geometry.getAttribute('aPuff')
      const out: number[] = []
      for (let i = 0; i < a.count; i++) out.push(a.getW(i))
      made!.geometry.dispose()
      return out
    }
    const cloud = (): number => 15
    // The prod curve, PUFF_VERTEX's: smoothstep of the time since a puff's birth over uFadeIn.
    expect(PUFF_VERTEX).toContain('float grow = clamp((uNow - aPuff.w) / uFadeIn, 0.0, 1.0);')
    expect(PUFF_VERTEX).toContain('fade *= grow * grow * (3.0 - 2.0 * grow);')
    const grow = (age: number): number => { const g = Math.min(1, Math.max(0, age / FADE_IN_S)); return g * g * (3 - 2 * g) }
    expect(FADE_IN_S).toBe(0.25)
    for (const level of [0, 1, 2, 3, 4]) {
      const book = newBirthBook()
      const opts = level === 0 ? undefined : farOptions(level)
      // Each level's puffs take the same fade time (and the same clock: uNow and uFadeIn on every level's material).
      expect(puffMaterial(1, R).uniforms.uFadeIn.value).toBe(FADE_IN_S)
      // First shown: born now, so at nothing now and whole FADE_IN_S later.
      const first = births(nebulaGeometry(volumeOf(cloud, undefined, CANON, level) as never, book, opts))
      expect(first.length).toBeGreaterThan(0)
      for (const b of first) expect(b).toBe(t / 1000)
      // Seen again at the same zoom (a rebuild as cells arrive): kept, no second fade.
      t += 5000
      for (const b of births(nebulaGeometry(volumeOf(cloud, undefined, CANON, level) as never, book, opts))) expect(b).toBe(first[0])
      // Zoomed out: the grid one zoom up, every cell of it known at once (loaded already as a far level). Every puff
      // born now: none carried over from the old grid's cells, so none shown whole at once.
      t += 5000
      const now = t / 1000
      const zoomed = births(nebulaGeometry(volumeOf(cloud, undefined, CANON, level + 1) as never, book, opts))
      expect(zoomed.length).toBeGreaterThan(0)
      for (const b of zoomed) {
        expect(b).toBe(now)
        expect(grow(now - b)).toBe(0)
        expect(grow(now + FADE_IN_S / 2 - b)).toBeCloseTo(0.5, 9)
        expect(grow(now + FADE_IN_S - b)).toBe(1)
      }
    }
    vi.unstubAllGlobals()
  })
})

describe('inside a strong nebula', () => {
  it('measures how much of the ball round you is the soft tier or stronger, its side and its mean tier', () => {
    // All red soft: all of it.
    expect(nebulaImmersion(volumeOf(() => 14), FAR_MIN_TIER)).toEqual({ share: 1, known: true, side: 1, tier: 2 })
    // Blue, bright and core alternating: all of it, blue, tier 3.5.
    const mixed = nebulaImmersion(volumeOf((x) => (x % 2n === 0n ? 1 : 0)), FAR_MIN_TIER)
    expect(mixed.side).toBe(-1)
    expect(mixed.share).toBe(1)
    expect(mixed.tier).toBeCloseTo(3.5, 1)
    // Faint haze is not counted: a weak nebula all round is none of it.
    expect(nebulaImmersion(volumeOf(() => 3), FAR_MIN_TIER).share).toBe(0)
    // Every tenth plane strong: about a tenth.
    const tenth = nebulaImmersion(volumeOf((x) => (x % 10n === 0n ? 15 : 8)), FAR_MIN_TIER)
    expect(tenth.share).toBeGreaterThan(0.05)
    expect(tenth.share).toBeLessThan(0.15)
    // Mostly still unknown: it says so, and nothing yet, whatever the known part is.
    const v = volumeOf(() => 15)
    for (let i = 0; i < v.values.length; i++) if (i % 3 !== 0) v.values[i] = UNKNOWN
    expect(nebulaImmersion(v, FAR_MIN_TIER)).toMatchObject({ share: 0, known: false })
    // Over half known: it can tell.
    for (let i = 0; i < v.values.length; i++) if (i % 3 === 1) v.values[i] = 15
    expect(nebulaImmersion(v, FAR_MIN_TIER)).toMatchObject({ share: 1, known: true })
  })

  it('keeps whether you are inside, and its sky, while the volume round you loads (TerrainNebula reads only a known one)', () => {
    const src = readFileSync(fileURLToPath(new URL('../TerrainNebula.tsx', import.meta.url)), 'utf8')
    expect(src).toContain('if (immersion?.known) {')
    expect(src).toContain('inside.current = insideNebula(inside.current, immersion.share)')
    expect(src).toContain('f.inside = inside.current ? skyKept.current : null')
  })

  it('is in from INSIDE_ON and out only under INSIDE_OFF, so the edge of one never flickers', () => {
    expect(INSIDE_OFF).toBeLessThan(INSIDE_ON)
    // A strong nebula is about seven tenths of its ball (12-17 probe scenes), a weak one about a tenth.
    expect(INSIDE_ON).toBeLessThan(0.65)
    expect(INSIDE_OFF).toBeGreaterThan(0.15)
    expect(insideNebula(false, INSIDE_ON - 0.01)).toBe(false)
    expect(insideNebula(false, INSIDE_ON)).toBe(true)
    expect(insideNebula(true, INSIDE_OFF)).toBe(true)
    expect(insideNebula(true, INSIDE_OFF - 0.01)).toBe(false)
  })
})

describe('the noise', () => {
  it('is made once to a fixed size, the same every time, with real variation in both layers', () => {
    const a = makeNoise(), b = makeNoise()
    expect(a.length).toBe(NOISE_SIZE * NOISE_SIZE * 4)
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true)
    for (const ch of [0, 1]) {
      let lo = 255, hi = 0
      for (let i = ch; i < a.length; i += 4) { lo = Math.min(lo, a[i]); hi = Math.max(hi, a[i]) }
      expect(hi - lo).toBeGreaterThan(60)
    }
  })
})

/** A renderer that records what the frame asks of it. */
function fakeRenderer(size = { x: 585, y: 1266 }, halfFloat = true, record = true) {
  const calls: string[] = []
  const log = (c: string): void => { if (record) calls.push(c) }
  let target: unknown = null
  const clear = new Color(0.1, 0.2, 0.3)
  let clearAlpha = 1
  const gl = {
    autoClear: true,
    getDrawingBufferSize: (v: Vector2) => v.set(size.x, size.y),
    getContext: () => ({ getExtension: (n: string) => (halfFloat && n === 'EXT_color_buffer_float' ? {} : null) }),
    getRenderTarget: () => target,
    setRenderTarget: (t: unknown) => { target = t; log(t ? 'target' : 'screen') },
    getClearColor: (c: Color) => c.copy(clear),
    getClearAlpha: () => clearAlpha,
    setClearColor: (c: Color | number, a: number) => { if (typeof c === 'number') clear.setHex(c); else clear.copy(c); clearAlpha = a },
    clear: () => { log('clear') },
    render: (o: { name?: string }, camera: Camera) => { if (record) log(`render:${o.name}:${camera.layers.isEnabled(NEBULA_LAYER)}`) },
  }
  return { gl: gl as unknown as NebulaRenderer, calls, state: { get target() { return target }, clear, get clearAlpha() { return clearAlpha }, get autoClear() { return gl.autoClear } }, size }
}

function meshes() {
  const puffs = new Mesh(QUAD, new MeshBasicMaterial())
  puffs.name = 'puffs'
  const composite = new Mesh(QUAD, new MeshBasicMaterial())
  composite.name = 'composite'
  composite.visible = false
  const front = new Mesh(QUAD, new MeshBasicMaterial())
  front.name = 'front'
  front.visible = false
  return { puffs, composite, front }
}

/** What `run` allocated in KB, by V8's sampling heap profiler (as frameAlloc.test.ts). */
async function allocatedKb(run: () => void): Promise<number> {
  const s = new inspector.Session()
  s.connect()
  const post = <T>(method: string, params?: object): Promise<T> =>
    new Promise((resolve, reject) => { s.post(method, params as never, (e, r) => (e ? reject(e) : resolve(r as T))) })
  try {
    await post('HeapProfiler.startSampling', { samplingInterval: 256, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true })
    run()
    interface Node { selfSize: number; children: Node[] }
    const { profile } = await post<{ profile: { head: Node } }>('HeapProfiler.stopSampling')
    const sum = (n: Node): number => n.selfSize + n.children.reduce((t, c) => t + sum(c), 0)
    return sum(profile.head) / 1024
  } finally {
    s.disconnect()
  }
}

describe('a frame of the nebula', () => {
  afterEach(() => { vi.restoreAllMocks() })
  it('draws first of everything, from a layer the view never draws, after every camera pose and before the composer', () => {
    expect(NEBULA_ORDER).toBeLessThan(-10) // under the hyperspace cone's -10, the lowest order in the scene
    // Its front lay after every face, see-through or sorted with them, dot and overlay; before the marks and the cursor.
    expect(NEBULA_FRONT_ORDER).toBeGreaterThan(OVERLAY_ORDER)
    expect(NEBULA_FRONT_ORDER).toBeLessThan(MARK_ORDER)
    expect(NEBULA_LAYER).not.toBe(0)
    expect(NEBULA_PRIORITY).toBeGreaterThan(0.95) // SmashKick's shake
    expect(NEBULA_PRIORITY).toBeLessThan(1) // the composer
    expect(NEBULA_DIV).toBe(4)
  })

  it('with no puffs, hides the composite and draws nothing', () => {
    const rig = newNebulaRig(R)
    const { gl, calls } = fakeRenderer()
    const { puffs, composite } = meshes()
    composite.visible = true
    drawNebulaBuffer(rig, gl, new Camera(), 0, puffs, composite, 0)
    expect(composite.visible).toBe(false)
    expect(calls).toEqual([])
    expect(rig.gpu).toBeNull()
    expect(rig.drawnFor).toBeNull()
  })

  it('adds the puffs into a quarter size half-float buffer from the frame\'s camera, its layer on only while it draws, and puts the renderer back', () => {
    const rig = newNebulaRig(R)
    const { gl, calls, state, size } = fakeRenderer()
    const { puffs, composite } = meshes()
    const camera = new Camera()
    drawNebulaBuffer(rig, gl, camera, 3, puffs, composite, 12)
    expect(composite.visible).toBe(true)
    expect(calls).toEqual(['target', 'clear', 'render:puffs:true', 'screen'])
    expect(camera.layers.isEnabled(NEBULA_LAYER)).toBe(false)
    expect(state.target).toBeNull()
    expect(state.clear.getHex()).toBe(new Color(0.1, 0.2, 0.3).getHex())
    expect(state.clearAlpha).toBe(1)
    expect(state.autoClear).toBe(true)
    expect(rig.drawnFor).toBe(camera)
    const t = rig.gpu!.target as WebGLRenderTarget
    expect([t.width, t.height]).toEqual([Math.ceil(size.x / 4), Math.ceil(size.y / 4)])
    expect(t.texture.type).toBe(HalfFloatType)
    expect(puffs.material).toBe(rig.gpu!.puffs)
    expect(composite.material).toBe(rig.gpu!.composite)
    const cu = rig.gpu!.composite.uniforms
    expect(cu.uMark.value).toBe(BLOOM_BLIND_ALPHA)
    expect(BLOOM_BLIND_ALPHA).toBeGreaterThan(0)
    expect(BLOOM_BLIND_ALPHA).toBeLessThan(0.0005) // the bloom's own threshold on alpha (worldBloom.tsx)
    expect(cu.uResolution.value.toArray()).toEqual([size.x, size.y])
    expect(rig.gpu!.puffs.uniforms.uTime.value).toBe(3)
    // Where your cursor is, the cloud is barely thinned: a spark you put the cursor on stays (owner, 2026-12-14).
    const clear = rig.gpu!.puffs.uniforms.uClear.value
    expect(clear.x).toBeLessThan(clear.y)
    expect(clear.z).toBeGreaterThanOrEqual(0.75)
    expect(clear.z).toBeLessThan(1)
    // VIEW keeps a haze all round the camera; WALK clears the eye.
    expect(rig.gpu!.puffs.uniforms.uNearFade.value.toArray()).toEqual([...NEAR_VIEW])
    expect(NEAR_VIEW[2]).toBeGreaterThanOrEqual(0.5)
    expect(NEAR_VIEW[1]).toBeLessThanOrEqual(2.5)
    expect(NEAR_WALK[2]).toBe(0)
    drawNebulaBuffer(rig, gl, camera, 4, puffs, composite, 12, 1)
    expect(rig.gpu!.puffs.uniforms.uNearFade.value.toArray()).toEqual([...NEAR_WALK])
    // Pressing WALK glides the camera onto the eye over several frames, and the range with it, never at once.
    drawNebulaBuffer(rig, gl, camera, 4.5, puffs, composite, 12, 0.25)
    const mid = rig.gpu!.puffs.uniforms.uNearFade.value.toArray()
    for (let i = 0; i < 3; i++) expect(mid[i]).toBeCloseTo(NEAR_VIEW[i] + (NEAR_WALK[i] - NEAR_VIEW[i]) * 0.25, 6)
    drawNebulaBuffer(rig, gl, camera, 5, puffs, composite, 12, 0)
    expect(rig.gpu!.puffs.uniforms.uNearFade.value.toArray()).toEqual([...NEAR_VIEW])
    // Its own uniforms move every frame, so it is ambient to the frame gate (lib/frameGate.ts).
    expect(rig.gpu!.puffs.userData.ambient).toBe(true)
    expect(rig.gpu!.composite.userData.ambient).toBe(true)
    // Neither tests depth, so nothing it draws hides anything, and nothing drawn later is hidden by it.
    expect(rig.gpu!.composite.depthTest).toBe(false)
    expect(rig.gpu!.composite.depthWrite).toBe(false)
    disposeNebulaRig(rig)
    expect(rig.gpu).toBeNull()
  })

  it('in front of a shard or a block, lays a share of the cloud again after everything opaque, at the cloud\'s depth; in the open the two add to the whole', () => {
    const rig = newNebulaRig(R)
    const { gl } = fakeRenderer()
    const { puffs, composite, front } = meshes()
    drawNebulaBuffer(rig, gl, new Camera(), 0, puffs, composite, 12, 0, front)
    const g = rig.gpu!
    expect(front.visible).toBe(true)
    expect(front.material).toBe(g.front)
    // Dimmed, not hidden: enough that its colour reads, quiet enough that a built chunk is not fogged.
    expect(NEBULA_FRONT).toBeGreaterThanOrEqual(0.3)
    expect(NEBULA_FRONT).toBeLessThanOrEqual(0.5)
    expect(g.front.uniforms.uFront.value).toBe(NEBULA_FRONT)
    expect(g.composite.uniforms.uKeep.value).toBeCloseTo(1 - NEBULA_FRONT, 9)
    // Drawn after every opaque thing (three's transparent queue), tested against their depth, writing none.
    expect(g.front.transparent).toBe(true)
    expect(g.front.depthTest).toBe(true)
    expect(g.front.depthWrite).toBe(false)
    expect(g.composite.transparent).toBe(false)
    // Both read the same buffer and cover the same ball.
    expect(g.front.uniforms.uNebula.value).toBe(g.target.texture)
    expect(g.front.uniforms.uBallRadius.value).toBe(g.composite.uniforms.uBallRadius.value)
    expect(g.front.userData.ambient).toBe(true)
    // Without a front composite (or with no cloud), the first carries the whole cloud, as before.
    drawNebulaBuffer(rig, gl, new Camera(), 0, puffs, composite, 12, 0, null)
    expect(g.composite.uniforms.uKeep.value).toBe(1)
    drawNebulaBuffer(rig, gl, new Camera(), 0, puffs, composite, 0, 0, front)
    expect(front.visible).toBe(false)
    expect(composite.visible).toBe(false)
  })

  it('draws every level\'s puffs, each with its own shell round the cursor, and darkens them by the scene\'s fog', () => {
    const rig = newNebulaRig(R)
    const { gl, calls } = fakeRenderer()
    const { puffs, composite } = meshes()
    const far1 = new Mesh(QUAD, new MeshBasicMaterial()); far1.name = 'far1'; far1.userData.nebulaLevel = 1
    const far3 = new Mesh(QUAD, new MeshBasicMaterial()); far3.name = 'far3'; far3.userData.nebulaLevel = 3
    composite.position.set(4, 5, 6)
    drawNebulaBuffer(rig, gl, new Camera(), 0, [puffs, far1, far3], composite, 30, 0, null, { near: 80, far: 250 })
    expect(calls).toEqual(['target', 'clear', 'render:puffs:true', 'render:far1:true', 'render:far3:true', 'screen'])
    const g = rig.gpu!
    expect(puffs.material).toBe(g.puffs)
    for (const [m, l] of [[puffs, 0], [far1, 1], [far3, 3]] as const) {
      const u = (m.material as unknown as typeof g.puffs).uniforms
      expect(m.material).toBe(g.levels[l])
      // Level 3 is the outermost here, so it goes out to black; the others hand on.
      expect((u.uShell.value as Vector4).toArray()).toEqual(shellOf(l, 3, R, new Vector4()).toArray())
      expect(u.uCentre.value.toArray()).toEqual([4, 5, 6])
      expect(u.uFog.value.toArray()).toEqual([80, 250])
      // A half-float buffer: the composites lay the fog on, after their shoulder.
      expect(u.uFogLate.value).toBe(1)
    }
    expect(g.composite.uniforms.uFog.value.toArray()).toEqual([80, 250])
    expect(g.front.uniforms.uFog.value.toArray()).toEqual([80, 250])
    expect([g.composite.uniforms.uFogLate.value, g.front.uniforms.uFogLate.value]).toEqual([1, 1])
    expect(new Set([puffs.material, far1.material, far3.material]).size).toBe(3)
    expect(g.composite.uniforms.uBallRadius.value).toBe(ballOf(3, R))
    // No fog in the scene: nothing darkened by it.
    drawNebulaBuffer(rig, gl, new Camera(), 0, [puffs], composite, 30)
    expect(g.puffs.uniforms.uFog.value.x).toBeGreaterThan(1e6)
    expect(g.composite.uniforms.uFog.value.x).toBeGreaterThan(1e6)
    expect(g.composite.uniforms.uBallRadius.value).toBe(ballOf(0, R))
  })

  it('lays the fog on after the shoulder, so a thick cloud darkens in it as much as a thin one, and keeps its hue', () => {
    // The puffs only drop what the fog wholly hides, where the buffer is half-float; an 8-bit one has them take it.
    const body = PUFF_VERTEX.slice(PUFF_VERTEX.indexOf('void main()'))
    expect(body).toContain('float fogged = 1.0 - smoothstep(uFog.x, uFog.y, length(mv.xyz));')
    expect(body).toContain('fade *= mix(fogged, 1.0, uFogLate);')
    expect(body).toContain('light * fogged > 0.002')
    // Both composites take the same share of it, at the cloud's mean depth out along the texel's sight line, so in the
    // open the two still sum to the whole cloud, and all three channels alike.
    for (const f of [COMPOSITE_FRAGMENT, COMPOSITE_FRONT_FRAGMENT]) {
      expect(f).toContain('float along = (c.r + c.g + c.b) / c.a * length(vec3(ndc / vRay, 1.0));')
      expect(f).toContain('fogged = 1.0 - smoothstep(uFog.x, uFog.y, along);')
    }
    expect(COMPOSITE_FRAGMENT).toContain('shown *= fogged * kept * uOn * mix(uKeep, 1.0, behind);')
    expect(COMPOSITE_FRONT_FRAGMENT).toContain('* fogged * kept * uFront * (1.0 - smoothstep(uBehind.x, uBehind.y, depth));')
    expect(COMPOSITE_VERTEX).toContain('vRay = vec2(projectionMatrix[0][0], projectionMatrix[1][1]);')
    // Why: through the shoulder, a dense core the fog leaves half its light would show barely dimmer.
    const core = nebulaColour(4, -1)
    const dense = (light: number) => Math.max(...nebulaShown([core[0] * light, core[1] * light, core[2] * light], NEBULA_EXPOSURE, NEBULA_LEVEL))
    expect(dense(4) / dense(8)).toBeGreaterThan(0.9)
  })

  it('with no shard or block drawn, draws no front composite: the first carries the whole cloud', () => {
    const rig = newNebulaRig(R)
    const { gl } = fakeRenderer()
    const { puffs, composite, front } = meshes()
    const clock = vi.spyOn(performance, 'now')
    let t = 2_000_000
    clock.mockImplementation(() => t)
    const state: NebulaFrameState = { fronts: false, inside: null }
    const frame = (ms: number): void => { t += ms; drawNebulaBuffer(rig, gl, new Camera(), 0, puffs, composite, 12, 0, front, null, state) }
    frame(0)
    expect(front.visible).toBe(false)
    expect(rig.gpu!.composite.uniforms.uKeep.value).toBe(1)
    // A shard or a block comes into reach: the front composite fades in over FRONT_FADE_S, the first giving up as much,
    // so the open stays whole all the way and the cloud over the block never pops.
    expect(FRONT_FADE_S).toBeGreaterThanOrEqual(0.2)
    expect(FRONT_FADE_S).toBeLessThanOrEqual(0.5)
    state.fronts = true
    const u = (): [number, number] => [rig.gpu!.front.uniforms.uFront.value as number, rig.gpu!.composite.uniforms.uKeep.value as number]
    frame((FRONT_FADE_S * 1000) / 2)
    expect(front.visible).toBe(true)
    expect(u()[0]).toBeCloseTo(NEBULA_FRONT / 2, 6)
    expect(u()[0] + u()[1]).toBeCloseTo(1, 9)
    frame(FRONT_FADE_S * 1000)
    expect(u()[0]).toBeCloseTo(NEBULA_FRONT, 9)
    expect(u()[1]).toBeCloseTo(1 - NEBULA_FRONT, 9)
    // And out the same way when the last leaves reach (or a zoom takes it out), drawn until it is gone.
    state.fronts = false
    frame((FRONT_FADE_S * 1000) / 4)
    expect(front.visible).toBe(true)
    expect(u()[0]).toBeCloseTo(NEBULA_FRONT * 0.75, 6)
    expect(u()[0] + u()[1]).toBeCloseTo(1, 9)
    frame(FRONT_FADE_S * 1000)
    expect(front.visible).toBe(false)
    expect(u()).toEqual([0, 1])
    // Who draws shards says how many, and takes them back when it goes.
    const a = {}, b = {}
    const was = nebulaFrontTargets()
    setNebulaFrontTargets(a, 3)
    setNebulaFrontTargets(b, 2)
    expect(nebulaFrontTargets()).toBe(was + 5)
    setNebulaFrontTargets(a, 1)
    expect(nebulaFrontTargets()).toBe(was + 3)
    setNebulaFrontTargets(a, 0)
    setNebulaFrontTargets(b, 0)
    expect(nebulaFrontTargets()).toBe(was)
  })

  it('counts the blocks as well as the shards: your field\'s chunks and a far focus\'s or TV\'s, each while drawn, none once gone', () => {
    const read = (f: string): string => readFileSync(fileURLToPath(new URL(`../${f}`, import.meta.url)), 'utf8')
    const layer = read('TerrainLayer.tsx')
    expect(layer).toContain('setNebulaFrontTargets(nebulaOwner.current, show ? meshes.current.size : 0)')
    expect(layer).toContain('return () => setNebulaFrontTargets(o, 0)')
    const tv = read('TvTerrain.tsx')
    expect(tv).toContain('setNebulaFrontTargets(nebulaOwner.current, g.visible ? built.current.size : 0)')
    expect(tv).toContain('return () => setNebulaFrontTargets(o, 0)')
    expect(read('FarTerrain.tsx')).toContain('<TvTerrain')
    expect(read('WorldShards.tsx')).toContain('setNebulaFrontTargets(owner.current,')
    // The rooms' walls and the far chunks' boxes write no depth: they never hide the cloud, so need no front composite.
    expect(read('Rooms.tsx')).toMatch(/transparent: true,\s*depthWrite: false/)
    expect(read('ChunkFarCubes.tsx')).toMatch(/transparent: true,\s*depthWrite: false/)
  })

  it('inside a strong nebula, lets the far levels go out over INSIDE_FADE_S, draws the volume\'s own cloud in its own ball, and lays its sky behind everything; out of it, back', () => {
    const clock = vi.spyOn(performance, 'now')
    let t = 1000_000
    clock.mockImplementation(() => t)
    const rig = newNebulaRig(R)
    const { gl, calls } = fakeRenderer()
    const { puffs, composite } = meshes()
    const far2 = new Mesh(QUAD, new MeshBasicMaterial()); far2.name = 'far2'; far2.userData.nebulaLevel = 2
    const sky = nebulaSky({ side: -1, tier: 3 }, new Color())
    const state: NebulaFrameState = { fronts: true, inside: null }
    const frame = (): void => { calls.length = 0; drawNebulaBuffer(rig, gl, new Camera(), 0, [puffs, far2], composite, 30, 0, null, null, state) }
    // Outside: every level, the levels' ball, no sky.
    frame()
    expect(calls).toContain('render:far2:true')
    expect(rig.inside).toBe(0)
    expect(rig.sky.getHex()).toBe(0)
    const g = rig.gpu!
    expect(g.composite.uniforms.uBallRadius.value).toBe(ballOf(2, R))
    // In: half way through, the far level at half its light and the sky at half.
    state.inside = sky
    t += (INSIDE_FADE_S * 1000) / 2
    frame()
    expect(rig.inside).toBeCloseTo(0.5, 6)
    expect(calls).toContain('render:far2:true')
    expect((far2.material as unknown as ShaderMaterial).uniforms.uFade.value).toBeCloseTo(0.5, 6)
    expect(g.puffs.uniforms.uFade.value).toBe(1)
    expect(rig.sky.r).toBeCloseTo(sky.r * 0.5, 6)
    expect(rig.sky.b).toBeCloseTo(sky.b * 0.5, 6)
    // The volume's own cloud going out as it does alone, half way.
    const half = shellOf(0, 2, R, new Vector4(), 0.5).toArray()
    const drawn = (g.puffs.uniforms.uShell.value as Vector4).toArray()
    for (let i = 0; i < 4; i++) expect(drawn[i]).toBeCloseTo(half[i], 6)
    expect(half[3]).toBeGreaterThan(shellOf(0, 2, R, new Vector4()).w)
    expect(half[3]).toBeLessThan(shellOf(0, 0, R, new Vector4()).w)
    // All the way in: no far level drawn, the volume's own ball and shell, the whole sky.
    t += INSIDE_FADE_S * 1000
    frame()
    expect(rig.inside).toBe(1)
    expect(calls).toContain('render:puffs:true')
    expect(calls).not.toContain('render:far2:true')
    expect(g.composite.uniforms.uBallRadius.value).toBe(ballOf(0, R))
    expect((g.puffs.uniforms.uShell.value as Vector4).toArray()).toEqual(shellOf(0, 0, R, new Vector4()).toArray())
    expect(rig.sky.equals(sky)).toBe(true)
    // Out again: the far level comes back as the sky goes, over the same time.
    state.inside = null
    t += (INSIDE_FADE_S * 1000) / 4
    frame()
    expect(rig.inside).toBeCloseTo(0.75, 6)
    expect(calls).toContain('render:far2:true')
    expect((far2.material as unknown as ShaderMaterial).uniforms.uFade.value).toBeCloseTo(0.25, 6)
    expect(rig.sky.b).toBeCloseTo(sky.b * 0.75, 6)
    t += INSIDE_FADE_S * 1000
    frame()
    expect(rig.inside).toBe(0)
    expect(rig.sky.getHex()).toBe(0)
    expect(g.composite.uniforms.uBallRadius.value).toBe(ballOf(2, R))
    // No cloud at all: no sky either.
    state.inside = sky
    t += INSIDE_FADE_S * 2000
    frame()
    expect(rig.inside).toBe(1)
    drawNebulaBuffer(rig, gl, new Camera(), 0, [puffs, far2], composite, 0, 0, null, null, state)
    t += INSIDE_FADE_S * 2000
    drawNebulaBuffer(rig, gl, new Camera(), 0, [puffs, far2], composite, 0, 0, null, null, state)
    expect(rig.inside).toBe(0)
    expect(rig.sky.getHex()).toBe(0)
  })

  it('from one strong nebula\'s sky to another\'s, fades the colour over SKY_HUE_S; out of sight, takes the new one at once', () => {
    const clock = vi.spyOn(performance, 'now')
    let t = 3_000_000
    clock.mockImplementation(() => t)
    const rig = newNebulaRig(R)
    const { gl } = fakeRenderer()
    const { puffs, composite } = meshes()
    const blue = nebulaSky({ side: -1, tier: 3 }, new Color())
    const red = nebulaSky({ side: 1, tier: 3 }, new Color())
    const state: NebulaFrameState = { fronts: false, inside: blue }
    const frame = (ms: number): void => { t += ms; drawNebulaBuffer(rig, gl, new Camera(), 0, puffs, composite, 12, 0, null, null, state) }
    frame(0)
    frame(INSIDE_FADE_S * 1000)
    expect(rig.sky.equals(blue)).toBe(true)
    state.inside = red
    frame((SKY_HUE_S * 1000) / 2)
    expect(rig.sky.r).toBeCloseTo((blue.r + red.r) / 2, 6)
    expect(rig.sky.b).toBeCloseTo((blue.b + red.b) / 2, 6)
    frame(SKY_HUE_S * 1000)
    expect(rig.sky.equals(red)).toBe(true)
    // Out, then into another while none of the sky shows: no fade to see, so none.
    state.inside = null
    frame(INSIDE_FADE_S * 2000)
    expect(rig.inside).toBe(0)
    state.inside = blue
    frame(1)
    expect(rig.skyColour.equals(blue)).toBe(true)
  })

  it('a sky that comes while one still fades in waits for it to end, as the page\'s does, so the 8-bit floor is the sky under it', () => {
    const clock = vi.spyOn(performance, 'now')
    let t = 4_000_000
    clock.mockImplementation(() => t)
    const rig = newNebulaRig(R)
    const { gl } = fakeRenderer()
    const { puffs, composite } = meshes()
    const blue = nebulaSky({ side: -1, tier: 3 }, new Color())
    const red = nebulaSky({ side: 1, tier: 3 }, new Color())
    const red2 = nebulaSky({ side: 1, tier: 2.5 }, new Color())
    const state: NebulaFrameState = { fronts: false, inside: blue }
    const frame = (ms: number): void => { t += ms; drawNebulaBuffer(rig, gl, new Camera(), 0, puffs, composite, 12, 0, null, null, state) }
    frame(0)
    frame(INSIDE_FADE_S * 1000)
    state.inside = red
    frame((SKY_HUE_S * 1000) / 4)
    // Another, a quarter of the way into the fade: the fade to red goes on to its end first.
    state.inside = red2
    frame((SKY_HUE_S * 1000) / 4)
    expect(rig.skyTarget.equals(red)).toBe(true)
    expect(rig.sky.r).toBeCloseTo((blue.r + red.r) / 2, 6)
    frame((SKY_HUE_S * 1000) / 2 + 1)
    expect(rig.skyColour.equals(red)).toBe(true)
    // Then from red to the one that waited, over SKY_HUE_S.
    frame(16)
    expect(rig.skyTarget.equals(red2)).toBe(true)
    frame((SKY_HUE_S * 1000) / 2)
    expect(rig.sky.r).toBeCloseTo((red.r + red2.r) / 2, 2)
    frame(SKY_HUE_S * 1000)
    expect(rig.skyColour.equals(red2)).toBe(true)
  })

  it('a strong nebula\'s sky is its own colour, deep and dim, and lies under the 8-bit composite\'s faint tail too', () => {
    const srgb = (v: number): number => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)
    for (const side of [-1, 1] as const) {
      for (const tier of [2, 2.6, 3, 4]) {
        const sky = nebulaSky({ side, tier }, new Color()).toArray()
        const hue = side < 0 ? 2 : 0
        // Its hue's channel the brightest, at SKY_LEVEL: about a third of the thickest cloud's.
        expect(Math.max(...sky)).toBe(sky[hue])
        expect(sky[hue]).toBeCloseTo(SKY_LEVEL, 9)
        expect(SKY_LEVEL).toBeLessThan(NEBULA_LEVEL * 0.5)
        // Its side's colour, half way from its tier to the core: deep on the screen, never white.
        const c = nebulaColour(tier + (4 - tier) / 2, side)
        for (let i = 0; i < 3; i++) expect(sky[i] / sky[hue]).toBeCloseTo(c[i] / c[hue], 6)
        expect(1 - Math.min(...sky.map(srgb)) / Math.max(...sky.map(srgb))).toBeGreaterThan(0.7)
      }
    }
    // Darker toward the screen's edges, never black.
    expect(SKY_EDGE).toBeGreaterThan(0.3)
    expect(SKY_EDGE).toBeLessThan(1)
    // On a device with no half-float buffer, the composite's faint tail is lifted to the page and the sky over it.
    const clock = vi.spyOn(performance, 'now')
    clock.mockImplementation(() => 5000)
    const rig = newNebulaRig(R)
    const { gl } = fakeRenderer(undefined, false)
    const { puffs, composite } = meshes()
    const sky = nebulaSky({ side: 1, tier: 3 }, new Color())
    drawNebulaBuffer(rig, gl, new Camera(), 0, puffs, composite, 1, 0, null, null, { fronts: false, inside: sky })
    const floor = rig.gpu!.composite.uniforms.uFloor.value as Color
    const want = new Color(BG).add(sky)
    expect(floor.r).toBeCloseTo(want.r, 6)
    expect(floor.g).toBeCloseTo(want.g, 6)
    // Toward the corners as the page's gradient: SKY_EDGE of the sky there, mixed in sRGB as CSS mixes hex colours.
    const edge = rig.gpu!.composite.uniforms.uFloorEdge.value as Color
    const wantEdge = new Color(BG).add(sky.clone().multiplyScalar(SKY_EDGE))
    expect(edge.r).toBeCloseTo(wantEdge.r, 6)
    expect(edge.b).toBeCloseTo(wantEdge.b, 6)
    expect(COMPOSITE_FRAGMENT).toContain('float t = clamp(length(gl_FragCoord.xy - mid) / length(mid), 0.0, 1.0);')
    expect(COMPOSITE_FRAGMENT).toContain('floorAt = toLinear(mix(toSrgb(uFloor), toSrgb(uFloorEdge), t));')
    expect(COMPOSITE_FRAGMENT).toContain('gl_FragColor = vec4(shown + floorAt * lit, uMark * lit);')
    // The page's gradient is the same two colours (nebulaSkyUnderlay skyGradient).
    const { middle: mid, corner } = skyGradient(sky)
    expect(mid).toBe(floor.getHex())
    expect(corner).toBe(edge.getHex())
  })

  it('lays the sky under the canvas once for each sky and fades it on the compositor, never a style written each frame', () => {
    // A stand-in page: a parent holding the canvas, elements that keep their styles and count every write.
    let writes = 0
    const el = (): { style: Record<string, string>; children: unknown[]; animate?: unknown; setAttribute: () => void; appendChild: (c: unknown) => void; remove: () => void } => {
      const style = new Proxy({} as Record<string, string>, { set: (o, k, v) => { o[k as string] = v; writes++; return true } })
      const e = { style, children: [] as unknown[], setAttribute: () => {}, appendChild: (c: unknown) => { e.children.push(c) }, remove: () => { removed = true } }
      return e
    }
    let removed = false
    const animations: unknown[][] = []
    const made: ReturnType<typeof el>[] = []
    const doc = { createElement: () => { const e = el(); e.animate = (k: unknown[]) => { animations.push(k); return { cancel: () => {} } }; made.push(e); return e } }
    const inserted: unknown[] = []
    const canvas = { ownerDocument: doc, style: { position: '' }, parentElement: { insertBefore: (n: unknown) => { inserted.push(n) } } } as unknown as HTMLCanvasElement
    const u = mountSkyUnderlay(canvas)!
    expect(inserted).toEqual([u.box])
    expect(canvas.style.position).toBe('relative')
    const box = u.box.style as Record<string, string>
    expect(box.transition).toBe(`opacity ${INSIDE_FADE_S}s linear`)
    expect(box.pointerEvents).toBe('none')
    expect(box.opacity).toBe('0')
    // In: painted once, the box's opacity set once; every frame after writes nothing.
    const blue = nebulaSky({ side: -1, tier: 3 }, new Color())
    paintSkyUnderlay(u, blue, false)
    showSkyUnderlay(u, true)
    expect(box.opacity).toBe('1')
    const base = u.layers[u.base].style as Record<string, string>
    const { middle: mid, corner } = skyGradient(blue)
    const hex = (h: number): string => `#${h.toString(16).padStart(6, '0')}`
    expect(base.backgroundImage).toBe(`radial-gradient(closest-corner circle at 50% 50%, ${hex(mid)} 0%, ${hex(corner)} 100%)`)
    const w = writes
    for (let i = 0; i < 100; i++) { paintSkyUnderlay(u, blue, true); showSkyUnderlay(u, true) }
    expect(writes).toBe(w)
    expect(animations).toHaveLength(0)
    // Another nebula's sky while on show: painted on the other layer, over the old, fading in on the compositor.
    const red = nebulaSky({ side: 1, tier: 3 }, new Color())
    const was = u.base
    paintSkyUnderlay(u, red, true, 1000)
    expect(u.base).toBe(1 - was)
    expect((u.layers[u.base].style as Record<string, string>).zIndex).toBe('2')
    expect((u.layers[was].style as Record<string, string>).zIndex).toBe('1')
    expect(animations).toEqual([[{ opacity: 0 }, { opacity: 1 }]])
    // Moving through a nebula its sky changes every volume: one that comes while the last still fades in waits for
    // it to end (started over a layer half in, the page would show through both), then fades in over it.
    const red2 = nebulaSky({ side: 1, tier: 2.5 }, new Color())
    expect(skyGradient(red2).middle).not.toBe(skyGradient(red).middle)
    for (let t = 1000; t < 1000 + SKY_HUE_S * 1000; t += 16) paintSkyUnderlay(u, red2, true, t)
    expect(animations).toHaveLength(1)
    expect(u.base).toBe(1 - was)
    paintSkyUnderlay(u, red2, true, 1000 + SKY_HUE_S * 1000)
    expect(animations).toHaveLength(2)
    expect(u.base).toBe(was)
    expect(u.hex).toBe(skyGradient(red2).middle)
    // Out: the box's opacity, once; gone with the canvas's own position back.
    showSkyUnderlay(u, false)
    expect(box.opacity).toBe('0')
    unmountSkyUnderlay(u)
    expect(removed).toBe(true)
    expect(canvas.style.position).toBe('')
  })

  it('makes the sky a layer of its own only while it shows or fades out, and fades it out when taken away while it shows', () => {
    vi.useFakeTimers()
    try {
      let removed = 0
      const el = (): { style: Record<string, string>; setAttribute: () => void; appendChild: () => void; remove: () => void } => (
        { style: {}, setAttribute: () => {}, appendChild: () => {}, remove: () => { removed++ } })
      const doc = { createElement: el }
      const canvas = { ownerDocument: doc, style: { position: '' }, parentElement: { insertBefore: () => {} } } as unknown as HTMLCanvasElement
      const u = mountSkyUnderlay(canvas)!
      const box = u.box.style as Record<string, string>
      expect(box.willChange).toBe('auto')
      showSkyUnderlay(u, true)
      expect(box.willChange).toBe('opacity')
      showSkyUnderlay(u, false)
      // Still its own layer while it fades out, plain once out.
      vi.advanceTimersByTime(INSIDE_FADE_S * 1000 - 10)
      expect(box.willChange).toBe('opacity')
      vi.advanceTimersByTime(100)
      expect(box.willChange).toBe('auto')
      // Back in before the fade out ends: it stays a layer.
      showSkyUnderlay(u, true)
      showSkyUnderlay(u, false)
      vi.advanceTimersByTime(100)
      showSkyUnderlay(u, true)
      vi.advanceTimersByTime(INSIDE_FADE_S * 2000)
      expect(box.willChange).toBe('opacity')
      // Nebulas turned off while inside one: the sky fades out as on the way out, and only then goes.
      retireSkyUnderlay(u)
      expect(box.opacity).toBe('0')
      expect(removed).toBe(0)
      // A new nebula drawn on the same canvas meanwhile keeps the canvas over its own box.
      const next = mountSkyUnderlay(canvas)!
      vi.advanceTimersByTime(INSIDE_FADE_S * 1000 + 100)
      expect(removed).toBe(1)
      expect(canvas.style.position).toBe('relative')
      // Out of sight already: taken away at once.
      retireSkyUnderlay(next)
      expect(removed).toBe(2)
      expect(canvas.style.position).toBe('')
    } finally {
      vi.useRealTimers()
    }
  })

  it('thins the sky\'s veil from inside a chunk with blocks, as the cloud there: the 8-bit floor and the page\'s underlay alike', () => {
    const clock = vi.spyOn(performance, 'now')
    let t = 2000_000
    clock.mockImplementation(() => t)
    const rig = newNebulaRig(R)
    const { gl } = fakeRenderer()
    const { puffs, composite } = meshes()
    const sky = nebulaSky({ side: -1, tier: 3 }, new Color())
    const state: NebulaFrameState = { fronts: true, inside: sky }
    const frame = (): void => { drawNebulaBuffer(rig, gl, new Camera(), 0, puffs, composite, 12, 0, null, null, state) }
    frame()
    t += INSIDE_FADE_S * 2000
    frame()
    expect(rig.sky.equals(sky)).toBe(true)
    // From inside such a chunk (TerrainNebula: the mask's reading at the camera), a tenth; eased as the mask eases.
    state.veil = 0.55
    frame()
    expect(rig.sky.r).toBeCloseTo(sky.r * 0.55, 6)
    state.veil = 0.1
    frame()
    expect(rig.sky.r).toBeCloseTo(sky.r * 0.1, 6)
    expect(rig.sky.b).toBeCloseTo(sky.b * 0.1, 6)
    // Out of the chunk: the whole sky again.
    state.veil = 1
    frame()
    expect(rig.sky.equals(sky)).toBe(true)
    clock.mockRestore()
    // The page's underlay: the same veil, as a filter on its box, so it keeps with the floor (no transition of its own).
    const el = (): { style: Record<string, string>; setAttribute: () => void; appendChild: () => void; remove: () => void } => (
      { style: {}, setAttribute: () => {}, appendChild: () => {}, remove: () => {} })
    const canvas = { ownerDocument: { createElement: el }, style: { position: '' }, parentElement: { insertBefore: () => {} } } as unknown as HTMLCanvasElement
    const u = mountSkyUnderlay(canvas)!
    const box = u.box.style as Record<string, string>
    showSkyUnderlay(u, true, 1)
    expect(box.opacity).toBe('1')
    expect(box.filter ?? '').toBe('')
    showSkyUnderlay(u, true, 0.1)
    expect(box.filter).toBe('opacity(0.1)')
    expect(box.opacity).toBe('1')
    showSkyUnderlay(u, true, 0.55)
    expect(box.filter).toBe('opacity(0.55)')
    showSkyUnderlay(u, true, 1)
    expect(box.filter).toBe('')
    unmountSkyUnderlay(u)
  })

  it('follows the view\'s size', () => {
    const rig = newNebulaRig(R)
    const r = fakeRenderer({ x: 1440, y: 900 })
    const { puffs, composite } = meshes()
    drawNebulaBuffer(rig, r.gl, new Camera(), 0, puffs, composite, 1)
    expect([rig.gpu!.target.width, rig.gpu!.target.height]).toEqual([360, 225])
    r.size.x = 2880; r.size.y = 1800
    drawNebulaBuffer(rig, r.gl, new Camera(), 0, puffs, composite, 1)
    expect([rig.gpu!.target.width, rig.gpu!.target.height]).toEqual([720, 450])
  })

  it('on a device with no half-float buffer, adds at a quarter of the light and lifts its faint tail to the page\'s own colour', () => {
    const rig = newNebulaRig(R)
    const { gl } = fakeRenderer(undefined, false)
    const { puffs, composite } = meshes()
    drawNebulaBuffer(rig, gl, new Camera(), 0, puffs, composite, 1)
    expect(rig.gpu!.target.texture.type).toBe(UnsignedByteType)
    expect(rig.gpu!.composite.uniforms.uMark.value).toBe(0)
    expect((rig.gpu!.composite.uniforms.uFloor.value as Color).getHex()).toBe(new Color(BG).getHex())
    expect(rig.gpu!.puffs.uniforms.uLight.value).toEqual(NEBULA_PUFFS.map((p) => p.light * LOW_PRECISION_SCALE))
    // Nor the cloud's depth for the fog: each puff takes the fog itself.
    expect([rig.gpu!.puffs.uniforms.uFogLate.value, rig.gpu!.composite.uniforms.uFogLate.value]).toEqual([0, 0])
    // Its alpha cannot carry the cloud's depth: no front composite, the cloud behind everything as before.
    const { front } = meshes()
    drawNebulaBuffer(rig, gl, new Camera(), 0, puffs, composite, 1, 0, front)
    expect(front.visible).toBe(false)
    expect(rig.gpu!.composite.uniforms.uKeep.value).toBe(1)
  })

  it('allocates nothing frame to frame', async () => {
    const rig = newNebulaRig(R)
    const { gl } = fakeRenderer(undefined, true, false)
    const { puffs, composite, front } = meshes()
    const far = new Mesh(QUAD, new MeshBasicMaterial()); far.userData.nebulaLevel = 2
    const list = [puffs, far]
    const fog = { near: 80, far: 250 }
    const camera = new Camera()
    const state: NebulaFrameState = { fronts: true, inside: null }
    // Warm it until V8 has optimised it: before that, the interpreter boxes every fractional number it touches,
    // which is V8's own cost for a few hundred frames after load, not the frame's.
    for (let i = 0; i < 6000; i++) drawNebulaBuffer(rig, gl, camera, i, list, composite, 40, 0, front, fog, state)
    await allocatedKb(() => {})
    // The least of five runs: the sampling profiler only over-counts (another test's or the runner's work landing in
    // the window on a loaded machine), so the floor is the frame's own cost.
    let kb = Infinity
    for (let run = 0; run < 5; run++) {
      kb = Math.min(kb, await allocatedKb(() => { for (let i = 0; i < 4000; i++) drawNebulaBuffer(rig, gl, camera, i, list, composite, 40, 0, front, fog, state) }))
    }
    const perFrame = (kb * 1024) / 4000
    expect(perFrame).toBeLessThan(64)
  })
})
