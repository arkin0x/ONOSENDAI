/**
 * compileLabel.test.ts - the owner's "random island of blocks said it would compile" (compile-wrong.mp4,
 * 2026-11-28): with the Compiler he aimed at an island of natural ground he had dug round (his layers hold no placed
 * block there) and the preview said COMPILES, the smash "No blueprint matches." His ruling: "COMPILE means it is a
 * known recipe you have or have made before, and it shows the name too. 'COMPILES: Item Name'. Otherwise, 'UNKNOWN
 * RESULT' if its a built (not natural) island. BREAKS if the island or land is unbuilt (natural)."
 */

import { describe, expect, it } from 'vitest'
import { TerrainWorld } from '../../terrain/world'
import { generate } from '../../terrain/generate'
import { idx } from '../../terrain/coords'
import { smashGroup, compiles, compile, type SmashDeps } from '../smash'
import { arrangementFrom } from '../arrangement'
import { knownBuildsOf, needsVerify, verifyCard, type KnownBuild } from '../knownBuilds'
import { PREVIEW_COMPILES, PreviewTracker, previewColorOf } from '../smashPreview'
import { useBlueprints, scheduleVerify, resetVerifyForTests } from '../../../store/useBlueprints'
import { knownNow } from '../../../store/knownBuildsNow'
import inspector from 'node:inspector'
import { makeBlueprint, makerSecret } from '../make'
import type { BlueprintCard } from '../blueprintDb'
import { naturalOf, nearMiss } from '../nearMiss'
import { previewLabel, smashPreview } from '../smashPreview'
import { smashAsk } from '../smashConfirm'
import * as format from '../format'
import { vi } from 'vitest'
import { COMPILER_RECIPE, GRIDSTONE, QUARRY_CHARGE_RECIPE, RUSTBAND, UMBERSLATE } from '../recipes'
import { KINDS } from '../../terrain/blocks'
import { AURORA_RECIPE } from '../../aurora/auroraRecipe'
import { cellAt } from '../format'
import { afterFirst } from '../../../test/leastOf'

type B = readonly [number, number, number, number]
const FROSTSHALE_ID = KINDS.find((k) => k.name === 'Frostshale')!.id
/** What a built island the player does not know says (owner's words). */
const OTHER_BUILD = 'UNKNOWN RESULT'
const AXES = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: -1 } } as never

/** His chunk (plane 1, ground revision 3) where he smashed: its real generated ground, unchanged. */
const HIS_CHUNK = { x: 27058828588419273601055968n, y: 38658414041290762798211968n, z: 15931858285069632374843552n, plane: 1 }

function worldOf(gen: Uint8Array, placed: ReadonlyArray<B> = [], origin: unknown = { x: 0n, y: 0n, z: 0n, plane: 1 }): { w: TerrainWorld; read: (x: number, y: number, z: number) => number } {
  const w = new TerrainWorld(origin as never, AXES)
  const s = w.slotAt(0, 0, 0, true)!
  w.setBlocks(s.key, gen, gen.slice())
  for (const [x, y, z, id] of placed) w.setCs(x, y, z, id)
  return { w, read: (x, y, z) => w.blockCs(x, y, z) }
}

/** The labels from every block, in a hand. */
function labels(read: (x: number, y: number, z: number) => number, cells: ReadonlyArray<readonly number[]>, bare: boolean, natural?: (x: number, y: number, z: number) => boolean): string[] {
  return [...new Set(cells.map(([x, y, z]) => previewLabel(smashPreview(read, [x, y, z], bare, natural)!)))]
}

describe("the owner's island", () => {
  it('natural ground he dug round in his chunk, left floating: BREAKS from every block, nothing compiled, nothing asked', () => {
    // His chunk's real generated ground; everything round a small natural knot dug away, as his layers show the area
    // (thousands of cells mined, no block placed), so the knot floats: natural blocks only.
    const gen = generate(HIS_CHUNK, null, 3).blocks
    const { w, read } = worldOf(gen, [], HIS_CHUNK)
    const keep = (x: number, y: number, z: number): boolean => x >= 16 && x <= 18 && y >= 24 && y <= 25 && z >= 3 && z <= 4
    for (let y = 18; y <= 31; y++) for (let z = 0; z <= 11; z++) for (let x = 9; x <= 26; x++) if (!keep(x, y, z) && read(x, y, z)) w.setCs(x, y, z, 0)
    const island: Array<[number, number, number]> = []
    for (let y = 24; y <= 25; y++) for (let z = 3; z <= 4; z++) for (let x = 16; x <= 18; x++) if (read(x, y, z)) island.push([x, y, z])
    expect(island.length).toBeGreaterThan(5)
    const natural = naturalOf(w)
    expect(island.every(([x, y, z]) => natural!(x, y, z))).toBe(true)
    for (const bare of [false, true]) {
      for (const [x, y, z] of island) {
        const g = smashGroup(read, [x, y, z], bare, natural)
        expect(g.naturalOnly).toBe(true)
        expect(compiles(g.arrangement)).toBe(false)
        expect(nearMiss(read, [x, y, z], natural)).toBeNull()
        expect(smashAsk(read, [x, y, z], bare, natural)).toBeNull()
      }
      expect(labels(read, island, bare, natural).every((l) => l.startsWith('BREAKS'))).toBe(true)
    }
    // Without telling natural ground, as live did: it compiled, and the preview said COMPILES.
    expect(compiles(smashGroup(read, island[0], false).arrangement)).toBe(true)
  })
})

describe('natural and placed islands', () => {
  it('a natural floating island of mixed ground: BREAKS', () => {
    const gen = new Uint8Array(32768)
    const cells: B[] = [[10, 10, 10, FROSTSHALE_ID], [11, 10, 10, UMBERSLATE], [11, 11, 10, RUSTBAND], [12, 11, 11, FROSTSHALE_ID]]
    for (const [x, y, z, id] of cells) gen[idx(x, y, z)] = id
    const { w, read } = worldOf(gen)
    for (const bare of [true, false]) expect(labels(read, cells, bare, naturalOf(w)).every((l) => l.startsWith('BREAKS'))).toBe(true)
  })

  it('the same island with one placed block: UNKNOWN RESULT from every block (it is compiled; a blueprint may match)', () => {
    const gen = new Uint8Array(32768)
    const nat: B[] = [[10, 10, 10, FROSTSHALE_ID], [11, 10, 10, UMBERSLATE], [11, 11, 10, RUSTBAND]]
    for (const [x, y, z, id] of nat) gen[idx(x, y, z)] = id
    const placed: B[] = [[12, 11, 11, GRIDSTONE]]
    const { w, read } = worldOf(gen, placed)
    for (const bare of [true, false]) {
      expect(labels(read, [...nat, ...placed], bare, naturalOf(w))).toEqual([OTHER_BUILD])
      expect(compiles(smashGroup(read, [10, 10, 10], bare, naturalOf(w)).arrangement)).toBe(true)
    }
  })

  it('a placed random island: UNKNOWN RESULT', () => {
    const placed: B[] = [[5, 5, 5, GRIDSTONE], [6, 5, 5, RUSTBAND], [6, 6, 6, UMBERSLATE]]
    const { w, read } = worldOf(new Uint8Array(32768), placed)
    expect(labels(read, placed, true, naturalOf(w))).toEqual([OTHER_BUILD])
    expect(labels(read, placed, false, naturalOf(w))).toEqual([OTHER_BUILD])
  })

  it('the game recipes say COMPILES and their names', () => {
    for (const [recipe, label, bare] of [[QUARRY_CHARGE_RECIPE, 'COMPILES: The Quarry Charge', true], [COMPILER_RECIPE, 'COMPILES: The Compiler', false], [AURORA_RECIPE, 'COMPILES: The Aurora', true]] as const) {
      const cells: B[] = []
      recipe.cells.forEach((id, i) => { if (id) { const [x, y, z] = cellAt(recipe.size, i); cells.push([x + 8, y + 8, z + 8, id]) } })
      const { w, read } = worldOf(new Uint8Array(32768), cells)
      expect(labels(read, cells, bare, naturalOf(w))).toEqual([label])
    }
  })
})

describe('known builds: COMPILES and the name only where the smash yields it', () => {
  const me = 'b'.repeat(64)
  const maker = 'd'.repeat(64)
  const sign = (pubkey: string) => async (t: Record<string, unknown>) => ({ ...t, id: (pubkey === me ? 'e' : 'f').repeat(64), pubkey, sig: 'c'.repeat(128) }) as never
  const build: B[] = [[5, 5, 5, GRIDSTONE], [6, 5, 5, RUSTBAND], [6, 6, 5, UMBERSLATE]]
  const arrangement = (): ReturnType<typeof arrangementFrom> => arrangementFrom(build.map(([x, y, z, id]) => ({ at: [x, y, z] as [number, number, number], id })))
  const deps = (records: Array<{ tags: string[][] }>): SmashDeps => ({
    known: async (lookup) => records.filter((r) => r.tags.find((t) => t[0] === 'd')?.[1] === lookup) as never,
    relay: async () => null, remember: () => {}, me: () => me, follows: () => new Set(), muted: () => new Set(), lockHeights: () => [], regionKey: () => null,
  })
  const card = (record: unknown, source: 'made' | 'found', secret?: unknown): BlueprintCard => ({ rowKey: 'r', owner: me, lookup: '', record: record as never, source, at: 1, secret: secret as never, prizeKind: 'sno' })

  it('a MINE card: COMPILES: <its title> from every block, and the smash yields it', async () => {
    const a = arrangement()!
    const made = await makeBlueprint({ arrangement: a, shown: () => false, title: 'Little Lamp', prize: { type: 'sno', payload: { v: 2 } }, reveal: 'description', text: 'a lamp', lock: 'standard' }, sign(me))
    if ('refused' in made) throw new Error(made.refused)
    const known = knownBuildsOf([card(made.record, 'made', makerSecret(a, made.key))], new Set(), me)
    const { w, read } = worldOf(new Uint8Array(32768), build)
    expect(new Set(build.map(([x, y, z]) => previewLabel(smashPreview(read, [x, y, z], true, naturalOf(w), known)!)))).toEqual(new Set(['COMPILES: Little Lamp']))
    const out = await compile(smashGroup(read, [5, 5, 5], true, naturalOf(w)).arrangement!, deps([made.record]))
    expect(out.found.map((f) => f.name)).toContain('Little Lamp')
  }, 120_000)

  it('a HELD card that reveals every block: COMPILES: <its title>; one with hidden blocks: UNKNOWN RESULT', async () => {
    const a = arrangement()!
    const open = await makeBlueprint({ arrangement: a, shown: () => true, title: 'Open Arch', prize: { type: 'sno', payload: { v: 2 } }, reveal: 'description', text: 'an arch', lock: 'standard' }, sign(maker))
    if ('refused' in open) throw new Error(open.refused)
    const { w, read } = worldOf(new Uint8Array(32768), build)
    // Not checked yet: not known. Checked against its lookup (the key made, the prize never opened): known.
    expect(knownBuildsOf([card(open.record, 'found')], new Set(), me)).toEqual([])
    const found = card(open.record, 'found')
    found.lookup = open.lookup
    expect(needsVerify(found)).toBe(true)
    expect(await verifyCard(found)).toBe(true)
    const held = knownBuildsOf([{ ...found, verified: true }], new Set(), me)
    expect(previewLabel(smashPreview(read, [6, 6, 5], false, naturalOf(w), held)!)).toBe('COMPILES: Open Arch')
    const out = await compile(smashGroup(read, [6, 6, 5], false, naturalOf(w)).arrangement!, deps([open.record]))
    expect(out.found.map((f) => f.name)).toContain('Open Arch')
    // Its maker muted: never opened, so not known either.
    expect(knownBuildsOf([{ ...found, verified: true }], new Set([maker]), me)).toEqual([])
    const smoke = await makeBlueprint({ arrangement: a, shown: (i) => i !== 0 && a.cells[i] !== GRIDSTONE, title: 'Smoky Arch', prize: { type: 'sno', payload: { v: 2 } }, reveal: 'description', text: 'an arch', lock: 'standard' }, sign(maker))
    if ('refused' in smoke) throw new Error(smoke.refused)
    expect(previewLabel(smashPreview(read, [6, 6, 5], false, naturalOf(w), knownBuildsOf([card(smoke.record, 'found')], new Set(), me))!)).toBe('UNKNOWN RESULT')
  }, 120_000)

  it('a location-locked card: UNKNOWN RESULT (only its region\'s key could tell)', async () => {
    const a = arrangement()!
    const locked = await makeBlueprint({ arrangement: a, shown: () => true, title: 'Here Only', prize: { type: 'sno', payload: { v: 2 } }, reveal: 'description', text: 'here', lock: 'location', height: 5, regionKey: new Uint8Array(32).fill(7) }, sign(me))
    if ('refused' in locked) throw new Error(locked.refused)
    const known = knownBuildsOf([card(locked.record, 'made', makerSecret(a, locked.key))], new Set(), me)
    expect(known).toEqual([])
    const { w, read } = worldOf(new Uint8Array(32768), build)
    expect(previewLabel(smashPreview(read, [5, 5, 5], true, naturalOf(w), known)!)).toBe('UNKNOWN RESULT')
  }, 120_000)

  it('a card that lies (its d tag from build B, its shown blocks build A): checked false, never COMPILES', async () => {
    const a = arrangement()!
    const other = arrangementFrom([{ at: [0, 0, 0], id: GRIDSTONE }, { at: [1, 0, 0], id: GRIDSTONE }])!
    const honestA = await makeBlueprint({ arrangement: a, shown: () => true, title: 'Looks Like A', prize: { type: 'sno', payload: { v: 2 } }, reveal: 'description', text: 'a', lock: 'standard' }, sign(maker))
    const madeB = await makeBlueprint({ arrangement: other, shown: () => true, title: 'Really B', prize: { type: 'sno', payload: { v: 2 } }, reveal: 'description', text: 'b', lock: 'standard' }, sign(maker))
    if ('refused' in honestA || 'refused' in madeB) throw new Error('refused')
    const lie = { ...honestA.record, tags: honestA.record.tags.map((t) => (t[0] === 'd' ? ['d', madeB.lookup] : t)) }
    const liar: BlueprintCard = { rowKey: `${me}/lie`, owner: me, lookup: madeB.lookup, record: lie as never, source: 'found', at: 2 }
    expect(await verifyCard(liar)).toBe(false)
    // Through the store's background check too: kept as verified false, and never named.
    useBlueprints.setState({ owner: me, cards: [liar] })
    resetVerifyForTests()
    await scheduleVerify(0)
    const kept = useBlueprints.getState().cards[0]
    expect(kept.verified).toBe(false)
    const { w, read } = worldOf(new Uint8Array(32768), build)
    expect(previewLabel(smashPreview(read, [5, 5, 5], true, naturalOf(w), knownBuildsOf([kept], new Set(), me))!)).toBe('UNKNOWN RESULT')
    expect(previewLabel(smashPreview(read, [5, 5, 5], true, naturalOf(w), knownBuildsOf([{ ...kept, verified: undefined }], new Set(), me))!)).toBe('UNKNOWN RESULT')
    useBlueprints.setState({ cards: [] })
  }, 180_000)

  it('a MINE card that is a near miss of the Quarry Charge: COMPILES: My Charge in mint, and nothing asked', async () => {
    const q: B[] = []
    QUARRY_CHARGE_RECIPE.cells.forEach((id, i) => { if (id) { const [x, y, z] = cellAt(QUARRY_CHARGE_RECIPE.size, i); if (!(y === 2)) q.push([x + 8, y + 8, z + 8, id]) } })
    const a = arrangementFrom(q.map(([x, y, z, id]) => ({ at: [x, y, z] as [number, number, number], id })))!
    const made = await makeBlueprint({ arrangement: a, shown: () => false, title: 'My Charge', prize: { type: 'sno', payload: { v: 2 } }, reveal: 'description', text: 'mine', lock: 'standard' }, sign(me))
    if ('refused' in made) throw new Error(made.refused)
    const known = knownBuildsOf([card(made.record, 'made', makerSecret(a, made.key))], new Set(), me)
    const { w, read } = worldOf(new Uint8Array(32768), q)
    // Without the card it is the Quarry Charge missing a block.
    expect(previewLabel(smashPreview(read, [9, 9, 9], true, naturalOf(w))!)).toBe('MISSING A BLOCK')
    for (const [x, y, z] of q) {
      const p = smashPreview(read, [x, y, z], true, naturalOf(w), known)!
      expect(previewLabel(p)).toBe('COMPILES: My Charge')
      expect(previewColorOf(p)).toBe(PREVIEW_COMPILES)
      expect(p.miss).toBeNull()
      expect(smashAsk(read, [x, y, z], true, naturalOf(w), known)).toBeNull()
    }
  }, 120_000)
})

describe('known builds: order, newest record, kinds, refresh', () => {
  const me = 'b'.repeat(64), friend = 'a'.repeat(64), stranger = 'c'.repeat(64)
  const a = arrangementFrom([{ at: [0, 0, 0], id: GRIDSTONE }, { at: [1, 0, 0], id: RUSTBAND }])!
  /** A card with a fake record (only its maker, time, title and the shown blocks matter here), made by `maker`. */
  function fake(maker: string, title: string, at: number, extra: Partial<BlueprintCard> = {}): BlueprintCard {
    const secret = makerSecret(a, new Uint8Array(32))
    const record = { id: `${maker.slice(0, 4)}${at}`.padEnd(64, '0'), pubkey: maker, created_at: at, kind: 33343, tags: [['d', 'l'.repeat(64)], ['title', title]], content: '', sig: '' }
    return { rowKey: `${me}/${record.id}`, owner: me, lookup: 'l'.repeat(64), record: record as never, source: 'made', at, secret, prizeKind: 'sno', ...extra }
  }

  it('names in the smash order: yours, then people you follow, then everyone else, newest first; the newest record of a maker', () => {
    // knownBuildsOf reads each record (format.ts): stand-in records are read through a spy.
    const order = (cards: BlueprintCard[], follows: string[]): string[] => knownBuildsOfForTest(cards, me, follows)
    expect(order([fake(stranger, 'Theirs', 30), fake(friend, 'Friend', 20), fake(me, 'Mine', 10)], [friend])).toEqual(['Mine', 'Friend', 'Theirs'])
    expect(order([fake(stranger, 'Older', 10), fake(stranger, 'Newer', 20)], [])).toEqual(['Newer'])
    expect(order([fake(friend, 'Weird', 10, { prizeKind: 'weird' as never })], [])).toEqual([])
    // The newest record of a maker decides: a verified older "Old" under a newer card not checked yet names nothing.
    const held = (title: string, at: number, verified?: boolean): BlueprintCard => fake(stranger, title, at, { source: 'found', secret: undefined, verified })
    expect(order([held('Old', 10, true), held('New', 20)], [])).toEqual([])
    expect(order([held('Old', 10, true), held('New', 20, false)], [])).toEqual([])
    expect(order([held('Old', 10, true), held('New', 20, true)], [])).toEqual(['New'])
  })

  it('knownNow allocates nothing frame to frame while nothing it reads changes', async () => {
    const first = knownNow()
    for (let i = 0; i < 100; i++) expect(knownNow()).toBe(first)
    const s = new inspector.Session()
    s.connect()
    const post = <T>(method: string, params?: object): Promise<T> => new Promise((resolve, reject) => { s.post(method, params as never, (e, r) => (e ? reject(e) : resolve(r as T))) })
    const sum = (n: { selfSize: number; children: unknown[] }): number => n.selfSize + n.children.reduce((t: number, c) => t + sum(c as never), 0)
    const kb = async (): Promise<number> => {
      await post('HeapProfiler.startSampling', { samplingInterval: 256, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true })
      for (let i = 0; i < 20000; i++) knownNow()
      const { profile } = await post<{ profile: { head: { selfSize: number; children: unknown[] } } }>('HeapProfiler.stopSampling')
      return sum(profile.head) / 1024
    }
    try {
      // 20,000 frames: a few KB of profiler noise at most; a Set and a sort per frame would be megabytes.
      expect(await afterFirst(kb, 64)).toBeLessThan(64)
    } finally { s.disconnect() }
  })

  it('the preview works itself out again when what is known changes, aimed at the same block', () => {
    let n = 0
    const tracker = new PreviewTracker(() => { n++; return null }, 0)
    const field = {}
    const known1: KnownBuild[] = [], known2: KnownBuild[] = []
    tracker.step({ field, x: 1, y: 2, z: 3, bare: true, version: 1, known: known1 }, 0)
    tracker.step({ field, x: 1, y: 2, z: 3, bare: true, version: 1, known: known1 }, 10)
    expect(n).toBe(1)
    tracker.step({ field, x: 1, y: 2, z: 3, bare: true, version: 1, known: known2 }, 20)
    expect(n).toBe(2)
  })
})

/** knownBuildsOf over stand-in records: readRecord answers with the record's title and a standard sheet of its shown blocks. */
function knownBuildsOfForTest(cards: BlueprintCard[], me: string, follows: string[]): string[] {
  const spy = vi.spyOn(format, 'readRecord').mockImplementation((ev: { tags: string[][] }) => ({ title: ev.tags.find((t) => t[0] === 'title')![1], sheet: { lock: 'standard', size: { x: 2, y: 1, z: 1 } }, cells: [1, 5] }) as never)
  try { return knownBuildsOf(cards, new Set(), me, new Set(follows)).map((k) => k.name) } finally { spy.mockRestore() }
}
