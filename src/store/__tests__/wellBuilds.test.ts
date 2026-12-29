/**
 * wellBuilds.test.ts - the `?wellbuild=1` sandbox (store/wellBuilds.ts) with the walker's own step
 * (lib/gravityWell/wellWalk.ts): a walker comes down onto a build and stands on its outer sphere as on its well's core
 * (that core alone pulling), walks off it onto the core, is stopped by a wall, and a moving well's build carries it.
 * Kept on this device: nothing is built into an event and nothing is sent (no relay is touched in any of this).
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { NOW, WellField, vec3 } from '../../lib/gravityWell/wellField'
import { wellBody, wellStep, type WellStepEnv } from '../../lib/gravityWell/wellWalk'
import { cellOf, gridOf, pointAt } from '../../lib/wellGrid/wellGrid'
import { setWellBuildForTest } from '../../lib/wellGrid/switch'
import { appliedOf, buildsOf, placedFor, placedWell, resetWellBuildForTest, useWellBuilds, wellBuildsHook, type SandboxWell } from '../wellBuilds'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}

const ROOM = { x: 5n << 12n, y: 9n << 12n, z: 2n << 12n }

function setup(): { field: WellField; well: SandboxWell; env: WellStepEnv } {
  const at = { x: ROOM.x + 2000n, y: ROOM.y + 2000n, z: ROOM.z + 2000n }
  const well = placedWell(at, 0)
  useWellBuilds.setState({ wells: [well] })
  const field = new WellField()
  field.setSandbox(appliedOf([well]), 0)
  field.setAnchor(at)
  field.io[NOW] = 10_000
  const env: WellStepEnv = { field, plane: 0, dt: 1 / 60, down: vec3(0, -1, 0), g: 66.7, wish: vec3(), accel: 60, decel: 60, airAccel: 10, airDecel: 1, builds: wellBuildsHook }
  return { field, well, env }
}

beforeEach(() => { localStorage.clear(); setWellBuildForTest(true) })
afterEach(() => { resetWellBuildForTest(); setWellBuildForTest(null) })

describe('the sandbox well', () => {
  it('is planted under the walker in its room, and kept there while the walker stays in that room', () => {
    const here = { x: ROOM.x + 100n, y: ROOM.y + 500n, z: ROOM.z + 4080n }
    const at = placedFor(here, 0, null)
    expect(at.x).toBe(here.x)
    expect(at.y).toBe(here.y - 34n)
    // Held inside the room on z (a placed well pulls in its own room alone).
    expect(at.z).toBe(ROOM.z + 4095n - 36n)
    expect(placedFor({ ...here, x: here.x + 5n }, 0, { at, plane: 0 })).toBe(at)
    expect(placedFor({ ...here, x: here.x + 5000n }, 0, { at, plane: 0 })).not.toBe(at)
  })
  it('a 32-core well: N 64, 8 layers of 0.785 gibsons', () => {
    const { well } = setup()
    expect(well.grid).toMatchObject({ r: 32, N: 64, layers: 8 })
    expect(well.id).toMatch(/^placed:[0-9a-f]{64}:32$/)
  })
})

describe('walking on the builds with the walker\'s own step', () => {
  it('comes down onto a build, stands on its outer sphere, and that well\'s core holds it', () => {
    const { field, well, env } = setup()
    const g = gridOf(32)!
    const cell = { f: 2, i: 31, j: 31, k: 0 }
    buildsOf(well.id).blocks.set('2:31:31:0', 1)
    const b = wellBody()
    // The well's centre is the middle of its gibson: the anchor's middle, so the point is in the well frame as it is.
    const top = pointAt(g, 2, 31.5, 31.5, 3)
    b.p.set(top)
    for (let s = 0; s < 120; s++) wellStep(b, env)
    expect(b.grounded).toBe(true)
    expect(b.onCore).toBe(true)
    expect(b.core).toBe(field.slotOf(well.key))
    expect(Math.hypot(b.p[0], b.p[1], b.p[2])).toBeCloseTo(32 + g.h, 3)
    expect(cellOf(g, b.p[0], b.p[1], b.p[2])).toMatchObject({ f: cell.f, i: cell.i, j: cell.j })
  })
  it('walking off the build\'s edge, it falls onto the core and stands there', () => {
    const { env, well } = setup()
    const g = gridOf(32)!
    buildsOf(well.id).blocks.set('2:31:31:0', 1)
    const b = wellBody()
    b.p.set(pointAt(g, 2, 31.5, 31.5, 1.0001))
    b.grounded = true; b.onCore = true
    // Walking +x at 4 gibsons a second.
    env.wish.set([4, 0, 0])
    for (let s = 0; s < 90; s++) wellStep(b, env)
    env.wish.set([0, 0, 0])
    for (let s = 0; s < 60; s++) wellStep(b, env)
    expect(b.onCore).toBe(true)
    expect(Math.hypot(b.p[0], b.p[1], b.p[2])).toBeCloseTo(32, 3)
    expect(cellOf(g, b.p[0], b.p[1], b.p[2]).i).toBeGreaterThan(31)
  })
  it('a wall two cells high stops it at the side plane', () => {
    const { env, well } = setup()
    const g = gridOf(32)!
    for (let j = 25; j < 40; j++) for (const k of [0, 1]) buildsOf(well.id).blocks.set(`2:34:${j}:${k}`, 1)
    const b = wellBody()
    b.p.set(pointAt(g, 2, 32.5, 32.5, 0.0001))
    b.grounded = true; b.onCore = true
    env.wish.set([5, 0, 0])
    for (let s = 0; s < 120; s++) wellStep(b, env)
    const c = cellOf(g, b.p[0], b.p[1], b.p[2])
    expect(c.i).toBe(33)
    expect(Math.hypot(b.p[0], b.p[1], b.p[2])).toBeCloseTo(32, 2)
  })
})

/** A moving copy of the sandbox well, on a slow orbit, with one block on its top: the field, the well's slot, its centre now, the walker 2 layers over the block. */
function movingWell(): { field: WellField; env: WellStepEnv; key: string; i: number; b: ReturnType<typeof wellBody> } {
  const { field, well, env } = setup()
  const orbit = { a: 300, b: 300, P: 600, Pp: 6000, phase: 0, sense: 1, pair: false, C: [2000, 2000, 2000] as const, U0: [1, 0, 0] as const, V0: [0, 0, 1] as const }
  const moving: SandboxWell = { ...well, key: 'wellbuild:test-wild', id: 'wild:test:0', wild: { ...orbit, bx: ROOM.x, by: ROOM.y, bz: ROOM.z } as never }
  useWellBuilds.setState({ wells: [moving] })
  field.setSandbox([{ key: moving.key, at: { x: ROOM.x, y: ROOM.y, z: ROOM.z }, plane: 0, cores: 32, strength: 1, instant: true, move: { orbit, member: 0 } }], 0)
  field.setAnchor({ x: ROOM.x + 2000n, y: ROOM.y + 2000n, z: ROOM.z + 2000n })
  field.tick(1_800_000_000_000)
  const i = field.slotOf(moving.key)
  const C = vec3()
  field.centreOf(i, C)
  buildsOf(moving.id).blocks.set('2:31:31:0', 1)
  const b = wellBody()
  const top = pointAt(gridOf(32)!, 2, 31.5, 31.5, 2)
  b.p.set([top[0] + C[0], top[1] + C[1], top[2] + C[2]])
  return { field, env, key: moving.key, i, b }
}

describe('a moving well\'s builds: met only while it carries the walker (rule 4; spec draft §7)', () => {
  it('carried by it (off its core after a jump), the walker lands on its build and stands on that well: onCore, its slot, so the carry goes on', () => {
    const { field, env, key, i, b } = movingWell()
    expect(field.isMoving(i)).toBe(true)
    env.carrier = key
    for (let s = 0; s < 120; s++) wellStep(b, env)
    expect(b.onCore).toBe(true)
    expect(b.core).toBe(i)
    const C = vec3()
    field.centreOf(i, C)
    // On the block's top, one layer over the core.
    expect(Math.hypot(b.p[0] - C[0], b.p[1] - C[1], b.p[2] - C[2])).toBeCloseTo(32 + gridOf(32)!.h, 2)
  })
  it('not carried by it, its builds pass through the falling walker down to the core; on the core it is carried, and the build is met again', () => {
    const { field, env, i, b } = movingWell()
    env.carrier = ''
    const C = vec3()
    let least = Infinity
    for (let s = 0; s < 120; s++) {
      wellStep(b, env)
      field.centreOf(i, C)
      least = Math.min(least, Math.hypot(b.p[0] - C[0], b.p[1] - C[1], b.p[2] - C[2]))
    }
    // Down through the block to the core's surface, not stopped on the block's top.
    expect(least).toBeCloseTo(32, 2)
    // Standing on the core it is carried by that well, whose build then holds it on its top.
    expect(b.onCore).toBe(true)
    expect(b.core).toBe(i)
  })
})
