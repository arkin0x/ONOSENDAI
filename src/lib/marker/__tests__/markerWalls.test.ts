/**
 * markerWalls.test.ts - where the Region Marker's walls stand and what they say (lib/marker/markerWalls.ts), and the
 * sign on crossing in: once per crossing into a named room, never on a re-read, again after leaving and coming back.
 */

import { describe, expect, it } from 'vitest'
import { crossedIn, markerFaces, neighboursToRead, roomKey, wallLabels, NEIGHBOUR_NEAR, ROOM_SPAN } from '../markerWalls'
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
