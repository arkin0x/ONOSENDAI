/**
 * mossCaught.test.ts - whether Mossweave has you, read from the walk
 * (store/mossCaught.ts), with the walk, the field and the ship stood in for:
 * caught standing on it with GRAVITY on and never with it off; the walk's
 * stair held to one block while caught and given back after; one jump keeps
 * you, the second lets go; a tap on CAUGHT, its key and the double press let
 * go and leave gravity on, and a tap with nothing caught still turns gravity
 * off.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  walk: { gravity: true, riding: false, falling: false, setGravity: (on: boolean): void => { h.walk.gravity = on } },
  cs: { walking: true, atHead: (): boolean => true, view: null as unknown },
  held: new Map<string, { limit: number; at: number; edge: boolean }>(),
  now: 5000,
  played: [] as string[],
  strengths: [] as (number | undefined)[],
  moss: null as null | ((x: number, y: number, z: number) => boolean),
  /** A world of blocks by id (0 is air), when a test needs air in it: read before `moss` and `under`. */
  block: null as null | ((x: number, y: number, z: number) => number),
  /** What the walk asks of a step, as store/mossCaught.ts set it (store/useWalk.ts setCornerHook). */
  /** Speeds asked to carry on round a turn (store/walkFluid.ts fluidCarry): [the way into the face, the way it carries on]. */
  carried: [] as unknown[][],
  hook: null as null | ((from: unknown, to: unknown, g: unknown, floored: boolean, main: unknown) => 'go' | 'stop' | { along: { axis: string; dir: number }; turn: () => void }),
  /** The way the walk is pushed (store/walkFluid.ts fluidWish). */
  wish: { x: 0, y: 0, z: 0 },
  fall: null as { v0: number; doubled: boolean; rose?: boolean; met?: { x: bigint; y: bigint; z: bigint } | null } | null,
  under: 71,
  session: true,
  seated: false,
  well: false,
  asked: [] as number[][],
  at: [3, 10, 5],
  down: { axis: 'y', dir: -1 },
  /** Fluid WALK's own gibson and its smooth position from that gibson's middle (store/bodyCell.ts): none unless a test walks it. */
  anchor: null as null | { x: bigint; y: bigint; z: bigint },
  frac: { x: 0, y: 0, z: 0 },
  head: {} as { x?: bigint; y?: bigint; z?: bigint },
  /** What is held now, as the walk reads it (store/walkHold.ts heldLevel). */
  push: { fwd: 0, strafe: 0 },
}))

vi.mock('../useWalk', () => ({
  useWalk: { getState: () => h.walk },
  fallState: () => h.fall,
  walkDown: () => h.down,
  setCornerHook: (hook: typeof h.hook) => { h.hook = hook },
}))
vi.mock('../useCyberspace', async () => {
  const { viewDown } = await import('../../lib/walkDown')
  // The view set turns down with it at once, as the walk's own listener does (store/useWalk.ts refreshDown).
  return { useCyberspace: { getState: () => h.cs, setState: (p: { view?: unknown }) => { if (p.view) { h.cs.view = p.view; h.down = viewDown(p.view as never, h.down as never) } } } }
})
vi.mock('../walkFluid', () => ({ fluidWish: h.wish, fluidState: () => ({ held: h.held, anchor: h.anchor, frac: h.frac }), fluidCarry: (into: unknown, to: unknown) => { h.carried.push([into, to]) } }))
vi.mock('../walkHold', () => ({ heldLevel: () => h.push }))
vi.mock('../../lib/sfx', () => ({ sfx: { play: (name: string, strength?: number) => { h.played.push(name); h.strengths.push(strength); return true } } }))
vi.mock('../../lib/stallDt', () => ({ walkNow: () => h.now }))
vi.mock('../useTerrain', () => ({
  get terrainSession() { return h.session ? { world: { blockCs: (x: number, y: number, z: number) => { h.asked.push([x, y, z]); if (h.block) return h.block(x, y, z); return h.moss ? (h.moss(x, y, z) ? 71 : 1) : h.under } } } : null },
  headNow: () => h.head,
  // The head is where the test says; any other position is itself.
  offsetOf: (_s: unknown, p?: { x?: bigint; y?: bigint; z?: bigint }) => (typeof p?.x === 'bigint' ? [Number(p.x), Number(p.y), Number(p.z)] : [...h.at]),
}))
vi.mock('../../lib/ships/drive', () => ({ shipDrive: { get seated() { return h.seated } } }))
vi.mock('../wellHold', () => ({ wellHold: { get active() { return h.well } } }))

import { mossCaughtFrame, mossLetGo, resetMossCaught, useMossCaught } from '../mossCaught'
import { STEP_UP_MAX, liftMost, stepUpMax } from '../walkStep'
import { downFace, pressDownUnderGravity, pressGravityOff, resetDownPresses } from '../downGravity'
import { canonicalQuaternion, viewAxes } from '../../lib/space'
import { walkFacing, walkFall } from '../../lib/walkEye'
import { ARRIVE_MS, LET_GO_REST_MS, setMossWallsForTest, viewWithUp } from '../../lib/materials/mossWalls'
import { rollOver } from '../../lib/materials/mossCorner'
import { FLUID_EDGE_REACH } from '../../lib/fluidWalk'

const caught = (): boolean => useMossCaught.getState().caught

beforeEach(() => {
  Object.assign(h.walk, { gravity: true, riding: false, falling: false })
  Object.assign(h, { fall: null, under: 71, session: true, seated: false, well: false, asked: [], at: [3, 10, 5], down: { axis: 'y', dir: -1 }, anchor: null, frac: { x: 0, y: 0, z: 0 }, head: {}, push: { fwd: 0, strafe: 0 } })
  h.cs.walking = true
  h.cs.view = canonicalQuaternion()
  h.held.clear()
  h.moss = null
  h.block = null
  h.carried.length = 0
  h.now = 5000
  h.played.length = 0
  h.strengths.length = 0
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

  it('the compass turned on the wall: it is the wall you were on that rests, though you still push into it', () => {
    setMossWallsForTest(true)
    h.moss = room
    pushEast()
    mossCaughtFrame()
    h.held.clear()
    const mine = canonicalQuaternion()
    h.cs.view = mine
    h.down = { axis: 'y', dir: -1 }
    // Pushed into the same wall in the very frame the compass lets it go, and just after.
    pushEastNow()
    mossCaughtFrame()
    expect([caught(), h.cs.view === mine]).toEqual([false, true])
    h.now += 50
    pushEastNow()
    mossCaughtFrame()
    expect([caught(), h.cs.view === mine]).toEqual([false, true])
    // Its 300 ms over, it takes you as any wall does.
    h.now += LET_GO_REST_MS
    pushEastNow()
    mossCaughtFrame()
    expect(h.cs.view === mine).toBe(false)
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

  it('caught on a floor, a Mossweave wall you walk into carries you up onto it (the owner, 2026-12-25; it was only a wall before)', () => {
    setMossWallsForTest(true)
    h.moss = (x, y) => x === 4 || y === 9
    mossCaughtFrame()
    expect(caught()).toBe(true)
    pushEast()
    mossCaughtFrame()
    expect([caught(), up()]).toEqual([true, [-1, 0, 0]])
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

describe('face to face (walls and ceilings on): a jump off a face comes back to it, and another face met in the jump takes you', () => {
  const up = (): number[] => { const u = viewAxes(h.cs.view as never).up; return [u.axis === 'x' ? u.dir : 0, u.axis === 'y' ? u.dir : 0, u.axis === 'z' ? u.dir : 0] }
  /** A shaft: Mossweave walls at x 4 and x -1 facing each other (you stand at x 3), and one at z 8. Rock floor at y 9. */
  const shaft = (x: number, _y: number, z: number): boolean => x === 4 || x === -1 || z === 8
  const push = (k: string): void => { h.held.clear(); h.held.set(k, { limit: 0, at: h.now, edge: false }) }
  /** A jump under way, risen `off` from where it began. */
  const jump = (off: number): void => { h.fall ??= { v0: 25.8, doubled: false, rose: true, met: null }; walkFall.active = true; walkFall.offset = off }
  const land = (at: [number, number, number]): void => { h.fall = null; walkFall.active = false; walkFall.offset = 0; h.at = at }
  /** The second jump, in the air: the same fall, its double jump spent. */
  const again = (off: number): void => { h.fall = { v0: 25.8, doubled: true, rose: true, met: null }; walkFall.active = true; walkFall.offset = off }
  /** On the wall at x 4: its way out, -x, is up. */
  const onTheWall = (): void => {
    setMossWallsForTest(true)
    h.moss = shaft
    push('x+')
    mossCaughtFrame()
    h.held.clear()
    expect([caught(), up()]).toEqual([true, [-1, 0, 0]])
  }

  // The owner, 2026-12-25, on his phone: "when I jump on the lower walls, I don't come back and just at the apex of the
  // jump, I lose my caught. i should come back down onto the wall i was on".
  for (const [name, tall] of [['one block tall', 1], ['two blocks tall', 2], ['three blocks tall', 3], ['a tall wall', 40]] as const) {
    it(`a jump off a wall ${name === 'a tall wall' ? 'forty blocks tall' : name} comes back down onto it: caught and the view as it was, up, at the top and down`, () => {
      setMossWallsForTest(true)
      // The wall at x 4 from the floor (y 9) up `tall` blocks; nothing across, nothing above it.
      h.moss = (x, y) => x === 4 && y >= 10 && y < 10 + tall
      push('x+')
      mossCaughtFrame()
      h.held.clear()
      expect([caught(), up()]).toEqual([true, [-1, 0, 0]])
      h.played.length = 0
      // Out from the wall, past its top edge's height, at rest at the top, and back.
      for (const off of [0, 1, 2.6, 3.3, 3.3, 2.1, 0.4]) {
        jump(off)
        mossCaughtFrame()
        expect([off, caught(), up(), h.down, stepUpMax()]).toEqual([off, true, [-1, 0, 0], { axis: 'x', dir: 1 }, 1n])
      }
      land([3, 10, 5])
      mossCaughtFrame()
      expect([caught(), up()]).toEqual([true, [-1, 0, 0]])
      // Never let go, never taken anew: the jump and its landing are all you hear.
      expect(h.played).toEqual(['mossJump', 'mossLand'])
    })
  }

  it('at rest in the air (the rise met rock): it still has you, and the view stays', () => {
    onTheWall()
    h.moss = (x) => x === 4
    jump(0)
    mossCaughtFrame()
    jump(1)
    mossCaughtFrame()
    h.fall = { v0: 0, doubled: false, rose: true, met: null }
    mossCaughtFrame()
    expect([caught(), up()]).toEqual([true, [-1, 0, 0]])
  })

  it('the second jump lets go at once, and the view stays as it is while that jump rises', () => {
    onTheWall()
    h.moss = (x) => x === 4
    jump(0)
    mossCaughtFrame()
    again(1)
    mossCaughtFrame()
    expect([caught(), up(), stepUpMax()]).toEqual([false, [-1, 0, 0], 2n])
    again(1.6)
    mossCaughtFrame()
    expect([caught(), up()]).toEqual([false, [-1, 0, 0]])
  })

  it('the second jump\'s rise over with no face met: the view comes upright and the world\'s gravity has you', () => {
    onTheWall()
    // No wall opposite here.
    h.moss = (x) => x === 4
    jump(0)
    mossCaughtFrame()
    for (const off of [1, 1.6]) { again(off); mossCaughtFrame() }
    expect(up()).toEqual([-1, 0, 0])
    again(1.2)
    mossCaughtFrame()
    expect([caught(), up(), h.down]).toEqual([false, [0, 1, 0], { axis: 'y', dir: -1 }])
  })

  it('the wall you jumped off rests once the wall across has you: a jump straight back is not taken by it for a moment', () => {
    onTheWall()
    jump(0)
    mossCaughtFrame()
    jump(3)
    mossCaughtFrame()
    expect([caught(), up()]).toEqual([true, [1, 0, 0]])
    land([0, 10, 5])
    mossCaughtFrame()
    expect([caught(), up()]).toEqual([true, [1, 0, 0]])
    // Straight back at the wall you left, inside its rest: it is over your head and does not take you.
    jump(0)
    mossCaughtFrame()
    jump(3)
    mossCaughtFrame()
    expect([caught(), up()]).toEqual([true, [1, 0, 0]])
    // Its rest over, it does.
    h.now += LET_GO_REST_MS + 1
    mossCaughtFrame()
    expect([caught(), up()]).toEqual([true, [-1, 0, 0]])
  })

  it('with walls and ceilings off, a jump from a Mossweave floor into a Mossweave wall never moves you to it', () => {
    h.moss = (x, y) => x === 4 || y === 9
    mossCaughtFrame()
    expect(caught()).toBe(true)
    jump(0)
    mossCaughtFrame()
    push('x+')
    jump(2)
    mossCaughtFrame()
    expect([caught(), up(), h.played.includes('mossCatch')]).toEqual([true, [0, 1, 0], false])
  })

  it('a slow machine: the whole rise is over before the first frame that sees the jump, and the wall across still has you', () => {
    onTheWall()
    // Risen three already, to x 0, and at rest there against the wall at x -1: the first this rule sees of the jump.
    h.fall = { v0: 0, doubled: false, rose: true, met: { x: 0n, y: 10n, z: 5n } }
    walkFall.active = true
    walkFall.offset = 3
    mossCaughtFrame()
    expect([up(), h.down, h.played.includes('mossJump')]).toEqual([[1, 0, 0], { axis: 'x', dir: -1 }, true])
    land([0, 10, 5])
    mossCaughtFrame()
    expect([caught(), up()]).toEqual([true, [1, 0, 0]])
  })

  it('let go by the second jump, after its rise the jump is no longer its own arc: coming down upright, Mossweave overhead does not take you', () => {
    onTheWall()
    // The wall you are on, and Mossweave three over the floor you will come down to (y 13; you are at y 10).
    h.moss = (x, y) => x === 4 || y === 13
    jump(0)
    mossCaughtFrame()
    for (const off of [1, 1.6]) { again(off); mossCaughtFrame() }
    again(1.2)
    mossCaughtFrame()
    expect(up()).toEqual([0, 1, 0])
    // Still the same fall, measured in the wall's frame: over your head now is y 11, 12, 13.
    for (const off of [1, 0.6, 0.2]) { again(off); mossCaughtFrame(); expect([caught(), up()]).toEqual([false, [0, 1, 0]]) }
  })

  it('let go by the second jump and straight back down onto the wall it left: it has you again, the view as it was', () => {
    onTheWall()
    jump(0)
    mossCaughtFrame()
    again(0.5)
    mossCaughtFrame()
    expect([caught(), up()]).toEqual([false, [-1, 0, 0]])
    h.now += LET_GO_REST_MS + 1
    land([3, 10, 5])
    mossCaughtFrame()
    mossCaughtFrame()
    expect([caught(), up()]).toEqual([true, [-1, 0, 0]])
  })

  it('let go of a ceiling, a jump straight back into it inside its 300 ms is not taken', () => {
    setMossWallsForTest(true)
    h.moss = (_x, y) => y === 13
    h.at = [3, 11, 5]
    h.fall = { v0: 25.8, doubled: false, rose: true, met: null }
    walkFall.active = true
    walkFall.offset = 0
    mossCaughtFrame()
    expect(up()).toEqual([0, -1, 0])
    // Standing on it now: caught.
    land([3, 12, 5])
    h.moss = (_x, y) => y === 13
    mossCaughtFrame()
    expect(caught()).toBe(true)
    expect(pressGravityOff(1000)).toBe(true)
    mossCaughtFrame()
    expect(up()).toEqual([0, 1, 0])
    // On the floor two under it, a jump at once.
    h.at = [3, 11, 5]
    h.now += 20
    jump(0)
    mossCaughtFrame()
    expect(up()).toEqual([0, 1, 0])
    // The same jump a moment later, the 300 ms over: it has you.
    h.now += LET_GO_REST_MS
    mossCaughtFrame()
    expect(up()).toEqual([0, -1, 0])
  })

  it('wall to wall: the jump meets the wall opposite and it has you, turned right over; and back again, a chain of them', () => {
    onTheWall()
    jump(0)
    mossCaughtFrame()
    // Risen two from x 3: the wall at x -1 is two over your head.
    expect([caught(), up()]).toEqual([true, [-1, 0, 0]])
    h.played.length = 0
    jump(2)
    mossCaughtFrame()
    // It has you from the moment you meet it: caught all the way across, and its vines are heard.
    expect([up(), h.down, caught()]).toEqual([[1, 0, 0], { axis: 'x', dir: -1 }, true])
    expect(h.played).toEqual(['mossCatch'])
    // Still in that jump, turned over: the wall you left is behind your head now, and does not take you back.
    h.now += LET_GO_REST_MS + 50
    jump(1)
    mossCaughtFrame()
    expect([up(), caught()]).toEqual([[1, 0, 0], true])
    land([0, 10, 5])
    mossCaughtFrame()
    expect([caught(), up()]).toEqual([true, [1, 0, 0]])
    // And off this one, back to the first.
    jump(0)
    mossCaughtFrame()
    expect([caught(), up()]).toEqual([true, [1, 0, 0]])
    jump(2)
    mossCaughtFrame()
    expect([up(), caught()]).toEqual([[-1, 0, 0], true])
    land([3, 10, 5])
    mossCaughtFrame()
    expect([caught(), up()]).toEqual([true, [-1, 0, 0]])
    // Let go for good, the view is the one it was before the first wall.
    expect(pressGravityOff(1000)).toBe(true)
    mossCaughtFrame()
    expect([caught(), up()]).toEqual([false, [0, 1, 0]])
  })

  it('floor to wall: caught on a Mossweave floor, a jump keeps you, and the wall you move into in the air has you', () => {
    setMossWallsForTest(true)
    h.moss = (x, y) => x === 4 || y === 9
    mossCaughtFrame()
    expect([caught(), up()]).toEqual([true, [0, 1, 0]])
    jump(0)
    mossCaughtFrame()
    expect(caught()).toBe(true)
    jump(2)
    push('x+')
    mossCaughtFrame()
    expect([up(), h.down, caught()]).toEqual([[-1, 0, 0], { axis: 'x', dir: 1 }, true])
    land([3, 12, 5])
    mossCaughtFrame()
    expect(caught()).toBe(true)
  })

  it('a jump off a floor beside a Mossweave wall you do not push into comes back to the floor caught', () => {
    setMossWallsForTest(true)
    h.moss = (x, y) => x === 4 || y === 9
    mossCaughtFrame()
    jump(0)
    mossCaughtFrame()
    jump(3)
    mossCaughtFrame()
    land([3, 10, 5])
    mossCaughtFrame()
    expect([caught(), up()]).toEqual([true, [0, 1, 0]])
  })

  it('only the face you just left rests: let go of the wall, another wall takes you at once, the same one not for 300 ms', () => {
    onTheWall()
    expect(pressGravityOff(1000)).toBe(true)
    mossCaughtFrame()
    expect(up()).toEqual([0, 1, 0])
    // The same wall, pushed into again at once: not yet.
    h.now += 20
    push('x+')
    mossCaughtFrame()
    expect([caught(), up()]).toEqual([false, [0, 1, 0]])
    // Another wall, at z 8 (you are at z 7 now), in the same moment: it has you.
    h.at = [3, 10, 7]
    push('z+')
    mossCaughtFrame()
    expect([caught(), up()]).toEqual([true, [0, 0, -1]])
  })

  it('the wall you left takes you again once its 300 ms are over', () => {
    onTheWall()
    expect(pressGravityOff(1000)).toBe(true)
    mossCaughtFrame()
    h.now += LET_GO_REST_MS - 10
    push('x+')
    mossCaughtFrame()
    expect(caught()).toBe(false)
    h.now += 20
    push('x+')
    mossCaughtFrame()
    expect([caught(), up()]).toEqual([true, [-1, 0, 0]])
  })

  it('with walls and ceilings off, one jump still comes back caught in the air, as ever', () => {
    h.moss = (_x, y) => y === 9
    mossCaughtFrame()
    jump(0)
    mossCaughtFrame()
    expect(caught()).toBe(true)
  })
})

describe('what you hear (walls and ceilings on)', () => {
  const jump = (): void => { h.fall = { v0: 25.8, doubled: false, rose: true, met: null }; walkFall.active = true; walkFall.offset = 0 }

  it('creeping vines as Mossweave takes you, and the quieter one as it lets go: once each', () => {
    setMossWallsForTest(true)
    h.moss = (_x, y) => y === 9
    mossCaughtFrame()
    mossCaughtFrame()
    expect(h.played).toEqual(['mossCatch'])
    expect(pressGravityOff(1000)).toBe(true)
    mossCaughtFrame()
    expect(h.played).toEqual(['mossCatch', 'mossLetGo'])
  })

  it('a jump from Mossweave asks for its jump sound, once, and for nothing else: it still has you', () => {
    setMossWallsForTest(true)
    h.moss = (_x, y) => y === 9
    mossCaughtFrame()
    h.played.length = 0
    jump()
    mossCaughtFrame()
    walkFall.offset = 2
    mossCaughtFrame()
    expect(h.played).toEqual(['mossJump'])
  })

  it('a jump from Mossweave you stand on after letting go by hand is still a jump from Mossweave', () => {
    setMossWallsForTest(true)
    h.moss = (_x, y) => y === 9
    mossCaughtFrame()
    pressGravityOff(1000)
    mossCaughtFrame()
    h.played.length = 0
    jump()
    mossCaughtFrame()
    expect(h.played).toEqual(['mossJump'])
  })

  it('a jump from rock is not; nor a step off a Mossweave ledge; nor the second jump in the air', () => {
    setMossWallsForTest(true)
    h.moss = () => false
    mossCaughtFrame()
    jump()
    mossCaughtFrame()
    expect(h.played).toEqual([])
    // Off a Mossweave ledge, from rest.
    h.fall = null
    walkFall.active = false
    h.moss = (_x, y) => y === 9
    mossCaughtFrame()
    h.played.length = 0
    h.fall = { v0: 0, doubled: false, rose: false, met: null }
    mossCaughtFrame()
    expect(h.played).not.toContain('mossJump')
    // The second jump, in the air: the fall first seen already doubled.
    h.fall = null
    mossCaughtFrame()
    mossCaughtFrame()
    h.played.length = 0
    h.fall = { v0: 20, doubled: true, rose: true, met: null }
    mossCaughtFrame()
    expect(h.played).not.toContain('mossJump')
  })

  it('a landing on Mossweave after a jump is heard, by everyone, and a landing on rock is not', () => {
    h.moss = () => false
    mossCaughtFrame()
    jump()
    mossCaughtFrame()
    h.moss = (_x, y) => y === 9
    h.fall = null
    walkFall.active = false
    mossCaughtFrame()
    expect(h.played).toEqual(['mossLand'])
    mossCaughtFrame()
    expect(h.played).toEqual(['mossLand'])
    h.moss = () => false
    mossCaughtFrame()
    h.played.length = 0
    jump()
    mossCaughtFrame()
    h.fall = null
    walkFall.active = false
    mossCaughtFrame()
    expect(h.played).toEqual([])
  })

  it('the landing is heard though the walk still calls itself falling for a frame after the fall is gone; once, and not after a new jump', () => {
    h.moss = (_x, y) => y === 9
    mossCaughtFrame()
    jump()
    mossCaughtFrame()
    h.played.length = 0
    h.fall = null
    walkFall.active = false
    h.walk.falling = true
    mossCaughtFrame()
    expect(h.played).toEqual([])
    h.walk.falling = false
    mossCaughtFrame()
    mossCaughtFrame()
    expect(h.played).toEqual(['mossLand'])
    // The same, but a new jump begins before you are down: that fall landed on nothing.
    h.moss = () => false
    mossCaughtFrame()
    jump()
    mossCaughtFrame()
    h.fall = null
    h.walk.falling = true
    mossCaughtFrame()
    jump()
    mossCaughtFrame()
    h.moss = (_x, y) => y === 9
    h.played.length = 0
    walkFall.offset = -0.5
    mossCaughtFrame()
    expect(h.played).toEqual([])
  })

  it('a fall onto Mossweave is heard; a step down of one block is not', () => {
    h.moss = (_x, y) => y === 9
    const fallBy = (by: number): void => {
      h.fall = { v0: 0, doubled: false, rose: false, met: null }
      walkFall.active = true
      walkFall.offset = 0
      mossCaughtFrame()
      walkFall.offset = -by
      mossCaughtFrame()
      h.fall = null
      walkFall.active = false
      walkFall.offset = 0
      mossCaughtFrame()
    }
    mossCaughtFrame()
    fallBy(1)
    expect(h.played).toEqual([])
    fallBy(4)
    expect(h.played).toEqual(['mossLand'])
  })

  it('a longer fall lands a little fuller, up to a full one at eight; and a second jump in the air is a landing too', () => {
    h.moss = (_x, y) => y === 9
    const fallBy = (by: number, doubled = false): number | undefined => {
      h.played.length = 0; h.strengths.length = 0
      h.fall = { v0: 0, doubled, rose: false, met: null }
      walkFall.active = true
      walkFall.offset = 0
      mossCaughtFrame()
      walkFall.offset = -by
      mossCaughtFrame()
      h.fall = null
      walkFall.active = false
      walkFall.offset = 0
      mossCaughtFrame()
      return h.strengths[h.played.indexOf('mossLand')]
    }
    mossCaughtFrame()
    expect(fallBy(2)).toBeCloseTo(0.25, 5)
    expect(fallBy(4)).toBeCloseTo(0.5, 5)
    expect(fallBy(20)).toBe(1)
    // A second jump in the air that came down no further than a step: still a landing.
    fallBy(1, true)
    expect(h.played).toEqual(['mossLand'])
  })

  it('with walls and ceilings off: the jump from Mossweave and the landing on it are heard by everyone, the vines by nobody', () => {
    h.moss = (_x, y) => y === 9
    mossCaughtFrame()
    jump()
    mossCaughtFrame()
    h.fall = null
    walkFall.active = false
    mossCaughtFrame()
    pressGravityOff(1000)
    mossCaughtFrame()
    expect(h.played).toEqual(['mossJump', 'mossLand'])
  })

  it('with walls and ceilings off, a jump from rock is silent too', () => {
    h.moss = () => false
    mossCaughtFrame()
    jump()
    mossCaughtFrame()
    expect(h.played).toEqual([])
  })
})

describe('corners and edges (walls and ceilings on)', () => {
  const up = (): number[] => { const u = viewAxes(h.cs.view as never).up; return [u.axis === 'x' ? u.dir : 0, u.axis === 'y' ? u.dir : 0, u.axis === 'z' ? u.dir : 0] }
  const MOSS = 71, ROCK = 1
  const push = (k: string): void => { h.held.set(k, { limit: 0, at: h.now, edge: false }) }
  const pos = (c: number[]) => ({ x: BigInt(c[0]), y: BigInt(c[1]), z: BigInt(c[2]) })
  /** The walk asks of a step from where you are to `to`. */
  const AX = ['x', 'y', 'z'] as const
  /** The walk asks of a step from where you are to `to`, pushed straight the way it goes (or as `wish` says). Over an edge, the turn to make there. */
  const ask = (to: number[], floored: boolean, wish?: { x: number; y: number; z: number }) => {
    const i = [0, 1, 2].find((k) => AX[k] !== h.down.axis && to[k] !== h.at[k]) ?? 0
    Object.assign(h.wish, wish ?? { x: 0, y: 0, z: 0, [AX[i]]: Math.sign(to[i] - h.at[i]) })
    const r = h.hook!(pos(h.at), pos(to), h.down, floored, { axis: AX[i], dir: Math.sign(to[i] - h.at[i]) || 1 })
    return typeof r === 'object' ? r.turn : r
  }
  /** A rock floor at y 9 and a Mossweave wall at x 4, from the floor up to y 12 and from z 3 to z 7; `more` is read first. */
  const wall = (more: (x: number, y: number, z: number) => number | null = () => null) => (x: number, y: number, z: number): number => more(x, y, z) ?? (y === 9 ? ROCK : x === 4 && y >= 10 && y <= 12 && z >= 3 && z <= 7 ? MOSS : 0)
  /** Caught on the wall at x 4: down is into it. */
  const onWall = (): void => {
    push('x+')
    mossCaughtFrame()
    h.held.clear()
    expect([caught(), up(), h.down]).toEqual([true, [-1, 0, 0], { axis: 'x', dir: 1 }])
    h.played.length = 0
  }
  beforeEach(() => { setMossWallsForTest(true) })

  it('an inner corner, floor to wall: on a Mossweave floor, the Mossweave wall you walk into carries you up onto it, caught all the way', () => {
    h.block = wall((_x, y) => (y === 9 ? MOSS : null))
    mossCaughtFrame()
    expect([caught(), up()]).toEqual([true, [0, 1, 0]])
    h.played.length = 0
    push('x+')
    mossCaughtFrame()
    expect([caught(), up(), h.down]).toEqual([true, [-1, 0, 0], { axis: 'x', dir: 1 }])
    // Nothing let go and nothing took you anew: no sound for it.
    expect(h.played).toEqual([])
    // No stop at the corner: the speed you came with carries on up the wall, the way that was up.
    expect(h.carried).toEqual([[{ axis: 'x', dir: 1 }, { axis: 'y', dir: 1 }]])
    // It is a wall that has you now: let go, you come upright.
    h.held.clear()
    expect(mossLetGo()).toBe(true)
    mossCaughtFrame()
    expect([caught(), up()]).toEqual([false, [0, 1, 0]])
  })

  it('not a rock wall, and not a Mossweave wall you only stand beside', () => {
    h.block = (x, y) => (y === 9 ? MOSS : x === 4 ? ROCK : 0)
    mossCaughtFrame()
    push('x+')
    mossCaughtFrame()
    expect([caught(), up()]).toEqual([true, [0, 1, 0]])
    h.block = wall((_x, y) => (y === 9 ? MOSS : null))
    h.held.clear()
    mossCaughtFrame()
    expect([caught(), up()]).toEqual([true, [0, 1, 0]])
  })

  it('an inner corner, wall to wall: the Mossweave wall you walk into along a wall takes you from it', () => {
    h.block = wall((_x, y, z) => (z === 6 && y >= 10 ? MOSS : null))
    onWall()
    push('z+')
    mossCaughtFrame()
    h.carried.length = 0
    expect([caught(), up(), h.down]).toEqual([true, [0, 0, -1], { axis: 'z', dir: 1 }])
    expect(h.played).toEqual([])
  })

  it('an inner corner, wall to floor: walked down a wall onto a Mossweave floor you are upright again, and it is ordinary ground', () => {
    h.block = wall((_x, y) => (y === 9 ? MOSS : null))
    onWall()
    push('y-')
    mossCaughtFrame()
    expect([caught(), up(), h.down]).toEqual([true, [0, 1, 0], { axis: 'y', dir: -1 }])
    // No stop at the corner: the speed you came down the wall with carries on out along the floor, the way that was up on the wall.
    expect(h.carried.at(-1)).toEqual([{ axis: 'y', dir: -1 }, { axis: 'x', dir: -1 }])
    h.held.clear()
    // Ordinary ground: a step off its edge is the walk's own, and off the Mossweave it lets go with no turn of the view.
    expect(ask([3, 10, 6], false)).toBe('go')
    h.block = wall()
    const view = h.cs.view
    mossCaughtFrame()
    expect([caught(), h.cs.view === view]).toEqual([false, true])
  })

  // The owner, 2026-12-25, on the preview: "its great. only problem is if im on mossweave and upright (Y+ standard up)
  // and i walk off the edge i dont stick to the mossweave".
  it('an outer edge of an upright Mossweave floor: walked off it you roll over onto the side face below the edge, caught', () => {
    // A Mossweave slab three thick, its top at y 9, ending at x 3: nothing beyond or below.
    h.block = (x, y) => (y <= 9 && y >= 7 && x <= 3 ? MOSS : 0)
    mossCaughtFrame()
    expect([caught(), up()]).toEqual([true, [0, 1, 0]])
    h.played.length = 0
    const over = ask([4, 10, 5], false)
    expect(typeof over).toBe('function')
    h.at = [4, 9, 5]
    ;(over as () => void)()
    expect([up(), h.down]).toEqual([[1, 0, 0], { axis: 'x', dir: -1 }])
    mossCaughtFrame()
    expect([caught(), h.played]).toEqual([true, []])
    // It is a wall that has you now: a tap on CAUGHT brings you upright.
    expect(mossLetGo()).toBe(true)
    mossCaughtFrame()
    expect([caught(), up()]).toEqual([false, [0, 1, 0]])
  })

  it('row 8: an upright Mossweave floor that carries on flat in another material is ordinary ground: you walk on, and it lets go', () => {
    // The floor carries on in rock at z 6.
    h.block = (x, y, z) => (y === 9 && x <= 3 ? (z >= 6 ? ROCK : MOSS) : 0)
    mossCaughtFrame()
    expect(caught()).toBe(true)
    expect(ask([3, 10, 6], true)).toBe('go')
    h.at = [3, 10, 6]
    mossCaughtFrame()
    expect([caught(), up()]).toEqual([false, [0, 1, 0]])
  })

  it('row 5: Mossweave one block lower is a step down, the walk\'s own: no turn, still caught', () => {
    h.block = (x, y) => (y === 9 && x <= 3 ? MOSS : y === 8 && x >= 4 ? MOSS : 0)
    mossCaughtFrame()
    // The walk's step, settled one lower onto it.
    expect(ask([4, 9, 5], true)).toBe('go')
    h.at = [4, 9, 5]
    mossCaughtFrame()
    expect([caught(), up()]).toEqual([true, [0, 1, 0]])
  })

  // The coordinator, 2026-12-26, for small Mossweave patches: no tap on CAUGHT to walk off one. Where a side face
  // meets ordinary ground below you step out onto the ground, upright; there is nothing to fall into.
  it('a Mossweave platform two blocks high on rock: off its edge you roll onto its side, and walked on down to the rock at its foot you step out onto it, upright', () => {
    h.block = (x, y) => (y === 7 ? ROCK : (y === 8 || y === 9) && x <= 3 ? MOSS : 0)
    mossCaughtFrame()
    const over = ask([4, 10, 5], false)
    expect(typeof over).toBe('function')
    h.at = [4, 9, 5]
    ;(over as () => void)()
    mossCaughtFrame()
    // Down the side one block: Mossweave under the step, the walk's own.
    expect(ask([4, 8, 5], true)).toBe('go')
    h.at = [4, 8, 5]
    mossCaughtFrame()
    expect([caught(), up()]).toEqual([true, [1, 0, 0]])
    h.played.length = 0
    // Walked on down into the rock ground at its foot: upright on the rock, and it lets go, as walking off Mossweave does.
    push('y-')
    mossCaughtFrame()
    expect([caught(), up(), h.down, h.played]).toEqual([false, [0, 1, 0], { axis: 'y', dir: -1 }, ['mossLetGo']])
    // Still pushing the same way a moment on, nothing takes you back.
    h.now += 50
    push('y-')
    mossCaughtFrame()
    expect([caught(), up()]).toEqual([false, [0, 1, 0]])
  })

  it('only the ground below does that: other material met along a wall, or over your head, is a wall, and the Mossweave keeps you', () => {
    // On the wall at x 4; a rock wall at z 6 beside you, and a rock roof at y 11 over you.
    h.block = wall((_x, y, z) => (z === 6 || y === 11 ? ROCK : null))
    onWall()
    const view = h.cs.view
    push('z+')
    mossCaughtFrame()
    expect([caught(), h.cs.view === view]).toEqual([true, true])
    push('y+')
    mossCaughtFrame()
    expect([caught(), h.cs.view === view]).toEqual([true, true])
  })

  it('the foot of any Mossweave wall on other ground: walked up it and back down to the ground you step out, upright', () => {
    h.block = wall()
    onWall()
    h.played.length = 0
    h.at = [3, 11, 5]
    mossCaughtFrame()
    h.at = [3, 10, 5]
    mossCaughtFrame()
    expect(caught()).toBe(true)
    push('y-')
    mossCaughtFrame()
    expect([caught(), up(), h.played]).toEqual([false, [0, 1, 0], ['mossLetGo']])
  })

  // The owner, 2026-12-26, on the preview with the step out: "walking into a mossweave jumps and jitters 5 or 6 times
  // rapidly until it finally accepts you for the turn". The wall took you, the walk was pushed at the ground for a
  // moment as the view came round, the step out stood you up, and the wall took you again: over and over.
  it('walked into from the ground, the wall takes you once: pushed at the ground at its foot before you have climbed, it keeps you', () => {
    h.block = wall()
    walkFacing.valid = true
    push('x+')
    mossCaughtFrame()
    expect([caught(), up(), h.played]).toEqual([true, [-1, 0, 0], ['mossCatch']])
    // The facing the walk went by was read in the old view: it is not gone by until read again.
    expect(walkFacing.valid).toBe(false)
    // The speed you came with carries on up the wall: into the wall (+x) becomes the way that was up (+y).
    expect(h.carried).toEqual([[{ axis: 'x', dir: 1 }, { axis: 'y', dir: 1 }]])
    // Frame after frame at its foot, the walk pushed at the ground and at the wall by turns, as the view comes round.
    for (let i = 0; i < 12; i++) {
      h.now += 16
      h.held.clear()
      push(i % 2 ? 'x+' : 'y-')
      mossCaughtFrame()
      expect([caught(), up()]).toEqual([true, [-1, 0, 0]])
    }
    expect(h.played).toEqual(['mossCatch'])
  })

  it('nor after climbing: only walking down to the ground steps you out, and coming up from it again does not', () => {
    h.block = wall()
    onWall()
    h.played.length = 0
    h.at = [3, 11, 5]
    mossCaughtFrame()
    h.at = [3, 12, 5]
    mossCaughtFrame()
    // Still going up: a push the way of the ground (the view half round) is nothing.
    push('y-')
    mossCaughtFrame()
    expect([caught(), h.played]).toEqual([true, []])
  })

  // The owner, 2026-12-26 (the rule sheet, rows 3, 4 and 6): "behavior is different when there is another floor below
  // versus not". The Mossweave decides: an edge takes you over, whatever lies past it.
  it('row 4: a Mossweave platform one block high on rock: off its edge you go over onto its side, and the rock at its foot steps you out, upright', () => {
    h.block = (x, y) => (y === 8 ? ROCK : y === 9 && x <= 3 ? MOSS : 0)
    mossCaughtFrame()
    // The walk's own step would settle one lower onto the rock (floored): over the edge all the same.
    const over = ask([4, 9, 5], true)
    expect(typeof over).toBe('function')
    h.at = [4, 9, 5]
    ;(over as () => void)()
    mossCaughtFrame()
    expect([caught(), up(), h.down]).toEqual([true, [1, 0, 0], { axis: 'x', dir: -1 }])
    // Walked on, the way that was down: the rock at the foot holds the walk, and you step out onto it.
    h.now += 600
    push('y-')
    mossCaughtFrame()
    expect(up()).toEqual([0, 1, 0])
  })

  it('row 4: the same with the rock two lower, from an upright top and from a wall: over the edge', () => {
    h.block = (x, y) => (y === 7 ? ROCK : y === 9 && x <= 3 ? MOSS : 0)
    mossCaughtFrame()
    expect(typeof ask([4, 8, 5], true)).toBe('function')
    // Three or more lower, the walk's step is not settled: over the edge, as it always was.
    h.block = (x, y) => (y === 5 ? ROCK : y === 9 && x <= 3 ? MOSS : 0)
    expect(typeof ask([4, 10, 5], false)).toBe('function')
  })

  it('row 6: Mossweave two blocks lower is reached over the edge, not by dropping', () => {
    h.block = (x, y) => (y === 9 && x <= 3 ? MOSS : y === 7 && x >= 4 ? MOSS : 0)
    mossCaughtFrame()
    expect(typeof ask([4, 8, 5], true)).toBe('function')
  })

  it('row 3: up a wall one block thick with taller rock right behind it: over onto its one-wide top, still caught', () => {
    // The wall at x 4 is one thick and ends at y 12; rock stands behind it at x 5, up to y 14.
    h.block = wall((x, y) => (x === 5 && y >= 10 && y <= 14 ? ROCK : null))
    onWall()
    h.at = [3, 12, 5]
    mossCaughtFrame()
    // The walk's own step up would settle onto the rock's face behind the top (floored): over the edge all the same.
    const over = ask([4, 13, 5], true)
    expect(typeof over).toBe('function')
    h.at = [4, 13, 5]
    ;(over as () => void)()
    mossCaughtFrame()
    expect([caught(), up()]).toEqual([true, [0, 1, 0]])
  })

  it('row 21: a lone floating block, two edges met with no frame between them (a slow frame): the second takes you over too, never a fall', () => {
    // One block of Mossweave at 3,13,5, high over the rock floor; you hang under it, caught on its underside.
    h.block = (x, y, z) => (y === 9 ? ROCK : x === 3 && y === 13 && z === 5 ? MOSS : 0)
    h.at = [3, 12, 5]
    h.down = { axis: 'y', dir: 1 }
    h.cs.view = viewWithUp(h.cs.view as never, { axis: 'y', dir: -1 }) as never
    mossCaughtFrame()
    expect([caught(), h.down]).toEqual([true, { axis: 'y', dir: 1 }])
    // Over its edge onto the side at +x...
    const first = ask([4, 12, 5], false)
    expect(typeof first).toBe('function')
    h.at = [4, 13, 5]
    ;(first as () => void)()
    expect(h.down).toEqual({ axis: 'x', dir: -1 })
    // ...and, before any frame has run, on up over the next edge onto its top.
    const second = ask([4, 14, 5], false)
    expect(typeof second).toBe('function')
    h.at = [3, 14, 5]
    ;(second as () => void)()
    expect(h.down).toEqual({ axis: 'y', dir: -1 })
    mossCaughtFrame()
    expect(caught()).toBe(true)
  })

  it('row 16: an edge walked at more than along it takes you over; mostly along it, or coasting, it holds you, on any face', () => {
    h.block = (x, y) => (y <= 9 && y >= 7 && x <= 3 ? MOSS : 0)
    mossCaughtFrame()
    // Upright on the floor, the edge across x. Within 45 degrees of straight at it: over.
    expect(typeof ask([4, 10, 5], false, { x: 1, y: 0, z: 0.9 })).toBe('function')
    expect(typeof ask([4, 10, 5], false, { x: 1, y: 0, z: -1 })).toBe('function')
    // Mostly along it: held, though you are upright.
    expect(ask([4, 10, 5], false, { x: 0.9, y: 0, z: 1 })).toBe('stop')
    // Nothing pushed (a coast): held.
    expect(ask([4, 10, 5], false, { x: 0, y: 0, z: 0 })).toBe('stop')
  })

  it('rows 10 and 11: from other ground a Mossweave face one block high is a step, two blocks high a wall: the step is lifted one block at most there', () => {
    const DOWN = { axis: 'y', dir: -1 } as const
    // Standing on rock at 3,10,5. Ahead (+x): Mossweave one high at z 5, two high at z 6, Mossweave under rock at z 7, rock under Mossweave at z 8.
    h.block = (x, y, z) => (y === 9 ? ROCK : x !== 4 ? 0 : z === 5 ? (y === 10 ? MOSS : 0) : z === 6 ? (y <= 11 ? MOSS : 0) : z === 7 ? (y === 10 ? MOSS : y === 11 ? ROCK : 0) : z === 8 ? (y === 10 ? ROCK : y === 11 ? MOSS : 0) : 0)
    h.under = ROCK
    mossCaughtFrame()
    expect(caught()).toBe(false)
    expect(liftMost(pos([3, 10, 5]), 'x', 1, DOWN)).toBe(2n)
    expect(liftMost(pos([3, 10, 6]), 'x', 1, DOWN)).toBe(1n)
    // Only a face of Mossweave two high: with another block over or under it, the walk's own stair.
    expect(liftMost(pos([3, 10, 7]), 'x', 1, DOWN)).toBe(2n)
    expect(liftMost(pos([3, 10, 8]), 'x', 1, DOWN)).toBe(2n)
    // The other way there is nothing: the walk's own.
    expect(liftMost(pos([3, 10, 6]), 'x', -1, DOWN)).toBe(2n)
    // Only where Mossweave can take you: GRAVITY off, or walls and ceilings off, the walk's own stair.
    h.walk.gravity = false
    mossCaughtFrame()
    expect(liftMost(pos([3, 10, 6]), 'x', 1, DOWN)).toBe(2n)
    h.walk.gravity = true
    mossCaughtFrame()
    expect(liftMost(pos([3, 10, 6]), 'x', 1, DOWN)).toBe(1n)
    setMossWallsForTest(false)
    expect(liftMost(pos([3, 10, 6]), 'x', 1, DOWN)).toBe(2n)
  })

  it('row 11: held by a Mossweave face two blocks high, it takes you as any Mossweave wall does', () => {
    h.block = (x, y) => (y === 9 ? ROCK : x === 4 && y >= 10 && y <= 11 ? MOSS : 0)
    push('x+')
    mossCaughtFrame()
    expect([caught(), up(), h.down]).toEqual([true, [-1, 0, 0], { axis: 'x', dir: 1 }])
  })

  it('rows 12 and 15: a Mossweave face three high that holds the walk takes you, whichever way you face it (walked into or strafed into)', () => {
    // The walk is held the way of the wall; how you face is no part of it.
    h.block = (_x, y, z) => (y === 9 ? ROCK : z === 6 && y >= 10 && y <= 12 ? MOSS : 0)
    push('z+')
    mossCaughtFrame()
    expect([caught(), up(), h.down]).toEqual([true, [0, 0, -1], { axis: 'z', dir: 1 }])
  })

  it('let go by hand on an upright floor, its edge is walked off freely', () => {
    h.block = (x, y) => (y <= 9 && y >= 7 && x <= 3 ? MOSS : 0)
    mossCaughtFrame()
    expect(mossLetGo()).toBe(true)
    mossCaughtFrame()
    expect(caught()).toBe(false)
    expect(ask([4, 10, 5], false)).toBe('go')
  })

  it('an outer edge, wall to top: walked up over the top edge you roll onto the top face, upright, still caught', () => {
    h.block = wall()
    h.at = [3, 12, 5]
    onWall()
    const over = ask([3, 13, 5], false)
    expect(typeof over).toBe('function')
    // The walk has put you one on and one down (store/useWalk.ts fluidCross), then calls it.
    h.at = [4, 13, 5]
    ;(over as () => void)()
    expect([up(), h.down]).toEqual([[0, 1, 0], { axis: 'y', dir: -1 }])
    mossCaughtFrame()
    expect([caught(), h.played]).toEqual([true, []])
    // Upright on the top, its far edge rolls you over too, onto the wall's other side.
    expect(typeof ask([5, 13, 5], false)).toBe('function')
  })

  it('an outer edge, wall to wall round its end: you roll onto the end face, still caught, and let go you come upright', () => {
    h.block = wall()
    h.at = [3, 10, 7]
    onWall()
    const over = ask([3, 10, 8], false)
    expect(typeof over).toBe('function')
    h.at = [4, 10, 8]
    ;(over as () => void)()
    expect([up(), h.down]).toEqual([[0, 0, 1], { axis: 'z', dir: -1 }])
    mossCaughtFrame()
    expect([caught(), h.played]).toEqual([true, []])
    // Still a wall: its own edges roll too, and a tap on CAUGHT brings you upright.
    expect(typeof ask([5, 10, 8], false)).toBe('function')
    expect(mossLetGo()).toBe(true)
    mossCaughtFrame()
    expect([caught(), up()]).toEqual([false, [0, 1, 0]])
  })

  it('where the Mossweave ends and the wall carries on in another material you stop, still caught, and only a tap on CAUGHT lets go', () => {
    h.block = wall((x, y, z) => (x === 4 && y >= 10 && z === 8 ? ROCK : null))
    h.at = [3, 10, 7]
    onWall()
    const view = h.cs.view
    expect(ask([3, 10, 8], true)).toBe('stop')
    mossCaughtFrame()
    expect([caught(), h.cs.view === view, h.played]).toEqual([true, true, []])
    // Along the Mossweave the step is the walk's own.
    expect(ask([3, 10, 6], true)).toBe('go')
    expect(mossLetGo()).toBe(true)
    mossCaughtFrame()
    expect([caught(), up(), h.played]).toEqual([false, [0, 1, 0], ['mossLetGo']])
  })

  it('stopped at the end, the second jump lets go too', () => {
    h.block = wall((x, y, z) => (x === 4 && y >= 10 && z === 8 ? ROCK : null))
    h.at = [3, 10, 7]
    onWall()
    expect(ask([3, 10, 8], true)).toBe('stop')
    const jump = { v0: 25.8, doubled: false }
    h.fall = jump
    mossCaughtFrame()
    expect(caught()).toBe(true)
    jump.doubled = true
    mossCaughtFrame()
    expect(caught()).toBe(false)
  })

  it('asks nothing of a step when nothing has you, in the air, or with walls and ceilings off', () => {
    h.block = wall()
    h.at = [3, 12, 5]
    expect(ask([3, 13, 5], false)).toBe('go')
    onWall()
    h.fall = { v0: 25.8, doubled: false }
    expect(ask([3, 13, 5], false)).toBe('go')
    h.fall = null
    setMossWallsForTest(false)
    expect(ask([3, 13, 5], false)).toBe('go')
  })
})

// Fluid WALK's smooth position is up to three quarters of a block from its gibson's middle after a diagonal step: the body
// is then still in the block beside the gibson's (store/bodyCell.ts). Read by the gibson alone, a wall's end took you while
// you stood in front of the rock beside it (probe of 2026-12-26, scripts/mossweave-body-cell-probe.mjs). Each of these
// fails if its reader goes back to the gibson alone.
describe('the block your body is at, not the gibson beside it (store/bodyCell.ts)', () => {
  const up = (): number[] => { const u = viewAxes(h.cs.view as never).up; return [u.axis === 'x' ? u.dir : 0, u.axis === 'y' ? u.dir : 0, u.axis === 'z' ? u.dir : 0] }
  const MOSS = 71, ROCK = 1
  const push = (k: string): void => { h.held.set(k, { limit: 0, at: h.now, edge: false }) }
  const pos = (c: number[]) => ({ x: BigInt(c[0]), y: BigInt(c[1]), z: BigInt(c[2]) })
  /** The walk's gibson is at `at`, and its smooth position `frac` steps from the middle of it. */
  const walked = (at: number[], frac: Partial<{ x: number; y: number; z: number }>): void => { h.at = at; h.head = pos(at); h.anchor = pos(at); h.frac = { x: 0, y: 0, z: 0, ...frac } }
  /** A floor at y 9: `floor` says what each block of it is. Air over it, but for `more`. */
  const land = (floor: (x: number, z: number) => number, more: (x: number, y: number, z: number) => number | null = () => null) => (x: number, y: number, z: number): number => more(x, y, z) ?? (y === 9 ? floor(x, z) : 0)

  it('under your feet: Mossweave under the body has you though the gibson is over rock, and Mossweave under the gibson alone does not', () => {
    // The gibson is at x 3, the body still at x 2.
    h.block = land((x) => (x === 2 ? MOSS : ROCK))
    walked([3, 10, 5], { x: -0.7 })
    mossCaughtFrame()
    expect(caught()).toBe(true)
    expect(h.asked).toContainEqual([2, 9, 5])
    resetMossCaught()
    h.block = land((x) => (x === 3 ? MOSS : ROCK))
    walked([3, 10, 5], { x: -0.7 })
    mossCaughtFrame()
    expect(caught()).toBe(false)
    // Walked the last quarter: the body is in the gibson's block, and it has you.
    walked([3, 10, 5], { x: -0.4 })
    mossCaughtFrame()
    expect(caught()).toBe(true)
  })

  it('a wall walked into: Mossweave in front of the gibson alone does not take you while your body is in front of the rock beside it', () => {
    setMossWallsForTest(true)
    // A wall at z 6: Mossweave at x 3, rock at x 2.
    h.block = land(() => ROCK, (x, y, z) => (z === 6 && y >= 10 && y <= 12 ? (x === 3 ? MOSS : ROCK) : null))
    walked([3, 10, 5], { x: -0.7, z: 0.3 })
    push('z+')
    mossCaughtFrame()
    expect([caught(), up()]).toEqual([false, [0, 1, 0]])
    // The body has come in front of the Mossweave on the next frame, the hold still fresh: it takes you.
    walked([3, 10, 5], { x: -0.4, z: 0.3 })
    mossCaughtFrame()
    expect([caught(), up(), h.down]).toEqual([true, [0, 0, -1], { axis: 'z', dir: 1 }])
  })

  // The edge rule and the two-high wall are asked of the walk's gibson (store/useWalk.ts fluidCross, store/walkStep.ts
  // liftMost); what has you is asked of the block your body is at. At a Mossweave edge the two must not disagree.
  describe('at a Mossweave edge, the body\'s block and the walk\'s gibson agree', () => {
    const DOWN = { axis: 'y', dir: -1 } as const
    /** The walk asks of a step from its gibson to `to`, pushed along +x. Over an edge, the turn to make there. */
    const ask = (to: number[], floored: boolean, wish = { x: 1, y: 0, z: 0 }) => {
      Object.assign(h.wish, wish)
      const r = h.hook!(pos(h.at), pos(to), h.down, floored, { axis: 'x', dir: 1 })
      return typeof r === 'object' ? r.turn : r
    }
    /** The smooth position after a step over an edge along +x, as the walk rewrites it (lib/materials/mossCorner.ts rollOver). */
    const rolled = (frac: { x: number; y: number; z: number }): { x: number; y: number; z: number } => {
      const f = { ...frac }
      rollOver(f, { x: 0, y: 0, z: 0 }, { x: 4, y: 0, z: 0 }, { axis: 'x', dir: 1 }, DOWN)
      return f
    }
    beforeEach(() => { setMossWallsForTest(true) })

    it('leaned out as far as a held edge lets you, your block is still the gibson\'s: it has you, the edge takes you over, and it has you on the side', () => {
      // A Mossweave slab three thick that ends at x 3, rock ground two lower.
      h.block = (x, y) => (y <= 9 && y >= 7 && x <= 3 ? MOSS : y === 6 ? ROCK : 0)
      // The furthest the walk lets the body out over an edge that holds it: under half a block.
      walked([3, 10, 5], { x: FLUID_EDGE_REACH })
      mossCaughtFrame()
      expect(caught()).toBe(true)
      const over = ask([4, 10, 5], false)
      expect(typeof over).toBe('function')
      // Over: one along and one down, the smooth position at the edge you came over.
      const f = rolled({ x: 0.5, y: 0, z: 0 })
      expect(Math.abs(f.y)).toBeLessThan(0.5)
      walked([4, 9, 5], f)
      ;(over as () => void)()
      mossCaughtFrame()
      expect([caught(), h.down]).toEqual([true, { axis: 'x', dir: -1 }])
      // What it read under you on the side is the block you came round.
      expect(h.asked).toContainEqual([3, 9, 5])
    })

    it('over an edge straight after a slanted step, your body still most of a block back beside the gibson: on the side it is over the Mossweave it came from, and it has you', () => {
      // The slab is wide along z. The gibson has stepped to z 5; the body is still at z 4.
      h.block = (x, y) => (y <= 9 && y >= 7 && x <= 3 ? MOSS : y === 6 ? ROCK : 0)
      walked([3, 10, 5], { x: 0.4, z: -0.7 })
      mossCaughtFrame()
      expect(caught()).toBe(true)
      expect(h.asked).toContainEqual([3, 9, 4])
      const over = ask([4, 10, 5], false, { x: 1, y: 0, z: 0.5 })
      expect(typeof over).toBe('function')
      walked([4, 9, 5], rolled({ x: 0.5, y: 0, z: -0.7 }))
      ;(over as () => void)()
      h.asked.length = 0
      mossCaughtFrame()
      expect([caught(), h.down]).toEqual([true, { axis: 'x', dir: -1 }])
      expect(h.asked).toContainEqual([3, 9, 4])
    })

    it('the same at the slab\'s corner, the body back over rock: Mossweave did not have you, so the walk\'s step is its own and nothing turns', () => {
      // Mossweave only from z 5 on; at z 4 the floor is rock. The gibson is on the Mossweave, the body still over the rock.
      h.block = (x, y, z) => (y <= 9 && y >= 7 && x <= 3 ? (z >= 5 ? MOSS : ROCK) : y === 6 ? ROCK : 0)
      walked([3, 10, 5], { x: 0.4, z: -0.7 })
      mossCaughtFrame()
      expect(caught()).toBe(false)
      expect(ask([4, 10, 5], false)).toBe('go')
      // The body arrives on the Mossweave: it has you, and now the edge takes you over.
      walked([3, 10, 5], { x: 0.4, z: -0.4 })
      mossCaughtFrame()
      expect(caught()).toBe(true)
      expect(typeof ask([4, 10, 5], false)).toBe('function')
    })

    it('a face two blocks high at a wall\'s end: the walk is held by it at once, and it takes you only when your body is in front of it', () => {
      // A wall two high at x 4: Mossweave at z 5, rock at z 4. Rock ground.
      h.block = land(() => ROCK, (x, y, z) => (x === 4 && y >= 10 && y <= 11 ? (z === 5 ? MOSS : ROCK) : null))
      // The gibson is in front of the Mossweave, the body still in front of the rock beside it.
      walked([3, 10, 5], { x: 0.3, z: -0.7 })
      mossCaughtFrame()
      // The walk's stair does not climb it from the gibson: a wall, to be held by.
      expect(liftMost(pos([3, 10, 5]), 'x', 1, DOWN)).toBe(1n)
      push('x+')
      mossCaughtFrame()
      expect([caught(), up()]).toEqual([false, [0, 1, 0]])
      // The body has come in front of the Mossweave, the hold still fresh: it takes you.
      walked([3, 10, 5], { x: 0.3, z: -0.4 })
      mossCaughtFrame()
      expect([caught(), up(), h.down]).toEqual([true, [-1, 0, 0], { axis: 'x', dir: 1 }])
    })
  })

  // The push remembered (store/mossCaught.ts `beside`). The walk makes its hold when the gibson meets the wall and asks
  // again only every second; the gibson does not change when the body comes in front of the Mossweave. So the one hold
  // is remembered while that push is still on, and forgotten the frame anything about it changes.
  describe('one push, remembered while it is still on', () => {
    /** A wall at z 6: Mossweave at x 3, rock at x 2. You face it (+z), pushing forward. */
    const scene = land(() => ROCK, (x, y, z) => (z === 6 && y >= 10 && y <= 12 ? (x === 3 ? MOSS : ROCK) : null))
    const was = { valid: false, forward: { x: 0, y: 0, z: -1 }, right: { x: 1, y: 0, z: 0 } }
    const face = (x: number, z: number): void => { walkFacing.valid = true; walkFacing.forward = { x, y: 0, z }; walkFacing.right = { x: z, y: 0, z: -x } }
    beforeEach(() => {
      Object.assign(was, { valid: walkFacing.valid, forward: { ...walkFacing.forward }, right: { ...walkFacing.right } })
      setMossWallsForTest(true)
      h.block = scene
      face(0, 1)
      h.push = { fwd: 1, strafe: 0 }
    })
    afterEach(() => { walkFacing.valid = was.valid; walkFacing.forward = { ...was.forward }; walkFacing.right = { ...was.right } })
    /** The gibson meets the wall, the body still in front of the rock beside its Mossweave: held, and nothing takes you. */
    const met = (): void => {
      walked([3, 10, 5], { x: -0.7, z: 0.3 })
      h.held.set('z+', { limit: 0.3, at: h.now, edge: false })
      mossCaughtFrame()
      expect(caught()).toBe(false)
    }
    /** Most of a second on (the hold is no longer fresh: PUSH_FRESH_MS), the body comes in front of the Mossweave, still against the wall. */
    const arrives = (): void => {
      h.now += 800
      walked([3, 10, 5], { x: -0.45, z: 0.3 })
      mossCaughtFrame()
    }
    const taken = (): unknown[] => [caught(), up(), h.down]
    const TAKEN = [true, [0, 0, -1], { axis: 'z', dir: 1 }]
    const FREE = [false, [0, 1, 0], { axis: 'y', dir: -1 }]

    it('it takes you the frame your body comes in front of the Mossweave, with no second push asked for (without the memory: a second late)', () => {
      met()
      // Still beside it, the hold no longer fresh: nothing yet.
      h.now += 600
      walked([3, 10, 5], { x: -0.55, z: 0.3 })
      mossCaughtFrame()
      expect(caught()).toBe(false)
      h.now += 200
      walked([3, 10, 5], { x: -0.45, z: 0.3 })
      mossCaughtFrame()
      expect(taken()).toEqual(TAKEN)
    })

    it('let go of the keys while you wait: forgotten, though your body coasts in front of it; and pressing again does not bring it back', () => {
      met()
      h.push = { fwd: 0, strafe: 0 }
      arrives()
      expect(taken()).toEqual(FREE)
      h.push = { fwd: 1, strafe: 0 }
      h.now += 16
      mossCaughtFrame()
      expect(taken()).toEqual(FREE)
    })

    it('let go for one frame while still beside it: forgotten for good', () => {
      met()
      h.now += 100
      h.push = { fwd: 0, strafe: 0 }
      mossCaughtFrame()
      h.push = { fwd: 1, strafe: 0 }
      arrives()
      expect(taken()).toEqual(FREE)
    })

    it('never without a push: met while coasting, nothing is remembered, however you push after', () => {
      h.push = { fwd: 0, strafe: 0 }
      met()
      h.push = { fwd: 1, strafe: 0 }
      arrives()
      expect(taken()).toEqual(FREE)
    })

    it('turned away, to walk along the wall or back from it: forgotten, and turning back does not bring it back', () => {
      for (const [x, z] of [[1, 0], [0, -1]]) {
        resetMossCaught()
        h.held.clear()
        face(0, 1)
        met()
        h.now += 100
        face(x, z)
        mossCaughtFrame()
        face(0, 1)
        arrives()
        expect(taken()).toEqual(FREE)
      }
    })

    it('a strafe into the wall is a push into it: the keys and the way you face, together', () => {
      // Facing along the wall (+x), the wall on your left: strafing left pushes into it.
      face(1, 0)
      h.push = { fwd: 0, strafe: -1 }
      met()
      arrives()
      expect(taken()).toEqual(TAKEN)
    })

    it('with no facing to go by (the view is turning) it is not a push', () => {
      met()
      walkFacing.valid = false
      arrives()
      expect(taken()).toEqual(FREE)
    })

    it('a jump: forgotten, though your body comes in front of the Mossweave in the air or after you land', () => {
      met()
      // In the air on the very frame the body arrives.
      h.fall = { v0: 5, doubled: false }
      arrives()
      expect(caught()).toBe(false)
      h.fall = null
      h.now += 16
      mossCaughtFrame()
      expect(taken()).toEqual(FREE)
    })

    it('a step off the ground: forgotten the same way', () => {
      met()
      h.walk.falling = true
      h.now += 100
      mossCaughtFrame()
      h.walk.falling = false
      arrives()
      expect(taken()).toEqual(FREE)
    })

    it('nothing is remembered from the air: met in a jump beside its Mossweave, landed and arrived, it asks for a fresh push', () => {
      h.fall = { v0: 5, doubled: false }
      met()
      h.fall = null
      arrives()
      expect(taken()).toEqual(FREE)
    })

    it('the gibson changes: forgotten, though the same hold were still there and your body in front of the Mossweave', () => {
      met()
      // The gibson is the next one along, the body now in the block in front of the Mossweave. (The walk drops its holds
      // when the gibson changes; were one left, it is still not the push that was remembered.)
      h.now += 800
      walked([4, 10, 5], { x: -0.7, z: 0.3 })
      mossCaughtFrame()
      expect(taken()).toEqual(FREE)
    })

    it('a new gibson beside the same wall is not late: the walk holds it afresh there, and that push takes you at once', () => {
      // Body and gibson both in front of the rock, pushing: held, nothing.
      walked([2, 10, 5], { x: 0.4, z: 0.3 })
      h.held.set('z+', { limit: 0.3, at: h.now, edge: false })
      mossCaughtFrame()
      expect(caught()).toBe(false)
      // Slid along the wall into the next gibson, in front of the Mossweave: the walk drops its holds and makes this one.
      h.now += 800
      h.held.clear()
      h.held.set('z+', { limit: 0.3, at: h.now, edge: false })
      walked([3, 10, 5], { x: -0.4, z: 0.3 })
      mossCaughtFrame()
      expect(taken()).toEqual(TAKEN)
    })

    it('the view turned (down is another way): forgotten', () => {
      met()
      h.now += 100
      h.down = { axis: 'x', dir: 1 }
      mossCaughtFrame()
      h.down = { axis: 'y', dir: -1 }
      arrives()
      expect(taken()).toEqual(FREE)
    })

    it('a frame that does not ask (out of WALK for a moment): forgotten', () => {
      met()
      h.now += 100
      h.cs.walking = false
      mossCaughtFrame()
      h.cs.walking = true
      arrives()
      expect(taken()).toEqual(FREE)
    })

    it('stepped back from the face: a wall you stand beside, though you push toward it', () => {
      met()
      h.now += 800
      walked([3, 10, 5], { x: -0.45, z: 0.1 })
      mossCaughtFrame()
      expect(taken()).toEqual(FREE)
    })

    it('only that hold: one made at another time, or another face held since the same time, is not it', () => {
      met()
      const at = h.now
      h.held.clear()
      h.held.set('z+', { limit: 0.3, at: at + 50, edge: false })
      arrives()
      expect(taken()).toEqual(FREE)
      // Another face, held since the very time the remembered one was: Mossweave at x 4, pushed at too.
      resetMossCaught()
      h.held.clear()
      h.block = land(() => ROCK, (x, y, z) => (y >= 10 && y <= 12 ? (z === 6 ? (x === 3 ? MOSS : ROCK) : x === 4 && z === 5 ? MOSS : null) : null))
      face(Math.SQRT1_2, Math.SQRT1_2)
      met()
      const t = h.now
      h.held.clear()
      h.held.set('x+', { limit: -1, at: t, edge: false })
      arrives()
      expect(taken()).toEqual(FREE)
    })

    it('a hold that was never met beside its Mossweave still has to be fresh, as ever', () => {
      h.held.set('z+', { limit: 0.3, at: h.now - 600, edge: false })
      walked([3, 10, 5], { x: -0.4, z: 0.3 })
      mossCaughtFrame()
      expect(taken()).toEqual(FREE)
    })
  })

  it('a wall walked into: Mossweave in front of your body takes you though the gibson beside you faces rock', () => {
    setMossWallsForTest(true)
    h.block = land(() => ROCK, (x, y, z) => (z === 6 && y >= 10 && y <= 12 ? (x === 2 ? MOSS : ROCK) : null))
    walked([3, 10, 5], { x: -0.7, z: 0.3 })
    push('z+')
    mossCaughtFrame()
    expect([caught(), up(), h.down]).toEqual([true, [0, 0, -1], { axis: 'z', dir: 1 }])
  })

  it('a corner cut on a diagonal: the block beside the gibson is filled, no body is in it, and the gibson is read', () => {
    h.block = land((x) => (x === 3 ? MOSS : ROCK), (x, y, z) => (x === 2 && y === 10 && z === 5 ? ROCK : null))
    walked([3, 10, 5], { x: -0.7 })
    mossCaughtFrame()
    expect(caught()).toBe(true)
  })

  /** A rock floor at y 9 and a Mossweave wall at x 4, from y 10 to 12 and z 3 to 7; `more` is read first. Caught on it, down into it. */
  const wall = (more: (x: number, y: number, z: number) => number | null = () => null) => (x: number, y: number, z: number): number => more(x, y, z) ?? (y === 9 ? ROCK : x === 4 && y >= 10 && y <= 12 && z >= 3 && z <= 7 ? MOSS : 0)
  const onWall = (): void => {
    push('x+')
    mossCaughtFrame()
    h.held.clear()
    expect([caught(), up(), h.down]).toEqual([true, [-1, 0, 0], { axis: 'x', dir: 1 }])
    h.played.length = 0
  }

  it('the ground at a wall\'s foot steps you out when it is under your body, whatever is under the gibson beside it', () => {
    setMossWallsForTest(true)
    // The ground under the gibson's column (z 5) is Mossweave; under the body's (z 4) it is rock.
    h.block = wall((_x, y, z) => (y === 9 && z === 5 ? MOSS : null))
    onWall()
    walked([3, 11, 5], {})
    mossCaughtFrame()
    walked([3, 10, 5], { z: -0.7 })
    mossCaughtFrame()
    expect(caught()).toBe(true)
    push('y-')
    mossCaughtFrame()
    expect([caught(), up(), h.played]).toEqual([false, [0, 1, 0], ['mossLetGo']])
  })

  it('and does not when only the gibson beside you is over it: with no ground under your body the wall keeps you', () => {
    setMossWallsForTest(true)
    // The other way round: rock under the gibson's column, a gap in the ground under the body's.
    h.block = wall((_x, y, z) => (y === 9 && z === 4 ? 0 : null))
    onWall()
    walked([3, 11, 5], {})
    mossCaughtFrame()
    walked([3, 10, 5], { z: -0.7 })
    mossCaughtFrame()
    push('y-')
    mossCaughtFrame()
    expect([caught(), up()]).toEqual([true, [-1, 0, 0]])
  })

  it('how high you are on the wall is your body\'s height: come down a block by the body, the ground under it steps you out', () => {
    setMossWallsForTest(true)
    // A rock ledge at the wall, one under where the body comes down to.
    h.block = wall((x, y, z) => (x === 3 && y === 10 && z === 6 ? ROCK : null))
    onWall()
    walked([3, 12, 5], {})
    mossCaughtFrame()
    // The gibson is still at y 12, a column along; the body is a block lower already.
    walked([3, 12, 6], { y: -0.7 })
    mossCaughtFrame()
    expect(caught()).toBe(true)
    push('y-')
    mossCaughtFrame()
    expect([caught(), up(), h.played]).toEqual([false, [0, 1, 0], ['mossLetGo']])
  })
})
