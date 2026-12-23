/**
 * melodyBar.test.tsx: OPEN on somebody's melody chest, driven through its real
 * card, the music bar and the pads: the bar comes up, the melody opens the
 * chest, a miss says nothing, nothing is tried from afar, and no event leaves
 * the device. Then the composer's MELODY. The tunes are made up for this.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
    key: (i: number) => [...mem.keys()][i] ?? null,
    get length() { return mem.size },
  }
}
;(globalThis as { window?: unknown }).window ??= globalThis
;(globalThis as { document?: unknown }).document ??= { addEventListener: () => undefined, removeEventListener: () => undefined, body: { nodeType: 1 } }

const songs = vi.hoisted(() => ({ events: [] as unknown[], asked: [] as unknown[] }))
vi.mock('../../../scene/CardSpin', () => ({ CardSpin: () => null }))
vi.mock('react-dom', async (importOriginal) => ({ ...(await importOriginal<typeof import('react-dom')>()), createPortal: (el: unknown) => el }))
vi.mock('../../../lib/relay', () => ({
  onAuthChange: () => () => {}, signInFailed: () => false,
  publish: vi.fn(async () => ({ ok: true })), publishMany: vi.fn(async () => ({ ok: true })), publishLight: vi.fn(async () => true),
  query: vi.fn(async () => []), queryAny: vi.fn(async (_r: string[], f: unknown) => { songs.asked.push(f); return songs.events }), queryEach: vi.fn(async () => []),
  queryChecked: vi.fn(async () => ({ events: [], trouble: null })), queryAnyChecked: vi.fn(async () => ({ events: [], trouble: null })),
  relaySet: () => ['wss://relay.test'],
}))
const heard = vi.hoisted(() => [] as Array<{ midi: number; at: number }>)
vi.mock('../../../lib/melody/voice', async (importOriginal) => ({ ...(await importOriginal<object>()), playAnswer: (midi: number) => { heard.push({ midi, at: performance.now() }) } }))
const melodyLockSpy = vi.hoisted(() => ({ tries: 0, fail: false }))
vi.mock('../../../lib/melody/keyClient', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../lib/melody/keyClient')>()
  return { ...real, melodyLock: (...a: Parameters<typeof real.melodyLock>) => { melodyLockSpy.tries++; return melodyLockSpy.fail ? Promise.reject(new Error('no crypto')) : real.melodyLock(...a) } }
})

import { nip19 } from 'nostr-tools'
import { finalizeEvent, generateSecretKey } from 'nostr-tools/pure'
import { hexToBytes, type NostrEvent } from '../../../lib/events'
import { forgeKey, plaintextWithSecret, sealEntries } from '../../../lib/chests'
import { roomEntries } from '../../../lib/doors'
import { lockOfHex } from '../../../lib/locks'
import { chestInnerTemplate, chestItemOf, messageInnerTemplate, type BagEntry } from '../../../lib/hidden'
import { newMelodyLock } from '../../../lib/melody/keyClient'
import { RHYTHM_BYTES, rhythmEntry, rhythmText } from '../../../lib/melody/rhythm'
import { LOWEST } from '../../../lib/voidsiren/notes'
import { forgetPublicSongs } from '../../../lib/melody/songs'
import { publish, publishLight, publishMany } from '../../../lib/relay'
import type { Position } from '../../../lib/space'
import { mount, settled, textOf, type Mounted } from '../../../test/elementRoot'
import { standAt } from '../../../test/standAt'
import { forceMelodySealing } from '../../../store/melodySeal'
import { SECRETS_KEY } from '../../../store/hiddenStorage'
import { keptMelody, MELODIES_PREFIX } from '../../../store/melodyKept'
import { useCyberspace } from '../../../store/useCyberspace'
import { useInventory } from '../../../store/useInventory'
import { useMelody } from '../../../store/useMelody'
import { openedByHand, resetOpenedChests, useOpenedChests } from '../../../store/useOpenedChests'
import { useShards } from '../../../store/useShards'
import { useTerrain } from '../../../store/useTerrain'
import { useToast } from '../../../store/useToast'
import { ChestCompose } from '../../ChestCompose'
import { ChestBlock } from '../../ItemRows'
import { PlainMelody } from '../MelodyBar'
import { forceVoidsirenRule, MELODY_NEEDS_VOIDSIREN } from '../../../store/voidsirenRule'
import { setVoidsirenLent } from '../../../lib/voidsiren/item'
import { NO_SONG, PUBLIC_LINE } from '../MelodyLockPicker'
import { playbackTimes } from '../usePlayback'

const TUNE = [72, 79, 73, 88]
const AT: Position = { x: (5n << 40n) + 0x35n, y: 3n << 39n, z: 7n << 38n }
const KEY = '5c'.repeat(32)
const me = (): string => useCyberspace.getState().identity.pubkey
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
const until = async (ok: () => boolean, ms = 8000): Promise<void> => { const end = Date.now() + ms; while (!ok() && Date.now() < end) { await wait(20); await settled() } }
const tap = { preventDefault: () => undefined, stopPropagation: () => undefined, target: {}, currentTarget: {}, pointerId: 1, detail: 1 }

/** A chest somebody else hid, locked to TUNE where it stands. */
async function theirs(gaps?: number[], room?: string): Promise<{ id: string; lock: string; event: NostrEvent }> {
  const sk = generateSecretKey()
  const made = await newMelodyLock(TUNE, hexToBytes(KEY))
  const inside = finalizeEvent(messageInnerTemplate('well played', AT, 0, 1), sk) as BagEntry
  const sealed = sealEntries(room ? (roomEntries(room) as BagEntry[]) : [inside], made.lock.pubkey, gaps && rhythmEntry(TUNE.length, gaps))
  const event = finalizeEvent(chestInnerTemplate({ name: 'Tune', lockPubkey: made.lock.pubkey, senderPubkey: sealed.senderPubkey, requires: 'hum it', payload: sealed.payload, melody: { count: TUNE.length, salt: made.salt, lock: made.lock.pubkey }, ...(room ? { door: 4 } : {}) }, AT, 0, 1), sk) as NostrEvent
  useShards.setState({ discovered: { [event.id]: { eventId: event.id, inner: event, type: 'chest', chest: chestItemOf(event)!, keyHex: KEY, bagId: 'b', lookupId: 'l', author: event.pubkey, at: AT, plane: 0, height: 4, createdAt: 1 } } })
  return { id: event.id, lock: made.lock.pubkey, event }
}
const card = (c: { id: string; event: NostrEvent }): Promise<Mounted> => mount(<ChestBlock id={c.id} chest={chestItemOf(c.event)!} author={c.event.pubkey} verified place={{ lookupId: 'l', bagId: 'b', at: { x: String(AT.x), y: String(AT.y), z: String(AT.z) }, plane: 0, height: 4 }} actsBelow />)
const button = (m: Mounted, words: string) => m.all().find((h) => h.type === 'button' && textOf(h).trim() === words)
const press = async (m: Mounted, notes: number[]): Promise<void> => {
  for (const n of notes) {
    ;(m.all().find((h) => h.props['data-pad'] === n - LOWEST)!.props.onPointerDown as (e: unknown) => void)(tap)
    await settled()
  }
}
const marks = (m: Mounted): string => String(m.all().find((h) => String(h.props.className ?? '').startsWith('mmarks'))?.props['aria-label'])
const sentNothing = (): void => { for (const f of [publish, publishMany, publishLight]) expect(f).not.toHaveBeenCalled() }

beforeEach(() => {
  localStorage.clear()
  songs.events = []
  songs.asked = []
  melodyLockSpy.tries = 0
  melodyLockSpy.fail = false
  forgetPublicSongs()
  forceMelodySealing(true)
  forceVoidsirenRule(false)
  resetOpenedChests()
  useMelody.getState().close()
  useInventory.setState({ owner: me(), items: {}, storage: 'memory' })
  useShards.setState({ mine: [], discovered: {}, deleted: {}, pending: null, chestBack: null, deployStatus: 'idle', deployError: null, selectedSecret: null })
  useCyberspace.setState({ live: true, spectate: null, exploreIndex: null, transit: null })
  standAt(AT)
  vi.clearAllMocks()
  vi.spyOn(console, 'warn').mockImplementation(() => { /* IndexedDB is absent here */ })
})

/** The tune in any form it is ever written in: a list, the bytes the key is made from, or a song's tags. */
const says = (text: string): boolean => [TUNE.join(','), TUNE.join(' '), TUNE.map((n) => n.toString(16)).join(''), btoa(String.fromCharCode(...TUNE)).replace(/=+$/, ''), TUNE.map((n) => `["note","${n}"`).join()].some((form) => text.includes(form))

/** A value of the store's written out, its places included. */
const written = (v: unknown): string => JSON.stringify(v, (_k, x: unknown) => (typeof x === 'bigint' ? String(x) : x))

describe('OPEN on somebody’s melody chest', () => {
  it('a visitor’s page never holds its notes: not in the chest, on the bar, or in storage, before or after it opens', async () => {
    expect(says(JSON.stringify({ notes: TUNE }))).toBe(true)
    const c = await theirs()
    expect(says(written(useShards.getState().discovered))).toBe(false)
    const at = await card(c)
    ;(button(at, 'OPEN')!.props.onClick as () => void)()
    await settled()
    const bar = await mount(<PlainMelody />)
    // Nothing to hear, and nothing lit: only how many.
    expect(button(bar, 'HEAR IT')).toBeUndefined()
    expect(marks(bar)).toBe('0 of 4 notes')
    expect(says(written(useMelody.getState().at))).toBe(false)
    await press(bar, TUNE)
    await until(() => openedByHand(me(), c.id, c.lock))
    await until(() => !!keptMelody(me(), c.lock))
    const stored = Array.from({ length: localStorage.length }, (_, i) => localStorage.getItem(localStorage.key(i)!)!).join('\n')
    expect(stored).toContain(c.lock)
    expect(says(stored)).toBe(false)
    expect(says(written(useShards.getState().discovered))).toBe(false)
    sentNothing()
  }, 20_000)

  it('brings the bar up, and the melody opens it; no note leaves the device', async () => {
    const c = await theirs()
    const at = await card(c)
    ;(button(at, 'OPEN')!.props.onClick as () => void)()
    await settled()
    expect(useMelody.getState().at).toMatchObject({ id: c.id, mine: false, ask: { count: 4 } })
    const bar = await mount(<PlainMelody />)
    expect(marks(bar)).toBe('0 of 4 notes')
    await press(bar, [89, ...TUNE])
    await until(() => openedByHand(me(), c.id, c.lock))
    expect(openedByHand(me(), c.id, c.lock)).toBe(true)
    expect(useMelody.getState().at).toBeNull()
    expect(Object.values(useShards.getState().discovered).some((h) => h.text === 'well played')).toBe(true)
    // Its key is kept, to be read again after a reload; the notes only of your own.
    expect(keptMelody(me(), c.lock)).toMatchObject({ key: expect.any(String) })
    expect(keptMelody(me(), c.lock)?.notes).toBeUndefined()
    sentNothing()
  }, 20_000)

  it('plays back in the time it was made in, sealed inside; and is open the next time from the moment it was right', async () => {
    const c = await theirs([600, 150, 450])
    const at = await card(c)
    ;(button(at, 'OPEN')!.props.onClick as () => void)()
    await settled()
    expect(useMelody.getState().at!.rhythm!('11'.repeat(32))).toBeNull()
    const bar = await mount(<PlainMelody />)
    heard.length = 0
    await press(bar, TUNE)
    await until(() => heard.length > 0)
    // Not open here yet, and already kept: a page closed now finds it so.
    expect(openedByHand(me(), c.id, c.lock)).toBe(false)
    expect(localStorage.getItem('onosendai:chests-opened')).toContain(`${c.id}:${c.lock}`)
    await until(() => openedByHand(me(), c.id, c.lock))
    expect(heard.map((h) => h.midi)).toEqual(TUNE)
    const steps = heard.slice(1).map((h, i) => h.at - heard[i].at)
    for (const [i, want] of [600, 150, 450].entries()) expect(Math.abs(steps[i] - want)).toBeLessThan(90)
    sentNothing()
  }, 20_000)

  it('a page closed in the middle of a door’s answer finds it open, its room’s key kept; and never open without that key', async () => {
    const room = 'ab'.repeat(32)
    for (const full of [false, true]) {
      localStorage.clear()
      const c = await theirs([1200, 1200, 1200], room)
      const at = await card(c)
      ;(button(at, 'OPEN')!.props.onClick as () => void)()
      await settled()
      const bar = await mount(<PlainMelody />)
      const set = localStorage.setItem.bind(localStorage)
      const spy = vi.spyOn(localStorage, 'setItem').mockImplementation((k, v) => { if (full && k === SECRETS_KEY) throw new DOMException('full', 'QuotaExceededError'); set(k, v) })
      heard.length = 0
      await press(bar, TUNE)
      await until(() => heard.length > 0)
      expect(openedByHand(me(), c.id, c.lock)).toBe(false)
      // The page read again, now.
      const [opened, secrets] = [localStorage.getItem('onosendai:chests-opened') ?? '', localStorage.getItem(SECRETS_KEY) ?? '']
      expect(opened.includes(`${c.id}:${c.lock}`)).toBe(!full)
      expect(secrets.includes(room)).toBe(!full)
      spy.mockRestore()
      await bar.unmount()
      await at.unmount()
    }
    sentNothing()
  }, 20_000)

  it('put away in the middle of the answer, it opens at once', async () => {
    const c = await theirs([1200, 1200, 1200])
    const at = await card(c)
    ;(button(at, 'OPEN')!.props.onClick as () => void)()
    await settled()
    const bar = await mount(<PlainMelody />)
    heard.length = 0
    await press(bar, TUNE)
    await until(() => heard.length > 0)
    ;(bar.all().find((h) => h.props['aria-label'] === 'Put the notes away')!.props.onClick as () => void)()
    await until(() => openedByHand(me(), c.id, c.lock), 1500)
    expect(openedByHand(me(), c.id, c.lock)).toBe(true)
    expect(heard.length).toBeLessThan(4)
  }, 20_000)

  it('a miss by one note and a miss by every note end the same: an empty row, still shut', async () => {
    const c = await theirs()
    const seen: string[][] = []
    for (const notes of [[...TUNE.slice(0, 3), 89], [72, 74, 76, 78]]) {
      const at = await card(c)
      ;(button(at, 'OPEN')!.props.onClick as () => void)()
      const bar = await mount(<PlainMelody />)
      await press(bar, notes)
      const states = [marks(bar)]
      await until(() => marks(bar) !== states[0], 4000)
      states.push(marks(bar))
      seen.push(states)
      expect(openedByHand(me(), c.id, c.lock)).toBe(false)
      useMelody.getState().close()
      await settled()
    }
    expect(seen).toEqual([['4 of 4 notes', '0 of 4 notes'], ['4 of 4 notes', '0 of 4 notes']])
    sentNothing()
  }, 20_000)

  it('opened before, its key not kept here: the card asks for the melody again, and it opens', async () => {
    const c = await theirs()
    const store = Object.getPrototypeOf(localStorage) === Object.prototype ? localStorage : Storage.prototype
    const put = store.setItem
    const full = vi.spyOn(store, 'setItem').mockImplementation((k: string, v: string) => { if (k.startsWith(MELODIES_PREFIX)) throw new Error('full'); put.call(localStorage, k, v) })
    const playItOpen = async (): Promise<void> => {
      const at = await card(c)
      expect(button(at, 'OPEN')!.props).toMatchObject({ disabled: false, title: 'Play its melody' })
      expect(at.all().map((h) => textOf(h)).join(' ')).toContain('REQUIRES: hum it')
      ;(button(at, 'OPEN')!.props.onClick as () => void)()
      await settled()
      const bar = await mount(<PlainMelody />)
      await press(bar, TUNE)
      await until(() => Object.keys(useOpenedChests.getState().opened).length > 0)
      expect(Object.keys(useOpenedChests.getState().opened)).toHaveLength(1)
    }
    try {
      await playItOpen()
      expect(keptMelody(me(), c.lock)).toBeNull()
      // A reload: that it was opened is kept, what was in it is not.
      useOpenedChests.setState({ opened: {} })
      expect(openedByHand(me(), c.id, c.lock)).toBe(true)
    } finally { full.mockRestore() }
    await playItOpen()
    expect(keptMelody(me(), c.lock)).not.toBeNull()
    sentNothing()
  }, 20_000)

  it('a key you hold opens it, whatever melody tag was left beside its lock', async () => {
    const key = forgeKey('Brass')
    const sk = generateSecretKey()
    const inside = finalizeEvent(messageInnerTemplate('by key', AT, 0, 1), sk) as BagEntry
    const sealed = sealEntries([inside], key.itemPubkey)
    const event = finalizeEvent(chestInnerTemplate({ name: 'Left over', lockPubkey: key.itemPubkey, senderPubkey: sealed.senderPubkey, requires: '', payload: sealed.payload, melody: { count: 4, salt: '5a'.repeat(16), lock: key.itemPubkey } }, AT, 0, 1), sk) as NostrEvent
    expect(chestItemOf(event)!.melody).toBeDefined()
    useShards.setState({ discovered: { [event.id]: { eventId: event.id, inner: event, type: 'chest', chest: chestItemOf(event)!, keyHex: KEY, bagId: 'b', lookupId: 'l', author: event.pubkey, at: AT, plane: 0, height: 4, createdAt: 1 } } })
    useInventory.setState({ items: { brass: { id: 'brass', type: 'key', name: 'Brass', key, at: 1 } as never } })
    const at = await card({ id: event.id, event })
    ;(button(at, 'OPEN')!.props.onClick as () => void)()
    await until(() => openedByHand(me(), event.id, key.itemPubkey))
    expect(openedByHand(me(), event.id, key.itemPubkey)).toBe(true)
    expect(useMelody.getState().at).toBeNull()
    expect(melodyLockSpy.tries).toBe(0)
  }, 20_000)

  it('a key this device could not work out is not a wrong melody: it says so, and the same notes open it after', async () => {
    const c = await theirs()
    const at = await card(c)
    ;(button(at, 'OPEN')!.props.onClick as () => void)()
    const bar = await mount(<PlainMelody />)
    const said = vi.spyOn(useToast.getState(), 'show')
    melodyLockSpy.fail = true
    await press(bar, TUNE)
    await until(() => said.mock.calls.length > 0)
    await settled()
    expect(said.mock.calls.map(([t]) => t.label)).toEqual(['IT COULD NOT BE TRIED'])
    expect(marks(bar)).toBe('0 of 4 notes')
    melodyLockSpy.fail = false
    await press(bar, TUNE)
    await until(() => openedByHand(me(), c.id, c.lock))
    expect(openedByHand(me(), c.id, c.lock)).toBe(true)
    said.mockRestore()
  }, 20_000)

  it('from another h12 OPEN is dimmed, and stepping out while playing puts it away with nothing tried', async () => {
    const c = await theirs()
    standAt({ ...AT, x: AT.x + 4096n })
    const far = await card(c)
    expect(button(far, 'OPEN')!.props.disabled).toBe(true)
    standAt(AT)
    await settled()
    const at = await card(c)
    ;(button(at, 'OPEN')!.props.onClick as () => void)()
    const bar = await mount(<PlainMelody />)
    await press(bar, TUNE.slice(0, 3))
    standAt({ ...AT, x: AT.x + 4096n })
    await settled()
    expect(useMelody.getState().at).toBeNull()
    expect(melodyLockSpy.tries).toBe(0)
  }, 20_000)
})

describe('MELODY in the LOCK block', () => {
  const compose = async (text = 'behind it'): Promise<Mounted> => {
    useShards.getState().startPlaceChest({ name: 'Grate', lock: null, requires: '', contents: [{ kind: 'message', text }] })
    useShards.getState().setDeployHeight(4)
    useShards.getState().placeChest()
    const m = await mount(<ChestCompose onDone={() => undefined} />)
    ;(button(m, 'MELODY')!.props.onClick as () => void)()
    await settled()
    return m
  }
  const all = (m: Mounted): string => m.all().map((h) => textOf(h)).join(' ')
  const go = (m: Mounted) => m.all().find((h) => h.type === 'button' && /^SEAL/.test(textOf(h)))!

  it('is not offered while melody locks are off', async () => {
    forceMelodySealing(false)
    useShards.getState().startPlaceChest({ name: 'Grate', lock: null, requires: '', contents: [] })
    useShards.getState().placeChest()
    const m = await mount(<ChestCompose onDone={() => undefined} />)
    expect(button(m, 'MELODY')).toBeUndefined()
    expect(button(m, 'REGION')).toBeDefined()
  })

  it('seals from three notes on, eight marks waiting, and asks relays for every song alike', async () => {
    const m = await compose()
    const meter = (): number => Number(/([\d,]+)\/131,072 B/.exec(m.all().map(textOf).join(' '))![1].replace(/,/g, ''))
    const empty = meter()
    expect(marks(m)).toBe('0 of 8 notes')
    await press(m, TUNE.slice(0, 2))
    expect(go(m).props.disabled).toBe(true)
    await press(m, TUNE.slice(2, 3))
    expect(go(m).props.disabled).toBe(false)
    expect(songs.asked).toEqual([{ kinds: [1853], limit: 1000 }])
    // The meter counts what is sealed, the time between the notes with it.
    expect(meter()).toBe(empty + RHYTHM_BYTES)
    const said = meter()
    ;(go(m).props.onClick as () => void)()
    await until(() => useShards.getState().mine.length > 0)
    const chest = useShards.getState().mine[0].chest!
    expect(plaintextWithSecret(chest, lockOfHex(keptMelody(me(), chest.lockPubkey)!.key)!.secretHex).length).toBeLessThanOrEqual(said)
    expect(chest.melody).toMatchObject({ count: 3 })
    expect(useShards.getState().mine[0].chest?.requires).toBe('a melody')
  }, 20_000)

  it('takes a posted song by its link, looked up here: no relay is asked for that one song', async () => {
    const id = 'ab'.repeat(32)
    songs.events = [{ id, kind: 1853, tags: [['bpm', '120'], ...TUNE.map((n) => ['note', String(n), '2'])] }]
    const m = await compose()
    const named = (label: string) => m.all().find((h) => h.props['aria-label'] === label)
    const give = async (value: string): Promise<void> => { (named('Song link')!.props.onChange as (e: unknown) => void)({ target: { value } }); await wait(20); await settled() }
    ;(named('From a song')!.props.onClick as () => void)()
    await settled()
    await give(`https://ditto.pub/${nip19.noteEncode('cd'.repeat(32))}`)
    expect(all(m)).toContain(NO_SONG)
    expect(go(m).props.disabled).toBe(true)
    // A note played puts the marks back; the song then takes that note's place.
    await press(m, [72])
    expect(marks(m)).toBe('1 of 8 notes')
    ;(named('From a song')!.props.onClick as () => void)()
    await settled()
    await give(`https://ditto.pub/${nip19.neventEncode({ id, relays: ['wss://elsewhere.example'] })}?x=1`)
    expect(named('Song link')).toBeUndefined()
    expect(marks(m)).toBe('4 of 8 notes')
    expect(all(m)).toContain(PUBLIC_LINE)
    ;(go(m).props.onClick as () => void)()
    await until(() => useShards.getState().mine.length > 0)
    const { inner, chest } = useShards.getState().mine[0]
    expect(keptMelody(me(), chest!.lockPubkey)).toMatchObject({ notes: [...TUNE], gaps: [1000, 1000, 1000] })
    // Neither the song nor its link is in the chest.
    expect(JSON.stringify(inner)).not.toContain(id)
    expect(songs.asked).toEqual([{ kinds: [1853], limit: 1000 }])
  }, 20_000)

  it('says one line at most: a public song, and sats before that', async () => {
    songs.events = [{ kind: 1853, tags: TUNE.map((n) => ['note', String(n), '1']) }]
    const plain = await compose()
    await until(() => songs.asked.length > 0)
    await press(plain, TUNE.slice(0, 3))
    expect(all(plain)).not.toContain(PUBLIC_LINE)
    await press(plain, TUNE.slice(3))
    expect(all(plain)).toContain(PUBLIC_LINE)
    const token = `cashuA${btoa(JSON.stringify({ token: [{ mint: 'https://mint.example', proofs: [{ id: '00ad', amount: 21, secret: 'a', C: '02aa' }] }], unit: 'sat' })).replace(/=+$/, '')}`
    const rich = await compose(token)
    await press(rich, TUNE)
    expect(all(rich)).toContain('A tune can be guessed. Sats are safer behind a key item.')
    expect(all(rich)).not.toContain(PUBLIC_LINE)
  })
})

describe('playing back', () => {
  it('takes the same room whatever its times: what the composer’s meter counts for it', () => {
    for (const gaps of [undefined, [90, 90, 90], [1200, 1200, 1200]]) expect(rhythmText([['a']], rhythmEntry(4, gaps)).length - JSON.stringify([['a']]).length).toBe(RHYTHM_BYTES)
  })

  it('keeps the rhythm, within bounds, and is even without one', () => {
    expect(playbackTimes(4, [200, 5000, 10])).toEqual([0, 200, 1400, 1490])
    expect(playbackTimes(3)).toEqual([0, 300, 600])
  })
})

describe('with the rule that a melody is played on a Voidsiren', () => {
  const all = (m: Mounted): string => m.all().map((h) => textOf(h)).join(' ')
  const lock = async (): Promise<Mounted> => {
    useShards.getState().startPlaceChest({ name: 'Grate', lock: null, requires: '', contents: [{ kind: 'message', text: 'behind it' }] })
    useShards.getState().setDeployHeight(4)
    useShards.getState().placeChest()
    const m = await mount(<ChestCompose onDone={() => undefined} />)
    ;(button(m, 'MELODY')!.props.onClick as () => void)()
    await settled()
    return m
  }
  afterEach(() => { setVoidsirenLent(false); forceVoidsirenRule(null) })

  it('holds everywhere, now that one can be built', () => { expect(MELODY_NEEDS_VOIDSIREN).toBe(true) })

  it('your own counts in the bag as on the bar, with no loan', async () => {
    forceVoidsirenRule(null)
    const was = useTerrain.getState().inventory
    const shut = await card(await theirs())
    expect(button(shut, 'OPEN')!.props.disabled).toBe(true)
    await shut.unmount()
    useTerrain.setState({ inventory: { ...was, voidsiren: 'made' } })
    const open = await card(await theirs())
    expect(button(open, 'OPEN')!.props.disabled).toBe(false)
    expect(all(open)).not.toContain('The Voidsiren')
    await open.unmount()
    useTerrain.setState({ inventory: was })
  })

  it('without one OPEN stays where it is and does nothing, and the card names it; with one it is as ever', async () => {
    const at = await card(await theirs())
    expect(button(at, 'OPEN')!.props.disabled).toBe(false)
    await at.unmount()
    forceVoidsirenRule(true)
    const shut = await card(await theirs())
    expect(button(shut, 'OPEN')!.props.disabled).toBe(true)
    expect(all(shut)).toContain('REQUIRES: The Voidsiren')
    ;(button(shut, 'OPEN')!.props.onClick as () => void)()
    await settled()
    expect(useMelody.getState().at).toBeNull()
    await shut.unmount()
    setVoidsirenLent(true)
    const held = await card(await theirs())
    expect(button(held, 'OPEN')!.props.disabled).toBe(false)
    expect(all(held)).not.toContain('The Voidsiren')
    ;(button(held, 'OPEN')!.props.onClick as () => void)()
    await settled()
    expect(useMelody.getState().at).not.toBeNull()
  })

  it('MELODY in LOCK names it and has no pads without one; with one it has them', async () => {
    forceVoidsirenRule(true)
    const without = await lock()
    expect(all(without)).toContain('REQUIRES: The Voidsiren')
    expect(without.all().filter((h) => h.props['data-pad'] !== undefined)).toHaveLength(0)
    const sealing = (m: Mounted) => m.all().find((h) => h.type === 'button' && textOf(h).startsWith('SEAL'))!.props
    expect([sealing(without).disabled, sealing(without).title]).toEqual([true, 'Requires The Voidsiren'])
    await without.unmount()
    setVoidsirenLent(true)
    const held = await lock()
    expect(all(held)).not.toContain('The Voidsiren')
    expect(sealing(held).title).toBe('Play at least three notes')
    expect(held.all().filter((h) => h.props['data-pad'] !== undefined)).toHaveLength(26)
  })
})
