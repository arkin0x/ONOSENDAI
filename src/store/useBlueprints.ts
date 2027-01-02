/**
 * useBlueprints.ts - the blueprints this identity holds, and the prizes it
 * has compiled and not yet taken.
 *
 * Blueprints are the core block economy (owner, 2026-11-26): a stand-alone
 * arrangement of blocks is the key to a prize. This store keeps, per identity
 * (lib/blueprint/blueprintDb.ts):
 *
 * - cards: blueprints made here in BUILD (MINE) and found in the world, in a
 *   chest or behind a door (HELD). Finding one never removes it for anyone
 *   else; the maker's signed record travels with every copy, so a finder who
 *   leaves it somewhere again is shown as "left here by" and the maker keeps
 *   the credit.
 * - records seen on this device, by lookup, which a smash asks first
 *   (lib/blueprint/smash.ts).
 * - toys: prizes compiled and waiting to be taken. The player picks each one
 *   (owner, 2026-11-27: "you choose which shards you take"): a toy waits in
 *   its orbit until it is taken, put away, or left behind, and stays in
 *   BUILT on this device until taken.
 *
 * A card is never deleted except from ARCHIVED, behind a confirmation
 * (owner, 2026-12-03: "a proper way to delete a blueprint out of the
 * archive"; hud/blueprint/BlueprintsModal.tsx BlueprintDelete). `remove`
 * takes it out of this identity's lists on this device and leaves a
 * tombstone in its row (blueprintDb.ts CardTombstone), so it stays gone after
 * a reload; `restore` is the UNDO line's way back, exactly as it was. Nothing
 * is published or retracted, nothing in the world moves, and the game's own
 * cards are never deleted (they would only come back from the inventory).
 */

import { create } from 'zustand'
import { useCyberspace } from './useCyberspace'
import { onSite, type TakenFrom } from './onSite'
import {
  claimToyRow, deleteToy, openBlueprintDb, TAKEN_FOR_MS, hasCardRow, readCards, readRecords, readTombstones, readToys, writeCards, writeRecords, writeTombstones, writeToys, addToysNew,
  isOwnDesign, type BlueprintCard, type CardTombstone, type OwnSecret, type RecordRow, type ToyRow,
} from '../lib/blueprint/blueprintDb'
import { readRecord, recordLookup } from '../lib/blueprint/format'
import { holdName, letGoOf } from '../lib/claimRow'
import { inventoryReread, prizeNoted, prizeRowKept } from './inventorySync'
import { needsVerify, verifyCard } from '../lib/blueprint/knownBuilds'
import type { NostrEvent } from '../lib/events'
import { noteMining } from './miningStats'
import { setCardHeld } from '../lib/inventory'
import { raiseBlueprintUnlock } from './blueprintUnlock'

/** What a screen reader hears when a found blueprint is taken (as the game's own: gameBlueprint.ts COMPILER_FOUND). */
export function foundWords(title?: string): string {
  const name = title?.trim()
  return name ? `You found the ${name} blueprint` : 'You found a blueprint'
}

interface BlueprintsState {
  owner: string
  /** The identity whose cards have been read from this device (load finished), or ''. */
  loadedFor: string
  cards: BlueprintCard[]
  /** This identity's deleted cards, by row key: when each was deleted (blueprintDb.ts CardTombstone). */
  gone: ReadonlyMap<string, CardTombstone>
  /** Prizes waiting to be taken (BUILT). */
  toys: ToyRow[]
  /** Toys put away from the scene this session (still in BUILT). */
  /** Card row keys the player has not looked at yet (the NEW mark). */
  fresh: ReadonlySet<string>
  load: (owner?: string) => Promise<void>
  /**
   * Your own designs from your other devices (store/designsSync.ts): `records` you signed, read from the relays, each
   * kept in MY DESIGNS unless a design with its lookup is held already (no second row) or this identity deleted it here;
   * and `secrets`, by lookup, the whole arrangement and key your private designs record carries, given to a design of
   * yours held without them, which then reads as one made here. Nothing is published. How many cards changed.
   */
  adoptOwn: (owner: string, records: readonly NostrEvent[], secrets: ReadonlyMap<string, OwnSecret>) => number
  /** Keep a blueprint this identity made (MINE). */
  addMade: (card: Omit<BlueprintCard, 'rowKey' | 'owner' | 'source' | 'at'>) => BlueprintCard
  /** The game's own blueprint (lib/blueprint/gameBlueprint.ts), kept like any card, marked NEW. */
  addGame: (card: Omit<BlueprintCard, 'rowKey' | 'owner' | 'source' | 'at'>) => BlueprintCard
  /**
   * Keep a blueprint found somewhere (HELD): the maker's record, and who left it there when that was someone else.
   * `from` is where it is taken from. Null when already held, or when you are not there (store/onSite.ts).
   */
  addFound: (record: NostrEvent, leftBy: string | undefined, from: TakenFrom) => BlueprintCard | null
  /** Records with this lookup: held cards first, then everything this device has seen. */
  recordsFor: (lookup: string) => Promise<NostrEvent[]>
  /** Remember records seen (from found cards or the relay). */
  remember: (records: NostrEvent[]) => void
  /** Prizes won: shown, and on the device. `show` false: on the device only (their owner is not the identity on screen). */
  addToys: (toys: ToyRow[], show?: boolean) => void
  /** Prizes won, on the device at once and not shown yet: addToys shows them, and writes nothing a second time. `after`: not before this (its blocks stored). */
  keepToys: (toys: ToyRow[], after?: Promise<unknown>) => Promise<boolean>
  /** Prizes of a smash whose page went before it stored them (lib/blueprint/smashLeft.ts): each stored once, whatever was stored or given already. False when that is not known, or storage failed. */
  addLeft: (owner: string, toys: ToyRow[]) => Promise<boolean>
  /** Take a waiting prize out of BUILT, here and on this device: true for the one caller, of every tab, that may give it. Then toyGiven, or returnToy. */
  claimToy: (rowKey: string) => Promise<boolean>
  /** A claimed prize is given and what it gave is stored: its row goes. */
  toyGiven: (rowKey: string) => void
  /** Put back a prize claimed and then not given. */
  returnToy: (toy: ToyRow) => void
  /** Put toys away from the scene (they stay in BUILT). */
  markSeen: (rowKeys?: string[]) => void
  /** One more build of a held blueprint. */
  noteBuilt: (lookup: string) => void
  archive: (rowKey: string, archived: boolean) => void
  /** Whether a card you made went to the relays when it was sealed (BlueprintTool after publishRecord). */
  markPublished: (rowKey: string, published: boolean) => void
  /**
   * DELETE from ARCHIVED: the card leaves this identity's lists on this
   * device, a tombstone kept in its row, and a hotbar slot pointing at it
   * empties. Refused (a sentence why) unless it is this identity's, archived,
   * and not the game's own. What went, for UNDO.
   */
  remove: (rowKey: string) => Removed | { refused: string }
  /** UNDO of a delete: the card back exactly as it was, and its hotbar slot if that is still empty. False once anything else holds its place. */
  restore: (removed: Removed) => boolean
  /** A game card's record drawn again (a newer look of its prize): everything else about the card stays, archived or not. */
  redrawGame: (rowKey: string, record: NostrEvent) => void
}

/** A card deleted, as UNDO needs it: the card exactly as it was, and the hotbar slot it was in (-1 for none). */
export interface Removed { card: BlueprintCard; slot: number }

/** DELETE on a card no longer archived: refused, never done. */
export const NOT_ARCHIVED = 'Archive it first. Only an archived blueprint can be deleted.'
/** DELETE on the game's own card: everyone has it, and the inventory would only give it back. */
export const GAME_NOT_DELETED = "Everyone has this one, so it can't be deleted. It would only come back."
/** DELETE on a card this identity does not hold (gone already, or another identity's). */
export const NOT_HELD = 'That blueprint is no longer held.'

/**
 * The hotbar's side of a delete (store/useTerrain.ts sets it: TERRAIN already
 * reads this store, so this store never imports TERRAIN). Slots are per device
 * and per identity; a slot only points at a card, so emptying it loses nothing.
 */
export interface CardSlots {
  forget: (rowKey: string, owner: string) => number
  /** UNDO: any emptying still waiting is called off, and the card goes back in slot `at` (-1: none) if that is still empty. */
  putBack: (rowKey: string, name: string, at: number, owner: string) => boolean
}
let slots: CardSlots = { forget: () => -1, putBack: () => false }
export function setCardSlots(s: CardSlots): void { slots = s }

/**
 * Whether `card` stands deleted under `gone`: a tombstone from when it was
 * held or later. Finding it again clears the tombstone (addFound), so a card
 * found after its delete comes back.
 */
function deletedBy(gone: ReadonlyMap<string, CardTombstone>, card: Pick<BlueprintCard, 'rowKey' | 'at'>): boolean {
  const t = gone.get(card.rowKey)
  return !!t && t.deleted >= card.at
}

/** `gone` without `rowKey`, or `gone` itself when it has none. */
function without(gone: ReadonlyMap<string, CardTombstone>, rowKey: string): ReadonlyMap<string, CardTombstone> {
  if (!gone.has(rowKey)) return gone
  const next = new Map(gone)
  next.delete(rowKey)
  return next
}

/**
 * The open connection, or null where there is none to be had. Kept only while it lives, as useSoundMutes.ts keeps its
 * own: one the browser drops (a phone, after a while in the background) or a newer build in another tab upgrades is let
 * go, and an open that failed is tried again next time.
 */
let db: Promise<IDBDatabase> | null = null
/** How long an open, or taking a prize, may go without an answer before it counts as failed. */
const WAIT_MS = 5000
function database(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null)
  if (!db) {
    const opening = openBlueprintDb().then((d) => {
      d.onversionchange = () => { d.close(); if (db === opening) db = null }
      d.onclose = () => { if (db === opening) db = null }
      return d
    })
    opening.catch(() => { if (db === opening) db = null })
    db = opening
  }
  const mine = db
  return inTime(mine).catch(() => { if (db === mine) db = null; return null })
}
function inTime<T>(p: Promise<T>): Promise<T> {
  return new Promise((yes, no) => {
    const t = setTimeout(() => no(new Error('IndexedDB did not answer in time')), WAIT_MS)
    p.then((v) => { clearTimeout(t); yes(v) }, (e: unknown) => { clearTimeout(t); no(e) })
  })
}

/** `run` on the open database and, when that fails, once more on a fresh connection: the kept one may be dead. Throws when there is none. */
async function onDb<T>(run: (d: IDBDatabase) => Promise<T>): Promise<T> {
  const d = await database()
  if (!d) throw new Error('No IndexedDB')
  try { return await run(d) } catch {
    try { d.close() } catch { /* already closed */ }
    db = null
    const again = await database()
    if (!again) throw new Error('No IndexedDB')
    return run(again)
  }
}

let watching = false
const now = (): number => Math.floor(Date.now() / 1000)

/** Whether it was written; if not, it is kept in memory for this session. */
async function persist(fn: (d: IDBDatabase) => Promise<void>): Promise<boolean> {
  return onDb(fn).then(() => true, () => false)
}

/** Prize rows written to the device: whether it landed. */
function storeToys(toys: ToyRow[]): Promise<boolean> {
  return persist(async (d) => { await writeToys(d, toys); for (const t of toys) { stored.add(t.rowKey); if (giving.has(t.rowKey)) prizeRowKept(t.rowKey) } })
}
/** Prize rows kept before they are shown (keepToys), by row key: their one write. */
const keeping = new Map<string, Promise<boolean>>()
/**
 * Prize rows a TAKE on this page has answered for (claimToy), until one is given back (returnToy): taken here, or found
 * taken or given elsewhere. A write of such a row that failed late is never made again, or the prize would be offered a
 * second time. Not what is on screen: a prize shown and then hidden by a change of identity still waits, and is stored.
 */
const answered = new Set<string>()

/** The game's cards this page wrote, by row key: whether each is on this device. */
const wrote = new Map<string, Promise<boolean>>()
function keepGameCard(card: BlueprintCard): Promise<boolean> {
  const done = persist((d) => writeCards(d, [card]))
  wrote.set(card.rowKey, done)
  return done
}

/**
 * Whether a game card held now is on this device, once that is known; one whose write failed is written once more.
 * Nothing may be marked as given on the strength of a card before this says so (store/useLadder.ts): a page closed in
 * between would leave the mark and no card.
 */
export async function gameCardKept(rowKey: string): Promise<boolean> {
  const done = wrote.get(rowKey)
  // Not written by this page: it was read from the device.
  if (!done) return !!heldCard(rowKey)
  if (await done) return true
  const card = heldCard(rowKey)
  return card ? keepGameCard(card) : false
}
const heldCard = (rowKey: string): BlueprintCard | undefined => useBlueprints.getState().cards.find((c) => c.rowKey === rowKey)

/**
 * Whether a game card never reached this device: not held, and its row was never written. The device is asked for the
 * row itself, since a list that could not be read is empty too. A deleted card leaves a tombstone, so it is not missing;
 * nor is anything while the device does not answer.
 */
export async function gameCardMissing(rowKey: string): Promise<boolean> {
  if (heldCard(rowKey) || await wrote.get(rowKey)) return false
  return onDb((d) => hasCardRow(d, rowKey)).then((there) => !there, () => false)
}

/** Whether a game card is on this device, given in another tab maybe. False while the device does not answer. */
export const gameCardThere = (rowKey: string): Promise<boolean> => onDb((d) => hasCardRow(d, rowKey)).catch(() => false)

/** Prizes known to be in this device's storage, where another tab may show them too. */
const stored = new Set<string>()
/** Whether a prize that goes into TERRAIN's inventory is noted there as given (inventorySync.ts); a shard goes to ITEMS, which holds one of it however often it is given. */
const notedOf = (t: ToyRow): ReturnType<typeof prizeNoted> => (t.prize.type === 'sno' ? 'no' : prizeNoted(t.owner, t.rowKey))

const toyLock = (rowKey: string): string => `onosendai:prize:${rowKey}`

/**
 * The prizes to show of those stored. One marked as taken is another tab's, on its way to the bag, or was left by a page
 * that died: given already when the inventory says so (its row goes), and otherwise shown again after a minute, by the
 * one tab that gets its mark. `again` is when (ms from now) to look again, null for never.
 */
async function waitingToys(d: IDBDatabase, rows: ToyRow[], here: ReadonlyArray<ToyRow>): Promise<{ toys: ToyRow[]; again: number | null }> {
  const toys: ToyRow[] = []
  let again: number | null = null
  for (const t of rows) {
    // This tab's own: on its way to the bag, or shown already.
    if (giving.has(t.rowKey) || here.some((x) => x.rowKey === t.rowKey)) continue
    const noted = notedOf(t)
    if (noted === 'stored') { void persist((x) => deleteToy(x, t.rowKey)); continue }
    // Given in this tab, or the inventory cannot be read just now and nothing is known: not shown.
    if (noted !== 'no') continue
    if (t.taken === undefined) { toys.push(t); continue }
    const age = Math.abs(Date.now() - t.taken)
    if (age < TAKEN_FOR_MS) { again = Math.min(again ?? Infinity, TAKEN_FOR_MS - age); continue }
    if (!await holdName(toyLock(t.rowKey))) continue
    const at = Date.now()
    if (await claimToyRow(d, t.rowKey, t.taken, at).catch(() => 'taken') === 'mine') toys.push({ ...t, taken: at })
    else letGoOf(toyLock(t.rowKey))
  }
  return { toys, again }
}

/** Prizes being taken this moment: a second tap waits for nothing and takes nothing. */
const claiming = new Set<string>()
/** Prizes this tab took and whose gain is not known to be stored yet. */
const giving = new Set<string>()

/** Memory of records seen while the database is unavailable. */
const seenMemory = new Map<string, NostrEvent>()

export const useBlueprints = create<BlueprintsState>((set, get) => ({
  owner: '',
  loadedFor: '',
  cards: [],
  gone: new Map(),
  toys: [],
  fresh: new Set(),

  load: async (owner) => {
    if (!watching) {
      watching = true
      useCyberspace.subscribe((s, prev) => { if (s.identity.pubkey !== prev.identity.pubkey) void get().load(s.identity.pubkey) })
    }
    const who = owner ?? useCyberspace.getState().identity.pubkey
    if (who !== get().owner) set({ owner: who, loadedFor: '', cards: [], gone: new Map(), toys: [], fresh: new Set() })
    const rows = await onDb((d) => Promise.all([readCards(d, who), readTombstones(d, who), readToys(d, who)])).catch(async () => {
      // Not even on a fresh connection: whatever can be read.
      const d = await database()
      return d && Promise.all([readCards(d, who).catch(() => []), readTombstones(d, who).catch(() => [] as CardTombstone[]), readToys(d, who).catch(() => [] as ToyRow[])])
    })
    if (!rows || get().owner !== who) return
    const [cards, tombs, kept] = rows
    const { toys, again } = await onDb((d) => waitingToys(d, kept, get().toys)).catch(() => ({ toys: kept.filter((t) => t.taken === undefined), again: null }))
    if (get().owner !== who) return
    if (again !== null) setTimeout(() => { if (get().owner === who) void get().load(who) }, again + 1000)
    // This identity's deletes: what was read, and what was deleted or put back while it was read (memory wins).
    const gone = new Map(tombs.map((t) => [t.rowKey, t]))
    for (const [k, t] of get().gone) gone.set(k, t)
    const byKey = new Map(cards.map((c) => [c.rowKey, c]))
    for (const c of get().cards) { byKey.set(c.rowKey, c); if (!get().gone.has(c.rowKey)) gone.delete(c.rowKey) }
    for (const [k, c] of byKey) if (deletedBy(gone, c)) byKey.delete(k)
    for (const t of toys) stored.add(t.rowKey)
    const toyKeys = new Map(toys.map((t) => [t.rowKey, t]))
    // One kept and not shown yet (keepToys) stays out until its smash shows it.
    for (const k of keeping.keys()) toyKeys.delete(k)
    for (const t of get().toys) toyKeys.set(t.rowKey, t)
    set({ cards: [...byKey.values()].sort((a, b) => b.at - a.at), gone, toys: [...toyKeys.values()], loadedFor: who })
    // Held cards from before the check, checked in the background, one at a time (knownBuilds.ts verifyCard).
    scheduleVerify()
  },

  addGame: (c) => {
    const owner = get().owner || useCyberspace.getState().identity.pubkey
    const card: BlueprintCard = { prizeKind: 'tool', ...c, rowKey: `${owner}/${c.record.id}`, owner, source: 'game', at: now() }
    set({ owner, cards: [card, ...get().cards.filter((x) => x.rowKey !== card.rowKey)], gone: without(get().gone, card.rowKey), fresh: new Set([...get().fresh, card.rowKey]) })
    void keepGameCard(card)
    return card
  },

  addMade: (c) => {
    const owner = get().owner || useCyberspace.getState().identity.pubkey
    const card: BlueprintCard = { ...c, rowKey: `${owner}/${c.record.id}`, owner, source: 'made', at: now() }
    set({ owner, cards: [card, ...get().cards.filter((x) => x.rowKey !== card.rowKey)], gone: without(get().gone, card.rowKey), fresh: new Set([...get().fresh, card.rowKey]) })
    get().remember([card.record])
    void persist((d) => writeCards(d, [card]))
    noteMining({ type: 'blueprint', what: 'made' }, owner)
    return card
  },

  adoptOwn: (owner, records, secrets) => {
    const s = get()
    // Only onto this identity's cards as read from the device: an empty list before the load would take every design for new.
    if (!owner || s.owner !== owner || s.loadedFor !== owner) return 0
    const cards = [...s.cards]
    const changed: BlueprintCard[] = []
    const held = new Set<string>()
    cards.forEach((c, i) => {
      if (!isOwnDesign(c)) return
      held.add(c.lookup)
      const k = secrets.get(c.lookup)
      if (!k || c.secret) return
      // Its arrangement and key, from the device it was made on: it reads as made here (every block, no second row).
      const n: BlueprintCard = { ...c, source: 'made', secret: k.secret, ...(k.published !== undefined && c.published === undefined ? { published: k.published } : {}), ...(k.prizeKind && !c.prizeKind ? { prizeKind: k.prizeKind } : {}) }
      cards[i] = n
      changed.push(n)
    })
    // The newest record of each design: the relays keep one per lookup, a cache may hand over an older one too.
    const newest = new Map<string, NostrEvent>()
    for (const r of records) {
      const lookup = r.pubkey === owner ? recordLookup(r) : null
      if (!lookup) continue
      const had = newest.get(lookup)
      if (!had || r.created_at > had.created_at || (r.created_at === had.created_at && r.id < had.id)) newest.set(lookup, r)
    }
    const added: BlueprintCard[] = []
    const ids = new Set(cards.map((c) => c.record.id))
    for (const [lookup, record] of newest) {
      const rowKey = `${owner}/${record.id}`
      if (held.has(lookup) || ids.has(record.id) || s.gone.has(rowKey) || !readRecord(record)) continue
      const k = secrets.get(lookup)
      added.push({
        rowKey, owner, lookup, record, source: 'made', at: record.created_at, published: true,
        ...(k ? { secret: k.secret, ...(k.prizeKind ? { prizeKind: k.prizeKind } : {}) } : {}),
      })
    }
    if (changed.length === 0 && added.length === 0) return 0
    set({ cards: [...cards, ...added].sort((a, b) => b.at - a.at) })
    if (added.length) get().remember(added.map((c) => c.record))
    void persist((d) => writeCards(d, [...changed, ...added]))
    return changed.length + added.length
  },

  addFound: (record, leftBy, from) => {
    if (!onSite(from.id, from.place)) return null
    const lookup = recordLookup(record)
    if (!lookup || !readRecord(record)) return null
    const owner = get().owner || useCyberspace.getState().identity.pubkey
    const rowKey = `${owner}/${record.id}`
    if (get().cards.some((c) => c.rowKey === rowKey)) return null
    const card: BlueprintCard = { rowKey, owner, lookup, record, source: 'found', at: now(), ...(leftBy && leftBy !== record.pubkey ? { leftBy } : {}) }
    // Found again after it was deleted: it comes back (its row replaces the tombstone), but MINING counted it once already.
    const again = owner === get().owner && get().gone.has(rowKey)
    set({ owner, cards: [card, ...get().cards], gone: without(get().gone, rowKey), fresh: new Set([...get().fresh, rowKey]) })
    get().remember([record])
    void persist((d) => writeCards(d, [card]))
    if (!again) noteMining({ type: 'blueprint', what: 'found' }, owner)
    // Obtained for the first time: its NEW BLUEPRINT moment (hud/BlueprintUnlockChip.tsx; owner, 2026-12-16: every
    // blueprint obtained has it). Not for one coming back after a delete.
    if (!again) { try { raiseBlueprintUnlock({ rowKey, owner, found: foundWords(readRecord(record)?.title) }) } catch { /* no chip here */ } }
    scheduleVerify()
    return card
  },

  recordsFor: async (lookup) => {
    const out = new Map<string, NostrEvent>()
    for (const c of get().cards) if (c.lookup === lookup && !c.archived) out.set(c.record.id, c.record)
    // A card this identity deleted is not found through this device's own copies (a smash still asks the relays, as anyone's would).
    const deleted = new Set([...get().gone.values()].map((t) => t.id))
    for (const r of seenMemory.values()) if (recordLookup(r) === lookup && !deleted.has(r.id)) out.set(r.id, r)
    for (const r of await onDb((d) => readRecords(d, lookup)).catch(() => [] as RecordRow[])) if (!deleted.has(r.record.id)) out.set(r.record.id, r.record)
    return [...out.values()]
  },

  remember: (records) => {
    const rows: RecordRow[] = []
    for (const record of records) {
      const lookup = recordLookup(record)
      if (!lookup) continue
      seenMemory.set(record.id, record)
      rows.push({ id: record.id, lookup, record, seen: now() })
    }
    void persist((d) => writeRecords(d, rows))
  },

  keepToys: (toys, after) => {
    // Given while its write waited: it has no row, and gets none.
    const done = after ? after.then(() => { const left = toys.filter((t) => !answered.has(t.rowKey)); return left.length ? storeToys(left) : true }) : storeToys(toys)
    for (const t of toys) keeping.set(t.rowKey, done)
    return done
  },

  addLeft: async (owner, toys) => {
    const noted = toys.map(notedOf)
    if (noted.includes('unread')) return false
    const left = toys.filter((t, i) => noted[i] === 'no' && !answered.has(t.rowKey) && !keeping.has(t.rowKey))
    if (left.length && !await onDb((d) => addToysNew(d, left)).then(() => true, () => false)) return false
    if (left.length && get().owner === owner) await get().load(owner)
    return true
  },

  addToys: (toys, show = true) => {
    // One shown already is not shown twice.
    const shown = new Set(get().toys.map((t) => t.rowKey))
    if (show) set({ toys: [...get().toys, ...toys.filter((t) => !shown.has(t.rowKey))] })
    // One kept already is written once: again only if that write did not land and it still waits.
    const fresh = toys.filter((t) => !keeping.has(t.rowKey))
    if (fresh.length) void storeToys(fresh)
    for (const t of toys) {
      const kept = keeping.get(t.rowKey)
      if (!kept) continue
      keeping.delete(t.rowKey)
      // Not one taken meanwhile (answered): a write that failed late would put back a prize already given, to be
      // offered again after a reload. One still waiting, on screen or not, is stored again.
      void kept.then((ok) => { if (!ok && !answered.has(t.rowKey)) void storeToys([t]) })
    }
  },

  claimToy: async (rowKey) => {
    const toy = get().toys.find((t) => t.rowKey === rowKey)
    if (!toy || claiming.has(rowKey)) return false
    claiming.add(rowKey)
    try {
      // Storage that refuses even on a fresh connection never keeps a prize from its owner: given, as one that was never stored.
      const [claim] = !await holdName(toyLock(rowKey)) ? ['taken' as const] : await Promise.all([
        inTime(onDb((d) => claimToyRow(d, rowKey, toy.taken, Date.now()))).catch(() => 'refused' as const),
        toy.prize.type === 'sno' ? undefined : inTime(inventoryReread(toy.owner)).catch(() => { /* as last read */ }),
      ])
      // Another tab may have given it without being able to mark it.
      const noted = notedOf(toy)
      if (noted === 'stored') void persist((d) => deleteToy(d, rowKey))
      const mine = (claim === 'mine' || claim === 'refused' || (claim === 'gone' && !stored.has(rowKey))) && noted !== 'stored' && noted !== 'here'
      if (mine && (claim === 'mine' || stored.has(rowKey))) prizeRowKept(rowKey)
      if (mine) giving.add(rowKey)
      else letGoOf(toyLock(rowKey))
      stored.delete(rowKey)
      answered.add(rowKey)
      set({ toys: get().toys.filter((t) => t.rowKey !== rowKey) })
      return mine
    } finally { claiming.delete(rowKey) }
  },

  toyGiven: (rowKey) => { void persist((d) => deleteToy(d, rowKey)).then(() => { giving.delete(rowKey); letGoOf(toyLock(rowKey)) }) },

  returnToy: ({ taken: _, ...toy }) => {
    answered.delete(toy.rowKey)
    if (toy.owner === get().owner) get().addToys([toy])
    else void persist((d) => writeToys(d, [toy]))
    giving.delete(toy.rowKey)
    letGoOf(toyLock(toy.rowKey))
  },

  markSeen: (rowKeys) => {
    if (!rowKeys) { set({ fresh: new Set() }); return }
    const fresh = new Set(get().fresh)
    for (const k of rowKeys) fresh.delete(k)
    set({ fresh })
  },

  noteBuilt: (lookup) => {
    const changed: BlueprintCard[] = []
    const cards = get().cards.map((c) => {
      if (c.lookup !== lookup) return c
      const n = { ...c, built: (c.built ?? 0) + 1 }
      changed.push(n)
      return n
    })
    if (changed.length) { set({ cards }); void persist((d) => writeCards(d, changed)) }
  },

  redrawGame: (rowKey, record) => {
    const changed: BlueprintCard[] = []
    const cards = get().cards.map((c) => {
      if (c.rowKey !== rowKey || c.source !== 'game') return c
      const n = { ...c, record }
      changed.push(n)
      return n
    })
    if (changed.length) { set({ cards }); void persist((d) => writeCards(d, changed)) }
  },

  archive: (rowKey, archived) => {
    const changed: BlueprintCard[] = []
    const cards = get().cards.map((c) => {
      if (c.rowKey !== rowKey) return c
      const n = { ...c }
      if (archived) n.archived = now()
      else delete n.archived
      changed.push(n)
      return n
    })
    set({ cards })
    void persist((d) => writeCards(d, changed))
  },

  markPublished: (rowKey, published) => {
    const changed: BlueprintCard[] = []
    const cards = get().cards.map((c) => {
      if (c.rowKey !== rowKey || c.source !== 'made') return c
      const n = { ...c, published }
      changed.push(n)
      return n
    })
    if (changed.length) { set({ cards }); void persist((d) => writeCards(d, changed)) }
  },

  remove: (rowKey) => {
    const owner = get().owner
    const card = get().cards.find((c) => c.rowKey === rowKey)
    // Checked here as well as by the button: a card unarchived meanwhile, or another identity's, is refused, never deleted.
    if (!card || !owner || card.owner !== owner) return { refused: NOT_HELD }
    if (card.source === 'game') return { refused: GAME_NOT_DELETED }
    if (!card.archived) return { refused: NOT_ARCHIVED }
    const tomb: CardTombstone = { rowKey, owner, id: card.record.id, deleted: now() }
    const gone = new Map(get().gone)
    gone.set(rowKey, tomb)
    const fresh = new Set(get().fresh)
    fresh.delete(rowKey)
    set({ cards: get().cards.filter((c) => c.rowKey !== rowKey), gone, fresh })
    // The card's row becomes its tombstone at once, so a reload during UNDO's few seconds does not bring it back.
    void persist((d) => writeTombstones(d, [tomb]))
    return { card, slot: slots.forget(rowKey, owner) }
  },

  restore: ({ card, slot }) => {
    const owner = get().owner
    if (!owner || card.owner !== owner || !get().gone.has(card.rowKey) || get().cards.some((c) => c.rowKey === card.rowKey)) return false
    set({ cards: [...get().cards, card].sort((a, b) => b.at - a.at), gone: without(get().gone, card.rowKey) })
    void persist((d) => writeCards(d, [card]))
    // Always told, even with no slot to put back: a slot still waiting to be emptied (a field that was loading) stays as it is.
    slots.putBack(card.rowKey, readRecord(card.record)?.title ?? '', slot, owner)
    return true
  },
}))

// A chest's contents say a card is held when a copy is in BLUEPRINTS (lib/inventory.ts holdsEntry): its
// rows and the loot over it in the world alike. Said here, where the store is made, so the world reads the
// same answer the card does whichever loads first (arkinox, 2026-12-04: "taking the blueprints didnt cause
// the floating scrolls to disappear").
setCardHeld((id) => useBlueprints.getState().cards.some((c) => c.record.id === id))

/** The pause between two card checks: each makes a key (PBKDF2, in the worker), so they never come in a burst. */
export const VERIFY_GAP_MS = 400
/** The most cards checked in the background in one session; the rest wait for a later one (review of #984). */
export const VERIFY_PER_SESSION = 20
let verifying: Promise<void> | null = null
let checkedThisSession = 0
/** Cards whose key could not be made this session: not asked again until the next load. */
const unverifiable = new Set<string>()
/** Whether the player is busy with a smash (aiming, holding, swinging): a check waits, so a smash's own key comes first (smashRun.ts sets it). */
let verifyBusy: () => boolean = () => false
export function setVerifyBusy(busy: () => boolean): void { verifyBusy = busy }

/** Wait for an idle moment: the browser's idle callback where there is one, else the gap. */
function idle(gapMs: number): Promise<void> {
  return new Promise((resolve) => {
    const w = globalThis as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }
    setTimeout(() => (w.requestIdleCallback ? w.requestIdleCallback(() => resolve(), { timeout: 5000 }) : resolve()), gapMs)
  })
}

/**
 * Check the held cards that reveal every block against their lookups, one at a time, in the background (knownBuilds.ts
 * verifyCard: their key made in the worker, the prize never opened); each result kept on the card. A card that lies
 * (shows one build, answers to another) is kept as `verified: false` and never named as a known build. Only when idle
 * and never while a smash is aimed, held or swung (its key comes first), at most VERIFY_PER_SESSION a session.
 * Returns when the queue is empty or the session's checks are spent (tests).
 */
export function scheduleVerify(gapMs = VERIFY_GAP_MS): Promise<void> {
  verifying ??= (async () => {
    try {
      while (checkedThisSession < VERIFY_PER_SESSION) {
        await idle(gapMs)
        if (verifyBusy()) continue
        const st = useBlueprints.getState()
        const card = st.cards.find((c) => needsVerify(c) && !unverifiable.has(c.rowKey))
        if (!card) return
        checkedThisSession++
        const ok = await verifyCard(card)
        if (ok === null) { unverifiable.add(card.rowKey); continue }
        const now2 = useBlueprints.getState()
        const cur = now2.cards.find((c) => c.rowKey === card.rowKey)
        if (!cur) continue
        const n = { ...cur, verified: ok }
        useBlueprints.setState({ cards: now2.cards.map((c) => (c.rowKey === n.rowKey ? n : c)) })
        void persist((d) => writeCards(d, [n]))
      }
    } finally { verifying = null }
  })()
  return verifying
}

/** For tests: a new session's allowance of checks. */
export function resetVerifyForTests(): void { checkedThisSession = 0; unverifiable.clear() }
