/**
 * wellAir.test.ts - open-air PLACE on a gravity well's grid (owner, 2026-12-30: "I can't do proper air placement unless
 * I'm attaching to the block or ground. needs to work in the air"): with nothing met along the ray, the ghost is the
 * well's cell at arm's length when that point is in the well's shell (store/wellBuilds.ts wellAirAt, wellPlaceAim); a
 * face met, a build's or the core's, still wins; above the shell, world air place goes on (null here). Nothing is sent.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cellOf, gridOf, pointAt } from '../../lib/wellGrid/wellGrid'
import { setWellBuildForTest } from '../../lib/wellGrid/switch'
import { AIR_DEFAULT, AIR_OCCUPIED } from '../../lib/terrain/airPlace'
import { useTerrain } from '../useTerrain'
import { buildsOf, placeOnWell, placedWell, resetWellBuildForTest, useWellBuilds, wellAirAt, wellAirRefusal, wellPlaceAim } from '../wellBuilds'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}

// The field's corner is the well's own gibson, so its centre is (0.5, 0.5, 0.5) there.
const AT = { x: (5n << 12n) + 2000n, y: (9n << 12n) + 2000n, z: (2n << 12n) + 2000n }
const g = gridOf(32)!
const field = (q: readonly number[]): { x: number; y: number; z: number } => ({ x: q[0] + 0.5, y: q[1] + 0.5, z: q[2] + 0.5 })

function hand(): void {
  const inv = useTerrain.getState().inventory
  const hotbar = [...inv.hotbar]; hotbar[0] = 1
  useTerrain.setState({ inventory: { ...inv, counts: { ...inv.counts, 1: 64 }, hotbar, slot: 0, held: inv.held ? inv.held.map(() => null) : inv.held } })
}

beforeEach(() => {
  localStorage.clear(); setWellBuildForTest(true); resetWellBuildForTest()
  useWellBuilds.setState({ wells: [placedWell(AT, 0)] })
  hand()
})
afterEach(() => { resetWellBuildForTest(); setWellBuildForTest(null) })

describe('open-air PLACE on the well grid', () => {
  it('in the shell, nothing met: the cell at arm\'s length along the ray, as world air place\'s ghost stands', () => {
    // From 3 layers up over the +y face, looking level along +x.
    const eye = pointAt(g, 2, 30.5, 32.5, 3.5)
    const toward = { x: 1, y: 0, z: 0 }
    const aim = wellPlaceAim(AT, 0, field(eye), toward, null, AIR_DEFAULT, true)
    expect(aim?.air).toBe(true)
    const want = cellOf(g, eye[0] + AIR_DEFAULT, eye[1], eye[2])
    expect(aim!.target).toEqual(want)
    expect(want.k).toBeGreaterThanOrEqual(0)
    expect(want.k).toBeLessThan(g.layers)
    // Placed there, in the air: a block on the well, none under it.
    expect(placeOnWell(aim!)).toBe(true)
    const w = useWellBuilds.getState().wells[0]
    expect(buildsOf(w.id).blocks.get(`${want.f}:${want.i}:${want.j}:${want.k}`)).toBe(1)
    expect(buildsOf(w.id).blocks.size).toBe(1)
    // That cell taken now: refused in world air place's words.
    expect(wellAirRefusal(aim!)).toBe(AIR_OCCUPIED)
  })
  it('a face met still wins: a build in the way is aimed at, not the air past it', () => {
    const w = useWellBuilds.getState().wells[0]
    buildsOf(w.id).blocks.set('2:32:32:3', 1)
    const eye = pointAt(g, 2, 30.5, 32.5, 3.5)
    const aim = wellPlaceAim(AT, 0, field(eye), { x: 1, y: 0, z: 0 }, null, AIR_DEFAULT, true)
    expect(aim?.air).toBeFalsy()
    expect(aim!.hit.cell).toMatchObject({ f: 2, i: 32, j: 32, k: 3 })
    expect(aim!.hit.through).toBe('side')
  })
  it('the nearer wins between a well cell and a world block; a world block met leaves no air on the well', () => {
    const w = useWellBuilds.getState().wells[0]
    buildsOf(w.id).blocks.set('2:32:32:3', 1)
    const eye = pointAt(g, 2, 30.5, 32.5, 3.5)
    expect(wellPlaceAim(AT, 0, field(eye), { x: 1, y: 0, z: 0 }, 0.5, AIR_DEFAULT, true)).toBeNull()
    buildsOf(w.id).blocks.clear()
    expect(wellPlaceAim(AT, 0, field(eye), { x: 1, y: 0, z: 0 }, 4, AIR_DEFAULT, true)).toBeNull()
  })
  it('looking down at the core meets it: the cell on it, not the air', () => {
    const eye = pointAt(g, 2, 32.5, 32.5, 3.5)
    const aim = wellPlaceAim(AT, 0, field(eye), { x: 0, y: -1, z: 0 }, null, AIR_DEFAULT, true)
    expect(aim?.air).toBeFalsy()
    expect(aim!.hit.core).toBe(true)
  })
  it('above the shell: no well cell, so world air place goes on', () => {
    const eye = pointAt(g, 2, 32.5, 32.5, g.layers + 4)
    expect(wellAirAt(AT, 0, field(eye), { x: 1, y: 0, z: 0 }, AIR_DEFAULT)).toBeNull()
    expect(wellPlaceAim(AT, 0, field(eye), { x: 1, y: 0, z: 0 }, null, AIR_DEFAULT, true)).toBeNull()
  })
  it('with air placing off, or nothing to place, no ghost in the air', () => {
    const eye = pointAt(g, 2, 30.5, 32.5, 3.5)
    expect(wellPlaceAim(AT, 0, field(eye), { x: 1, y: 0, z: 0 }, null, AIR_DEFAULT, false)).toBeNull()
  })
})
