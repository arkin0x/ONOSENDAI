/**
 * claimRow.ts - take a stored thing once, however many tabs show it: its row is read and marked as taken in one
 * transaction, so of two tabs taking it at the same moment one finds the other's mark. Whoever got it gives what it stands
 * for, and only then deletes the row, so a page that dies between the two leaves a row that says so.
 */

/** 'mine': marked by this call. 'taken': somebody marked it since this caller read it. 'gone': there is no such row. */
export type Claim = 'mine' | 'taken' | 'gone'

/** Mark the row `key` as taken at `at` (ms), if its mark is still the one its caller read (`seen`, undefined for none). Rejects when storage failed: nothing was marked. */
export function claimRow(db: IDBDatabase, store: string, key: IDBValidKey, seen: number | undefined, at: number): Promise<Claim> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite')
    let claim: Claim = 'gone'
    const rows = tx.objectStore(store), look = rows.get(key) as IDBRequest<{ taken?: number } | undefined>
    look.onsuccess = () => {
      const row = look.result
      if (!row) return
      claim = row.taken === seen ? 'mine' : 'taken'
      if (claim === 'mine') rows.put({ ...row, taken: at })
    }
    tx.oncomplete = () => resolve(claim)
    tx.onerror = tx.onabort = () => reject(tx.error ?? new Error('IndexedDB claim failed'))
  })
}

const held = new Map<string, () => void>()

/** Whether this browser has Web Locks: only then does a name found free say that the page that held it is gone. */
export const namesTell = (): boolean => typeof navigator !== 'undefined' && !!(navigator as Navigator & { locks?: LockManager }).locks?.request

/** Hold a thing by name while this page lives (a Web Lock), so no other tab takes its owner for dead. False when another holds it; true where there are no locks. */
export function holdName(name: string): Promise<boolean> {
  const locks = typeof navigator !== 'undefined' ? (navigator as Navigator & { locks?: LockManager }).locks : undefined
  if (held.has(name) || !locks?.request) return Promise.resolve(true)
  return new Promise((resolve) => {
    locks.request(name, { ifAvailable: true }, (lock) => {
      if (!lock) { resolve(false); return undefined }
      return new Promise<void>((letGo) => { held.set(name, letGo); resolve(true) })
    }).catch(() => resolve(true))
  })
}
/** Run `job` while no other tab runs one of this name; at once where there are no locks. */
export function inTurn<T>(name: string, job: () => Promise<T>): Promise<T> {
  const locks = typeof navigator !== 'undefined' ? (navigator as Navigator & { locks?: LockManager }).locks : undefined
  return locks?.request ? locks.request(name, job) as Promise<T> : job()
}
export function letGoOf(name: string): void { held.get(name)?.(); held.delete(name) }
