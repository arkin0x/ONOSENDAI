/**
 * savedMelodies.test.ts: the melodies saved from playing the Voidsiren for fun, kept per identity on this device first
 * and synced privately (owner, 2026-12-25). Devices share one generated test key and one fake relay that keeps the
 * newest of each addressable event; each has its own storage. Nothing here reaches a network.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { finalizeEvent, generateSecretKey, getPublicKey, verifyEvent } from 'nostr-tools/pure'
import { matchFilter } from 'nostr-tools/filter'
import { v2 as nip44 } from 'nostr-tools/nip44'
import { hexToBytes, type NostrEvent } from '../../lib/events'
import { MAX_SAVED_MELODIES, MAX_SAVED_NOTES, SAVED_MELODIES_D, SAVED_MELODIES_KIND, decodeRecord, openRecord, recordContent } from '../../lib/melody/savedMelodies'
import {
  QUIET_MS, WRITE_EVERY_MS, deleteMelody, identityChanged, isDirty, nudgeSavedMelodies, resetSavedMelodies, saveMelody, savedMelodiesWrites,
  setSavedMelodiesDeps, syncSavedMelodies, useSavedMelodies, type SavedMelodiesDeps,
} from '../savedMelodies'

function fakeRelay() {
  const events: NostrEvent[] = []
  return {
    events,
    trouble: false,
    fetch: async function (filter: Parameters<SavedMelodiesDeps['fetch']>[0]) { return { events: events.filter((e) => matchFilter(filter, e)), trouble: this.trouble } },
    publish: async (ev: NostrEvent) => {
      const d = ev.tags.find((t) => t[0] === 'd')?.[1]
      const i = events.findIndex((e) => e.pubkey === ev.pubkey && e.kind === ev.kind && e.tags.find((t) => t[0] === 'd')?.[1] === d)
      if (i >= 0 && events[i].created_at >= ev.created_at) return { ok: true as const }
      if (i >= 0) events.splice(i, 1)
      events.push(ev)
      return { ok: true as const }
    },
  }
}

function memStorage() {
  const m = new Map<string, string>()
  return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v) }, removeItem: (k: string) => { m.delete(k) } }
}

interface Device { storage: ReturnType<typeof memStorage>; live: boolean; tutorial: boolean; signed: number }

const sk = generateSecretKey()
const me = getPublicKey(sk)
const selfKey = nip44.utils.getConversationKey(sk, me)
const sk2 = generateSecretKey()
const other = getPublicKey(sk2)
const otherKey = nip44.utils.getConversationKey(sk2, other)
let relay = fakeRelay()
let self = me

const device = (): Device => ({ storage: memStorage(), live: true, tutorial: false, signed: 0 })

/** Run as device `d`: a new load of the app on it. */
function as(d: Device, over: Partial<SavedMelodiesDeps> = {}): void {
  resetSavedMelodies()
  setSavedMelodiesDeps({
    self: () => self,
    live: () => d.live,
    tutorial: () => d.tutorial,
    crypto: () => ({
      nip44Encrypt: async (p) => nip44.encrypt(p, self === me ? selfKey : otherKey),
      nip44Decrypt: async (c) => nip44.decrypt(c, self === me ? selfKey : otherKey),
    }),
    fetch: (f) => relay.fetch(f),
    sign: async (t) => { d.signed++; return finalizeEvent(t, self === me ? sk : sk2) as unknown as NostrEvent },
    publish: (ev) => relay.publish(ev),
    storage: d.storage,
    now: () => Date.now(),
    verify: (ev) => verifyEvent({ ...ev } as Parameters<typeof verifyEvent>[0]),
    lock: (_name, fn) => fn(),
    ...over,
  })
}

function onRelay() {
  const ev = relay.events.find((e) => e.pubkey === me && e.kind === SAVED_MELODIES_KIND)
  if (!ev) return null
  const c = recordContent(ev.content)!
  return { ev, rec: decodeRecord(openRecord(c.body, hexToBytes(nip44.decrypt(c.wrapped, selfKey)))) }
}

/** A tune played: each note `step` ms after the one before. */
const tune = (notes: number[], step = 250): Array<{ midi: number; ms: number }> => notes.map((midi, i) => ({ midi, ms: 10_000 + i * step }))

beforeEach(() => {
  relay = fakeRelay()
  self = me
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  vi.setSystemTime(new Date('2026-12-25T12:00:00Z'))
})
afterEach(() => { resetSavedMelodies(); setSavedMelodiesDeps(null); vi.useRealTimers() })

describe('saving and deleting, on this device', () => {
  it('a melody saved is listed at once, newest first, with its notes and its rhythm as played', async () => {
    as(device())
    expect(saveMelody(tune([72, 76, 79])).result).toBe('ok')
    vi.advanceTimersByTime(1000)
    expect(saveMelody(tune([96, 84], 400)).result).toBe('ok')
    const list = useSavedMelodies.getState().melodies
    expect(list.map((m) => m.notes)).toEqual([[96, 84], [72, 76, 79]])
    expect(list[1].gaps).toEqual([250, 250])
    expect(list[0].gaps).toEqual([400])
    expect(list[1].at).toBe(Math.floor(Date.parse('2026-12-25T12:00:00Z') / 1000))
    await savedMelodiesWrites()
  })
  it('saved within the same second, still newest first, every time', async () => {
    for (let i = 0; i < 12; i++) {
      resetSavedMelodies()
      as(device())
      expect(saveMelody(tune([72, 76])).result).toBe('ok')
      vi.advanceTimersByTime(300)
      expect(saveMelody(tune([79, 84])).result).toBe('ok')
      vi.advanceTimersByTime(300)
      expect(saveMelody(tune([88, 91])).result).toBe('ok')
      expect(useSavedMelodies.getState().melodies.map((m) => m.notes)).toEqual([[88, 91], [79, 84], [72, 76]])
    }
    await savedMelodiesWrites()
  })
  it('a melody kept with a time far ahead (another device\'s clock) does not move a new one\'s time', async () => {
    const d = device()
    as(d)
    const nowS = Math.floor(Date.now() / 1000)
    vi.setSystemTime((nowS + 86_400) * 1000)
    saveMelody(tune([72, 74]))
    vi.setSystemTime(nowS * 1000)
    saveMelody(tune([76, 79]))
    expect(useSavedMelodies.getState().melodies.find((m) => m.notes[0] === 76)!.at).toBe(nowS)
    vi.setSystemTime((1e11 - 1) * 1000)
    saveMelody(tune([81, 84]))
    vi.setSystemTime(nowS * 1000 + 500)
    saveMelody(tune([86, 88]))
    await savedMelodiesWrites()
    as(d)
    const back = useSavedMelodies.getState().melodies
    expect(back.find((m) => m.notes[0] === 86)!.at).toBe(nowS + 1)
    expect(back.map((m) => m.notes[0]).sort()).toEqual([72, 76, 81, 86])
  })
  it('keeps no more than its most notes, and refuses one more melody than its most, saying why', async () => {
    as(device())
    expect(saveMelody([]).result).toBe('empty')
    expect(saveMelody(tune(Array.from({ length: 30 }, (_, i) => 72 + (i % 25)))).result).toBe('ok')
    expect(useSavedMelodies.getState().melodies[0].notes).toHaveLength(MAX_SAVED_NOTES)
    for (let i = 1; i < MAX_SAVED_MELODIES; i++) expect(saveMelody(tune([72])).result).toBe('ok')
    expect(saveMelody(tune([72])).result).toBe('full')
    expect(useSavedMelodies.getState().melodies).toHaveLength(MAX_SAVED_MELODIES)
    // Room again once one is deleted.
    expect(deleteMelody(useSavedMelodies.getState().melodies[0].id)).toBe(true)
    expect(saveMelody(tune([72])).result).toBe('ok')
    await savedMelodiesWrites()
  })
  it('kept on this device across a reload, each identity its own list; nobody signed in saves nothing', async () => {
    const d = device()
    as(d)
    saveMelody(tune([72, 74]))
    await savedMelodiesWrites()
    as(d)
    expect(useSavedMelodies.getState().melodies.map((m) => m.notes)).toEqual([[72, 74]])
    self = other
    identityChanged()
    expect(useSavedMelodies.getState().melodies).toEqual([])
    self = me
    identityChanged()
    expect(useSavedMelodies.getState().melodies).toHaveLength(1)
    self = ''
    expect(saveMelody(tune([72])).result).toBe('no-identity')
  })
})

describe('on the relay', () => {
  it('written once after a quiet spell for a few saved in a row, sealed: only the d tag is public', async () => {
    const d = device()
    as(d)
    saveMelody(tune([72, 76, 79])); saveMelody(tune([80, 81])); saveMelody(tune([90]))
    await savedMelodiesWrites()
    expect(relay.events).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(QUIET_MS + 10)
    expect(d.signed).toBe(1)
    const r = onRelay()!
    expect(r.ev.tags).toEqual([['d', SAVED_MELODIES_D]])
    expect(r.ev.content).not.toMatch(/notes|gaps|"at"/)
    expect(Object.values(r.rec.melodies).map((m) => m.notes).sort()).toEqual([[72, 76, 79], [80, 81], [90]].sort())
    expect(isDirty(me)).toBe(false)
  })
  it('at most one write every ten minutes however many are saved', async () => {
    const d = device()
    as(d)
    for (let i = 0; i < 60; i++) { saveMelody(tune([72 + (i % 20)])); await vi.advanceTimersByTimeAsync(60_000) }
    expect(d.signed).toBeLessThanOrEqual(7)
    await vi.advanceTimersByTimeAsync(WRITE_EVERY_MS + QUIET_MS)
    expect(Object.keys(onRelay()!.rec.melodies)).toHaveLength(60)
  })
  it('another device lists them once read, and a melody deleted on one stays deleted on both', async () => {
    const a = device(), b = device()
    as(a)
    saveMelody(tune([72, 76])); saveMelody(tune([84, 88]))
    await vi.advanceTimersByTimeAsync(QUIET_MS + 10)
    as(b)
    await syncSavedMelodies(false)
    expect(useSavedMelodies.getState().melodies).toHaveLength(2)
    const gone = useSavedMelodies.getState().melodies.find((m) => m.notes[0] === 72)!.id
    deleteMelody(gone)
    await vi.advanceTimersByTimeAsync(WRITE_EVERY_MS + QUIET_MS)
    expect(Object.keys(onRelay()!.rec.melodies)).toHaveLength(1)
    as(a)
    await syncSavedMelodies(true)
    expect(useSavedMelodies.getState().melodies.map((m) => m.notes)).toEqual([[84, 88]])
    expect(onRelay()!.rec.gone[gone]).toBeGreaterThan(0)
  })
  it('the list opened reads at most once a minute and never writes; the page hidden writes what is due', async () => {
    const d = device()
    let reads = 0
    as(d, { fetch: (f) => { reads++; return relay.fetch(f) } })
    nudgeSavedMelodies('panel'); await vi.advanceTimersByTimeAsync(10)
    nudgeSavedMelodies('panel'); await vi.advanceTimersByTimeAsync(10)
    expect(reads).toBe(1)
    expect(d.signed).toBe(0)
    saveMelody(tune([72]))
    await savedMelodiesWrites()
    nudgeSavedMelodies('hide')
    await vi.advanceTimersByTimeAsync(10)
    expect(d.signed).toBe(1)
  })
  it('nothing written in LOCAL, in the tutorial, or when the relay did not answer; saving still works there', async () => {
    const d = device()
    d.live = false
    as(d)
    expect(saveMelody(tune([72])).result).toBe('ok')
    await vi.advanceTimersByTimeAsync(WRITE_EVERY_MS * 2)
    expect(d.signed).toBe(0)
    d.live = true
    d.tutorial = true
    await syncSavedMelodies(true)
    expect(d.signed).toBe(0)
    d.tutorial = false
    relay.trouble = true
    await syncSavedMelodies(true)
    expect(d.signed).toBe(0)
    expect(useSavedMelodies.getState().status).toBe('error')
    relay.trouble = false
    await syncSavedMelodies(true)
    expect(d.signed).toBe(1)
    expect(Object.keys(onRelay()!.rec.melodies)).toHaveLength(1)
  })
  it('a record that does not open with this signer is left as it is', async () => {
    const a = device()
    as(a)
    saveMelody(tune([72]))
    await vi.advanceTimersByTimeAsync(QUIET_MS + 10)
    const before = onRelay()!.ev.id
    const b = device()
    as(b, { crypto: () => ({ nip44Encrypt: async () => 'x', nip44Decrypt: async () => { throw new Error('refused') } }) })
    saveMelody(tune([90]))
    await syncSavedMelodies(true)
    expect(b.signed).toBe(0)
    expect(onRelay()!.ev.id).toBe(before)
    expect(useSavedMelodies.getState().melodies.map((m) => m.notes)).toEqual([[90]])
  })
})

describe('a title', () => {
  it('given, changed or taken off here, the same on another device after a write', async () => {
    const { setMelodyTitle } = await import('../savedMelodies')
    const a = device(), b = device()
    as(a)
    const { id } = saveMelody(tune([72, 76, 79]))
    expect(setMelodyTitle(id!, '  Wind   Chest ')).toBe(true)
    expect(setMelodyTitle(id!, 'Wind Chest')).toBe(false)
    expect(useSavedMelodies.getState().melodies[0].title).toBe('Wind Chest')
    await vi.advanceTimersByTimeAsync(QUIET_MS + 10)
    as(b)
    await syncSavedMelodies(false)
    expect(useSavedMelodies.getState().melodies[0].title).toBe('Wind Chest')
    vi.advanceTimersByTime(5000)
    setMelodyTitle(id!, '')
    expect(useSavedMelodies.getState().melodies[0].title).toBeUndefined()
    await vi.advanceTimersByTimeAsync(WRITE_EVERY_MS + QUIET_MS)
    as(a)
    await syncSavedMelodies(false)
    expect(useSavedMelodies.getState().melodies[0].title).toBeUndefined()
    expect(onRelay()!.rec.melodies[id!].title).toBeUndefined()
  })
})
