/**
 * footstepsBodyCell.test.ts - the footfalls ask what is under your body, not under the walk's gibson alone
 * (store/footsteps.ts onMoss, store/bodyCell.ts). After a diagonal step fluid WALK's smooth position is up to three
 * quarters of a block from its gibson's middle, the body still over the block beside it: the soft footfall, the
 * ring where you stand and the slower walk (store/walkFluid.ts reads mossUnderfoot) began before your feet were on
 * the Mossweave (probe of 2026-12-26, scripts/mossweave-body-cell-probe.mjs). Fails if onMoss goes back to the
 * gibson alone. Everything the frame reads is stood in for.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  at: [3, 10, 5],
  head: { x: 3n, y: 10n, z: 5n },
  anchor: { x: 3n, y: 10n, z: 5n } as null | { x: bigint; y: bigint; z: bigint },
  frac: { x: 0, y: 0, z: 0 },
  block: (_x: number, _y: number, _z: number): number => 0,
  played: [] as Array<[string, number | undefined]>,
}))
vi.mock('../../lib/sfx', () => ({ preloadSfx: () => true, sfx: { play: (name: string, strength?: number) => { h.played.push([name, strength]); return true } } }))
vi.mock('../useCyberspace', () => ({ useCyberspace: { getState: () => ({ walking: true, atHead: () => true, scaleExp: 0, cursor: h.head }) } }))
vi.mock('../useWalk', () => ({ useWalk: { getState: () => ({ gravity: true, falling: false, riding: false }) }, fallState: () => null, walkDown: () => ({ axis: 'y', dir: -1 }) }))
vi.mock('../walkFluid', () => ({ fluidState: () => ({ anchor: h.anchor, frac: h.frac, v: { x: 6, y: 0, z: 1 } }), fluidFeetFalling: () => false }))
vi.mock('../wellHold', () => ({ wellHold: { active: false }, wellWalker: { grounded: false, up: [0, 1, 0] } }))
vi.mock('../walkHold', () => ({ levelPushed: () => true }))
vi.mock('../fluidSwitch', () => ({ fluidNudge: { fwd: 0, strafe: 0, until: 0 } }))
vi.mock('../../lib/stallDt', () => ({ walkNow: () => 0 }))
vi.mock('../mossCaught', () => ({ mossCaughtFrame: () => undefined }))
vi.mock('../useTerrain', () => ({
  get terrainSession() { return { world: { blockCs: (x: number, y: number, z: number) => h.block(x, y, z) } } },
  headNow: () => h.head,
  offsetOf: () => [...h.at],
}))

import { MOSS_STEP, footstepFrame, onMoss, resetFootsteps } from '../footsteps'
import { mossUnderfoot, resetMossSteps } from '../../lib/materials/mossSteps'

const MOSS = 71, ROCK = 1
/** A floor at y 9, air over it. */
const floor = (of: (x: number) => number) => (_x: number, y: number): number => (y === 9 ? of(_x) : 0)

beforeEach(() => {
  Object.assign(h, { at: [3, 10, 5], head: { x: 3n, y: 10n, z: 5n }, anchor: { x: 3n, y: 10n, z: 5n }, frac: { x: 0, y: 0, z: 0 }, block: () => 0, played: [] })
  resetFootsteps()
  resetMossSteps()
})

describe('the footfalls ask what is under your body', () => {
  it('rock under the body, Mossweave under the gibson beside it: an ordinary footfall, and no Mossweave underfoot (no slower walk)', () => {
    // The gibson is at x 3, over Mossweave; the body still at x 2, over rock.
    h.block = floor((x) => (x === 3 ? MOSS : ROCK))
    h.frac = { x: -0.7, y: 0, z: 0 }
    expect(onMoss()).toBe(null)
    footstepFrame(1000)
    footstepFrame(1100)
    expect(mossUnderfoot()).toBe(false)
    expect(h.played.length).toBeGreaterThan(0)
    expect(h.played.every(([name, strength]) => name === 'step' && strength === 1)).toBe(true)
  })

  it('Mossweave under the body, rock under the gibson beside it: the soft footfall, Mossweave underfoot, and the print where the foot is', () => {
    h.block = floor((x) => (x === 2 ? MOSS : ROCK))
    h.frac = { x: -0.7, y: 0, z: 0.1 }
    const foot = onMoss()
    // The point is the smooth position's own, on the floor: 0.7 back from the gibson's middle at x 3.5.
    expect(foot?.map((v) => Math.round(v * 1000) / 1000)).toEqual([2.8, 10, 5.6])
    footstepFrame(1000)
    footstepFrame(1100)
    expect(mossUnderfoot()).toBe(true)
    expect(h.played.length).toBeGreaterThan(0)
    expect(h.played.every(([name, strength]) => name === 'step' && strength === MOSS_STEP)).toBe(true)
  })

  it('walked the last quarter, the body is in the gibson\'s block: what is under the gibson', () => {
    h.block = floor((x) => (x === 3 ? MOSS : ROCK))
    h.frac = { x: -0.4, y: 0, z: 0 }
    expect(onMoss()).not.toBe(null)
    h.block = floor((x) => (x === 2 ? MOSS : ROCK))
    expect(onMoss()).toBe(null)
  })
})
