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
  cs: { walking: true, atHead: (): boolean => true },
  fall: null as { v0: number; doubled: boolean } | null,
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
vi.mock('../useCyberspace', () => ({ useCyberspace: { getState: () => h.cs } }))
vi.mock('../useTerrain', () => ({
  get terrainSession() { return h.session ? { world: { blockCs: (x: number, y: number, z: number) => { h.asked.push([x, y, z]); return h.under } } } : null },
  headNow: () => ({}),
  offsetOf: () => [...h.at],
}))
vi.mock('../../lib/ships/drive', () => ({ shipDrive: { get seated() { return h.seated } } }))
vi.mock('../wellHold', () => ({ wellHold: { get active() { return h.well } } }))

import { mossCaughtFrame, mossLetGo, resetMossCaught, useMossCaught } from '../mossCaught'
import { STEP_UP_MAX, stepUpMax } from '../walkStep'
import { downFace, pressDownUnderGravity, pressGravityOff, resetDownPresses } from '../downGravity'

const caught = (): boolean => useMossCaught.getState().caught

beforeEach(() => {
  Object.assign(h.walk, { gravity: true, riding: false, falling: false })
  Object.assign(h, { fall: null, under: 71, session: true, seated: false, well: false, asked: [], at: [3, 10, 5], down: { axis: 'y', dir: -1 } })
  h.cs.walking = true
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
