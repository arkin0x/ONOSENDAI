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
import { knownBuildsOf } from '../knownBuilds'
import { makeBlueprint, makerSecret } from '../make'
import type { BlueprintCard } from '../blueprintDb'
import { naturalOf, nearMiss } from '../nearMiss'
import { previewLabel, smashPreview } from '../smashPreview'
import { smashAsk } from '../smashConfirm'
import { COMPILER_RECIPE, GRIDSTONE, QUARRY_CHARGE_RECIPE, RUSTBAND, UMBERSLATE } from '../recipes'
import { KINDS } from '../../terrain/blocks'
import { cellAt } from '../format'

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
    for (const [recipe, label, bare] of [[QUARRY_CHARGE_RECIPE, 'COMPILES: The Quarry Charge', true], [COMPILER_RECIPE, 'COMPILES: The Compiler', false]] as const) {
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
    const held = knownBuildsOf([card(open.record, 'found')], new Set(), me)
    expect(previewLabel(smashPreview(read, [6, 6, 5], false, naturalOf(w), held)!)).toBe('COMPILES: Open Arch')
    const out = await compile(smashGroup(read, [6, 6, 5], false, naturalOf(w)).arrangement!, deps([open.record]))
    expect(out.found.map((f) => f.name)).toContain('Open Arch')
    // Its maker muted: never opened, so not known either.
    expect(knownBuildsOf([card(open.record, 'found')], new Set([maker]), me)).toEqual([])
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
})
