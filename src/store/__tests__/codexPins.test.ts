/**
 * codexPins.test.ts - pinning a CODEX entry to your profile (store/codexPins.ts): your newest kind 0 with one more
 * field, everything else in it kept (a later version's pins too), signed once, sent to the main relay and kept in
 * this device's profile cache. Nothing is signed in LOCAL, with no profile found, when the main relay or every other
 * relay went unheard, when the copy read is older than the one held, past 12 pins, over the relay's size, when the
 * pins field is there and not a list, or while
 * a pin is on its way; an identity switched mid-sign sends nothing.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { EventTemplate, NostrEvent } from '../../lib/events'
import { MAX_PINS, PIN_FIELD } from '../../lib/codex'
import { KIND0_MAX_BYTES, PIN_WORDS, forgetPins, loadPins, setPinDeps, togglePin, useCodexPins, type PinDeps } from '../codexPins'

const ME = 'a'.repeat(64)
const YOU = 'b'.repeat(64)
const MAIN = 'wss://main-relay.test'

function kind0(content: Record<string, unknown>, at = 1_700_000_000, id = 'k0'): NostrEvent {
  return { id, pubkey: ME, kind: 0, created_at: at, tags: [['alt', 'profile']], content: JSON.stringify(content), sig: 's' }
}

interface World {
  profile: NostrEvent | null; trouble: boolean; heard: boolean; live: boolean; self: string
  cached: { at: number; id?: string } | null; remembered: NostrEvent[]
  signed: EventTemplate[]; sent: NostrEvent[]; take: boolean | string
  /** Held open until let go: a signer still asking. */
  hold: Promise<void> | null
}

function world(w: Partial<World> = {}): World {
  const s: World = { profile: kind0({ name: 'arkinox', about: 'hi', lud16: 'x@y.z', website: 'https://onosendai.tech' }), trouble: false, heard: true, live: true, self: ME, cached: null, remembered: [], signed: [], sent: [], take: true, hold: null, ...w }
  const deps: Partial<PinDeps> = {
    self: () => s.self,
    live: () => s.live,
    readProfile: async () => ({ event: s.profile, trouble: s.trouble, heard: s.heard }),
    cached: () => s.cached,
    remember: (ev) => { s.remembered.push(ev) },
    sign: async (t) => { s.signed.push(t); if (s.hold) await s.hold; return { ...t, id: `ev${s.signed.length}`, pubkey: ME, sig: 's' } },
    publish: async (ev) => {
      s.sent.push(ev)
      if (s.take !== true) return { ok: false, reason: s.take === false ? 'blocked' : s.take }
      s.profile = ev
      return { ok: true, accepted: [MAIN] }
    },
    now: () => 1_800_000_000_000,
  }
  setPinDeps(deps)
  return s
}

beforeEach(() => forgetPins())
afterEach(() => setPinDeps(null))

describe('pinning to your profile', () => {
  it('PIN: your kind 0 again with the pin in its own field, every other field and tag kept, one signature, newer than the last, and kept in the cache', async () => {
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
    expect(w.remembered).toEqual(w.sent)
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

  it('the pins already on the profile are read when the CODEX opens, with no signature; ones this version does not know are not shown', async () => {
    const w = world({ profile: kind0({ name: 'x', [PIN_FIELD]: ['block:500000', 'sprite:fox'] }) })
    await loadPins()
    expect(useCodexPins.getState().pins).toEqual(['block:500000'])
    expect(w.signed).toHaveLength(0)
  })

  it('the list is written back as it was, a later version\'s ids, other entries and repeats and all, on a pin and on an unpin', async () => {
    const w = world({ profile: kind0({ name: 'x', [PIN_FIELD]: ['sprite:fox', 'block:500000', 7, 'seed:oak', 'sprite:fox'] }) })
    await togglePin('rare:42')
    expect(JSON.parse(w.signed[0]!.content)[PIN_FIELD]).toEqual(['sprite:fox', 'block:500000', 7, 'seed:oak', 'sprite:fox', 'rare:42'])
    expect(useCodexPins.getState().pins).toEqual(['block:500000', 'rare:42'])
    await togglePin('block:500000')
    expect(JSON.parse(w.signed[1]!.content)[PIN_FIELD]).toEqual(['sprite:fox', 7, 'seed:oak', 'sprite:fox', 'rare:42'])
  })

  it('12 at most, everything in the list counted: a new pin past it is refused unsigned; an unpin still goes and drops nothing else', async () => {
    const twelve = [...Array.from({ length: 6 }, (_, i) => `sprite:${i}`), 'rare:42', 'rare:193', 'rare:194', 'nebula:blue:1', 'nebula:red:1', 'block:0']
    expect(twelve).toHaveLength(MAX_PINS)
    const w = world({ profile: kind0({ name: 'x', [PIN_FIELD]: twelve }) })
    await togglePin('rare:197')
    expect(w.signed).toHaveLength(0)
    expect(useCodexPins.getState()).toMatchObject({ said: PIN_WORDS.full, pins: ['rare:42', 'rare:193', 'rare:194', 'nebula:blue:1', 'nebula:red:1', 'block:0'] })
    await togglePin('rare:42')
    expect(JSON.parse(w.signed[0]!.content)[PIN_FIELD]).toEqual(twelve.filter((p) => p !== 'rare:42'))
  })

  it('a list already past 12 (another client\'s) is kept whole on an unpin; a new pin is refused', async () => {
    const twenty = Array.from({ length: 20 }, (_, i) => (i === 3 ? 'rare:42' : `later:${i}`))
    const w = world({ profile: kind0({ name: 'x', [PIN_FIELD]: twenty }) })
    await togglePin('rare:193')
    expect(w.signed).toHaveLength(0)
    await togglePin('rare:42')
    expect(JSON.parse(w.signed[0]!.content)[PIN_FIELD]).toEqual(twenty.filter((p) => p !== 'rare:42'))
  })

  it('a pins field that is not a list (another client\'s) is never replaced: refused unsigned, and said so', async () => {
    for (const odd of ['rare:42', { a: 1 }, null, 7]) {
      forgetPins()
      const w = world({ profile: kind0({ name: 'x', [PIN_FIELD]: odd }) })
      await togglePin('rare:42')
      expect(w.signed).toHaveLength(0)
      expect(w.sent).toHaveLength(0)
      expect(useCodexPins.getState().said).toBe(PIN_WORDS.foreign)
    }
  })

  it('nothing is signed or sent in LOCAL (and nothing said), with no profile found, or when the main relay did not answer', async () => {
    for (const [w, said] of [[{ live: false }, null], [{ profile: null }, PIN_WORDS.noProfile], [{ trouble: true }, PIN_WORDS.unread]] as const) {
      forgetPins()
      const s = world(w)
      await togglePin('rare:197')
      expect(s.signed, String(said)).toHaveLength(0)
      expect(s.sent, String(said)).toHaveLength(0)
      expect(useCodexPins.getState().said).toBe(said)
      expect(useCodexPins.getState().pins).toEqual([])
    }
  })

  it('an old profile read while the general relays were down is never put back: only the main relay heard, nothing is signed', async () => {
    // The main relay holds an old copy; the newer one (edited in another client) lives on the general relays, unheard.
    const w = world({ profile: kind0({ name: 'old name' }, 1_600_000_000), heard: false })
    await togglePin('rare:42')
    expect(w.signed).toHaveLength(0)
    expect(useCodexPins.getState().said).toBe(PIN_WORDS.unread)
  })

  it('a copy older than the one this device holds is never put back; the same copy, or an older one held, goes', async () => {
    const w = world({ profile: kind0({ name: 'old name' }, 1_600_000_000, 'old'), cached: { at: 1_700_000_000, id: 'new' } })
    await togglePin('rare:42')
    expect(w.signed).toHaveLength(0)
    expect(useCodexPins.getState().said).toBe(PIN_WORDS.stale)
    // The same second: the lower id is the copy that stands (NIP-01).
    w.cached = { at: 1_600_000_000, id: 'aaa' }
    await togglePin('rare:42')
    expect(w.signed).toHaveLength(0)
    w.cached = { at: 1_600_000_000, id: 'old' }
    await togglePin('rare:42')
    expect(w.signed).toHaveLength(1)
    w.cached = { at: 1_500_000_000 }
    await togglePin('rare:193')
    expect(w.signed).toHaveLength(2)
  })

  it('a relay that does not take it leaves the pins as they were, says so, and keeps nothing in the cache', async () => {
    const w = world({ take: false })
    await togglePin('rare:197')
    expect(w.sent).toHaveLength(1)
    expect(w.remembered).toHaveLength(0)
    expect(useCodexPins.getState()).toMatchObject({ pins: [], said: PIN_WORDS.refused, busy: null })
    expect(PIN_WORDS.refused).not.toMatch(/again|try|moment/i)
  })

  it('too large for the relay: refused before signing when it would be, and said so (no "try again") when the relay says it', async () => {
    const big = world({ profile: kind0({ name: 'x', about: 'y'.repeat(KIND0_MAX_BYTES) }) })
    await togglePin('rare:42')
    expect(big.signed).toHaveLength(0)
    expect(useCodexPins.getState().said).toBe(PIN_WORDS.tooBig)
    forgetPins()
    const w = world({ take: 'invalid: event too large' })
    await togglePin('rare:42')
    expect(w.sent).toHaveLength(1)
    expect(useCodexPins.getState().said).toBe(PIN_WORDS.tooBig)
    for (const words of Object.values(PIN_WORDS)) expect(words).not.toMatch(/try again|in a moment|switch to/i)
  })

  it('a signer that says no changes nothing', async () => {
    const w = world()
    setPinDeps({ self: () => ME, live: () => true, readProfile: async () => ({ event: w.profile, trouble: false, heard: true }), now: () => 0, sign: async () => { throw new Error('rejected') } })
    await togglePin('rare:197')
    expect(useCodexPins.getState()).toMatchObject({ pins: [], said: PIN_WORDS.unsigned })
  })

  it('a second press while a pin is on its way does nothing: one signature, one send', async () => {
    let go!: () => void
    const w = world({ hold: new Promise<void>((r) => { go = r }) })
    const first = togglePin('rare:42')
    await new Promise((r) => setTimeout(r, 0))
    expect(useCodexPins.getState().busy).toBe('rare:42')
    await togglePin('rare:42')
    await togglePin('rare:193')
    go()
    await first
    expect(w.signed).toHaveLength(1)
    expect(w.sent).toHaveLength(1)
    expect(useCodexPins.getState()).toMatchObject({ pins: ['rare:42'], busy: null })
  })

  it('another identity on screen while the signer asks: nothing is sent, nothing kept', async () => {
    let go!: () => void
    const w = world({ hold: new Promise<void>((r) => { go = r }) })
    const pin = togglePin('rare:42')
    await new Promise((r) => setTimeout(r, 0))
    w.self = YOU
    go()
    await pin
    expect(w.signed).toHaveLength(1)
    expect(w.sent).toHaveLength(0)
    expect(w.remembered).toHaveLength(0)
    expect(useCodexPins.getState().busy).toBeNull()
  })

  it('another identity on screen while the relay answers: the answer is dropped, taken or refused', async () => {
    for (const take of [true, false] as const) {
      forgetPins()
      let go!: () => void
      const w = world({ take })
      const gate = new Promise<void>((r) => { go = r })
      setPinDeps({
        self: () => w.self, live: () => true, now: () => 1_800_000_000_000, cached: () => null,
        remember: (ev) => { w.remembered.push(ev) },
        readProfile: async () => ({ event: w.profile, trouble: false, heard: true }),
        sign: async (t) => ({ ...t, id: 'x', pubkey: ME, sig: 's' }),
        publish: async () => { await gate; return take ? { ok: true, accepted: [MAIN] } : { ok: false, reason: 'blocked' } },
      })
      useCodexPins.setState({ owner: ME, pins: [], loaded: true })
      const pin = togglePin('rare:42')
      await new Promise((r) => setTimeout(r, 0))
      w.self = YOU
      go()
      await pin
      expect(w.remembered, String(take)).toHaveLength(0)
      expect(useCodexPins.getState(), String(take)).toMatchObject({ pins: [], said: null, busy: null })
    }
  })
})
