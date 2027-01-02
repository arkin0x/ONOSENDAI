/**
 * wellBuilds.test.ts - the `?wellbuild=1` sandbox (store/wellBuilds.ts) with the walker's own step
 * (lib/gravityWell/wellWalk.ts): a walker comes down onto a build and stands on its outer sphere as on its well's core
 * (that core alone pulling), walks off it onto the core, is stopped by a wall, and a moving well's build carries it.
 * Kept on this device: nothing is built into an event and nothing is sent (no relay is touched in any of this).
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { NOW, WellField, vec3 } from '../../lib/gravityWell/wellField'
import { wellBody, wellStep, type WellStepEnv } from '../../lib/gravityWell/wellWalk'
import { cellOf, gridOf, neighbour, pointAt, type Cell } from '../../lib/wellGrid/wellGrid'
import { sweepBuilds } from '../../lib/wellGrid/collide'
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

describe('stepping up: one layer, as a world block (owner, 2026-12-29: "I was able to hop up a 3-block build without jumping")', () => {
  for (const [high, over] of [[1, true], [2, false], [3, false]] as const) {
    it(`a wall ${high} layer${high > 1 ? 's' : ''} high ${over ? 'is stepped up onto and walked over' : 'stops the walk'}, at every angle into it`, () => {
      const g = gridOf(32)!
      for (let a = -60; a <= 60; a += 10) {
        const { env, well } = setup()
        resetWellBuildForTest()
        useWellBuilds.setState({ wells: [well] })
        for (let j = 0; j < 64; j++) for (let k = 0; k < high; k++) buildsOf(well.id).blocks.set(`2:34:${j}:${k}`, 1)
        const b = wellBody()
        b.p.set(pointAt(g, 2, 32.5, 32.5, 0.0001))
        b.grounded = true; b.onCore = true
        const th = (a * Math.PI) / 180
        env.wish.set([6 * Math.cos(th), 0, 6 * Math.sin(th)])
        let most = 0
        for (let s = 0; s < 150; s++) { wellStep(b, env); most = Math.max(most, Math.hypot(b.p[0], b.p[1], b.p[2]) - 32) }
        const c = cellOf(g, b.p[0], b.p[1], b.p[2])
        if (over) {
          expect(c.i, `at ${a} degrees`).toBeGreaterThan(34)
          expect(most).toBeCloseTo(g.h, 2)
        } else {
          expect(c.i, `at ${a} degrees`).toBeLessThan(34)
          expect(most).toBeLessThan(0.01)
        }
      }
    })
  }
  it('a long move across a stair is one step up, never the whole stair at once', () => {
    const g = gridOf(32)!
    const stair = new Set(['2:35:32:0', '2:36:32:0', '2:36:32:1', '2:37:32:0', '2:37:32:1', '2:37:32:2'])
    const solid = (f: number, i: number, j: number, k: number): boolean => stair.has(`${f}:${i}:${j}:${k}`)
    const p0 = pointAt(g, 2, 34.9, 32.5, 0)
    const p = pointAt(g, 2, 38.5, 32.5, 0)
    sweepBuilds(g, solid, p0, p, [9, 0, 0], true, [0, 0, 0])
    expect(Math.hypot(p[0], p[1], p[2])).toBeLessThanOrEqual(32 + g.h + 0.01)
    expect(cellOf(g, p[0], p[1], p[2]).i).toBeLessThan(36)
  })
})

/**
 * A closed room on the well: a ring of cells `size` steps from `centre` (steps across the grid, so its walls run
 * diagonally across it, cells touching at a corner only), `high` layers tall; the cells inside it.
 */
function ring(g: ReturnType<typeof gridOf> & object, centre: Cell, size: number): { wall: Cell[]; inside: Set<string> } {
  const key = (c: Cell): string => `${c.f}:${c.i}:${c.j}`
  const seen = new Map<string, number>([[key(centre), 0]])
  const todo: Array<[Cell, number]> = [[centre, 0]]
  const wall: Cell[] = []
  const inside = new Set<string>()
  while (todo.length) {
    const [c, d] = todo.shift()!
    if (d === size) { wall.push(c); continue }
    inside.add(key(c))
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const o = neighbour(g, c, di, dj)
      if (seen.has(key(o))) continue
      seen.set(key(o), d + 1)
      todo.push([o, d + 1])
    }
  }
  return { wall, inside }
}

describe('a closed room holds the walker (owner, 2026-12-29: "blocks touching at edges only don\'t seem to hold me")', () => {
  const rooms: Array<[string, Cell]> = [
    ['in the middle of a face', { f: 2, i: 32, j: 32, k: 0 }],
    ['across a face seam', { f: 2, i: 63, j: 30, k: 0 }],
    ['round a cube corner', { f: 2, i: 63, j: 63, k: 0 }],
  ]
  for (const [where, centre] of rooms) {
    it(`a ring of walls 2 layers tall, ${where}: walked into at every angle, the walker stays inside`, () => {
      const g = gridOf(32)!
      const { env, well } = setup()
      const { wall, inside } = ring(g, centre, 5)
      for (const c of wall) for (const k of [0, 1]) buildsOf(well.id).blocks.set(`${c.f}:${c.i}:${c.j}:${k}`, 1)
      const start = pointAt(g, centre.f, centre.i + 0.5, centre.j + 0.5, 0.0001)
      const r = Math.hypot(...start)
      // Down toward the core under the room, so the room's floor is level.
      env.down.set([-start[0] / r, -start[1] / r, -start[2] / r])
      // Two directions square to that down.
      const e1 = [0, 0, 0], e2 = [0, 0, 0]
      const ref = Math.abs(start[1] / r) < 0.9 ? [0, 1, 0] : [1, 0, 0]
      const u = [start[0] / r, start[1] / r, start[2] / r]
      e1[0] = ref[1] * u[2] - ref[2] * u[1]; e1[1] = ref[2] * u[0] - ref[0] * u[2]; e1[2] = ref[0] * u[1] - ref[1] * u[0]
      const l1 = Math.hypot(e1[0], e1[1], e1[2]); e1[0] /= l1; e1[1] /= l1; e1[2] /= l1
      e2[0] = u[1] * e1[2] - u[2] * e1[1]; e2[1] = u[2] * e1[0] - u[0] * e1[2]; e2[2] = u[0] * e1[1] - u[1] * e1[0]
      let seed = 7
      const rnd = (): number => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }
      for (let a = 0; a < 360; a += 15) {
        const b = wellBody()
        b.p.set(start)
        b.grounded = true; b.onCore = true
        for (let s = 0; s < 240; s++) {
          // Into the wall at this angle, then wandering along it.
          const th = ((s < 90 ? a : a + 360 * rnd()) * Math.PI) / 180
          const sp = s < 90 ? 9 : 4 + 8 * rnd()
          for (let j = 0; j < 3; j++) env.wish[j] = sp * (Math.cos(th) * e1[j] + Math.sin(th) * e2[j])
          wellStep(b, env)
          const c = cellOf(g, b.p[0], b.p[1], b.p[2])
          expect(inside.has(`${c.f}:${c.i}:${c.j}`), `${where}, at ${a} degrees, step ${s}: in ${c.f}:${c.i}:${c.j}`).toBe(true)
          expect(Math.hypot(b.p[0], b.p[1], b.p[2]) - 32).toBeLessThan(0.01)
        }
      }
    })
  }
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
