/**
 * markerWalls.test.ts - where the Region Marker's walls stand and what they say (lib/marker/markerWalls.ts), and the
 * sign on crossing in: once per crossing into a named room, never on a re-read, again after leaving and coming back.
 */

import { describe, expect, it } from 'vitest'
import { crossedIn, insideTitle, markerFaces, neighboursToRead, roomKey, wallLabels, NEIGHBOUR_NEAR, ROOM_SPAN } from '../markerWalls'
import { easeAngle, faceToward } from '../markerStand'
import { HX_FAR } from '../../hxWall'

const base = { x: 12288n, y: 8192n, z: 28672n }

describe('the faces', () => {
  it('are your room\'s nearer face on each axis, with the room across it', () => {
    const at = { x: base.x + 2n, y: base.y + 2000n, z: base.z + 4090n }
    const [x, y, z] = markerFaces(at)
    expect([x.side, x.line, x.steps]).toEqual([-1, base.x, 3])
    expect(x.next).toEqual({ ...base, x: base.x - ROOM_SPAN })
    expect([z.side, z.line, z.steps]).toEqual([1, base.z + ROOM_SPAN, 6])
    expect(z.next).toEqual({ ...base, z: base.z + ROOM_SPAN })
    expect(y.strength).toBe(0)
    expect(x.strength).toBeGreaterThan(0)
    expect(markerFaces({ ...at, x: base.x + BigInt(4096 - HX_FAR) })[0].strength).toBe(0)
  })
  it('has no room past the edge of cyberspace', () => {
    expect(markerFaces({ x: 3n, y: 3000n, z: 3000n })[0].next).toBeNull()
  })
  it('works out the rooms next door only within 64 gibsons of their face', () => {
    const near = { x: base.x + BigInt(NEIGHBOUR_NEAR) - 1n, y: base.y + 2000n, z: base.z + 2000n }
    expect(neighboursToRead(near).map(roomKey)).toEqual([roomKey({ ...base, x: base.x - ROOM_SPAN })])
    expect(neighboursToRead({ ...near, x: base.x + BigInt(NEIGHBOUR_NEAR) + 1n })).toEqual([])
  })
})

describe('the words', () => {
  it('say NOW LEAVING over yours and NOW ENTERING over the next, in capitals; nothing for no name', () => {
    expect(wallLabels('Quiet Stacks', 'Neon Row')).toEqual([{ head: 'NOW LEAVING', title: 'QUIET STACKS' }, { head: 'NOW ENTERING', title: 'NEON ROW' }])
    expect(wallLabels(null, 'Neon Row')).toEqual([{ head: 'NOW ENTERING', title: 'NEON ROW' }])
    expect(wallLabels(null, null)).toEqual([])
  })
})

describe('the sign on crossing in', () => {
  it('shows once per crossing into a named room', () => {
    const s = crossedIn()
    expect(s.see('a', true)).toBe(true)
    // The same room read again, or its name edited: no sign.
    expect(s.see('a', true)).toBe(false)
    expect(s.see('a', true)).toBe(false)
    // Into an unnamed room, and on into a named one.
    expect(s.see('b', false)).toBe(false)
    expect(s.see('c', true)).toBe(true)
    // Back to the first: a new crossing.
    expect(s.see('a', true)).toBe(true)
    // Left (no room) and back.
    expect(s.see(null, false)).toBe(false)
    expect(s.see('a', true)).toBe(true)
  })
  it('shows once when a room entered unnamed gets its name a moment later', () => {
    const s = crossedIn()
    expect(s.see('a', false)).toBe(false)
    expect(s.see('a', true)).toBe(true)
    expect(s.see('a', true)).toBe(false)
  })
})

describe('the name for the room you stand in', () => {
  const seen = { title: 'Quiet Stacks' }
  it('is the seen Marker\'s only while the read is of the room at your feet', () => {
    expect(insideTitle({ base }, seen, { x: base.x + 5n, y: base.y + 5n, z: base.z + 5n })).toBe('Quiet Stacks')
    // Just over the line, before the new room is read: never the old room's name on the new room's walls.
    expect(insideTitle({ base }, seen, { x: base.x + ROOM_SPAN, y: base.y + 5n, z: base.z + 5n })).toBeNull()
    expect(insideTitle({ base }, seen, { x: base.x - 1n, y: base.y + 5n, z: base.z + 5n })).toBeNull()
    expect(insideTitle(null, seen, base)).toBeNull()
    expect(insideTitle({ base }, null, base)).toBeNull()
  })
})

describe('a placed Marker\'s turn', () => {
  it('puts its carved face toward you, and eases the short way round', () => {
    expect(faceToward(0, 1)).toBe(0)
    expect(faceToward(1, 0)).toBeCloseTo(Math.PI / 2)
    expect(Math.abs(faceToward(0, -1)!)).toBeCloseTo(Math.PI)
    expect(faceToward(0, 0)).toBeNull()
    expect(easeAngle(0, 1, 1)).toBeCloseTo(1)
    expect(easeAngle(0, 1, 0.5)).toBeCloseTo(0.5)
    // From just short of half round one way to just past it: the short way, through PI, not back through 0.
    expect(easeAngle(Math.PI - 0.1, -Math.PI + 0.1, 0.5)).toBeCloseTo(Math.PI)
  })
})
