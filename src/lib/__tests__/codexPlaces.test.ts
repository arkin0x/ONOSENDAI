/**
 * codexPlaces.test.ts - a pinned landfall's place, read back from the player's own hyperjumps (lib/codexPlaces.ts):
 * the earliest ride to the height that came down in dataspace; nothing from another key, another height or ideaspace.
 */

import { describe, expect, it } from 'vitest'
import { hyperjumpTemplate, positionHex, type NostrEvent } from '../events'
import { surfacePosition } from '../earthSurface'
import { placesOf } from '../codexPlaces'

const ME = 'a'.repeat(64)
const YOU = 'b'.repeat(64)
const MPLS = positionHex(surfacePosition(44.97, -93.26), 0)
const SYDNEY = positionHex(surfacePosition(-33.86, 151.2), 0)
const IDEA = positionHex(surfacePosition(10, 10), 1)

let n = 0
function ride(to: number, coordHex: string, at: number, pubkey = ME): NostrEvent {
  n += 1
  const t = hyperjumpTemplate({ createdAt: at, genesisId: '1'.repeat(64), previousId: '2'.repeat(64), prevCoordHex: '0'.repeat(64), toCoordHex: coordHex, fromHeight: to - 1, toHeight: to, rootHex: '3'.repeat(64), mp: 'aa', mnHex: '0'.repeat(16) })
  return { ...t, id: String(n).padStart(64, '0'), pubkey, sig: 's' }
}

describe('a pinned landfall\'s place', () => {
  it('the earliest ride to the height that came down in dataspace', () => {
    const events = [ride(873_402, SYDNEY, 300), ride(873_402, MPLS, 200), ride(873_402, IDEA, 100), ride(901_900, IDEA, 50)]
    expect(placesOf(events, ME, [873_402, 901_900])).toEqual({ 873402: MPLS })
  })

  it('nothing from another key, or for a height not asked', () => {
    expect(placesOf([ride(873_402, MPLS, 100, YOU), ride(873_403, SYDNEY, 100)], ME, [873_402])).toEqual({})
  })
})
