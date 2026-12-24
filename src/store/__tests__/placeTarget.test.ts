/**
 * placeTarget.test.ts - one HUD target (owner, 2026-12-24: "we cant target a chunk and a coordinate at the same time";
 * "the saved places have an identical target button to the chunk target button").
 *
 * The target is a saved chunk's (store/starredChunks.ts `guide.hud`) or a saved place's (`place`), never both: setting
 * one takes the other off, pressing the lit one clears it, and a place's ends when the place leaves the list or
 * another identity comes on screen, as a chunk's does. The HUD's marker and a ship's mark read it as they read a
 * chunk's (lib/targets.ts chosenKind, lib/ships/look/senses.ts).
 */

import { beforeEach, describe, expect, it } from 'vitest'
import { guideTo, identityChanged, resetStarredChunks, setHudTarget, setPlaceTarget, setWaypoint, useStarredChunks } from '../starredChunks'
import { showPlaces, useStarred } from '../useStarred'
import { placeKey, type StarredPlace } from '../../lib/starred'
import { STARRED_CHUNK_TARGET, STARRED_PLACE_TARGET, PLACE_AWAY, PLACE_HERE, chosenKind, placeReached, targetDistance, type TargetScreen } from '../../lib/targets'
import { aboveOf, nearestTarget, targetWay } from '../../lib/ships/look/senses'
import { SIDE_HOLD, labelLeft } from '../../lib/behindMarker'

const CHUNK = '0:10:20:30', OTHER = '0:11:20:30'
const place = (input: string, nickname?: string): StarredPlace => ({ input, label: input, plane: 0, at: 1, ...(nickname ? { nickname } : {}) })
const A = place('1, 2, 3', 'The well'), B = place('4, 5, 6')
const now = (): { chunk: string | null; place: string | null } => {
  const s = useStarredChunks.getState()
  return { chunk: s.guide?.hud ? s.guide.key : null, place: s.place }
}

beforeEach(() => {
  resetStarredChunks()
  useStarred.setState({ places: [A, B], removed: null })
})

describe('one HUD target: a chunk or a place', () => {
  it('a place takes the target from a chunk, and a chunk takes it from a place', () => {
    setHudTarget(CHUNK, true)
    expect(now()).toEqual({ chunk: CHUNK, place: null })
    setPlaceTarget(placeKey(A), true)
    expect(now()).toEqual({ chunk: null, place: placeKey(A) })
    setHudTarget(OTHER, true)
    expect(now()).toEqual({ chunk: OTHER, place: null })
    setPlaceTarget(placeKey(B), true)
    guideTo(CHUNK)
    expect(now()).toEqual({ chunk: CHUNK, place: null })
  })

  it('another place moves it; pressing the lit one clears it; pressing off on another row changes nothing', () => {
    setPlaceTarget(placeKey(A), true)
    setPlaceTarget(placeKey(B), true)
    expect(now().place).toBe(placeKey(B))
    setPlaceTarget(placeKey(A), false)
    expect(now().place).toBe(placeKey(B))
    setPlaceTarget(placeKey(B), false)
    expect(now()).toEqual({ chunk: null, place: null })
  })

  it('a chunk\'s beacon is its own: a place taken as the target leaves it burning, and only the marker moves', () => {
    setWaypoint(CHUNK, true)
    setHudTarget(CHUNK, true)
    setPlaceTarget(placeKey(A), true)
    expect(useStarredChunks.getState().guide).toEqual({ key: CHUNK, waypoint: true, hud: false })
    expect(now().place).toBe(placeKey(A))
    // The beacon alone never takes a place's target off.
    setWaypoint(OTHER, true)
    expect(now().place).toBe(placeKey(A))
  })

  it('it ends when its place leaves the list, and with the identity, as a chunk\'s does; no more is kept', () => {
    setPlaceTarget(placeKey(A), true)
    useStarred.getState().remove(B)
    expect(now().place).toBe(placeKey(A))
    useStarred.getState().remove(A)
    expect(now().place).toBeNull()
    setPlaceTarget(placeKey(B), true)
    identityChanged()
    expect(now()).toEqual({ chunk: null, place: null })
  })

  it('the marker and a ship\'s mark know a place as they know a chunk', () => {
    expect(chosenKind({ id: STARRED_PLACE_TARGET })).toBe('place')
    expect(chosenKind({ id: STARRED_CHUNK_TARGET })).toBe('chunk')
    const at = (deg: number, distance: bigint, chosen?: TargetScreen['chosen']): TargetScreen => ({ x: 0, y: 0, onScreen: true, behind: false, vx: Math.sin((deg * Math.PI) / 180), vy: 0, vz: -Math.cos((deg * Math.PI) / 180), distance, px: 0, ...(chosen ? { chosen } : {}) })
    // The place comes before a nearer player on the list, as the chunk does.
    expect(nearestTarget({ spot: at(120, 90000n, 'place'), friend: at(-15, 40n, 'player') }, new Map())).toBeCloseTo(120, 4)
  })
})

describe('the distance beside the target: the same length in chunks', () => {
  it('"6.29 nm - 247 chunks": the distance as every marker gives it, then chunk edges, rounded', () => {
    expect(targetDistance(32n)).toMatch(/^[\d.]+ nm - 1 chunk$/)
    expect(targetDistance(47n)).toMatch(/ - 1 chunk$/)
    expect(targetDistance(48n)).toMatch(/ - 2 chunks$/)
    expect(targetDistance(247n * 32n)).toMatch(/^[\d.]+ nm - 247 chunks$/)
    expect(targetDistance(1204n * 32n)).toMatch(/ - 1,204 chunks$/)
    expect(targetDistance(131072n * 32n)).toMatch(/ - 131,072 chunks$/)
  })
  it('the distance alone under one chunk, and past the count that still says something', () => {
    expect(targetDistance(0n)).toBe('0')
    expect(targetDistance(31n)).not.toContain('chunk')
    expect(targetDistance(131073n * 32n)).not.toContain('chunk')
    expect(targetDistance(1n << 70n)).not.toContain('chunk')
    // No em dash, and one plain hyphen between the two units.
    expect(targetDistance(640n)).not.toContain('\u2014')
    expect(targetDistance(640n).split(' - ')).toHaveLength(2)
  })
})

describe('a ship\'s mark says above or below', () => {
  const to = (vx: number, vy: number, vz: number, chosen: TargetScreen['chosen'] = 'chunk'): TargetScreen => {
    const n = Math.hypot(vx, vy, vz)
    return { x: 0, y: 0, onScreen: true, behind: false, vx: vx / n, vy: vy / n, vz: vz / n, distance: 500n, px: 0, chosen }
  }
  it('above the nose is above zero, below it under zero, level with it nothing', () => {
    expect(aboveOf(to(0, 1, -1))).toBeCloseTo(45, 4)
    expect(aboveOf(to(0, -1, -1))).toBeCloseTo(-45, 4)
    expect(aboveOf(to(0.3, 0, -1))).toBeCloseTo(0, 6)
    expect(aboveOf(to(0, 1, 0))).toBeCloseTo(90, 4)
    expect(aboveOf(to(0, -1, 0))).toBeCloseTo(-90, 4)
  })
  it('it is told apart from the turn: to the right and above, behind and below', () => {
    const right = targetWay({ t: to(1, 1, -1) }, new Map())!
    expect(right.turn).toBeCloseTo(45, 4)
    expect(right.above).toBeGreaterThan(30)
    const behind = targetWay({ t: to(0.01, -1, 1) }, new Map())!
    expect(Math.abs(behind.turn)).toBeGreaterThan(170)
    expect(behind.above).toBeLessThan(-40)
    // Dead ahead: no turn and nothing above or below, the mark at rest.
    const ahead = targetWay({ t: to(0, 0, -1) }, new Map())!
    expect(ahead.turn).toBeCloseTo(0, 6)
    expect(ahead.above).toBeCloseTo(0, 6)
  })
  it('nothing chosen, no way at all; and a number that is not one reads as level', () => {
    expect(targetWay({}, new Map())).toBeNull()
    expect(aboveOf({ vx: 0, vy: 0, vz: 0 })).toBe(0)
    expect(aboveOf({ vx: 0, vy: Number.NaN, vz: -1 })).toBe(0)
  })
})

describe('the target\'s name keeps clear: the other side of its circle', () => {
  // A marker's reach as the HUD measures it: the chevron about the point, the name 14px to its right.
  const reach = { left: -10, top: -12, right: 130, bottom: 12 }
  const W = 412
  const box = (left: number, right: number, top = -12, bottom = 12): { left: number; top: number; right: number; bottom: number } => ({ left, top: 200 + top, right, bottom: 200 + bottom })
  it('right of the circle with nothing in the way, as every marker\'s', () => {
    expect(labelLeft(false, 150, 200, reach, [], W)).toBe(false)
    expect(labelLeft(false, 150, 200, reach, [box(300, 400)], W)).toBe(false)
  })
  it('left of it when the right would touch another marker\'s name, or run off the screen\'s side', () => {
    expect(labelLeft(false, 200, 200, reach, [box(300, 400)], W)).toBe(true)
    expect(labelLeft(false, 330, 200, reach, [], W)).toBe(true)
    // Nothing gained by moving onto another marker on the left, or off the left side: it stays.
    expect(labelLeft(false, 200, 200, reach, [box(300, 400), box(80, 150)], W)).toBe(false)
    expect(labelLeft(false, 100, 200, reach, [box(200, 300)], W)).toBe(false)
  })
  it('no flicker: once left it comes back only when the right is clear by a margin', () => {
    // The other marker's name starts 5px past the right side's end: free, but not by SIDE_HOLD.
    const near = [box(200 + reach.right + 5, 400)]
    expect(labelLeft(false, 200, 200, reach, near, W)).toBe(false)
    expect(labelLeft(true, 200, 200, reach, near, W)).toBe(true)
    const clear = [box(200 + reach.right + SIDE_HOLD + 1, 400)]
    expect(labelLeft(true, 200, 200, reach, clear, W)).toBe(false)
    // Left and now blocked there, the right free: back at once.
    expect(labelLeft(true, 200, 200, reach, [...near, box(80, 150)], W)).toBe(false)
  })
})

describe('standing on the targeted place', () => {
  const at = { x: 1000n, y: 2000n, z: 3000n }
  const off = (d: bigint, axis: 'x' | 'y' | 'z' = 'x') => ({ ...at, [axis]: at[axis] + d })
  it('within three gibsons on every axis the marker goes; from four it is back', () => {
    expect(PLACE_HERE).toBe(3n); expect(PLACE_AWAY).toBe(4n)
    expect(placeReached(false, at, at)).toBe(true)
    expect(placeReached(false, off(3n), at)).toBe(true)
    expect(placeReached(false, off(-3n, 'y'), at)).toBe(true)
    expect(placeReached(true, off(4n, 'z'), at)).toBe(false)
    expect(placeReached(true, off(-4000n), at)).toBe(false)
    // The longest axis decides, as it does for the distance told.
    expect(placeReached(false, { x: at.x + 2n, y: at.y - 3n, z: at.z + 1n }, at)).toBe(true)
    expect(placeReached(true, { x: at.x + 2n, y: at.y - 3n, z: at.z + 5n }, at)).toBe(false)
  })
  it('the target itself stays on: nothing in the store changes by arriving', () => {
    setPlaceTarget(placeKey(A), true)
    placeReached(false, at, at)
    expect(now().place).toBe(placeKey(A))
  })
  it('a place gone from the list on another device takes its target with it; the list read again keeps it', () => {
    setPlaceTarget(placeKey(A), true)
    showPlaces([A, B], 'me')
    expect(now().place).toBe(placeKey(A))
    showPlaces([B], 'me')
    expect(now().place).toBe(null)
  })
})
