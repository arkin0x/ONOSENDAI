/** That no relay has a move is said only when every relay asked has answered to the end (lib/relayLacks.ts). */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const asked = vi.hoisted(() => ({ urls: [] as string[], waited: [] as string[], filter: null as unknown, say: (_url: string): unknown => null }))
vi.mock('../relay', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../relay')>()),
  ...(await import('../../test/offlineRelay')).offlineRelay,
  readRelaySet: () => ['wss://mine.example/', 'wss://mine.example'],
  queryEachSettled: async (urls: string[], filter: unknown, _max: number, _primary: string, waitFor: string[]) => {
    Object.assign(asked, { urls, waited: waitFor, filter })
    return urls.map((url) => ({ url, events: [], ...(asked.say(url) as object) }))
  },
}))
import { normalizeURL } from 'nostr-tools/utils'
import type { NostrEvent } from '../events'
import { movesOnRelays } from '../relayLacks'
import { READ_FALLBACK_RELAY } from '../../store/useRelays'

const pk = 'a'.repeat(64)
const move = { id: 'x1', pubkey: pk } as NostrEvent
const answered = { outcome: 'answered' }
const mine = normalizeURL('wss://mine.example')
beforeEach(() => { asked.say = () => answered })

describe('whether the relays have any of these moves', () => {
  it('every relay is asked for them by id, once, and waited for, the old one that gets a copy of each move too', async () => {
    expect(await movesOnRelays(pk, ['x1', 'x2'])).toEqual([])
    expect(asked.filter).toEqual({ ids: ['x1', 'x2'], authors: [pk] })
    expect(new Set(asked.urls).size).toBe(asked.urls.length)
    expect(asked.urls).toContain(mine)
    expect(asked.urls).toContain(normalizeURL(READ_FALLBACK_RELAY))
    expect(asked.waited).toEqual(asked.urls)
  })
  for (const [how, answer] of [
    ['silent or out of time', { outcome: 'unreachable', reason: 'no answer in time' }],
    ['closing early', { outcome: 'unreachable', reason: 'relay connection closed' }],
    ['refusing', { outcome: 'refused', reason: 'auth-required: the signer has not answered' }],
  ] as const) {
    it(`one relay ${how} leaves no answer`, async () => {
      for (const which of [mine, normalizeURL(READ_FALLBACK_RELAY)]) {
        asked.say = (url) => (url === which ? answer : answered)
        expect(await movesOnRelays(pk, ['x1'])).toBeNull()
      }
    })
  }
  it('one that has it settles it, whoever is silent', async () => {
    asked.say = (url) => (url === mine ? { outcome: 'answered', events: [move] } : { outcome: 'unreachable', reason: 'no answer in time' })
    expect(await movesOnRelays(pk, ['x1'])).toEqual([move])
  })
  it('what nobody asked for, or somebody else signed, is no answer about them', async () => {
    asked.say = () => ({ outcome: 'answered', events: [{ id: 'other', pubkey: pk }, { id: 'x1', pubkey: 'b'.repeat(64) }] })
    expect(await movesOnRelays(pk, ['x1'])).toEqual([])
  })
})
