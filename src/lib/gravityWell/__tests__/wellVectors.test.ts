/**
 * wellVectors.test.ts - DECK-0010 §8.12's own vectors (cyberspace decks/gravity-well-vectors.json, master f3dc81d1, with the from tag of #167),
 * read by this client's code: the pooling, the falloff and its pulls, every field case (each well felt or not, W, G,
 * the up and whether it held), by the reference port (wellRules fieldAt) and by the frame's own field (wellField,
 * which allocates nothing) alike, and every entry case's verdict and reason. A port agrees within 1e-6.
 */

import { describe, expect, it } from 'vitest'
import { coordToXyz, hexToCoord, type Plane } from 'cyberspace-core'
import vectors from './fixtures/gravity-well-vectors.json'
import {
  CORE_BLOCK, CORE_STEPS, GIBSONS_PER_CORE, MAX_WELLS, STRENGTHS, UP_HOLD, WELL_HEIGHT, WELL_KIND, checkWellShape, coreRadiusOf, falloff,
  fieldAt, placedFromWell, pool, radiusOf, strengthOf, upTarget, type FieldWell, type Strength,
} from '../wellRules'
import { NOW, W_OUT, WellField, vec3 } from '../wellField'
import type { Position } from '../../space'

const NEAR = 1e-6
const xyz = (hex: string): { at: Position; plane: Plane } => {
  const p = coordToXyz(hexToCoord(hex))
  return { at: { x: p.x, y: p.y, z: p.z }, plane: p.plane }
}
const close = (a: number, b: number): void => { expect(Math.abs(a - b)).toBeLessThan(NEAR) }
const ROOM: Position = { x: BigInt(vectors.room.base.x), y: BigInt(vectors.room.base.y), z: BigInt(vectors.room.base.z) }

describe('the constants (§8.12.1, §8.12.8)', () => {
  it('match the vectors', () => {
    const c = vectors.constants
    expect(WELL_KIND).toBe(c.entry_kind)
    expect(CORE_BLOCK).toBe(c.core_block)
    expect([...CORE_STEPS]).toEqual(c.core_steps)
    expect(GIBSONS_PER_CORE).toBe(c.gibsons_per_core)
    expect([...STRENGTHS].sort()).toEqual([...c.strengths].sort())
    expect(WELL_HEIGHT).toBe(c.room_height)
    expect(MAX_WELLS).toBe(c.max_checked)
    expect(UP_HOLD).toBe(c.up_hold)
  })
})

describe('pooling (§8.12.3)', () => {
  for (const row of vectors.pooling) {
    it(`${row.held} held`, () => {
      const p = pool(row.held)
      if ('places' in row) { expect(p).toBeNull(); return }
      expect(p).toEqual({ cores: row.cores, radius: row.radius, coreRadius: row.core_radius, kept: row.kept })
    })
  }
})

describe('the falloff and one well\'s pull (§8.12.6)', () => {
  for (const step of vectors.falloff) {
    it(`${step.cores} cores`, () => {
      expect(radiusOf(step.cores)).toBe(step.radius)
      expect(coreRadiusOf(step.cores)).toBe(step.core_radius)
      for (const s of step.samples) {
        const f = falloff(s.d, step.cores)
        close(f, s.f)
        for (const k of Object.keys(s.pull) as Strength[]) close(strengthOf(k) * f, (s.pull as Record<string, number>)[k])
      }
    })
  }
})

describe('the field (§8.12.5, §8.12.6, §8.12.7)', () => {
  for (const c of vectors.field) {
    const body = xyz(c.body.coord)
    const frac = c.body.offset_in_gibson as [number, number, number]
    const wells: FieldWell[] = c.wells.map((w) => ({ ...xyz(w.coord), cores: w.cores, strength: strengthOf(w.strength as Strength) }))

    it(`${c.name}: the reference port`, () => {
      const out = fieldAt({ at: body.at, frac, plane: body.plane }, wells)
      close(out.W, c.W)
      out.G.forEach((g, i) => close(g, c.G[i]))
      c.wells.forEach((w, i) => {
        expect(out.each[i].felt).toBe(w.felt)
        if (w.felt && 'd' in w) {
          close(out.each[i].d!, w.d)
          close(out.each[i].f!, w.f)
          out.each[i].pull!.forEach((p, k) => close(p, w.pull[k]))
        }
      })
      const up = upTarget(out.G, c.previous_up as [number, number, number])
      expect(up.held).toBe(c.up_held)
      up.up.forEach((u, i) => close(u, c.up[i]))
    })

    it(`${c.name}: the frame's field`, () => {
      const field = new WellField()
      // Every well at full strength, as after its ramp.
      field.set(c.wells.map((w, i) => ({ key: String(i), ...xyz(w.coord), cores: w.cores, strength: strengthOf(w.strength as Strength) })), 0, true)
      field.setAnchor(body.at)
      field.io[NOW] = 10_000
      const G = vec3()
      field.gravityAt(vec3(frac[0] - 0.5, frac[1] - 0.5, frac[2] - 0.5), body.plane, vec3(0, -1, 0), G)
      close(field.io[W_OUT], c.W)
      close(G[0], c.G[0]); close(G[1], c.G[1]); close(G[2], c.G[2])
    })
  }
})

describe('the entry checks (§8.12.4, §8.12.8)', () => {
  for (const e of vectors.entries) {
    it(`${e.name}: ${e.valid ? (e.standing ? 'standing' : 'picked up') : e.reason}`, () => {
      const r = checkWellShape(e.entry, { room: ROOM, bag: { pubkey: '1'.repeat(64), created_at: e.bag_created_at } })
      expect(r.ok).toBe(e.valid)
      if (r.ok) expect(r.standing).toBe(e.standing)
      else expect(r.reason).toBe(e.reason)
      // Placed from a Well (§8.12.4): what the owner's pick-up gives back, never a reason to drop an entry.
      if (r.ok) expect(placedFromWell(e.entry)).toBe((e as { from_well?: boolean }).from_well)
    })
  }
})
