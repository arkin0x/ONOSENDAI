/**
 * heldFollows.test.ts: what this session knows of whom you follow (lib/contacts.ts), which ACTIVATE reads so it never
 * makes a list from nothing over one it could not load (review of #1338). A read nobody answered, or only ONOSENDAI's
 * relay answered (it holds only the lists this app published), is unknown, never "follows nobody". The relays are
 * mocked.
 */

import { describe, expect, it, vi } from 'vitest'
import type { RelayAnswer } from '../relayOutcome'
import type { NostrEvent } from '../events'

const net = vi.hoisted(() => ({ answers: [] as RelayAnswer[], configured: [] as string[] }))
vi.mock('../relay', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../relay')>()),
  relaySet: () => net.configured,
  queryAny: async (_relays: string[], _filter: unknown, _wait?: number, opts: { onAnswers?: (a: RelayAnswer[], whole: boolean) => void } = {}) => {
    opts.onAnswers?.(net.answers, false)
    return net.answers.flatMap((a) => a.events)
  },
}))

import { normalizeURL } from 'nostr-tools/utils'
import { DEFAULT_RELAY } from '../../store/useRelays'
import { followsOf, heldFollows, knowsFollowLists } from '../contacts'

const ONO = normalizeURL(DEFAULT_RELAY)
const DAMUS = 'wss://relay.damus.io/'
const pk = (c: string): string => c.repeat(64)

describe('heldFollows', () => {
  it('no relay answered: unknown, not "follows nobody"', async () => {
    net.answers = [{ url: ONO, outcome: 'unreachable', reason: 'no answer in time', events: [] }, { url: DAMUS, outcome: 'refused', reason: 'auth-required: no', events: [] }]
    expect(await followsOf(pk('1'))).toEqual([])
    expect(heldFollows(pk('1'))).toBeUndefined()
  })

  it('only ONOSENDAI\'s relay answered, with none: unknown', async () => {
    net.answers = [{ url: ONO, outcome: 'answered', events: [] }, { url: DAMUS, outcome: 'unreachable', reason: 'no answer in time', events: [] }]
    await followsOf(pk('2'))
    expect(heldFollows(pk('2'))).toBeUndefined()
  })

  it('a general relay answered with none: follows nobody', async () => {
    net.answers = [{ url: DAMUS, outcome: 'answered', events: [] }]
    await followsOf(pk('3'))
    expect(heldFollows(pk('3'))).toEqual([])
  })

  it('a list came back: its follows', async () => {
    const list = { kind: 3, pubkey: pk('4'), created_at: 5, tags: [['p', pk('a')]], content: '', id: pk('e'), sig: '' } as NostrEvent
    net.answers = [{ url: ONO, outcome: 'answered', events: [list] }]
    await followsOf(pk('4'))
    expect(heldFollows(pk('4'))).toEqual([pk('a')])
  })

  it('a configured cyberspace relay, a speakeasy or the old relay answering with none: unknown', async () => {
    const mine = 'wss://my.cyberspace.example/'
    net.configured = [DEFAULT_RELAY, mine]
    net.answers = [
      { url: mine, outcome: 'answered', events: [] },
      { url: `${ONO}midwest`, outcome: 'answered', events: [] },
      { url: 'wss://cyberspace.nostr1.com/', outcome: 'answered', events: [] },
      { url: DAMUS, outcome: 'unreachable', reason: 'no answer in time', events: [] },
    ]
    await followsOf(pk('5'))
    expect(heldFollows(pk('5'))).toBeUndefined()
    net.configured = []
  })
})

describe('knowsFollowLists: the one rule for whose "none" counts (heldFollows and ACTIVATE)', () => {
  it('not ONOSENDAI\'s relay, its speakeasies, the old cyberspace relay or a configured relay; any other relay', () => {
    const configured = [DEFAULT_RELAY, 'wss://my.cyberspace.example']
    expect(knowsFollowLists(DEFAULT_RELAY, configured)).toBe(false)
    expect(knowsFollowLists(`${DEFAULT_RELAY}/midwest`, configured)).toBe(false)
    expect(knowsFollowLists('wss://cyberspace.nostr1.com', configured)).toBe(false)
    expect(knowsFollowLists('wss://my.cyberspace.example/', configured)).toBe(false)
    expect(knowsFollowLists('wss://relay.damus.io', configured)).toBe(true)
    expect(knowsFollowLists('wss://write.example:443', configured)).toBe(true)
  })
})
