/**
 * groundGrip.test.ts - a ground vehicle's seat (lib/ships/ground/ride.ts; the Cyber Hornet, owner, 2026-12-29: "as if
 * all shards and blocks are mossveil to the cyber hornet"), through Mossweave's own rule (store/mossCaught.ts), with
 * the walk, the field and the seat stood in for, as mossCaught.test.ts does: every solid block holds it to its face;
 * over a thick edge it wraps onto the face round it; into a wall it rides up it; round a wall's end it goes onto the
 * end face; a sheet one block thick is a ledge it leaves, never wraps; and no Mossweave sound is made for any of it.
 * On foot, rock is rock, as before.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  walk: { gravity: true, riding: false, falling: false, setGravity: (on: boolean): void => { h.walk.gravity = on } },
  cs: { walking: true, atHead: (): boolean => true, view: null as unknown },
  held: new Map<string, { limit: number; at: number; edge: boolean }>(),
  now: 5000,
  played: [] as string[],
  block: null as null | ((x: number, y: number, z: number) => number),
  carried: [] as unknown[][],
  hook: null as null | ((from: unknown, to: unknown, g: unknown, floored: boolean, main: unknown) => 'go' | 'stop' | { along: { axis: string; dir: number }; turn: () => void }),
  wish: { x: 0, y: 0, z: 0 },
  fall: null as { v0: number; doubled: boolean; rose?: boolean } | null,
  seated: true,
  ground: { wrapDepth: 2 } as { wrapDepth: number } | null,
  at: [3, 10, 5],
  down: { axis: 'y', dir: -1 },
}))

vi.mock('../useWalk', () => ({
  useWalk: { getState: () => h.walk },
  fallState: () => h.fall,
  walkDown: () => h.down,
  setCornerHook: (hook: typeof h.hook) => { h.hook = hook },
}))
vi.mock('../useCyberspace', async () => {
  const { viewDown } = await import('../../lib/walkDown')
  return { useCyberspace: { getState: () => h.cs, setState: (p: { view?: unknown }) => { if (p.view) { h.cs.view = p.view; h.down = viewDown(p.view as never, h.down as never) } } } }
})
vi.mock('../walkFluid', () => ({ fluidWish: h.wish, fluidState: () => ({ held: h.held }), fluidCarry: (into: unknown, to: unknown) => { h.carried.push([into, to]) } }))
vi.mock('../../lib/sfx', () => ({ sfx: { play: (name: string) => { h.played.push(name); return true } } }))
vi.mock('../../lib/stallDt', () => ({ walkNow: () => h.now }))
vi.mock('../useTerrain', () => ({
  get terrainSession() { return { world: { blockCs: (x: number, y: number, z: number) => (h.block ? h.block(x, y, z) : 0) } } },
  headNow: () => ({}),
  offsetOf: (_s: unknown, p?: { x?: bigint; y?: bigint; z?: bigint }) => (typeof p?.x === 'bigint' ? [Number(p.x), Number(p.y), Number(p.z)] : [...h.at]),
}))
vi.mock('../../lib/ships/drive', () => ({ shipDrive: { get seated() { return h.seated }, get ground() { return h.seated ? h.ground : null } } }))
vi.mock('../wellHold', () => ({ wellHold: { active: false } }))

import { mossCaughtFrame, resetMossCaught, useMossCaught } from '../mossCaught'
import { liftMost } from '../walkStep'
import { canonicalQuaternion, viewAxes } from '../../lib/space'
import { walkFall } from '../../lib/walkEye'
import { setMossWallsForTest } from '../../lib/materials/mossWalls'

const caught = (): boolean => useMossCaught.getState().caught
const up = (): number[] => { const u = viewAxes(h.cs.view as never).up; return [u.axis === 'x' ? u.dir : 0, u.axis === 'y' ? u.dir : 0, u.axis === 'z' ? u.dir : 0] }
const ROCK = 1
const AX = ['x', 'y', 'z'] as const
const pos = (c: number[]) => ({ x: BigInt(c[0]), y: BigInt(c[1]), z: BigInt(c[2]) })
const push = (k: string): void => { h.held.set(k, { limit: 0, at: h.now, edge: false }) }
/** The walk asks of a step from where you are to `to`, pushed the way it goes. Over an edge, the turn to make there. */
const ask = (to: number[], floored: boolean) => {
  const i = [0, 1, 2].find((k) => AX[k] !== h.down.axis && to[k] !== h.at[k]) ?? 0
  Object.assign(h.wish, { x: 0, y: 0, z: 0, [AX[i]]: Math.sign(to[i] - h.at[i]) })
  const r = h.hook!(pos(h.at), pos(to), h.down, floored, { axis: AX[i], dir: Math.sign(to[i] - h.at[i]) || 1 })
  return typeof r === 'object' ? r.turn : r
}

beforeEach(() => {
  Object.assign(h.walk, { gravity: true, riding: false, falling: false })
  Object.assign(h, { fall: null, seated: true, ground: { wrapDepth: 2 }, at: [3, 10, 5], down: { axis: 'y', dir: -1 }, block: null })
  h.cs.walking = true
  h.cs.view = canonicalQuaternion()
  h.held.clear()
  h.carried.length = 0
  h.now = 5000
  h.played.length = 0
  walkFall.active = false
  walkFall.offset = 0
  // Mossweave's walls switched off here: a ground vehicle's grip never depends on it.
  setMossWallsForTest(false)
  resetMossCaught()
})

describe('a ground vehicle holds to every solid block', () => {
  it('flat: on rock it is held, the stair climbs one block; on foot, rock never holds you', () => {
    h.block = (_x, y) => (y === 9 ? ROCK : 0)
    mossCaughtFrame()
    expect([caught(), up()]).toEqual([true, [0, 1, 0]])
    h.seated = false
    resetMossCaught()
    mossCaughtFrame()
    expect(caught()).toBe(false)
  })

  it('an edge wrap: off the edge of a rock slab three thick it goes over onto the side face, still held, and hears nothing', () => {
    h.block = (x, y) => (y <= 9 && y >= 7 && x <= 3 ? ROCK : 0)
    mossCaughtFrame()
    expect(caught()).toBe(true)
    const over = ask([4, 10, 5], false)
    expect(typeof over).toBe('function')
    h.at = [4, 9, 5]
    ;(over as () => void)()
    expect([up(), h.down]).toEqual([[1, 0, 0], { axis: 'x', dir: -1 }])
    mossCaughtFrame()
    expect([caught(), h.played]).toEqual([true, []])
  })

  it('a convex corner: on a wall, round its end it goes onto the end face, and over its top onto the top', () => {
    // A rock wall two thick at x 4 and 5, y 10 to 12, z 3 to 7, on a rock floor at y 9.
    h.block = (x, y, z) => (y === 9 ? ROCK : x >= 4 && x <= 5 && y >= 10 && y <= 12 && z >= 3 && z <= 7 ? ROCK : 0)
    h.at = [3, 10, 7]
    push('x+')
    mossCaughtFrame()
    h.held.clear()
    expect([caught(), up()]).toEqual([true, [-1, 0, 0]])
    const round = ask([3, 10, 8], false)
    expect(typeof round).toBe('function')
    h.at = [4, 10, 8]
    ;(round as () => void)()
    expect([up(), h.down]).toEqual([[0, 0, 1], { axis: 'z', dir: -1 }])
    mossCaughtFrame()
    expect(caught()).toBe(true)
    // One block thick, its end is a ledge: it is not gone round.
    h.block = (x, y, z) => (y === 9 ? ROCK : x === 4 && y >= 10 && y <= 12 && z >= 3 && z <= 7 ? ROCK : 0)
    resetMossCaught()
    h.cs.view = canonicalQuaternion()
    h.down = { axis: 'y', dir: -1 }
    h.at = [3, 10, 7]
    push('x+')
    mossCaughtFrame()
    h.held.clear()
    expect(ask([3, 10, 8], false)).not.toBeTypeOf('function')
  })

  it('a concave corner: into a rock wall two high it rides up it, the speed carried on up the wall', () => {
    h.block = (x, y) => (y === 9 ? ROCK : x === 4 && y >= 10 && y <= 11 ? ROCK : 0)
    mossCaughtFrame()
    expect(caught()).toBe(true)
    // Two high is a wall, not a stair: the step is lifted one block at most.
    expect(liftMost(pos([3, 10, 5]), 'x', 1, { axis: 'y', dir: -1 })).toBe(1n)
    push('x+')
    mossCaughtFrame()
    expect([caught(), up(), h.down]).toEqual([true, [-1, 0, 0], { axis: 'x', dir: 1 }])
    expect(h.carried).toEqual([[{ axis: 'x', dir: 1 }, { axis: 'y', dir: 1 }]])
    expect(h.played).toEqual([])
  })

  it('a thin slab: off the edge of a sheet one block thick it does not wrap; it leaves it as a ledge', () => {
    h.block = (x, y) => (y === 9 && x <= 3 ? ROCK : 0)
    mossCaughtFrame()
    expect(caught()).toBe(true)
    expect(ask([4, 10, 5], false)).toBe('go')
    // Two thick, it wraps.
    h.block = (x, y) => (y >= 8 && y <= 9 && x <= 3 ? ROCK : 0)
    expect(typeof ask([4, 10, 5], false)).toBe('function')
  })

  it('falling off: in the air after leaving a ledge it is let go, and the view is upright', () => {
    h.block = (x, y) => (y === 9 && x <= 3 ? ROCK : 0)
    mossCaughtFrame()
    expect(caught()).toBe(true)
    h.fall = { v0: 0, doubled: false }
    h.walk.falling = true
    mossCaughtFrame()
    expect([caught(), up()]).toEqual([false, [0, 1, 0]])
  })

  it('a ship that flies is never held, whatever it touches', () => {
    h.ground = null
    h.block = (_x, y) => (y === 9 ? ROCK : 0)
    mossCaughtFrame()
    expect(caught()).toBe(false)
  })
})
