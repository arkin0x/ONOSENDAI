/**
 * codexPins.test.ts - pinning a CODEX entry to your profile (store/codexPins.ts): your newest kind 0 with one more
 * field, everything else in it kept, signed once and sent to the main relay; refused in LOCAL, with no profile found,
 * when the main relay did not answer, and when the relay did not take it.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { EventTemplate, NostrEvent } from '../../lib/events'
import { PIN_FIELD } from '../../lib/codex'
import { PIN_WORDS, forgetPins, loadPins, setPinDeps, togglePin, useCodexPins, type PinDeps } from '../codexPins'

const ME = 'a'.repeat(64)

function kind0(content: Record<string, unknown>, at = 1_700_000_000): NostrEvent {
  return { id: 'k0', pubkey: ME, kind: 0, created_at: at, tags: [['alt', 'profile']], content: JSON.stringify(content), sig: 's' }
}

interface World { profile: NostrEvent | null; trouble: boolean; live: boolean; signed: EventTemplate[]; sent: NostrEvent[]; take: boolean }

function world(w: Partial<World> = {}): World {
  const s: World = { profile: kind0({ name: 'arkinox', about: 'hi', lud16: 'x@y.z', website: 'https://onosendai.tech' }), trouble: false, live: true, signed: [], sent: [], take: true, ...w }
  const deps: Partial<PinDeps> = {
    self: () => ME,
    live: () => s.live,
    readProfile: async () => ({ event: s.profile, trouble: s.trouble }),
    sign: async (t) => { s.signed.push(t); return { ...t, id: `ev${s.signed.length}`, pubkey: ME, sig: 's' } },
    publish: async (ev) => { s.sent.push(ev); if (!s.take) return { ok: false, reason: 'blocked' }; s.profile = ev; return { ok: true, accepted: ['wss://cyberspace.nostr1.com'] } },
    now: () => 1_800_000_000_000,
  }
  setPinDeps(deps)
  return s
}

beforeEach(() => forgetPins())
afterEach(() => setPinDeps(null))

describe('pinning to your profile', () => {
  it('PIN: your kind 0 again with the pin in its own field, every other field and tag kept, one signature, newer than the last', async () => {
    const w = world()
    await loadPins()
    expect(useCodexPins.getState()).toMatchObject({ owner: ME, pins: [], loaded: true })
    await togglePin('rare:197')
    expect(w.signed).toHaveLength(1)
    const t = w.signed[0]!
    expect(t.kind).toBe(0)
    expect(t.tags).toEqual([['alt', 'profile']])
    expect(t.created_at).toBe(1_800_000_000)
    expect(JSON.parse(t.content)).toEqual({ name: 'arkinox', about: 'hi', lud16: 'x@y.z', website: 'https://onosendai.tech', [PIN_FIELD]: ['rare:197'] })
    expect(w.sent).toHaveLength(1)
    expect(useCodexPins.getState()).toMatchObject({ pins: ['rare:197'], busy: null, said: null })
  })

  it('a second pin joins the first; UNPIN takes one off, and the field goes with the last', async () => {
    const w = world()
    await togglePin('rare:197')
    await togglePin('nebula:red:4')
    expect(JSON.parse(w.signed[1]!.content)[PIN_FIELD]).toEqual(['rare:197', 'nebula:red:4'])
    await togglePin('rare:197')
    expect(JSON.parse(w.signed[2]!.content)[PIN_FIELD]).toEqual(['nebula:red:4'])
    await togglePin('nebula:red:4')
    expect(PIN_FIELD in JSON.parse(w.signed[3]!.content)).toBe(false)
    expect(useCodexPins.getState().pins).toEqual([])
  })

  it('the pins already on the profile are read when the CODEX opens, with no signature', async () => {
    const w = world({ profile: kind0({ name: 'x', [PIN_FIELD]: ['block:500000', 'junk'] }) })
    await loadPins()
    expect(useCodexPins.getState().pins).toEqual(['block:500000'])
    expect(w.signed).toHaveLength(0)
  })

  it('nothing is signed or sent in LOCAL, with no profile found, or when the main relay did not answer', async () => {
    for (const [w, said] of [[{ live: false }, PIN_WORDS.local], [{ profile: null }, PIN_WORDS.noProfile], [{ trouble: true }, PIN_WORDS.unread]] as const) {
      forgetPins()
      const s = world(w)
      await togglePin('rare:197')
      expect(s.signed, said).toHaveLength(0)
      expect(s.sent, said).toHaveLength(0)
      expect(useCodexPins.getState().said).toBe(said)
      expect(useCodexPins.getState().pins).toEqual([])
    }
  })

  it('a relay that does not take it leaves the pins as they were, and says so', async () => {
    const w = world({ take: false })
    await togglePin('rare:197')
    expect(w.sent).toHaveLength(1)
    expect(useCodexPins.getState()).toMatchObject({ pins: [], said: PIN_WORDS.refused, busy: null })
  })

  it('a signer that says no changes nothing', async () => {
    const w = world()
    setPinDeps({ ...{ self: () => ME, live: () => true, readProfile: async () => ({ event: w.profile, trouble: false }), now: () => 0 }, sign: async () => { throw new Error('rejected') } })
    await togglePin('rare:197')
    expect(useCodexPins.getState()).toMatchObject({ pins: [], said: PIN_WORDS.unsigned })
  })
})
