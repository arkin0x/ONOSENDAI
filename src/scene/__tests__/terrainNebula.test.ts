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
import { describe, expect, it } from 'vitest'
import { Camera, Color, Mesh, MeshBasicMaterial, UnsignedByteType, HalfFloatType, Vector2, type WebGLRenderTarget } from 'three'
import {
  buildNebulaPuffs, hash01, JITTER, makeNoise, MERGED_GROW, MERGED_LIGHT, NEBULA_COLOURS, NEBULA_PUFFS, NEBULA_TIERS, nebulaSide, nebulaTier,
  NOISE_SIZE, PUFF_STRIDE,
} from '../nebulaPuffs'
import {
  BLOOM_BLIND_ALPHA, NEAR_VIEW, NEAR_WALK, disposeNebulaRig, drawNebulaBuffer, LOW_PRECISION_SCALE, NEBULA_DIV, NEBULA_LAYER, NEBULA_ORDER, NEBULA_PRIORITY, newNebulaRig, QUAD,
  type NebulaRenderer,
} from '../nebulaDraw'
import { UNKNOWN } from '../../lib/terrainUnknown'
import type { Position, ViewAxes } from '../../lib/space'
import { BG } from '../../lib/palette'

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

  it('colour blue low and red high, deep at the faint end and paler at the core, every channel in range', () => {
    for (const end of ['faint', 'core'] as const) {
      const b = NEBULA_COLOURS.blue[end], r = NEBULA_COLOURS.red[end]
      expect(b[2]).toBeGreaterThan(b[0])
      expect(b[2]).toBeGreaterThan(b[1])
      expect(r[0]).toBeGreaterThan(r[1])
      expect(r[0]).toBeGreaterThan(r[2])
      for (const c of [...b, ...r]) { expect(c).toBeGreaterThanOrEqual(0); expect(c).toBeLessThanOrEqual(1) }
    }
    // The core is paler (more of its weakest channel) than the faint end.
    expect(NEBULA_COLOURS.blue.core[0]).toBeGreaterThan(NEBULA_COLOURS.blue.faint[0])
    expect(NEBULA_COLOURS.red.core[1]).toBeGreaterThan(NEBULA_COLOURS.red.faint[1])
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
  return { puffs, composite }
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
  it('draws first of everything, from a layer the view never draws, after every camera pose and before the composer', () => {
    expect(NEBULA_ORDER).toBeLessThan(-10) // under the hyperspace cone's -10, the lowest order in the scene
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
  })

  it('allocates nothing frame to frame', async () => {
    const rig = newNebulaRig(R)
    const { gl } = fakeRenderer(undefined, true, false)
    const { puffs, composite } = meshes()
    const camera = new Camera()
    // Warm it until V8 has optimised it: before that, the interpreter boxes every fractional number it touches,
    // which is V8's own cost for a few hundred frames after load, not the frame's.
    for (let i = 0; i < 6000; i++) drawNebulaBuffer(rig, gl, camera, i, puffs, composite, 40)
    await allocatedKb(() => {})
    // The least of five runs: the sampling profiler only over-counts (another test's or the runner's work landing in
    // the window on a loaded machine), so the floor is the frame's own cost.
    let kb = Infinity
    for (let run = 0; run < 5; run++) {
      kb = Math.min(kb, await allocatedKb(() => { for (let i = 0; i < 4000; i++) drawNebulaBuffer(rig, gl, camera, i, puffs, composite, 40) }))
    }
    const perFrame = (kb * 1024) / 4000
    expect(perFrame).toBeLessThan(64)
  })
})
