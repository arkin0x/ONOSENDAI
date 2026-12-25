/**
 * mossCaught.test.ts - whether Mossweave has you, read from the walk
 * (store/mossCaught.ts), with the walk, the field and the ship stood in for:
 * caught standing on it with GRAVITY on and never with it off; the walk's
 * stair held to one block while caught and given back after; one jump keeps
 * you, the second lets go; a tap on CAUGHT, its key and the double press let
 * go and leave gravity on, and a tap with nothing caught still turns gravity
 * off.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  walk: { gravity: true, riding: false, falling: false, setGravity: (on: boolean): void => { h.walk.gravity = on } },
  cs: { walking: true, atHead: (): boolean => true, view: null as unknown },
  held: new Map<string, { limit: number; at: number; edge: boolean }>(),
  now: 5000,
  moss: null as null | ((x: number, y: number, z: number) => boolean),
  fall: null as { v0: number; doubled: boolean; rose?: boolean; met?: { x: bigint; y: bigint; z: bigint } | null } | null,
  under: 71,
  session: true,
  seated: false,
  well: false,
  asked: [] as number[][],
  at: [3, 10, 5],
  down: { axis: 'y', dir: -1 },
}))

vi.mock('../useWalk', () => ({
  useWalk: { getState: () => h.walk },
  fallState: () => h.fall,
  walkDown: () => h.down,
}))
vi.mock('../useCyberspace', async () => {
  const { viewDown } = await import('../../lib/walkDown')
  // The view set turns down with it at once, as the walk's own listener does (store/useWalk.ts refreshDown).
  return { useCyberspace: { getState: () => h.cs, setState: (p: { view?: unknown }) => { if (p.view) { h.cs.view = p.view; h.down = viewDown(p.view as never, h.down as never) } } } }
})
vi.mock('../walkFluid', () => ({ fluidState: () => ({ held: h.held }) }))
vi.mock('../../lib/stallDt', () => ({ walkNow: () => h.now }))
vi.mock('../useTerrain', () => ({
  get terrainSession() { return h.session ? { world: { blockCs: (x: number, y: number, z: number) => { h.asked.push([x, y, z]); return h.moss ? (h.moss(x, y, z) ? 71 : 1) : h.under } } } : null },
  headNow: () => ({}),
  // The head is where the test says; any other position is itself.
  offsetOf: (_s: unknown, p?: { x?: bigint; y?: bigint; z?: bigint }) => (typeof p?.x === 'bigint' ? [Number(p.x), Number(p.y), Number(p.z)] : [...h.at]),
}))
vi.mock('../../lib/ships/drive', () => ({ shipDrive: { get seated() { return h.seated } } }))
vi.mock('../wellHold', () => ({ wellHold: { get active() { return h.well } } }))

import { mossCaughtFrame, mossLetGo, resetMossCaught, useMossCaught } from '../mossCaught'
import { STEP_UP_MAX, stepUpMax } from '../walkStep'
import { downFace, pressDownUnderGravity, pressGravityOff, resetDownPresses } from '../downGravity'
import { canonicalQuaternion, viewAxes } from '../../lib/space'
import { walkFall } from '../../lib/walkEye'
import { ARRIVE_MS, LET_GO_REST_MS, setMossWallsForTest, viewWithUp } from '../../lib/materials/mossWalls'

const caught = (): boolean => useMossCaught.getState().caught

beforeEach(() => {
  Object.assign(h.walk, { gravity: true, riding: false, falling: false })
  Object.assign(h, { fall: null, under: 71, session: true, seated: false, well: false, asked: [], at: [3, 10, 5], down: { axis: 'y', dir: -1 } })
  h.cs.walking = true
  h.cs.view = canonicalQuaternion()
  h.held.clear()
  h.moss = null
  h.now = 5000
  walkFall.active = false
  walkFall.offset = 0
  setMossWallsForTest(false)
  resetMossCaught()
  resetDownPresses()
})

describe('Mossweave has you', () => {
  it('standing on it with GRAVITY on: the block asked is the one under your feet, and the button reads CAUGHT', () => {
    mossCaughtFrame()
    expect(caught()).toBe(true)
    expect(h.asked[0]).toEqual([3, 9, 5])
    expect(downFace(true, caught())).toBe('caught')
  })

  it('not on any other block, not without the field, and never with GRAVITY off, in a ship, held by a well, riding, or out of WALK', () => {
    h.under = 4
    mossCaughtFrame()
    expect(caught()).toBe(false)
    h.under = 71
    for (const off of [() => { h.session = false }, () => { h.walk.gravity = false }, () => { h.seated = true }, () => { h.well = true }, () => { h.walk.riding = true }, () => { h.cs.walking = false }]) {
      Object.assign(h.walk, { gravity: true, riding: false })
      Object.assign(h, { session: true, seated: false, well: false })
      h.cs.walking = true
      mossCaughtFrame()
      expect(caught()).toBe(true)
      off()
      mossCaughtFrame()
      expect(caught()).toBe(false)
    }
    expect(downFace(false, true)).toBe('down')
  })

  it('caught, the stair climbs one block; let go, the walk has its own two back', () => {
    expect(stepUpMax()).toBe(STEP_UP_MAX)
    mossCaughtFrame()
    expect(stepUpMax()).toBe(1n)
    h.under = 1
    mossCaughtFrame()
    expect(stepUpMax()).toBe(STEP_UP_MAX)
  })

  it('one jump keeps you and comes back; the second jump in the air lets go, and the landing takes you again', () => {
    mossCaughtFrame()
    const jump = { v0: 25.8, doubled: false }
    h.fall = jump
    mossCaughtFrame()
    expect(caught()).toBe(true)
    // The second jump restarts the arc in the same fall, its double jump spent.
    jump.doubled = true
    mossCaughtFrame()
    expect(caught()).toBe(false)
    expect(downFace(true, caught())).toBe('gravity')
    h.fall = null
    mossCaughtFrame()
    expect(caught()).toBe(true)
  })

  it('a step off an edge into a fall lets go', () => {
    mossCaughtFrame()
    h.fall = { v0: 0, doubled: false }
    mossCaughtFrame()
    expect(caught()).toBe(false)
  })

  it('a tap on CAUGHT lets go and gravity stays on; standing there it does not take you again; the next tap is GRAVITY\'s own', () => {
    mossCaughtFrame()
    expect(pressGravityOff(1000)).toBe(true)
    expect([caught(), h.walk.gravity]).toEqual([false, true])
    expect(stepUpMax()).toBe(STEP_UP_MAX)
    mossCaughtFrame()
    expect(caught()).toBe(false)
    expect(pressGravityOff(3000)).toBe(true)
    expect(h.walk.gravity).toBe(false)
  })

  it('let go by hand, a walk on at the same height stays free (the rise of two can be climbed); up onto the next Mossweave it has you again', () => {
    mossCaughtFrame()
    expect(mossLetGo()).toBe(true)
    for (const z of [6, 7, 8]) { h.at = [3, 10, z]; mossCaughtFrame() }
    expect([caught(), stepUpMax()]).toEqual([false, STEP_UP_MAX])
    h.at = [3, 12, 9]
    mossCaughtFrame()
    expect([caught(), stepUpMax()]).toEqual([true, 1n])
  })

  it('let go by hand, down turning to another way is not a step: it does not take you again', () => {
    mossCaughtFrame()
    mossLetGo()
    h.down = { axis: 'x', dir: -1 }
    mossCaughtFrame()
    mossCaughtFrame()
    expect(caught()).toBe(false)
  })

  it('the keyboard lets go the same way: the quick double press leaves gravity on', () => {
    mossCaughtFrame()
    expect(pressDownUnderGravity(1000)).toBe(false)
    expect(pressDownUnderGravity(1100)).toBe(true)
    expect([caught(), h.walk.gravity]).toEqual([false, true])
    mossCaughtFrame()
    expect(mossLetGo()).toBe(false)
  })
})

describe('walls and ceilings (preview)', () => {
  /** The way up is on screen now, as a cyberspace axis. */
  const up = (): number[] => { const u = viewAxes(h.cs.view as never).up; return [u.axis === 'x' ? u.dir : 0, u.axis === 'y' ? u.dir : 0, u.axis === 'z' ? u.dir : 0] }
  /** Stone floor under you at y 9; a Mossweave wall at x 4 (you stand at 3, 10, 5); a Mossweave ceiling at y 13. */
  const room = (x: number, y: number): boolean => x === 4 || y === 13
  const pushEast = (): void => { h.held.set('x+', { limit: 0, at: 5000, edge: false }) }
  const pushEastNow = (): void => { h.held.set('x+', { limit: 0, at: h.now, edge: false }) }

  it('off, a Mossweave wall you walk into is only a wall: the view stays', () => {
    h.moss = room
    pushEast()
    mossCaughtFrame()
    expect([caught(), up()]).toEqual([false, [0, 1, 0]])
  })

  it('on, a Mossweave wall you walk into takes you: the view turns so the wall is under your feet, and the button reads CAUGHT', () => {
    setMossWallsForTest(true)
    h.moss = room
    pushEast()
    mossCaughtFrame()
    // The wall looks west (-x): that is up now, and down is into it.
    expect([caught(), up(), h.down]).toEqual([true, [-1, 0, 0], { axis: 'x', dir: 1 }])
    expect(stepUpMax()).toBe(1n)
  })

  it('not a wall you only stand beside (nothing holds the walk), not one that held it a while ago, not an edge, and not rock', () => {
    setMossWallsForTest(true)
    h.moss = room
    mossCaughtFrame()
    expect(caught()).toBe(false)
    h.held.set('x+', { limit: 0, at: 4000, edge: false })
    mossCaughtFrame()
    expect(caught()).toBe(false)
    h.held.set('x+', { limit: 0, at: 5000, edge: true })
    mossCaughtFrame()
    expect(caught()).toBe(false)
    h.held.clear()
    h.held.set('z+', { limit: 0, at: 5000, edge: false })
    mossCaughtFrame()
    expect([caught(), up()]).toEqual([false, [0, 1, 0]])
  })

  it('let go by hand on the wall, the view comes upright again, and no face takes you for a moment after', () => {
    setMossWallsForTest(true)
    h.moss = room
    pushEast()
    mossCaughtFrame()
    expect(pressGravityOff(1000)).toBe(true)
    mossCaughtFrame()
    expect([caught(), up(), h.walk.gravity]).toEqual([false, [0, 1, 0], true])
    // Still pushing into it: not taken again at once.
    h.now += 50
    pushEastNow()
    mossCaughtFrame()
    expect(caught()).toBe(false)
    h.now += LET_GO_REST_MS
    pushEastNow()
    mossCaughtFrame()
    expect(caught()).toBe(true)
  })

  it('the compass turned by hand on the wall keeps the view it made: the face lets go and the view is not turned back', () => {
    setMossWallsForTest(true)
    h.moss = room
    pushEast()
    mossCaughtFrame()
    h.held.clear()
    // The compass: back to the level view, by the player.
    const mine = canonicalQuaternion()
    h.cs.view = mine
    h.down = { axis: 'y', dir: -1 }
    mossCaughtFrame()
    expect([caught(), h.cs.view === mine]).toEqual([false, true])
    mossCaughtFrame()
    expect(h.cs.view === mine).toBe(true)
  })

  it('the compass turned to a third way on the wall: the face lets go, and the view is the compass\'s, never turned back to the up it had', () => {
    setMossWallsForTest(true)
    h.moss = room
    pushEast()
    mossCaughtFrame()
    expect(up()).toEqual([-1, 0, 0])
    h.held.clear()
    // The compass, by the player: up is +z now, neither the wall's way nor the up the view had before the wall (+y).
    const mine = viewWithUp(canonicalQuaternion(), { axis: 'z', dir: 1 })
    h.cs.view = mine
    h.down = { axis: 'z', dir: -1 }
    mossCaughtFrame()
    expect([caught(), h.cs.view === mine, up()]).toEqual([false, true, [0, 0, 1]])
    h.now += LET_GO_REST_MS + 1
    mossCaughtFrame()
    expect([h.cs.view === mine, up()]).toEqual([true, [0, 0, 1]])
  })

  it('caught on the wall, the compass turned, then let go by hand: still the compass\'s view', () => {
    setMossWallsForTest(true)
    h.moss = (x) => x === 4
    pushEast()
    mossCaughtFrame()
    expect([caught(), up()]).toEqual([true, [-1, 0, 0]])
    h.held.clear()
    const mine = viewWithUp(canonicalQuaternion(), { axis: 'z', dir: 1 })
    h.cs.view = mine
    h.down = { axis: 'z', dir: -1 }
    // Under you along the compass's down there is Mossweave too: it has you still, as a floor.
    h.moss = (x, _y, z) => x === 4 || z === 4
    mossCaughtFrame()
    expect([caught(), h.cs.view === mine]).toEqual([true, true])
    expect(pressGravityOff(1000)).toBe(true)
    mossCaughtFrame()
    expect([caught(), h.cs.view === mine, up()]).toEqual([false, true, [0, 0, 1]])
  })

  it('a turn toward a ceiling never reached is given up: the view comes upright', () => {
    setMossWallsForTest(true)
    h.moss = room
    h.at = [3, 11, 5]
    h.fall = { v0: 25.8, doubled: false }
    mossCaughtFrame()
    expect(up()).toEqual([0, -1, 0])
    h.now += ARRIVE_MS + 1
    mossCaughtFrame()
    expect([caught(), up()]).toEqual([false, [0, 1, 0]])
  })

  it('walking off the wall\'s Mossweave, a fall off its edge, the second jump and GRAVITY off all let go and bring the view upright', () => {
    for (const off of [() => { h.moss = () => false }, () => { h.fall = { v0: 0, doubled: false } }, () => { h.fall = { v0: 20, doubled: true } }, () => { h.walk.gravity = false }]) {
      resetMossCaught()
      setMossWallsForTest(true)
      Object.assign(h.walk, { gravity: true })
      Object.assign(h, { fall: null, down: { axis: 'y', dir: -1 } })
      h.cs.view = canonicalQuaternion()
      h.moss = room
      pushEast()
      mossCaughtFrame()
      expect([caught(), up()]).toEqual([true, [-1, 0, 0]])
      h.held.clear()
      off()
      mossCaughtFrame()
      expect([caught(), up()]).toEqual([false, [0, 1, 0]])
    }
  })

  it('caught on a floor, a Mossweave wall you walk into is only a wall (one plane at a time)', () => {
    setMossWallsForTest(true)
    h.moss = (x, y) => x === 4 || y === 9
    mossCaughtFrame()
    expect(caught()).toBe(true)
    pushEast()
    mossCaughtFrame()
    expect([caught(), up()]).toEqual([true, [0, 1, 0]])
  })

  it('a jump up into a Mossweave ceiling takes you: the view turns over, and you are caught once you stand on it', () => {
    setMossWallsForTest(true)
    h.moss = room
    h.at = [3, 11, 5]
    h.fall = { v0: 25.8, doubled: false }
    mossCaughtFrame()
    expect([up(), h.down, caught()]).toEqual([[0, -1, 0], { axis: 'y', dir: 1 }, false])
    // Down is up now: you come to rest against it.
    h.at = [3, 12, 5]
    h.fall = null
    mossCaughtFrame()
    expect([caught(), up()]).toEqual([true, [0, -1, 0]])
  })

  it('the jump is measured from where the fall has carried you, not from where the walk last stood', () => {
    setMossWallsForTest(true)
    h.moss = room
    // Stood at y 10; the ceiling is at 13. On the ground and at the start of the jump it is out of reach.
    h.fall = { v0: 25.8, doubled: false }
    walkFall.active = true
    walkFall.offset = 0
    mossCaughtFrame()
    expect(up()).toEqual([0, 1, 0])
    // Risen one: the ceiling is two over your head.
    walkFall.offset = 1.2
    mossCaughtFrame()
    expect([up(), h.down]).toEqual([[0, -1, 0], { axis: 'y', dir: 1 }])
  })

  it('a slow machine: the rise met the ceiling between two frames and you are coming down already: it has you all the same', () => {
    setMossWallsForTest(true)
    h.moss = room
    // First seen at rest (the ceiling set the speed to nothing), back down where the jump began; the fall says where it met it.
    h.fall = { v0: 0, doubled: false, rose: true, met: { x: 3n, y: 12n, z: 5n } }
    walkFall.active = true
    walkFall.offset = 0
    mossCaughtFrame()
    expect([up(), h.down]).toEqual([[0, -1, 0], { axis: 'y', dir: 1 }])
  })

  it('the ceiling met is left behind: fallen more than two below it, or in another column, it does not take you', () => {
    setMossWallsForTest(true)
    h.moss = room
    walkFall.active = true
    walkFall.offset = 0
    // Met at y 12 under the ceiling at 13; you are at 9 now, three below.
    h.at = [3, 9, 5]
    h.fall = { v0: 0, doubled: false, rose: true, met: { x: 3n, y: 12n, z: 5n } }
    mossCaughtFrame()
    expect(up()).toEqual([0, 1, 0])
    // Two below, but a column over.
    resetMossCaught()
    h.at = [2, 10, 5]
    h.fall = { v0: 0, doubled: false, rose: true, met: { x: 3n, y: 12n, z: 5n } }
    mossCaughtFrame()
    expect(up()).toEqual([0, 1, 0])
    // Two below in its own column: taken.
    resetMossCaught()
    h.at = [3, 10, 5]
    h.fall = { v0: 0, doubled: false, rose: true, met: { x: 3n, y: 12n, z: 5n } }
    mossCaughtFrame()
    expect(up()).toEqual([0, -1, 0])
  })

  it('a rise that met a ceiling of rock is not taken by Mossweave elsewhere', () => {
    setMossWallsForTest(true)
    h.moss = room
    h.fall = { v0: 0, doubled: false, rose: true, met: { x: 3n, y: 10n, z: 5n } }
    walkFall.active = true
    mossCaughtFrame()
    expect(up()).toEqual([0, 1, 0])
  })

  it('a step off a ledge under a low Mossweave ceiling is on its way down: not taken', () => {
    setMossWallsForTest(true)
    h.moss = room
    h.at = [3, 11, 5]
    h.fall = { v0: 0, doubled: false }
    mossCaughtFrame()
    expect([caught(), up()]).toEqual([false, [0, 1, 0]])
  })

  it('on the wall a step down of one keeps you; a drop of two lets go, whatever it lands on', () => {
    setMossWallsForTest(true)
    h.moss = (x) => x >= 4
    pushEast()
    mossCaughtFrame()
    h.held.clear()
    // Down is +x: a step down of one.
    h.moss = (x) => x >= 5
    h.at = [4, 10, 6]
    mossCaughtFrame()
    expect(caught()).toBe(true)
    h.moss = (x) => x >= 7
    h.at = [6, 10, 7]
    mossCaughtFrame()
    expect([caught(), up()]).toEqual([false, [0, 1, 0]])
  })
})
