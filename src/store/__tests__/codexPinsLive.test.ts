/**
 * codexPinsLive.test.ts - where a pin is read from and sent to (store/codexPinsLive.ts): read from the general
 * relays and your relays (a speakeasy among them), each relay's answer kept, so a read that heard only the main relay
 * is told apart; sent to the main relay alone, never a speakeasy; kept in the profile cache, and compared with it.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

const SPEAKEASY = 'wss://relay.onosendai.tech/midwest'
const calls = vi.hoisted(() => ({ asked: [] as string[][], sent: [] as string[][], answers: [] as Array<{ url: string; outcome: string; reason?: string; events: unknown[] }> }))

vi.mock('../../lib/relay', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/relay')>()
  return {
    ...real,
    relaySet: () => [real.CYBERSPACE_RELAY, SPEAKEASY],
    queryEachAt: vi.fn(async (relays: string[]) => { calls.asked.push(relays); return calls.answers }),
    publishMany: vi.fn(async (relays: string[]) => { calls.sent.push(relays); return { ok: true, accepted: relays } }),
  }
})

import { normalizeURL } from 'nostr-tools/utils'
import { CYBERSPACE_RELAY } from '../../lib/relay'
import { GENERAL_RELAYS } from '../../lib/contacts'
import type { NostrEvent } from '../../lib/events'
import { LIVE_PIN_DEPS } from '../codexPinsLive'
import { PIN_WORDS, forgetPins, setPinDeps, togglePin, useCodexPins } from '../codexPins'
import { useProfiles } from '../useProfiles'

const ME = 'c'.repeat(64)
const MAIN = normalizeURL(CYBERSPACE_RELAY)
const k0 = (at: number, id: string): NostrEvent => ({ id, pubkey: ME, kind: 0, created_at: at, tags: [], content: '{"name":"me"}', sig: 's' })

beforeEach(() => { calls.asked.length = 0; calls.sent.length = 0; calls.answers = [] })

describe('the live pin wiring', () => {
  it('sends to the main relay alone: never a speakeasy, never the general relays', async () => {
    await LIVE_PIN_DEPS.publish(k0(2, 'x'))
    expect(calls.sent).toEqual([[CYBERSPACE_RELAY]])
    expect(calls.sent.flat()).not.toContain(SPEAKEASY)
    for (const g of GENERAL_RELAYS) expect(calls.sent.flat()).not.toContain(g)
  })

  it('reads every profile relay and yours, and says whether any but the main relay answered', async () => {
    const newer = k0(20, 'b')
    calls.answers = [
      { url: MAIN, outcome: 'answered', events: [k0(10, 'a')] },
      ...GENERAL_RELAYS.map((u) => ({ url: normalizeURL(u), outcome: 'unreachable', reason: 'connection failed', events: [] })),
    ]
    let r = await LIVE_PIN_DEPS.readProfile(ME)
    expect(calls.asked[0]).toEqual(expect.arrayContaining([MAIN, ...GENERAL_RELAYS.map((u) => normalizeURL(u))]))
    expect(r).toMatchObject({ trouble: false, heard: false })
    expect(r.event?.id).toBe('a')
    calls.answers = [{ url: MAIN, outcome: 'answered', events: [k0(10, 'a')] }, { url: normalizeURL(GENERAL_RELAYS[0]!), outcome: 'answered', events: [newer] }]
    r = await LIVE_PIN_DEPS.readProfile(ME)
    expect(r).toMatchObject({ trouble: false, heard: true })
    expect(r.event?.id).toBe('b')
    calls.answers = [{ url: MAIN, outcome: 'unreachable', reason: 'x', events: [] }, { url: normalizeURL(GENERAL_RELAYS[0]!), outcome: 'answered', events: [newer] }]
    r = await LIVE_PIN_DEPS.readProfile(ME)
    expect(r.trouble).toBe(true)
  })

  it('a kind 0 sent is kept in the profile cache, and the cache is what the read is held against', () => {
    expect(LIVE_PIN_DEPS.cached(ME)).toBeNull()
    LIVE_PIN_DEPS.remember(k0(1_800_000_000, 'f'.repeat(64)))
    expect(useProfiles.getState().profiles[ME]).toMatchObject({ at: 1_800_000_000 })
    expect(LIVE_PIN_DEPS.cached(ME)).toEqual({ at: 1_800_000_000, id: 'f'.repeat(64) })
  })

  it('a speakeasy or a relay you added answering is not a general relay heard: with only those and the main relay, the pin is refused unsigned', async () => {
    calls.answers = [
      { url: MAIN, outcome: 'answered', events: [k0(10, 'a')] },
      { url: normalizeURL(SPEAKEASY), outcome: 'answered', events: [k0(10, 'a')] },
      { url: 'wss://my-own.relay.test/', outcome: 'answered', events: [] },
      ...GENERAL_RELAYS.map((u) => ({ url: normalizeURL(u), outcome: 'unreachable', reason: 'connection failed', events: [] })),
    ]
    const r = await LIVE_PIN_DEPS.readProfile(ME)
    expect(r).toMatchObject({ trouble: false, heard: false })
    const signed: unknown[] = []
    forgetPins()
    setPinDeps({ ...LIVE_PIN_DEPS, self: () => ME, live: () => true, cached: () => null, sign: async (t) => { signed.push(t); return { ...t, id: 'x', pubkey: ME, sig: 's' } } })
    await togglePin('rare:42')
    expect(signed).toHaveLength(0)
    expect(calls.sent).toHaveLength(0)
    expect(useCodexPins.getState().said).toBe(PIN_WORDS.unread)
    setPinDeps(null)
  })
})

