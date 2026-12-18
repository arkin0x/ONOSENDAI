/**
 * swarmRules.test.ts - the swarm pod's pure rules (DESIGN-2026-12-16 §1.3 to
 * §1.5, the owner's 12-16 scatter and 12-18 blast): a strike's 31-cell blast, salvage per block, the
 * rare band always loose, a resisting block bursting with nothing written,
 * the scatter inside its radius and biased to the centre, and the mined count
 * never counting a destroyed cell.
 */

import { describe, expect, it } from 'vitest'
import {
  GRIEF_RULE, LAUNCH_EVERY_MS, LAUNCH_SPINUP_MS, MISSILE_COUNT, MISSILE_SCATTER, RARE_ALWAYS_LOOSE, RARE_BAND, SALVAGE_SHARE,
  BLAST_REACH, BLAST_SHAPE, alwaysLoose, inBlast, missileSeed, planStrike, scatterOffset, scatterRadius, seeded, type Cell,
} from '../swarmRules'
import { minedBlocks } from '../../terrain/assay'

/** A world of one solid box of `id` round the origin, half-side `h`, the rest air. */
const box = (id: number, h = 3) => (x: number, y: number, z: number): number => (Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) <= h ? id : 0)
const solid = (id: number): boolean => id > 0
const never = (): boolean => false

describe('the defaults, one named constant each', () => {
  it('are the design\'s and the owner\'s', () => {
    expect(LAUNCH_SPINUP_MS).toBe(3000)
    expect(LAUNCH_EVERY_MS).toBe(50)
    expect(MISSILE_COUNT).toBe(50)
    expect(MISSILE_SCATTER).toBe(4)
    expect(SALVAGE_SHARE).toBe(0.25)
    expect(GRIEF_RULE).toBe('C')
    expect(RARE_ALWAYS_LOOSE).toBe(true)
    expect([...RARE_BAND].sort((a, b) => a - b)).toEqual([43, 192, 193, 194, 195, 196, 197])
    expect(alwaysLoose(42)).toBe(false)
  })
})

describe('a missile\'s seed', () => {
  it('is its own and repeatable', () => {
    expect(missileSeed(1000, 3)).toBe(missileSeed(1000, 3))
    expect(missileSeed(1000, 3)).not.toBe(missileSeed(1000, 4))
  })
})

describe('the blast: 31 cells (owner\'s blueprint, 2026-12-18)', () => {
  const key = (c: readonly number[]): string => c.join(',')

  /** The owner's blueprint, layer by layer (Y0 to Y6, Y3 the struck cell's), as offsets from the struck cell. */
  const BLUEPRINT: Cell[] = [
    [0, -3, 0],
    [0, -2, 0],
    [0, -1, 0], [1, -1, 0], [-1, -1, 0], [0, -1, 1], [0, -1, -1],
    // Y3: the 3 by 3, then the arms along X and along Z at 2 and 3.
    [-1, 0, -1], [0, 0, -1], [1, 0, -1], [-1, 0, 0], [0, 0, 0], [1, 0, 0], [-1, 0, 1], [0, 0, 1], [1, 0, 1],
    [2, 0, 0], [3, 0, 0], [-2, 0, 0], [-3, 0, 0], [0, 0, 2], [0, 0, 3], [0, 0, -2], [0, 0, -3],
    [0, 1, 0], [1, 1, 0], [-1, 1, 0], [0, 1, 1], [0, 1, -1],
    [0, 2, 0],
    [0, 3, 0],
  ]

  it('is exactly the owner\'s 31 offsets, the struck cell first, none twice', () => {
    expect(BLUEPRINT).toHaveLength(31)
    expect(BLAST_SHAPE).toHaveLength(31)
    expect(BLAST_SHAPE[0]).toEqual([0, 0, 0])
    expect(new Set(BLAST_SHAPE.map(key)).size).toBe(31)
    expect(new Set(BLAST_SHAPE.map(key))).toEqual(new Set(BLUEPRINT.map(key)))
  })

  it('counts 1, 1, 5, 17, 5, 1, 1 by layer, reaching 3 cells on each axis', () => {
    const byLayer = [-3, -2, -1, 0, 1, 2, 3].map((dy) => BLAST_SHAPE.filter((c) => c[1] === dy).length)
    expect(byLayer).toEqual([1, 1, 5, 17, 5, 1, 1])
    expect(byLayer.reduce((n, k) => n + k, 0)).toBe(31)
    expect(BLAST_REACH).toBe(3)
    for (const c of BLAST_SHAPE) expect(Math.max(...c.map(Math.abs))).toBeLessThanOrEqual(3)
    for (let dy = -4; dy <= 4; dy++) for (let dz = -4; dz <= 4; dz++) for (let dx = -4; dx <= 4; dx++) {
      expect(inBlast(dx, dy, dz)).toBe(BLAST_SHAPE.some((c) => c[0] === dx && c[1] === dy && c[2] === dz))
    }
  })

  it('is symmetric: mirrored on any axis, and X swapped with Z, the same set', () => {
    const set = new Set(BLAST_SHAPE.map(key))
    const maps: Array<(c: Cell) => Cell> = [
      ([x, y, z]) => [-x, y, z], ([x, y, z]) => [x, -y, z], ([x, y, z]) => [x, y, -z], ([x, y, z]) => [z, y, x],
    ]
    for (const m of maps) expect(new Set(BLAST_SHAPE.map((c) => key(m(c))))).toEqual(set)
  })
})

describe('a strike (DESIGN §1.3; owner, 2026-12-18)', () => {
  const key = (c: readonly number[]): string => c.join(',')

  it('in solid ground the whole blast goes, the struck cell first, round the struck cell', () => {
    for (let seed = 1; seed < 100; seed++) {
      const p = planStrike([2, 5, -4], box(1, 12), solid, never, seeded(seed))
      expect(p.burst).toBe(false)
      expect(p.cells).toHaveLength(31)
      expect(p.cells[0].at).toEqual([2, 5, -4])
      expect(new Set(p.cells.map((c) => key(c.at)))).toEqual(new Set(BLAST_SHAPE.map((d) => key([2 + d[0], 5 + d[1], -4 + d[2]]))))
    }
  })

  it('the same seed, the same plan', () => {
    for (let seed = 1; seed < 200; seed++) {
      expect(planStrike([3, 3, 3], box(1, 8), solid, never, seeded(seed))).toEqual(planStrike([3, 3, 3], box(1, 8), solid, never, seeded(seed)))
    }
  })

  it('a cell that is empty is passed over: fewer go (a hit on the ground\'s top: nothing above it)', () => {
    // Ground up to y 0: the blast's cells over it are air.
    const ground = (_x: number, y: number, _z: number): number => (y <= 0 ? 1 : 0)
    const p = planStrike([0, 0, 0], ground, solid, never, seeded(1))
    expect(p.cells).toHaveLength(BLAST_SHAPE.filter((d) => d[1] <= 0).length)
    expect(p.cells).toHaveLength(1 + 1 + 5 + 17)
    for (const c of p.cells) expect(c.at[1]).toBeLessThanOrEqual(0)
  })

  it('salvage rolls once a missile (owner, 2026-12-18): about a quarter of strikes bring back one block, never more', () => {
    let drops = 0, n = 0
    for (let seed = 1; seed < 4000; seed++) {
      const p = planStrike([0, 0, 0], box(1), solid, never, seeded(seed))
      n++
      const loose = p.cells.filter((c) => c.loose)
      expect(loose.length).toBeLessThanOrEqual(1)
      // The struck block, when it went.
      if (loose.length) expect(loose[0]).toBe(p.cells[0])
      drops += loose.length
    }
    expect(drops / n).toBeGreaterThan(0.22)
    expect(drops / n).toBeLessThan(0.28)
  })

  it('the struck block not taken (its chunk blocked): the drop is one of the blocks that went, picked at random', () => {
    const blocked = (c: Cell): 'locked' | null => (c[0] === 0 && c[1] === 0 && c[2] === 0 ? 'locked' : null)
    const picked = new Set<string>()
    for (let seed = 1; seed < 400; seed++) {
      const p = planStrike([0, 0, 0], box(1), solid, never, seeded(seed), { salvage: 1, blocked })
      expect(p.cells).toHaveLength(30)
      expect(p.cells.some((c) => key(c.at) === '0,0,0')).toBe(false)
      const loose = p.cells.filter((c) => c.loose)
      expect(loose).toHaveLength(1)
      picked.add(key(loose[0].at))
    }
    expect(picked.size).toBeGreaterThan(20)
  })

  it('the salvage chance is the strike\'s to set: 0 no drop, 1 one drop; nothing cleared, no drop', () => {
    for (let seed = 1; seed < 50; seed++) {
      expect(planStrike([0, 0, 0], box(1), solid, never, seeded(seed), { salvage: 0 }).cells.some((c) => c.loose)).toBe(false)
      const one = planStrike([0, 0, 0], box(1), solid, never, seeded(seed), { salvage: 1 })
      expect(one.cells.filter((c) => c.loose)).toHaveLength(1)
      expect(one.cells[0].loose).toBe(true)
      const none = planStrike([0, 0, 0], box(1), solid, never, seeded(seed), { salvage: 1, blocked: () => 'range' })
      expect(none.cells).toEqual([])
    }
  })

  it('why nothing went: empty, protected, or the struck cell\'s chunk (locked, out of range)', () => {
    expect(planStrike([9, 9, 9], box(1), solid, never, seeded(1)).why).toBe('empty')
    expect(planStrike([0, 0, 0], box(1), solid, () => true, seeded(1)).why).toBe('protected')
    expect(planStrike([0, 0, 0], box(1), solid, never, seeded(1), { blocked: () => 'locked' }).why).toBe('locked')
    expect(planStrike([0, 0, 0], box(1), solid, never, seeded(1), { blocked: () => 'range' }).why).toBe('range')
    const p = planStrike([0, 0, 0], box(1), solid, never, seeded(1))
    expect(p.why).toBeNull()
    expect(p.burst).toBe(false)
    // A blocked cell of the blast is passed over, the rest go.
    const q = planStrike([0, 0, 0], box(1), solid, never, seeded(1), { blocked: (c) => (c[1] > 0 ? 'range' : null) })
    expect(q.cells).toHaveLength(24)
    expect(q.why).toBeNull()
  })

  it('a rare-band block always comes loose, struck or in the blast (decision 5)', () => {
    for (const rare of RARE_BAND) {
      for (let seed = 1; seed < 20; seed++) {
        const p = planStrike([0, 0, 0], box(rare), solid, never, seeded(seed), { salvage: 0 })
        expect(p.cells).toHaveLength(31)
        for (const c of p.cells) expect(c.loose).toBe(true)
      }
    }
    const one = (x: number, y: number, z: number): number => (x === 3 && y === 0 && z === 0 ? 193 : box(1)(x, y, z))
    const p = planStrike([0, 0, 0], one, solid, never, seeded(1), { salvage: 0 })
    for (const c of p.cells) expect(c.loose).toBe(key(c.at) === '3,0,0')
  })

  it('a struck block that resists (someone else\'s, griefing rule C) bursts: nothing at all is emptied', () => {
    for (let seed = 1; seed < 100; seed++) {
      const p = planStrike([0, 0, 0], box(1), solid, () => true, seeded(seed))
      expect(p.burst).toBe(true)
      expect(p.cells).toEqual([])
    }
  })

  it('a cell of the blast that resists stays whole; the rest go', () => {
    const theirs = (c: Cell): boolean => c[0] >= 1
    const p = planStrike([0, 0, 0], box(1), solid, theirs, seeded(1))
    for (const c of p.cells) expect(c.at[0]).toBeLessThan(1)
    expect(p.cells).toHaveLength(BLAST_SHAPE.filter((d) => d[0] < 1).length)
  })

  it('an empty cell is a burst too (its block already gone)', () => {
    expect(planStrike([9, 9, 9], box(1), solid, never, seeded(1)).burst).toBe(true)
  })
})

describe('the scatter (owner, 2026-12-16)', () => {
  const right = [1, 0, 0], up = [0, 1, 0]
  it('stays inside the radius, in the plane square to the look', () => {
    const rand = seeded(11)
    const out = [0, 0, 0]
    for (let i = 0; i < 5000; i++) {
      scatterOffset(rand, MISSILE_SCATTER, right, up, out)
      expect(out[2]).toBeCloseTo(0)
      expect(Math.hypot(out[0], out[1])).toBeLessThanOrEqual(MISSILE_SCATTER + 1e-9)
    }
    for (let i = 0; i < 2000; i++) expect(Math.hypot(...scatterOffset(rand, 16, right, up, out))).toBeLessThanOrEqual(16 + 1e-9)
  })

  it('is biased to the centre: more than half land in the inner half of the radius, far more than an even spread', () => {
    const rand = seeded(5)
    const out = [0, 0, 0]
    let inner = 0
    const N = 20000
    for (let i = 0; i < N; i++) if (Math.hypot(...scatterOffset(rand, MISSILE_SCATTER, right, up, out)) < MISSILE_SCATTER / 2) inner++
    // Evenly over the disc a quarter would; u^1.5 puts 0.5^(1/1.5) = 63% inside half the radius.
    expect(inner / N).toBeGreaterThan(0.58)
    expect(scatterRadius(0.5)).toBeLessThan(0.5)
  })

  it('a radius of 0 is the reticle itself', () => {
    for (const v of scatterOffset(seeded(1), 0, right, up, [9, 9, 9])) expect(v).toBeCloseTo(0)
  })
})

describe('the survey card\'s mined count (DESIGN §1.5)', () => {
  it('never counts a cell a missile destroyed; a loosened one (a drop) still counts', () => {
    const base = new Uint8Array(32 * 32 * 32).fill(1)
    const own = base.slice()
    own[10] = 0; own[11] = 0; own[12] = 0
    expect(minedBlocks(own, base)[1]).toBe(3)
    expect(minedBlocks(own, base, null, null, new Set([10, 11]))[1]).toBe(1)
  })
})
