/**
 * workshopLineUp.test.ts - LINE UP WITH BLOCKS in the workshop (DECK-0003
 * §1.21; owner's go, 2026-11-30, the additive corner origin).
 *
 * A new shard is made with `"origin": "corner"`, so what is built on whole
 * units lands on the blocks. A shard that already exists keeps whatever it
 * says: opening one written without the field and editing it never adds it,
 * since that would move it half a gibson wherever it is hidden next.
 * setLineUp switches the field, undoably, and DUPLICATE and the payload
 * carry it. Nothing here reaches a relay (src/test/offlineRelay.ts).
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

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { TICKS_PER_UNIT, fromPayload, newShard, toPayload, type ShardModel } from 'sno-core/shards'
import { reusableBlank, updatedShard, useWorkshop } from '../useWorkshop'
import { originIsCorner, withOrigin } from '../../lib/shardOrigin'
import { drawIsAuto } from '../../lib/drawAuto'

const ws = () => useWorkshop.getState()
const bench = () => ws().current()!
const wire = (s: ShardModel) => (toPayload(s) as { origin?: unknown }).origin

/** A shard written before the field: three corners and a face, no `origin`. */
function oldShard(): ShardModel {
  return { ...newShard('Old'), mode: 'solid', vertices: [{ p: [0, 0, 0], c: [1, 1, 1] }, { p: [1, 0, 0], c: [1, 1, 1] }, { p: [0, 0, 1], c: [1, 1, 1] }], faces: [[0, 1, 2]] }
}

beforeEach(() => {
  const s = oldShard()
  useWorkshop.setState({ shards: [s], currentId: s.id, past: [], future: [], selection: [], partSel: [] })
})

describe('LINE UP WITH BLOCKS', () => {
  it('a new shard is made lined up with blocks: it publishes "origin": "corner"', () => {
    const id = ws().create('Fresh')
    const made = ws().shards.find((s) => s.id === id)!
    expect(originIsCorner(made)).toBe(true)
    expect(wire(made)).toBe('corner')
  })

  it('a shard written without the field keeps it absent through an edit: it is drawn from its centre, as it always was', () => {
    ws().setMode('lines')
    expect(bench().mode).toBe('lines')
    expect(originIsCorner(bench())).toBe(false)
    expect(wire(bench())).toBeUndefined()
  })

  it('switches the field on and off, undoably, and pressing what it already is changes nothing', () => {
    const before = ws().past.length
    ws().setLineUp(false)
    expect(ws().past.length).toBe(before)
    ws().setLineUp(true)
    expect(wire(bench())).toBe('corner')
    expect(ws().past.length).toBe(before + 1)
    ws().undo()
    expect(wire(bench())).toBeUndefined()
    ws().redo()
    expect(wire(bench())).toBe('corner')
    ws().setLineUp(false)
    expect(wire(bench())).toBeUndefined()
    // Only the field changes, never a point.
    expect(bench().vertices).toEqual(oldShard().vertices)
  })

  it('DUPLICATE keeps what the shard says, either way', () => {
    ws().setLineUp(true)
    const on = ws().duplicate(bench().id)
    expect(originIsCorner(ws().shards.find((s) => s.id === on)!)).toBe(true)
    ws().setLineUp(false)
    const off = ws().duplicate(bench().id)
    expect(originIsCorner(ws().shards.find((s) => s.id === off)!)).toBe(false)
  })
})

describe('LINE UP WITH BLOCKS is on for every new shard (owner, 2026-12-11)', () => {
  it('+ NEW SHARD, the workshop opening on nothing, and the last shard deleted all make it on', () => {
    const made = ws().create()
    expect(originIsCorner(ws().shards.find((s) => s.id === made)!)).toBe(true)
    useWorkshop.setState({ shards: [], currentId: null })
    ws().openWorkshop()
    expect(originIsCorner(bench())).toBe(true)
    const only = bench().id
    void ws().removeMany([only])
    expect(ws().shards).toHaveLength(1)
    expect(ws().shards[0].id).not.toBe(only)
    expect(originIsCorner(ws().shards[0])).toBe(true)
    ws().closeWorkshop()
  })

  it('an old shard is never rewritten: opening, selecting and making new ones beside it leaves it without the field', () => {
    const old = bench()
    ws().create('Beside')
    ws().select(old.id)
    ws().openWorkshop(old.id)
    const still = ws().shards.find((s) => s.id === old.id)!
    expect(originIsCorner(still)).toBe(false)
    expect(still).toEqual(old)
    ws().closeWorkshop()
  })

  it('a copy keeps its source: DUPLICATE of an old one stays off, of a new one stays on', () => {
    const off = ws().duplicate(bench().id)
    expect(originIsCorner(ws().shards.find((s) => s.id === off)!)).toBe(false)
    const fresh = ws().create('Fresh')
    const on = ws().duplicate(fresh)
    expect(originIsCorner(ws().shards.find((s) => s.id === on)!)).toBe(true)
  })

  it("the bag's NEW SHARD opens an empty shard again only if it was made lined up: an older empty one is left as it is", () => {
    const olderBlank: ShardModel = newShard('Older blank')
    expect(reusableBlank(olderBlank)).toBe(false)
    const id = ws().create('New blank')
    expect(reusableBlank(ws().shards.find((s) => s.id === id)!)).toBe(true)
    expect(reusableBlank(oldShard())).toBe(false)
  })

  it('the row sits right under the name, first in the SHARD sheet', () => {
    const src = readFileSync(join(__dirname, '..', '..', 'workshop', 'sheets', 'ShardSheet.tsx'), 'utf8')
    const body = src.slice(src.indexOf('export function ShardBody('))
    const row = body.indexOf('<LineUpRow />')
    expect(row).toBeGreaterThan(body.indexOf('className="workshop__name"'))
    for (const later of ['aria-label="Publishing"', 'aria-label="Render mode"', '<OpacityRow />', '<BounceRow />', '<PortalRow />']) expect(row).toBeLessThan(body.indexOf(later))
  })
})

describe('a new shard\'s DRAW is automatic until its author picks one (owner, 2026-12-11)', () => {
  // "the workshop should default to POINTS. once you have >1 point, it switches to LINES. Once you have >0 faces,
  // it switches to SOLID. If the user overrides it, it stays overridden regardless of any vert or face count"
  const T = TICKS_PER_UNIT
  const at = (x: number, z = 0): [number, number, number] => [x * T, 0, z * T]

  it('+ NEW SHARD, the workshop opening on nothing, and the last shard deleted all make it POINTS, automatic', () => {
    const made = ws().create()
    const m = ws().shards.find((s) => s.id === made)!
    expect(m.mode).toBe('points')
    expect(drawIsAuto(m)).toBe(true)
    // The mark is the workshop's own: never in the payload, which carries the DRAW it holds.
    const wireShard = toPayload(m) as unknown as Record<string, unknown>
    expect(wireShard.mode).toBe('points')
    expect('drawAuto' in wireShard).toBe(false)
    expect(JSON.stringify(wireShard)).not.toContain(m.id)
    useWorkshop.setState({ shards: [], currentId: null })
    ws().openWorkshop()
    expect(bench().mode).toBe('points')
    expect(drawIsAuto(bench())).toBe(true)
    void ws().removeMany([bench().id])
    expect(ws().shards[0].mode).toBe('points')
    expect(drawIsAuto(ws().shards[0])).toBe(true)
    ws().closeWorkshop()
  })

  it('follows the counts up and back down: POINTS for 0 or 1 point, LINES past one, SOLID with a face', () => {
    ws().create('Auto')
    ws().addVertex(at(0))
    expect(bench().mode).toBe('points')
    ws().addVertex(at(1))
    expect(bench().mode).toBe('lines')
    ws().addVertex(at(0, 1))
    expect(bench().mode).toBe('lines')
    useWorkshop.setState({ facePick: [0, 1, 2] })
    ws().fill()
    expect(bench().faces).toHaveLength(1)
    expect(bench().mode).toBe('solid')
    // Deleting walks it back down while it is automatic.
    ws().removeFace(0)
    expect(bench().mode).toBe('lines')
    useWorkshop.setState({ selection: [1, 2] })
    ws().deleteSelected()
    expect(bench().vertices).toHaveLength(1)
    expect(bench().mode).toBe('points')
    ws().placeStamp([0, 0, 0])
    expect(bench().mode).toBe('solid')
    ws().clearShard()
    expect(bench().mode).toBe('points')
    expect(drawIsAuto(bench())).toBe(true)
  })

  it('a DRAW picked by hand stays through points and faces coming and going, the very one it already showed included', () => {
    ws().create('Picked')
    ws().setMode('points')
    expect(drawIsAuto(bench())).toBe(false)
    ws().addVertex(at(0)); ws().addVertex(at(1)); ws().addVertex(at(0, 1))
    expect(bench().mode).toBe('points')
    useWorkshop.setState({ facePick: [0, 1, 2] })
    ws().fill()
    expect(bench().mode).toBe('points')
    ws().setMode('lines')
    ws().placeStamp([3, 0, 0])
    ws().removeFace(0)
    ws().clearShard()
    expect(bench().mode).toBe('lines')
    expect(drawIsAuto(bench())).toBe(false)
  })

  it('UNDO takes back a pick and its mark together, and REDO puts both back', () => {
    ws().create('Undo')
    ws().addVertex(at(0)); ws().addVertex(at(1))
    expect(bench().mode).toBe('lines')
    ws().setMode('points')
    expect([bench().mode, drawIsAuto(bench())]).toEqual(['points', false])
    ws().undo()
    expect([bench().mode, drawIsAuto(bench())]).toEqual(['lines', true])
    ws().addVertex(at(0, 1))
    useWorkshop.setState({ facePick: [0, 1, 2] })
    ws().fill()
    expect(bench().mode).toBe('solid')
    ws().undo(); ws().undo()
    expect([bench().mode, drawIsAuto(bench())]).toEqual(['lines', true])
    ws().setMode('solid')
    ws().undo()
    ws().redo()
    expect([bench().mode, drawIsAuto(bench())]).toEqual(['solid', false])
    ws().addVertex(at(2))
    expect(bench().mode).toBe('solid')
  })

  it('an old shard, a duplicate, a copy from a bag, an UPDATE and a payload read back keep their DRAW and never follow', () => {
    // An old shard: its own DRAW, through any edit.
    ws().addVertex(at(3))
    expect(bench().mode).toBe('solid')
    expect(drawIsAuto(bench())).toBe(false)
    // A duplicate of an automatic shard: its DRAW as it stood, picked.
    ws().create('Source')
    ws().addVertex(at(0)); ws().addVertex(at(1))
    const src = bench()
    expect(src.mode).toBe('lines')
    const copy = ws().duplicate(src.id)
    const dup = ws().shards.find((s) => s.id === copy)!
    expect([dup.mode, drawIsAuto(dup)]).toEqual(['lines', false])
    ws().addVertex(at(0, 1))
    useWorkshop.setState({ facePick: [0, 1, 2] })
    ws().fill()
    expect(bench().mode).toBe('lines')
    // A copy from a bag, a chest, an avatar or TAKE comes in by importShard: its DRAW kept, never automatic.
    const taken = ws().importShard({ ...src, id: 'from-a-bag' })
    const t = ws().shards.find((s) => s.id === taken)!
    expect([t.mode, drawIsAuto(t)]).toEqual(['lines', false])
    // An import's UPDATE keeps the bench shard's id but takes the file's DRAW, picked.
    const { next } = updatedShard(src, { ...oldShard(), mode: 'points' })
    expect([next.id, next.mode, drawIsAuto(next)]).toEqual([src.id, 'points', false])
    // A payload read back (a feed copy, an SNO import) has no mark.
    const back = fromPayload(toPayload(src), src.id)!
    expect([back.mode, drawIsAuto(back)]).toEqual(['lines', false])
  })

  it('a 3D file put into an empty automatic shard draws as the file is, SOLID with faces or POINTS for a cloud, and keeps it', () => {
    ws().create('Mesh')
    const mesh: ShardModel = { ...oldShard(), name: 'mesh.glb', mode: 'solid' }
    expect(ws().insertImport(mesh, 'Imported.')).toBe(true)
    expect([bench().mode, drawIsAuto(bench())]).toEqual(['solid', false])
    ws().create('Cloud')
    const cloud: ShardModel = { ...oldShard(), name: 'cloud.ply', mode: 'points', faces: [] }
    expect(ws().insertImport(cloud, 'Imported.')).toBe(true)
    expect([bench().mode, drawIsAuto(bench())]).toEqual(['points', false])
  })

  it("the bag's NEW SHARD opens an empty shard again only if it is lined up and its DRAW still automatic", () => {
    const id = ws().create('New blank')
    const blank = ws().shards.find((s) => s.id === id)!
    expect(reusableBlank(blank)).toBe(true)
    // Its DRAW picked, or not lined up, or made before (no mark): a new one is made instead, and nothing is rewritten.
    ws().setMode('solid')
    expect(reusableBlank(bench())).toBe(false)
    expect(reusableBlank(withOrigin(blank, false))).toBe(false)
    expect(reusableBlank({ ...newShard('Old blank'), mode: 'solid', extra: { origin: 'corner' } })).toBe(false)
    // Something in it: never reused.
    ws().create('Busy')
    ws().addVertex(at(0))
    expect(reusableBlank(bench())).toBe(false)
  })
})

describe('a DRAW already set is kept', () => {
  it('an old shard keeps its own mode, and a copy keeps its source', () => {
    ws().setMode('lines')
    const lines = bench()
    ws().create('Beside')
    expect(ws().shards.find((s) => s.id === lines.id)!.mode).toBe('lines')
    const copy = ws().duplicate(lines.id)
    expect(ws().shards.find((s) => s.id === copy)!.mode).toBe('lines')
    const pointsCopy = ws().importShard({ ...oldShard(), id: 'from-a-bag', mode: 'points' })
    expect(ws().shards.find((s) => s.id === pointsCopy)!.mode).toBe('points')
  })
})
