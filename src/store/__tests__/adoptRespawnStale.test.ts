/**
 * adoptRespawnStale.test.ts - a respawn made on another device, adopted here, leaves nothing of the old chain's
 * history or boarding behind (owner, 2026-12-09: "i respawned and caught up on another device. now i cant chat").
 *
 * The phone was looking back along its chain (the CHAIN chip, SHOW THE ROW of a broken chain) when the other device
 * respawned. The catch-up folded the new chain in (adoptChain) and, because the phone was not at its head, kept
 * `exploreIndex`: an index into a chain that is gone. The new chain is a spawn or two long, so the CHAIN chip read
 * full and cyan, as at the head, while atHead() stayed false and CHAT said "Come back to your head to talk". A
 * boarding (`transit`) of the old chain stayed the same way. A view or a spectation is about a place or a person, not
 * the chain, and stays.
 */

import { beforeAll, beforeEach, describe, expect, it } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}

import { ACTION_KIND, spawnTemplate, type NostrEvent } from '../../lib/events'
import { useCyberspace } from '../useCyberspace'
import { placeSpawn } from '../fixtures/placeSpawn'

const S = () => useCyberspace.getState()
const hex = (n: number): string => n.toString(16).padStart(64, '0')

/** A hop that parses: the tags parseAction insists on, and nothing else. */
function hop(id: string, prev: string, genesis: string, createdAt: number, coord: string): NostrEvent {
  return {
    id,
    pubkey: S().identity.pubkey,
    created_at: createdAt,
    kind: ACTION_KIND,
    content: '',
    sig: '0'.repeat(128),
    tags: [
      ['A', 'hop'],
      ['C', coord],
      ['c', S().identity.pubkey],
      ['S', '0-0-0'],
      ['e', genesis, '', 'genesis'],
      ['e', prev, '', 'previous'],
      ['proof', hex(0xbeef)],
    ],
  } as NostrEvent
}

function spawnAt(id: string, createdAt: number): NostrEvent {
  const pubkey = S().identity.pubkey
  return { ...spawnTemplate(pubkey, createdAt), id, pubkey, sig: '0'.repeat(128) } as NostrEvent
}

describe('a respawn from another device adopted here', () => {
  let fresh: Pick<ReturnType<typeof S>, 'events' | 'prevEventId' | 'genesisId' | 'published'>

  beforeAll(async () => {
    await placeSpawn()
    const spawn = S().events[0]
    const events = [spawn]
    for (let i = 1; i <= 4; i++) events.push(hop(hex(i), events[i - 1].id, spawn.id, spawn.created_at + 10 * i, hex(0xa0 + i)))
    fresh = {
      events,
      prevEventId: events[events.length - 1].id,
      genesisId: spawn.id,
      published: Object.fromEntries(events.map((e) => [e.id, 'ok' as const])),
    }
  })

  beforeEach(() => {
    useCyberspace.setState({
      ...fresh, events: [...fresh.events], published: { ...fresh.published },
      forkNotice: null, chainConflict: null, exploreIndex: null, transit: null, focus: null, spectate: null,
    })
    S().actions()
  })

  it('looking back along the old chain: back at the new head, and CHAT can talk', () => {
    S().explore(3)
    expect(S().exploreIndex).toBe(3)
    expect(S().atHead()).toBe(false)
    const respawn = spawnAt(hex(0x60), fresh.events[0].created_at + 1000)
    S().adoptChain([respawn])
    expect(S().genesisId).toBe(respawn.id)
    expect(S().exploreIndex).toBeNull()
    expect(S().atHead()).toBe(true)
    // The view follows to the new head, as it does for one who was at the old one.
    expect(S().anchor).toEqual(S().position)
  })

  it('boarded on the old chain: the boarding goes with it', () => {
    const head = fresh.events[fresh.events.length - 1]
    useCyberspace.setState({ transit: { stage: 'boarded', enterEventId: head.id, enterCoordHex: hex(0xa4) } })
    expect(S().atHead()).toBe(false)
    S().adoptChain([spawnAt(hex(0x61), fresh.events[0].created_at + 1000)])
    expect(S().transit).toBeNull()
    expect(S().atHead()).toBe(true)
  })

  it('a move of the same chain from another device keeps the history you are looking at', () => {
    S().explore(2)
    const head = fresh.events[fresh.events.length - 1]
    S().adoptChain([hop(hex(0x70), head.id, fresh.genesisId, head.created_at + 10, hex(0xcc))])
    expect(S().prevEventId).toBe(hex(0x70))
    expect(S().exploreIndex).toBe(2)
  })

  it('spectating: the history on show is theirs, and stays', () => {
    useCyberspace.setState({
      spectate: { pubkey: 'ab'.repeat(32), npub: 'npub1x', events: [], actions: [], lastActive: null, status: 'live', returnView: S().view.clone(), known: null } as unknown as ReturnType<typeof S>['spectate'],
      exploreIndex: 1,
    })
    S().adoptChain([spawnAt(hex(0x63), fresh.events[0].created_at + 1000)])
    expect(S().exploreIndex).toBe(1)
    expect(S().spectate).not.toBeNull()
  })

  it('a VIEW stays through the respawn: it is about a place, not the chain', () => {
    S().focusOn({ ...S().position }, S().plane, 'VIEW', undefined, true, false, { view: true })
    S().adoptChain([spawnAt(hex(0x62), fresh.events[0].created_at + 1000)])
    expect(S().focus).not.toBeNull()
    expect(S().atHead()).toBe(false)
  })
})
