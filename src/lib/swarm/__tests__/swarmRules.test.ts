/**
 * swarmRules.test.ts - the swarm pod's pure rules (DESIGN-2026-12-16 §1.3 to
 * §1.5, the owner's 12-16 scatter): the die, a strike's cells, salvage, the
 * rare band always loose, a resisting block bursting with nothing written,
 * the scatter inside its radius and biased to the centre, and the mined count
 * never counting a destroyed cell.
 */

import { describe, expect, it } from 'vitest'
import {
  GRIEF_RULE, LAUNCH_EVERY_MS, LAUNCH_SPINUP_MS, MISSILE_COUNT, MISSILE_DIE, MISSILE_SCATTER, RARE_ALWAYS_LOOSE, RARE_BAND, SALVAGE_SHARE,
  alwaysLoose, missileSeed, planStrike, rollDie, scatterOffset, scatterRadius, seeded, type Cell,
} from '../swarmRules'
import { minedBlocks } from '../../terrain/assay'

/** A world of one solid box of `id` round the origin, half-side `h`, the rest air. */
const box = (id: number, h = 3) => (x: number, y: number, z: number): number => (Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) <= h ? id : 0)
const solid = (id: number): boolean => id > 0
const never = (): boolean => false

describe('the defaults, one named constant each', () => {
  it('are the design\'s and the owner\'s', () => {
    expect(LAUNCH_SPINUP_MS).toBe(3000)
    expect(LAUNCH_EVERY_MS).toBe(200)
    expect(MISSILE_COUNT).toBe(10)
    expect(MISSILE_DIE).toBe(6)
    expect(MISSILE_SCATTER).toBe(8)
    expect(SALVAGE_SHARE).toBe(0.25)
    expect(GRIEF_RULE).toBe('C')
    expect(RARE_ALWAYS_LOOSE).toBe(true)
    expect([...RARE_BAND].sort((a, b) => a - b)).toEqual([43, 192, 193, 194, 195, 196, 197])
    expect(alwaysLoose(42)).toBe(false)
  })
})

describe('the die', () => {
  it('rolls 1 to 6, each about a sixth of the time', () => {
    const rand = seeded(7)
    const seen = new Array(7).fill(0)
    for (let i = 0; i < 6000; i++) seen[rollDie(rand)]++
    expect(seen[0]).toBe(0)
    for (let f = 1; f <= 6; f++) expect(seen[f]).toBeGreaterThan(850)
  })

  it('a missile\'s seed is its own and repeatable', () => {
    expect(missileSeed(1000, 3)).toBe(missileSeed(1000, 3))
    expect(missileSeed(1000, 3)).not.toBe(missileSeed(1000, 4))
  })
})

describe('a strike (DESIGN §1.3)', () => {
  it('empties the struck cell and as many more of its solid neighbours as the die shows, in the box round it', () => {
    for (let seed = 1; seed < 300; seed++) {
      const p = planStrike([0, 0, 0], box(1), solid, never, seeded(seed))
      expect(p.burst).toBe(false)
      if (p.roll === MISSILE_DIE) { expect(p.cells).toHaveLength(1); continue }
      expect(p.cells).toHaveLength(1 + p.roll)
      expect(p.cells[0].at).toEqual([0, 0, 0])
      const keys = new Set(p.cells.map((c) => c.at.join(',')))
      expect(keys.size).toBe(p.cells.length)
      for (const c of p.cells) for (const v of c.at) expect(Math.abs(v)).toBeLessThanOrEqual(1)
    }
  })

  it('on its top face, loosens the struck block alone, as a Quarry Charge\'s drop', () => {
    let tops = 0
    for (let seed = 1; seed < 400; seed++) {
      const p = planStrike([0, 0, 0], box(1), solid, never, seeded(seed))
      if (p.roll !== MISSILE_DIE) continue
      tops++
      expect(p.cells).toEqual([{ at: [0, 0, 0], loose: true }])
    }
    expect(tops).toBeGreaterThan(30)
  })

  it('the struck block comes loose a quarter of the time (salvage, tier I); the die\'s other picks never, but for rare ones', () => {
    let struck = 0, loose = 0
    for (let seed = 1; seed < 4000; seed++) {
      const p = planStrike([0, 0, 0], box(1), solid, never, seeded(seed))
      if (p.roll === MISSILE_DIE) continue
      struck++
      if (p.cells[0].loose) loose++
      for (const c of p.cells.slice(1)) expect(c.loose).toBe(false)
    }
    expect(loose / struck).toBeGreaterThan(0.21)
    expect(loose / struck).toBeLessThan(0.29)
  })

  it('a rare-band block always comes loose, struck or picked by the die', () => {
    for (const rare of RARE_BAND) {
      for (let seed = 1; seed < 60; seed++) {
        const p = planStrike([0, 0, 0], box(rare), solid, never, seeded(seed))
        for (const c of p.cells) expect(c.loose).toBe(true)
      }
    }
  })

  it('fewer neighbours than the roll: only those there', () => {
    const lone = (x: number, y: number, z: number): number => (x === 0 && z === 0 && (y === 0 || y === -1) ? 1 : 0)
    for (let seed = 1; seed < 100; seed++) {
      const p = planStrike([0, 0, 0], lone, solid, never, seeded(seed))
      expect(p.cells.length).toBeLessThanOrEqual(2)
    }
  })

  it('a struck block that resists (someone else\'s, griefing rule C) bursts: nothing at all is emptied', () => {
    for (let seed = 1; seed < 100; seed++) {
      const p = planStrike([0, 0, 0], box(1), solid, () => true, seeded(seed))
      expect(p.burst).toBe(true)
      expect(p.cells).toEqual([])
    }
  })

  it('neighbours that resist are never picked by the die', () => {
    const theirs = (c: Cell): boolean => c[1] === 1
    for (let seed = 1; seed < 200; seed++) {
      const p = planStrike([0, 0, 0], box(1), solid, theirs, seeded(seed))
      for (const c of p.cells) expect(c.at[1]).not.toBe(1)
    }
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
