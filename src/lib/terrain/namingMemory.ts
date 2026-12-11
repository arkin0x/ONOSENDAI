/**
 * namingMemory.ts - the builder key namings this device's viewer found
 * (lib/terrain/builderStatus.ts NamingMemory), kept between visits.
 *
 * A reader finds the action naming a builder key only by paging back through
 * the author's moves: the relay indexes no `builder` tag (DECK-0009 §4.2).
 * The owner's phone key took 63 s and 99 MB of his moves on every visit, and
 * still came out unknown (bug #67). A naming never changes once on the
 * relay, so the one found is kept here, and the next visit asks for it by id
 * (one small request, beside the two retirement filters) instead.
 *
 * Kept in IndexedDB by the viewer's npub, as all local data is (arkinox,
 * 2026-11-19): a switch of identity never deletes another's rows. Its own
 * small database, so no other database's version moves. A naming not
 * confirmed for VERDICT_MAX_AGE_MS (the 30 days a builder key's verdict is
 * kept for drawing, store/terrainShare.ts) is not used, and is looked for as
 * ever. Nothing here decides anything: a naming kept is only where to look.
 */

import { openDatabase, request } from '../idb'
import type { NamingMemory, RememberedNaming } from './builderStatus'

export const NAMING_MEMORY_DB = 'onosendai:builder-namings'
export const NAMING_MEMORY_VERSION = 1
const NAMINGS = 'namings'
/** How long a naming kept is used after it was last found or confirmed (ms): as long as a builder key's verdict is kept (store/terrainShare.ts VERDICT_MAX_AGE_MS). */
export const NAMING_MAX_AGE_MS = 30 * 24 * 3600_000
/** A naming confirmed again the same is written again only this often (ms). */
export const NAMING_REWRITE_MS = 10 * 60_000
/** The most namings one viewer keeps; past it the ones confirmed longest ago go. */
export const NAMINGS_MAX = 4000

interface NamingRow { rowKey: string; viewer: string; author: string; builder: string; id: string; at: number; checkedAt: number }

const rowKey = (viewer: string, author: string, builder: string): string => `${viewer}|${author}|${builder}`
const HEX64 = /^[0-9a-f]{64}$/

function isRow(v: unknown): v is NamingRow {
  const r = v as NamingRow | null
  return !!r && typeof r.id === 'string' && HEX64.test(r.id) && Number.isInteger(r.at) && typeof r.checkedAt === 'number'
}

export function openNamingMemoryDb(): Promise<IDBDatabase> {
  return openDatabase(NAMING_MEMORY_DB, NAMING_MEMORY_VERSION, [[NAMINGS, 'rowKey']], undefined, { failWhenBlocked: true })
}

/**
 * The memory for whoever is signed in now (`viewer`): read through a copy in
 * memory, written behind. No database (a browser without IndexedDB, a
 * private window that refuses it): kept in memory for the visit.
 */
export function namingMemory(o: { viewer: () => string | undefined; open?: () => Promise<IDBDatabase>; now?: () => number; maxAgeMs?: number }): NamingMemory & { forgetAll: () => void } {
  const now = o.now ?? Date.now
  const maxAge = o.maxAgeMs ?? NAMING_MAX_AGE_MS
  let db: Promise<IDBDatabase | null> | null = null
  const rows = new Map<string, NamingRow | null>()
  let writes = 0
  const open = (): Promise<IDBDatabase | null> => (db ??= (o.open ?? openNamingMemoryDb)().catch(() => null))
  const write = (fn: (store: IDBObjectStore) => void): void => {
    void open().then((d) => {
      if (!d) return
      try {
        const tx = d.transaction(NAMINGS, 'readwrite')
        fn(tx.objectStore(NAMINGS))
      } catch { /* kept in memory for this visit */ }
    })
  }
  /** Past NAMINGS_MAX for a viewer, the ones confirmed longest ago out. Looked at once every few hundred writes. */
  const trim = (viewer: string): void => {
    void open().then(async (d) => {
      if (!d) return
      try {
        const range = IDBKeyRange.bound(`${viewer}|`, `${viewer}|￿`)
        const all = (await request(d.transaction(NAMINGS, 'readonly').objectStore(NAMINGS).getAll(range)) as NamingRow[]).filter(isRow)
        if (all.length <= NAMINGS_MAX) return
        const out = all.sort((a, b) => a.checkedAt - b.checkedAt).slice(0, all.length - NAMINGS_MAX)
        const tx = d.transaction(NAMINGS, 'readwrite')
        for (const r of out) { tx.objectStore(NAMINGS).delete(r.rowKey); rows.delete(r.rowKey) }
      } catch { /* tried again later */ }
    })
  }
  return {
    async get(author, keys) {
      const out = new Map<string, RememberedNaming>()
      const viewer = o.viewer()
      if (!viewer || keys.length === 0) return out
      const want = keys.filter((k) => !rows.has(rowKey(viewer, author, k)))
      if (want.length) {
        const d = await open()
        if (d) {
          try {
            const store = d.transaction(NAMINGS, 'readonly').objectStore(NAMINGS)
            const got = await Promise.all(want.map((k) => request(store.get(rowKey(viewer, author, k))) as Promise<unknown>))
            want.forEach((k, i) => { const r = got[i]; if (!rows.has(rowKey(viewer, author, k))) rows.set(rowKey(viewer, author, k), isRow(r) ? r : null) })
          } catch { /* nothing kept is nothing known */ }
        }
      }
      const t = now()
      for (const k of keys) {
        const r = rows.get(rowKey(viewer, author, k))
        if (r && t - r.checkedAt < maxAge) out.set(k, { id: r.id, at: r.at })
      }
      return out
    },
    put(author, key, naming) {
      const viewer = o.viewer()
      if (!viewer || !HEX64.test(naming.id)) return
      const k = rowKey(viewer, author, key)
      const was = rows.get(k)
      const t = now()
      if (was && was.id === naming.id && t - was.checkedAt < NAMING_REWRITE_MS) return
      const row: NamingRow = { rowKey: k, viewer, author, builder: key, id: naming.id, at: naming.at, checkedAt: t }
      rows.set(k, row)
      write((store) => store.put(row))
      if (++writes % 200 === 0) trim(viewer)
    },
    forget(author, key) {
      const viewer = o.viewer()
      if (!viewer) return
      const k = rowKey(viewer, author, key)
      rows.set(k, null)
      write((store) => store.delete(k))
    },
    /** For tests: let go of the copy in memory and the database handle. */
    forgetAll() {
      rows.clear()
      void db?.then((d) => d?.close())
      db = null
    },
  }
}
