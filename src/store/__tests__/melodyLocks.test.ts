/**
 * melodyLocks.test.ts: a chest or a door sealed to a melody: made at its
 * place, kept on this device before anything goes out, edited and moved with
 * no playing, and never made where they are off. The tunes are made up for these
 * tests. Relays are mocked; no network.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}

const relay = vi.hoisted(() => ({ events: [] as Array<{ id: string; kind: number; pubkey: string; created_at: number; tags: string[][]; content: string }> }))
vi.mock('../../lib/relay', () => {
  const answer = async (f: { kinds?: number[]; authors?: string[]; '#d'?: string[] }): Promise<unknown[]> => relay.events.filter((e) => (!f.kinds || f.kinds.includes(e.kind)) && (!f.authors || f.authors.includes(e.pubkey)) && (!f['#d'] || f['#d'].includes(e.tags.find((t) => t[0] === 'd')?.[1] ?? '')))
  return {
    publishMany: vi.fn(async (_r: string[], ev: (typeof relay.events)[number]) => {
      const d = ev.tags.find((t) => t[0] === 'd')?.[1]
      if (ev.kind >= 30000 && ev.kind < 40000) relay.events = relay.events.filter((e) => !(e.kind === ev.kind && e.pubkey === ev.pubkey && e.tags.find((t) => t[0] === 'd')?.[1] === d))
      relay.events.push(ev)
      return { ok: true }
    }),
    query: vi.fn(answer),
    queryAny: vi.fn((_r: string[], f: Parameters<typeof answer>[0]) => answer(f)),
    queryChecked: vi.fn(async (f: Parameters<typeof answer>[0]) => ({ events: await answer(f), trouble: null })),
    queryEach: vi.fn(async (f: Parameters<typeof answer>[0]) => [{ url: 'wss://relay.test', outcome: 'answered', events: await answer(f) }]),
    relaySet: vi.fn(() => ['wss://relay.test']),
  }
})

import { forgeKey, openWithSecret, plaintextWithSecret, readContents, rhythmWithSecret, sealEntries } from '../../lib/chests'
import { bagEntries, chestItemOf, HIDDEN_KIND } from '../../lib/hidden'
import { doorSecretWithKey } from '../../lib/doors'
import { lockOfHex } from '../../lib/locks'
import { melodyLock } from '../../lib/melody/keyClient'
import { regionKeyOffThread } from '../../lib/regionKeyOffThread'
import type { Position } from '../../lib/space'
import { doorSecret, resetDoorSecrets } from '../doorSecrets'
import { forceMelodyRelay, forceMelodySealing, melodyGoesOut, melodySealing, MELODY_KEEPS_BAG, MELODY_LIVE_BAG, MELODY_LOCAL_NOTE, MELODY_NOT_ON_RELAYS, MELODY_NOT_YET, MELODY_RELAY_READY, melodyWords, START_DOOR_TUNE, START_TUNE } from '../melodySeal'
import { melodyStartAsked, melodyStartIn, START_DOOR_NAME, START_NAME, startAtMelodyChest } from '../melodyStart'
import { bytesToHex, hexToBytes, type NostrEvent } from '../../lib/events'
import { sha256 } from '@noble/hashes/sha2.js'
import { newRecordKey, openShard, sealShard, shardContent } from '../../lib/hidesRecord'
import { AURORA_KIND } from '../../lib/aurora/auroraEntry'
import { publishMany, queryEach, relaySet } from '../../lib/relay'
import { MELODIES_PREFIX, NOT_KEPT, NOT_READ, keptMelody, type Melodies } from '../melodyKept'
import { decodeMelodies, LATEST_MS, MELODIES_D, planOf, recordOf, RECORD_CHARS, recoverMelodies, resetMelodySync, saveMelodies, SOONEST_MS, startMelodySync } from '../melodySync'
import { useBuilder } from '../useBuilder'
import { useCyberspace } from '../useCyberspace'
import { useInventory } from '../useInventory'
import { openedByHand, rememberOpened, resetOpenedChests } from '../useOpenedChests'
import { useStash } from '../../hud/stash'
import { MELODY_STAYS, positionOf, storedMine, useShards, type ChestLock, type MyDeployment } from '../useShards'

const S = () => useShards.getState()
const C = () => useCyberspace.getState()
const me = (): string => C().identity.pubkey
const CURSOR: Position = { x: (1n << 70n) + 0x1d3c5a7f0n, y: (1n << 60n) + 0x2b0n, z: (1n << 72n) + 0x7e0n }
const HEIGHT = 4
const TUNE = [72, 79, 73, 88]
const GAPS = [200, 410, 350]
const OTHER = [81, 74, 77]

const melody = (notes = TUNE, gaps = GAPS): ChestLock => ({ pubkey: '', label: 'a melody', kind: 'melody', melody: { notes, gaps } })
const chests = (): MyDeployment[] => S().mine.filter((d) => d.type === 'chest')
const named = (name: string): MyDeployment => chests().find((d) => d.chest?.name === name)!
const goTo = (p: Position): void => { useCyberspace.setState({ cursor: p, position: p, anchor: p }) }
const keep = (d: MyDeployment): ChestLock => ({ pubkey: d.chest!.lockPubkey, label: 'a melody', kind: 'melody' })

async function seal(name: string, lock: ChestLock, door = false, height = HEIGHT): Promise<MyDeployment | undefined> {
  if (door) S().startPlaceDoor()
  else S().startPlaceChest()
  S().setDeployHeight(height)
  S().placeChest()
  await S().sealPlacedChest({ name, lock, requires: 'a melody', contents: door ? [] : [{ kind: 'message', text: 'inside' }] })
  return named(name)
}

/** What a finder reads with these notes, where the chest stands: its region's key, whatever bag it is in. */
async function played(d: MyDeployment, notes: number[]): Promise<string[] | null> {
  const chest = chestItemOf(d.inner)!
  if (!chest.melody) return null
  const place = (await regionKeyOffThread(positionOf(d), d.height, 20)).key
  const made = await melodyLock(notes, place, chest.melody.salt)
  if (made?.lock.pubkey !== chest.lockPubkey) return null
  if (chest.door !== undefined) return [doorSecretWithKey(chest, made.lock.secretHex)!]
  return readContents(openWithSecret(chest, made.lock.secretHex), d.inner.pubkey).map((e) => e.body.text ?? e.body.type)
}

beforeEach(() => {
  localStorage.clear()
  relay.events = []
  // As it ships.
  forceMelodySealing(null)
  forceMelodyRelay(null)
  resetMelodySync()
  resetDoorSecrets()
  resetOpenedChests()
  useShards.setState({ mine: [], deleted: {}, deletedBags: {}, discovered: {}, pending: null, chestBack: null, deployHeight: 0, deployUnit: 0, deployTurn: [0, 0, 0], deployStatus: 'idle', deployError: null, selectedSecret: null, deployLeaveOut: [], deployRoomSnap: null, deployInto: null, placedLast: null })
  useBuilder.getState().exit()
  useStash.getState().close()
  useInventory.setState({ owner: me(), items: {}, storage: 'memory' })
  useCyberspace.setState({ live: false, position: CURSOR, anchor: CURSOR, cursor: CURSOR, spectate: null, exploreIndex: null, transit: null })
  vi.restoreAllMocks()
  vi.spyOn(console, 'warn').mockImplementation(() => { /* IndexedDB is absent here */ })
})

describe('melody locks are on', () => {
  it('on every page: production, a preview, and anywhere else it is served', () => {
    expect(MELODY_RELAY_READY).toBe(true)
    for (const [hostname, vercel] of [['www.onosendai.tech', 'production'], ['onosendai-abc.vercel.app', 'preview'], ['elsewhere.example', '']]) {
      vi.stubGlobal('location', { hostname, search: '' })
      vi.stubEnv('DEV', false)
      vi.stubEnv('VITE_VERCEL_ENV', vercel)
      try { expect([melodySealing(), melodyGoesOut()]).toEqual([true, true]) } finally { vi.unstubAllGlobals(); vi.unstubAllEnvs() }
    }
  })

  it('?melody=1 on a preview puts its chest down LOCAL: nothing of it goes to a relay', async () => {
    useCyberspace.setState({ live: true })
    const id = await startAtMelodyChest(me())
    expect(id).not.toBeNull()
    await new Promise((r) => setTimeout(r, 200))
    expect(C().live).toBe(false)
    expect(chests().map((d) => [d.chest!.name, d.chest!.door !== undefined, d.published])).toEqual([[START_NAME, false, false], [START_DOOR_NAME, true, false]])
    expect(relay.events.filter((e) => e.kind === HIDDEN_KIND || e.tags.some((t) => t[1] === MELODIES_D))).toEqual([])
  })

  it('?melody=1 makes none where you have things on the relays: it would go out with them', async () => {
    useCyberspace.setState({ live: true })
    expect((await seal('Plain', { pubkey: forgeKey('Key').itemPubkey, label: 'Key' }))!.published).toBe(true)
    S().cancelDeploy()
    const before = [...relay.events]
    expect(await startAtMelodyChest(me())).toBeNull()
    expect(chests()).toHaveLength(1)
    expect(relay.events).toEqual(before)
  })
})

describe('sealing to a melody', () => {
  it('opens to those notes there, and to no others; the chest says how many and never which', async () => {
    const d = (await seal('Tune', melody()))!
    expect(S().deployError).toBeNull()
    const asks = d.inner.tags.filter((t) => t[0] === 'melody')
    expect(asks).toEqual([['melody', '1', '4', expect.stringMatching(/^[0-9a-f]{32}$/)]])
    expect(await played(d, TUNE)).toEqual(['inside'])
    expect(await played(d, [...TUNE.slice(0, 3), 89])).toBeNull()
    expect(d.inner.tags.flat().join(' ')).not.toContain(TUNE.join(' '))
  })

  it('no note and no rhythm goes out in the open, nor inside the bag to those who stand there', async () => {
    useCyberspace.setState({ live: true })
    const d = (await seal('Tune', melody()))!
    expect(d.published).toBe(true)
    expect(await saveMelodies(me())).toBe(true)
    const bag = relay.events.find((e) => e.kind === HIDDEN_KIND) as NostrEvent
    const inside = await bagEntries(bag, hexToBytes(d.keyHex))
    expect(JSON.stringify(inside)).toContain(d.chest!.lockPubkey)
    for (const text of [JSON.stringify(relay.events), JSON.stringify(inside)]) {
      for (const form of [TUNE.join(','), TUNE.join(' '), TUNE.map((n) => n.toString(16)).join(''), GAPS.join(','), GAPS.join(' ')]) expect(text).not.toContain(form)
    }
  })

  it('two chests with one tune at one spot have two locks', async () => {
    const a = (await seal('One', melody()))!
    const b = (await seal('Two', melody()))!
    expect(a.chest!.lockPubkey).not.toBe(b.chest!.lockPubkey)
  })

  it('keeps the notes and the rhythm here first, and publishes nothing when it cannot', async () => {
    const d = (await seal('Tune', melody()))!
    expect(keptMelody(me(), d.chest!.lockPubkey)).toMatchObject({ notes: TUNE, gaps: GAPS })
    useCyberspace.setState({ live: true })
    const set = vi.spyOn(Object.getPrototypeOf(localStorage) === Object.prototype ? localStorage : Storage.prototype, 'setItem').mockImplementation((k: string) => { if (k.startsWith(MELODIES_PREFIX)) throw new Error('full') })
    await seal('Lost', melody())
    set.mockRestore()
    expect(S().deployError).toBe(NOT_KEPT)
    expect(named('Lost')).toBeUndefined()
    expect(relay.events).toEqual([])
  })

  it('is never made where they are off: a chest, a door, a new lock', async () => {
    const plain = forgeKey('Key')
    const d = (await seal('Plain', { pubkey: plain.itemPubkey, label: 'Key' }))!
    forceMelodySealing(false)
    useCyberspace.setState({ live: true })
    await seal('No', melody())
    expect(S().deployError).toBe(MELODY_NOT_YET)
    S().cancelDeploy()
    expect(await S().resealChest(d.eventId, { name: 'Plain', requires: '', lock: melody(), contents: [{ kind: 'message', text: 'x' }] })).toBe(MELODY_NOT_YET)
    expect(chests()).toEqual([d])
    expect(relay.events).toEqual([])
  })

  it('placed into a room, its lock is made with the region’s key, never the room’s', async () => {
    await seal('Door', { pubkey: forgeKey('Key').itemPubkey, label: 'Key' }, true)
    S().cancelDeploy()
    const d = (await seal('Tune', melody()))!
    expect(S().deployError).toBeNull()
    expect(d.room).toBeDefined()
    expect(d.keyHex).not.toBe('')
    expect(await played(d, TUNE)).toEqual(['inside'])
  })

  it('locks a door, whose room opens to it', async () => {
    const d = (await seal('Door', melody(), true))!
    expect(await played(d, TUNE)).toEqual([doorSecret(me(), d.eventId)])
  })
})

describe('changing one of yours, with no playing', () => {
  it('EDIT under the same melody reads what is inside and keeps the lock', async () => {
    const d = (await seal('Tune', melody()))!
    useShards.setState({ mine: S().mine.map((m) => ({ ...m, sealed: undefined })) })
    const inside = await S().chestEntries(d.eventId)
    expect(Array.isArray(inside)).toBe(true)
    expect(await S().resealChest(d.eventId, { name: 'Renamed', requires: 'hum it', lock: keep(d), contents: [...(inside as never[]).map((entry) => ({ kind: 'sealed' as const, entry, label: 'x', type: 'message' as const })), { kind: 'message', text: 'more' }] })).toBeNull()
    const now = named('Renamed')
    expect(now.chest!.melody).toEqual(d.chest!.melody)
    expect(await played(now, TUNE)).toEqual(['inside', 'more'])
  })

  it('a new melody makes a new lock: the old notes open nothing', async () => {
    const d = (await seal('Tune', melody()))!
    expect(await S().resealChest(d.eventId, { name: 'Tune', requires: '', lock: melody(OTHER, [100, 100]), contents: [{ kind: 'message', text: 'new' }] })).toBeNull()
    const now = named('Tune')
    expect(now.chest!.melody).toMatchObject({ count: 3 })
    expect(await played(now, TUNE)).toBeNull()
    expect(await played(now, OTHER)).toEqual(['new'])
  })

  it('MOVE to another region and height seals it again: the same notes open it there', async () => {
    const d = (await seal('Tune', melody()))!
    goTo({ ...CURSOR, x: CURSOR.x + (1n << 20n) })
    S().startMoveChest(d.eventId)
    S().setDeployHeight(HEIGHT + 2)
    await S().deploy()
    expect(S().deployError).toBeNull()
    expect(chests()).toHaveLength(1)
    const now = named('Tune')
    expect(now.chest!.lockPubkey).not.toBe(d.chest!.lockPubkey)
    expect(now.inner.tags.filter((t) => t[0] === 'melody')).toHaveLength(1)
    expect(await played(now, TUNE)).toEqual(['inside'])
    expect(keptMelody(me(), now.chest!.lockPubkey)?.gaps).toEqual(GAPS)
  })

  /** The chest as a newer app would have signed it, with these tags after its lock. */
  const newer = async (d: MyDeployment, more: string[][]): Promise<MyDeployment> => {
    const tags = d.inner.tags.flatMap((t) => (t[0] === 'lock' ? [t, ...more] : [t]))
    const inner = await C().signEvent({ kind: d.inner.kind, created_at: d.inner.created_at, content: d.inner.content, tags })
    const next: MyDeployment = { ...d, eventId: inner.id, inner, chest: chestItemOf(inner)! }
    useShards.setState({ mine: [next] })
    return next
  }

  it('sealed again elsewhere, its new melody stands where the old one did, and what a newer app wrote comes along', async () => {
    const d = await newer((await seal('Tune', melody()))!, [['x-later', 'one', 'two'], ['look', 'a kind of its own', 'ajar']])
    goTo({ ...CURSOR, x: CURSOR.x + (1n << 20n) })
    S().startMoveChest(d.eventId)
    await S().deploy()
    expect(S().deployError).toBeNull()
    const now = named('Tune')
    expect(now.chest!.lockPubkey).not.toBe(d.chest!.lockPubkey)
    expect(now.inner.tags.map((t) => t[0])).toEqual(d.inner.tags.map((t) => t[0]))
    const but = (x: MyDeployment) => x.inner.tags.filter((t) => !['C', 'lock', 'melody'].includes(t[0]))
    expect(but(now)).toEqual(but(d))
    expect(await played(now, TUNE)).toEqual(['inside'])
  })

  it('one with a second lock moves only where its melody still works: elsewhere it is refused, and no new lock is made', async () => {
    const d = await newer((await seal('Tune', melody()))!, [['lock', '1'.repeat(64), '2'.repeat(64)]])
    const kept = localStorage.getItem(MELODIES_PREFIX + me())
    goTo({ ...CURSOR, x: CURSOR.x + (1n << 20n) })
    S().startMoveChest(d.eventId)
    await S().deploy()
    expect(S().deployError).toBe(MELODY_STAYS)
    expect(chests()).toEqual([d])
    expect(localStorage.getItem(MELODIES_PREFIX + me())).toBe(kept)
    S().cancelDeploy()
    goTo({ ...CURSOR, x: CURSOR.x + 1n })
    S().startMoveChest(d.eventId)
    S().setDeployHeight(HEIGHT)
    await S().deploy()
    expect(S().deployError).toBeNull()
    expect(named('Tune').inner.tags.slice(1)).toEqual(d.inner.tags.slice(1))
    expect(await played(named('Tune'), TUNE)).toEqual(['inside'])
  })

  it('MOVE out of its region is refused where its notes are not kept, and nothing changes', async () => {
    const d = (await seal('Tune', melody()))!
    localStorage.removeItem(MELODIES_PREFIX + me())
    goTo({ ...CURSOR, x: CURSOR.x + (1n << 20n) })
    S().startMoveChest(d.eventId)
    await S().deploy()
    expect(S().deployError).toBe(MELODY_STAYS)
    expect(chests()).toEqual([d])
  })

  it('SEAL into a room of another height makes it a lock for that height', async () => {
    const d = (await seal('Tune', melody(), false, HEIGHT + 1))!
    const door = (await seal('Door', { pubkey: forgeKey('Key').itemPubkey, label: 'Key' }, true))!
    expect(await S().sealIntoRoom(door.eventId, [d.eventId])).toBeNull()
    const now = named('Tune')
    expect(now.room).toEqual({ doorId: door.eventId })
    expect(now.height).toBe(HEIGHT)
    expect(await played(now, TUNE)).toEqual(['inside'])
  })

  it('CONVERT TO DOOR keeps the melody; a new one on a door turns its room', async () => {
    const d = (await seal('Tune', melody()))!
    expect(await S().convertToDoor(d.eventId)).toBeNull()
    const door = named('Tune')
    const secret = doorSecret(me(), door.eventId)
    expect(await played(door, TUNE)).toEqual([secret])
    expect(await S().resealDoor(door.eventId, { name: 'Tune', requires: '', lock: melody(OTHER, []) })).toBeNull()
    const now = named('Tune')
    expect(await played(now, TUNE)).toBeNull()
    expect(await played(now, OTHER)).toEqual([doorSecret(me(), now.eventId)])
    expect(doorSecret(me(), now.eventId)).not.toBe(secret)
  })

  it('a tag an older tab dropped comes back from the kept melody at the next EDIT', async () => {
    const d = (await seal('Tune', melody()))!
    const inner = await C().signEvent({ kind: d.inner.kind, created_at: d.inner.created_at, content: d.inner.content, tags: d.inner.tags.filter((t) => t[0] !== 'melody') })
    useShards.setState({ mine: [{ ...d, eventId: inner.id, inner, chest: chestItemOf(inner)! }] })
    expect(await S().resealChest(inner.id, { name: 'Mended', requires: '', lock: keep(d), contents: [{ kind: 'message', text: 'still' }] })).toBeNull()
    expect(await played(named('Mended'), TUNE)).toEqual(['still'])
  })
})

describe('its rhythm, for who plays it open', () => {
  /** What somebody with only the notes finds of its time, where it stands. */
  const heard = async (d: MyDeployment, notes: number[]): Promise<number[] | null> => {
    const chest = chestItemOf(d.inner)!
    const made = await melodyLock(notes, (await regionKeyOffThread(positionOf(d), d.height, 20)).key, chest.melody!.salt)
    return rhythmWithSecret(chest, made!.lock.secretHex)
  }
  /** The chest as an app that knows no rhythm sealed it: the same lock, the same contents. */
  const without = async (d: MyDeployment): Promise<MyDeployment> => {
    const key = lockOfHex(keptMelody(me(), d.chest!.lockPubkey)!.key)!
    const list = (JSON.parse(plaintextWithSecret(d.chest!, key.secretHex)) as unknown[]).filter((e) => (e as unknown[])[0] !== 'rhythm')
    const again = sealEntries(list as never, d.chest!.lockPubkey)
    const inner = await C().signEvent({ kind: d.inner.kind, created_at: d.inner.created_at, content: again.payload, tags: d.inner.tags.map((t) => (t[0] === 'lock' ? ['lock', t[1], again.senderPubkey, ...t.slice(3)] : t)) })
    const next: MyDeployment = { ...d, eventId: inner.id, inner, chest: chestItemOf(inner)!, sealed: undefined }
    useShards.setState({ mine: S().mine.map((m) => (m.eventId === d.eventId ? next : m)) })
    return next
  }

  it('a chest and a door say it to the right notes, and the size of what is sealed says nothing', async () => {
    const chest = (await seal('Tune', melody()))!
    const even = (await seal('Even', melody(TUNE, [])))!
    const long = (await seal('Long', melody(TUNE, [1200, 1200, 1200])))!
    expect(await heard(chest, TUNE)).toEqual(GAPS)
    expect(await heard(even, TUNE)).toEqual([300, 300, 300])
    expect(await heard(chest, [...TUNE.slice(0, 3), 89])).toBeNull()
    expect(new Set([chest, even, long].map((d) => d.chest!.payload.length)).size).toBe(1)
    S().cancelDeploy()
    goTo({ ...CURSOR, x: CURSOR.x + (1n << 20n) })
    const door = (await seal('Door', melody(), true))!
    expect(await heard(door, TUNE)).toEqual(GAPS)
    // It is no thing: the maker's card and a finder's list what they did.
    expect(await S().chestEntries(chest.eventId)).toHaveLength(1)
  })

  it('MOVE to another region carries it along', async () => {
    await seal('Tune', melody())
    goTo({ ...CURSOR, x: CURSOR.x + (1n << 20n) })
    S().startMoveChest(named('Tune').eventId)
    await S().deploy()
    expect(S().deployError).toBeNull()
    expect(await heard(named('Tune'), TUNE)).toEqual(GAPS)
  })

  it('EDIT, a thing taken out, CONVERT TO DOOR and a new tune all carry it along', async () => {
    const d = (await seal('Tune', melody()))!
    useShards.setState({ mine: S().mine.map((m) => ({ ...m, sealed: undefined })) })
    const inside = await S().chestEntries(d.eventId) as never[]
    expect(await S().resealChest(d.eventId, { name: 'Tune', requires: '', lock: keep(d), contents: [...inside.map((entry) => ({ kind: 'sealed' as const, entry, label: 'x', type: 'message' as const })), { kind: 'message', text: 'more' }] })).toBeNull()
    expect(await heard(named('Tune'), TUNE)).toEqual(GAPS)
    // A thing taken out of it by its maker.
    const gone = ((await S().chestEntries(named('Tune').eventId)) as Array<{ id: string }>)[1].id
    useShards.setState({ discovered: { [gone]: { eventId: gone, chestId: named('Tune').eventId } as never } })
    expect(await S().removeFromChest(gone)).toBeNull()
    expect(await played(named('Tune'), TUNE)).toEqual(['inside'])
    expect(await heard(named('Tune'), TUNE)).toEqual(GAPS)
    expect(await S().convertToDoor(named('Tune').eventId)).toBeNull()
    expect(await heard(named('Tune'), TUNE)).toEqual(GAPS)
    expect(await S().resealDoor(named('Tune').eventId, { name: 'Tune', requires: '', lock: melody(OTHER, [500, 120]) })).toBeNull()
    expect(await heard(named('Tune'), OTHER)).toEqual([500, 120])
  })

  it('one sealed by an app that knows no rhythm: read as ever, and given one at the next EDIT', async () => {
    const d = await without((await seal('Tune', melody()))!)
    expect(await heard(d, TUNE)).toBeNull()
    expect(await played(d, TUNE)).toEqual(['inside'])
    const inside = await S().chestEntries(d.eventId) as never[]
    expect(await S().resealChest(d.eventId, { name: 'Tune', requires: '', lock: keep(d), contents: inside.map((entry) => ({ kind: 'sealed' as const, entry, label: 'x', type: 'message' as const })) })).toBeNull()
    expect(await heard(named('Tune'), TUNE)).toEqual(GAPS)
  })

  it('a device that keeps only its key takes the rhythm from inside, and keeps it at the next EDIT', async () => {
    const d = (await seal('Tune', melody()))!
    const lock = d.chest!.lockPubkey, all = JSON.parse(localStorage.getItem(MELODIES_PREFIX + me())!)
    delete all.m[lock].gaps
    localStorage.setItem(MELODIES_PREFIX + me(), JSON.stringify(all))
    useShards.setState({ mine: S().mine.map((m) => ({ ...m, sealed: undefined })) })
    const inside = await S().chestEntries(d.eventId) as never[]
    expect(await S().resealChest(d.eventId, { name: 'Tune', requires: '', lock: keep(d), contents: inside.map((entry) => ({ kind: 'sealed' as const, entry, label: 'x', type: 'message' as const })) })).toBeNull()
    expect(await heard(named('Tune'), TUNE)).toEqual(GAPS)
  })

  it('a chest locked to a key item has none', async () => {
    const key = forgeKey('Key')
    const d = (await seal('Plain', { pubkey: key.itemPubkey, label: 'Key' }))!
    expect(plaintextWithSecret(d.chest!, key.secretHex)).not.toContain('rhythm')
  })
})

describe('your melodies on your other devices', () => {
  it('go as one sealed record with no note readable, and come back where they are missing', async () => {
    useCyberspace.setState({ live: true })
    const d = (await seal('Tune', melody()))!
    expect(await saveMelodies(me())).toBe(true)
    const record = relay.events.find((e) => e.tags.some((t) => t[1] === MELODIES_D))!
    expect(record.tags.filter((t) => t[0] !== 'client')).toEqual([['d', MELODIES_D]])
    expect(record.content).not.toContain(d.chest!.lockPubkey)
    localStorage.removeItem(MELODIES_PREFIX + me())
    expect(keptMelody(me(), d.chest!.lockPubkey)).toBeNull()
    await recoverMelodies(me())
    expect(keptMelody(me(), d.chest!.lockPubkey)).toMatchObject({ notes: TUNE, gaps: GAPS })
  })

  it('a record that does not open is never written over', async () => {
    useCyberspace.setState({ live: true })
    const ev = await C().signEvent({ kind: 30078, created_at: 1, content: '1:nothing:readable', tags: [['d', MELODIES_D]] })
    relay.events.push(ev)
    await seal('Tune', melody())
    expect(await saveMelodies(me())).toBe(false)
    expect(relay.events.filter((e) => e.tags.some((t) => t[1] === MELODIES_D))).toEqual([ev])
  })
})

/** Your private record, as a relay has it. */
const record = (): (typeof relay.events)[number] | undefined => relay.events.find((e) => e.tags.some((t) => t[1] === MELODIES_D))
const writes = (): number => vi.mocked(publishMany).mock.calls.filter(([, e]) => e.tags.some((t) => t[1] === MELODIES_D)).length
/** Melodies made up by the number, the first the oldest. */
const many = (n: number): Melodies => Object.fromEntries(Array.from({ length: n }, (_, i) => {
  const hex = (seed: number, chars: number): string => bytesToHex(sha256(new TextEncoder().encode(`${seed}:${i}`))).slice(0, chars)
  return [hex(1, 64), { key: hex(2, 64), salt: hex(3, 32), notes: Array.from({ length: 16 }, (_x, j) => 72 + ((i * 31 + j * 17) % 25)), gaps: Array.from({ length: 15 }, (_x, j) => 100 + ((i * 131 + j * 977) % 900)), at: 1000 + i }]
}))

describe('what the record gives away', () => {
  it('is one size, whether it holds one melody or two hundred, a short one or a long', async () => {
    expect([0, 1, 40, 150].map((n) => recordOf(many(n)).text.length)).toEqual([RECORD_CHARS, RECORD_CHARS, RECORD_CHARS, RECORD_CHARS])
    useCyberspace.setState({ live: true })
    await seal('One', melody([72, 74, 76], [200, 200]))
    expect(await saveMelodies(me())).toBe(true)
    const one = record()!
    await seal('Two', melody())
    expect(await saveMelodies(me())).toBe(true)
    expect(record()!.id).not.toBe(one.id)
    expect(record()!.content.length).toBe(one.content.length)
  })

  it('past what it holds, the newest are in it, and it is not written again for the rest', async () => {
    const all = many(400)
    const { text, holds } = recordOf(all)
    expect(text).toHaveLength(RECORD_CHARS)
    const kept = Object.keys(holds).length
    expect(kept).toBeGreaterThan(150)
    expect(kept).toBeLessThan(400)
    expect(Math.min(...Object.values(holds).map((m) => m.at))).toBe(1000 + 400 - kept)
    expect(decodeMelodies(text)).toEqual(holds)
    localStorage.setItem(MELODIES_PREFIX + me(), JSON.stringify({ v: 1, m: all }))
    useCyberspace.setState({ live: true })
    expect(await saveMelodies(me())).toBe(true)
    const before = record()!.id
    expect(await saveMelodies(me())).toBe(true)
    expect(record()!.id).toBe(before)
  })
})

describe('when the record is written', () => {
  let stop = (): void => {}
  /** The app open from here on, its clock ours. */
  const open = (): void => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] }); stop = startMelodySync() }
  const pass = (ms: number): Promise<unknown> => vi.advanceTimersByTimeAsync(ms)
  const due = (): number => (planOf(me())?.due ?? NaN) - Date.now()
  beforeEach(() => { vi.mocked(publishMany).mockClear(); useCyberspace.setState({ live: true }) })
  afterEach(() => { stop(); stop = () => {}; vi.useRealTimers() })

  it('hours after the bag, never beside it, and then only looked at', async () => {
    const d = (await seal('Tune', melody()))!
    expect(d.published).toBe(true)
    open()
    expect(due()).toBeGreaterThanOrEqual(SOONEST_MS)
    expect(due()).toBeLessThanOrEqual(LATEST_MS)
    await pass(SOONEST_MS - 60_000)
    expect(record()).toBeUndefined()
    await pass(LATEST_MS)
    expect(record()).toBeDefined()
    expect(record()!.created_at * 1000 - d.createdAt * 1000).toBeGreaterThanOrEqual(SOONEST_MS - 60_000)
    await pass(5 * 86_400_000)
    expect(writes()).toBe(1)
  })

  it('a time past while the app was shut: within minutes of opening it, and not at once', async () => {
    await seal('Tune', melody())
    open()
    stop()
    vi.setSystemTime(Date.now() + 3 * 86_400_000)
    stop = startMelodySync()
    await pass(20_000)
    expect(record()).toBeUndefined()
    await pass(5 * 60_000)
    expect(record()).toBeDefined()
  })

  it('a second lock puts it off again; one made here a moment ago holds it back too', async () => {
    stop = startMelodySync()
    await seal('One', melody())
    const lock = named('One').chest!.lockPubkey
    localStorage.setItem(`onosendai:melodies-out:${me()}`, JSON.stringify({ due: Date.now() - 1, locks: [lock], id: '' }))
    await seal('Two', melody(OTHER, []))
    expect(due()).toBeGreaterThan(SOONEST_MS - 60_000)
    stop()
    // Due now, with both known: they were made seconds ago all the same.
    localStorage.setItem(`onosendai:melodies-out:${me()}`, JSON.stringify({ due: Date.now() - 1, locks: chests().map((d) => d.chest!.lockPubkey), id: '' }))
    open()
    await pass(5 * 60_000)
    expect(record()).toBeUndefined()
    expect(due()).toBeGreaterThan(0)
    await pass(3 * SOONEST_MS)
    expect(record()).toBeDefined()
  })

  it('a chest sealed in LOCAL and put LIVE later is in it; one that stays LOCAL asks for nothing', async () => {
    useCyberspace.setState({ live: false })
    stop = startMelodySync()
    const d = (await seal('Tune', melody()))!
    useCyberspace.setState({ live: true })
    expect(planOf(me())).toBeNull()
    expect(await S().broadcast(d.lookupId)).toBe(true)
    expect(planOf(me())?.locks).toEqual([d.chest!.lockPubkey])
    stop()
    open()
    await pass(LATEST_MS + SOONEST_MS)
    expect(record()).toBeDefined()
  })

  it('no relay took it: tried again within the hour', async () => {
    await seal('Tune', melody())
    open()
    await pass(due() - 1)
    vi.mocked(publishMany).mockResolvedValueOnce({ ok: false, reason: 'down' })
    await pass(1000)
    expect(writes()).toBe(1)
    expect(record()).toBeUndefined()
    await pass(SOONEST_MS)
    expect(record()).toBeDefined()
  })

  describe('with a relay that does not answer', () => {
    const DAY = 86_400_000
    /** What the second relay holds; and whether each answers a read. A write reaches it either way. */
    let other: NostrEvent[] = []
    let up = { first: true, second: true }
    beforeEach(() => {
      other = []
      up = { first: true, second: true }
      vi.mocked(relaySet).mockImplementation(() => ['wss://relay.test', 'wss://other.test'])
      const ask = vi.mocked(queryEach).getMockImplementation()!
      const send = vi.mocked(publishMany).getMockImplementation()!
      const down = (url: string) => ({ url, outcome: 'unreachable' as const, reason: 'down', events: [] })
      const isRecord = (e: { tags: string[][] }): boolean => e.tags.some((t) => t[1] === MELODIES_D)
      vi.mocked(queryEach).mockImplementation(async (f, ...rest) => {
        if (!f['#d']?.includes(MELODIES_D)) return ask(f, ...rest)
        return [...(up.first ? await ask(f) : [down('wss://relay.test')]), up.second ? { url: 'wss://other.test', outcome: 'answered' as const, reason: '', events: other } : down('wss://other.test')]
      })
      vi.mocked(publishMany).mockImplementation(async (to, e, ...rest) => {
        if (!isRecord(e)) return send(to, e, ...rest)
        if (to.includes('wss://other.test')) other = [e]
        if (to.includes('wss://relay.test')) await send(to, e, ...rest)
        return { ok: true }
      })
      return () => { vi.mocked(relaySet).mockImplementation(() => ['wss://relay.test']); vi.mocked(queryEach).mockImplementation(ask); vi.mocked(publishMany).mockImplementation(send) }
    })
    /** A record another device of yours wrote, under a record key of its own. */
    const fromElsewhere = async (all: Melodies, createdAt: number): Promise<NostrEvent> => {
      const key = newRecordKey()
      return C().signEvent({ kind: 30078, created_at: createdAt, tags: [['d', MELODIES_D]], content: sealShard(recordOf(all).text, key, await C().selfCrypto().nip44Encrypt!(bytesToHex(key))) })
    }
    const inRecord = async (e: { content: string }): Promise<string[]> => {
      const { wrapped, body } = shardContent(e.content)!
      return Object.keys(decodeMelodies(openShard(body, hexToBytes(await C().selfCrypto().nip44Decrypt!(wrapped))))).sort()
    }

    it('waits three days for it, then goes on without it', async () => {
      await seal('Tune', melody())
      up.second = false
      open()
      await pass(due() + 1000)
      expect(Object.keys(planOf(me())!.silent)).toEqual(['wss://other.test'])
      await pass(3 * DAY - 60_000)
      expect(writes()).toBe(0)
      await pass(2 * 3_600_000)
      expect(record()).toBeDefined()
      expect(writes()).toBe(1)
      expect(other).toEqual([])
      // Back with nothing: it is given the record as it stands.
      up.second = true
      await pass(3 * DAY)
      expect(other).toEqual([record()])
    })

    it('counts days, not tries: two on the first, the app shut, and one on opening it are not enough', async () => {
      await seal('Tune', melody())
      up.second = false
      open()
      vi.setSystemTime(Math.ceil(Date.now() / DAY) * DAY)
      localStorage.setItem(`onosendai:melodies-out:${me()}`, JSON.stringify({ ...planOf(me()), due: Date.now() + 2 * 3_600_000 }))
      stop()
      stop = startMelodySync()
      await pass(4 * 3_600_000)
      stop()
      vi.setSystemTime(Date.now() + 4 * DAY)
      stop = startMelodySync()
      await pass(3 * 3_600_000)
      expect(planOf(me())!.silent['wss://other.test'].days).toBe(2)
      expect(writes()).toBe(0)
      await pass(DAY)
      expect(writes()).toBe(1)
    })

    it('one that is silent to the read and would take the write is sent nothing: what only it holds is never lost', async () => {
      const mine = (await seal('Tune', melody()))!.chest!.lockPubkey
      const theirs = many(3)
      const only = await fromElsewhere(theirs, 1000)
      other = [only]
      up.second = false
      open()
      await pass(due() + 5 * DAY)
      expect(await inRecord(record()!)).toEqual([mine])
      expect(other).toEqual([only])
      up.second = true
      await pass(3 * DAY)
      expect(await inRecord(record()!)).toEqual([mine, ...Object.keys(theirs)].sort())
      expect(other.map((e) => e.id)).toEqual([record()!.id])
    })

    it('one that answers within them ends the wait, and is counted from nothing the next time', async () => {
      await seal('Tune', melody())
      up.second = false
      open()
      await pass(due() + 2 * DAY)
      expect(writes()).toBe(0)
      up.second = true
      await pass(2 * 3_600_000)
      expect(writes()).toBe(1)
      expect(planOf(me())!.silent).toEqual({})
    })

    it.each([['newer', 10 * DAY], ['older', -10 * DAY]])('back with a %s copy from another device: both sets end up in the record, on both relays', async (_age, by) => {
      const mine = (await seal('Tune', melody()))!.chest!.lockPubkey
      const theirs = many(3)
      up.second = false
      open()
      await pass(due() + 3 * DAY + 2 * 3_600_000)
      expect(await inRecord(record()!)).toEqual([mine])
      other = [await fromElsewhere(theirs, record()!.created_at + Math.floor(by / 1000))]
      up.second = true
      await pass(3 * DAY)
      const both = [mine, ...Object.keys(theirs)].sort()
      expect(await inRecord(record()!)).toEqual(both)
      expect(other.map((e) => e.id)).toEqual([record()!.id])
      expect(Object.keys(theirs).every((lock) => !!keptMelody(me(), lock)?.notes)).toBe(true)
    })

    it('while none answers at all, it keeps waiting, however long', async () => {
      await seal('Tune', melody())
      up = { first: false, second: false }
      open()
      await pass(due() + 10 * DAY)
      expect(writes()).toBe(0)
      expect(planOf(me())!.silent).toEqual({})
      up = { first: true, second: true }
      await pass(2 * 3_600_000)
      expect(record()).toBeDefined()
    })
  })

  it('an older copy written over it: this device puts back what is missing, and keeps what the other had', async () => {
    const one = (await seal('One', melody()))!.chest!.lockPubkey
    expect(await saveMelodies(me())).toBe(true)
    const older = record()!
    const two = (await seal('Two', melody(OTHER, [])))!.chest!.lockPubkey
    open()
    await pass(LATEST_MS)
    expect(record()!.id).not.toBe(older.id)
    relay.events = [...relay.events.filter((e) => e !== record()), older]
    await pass(2 * 86_400_000 + SOONEST_MS)
    vi.useRealTimers()
    localStorage.removeItem(MELODIES_PREFIX + me())
    await recoverMelodies(me())
    expect([one, two].map((lock) => !!keptMelody(me(), lock)?.notes)).toEqual([true, true])
  })
})

describe('a list of melodies this build cannot read', () => {
  it.each(['junk', '{"v":2,"m":{}}', '{"v":1}'])('%s is never written over: sealing says so', async (text) => {
    localStorage.setItem(MELODIES_PREFIX + me(), text)
    useCyberspace.setState({ live: true })
    expect(await seal('Tune', melody())).toBeUndefined()
    expect(S().deployError).toBe(NOT_READ)
    expect(await saveMelodies(me())).toBe(false)
    expect(localStorage.getItem(MELODIES_PREFIX + me())).toBe(text)
    expect(relay.events).toEqual([])
  })
})

describe('the preview’s test chest never goes to a relay, LIVE on or not', () => {
  beforeEach(() => {
    vi.stubGlobal('location', { hostname: 'onosendai-abc.vercel.app', search: '' })
    vi.stubEnv('VITE_VERCEL_ENV', 'preview')
  })
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })
  const placed = async (): Promise<MyDeployment> => {
    await startAtMelodyChest(me())
    S().selectSecret(null)
    useCyberspace.setState({ live: true })
    return chests()[0]
  }

  it('not by LIVE on its card, after a reload either', async () => {
    const d = await placed()
    for (const _ of [0, 1]) {
      expect(await S().broadcast(d.lookupId)).toBe(false)
      expect(S().broadcastError).toBe(melodyWords().note)
      useShards.setState({ mine: JSON.parse(storedMine(S().mine)) as MyDeployment[] })
    }
    expect(relay.events).toEqual([])
  })

  it('not with something placed beside it, nor renamed or moved', async () => {
    const d = await placed()
    goTo(positionOf(d))
    await seal('Beside', { pubkey: forgeKey('Key').itemPubkey, label: 'Key' })
    expect(S().deployError).toBe(melodyWords().keepsBag)
    S().cancelDeploy()
    expect(await S().resealChest(d.eventId, { name: 'Renamed', requires: '', lock: keep(d), contents: [{ kind: 'message', text: 'x' }] })).toBeNull()
    goTo({ ...CURSOR, x: CURSOR.x + (1n << 20n) })
    S().startMoveChest(named('Renamed').eventId)
    await S().deploy()
    expect(S().deployError).toBeNull()
    expect(await played(named('Renamed'), START_TUNE.notes)).toEqual(['x'])
    expect(chests().map((c) => c.published)).toEqual([false, false])
    expect(relay.events).toEqual([])
  })

  it('nor made a door, by itself or by LIVE on its card then', async () => {
    const d = await placed()
    expect(await S().convertToDoor(d.eventId)).toBeNull()
    const door = chests()[0]
    expect(door.chest?.door).toBe(HEIGHT)
    expect(await S().broadcast(door.lookupId)).toBe(false)
    expect(S().broadcastError).toBe(melodyWords().note)
    expect(S().mine.map((r) => r.published)).toEqual(S().mine.map(() => false))
    expect(relay.events).toEqual([])
  })

  it('any other tune sealed on a preview goes out as it would anywhere', async () => {
    await placed()
    goTo({ ...CURSOR, x: CURSOR.x + (1n << 20n) })
    expect(await seal('Tune', melody())).toMatchObject({ published: true })
  })
})

describe('switched off, a melody lock stays on this device, LIVE or not', () => {
  const key = (name = 'Key'): ChestLock => ({ pubkey: forgeKey(name).itemPubkey, label: name })
  const melodyOut = (): boolean => relay.events.length > 0
  beforeEach(() => {
    forceMelodySealing(true)
    forceMelodyRelay(false)
    useCyberspace.setState({ live: true })
  })

  it('SEAL a chest or a door, MOVE it, EDIT it: nothing at all goes to a relay, the record of its notes included', async () => {
    const d = (await seal('Tune', melody()))!
    expect(S().deployError).toBeNull()
    expect(d.published).toBe(false)
    expect(await seal('Door', melody(OTHER, []), true, HEIGHT + 1)).toMatchObject({ published: false })
    goTo({ ...CURSOR, x: CURSOR.x + (1n << 20n) })
    S().startMoveChest(d.eventId)
    await S().deploy()
    expect(S().deployError).toBeNull()
    const now = named('Tune')
    expect(now).toMatchObject({ published: false })
    expect(await played(now, TUNE)).toEqual(['inside'])
    expect(await S().resealChest(now.eventId, { name: 'Tune', requires: '', lock: melody(OTHER, []), contents: [{ kind: 'message', text: 'new' }] })).toBeNull()
    expect(await saveMelodies(me())).toBe(false)
    expect(melodyOut()).toBe(false)
  })

  it('LIVE on its card says why, and sends nothing', async () => {
    const d = (await seal('Tune', melody()))!
    expect(await S().broadcast(d.lookupId)).toBe(false)
    expect(S()).toMatchObject({ broadcastError: MELODY_LOCAL_NOTE, broadcastFailed: d.lookupId })
    expect(melodyOut()).toBe(false)
  })

  it('never joins things on the relays, and nothing bound for them joins it', async () => {
    await seal('Plain', key())
    expect(named('Plain').published).toBe(true)
    const before = [...relay.events]
    await seal('Tune', melody())
    expect(S().deployError).toBe(MELODY_LIVE_BAG)
    expect(named('Tune')).toBeUndefined()
    expect(relay.events).toEqual(before)
    S().cancelDeploy()
    goTo({ ...CURSOR, x: CURSOR.x + (1n << 20n) })
    expect(await seal('Tune', melody())).toMatchObject({ published: false })
    await seal('Beside', key('Other'))
    expect(S().deployError).toBe(MELODY_KEEPS_BAG)
    expect(relay.events).toEqual(before)
    S().cancelDeploy()
    // LOCAL, they stand together.
    useCyberspace.setState({ live: false })
    expect(await seal('Beside', key('Other'))).toMatchObject({ published: false })
  })

  it('a chest or door already on the relays takes no melody, and no room there takes one', async () => {
    const d = (await seal('Plain', key()))!
    const door = (await seal('Door', key('Gold'), true, HEIGHT + 1))!
    expect([d.published, door.published]).toEqual([true, true])
    const before = [...relay.events]
    expect(await S().resealChest(d.eventId, { name: 'Plain', requires: '', lock: melody(), contents: [{ kind: 'message', text: 'x' }] })).toBe(MELODY_NOT_ON_RELAYS)
    expect(await S().resealDoor(door.eventId, { name: 'Door', requires: '', lock: melody() })).toBe(MELODY_NOT_ON_RELAYS)
    expect(relay.events).toEqual(before)
  })

  it('a write that never asked, an Aurora in the same bag, is stopped at the bag', async () => {
    const d = (await seal('Tune', melody()))!
    const entry = await C().signEvent({ kind: AURORA_KIND, created_at: 1, content: '', tags: [] })
    const key = hexToBytes(d.keyHex)
    expect(await S().writeAurora(entry, key, d.lookupId, { at: positionOf(d), plane: d.plane })).toEqual({ published: false, reason: MELODY_LOCAL_NOTE })
    expect(melodyOut()).toBe(false)
  })

  it('?melody=1 is heard on a preview, and never on production, whatever address it is served from', () => {
    const page = (hostname: string, vercel: string): boolean => {
      vi.stubGlobal('location', { hostname, search: '?melody=1' })
      vi.stubEnv('DEV', false)
      vi.stubEnv('VITE_VERCEL_ENV', vercel)
      try { return melodyStartAsked() } finally { vi.unstubAllGlobals(); vi.unstubAllEnvs() }
    }
    expect(page('onosendai-git-melody-locks.vercel.app', 'preview')).toBe(true)
    expect([page('www.onosendai.tech', 'production'), page('onosendai.tech', 'production'), page('www.onosendai.tech', 'preview'), page('onosendai-abc.vercel.app', 'production')]).toEqual([false, false, false, false])
  })

  it('?melody=1 stands you by a chest and a door, the chest\'s card up, never makes a second, and shuts them again at the next visit', async () => {
    expect([melodyStartIn('?melody=1'), melodyStartIn('?melody=0'), melodyStartIn('')]).toEqual([true, false, false])
    const id = await startAtMelodyChest(me())
    expect(S().selectedSecret).toBe(id)
    expect(id).toBe(named(START_NAME).eventId)
    expect(await played(named(START_NAME), START_TUNE.notes)).toEqual(['Well played.'])
    expect(await played(named(START_DOOR_NAME), START_DOOR_TUNE.notes)).not.toBeNull()
    for (const d of chests()) { rememberOpened(me(), d.eventId, d.chest!.lockPubkey, []); expect(openedByHand(me(), d.eventId, d.chest!.lockPubkey)).toBe(true) }
    S().selectSecret(null)
    expect(await startAtMelodyChest(me())).toBe(id)
    expect(chests()).toHaveLength(2)
    for (const d of chests()) expect(openedByHand(me(), d.eventId, d.chest!.lockPubkey)).toBe(false)
    expect(S().selectedSecret).toBe(id)
    expect(melodyOut()).toBe(false)
  })

  it('the hold lifted sends nothing by itself, not after a reload nor an EDIT: LIVE on its card is what sends it', async () => {
    const d = (await seal('Tune', melody()))!
    expect(await saveMelodies(me())).toBe(false)
    forceMelodyRelay(true)
    useShards.setState({ mine: JSON.parse(storedMine(S().mine)) as MyDeployment[] })
    await new Promise((r) => setTimeout(r, 50))
    expect(await S().resealChest(d.eventId, { name: 'Tune', requires: '', lock: keep(d), contents: [{ kind: 'message', text: 'inside' }] })).toBeNull()
    expect(named('Tune').published).toBe(false)
    expect(relay.events.map((e) => e.kind)).toEqual([])
    expect(await S().broadcast(d.lookupId)).toBe(true)
    expect(named('Tune').published).toBe(true)
    expect((await onRelay(named('Tune')))?.tags.filter((t) => t[0] === 'melody')).toHaveLength(1)
  })

  it('the hold lifted, something placed beside it LIVE takes it along, as it does anything LOCAL in that bag', async () => {
    const d = (await seal('Tune', melody()))!
    forceMelodyRelay(true)
    await seal('Beside', key('Other'))
    expect(S().deployError).toBeNull()
    expect(await onRelay(d)).toBeDefined()
  })
})

/** The chest as the bag on the relay has it, or undefined. */
async function onRelay(d: MyDeployment): Promise<{ id: string; tags: string[][] } | undefined> {
  const bag = relay.events.find((e) => e.kind === HIDDEN_KIND && e.tags.some((t) => t[0] === 'd' && t[1] === d.lookupId))
  if (!bag) return undefined
  return (await bagEntries(bag as NostrEvent, hexToBytes(d.keyHex))).find((e) => !Array.isArray(e) && e.id === d.eventId) as { id: string; tags: string[][] } | undefined
}

// The hold is on what no relay has. One that is out there already is signed and published again in both states, and must
// go out with every tag, or nobody opens it again.
describe.each([['on, as this ships', null], ['switched off', false]] as const)('a melody chest on the relays already, published again: %s', (_state, out) => {
  const LATER = ['x-later', 'one', 'two']
  /** Sealed LOCAL, given a tag of a newer client's, and put LIVE: then the hold is as the state says. */
  const there = async (): Promise<MyDeployment> => {
    const made = (await seal('Tune', melody()))!
    const inner = await C().signEvent({ kind: made.inner.kind, created_at: made.inner.created_at, content: made.inner.content, tags: [...made.inner.tags.filter((t) => t[0] !== '-'), LATER, ['-']] })
    useShards.setState({ mine: S().mine.map((m) => (m.eventId === made.eventId ? { ...m, eventId: inner.id, inner, chest: chestItemOf(inner)! } : m)) })
    useCyberspace.setState({ live: true })
    expect(await S().broadcast(made.lookupId)).toBe(true)
    forceMelodyRelay(out)
    return named('Tune')
  }
  /** Out again as another event, its melody and its later tag as they were, and the same notes open it. */
  const keptAll = async (before: MyDeployment, now: MyDeployment): Promise<void> => {
    expect(now.eventId).not.toBe(before.eventId)
    expect(now.published).toBe(true)
    const extras = (tags: string[][]): string[][] => tags.filter((t) => t[0] === 'melody' || t[0] === 'x-later')
    expect(extras(before.inner.tags)).toHaveLength(2)
    expect(extras((await onRelay(now))!.tags)).toEqual(extras(before.inner.tags))
    expect(await played(now, TUNE)).not.toBeNull()
  }

  it('EDIT keeps every tag', async () => {
    const d = await there()
    expect(await S().resealChest(d.eventId, { name: 'After', requires: '', lock: keep(d), contents: [{ kind: 'message', text: 'new' }] })).toBeNull()
    await keptAll(d, named('After'))
  })

  it('MOVE inside its region keeps every tag', async () => {
    const d = await there()
    goTo({ ...CURSOR, x: CURSOR.x + 1n })
    S().startMoveChest(d.eventId)
    S().setDeployHeight(HEIGHT)
    await S().deploy()
    expect(S().deployError).toBeNull()
    await keptAll(d, named('Tune'))
  })

  it('HIDE AGAIN keeps every tag', async () => {
    const d = await there()
    relay.events = []
    useShards.setState({ mine: S().mine.map((m) => ({ ...m, goneFrom: 1 })) })
    expect(await S().hideAgain(d.eventId)).toBeNull()
    await keptAll(d, named('Tune'))
  })

  it('something else placed in its bag leaves it as it was, to the byte', async () => {
    const d = await there()
    S().startDeployMessage('neighbour')
    S().setDeployHeight(HEIGHT)
    await S().deploy()
    expect(S().deployError).toBeNull()
    const now = await onRelay(d)
    expect(JSON.stringify(now?.tags)).toBe(JSON.stringify(d.inner.tags))
  })
})
