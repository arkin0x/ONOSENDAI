/**
 * heldFollows.test.ts: what this session knows of whom you follow (lib/contacts.ts), which ACTIVATE reads so it never
 * makes a list from nothing over one it could not load (review of #1338). A read nobody answered, or only ONOSENDAI's
 * relay answered (it holds only the lists this app published), is unknown, never "follows nobody". The relays are
 * mocked.
 */

import { describe, expect, it, vi } from 'vitest'
import type { RelayAnswer } from '../relayOutcome'
import type { NostrEvent } from '../events'

const net = vi.hoisted(() => ({ answers: [] as RelayAnswer[] }))
vi.mock('../relay', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../relay')>()),
  relaySet: () => [],
  queryAny: async (_relays: string[], _filter: unknown, _wait?: number, opts: { onAnswers?: (a: RelayAnswer[], whole: boolean) => void } = {}) => {
    opts.onAnswers?.(net.answers, false)
    return net.answers.flatMap((a) => a.events)
  },
}))

import { normalizeURL } from 'nostr-tools/utils'
import { DEFAULT_RELAY } from '../../store/useRelays'
import { followsOf, heldFollows } from '../contacts'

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
})
