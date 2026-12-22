/**
 * chainReaders.test.ts - every reader of the chain index stops at the chain's length.
 *
 * After #1370 rows of a longer chain keep their places past the record's length, and a long commit puts its rows there
 * before it switches (chainRows.ts placesCleared, commitInBatches). A reader that looks further hands out another
 * chain's actions as this one's, and nothing about what it returns looks wrong. Two nets for the next one written:
 *
 * - every database call is run over such a chain, and none may hand out a row past the length, nor open the index past
 *   it to read. A new call does not compile, and fails here, until it is in the table below;
 * - no other file may open the index at all, so a reader cannot be written where the first net does not reach.
 */

import 'fake-indexeddb/auto'
import { readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import { eventDbOps, type EventDbOp } from '../ops'
import type { NostrEvent } from '../../events'
import { chainBuilderTags, type ChainCommit } from '../chainRows'
import { withEventDb } from '../connection'

const sk = generateSecretKey()
const pk = getPublicKey(sk)
const RELAY = 'wss://canonical.test/'
const EPOCH = 1

function chainOf(n: number, at: number): NostrEvent[] {
  const out = [finalizeEvent({ kind: 3333, created_at: at, tags: [['A', 'spawn'], ['C', pk]], content: '' }, sk) as NostrEvent]
  while (out.length < n) out.push(finalizeEvent({ kind: 3333, created_at: at + out.length, tags: [['A', 'wave'], ['builder', 'b'], ['e', out[0].id, '', 'genesis'], ['e', out[out.length - 1].id, '', 'previous']], content: '' }, sk) as NostrEvent)
  return out
}
const old = chainOf(620, 1_000)
const now = chainOf(12, 900_000)
const commit = (events: NostrEvent[], expectHead: string | null): ChainCommit => ({
  pubkey: pk, keep: 0, rows: events.map((event) => ({ event, nip01: 1 as const, acked: true, seen: RELAY })), acks: [],
  length: events.length, headId: events[events.length - 1].id, spawnId: events[0].id, savedAt: 5, held: false, stats: {}, expectHead,
})
const ghosts = new Set(old.map((e) => e.id))

type Case =
  /** Reads the chain by its places: held to the length. */
  | { reads: () => Promise<unknown> }
  /** Never reads a chain by place, or only to write its places. Why. */
  | { not: string }

/** Every call there is. A new one that reads a chain belongs under `reads`. */
const CALLS: Record<EventDbOp, Case> = {
  readChain: { reads: () => eventDbOps.readChain(pk, RELAY) },
  // Asked for far more than there is, from the start and from the end.
  readChainPage: { reads: async () => [await eventDbOps.readChainPage(pk, 0, 10_000, RELAY), await eventDbOps.readChainPage(pk, 12, 10_000, RELAY), await eventDbOps.readChainPage(pk, 5, 10_000, RELAY)] },
  checkChainRows: { reads: () => eventDbOps.checkChainRows(pk, RELAY) },
  markChainVerdicts: { reads: () => eventDbOps.markChainVerdicts(pk, EPOCH) },
  // Its call answers only in the worker (ops.ts): what it runs there.
  chainBuilderTags: { reads: () => withEventDb((db) => chainBuilderTags(db, pk, RELAY)) },
  chainHead: { reads: () => eventDbOps.chainHead(pk) },
  probeStore: { not: 'a database of its own' },
  ingest: { not: 'by id' },
  getRows: { not: 'by id' },
  byAuthorKind: { not: 'an author\'s events by time, whatever chain they are on' },
  byKind: { not: 'by time' },
  seenSince: { not: 'an author\'s events by time; its reader keeps those naming the genesis it wants (lib/ownBacklog.ts)' },
  byTag: { not: 'by tag' },
  byAddress: { not: 'by address' },
  budget: { not: 'the totals' },
  commitChain: { not: 'takes places out past the length, to write there' },
  flagRows: { not: 'by id' },
  slimChainRows: { not: 'by id' },
  markSeen: { not: 'by id' },
  rehydrateRows: { not: 'by id' },
  retiredRows: { not: 'an author\'s earlier rows by time: rows of other chains are what it is for' },
  unpinRetired: { not: 'by id, but for the row at the first place, which every chain has' },
  noteFirstSpawn: { not: 'a note' },
  migrateChain: { not: 'only while there is no chain, to write its places' },
  setAsideBranch: { not: 'by id' },
  partedBranches: { not: 'by id' },
}

beforeAll(async () => {
  expect((await eventDbOps.commitChain('t', commit(old, null))).status).toBe('ok')
  expect((await eventDbOps.commitChain('t', commit(now, old[old.length - 1].id))).status).toBe('ok')
  // The trap is set: rows of the old chain still sit past the new one's length.
  const left = (await eventDbOps.getRows(old.map((e) => e.id))).filter((r) => r.chainOf === pk && r.chainN! >= now.length)
  expect(left.length).toBeGreaterThan(500)
}, 120_000)

/** Every range the chain index is opened over while `run` runs. */
async function rangesOf(run: () => Promise<unknown>): Promise<{ value: unknown; ranges: Array<IDBKeyRange | undefined> }> {
  const proto = IDBIndex.prototype as unknown as Record<string, (...x: unknown[]) => unknown>
  const ways = ['get', 'getKey', 'getAll', 'getAllKeys', 'openCursor', 'openKeyCursor', 'count']
  const real = Object.fromEntries(ways.map((w) => [w, proto[w]]))
  const ranges: Array<IDBKeyRange | undefined> = []
  for (const w of ways) proto[w] = function (this: IDBIndex, ...x: unknown[]) { if (this.name === 'byChain') ranges.push(x[0] as IDBKeyRange | undefined); return real[w].apply(this, x) }
  try { return { value: await run(), ranges } } finally { for (const w of ways) proto[w] = real[w] }
}

describe('a reader of a chain stops at the chain\'s length', () => {
  it('every call to the database is in the table', () => {
    expect(Object.keys(CALLS).sort()).toEqual(Object.keys(eventDbOps).sort())
  })

  for (const [op, c] of Object.entries(CALLS)) {
    if (!('reads' in c)) continue
    it(`${op}: no row past it, nor a look past it`, async () => {
      const { value, ranges } = await rangesOf(c.reads)
      const out = JSON.stringify(value)
      expect([...ghosts].filter((id) => out.includes(id))).toEqual([])
      expect(value).not.toBeNull()
      // The record alone needs no place; every other reader here goes through the index.
      if (op !== 'chainHead') expect(ranges.length).toBeGreaterThan(0)
      for (const r of ranges) {
        const upper = r?.upper as [string, number] | undefined
        expect(upper?.[0], `${op} opened the index with no end`).toBe(pk)
        expect(upper![1], `${op} looked past the chain's length`).toBeLessThan(now.length)
      }
    })
  }

  it('the index is opened in the files these calls run, and nowhere else', () => {
    const src = join(__dirname, '../../..')
    const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((f) => (f.name === '__tests__' ? [] : f.isDirectory() ? files(join(dir, f.name)) : /\.tsx?$/.test(f.name) ? [join(dir, f.name)] : []))
    // schema.ts names it; the other two are the readers above. A new reader belongs in them, behind a call in the table.
    expect(files(src).filter((f) => /\bbyChain\b|\bchainN\b/.test(readFileSync(f, 'utf8'))).map((f) => relative(src, f)).sort())
      .toEqual(['lib/eventDb/chainRows.ts', 'lib/eventDb/chainVerdicts.ts', 'lib/eventDb/schema.ts', 'lib/eventDb/store.ts'])
  })
})
