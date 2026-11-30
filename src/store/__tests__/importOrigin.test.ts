/**
 * importOrigin.test.ts - a kit zip and the origin field (DECK-0003 §1.20;
 * review of #988). A 3D file that comes in as a NEW shard lines up with
 * blocks; an UPDATE never adds the field and keeps the bench shard's own
 * origin, and the import's fingerprint is taken without the field, so
 * re-importing an untouched kit changes nothing. Nothing reaches a relay.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  const m = new Map<string, string>()
  ;(globalThis as { localStorage?: Storage }).localStorage = {
    get length() { return m.size },
    clear: () => m.clear(),
    getItem: (k: string) => m.get(k) ?? null,
    key: (i: number) => [...m.keys()][i] ?? null,
    removeItem: (k: string) => { m.delete(k) },
    setItem: (k: string, v: string) => { m.set(k, String(v)) },
  }
})

vi.mock('../../lib/workers', () => ({
  postProof: vi.fn(),
  cancelProof: vi.fn(),
  setProofHandler: vi.fn(),
}))
vi.mock('../../lib/relay', async (orig) => {
  const mod = await orig<typeof import('../../lib/relay')>()
  const { offlineRelay } = await import('../../test/offlineRelay')
  return { ...mod, ...offlineRelay, publishMany: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []), queryAny: vi.fn(async () => []) }
})

import { newShard, type ShardModel } from 'sno-core/shards'
import { updatedShard } from '../useWorkshop'
import { newShardOf } from '../useShardImport'
import { importPrint, updateVerdict, withImportMark } from '../../lib/importKeep'
import { originIsCorner, withOrigin } from '../../lib/shardOrigin'

/** What a 3D file in a kit zip reads as: geometry, no origin field (useShardImport readRow). */
function fromFile(dx = 0): ShardModel {
  return { ...newShard('Kit piece'), id: 'file', mode: 'solid', vertices: [{ p: [0, 0, 0], c: [1, 1, 1] }, { p: [1 + dx, 0, 0], c: [1, 1, 1] }, { p: [0, 0, 1], c: [1, 1, 1] }], faces: [[0, 1, 2]] }
}

describe('a zip import and the origin field', () => {
  it('a NEW row from a 3D file lines up with blocks; an SNO row keeps what it says', () => {
    expect(originIsCorner(newShardOf({ kind: 'mesh' }, fromFile()))).toBe(true)
    expect(originIsCorner(newShardOf({ kind: 'sno' }, fromFile()))).toBe(false)
    expect(originIsCorner(newShardOf({ kind: 'sno' }, withOrigin(fromFile(), true)))).toBe(true)
  })

  it('re-importing an untouched kit piece is UP TO DATE: the import is printed without the field, and the shard it made keeps it', () => {
    const file = fromFile()
    const from = importPrint(file)
    // As the run adds it: the NEW row's shard, marked with the import it came from.
    const made = withImportMark({ ...newShardOf({ kind: 'mesh' }, file), id: 'mine' }, from)
    expect(originIsCorner(made)).toBe(true)
    expect(updateVerdict(made, importPrint(fromFile()), () => updatedShard(made, fromFile()).next)).toEqual({ act: 'current' })
  })

  it('an UPDATE keeps the shard\'s own origin: a changed kit piece comes in over a corner shard as corner, over a centre shard as centre', () => {
    const file = fromFile()
    const corner = withImportMark({ ...newShardOf({ kind: 'mesh' }, file), id: 'mine' }, importPrint(file))
    const changed = fromFile(1)
    expect(updateVerdict(corner, importPrint(changed), () => updatedShard(corner, changed).next)).toEqual({ act: 'apply' })
    expect(originIsCorner(updatedShard(corner, changed).next)).toBe(true)
    const centre = withImportMark({ ...file, id: 'old' }, importPrint(file))
    expect(updateVerdict(centre, importPrint(changed), () => updatedShard(centre, changed).next)).toEqual({ act: 'apply' })
    expect(originIsCorner(updatedShard(centre, changed).next)).toBe(false)
  })

  it('switching LINE UP WITH BLOCKS on the bench is not an edit an update loses', () => {
    const file = fromFile()
    const centre = withImportMark({ ...file, id: 'old' }, importPrint(file))
    const lined = withOrigin(centre, true)
    const changed = fromFile(1)
    expect(updateVerdict(lined, importPrint(changed), () => updatedShard(lined, changed).next)).toEqual({ act: 'apply' })
    expect(originIsCorner(updatedShard(lined, changed).next)).toBe(true)
  })

  it('a file that says "corner" wins over a centre bench shard', () => {
    const centre = { ...fromFile(), id: 'old' }
    expect(originIsCorner(updatedShard(centre, withOrigin(fromFile(1), true)).next)).toBe(true)
  })
})
