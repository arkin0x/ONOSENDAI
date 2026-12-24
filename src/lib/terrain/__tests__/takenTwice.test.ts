import { IDBFactory, IDBKeyRange } from 'fake-indexeddb'
import { beforeEach, expect, it } from 'vitest'
import { CELLS } from '../coords'
import { owedRowKey, shareRowKey, writeEdits, type CellEdit } from '../chunkStore'
import { openTerrainDb } from '../terrainDb'

const OWNER = 'a'.repeat(64), CHUNK = '0:0:0:0', BLOCK = 42
let db: IDBDatabase
beforeEach(async () => {
  Object.assign(globalThis, { indexedDB: new IDBFactory(), IDBKeyRange })
  db = await openTerrainDb()
})

const kept = (key: string): Promise<unknown> => new Promise((done, fail) => {
  const q = db.transaction(['meta'], 'readonly').objectStore('meta').get(key)
  q.onsuccess = () => done((q.result as { value?: unknown } | undefined)?.value)
  q.onerror = () => fail(q.error)
})
/** A tab takes the block another device placed in cell 7: `emptied` is what the tab knows of the cell, `said` when the other device last said it. */
async function take(emptied: boolean, now: number, said: number, before = 0): Promise<boolean> {
  const edit: CellEdit = { cell: 7, id: 0, before, explicit: emptied, explicitAfter: () => true, owe: [7, BLOCK, 0], noted: { theirs: BLOCK, taken: [7, BLOCK, now], at: said } }
  const out = await writeEdits(db, OWNER, [CHUNK], () => [{ chunk: CHUNK, ground: new Uint8Array(CELLS), revision: 2, edits: [edit] }], now)
  return !out.refused.get(CHUNK)!.has(0)
}

it('a block taken once is not taken again, though the tab has read that the cell was emptied', async () => {
  expect(await take(false, 100, 50)).toBe(true)
  expect(await take(true, 110, 50)).toBe(false)
  expect(await kept(owedRowKey(OWNER, CHUNK))).toEqual([[7, BLOCK, 0]])
  expect((await kept(shareRowKey(OWNER, CHUNK)) as { taken: unknown }).taken).toEqual([[7, BLOCK, 100]])
})

it('built there again since: taken again', async () => {
  expect(await take(false, 100, 50)).toBe(true)
  expect(await take(true, 130, 120)).toBe(true)
})
