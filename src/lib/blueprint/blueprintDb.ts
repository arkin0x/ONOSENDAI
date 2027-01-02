/**
 * blueprintDb.ts - the blueprints this device keeps, per identity, in
 * IndexedDB (arkinox, 2026-11-19: all local data per npub; a switch never
 * deletes).
 *
 * - cards: one row per blueprint an identity holds: the ones it made (with
 *   the whole arrangement and the key, which only the maker has) and the
 *   ones it found (the maker's signed record, and who left it there). A card
 *   deleted from ARCHIVED leaves a tombstone row under the same key in its
 *   place (CardTombstone: no record, so readCards and every older build pass
 *   over it), kept per identity: the card stays gone after a reload, and a
 *   later sync can tell a delete from a card never held.
 * - records: every blueprint record this device has seen, by lookup (its
 *   own, found cards', and later the relay's), so a smash finds prizes
 *   without asking anything (lib/blueprint/smash.ts).
 * - toys: prizes compiled and not yet collected: they wait where the build
 *   stood, on this device only (design page 4.4).
 *
 * Nothing here is published.
 */

import { claimRow, type Claim } from '../claimRow'
import { openDatabase, putMany, request } from '../idb'
import type { NostrEvent } from '../events'
import type { Prize, RecordEvent } from './format'

export const BLUEPRINT_DB = 'onosendai:blueprints'
const DB_VERSION = 1
export const CARDS = 'cards'
export const RECORDS = 'records'
export const TOYS = 'toys'
const BY_OWNER = 'byOwner'
const BY_LOOKUP = 'byLookup'

/** One blueprint an identity holds. */
export interface BlueprintCard {
  /** `${owner}/${record id}`. */
  rowKey: string
  owner: string
  lookup: string
  /** The maker's signed record (lib/blueprint/format.ts recordTemplate). */
  record: NostrEvent
  /** Made here, found (in the world, a chest or a door), or the game's own (the Compiler's, never placed: gameBlueprint.ts). */
  source: 'made' | 'found' | 'game'
  /** Unix seconds when this identity came to hold it. */
  at: number
  /** Who left the card where it was found, when that was not its maker (a finder re-hiding it). */
  leftBy?: string
  /** The maker's own: the whole arrangement (its box, its block ids in scan order as base64 of 16-bit cells) and the key, hex. */
  secret?: { cells: string; key: string; size: [number, number, number] }
  /**
   * The maker's own (MINE): whether its record went to the relays when it was sealed (make.ts publishRecord): true
   * when a relay took it, false when it was kept here (LOCAL, or no relay took it). Absent on cards sealed before this
   * was kept, and on cards found.
   */
  published?: boolean
  /** Times this identity compiled it. */
  built?: number
  /** Archived out of the lists. Only an archived card can be deleted, behind a confirmation (BlueprintsModal BlueprintDelete). */
  archived?: number
  /**
   * What its prize is, where this device knows it: the maker knows (MINE), and the game knows its own. A found card's
   * prize is sealed until it is built, so it is absent there. 'tool' or 'item' marks an item blueprint (itemMark.ts).
   */
  prizeKind?: 'sno' | 'tool' | 'item' | 'block'
  /**
   * The maker's own: the shard that was sealed in it, where it is kept here (the workshop or ITEMS), noted when it was
   * sealed, for its icon alone (terrain/PrizeIcon.tsx). Never in the record. Absent on cards sealed before 2026-12-23.
   */
  prizeFrom?: { kind: 'shard' | 'item'; id: string }
  /**
   * A held card whose record reveals every block: whether those blocks were checked against its lookup (their key made
   * in the worker, the prize never opened): true they are the blueprint's, false they are not (a record that lies),
   * absent not checked yet (knownBuilds.ts). Only a checked card is a known build.
   */
  verified?: boolean
}

/**
 * Whether a card is one of your own designs, the ones MY DESIGNS lists: made on this device, or signed by you and held
 * here some other way (your design made on another device, read from the relays or found in the world). Never the
 * game's own.
 */
export function isOwnDesign(card: Pick<BlueprintCard, 'source' | 'owner'> & { record: Pick<NostrEvent, 'pubkey'> }): boolean {
  if (card.source === 'game') return false
  return card.source === 'made' || (!!card.owner && card.record.pubkey === card.owner)
}

/**
 * The maker's own part of one of your designs, as your private designs record carries it to your other devices
 * (store/designsSync.ts): the whole arrangement and its key, whether its record went to the relays, and what its prize
 * is. By lookup.
 */
export interface OwnSecret {
  secret: NonNullable<BlueprintCard['secret']>
  published?: boolean
  prizeKind?: BlueprintCard['prizeKind']
}

/**
 * A card deleted: the row left in the card's place, under its key, so the
 * delete is kept for this identity alone. It has no record and no lookup, so
 * readCards (and every build before this one) never reads it as a card.
 */
export interface CardTombstone {
  /** The deleted card's `${owner}/${record id}`. */
  rowKey: string
  owner: string
  /** The deleted card's record id. */
  id: string
  /** Unix seconds when it was deleted. */
  deleted: number
}

/** Whether a row of the cards store is a tombstone. */
function isTombstone(r: unknown): r is CardTombstone {
  const t = r as Partial<CardTombstone> | null
  return !!t && typeof t.rowKey === 'string' && typeof t.deleted === 'number' && !(t as { record?: unknown }).record
}

/** A record seen on this device, by lookup. */
export interface RecordRow {
  /** The record's event id. */
  id: string
  lookup: string
  record: NostrEvent
  seen: number
}

/** A prize compiled and not yet collected. */
export interface ToyRow {
  rowKey: string
  owner: string
  /** The prize, opened. */
  prize: Prize
  /** The blueprint's name and maker, for the label and the ITEMS row. */
  name: string
  maker: string
  lookup: string
  /** The record it came from (none for a starter recipe). */
  record?: RecordEvent
  /** Where it waits: a cyberspace gibson (decimal strings) and its plane. */
  at: { x: string; y: string; z: string; plane: number }
  made: number
  /** When a tab took it to give it (ms): the row goes once the inventory holds it, and one still here after TAKEN_FOR_MS was never given. */
  taken?: number
}

/** How long a prize being given has before it counts as left behind by a page that died. */
export const TAKEN_FOR_MS = 60_000

export function openBlueprintDb(): Promise<IDBDatabase> {
  return openDatabase(BLUEPRINT_DB, DB_VERSION, [
    [CARDS, 'rowKey', [{ name: BY_OWNER, keyPath: 'owner' }]],
    [RECORDS, 'id', [{ name: BY_LOOKUP, keyPath: 'lookup' }]],
    [TOYS, 'rowKey', [{ name: BY_OWNER, keyPath: 'owner' }]],
  ])
}

export async function readCards(db: IDBDatabase, owner: string): Promise<BlueprintCard[]> {
  const rows = await request(db.transaction(CARDS, 'readonly').objectStore(CARDS).index(BY_OWNER).getAll(owner)) as BlueprintCard[]
  return rows.filter((r) => r && typeof r.lookup === 'string' && r.record && typeof r.record.content === 'string')
}

/** Whether the cards store has a row under this key at all: a card, or a deleted one's tombstone. */
export async function hasCardRow(db: IDBDatabase, rowKey: string): Promise<boolean> {
  return await request(db.transaction(CARDS, 'readonly').objectStore(CARDS).count(rowKey)) > 0
}

export function writeCards(db: IDBDatabase, rows: BlueprintCard[]): Promise<void> {
  return rows.length ? putMany(db, CARDS, rows) : Promise.resolve()
}

/** This identity's deleted cards (their tombstones), never another identity's. */
export async function readTombstones(db: IDBDatabase, owner: string): Promise<CardTombstone[]> {
  const rows = await request(db.transaction(CARDS, 'readonly').objectStore(CARDS).index(BY_OWNER).getAll(owner)) as unknown[]
  return rows.filter(isTombstone)
}

/** Delete cards: each card row replaced by its tombstone, in one transaction. */
export function writeTombstones(db: IDBDatabase, rows: CardTombstone[]): Promise<void> {
  return rows.length ? putMany(db, CARDS, rows) : Promise.resolve()
}

export async function readRecords(db: IDBDatabase, lookup: string): Promise<RecordRow[]> {
  return await request(db.transaction(RECORDS, 'readonly').objectStore(RECORDS).index(BY_LOOKUP).getAll(lookup)) as RecordRow[]
}

export function writeRecords(db: IDBDatabase, rows: RecordRow[]): Promise<void> {
  return rows.length ? putMany(db, RECORDS, rows) : Promise.resolve()
}

export async function readToys(db: IDBDatabase, owner: string): Promise<ToyRow[]> {
  return await request(db.transaction(TOYS, 'readonly').objectStore(TOYS).index(BY_OWNER).getAll(owner)) as ToyRow[]
}

export function writeToys(db: IDBDatabase, rows: ToyRow[]): Promise<void> {
  return rows.length ? putMany(db, TOYS, rows) : Promise.resolve()
}

/** Rows for prizes that have none yet; one there already stays as it is, its mark too. */
export function addToysNew(db: IDBDatabase, rows: ToyRow[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(TOYS, 'readwrite'), store = tx.objectStore(TOYS)
    for (const r of rows) { const there = store.count(r.rowKey); there.onsuccess = () => { if (!there.result) store.put(r) } }
    tx.oncomplete = () => resolve()
    tx.onerror = tx.onabort = () => reject(tx.error ?? new Error('IndexedDB write failed'))
  })
}

/** Take a waiting prize's row for this tab, `seen` the mark it was read with (lib/claimRow.ts). */
export const claimToyRow = (db: IDBDatabase, rowKey: string, seen: number | undefined, at: number): Promise<Claim> => claimRow(db, TOYS, rowKey, seen, at)

export async function deleteToy(db: IDBDatabase, rowKey: string): Promise<void> {
  await request(db.transaction(TOYS, 'readwrite').objectStore(TOYS).delete(rowKey))
}
