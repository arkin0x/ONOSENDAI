/**
 * sameSecondHead.test.ts - the head and its previous move can share a second
 * (nextCreatedAt allows it), and a relay orders within a second as it likes
 * (review of #1008). What would go wrong silently: a head asked with
 * `limit: 1` comes back as the previous move, a catch-up ends "whole" one
 * short of the head, and the next move is signed on the previous one: a fork.
 *
 * | Path | Covered here | Elsewhere |
 * |---|---|---|
 * | the live watch, (re)subscribing | it asks for HEAD_LIMIT moves, never 1, with and without a `since` | |
 * | the newest live move shown early | by the chain's links, not by second or id | |
 * | a hole filled by another holder | that holder pages the rest (filledBy) | catchUpThrottled.test.ts |
 * | a retry (head asks) | | ownCatchUp.test.ts, catchUpThrottled.test.ts (canonical relay down) |
 */

import { describe, expect, it } from 'vitest'
import type { Filter } from 'nostr-tools/filter'
import { getEventHash } from 'nostr-tools/pure'
import { normalizeURL } from 'nostr-tools/utils'
import { newestOrphan } from '../chainOrphans'
import { filledBy, HEAD_LIMIT } from '../chains'
import { ownWatchDeps, startOwnWatch, stopOwnWatch } from '../ownWatch'
import { hopEvent } from './chainFixtures'

const pk = 'ab'.repeat(32)
const genesis = 'cd'.repeat(32)

/** A move after `prev` in the same second whose id sorts below or above `prev`'s, as asked. */
function sameSecond(prevId: string, at: number, below: boolean): ReturnType<typeof hopEvent> {
  for (let x = 1; ; x++) {
    const e = hopEvent({ pubkey: pk, createdAt: at, genesisId: genesis, previousId: prevId, c: '0'.repeat(64), to: { x: BigInt(x), y: 0n, z: 0n } })
    e.id = getEventHash(e)
    if ((e.id < prevId) === below) return e
  }
}

describe('the newest live move, shown early', () => {
  it('is the one no other move names as its previous, whatever its id within the second', () => {
    const parent = hopEvent({ pubkey: pk, createdAt: 5_000, genesisId: genesis, previousId: 'ee'.repeat(32), c: '0'.repeat(64), to: { x: 1n, y: 0n, z: 0n } })
    parent.id = getEventHash(parent)
    for (const below of [true, false]) {
      const head = sameSecond(parent.id, 5_000, below)
      expect(newestOrphan([parent, head], genesis, 0)?.id).toBe(head.id)
      expect(newestOrphan([head, parent], genesis, 0)?.id).toBe(head.id)
    }
  })
})

describe('the live watch (re)subscribing', () => {
  it('asks each relay for HEAD_LIMIT of its newest moves, never one', () => {
    const asked: Filter[][] = []
    const subscribe = ownWatchDeps.subscribeOne
    const relays = ownWatchDeps.relays
    ownWatchDeps.subscribeOne = ((_url: string, f: Filter | Filter[]) => { asked.push(Array.isArray(f) ? f : [f]); return { close: () => {} } }) as typeof ownWatchDeps.subscribeOne
    ownWatchDeps.relays = () => ['wss://relay.onosendai.tech']
    try {
      startOwnWatch(pk, () => {}, () => {}, () => undefined)
      startOwnWatch(pk, () => {}, () => {}, () => 5_000)
      expect(asked).toHaveLength(2)
      expect(asked[0]).toEqual([{ kinds: [3333], authors: [pk], limit: HEAD_LIMIT }])
      expect(asked[1][0].limit).toBe(HEAD_LIMIT)
      expect(asked[1][1]).toMatchObject({ since: 5_000 })
      expect(HEAD_LIMIT).toBeGreaterThan(1)
    } finally {
      stopOwnWatch()
      ownWatchDeps.subscribeOne = subscribe
      ownWatchDeps.relays = relays
    }
  })
})

describe('the holder that filled a hole', () => {
  it('is the page source for the rest of the attempt, unless the page source sent the move itself', () => {
    const from = normalizeURL('wss://relay.onosendai.tech')
    const holder = normalizeURL('wss://holder.example')
    const ev = hopEvent({ pubkey: pk, createdAt: 1, genesisId: genesis, previousId: genesis, c: '0'.repeat(64), to: { x: 1n, y: 0n, z: 0n } })
    expect(filledBy([{ url: from, outcome: 'answered', events: [] }, { url: holder, outcome: 'answered', events: [ev] }], from)).toBe(holder)
    expect(filledBy([{ url: from, outcome: 'answered', events: [ev] }, { url: holder, outcome: 'answered', events: [ev] }], from)).toBeUndefined()
    expect(filledBy([{ url: from, outcome: 'answered', events: [] }, { url: normalizeURL('wss://cyberspace.nostr1.com'), outcome: 'answered', events: [ev] }], from)).toBeUndefined()
    expect(filledBy([{ url: from, outcome: 'answered', events: [] }], from)).toBeUndefined()
  })
})
