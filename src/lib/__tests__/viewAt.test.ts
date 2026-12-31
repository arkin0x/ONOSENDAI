import { describe, expect, it } from 'vitest'
import { xyzToCoord } from 'cyberspace-core'
import { canonicalViewAt, forgetView, namesCity, parseBlock, parseViewAt, rememberView, whyNoBlock, whyNoPlace, type RecentView } from '../viewAt'

describe('parseViewAt', () => {
  it('reads three decimal axis values', () => {
    const v = parseViewAt('19342813102987152433021963, 19342813150131325755198912 19342813074366675019965142', 0)!
    expect(v.position.x).toBe(19342813102987152433021963n)
    expect(v.position.z).toBe(19342813074366675019965142n)
    expect(v.plane).toBe(0)
    expect(v.label).toBe('19342…21963, 19342…98912, 19342…65142')
  })
  it('reads a 64-hex coordinate with its plane', () => {
    const coord = xyzToCoord(5n, 6n, 7n, 1).toString(16).padStart(64, '0')
    const v = parseViewAt(coord, 0)!
    expect(v.position).toEqual({ x: 5n, y: 6n, z: 7n })
    expect(v.plane).toBe(1)
  })
  it('reads a latitude and longitude as a point on Earth, through the canonical mapping, arriving at 2^38', () => {
    // The San Francisco reference triple from cyberspace-cli's own output.
    const sf = parseViewAt('37.7749, -122.4194', 1)
    expect(sf).toEqual({
      position: { x: 19342813090588201868394006n, y: 19342813147212194597068734n, z: 19342813077231844489621127n },
      plane: 0,
      label: '37.7749, -122.4194',
      scaleExp: 38,
    })
    // The plane typed for is ignored: Earth is a dataspace thing.
    expect(parseViewAt('37.7749N 122.4194W', 1)?.position).toEqual(sf?.position)
    // A small pair is a place near the origin of the map, not a refusal.
    expect(parseViewAt('1, 2', 0)?.plane).toBe(0)
    // Three numbers are still axes, so the two shapes never meet.
    expect(parseViewAt('5, 6, 7', 0)?.plane).toBe(0)
    expect(parseViewAt('5, 6, 7', 0)?.scaleExp).toBeUndefined()
  })

  it('refuses anything else', () => {
    // Two numbers used to be nothing; now they are a point on Earth, so what
    // is refused is a pair that is not on Earth, and words that are not a
    // place this parser can read (a name is the panel's to look up).
    expect(parseViewAt('91, 0', 0)).toBeNull()
    expect(parseViewAt('0, 181', 0)).toBeNull()
    expect(parseViewAt('a, b, c', 0)).toBeNull()
    expect(parseViewAt(`${(1n << 85n).toString()}, 0, 0`, 0)).toBeNull()
  })
})

describe('forgetView', () => {
  const a: RecentView = { input: '1, 2, 3', label: '1, 2, 3', plane: 0 }
  const b: RecentView = { input: '4, 5, 6', label: '4, 5, 6', plane: 0 }
  const c: RecentView = { input: '1, 2, 3', label: '1, 2, 3', plane: 1 }

  it('drops the one place and leaves the rest in order', () => {
    expect(forgetView([a, b, c], a)).toEqual([b, c])
    expect(forgetView([a, b, c], b)).toEqual([a, c])
  })

  it('matches on the text and the plane, the way rememberView replaces', () => {
    // The same text read on the other plane is a different place.
    expect(forgetView([a, c], { input: '1, 2, 3', plane: 0 })).toEqual([c])
    expect(forgetView([a, c], { input: '1, 2, 3', plane: 1 })).toEqual([a])
  })

  it('leaves a list that does not hold it alone', () => {
    expect(forgetView([a, b], { input: 'nowhere', plane: 0 })).toEqual([a, b])
    expect(forgetView([], a)).toEqual([])
  })
})

describe('rememberView', () => {
  const at = (input: string, plane: 0 | 1 = 0): { input: string; label: string; plane: 0 | 1 } => ({ input: canonicalViewAt(input), label: input.slice(0, 8), plane })
  it('keeps three, newest first, and collapses a place typed again', () => {
    let list = rememberView([], at('1, 2, 3'))
    list = rememberView(list, at('4 5 6'))
    list = rememberView(list, at('7,8,9'))
    expect(list.map((r) => r.input)).toEqual(['7, 8, 9', '4, 5, 6', '1, 2, 3'])
    list = rememberView(list, at('1,2,3'))
    expect(list.map((r) => r.input)).toEqual(['1, 2, 3', '7, 8, 9', '4, 5, 6'])
    list = rememberView(list, at('10, 11, 12'))
    expect(list).toHaveLength(3)
    expect(list.map((r) => r.input)).toEqual(['10, 11, 12', '1, 2, 3', '7, 8, 9'])
  })
  it('treats a coordinate the same whatever its case', () => {
    const hex = 'AB'.repeat(32)
    expect(canonicalViewAt(hex)).toBe('ab'.repeat(32))
    expect(rememberView([at(hex)], at(hex.toLowerCase()))).toHaveLength(1)
    // The same place in the other plane is another place.
    expect(rememberView([at('1, 2, 3', 0)], at('1, 2, 3', 1))).toHaveLength(2)
  })
})

describe('a block, or the Cyber City, typed', () => {
  it('reads a number, with or without commas, with or without "block"', () => {
    for (const t of ['500000', '500,000', ' block 500000 ', 'BLOCK 500,000', 'block #500000', 'block500000']) expect(parseBlock(t), t).toBe(500_000)
    for (const t of ['5 0 0', '5,00', '-5', '5.5', 'block', 'blockbuster 5', '10 Downing Street', '1,2']) expect(parseBlock(t), t).toBeNull()
  })
  it('knows the city by name, and nowhere longer', () => {
    for (const t of ['Cyber City', 'cyber city', 'THE CYBER CITY', 'cybercity']) expect(namesCity(t), t).toBe(true)
    for (const t of ['Cyber City, Gurugram', 'cyber', 'city']) expect(namesCity(t), t).toBe(false)
  })
  it('says why in a few words', () => {
    expect(whyNoBlock(930_001, 930_000, false, 'syncing')).toBe('The newest block is 930000.')
    expect(whyNoBlock(5, 930_000, false, 'syncing')).toBe('Blocks are still loading.')
    expect(whyNoBlock(5, null, false, 'idle')).toBe('Blocks are still loading.')
    // Never "still loading" once the list has failed, or is in without that block.
    expect(whyNoBlock(5, 930_000, false, 'error')).toBe('Blocks did not load.')
    expect(whyNoBlock(930_001, 930_000, false, 'error')).toBe('Blocks did not load.')
    expect(whyNoBlock(5, 930_000, false, 'ready')).toBe('That block did not load.')
    expect(whyNoBlock(5, 930_000, true, 'error')).toBeNull()
    expect(whyNoPlace('95, 20')).toBe('Latitude goes to 90, longitude to 180.')
    expect(whyNoPlace(`${2n ** 90n}, 1, 1`)).toBe('Past the edge of cyberspace.')
    expect(whyNoPlace('???')).toBe('Not a place, a coordinate or a block.')
  })
})
