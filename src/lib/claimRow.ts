/**
 * claimRow.ts - take a stored thing once, however many tabs show it: its row is looked for and deleted in one transaction,
 * so of two tabs taking it at the same moment one finds it gone. Whoever got it gives what it stands for, and only then.
 */

/** Whether the row was there and is now this caller's (deleted). Rejects when storage failed: nothing was taken. */
export function claimRow(db: IDBDatabase, store: string, key: IDBValidKey): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite')
    let was = false
    const rows = tx.objectStore(store), look = rows.count(key)
    look.onsuccess = () => { if (look.result > 0) { was = true; rows.delete(key) } }
    tx.oncomplete = () => resolve(was)
    tx.onerror = tx.onabort = () => reject(tx.error ?? new Error('IndexedDB claim failed'))
  })
}
