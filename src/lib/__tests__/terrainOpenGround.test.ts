/**
 * terrainOpenGround.test.ts - open ground (DECK-0009 §3.10a, cyberspace PR
 * #130): ONOSENDAI reads `ground: 0` as a developed plane (release 1, #985)
 * and writes one through DEVELOP (release 2). Against the DECK's own `develop` vectors
 * (fixtures/deck0009-blocks-vectors.json, #130's decks/blocks-vectors.json
 * byte for byte, which appends `develop` to master's sections):
 *
 * - a layer that only develops: its plaintext and its 117 bytes;
 * - outside any home: D develops, F surveys after D (layout A) or before D
 *   (layout B), seen by D, F, readers who follow both, only D or nobody,
 *   and on the twin plane: the counted surveys and develops, the base, and
 *   every cell, through the Stack and through composeView (what the scene
 *   draws), with no ground made for open ground;
 * - mining in D's view: every block shown was placed by a layer;
 * - in a home: H's develop decides for a reader who surveyed earlier; a face
 *   chunk of H's home developed by D, with and without H's survey;
 * - an older reader (revisions 2 and 3 only): D's developed plane set aside,
 *   F's ground in its place, D's twin plane still counted; a whole developed
 *   plane read for its values only by that reader, and decoded against an
 *   empty base by this one;
 * - the six tie-breaks between a survey and a develop;
 * - the eleven writer checks (mayDevelop, firstClaimGround);
 * - layers written before open ground still read exactly as before;
 * - the write release (DEVELOP): a develop with nothing built is the
 *   DECK's develop-only plane byte for byte; open ground is written as a
 *   diff over an empty base; a claim never changes (nextPlaintext never
 *   surveys a develop or develops a survey); a develop an earlier build
 *   rewrote goes out again, its cells explicit; a developed twin is carried
 *   unchanged; an emptied develop stays a develop; a new key names the
 *   author's develop; and the signing guard lets a NEW develop out only
 *   with the develop action's grant, never over another claim.
 */

import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { CELLS, idx, type ChunkBase } from '../terrain/coords'
import { generate } from '../terrain/generate'
import { OPEN_GROUND, isBaseGround, type GroundRevision } from '../terrain/groundRevision'
import {
  assertOpenGroundCarried, baseRevision, changesOf, firstClaim, countedLayers, decodePlane, emptiedPlaintext, encodePlane, encodeRuns, firstClaimGround, inHome, mayDevelop, nextPlaintext, parsePlaintext,
  planeGround, planeGroundRevision, planeWritable, plaintextJson, plaintextWritable, resolveStack, startAt, startFrom, surveysOf,
  type DecodedPlane, type LayerPlaintext, type PlaneObject, type StackLayer, type StackView, type SurveyEntry,
} from '../terrain/blockLayer'
import { composeView } from '../../store/terrainShare'
import V from './fixtures/deck0009-blocks-vectors.json'

const D = V.develop
type VLayer = { id: string; author: string; builder: string; created_at: number; cobuilders: string[]; planes: PlaneObject[] }
type VCell = { label: string; cell: number; value: number; from: string | null; rank: number | null }
type VView = {
  name: string; reader: string; follows: string[]; reads_ground_values: number[]; plane: number; set_aside: string[]
  counted_surveys: Array<{ id: string; ground: number; rank: number; surveyed: number }>; base_ground: number | null; cells: VCell[]
}

const chunkOf = (c: ReadonlyArray<string | number>, plane: number): ChunkBase => ({ x: BigInt(c[0]), y: BigInt(c[1]), z: BigInt(c[2]), plane })
const NOW = 2_000_000_000

const grounds = new Map<string, Uint8Array>()
function groundAt(c: ChunkBase, r: GroundRevision): Uint8Array {
  const k = `${c.x}|${c.y}|${c.z}|${c.plane}|${r}`
  let g = grounds.get(k)
  if (!g) { g = generate(c, null, r).blocks; grounds.set(k, g) }
  return g
}

/**
 * A layer as a reader reads it: each plane decoded against its own ground. A
 * reader that implements only `reads` (an older one: [2, 3]) sets aside a
 * surveyed plane at any other ground, as §3.10 says; this client reads 0, 2,
 * 3 and 4 through decodePlane itself.
 */
function readAs(l: VLayer, chunk: ReadonlyArray<string | number>, reads: readonly number[]): { layer: StackLayer; aside: Set<number> } {
  const planes: DecodedPlane[] = []
  const aside = new Set<number>()
  for (const pl of l.planes) {
    if (pl.survey && !reads.includes(pl.ground ?? 2)) { aside.add(pl.plane); continue }
    const r = planeGroundRevision(pl)
    const d = decodePlane(pl, r === null ? null : groundAt(chunkOf(chunk, pl.plane), r), l.created_at)
    if (d === null) throw new Error(`plane ${pl.plane} of ${l.id} is malformed`)
    if (d === 'aside') aside.add(pl.plane)
    else planes.push(d)
  }
  return { layer: { id: l.id, author: l.author, builder: l.builder, createdAt: l.created_at, cobuilders: l.cobuilders, planes }, aside }
}

/** One view of the vectors, checked through the Stack and through what the scene draws (composeView). */
function checkView(chunk: ReadonlyArray<string | number>, layers: readonly VLayer[], v: VView): void {
  const plane = v.plane as 0 | 1
  const base = chunkOf(chunk, plane)
  const read = layers.map((l) => readAs(l, chunk, v.reads_ground_values))
  expect(read.filter((r) => r.aside.has(plane)).map((r) => r.layer.id).sort(), `${v.name}: set aside`).toEqual([...v.set_aside].sort())
  const view: StackView = { me: v.reader, follows: new Set(v.follows), home: (a) => inHome(a, base) }
  const counted = countedLayers(read.map((r) => r.layer), view, new Set(), NOW)
  const surveys = surveysOf(counted, plane, view)
  const got = surveys.map((e) => ({ id: e.id, ground: e.revision, rank: e.rank, surveyed: e.surveyed })).sort((a, b) => (a.id < b.id ? -1 : 1))
  expect(got, `${v.name}: counted surveys and develops`).toEqual([...v.counted_surveys].sort((a, b) => (a.id < b.id ? -1 : 1)))
  expect(baseRevision(surveys), `${v.name}: base`).toBe(v.base_ground)
  const r = resolveStack(counted, plane, view)
  expect(r.baseRevision).toBe(v.base_ground)
  const g3 = groundAt(base, 3)
  const shown = composeView({
    ground: g3, revision: 3, groundAt: (rev) => groundAt(base, rev), own: null, explicit: new Set(), others: read.map((x) => x.layer),
    plane, view, myCrew: [], mutes: new Set(), now: NOW,
  })
  expect(shown.baseRevision).toBe(v.base_ground)
  // Open ground makes no ground: nothing is missing, so nothing waits on the generator.
  expect(shown.missing).toBeNull()
  for (const c of v.cells) {
    const i = r.from[c.cell]
    if (c.from === null) {
      expect(i, `${v.name}: ${c.label} shows the base`).toBe(-1)
    } else {
      expect(counted[i]?.id, `${v.name}: ${c.label} from`).toBe(c.from)
      expect(r.rank[c.cell], `${v.name}: ${c.label} rank`).toBe(c.rank)
      expect(r.values[c.cell]).toBe(c.value)
    }
    expect(shown.blocks[c.cell], `${v.name}: ${c.label} as drawn`).toBe(c.value)
  }
}

describe('a layer that only develops (§5.4, §3.10a)', () => {
  it('reads as a claim on open ground: surveyed, every cell empty, nothing changed', () => {
    expect(D.open_ground).toBe(OPEN_GROUND)
    expect(new TextEncoder().encode(D.develop_only_plaintext).length).toBe(D.develop_only_bytes)
    const p = parsePlaintext(D.develop_only_plaintext)!
    expect(p).not.toBeNull()
    const pl = p.planes[0]
    expect(planeGround(pl)).toBe(0)
    expect(planeGroundRevision(pl)).toBeNull()
    expect(isBaseGround(0) && isBaseGround(2) && isBaseGround(3) && isBaseGround(4) && isBaseGround(5) && !isBaseGround(1) && !isBaseGround(6)).toBe(true)
    const d = decodePlane(pl, null, 1_900_000_000)
    if (!d || d === 'aside') throw new Error('plane')
    expect(d).toMatchObject({ survey: true, ground: 0, surveyed: 1_800_000_000 })
    expect(d.changed).toEqual([])
    expect(d.values.every((x) => x === 0)).toBe(true)
    // The write release writes it: building on a plot is a new version of its develop.
    expect(planeWritable(pl)).toBe(true)
    expect(plaintextWritable(p)).toBe(true)
  })
})

describe('outside any home (§3.10a, §7.5)', () => {
  const o = D.outside_the_home
  for (const v of o.views as unknown as Array<VView & { layout: 'a' | 'b' }>) {
    it(v.name, () => checkView(o.chunk, (v.layout === 'a' ? o.layers_a : o.layers_b) as unknown as VLayer[], v))
  }

  it('mining in D\'s view: every block D sees was placed by a layer, none comes from the ground (rule 5)', () => {
    const v = (o.views as unknown as VView[])[0]
    const plane = v.plane as 0 | 1
    const base = chunkOf(o.chunk, plane)
    const layers = (o.layers_a as unknown as VLayer[]).map((l) => readAs(l, o.chunk, v.reads_ground_values).layer)
    const view: StackView = { me: v.reader, follows: new Set(v.follows), home: (a) => inHome(a, base) }
    const shown = composeView({ ground: groundAt(base, 3), revision: 3, groundAt: (r) => groundAt(base, r), own: null, explicit: new Set(), others: layers, plane, view, myCrew: [], mutes: new Set(), now: NOW })
    let nonEmpty = 0, placed = 0
    for (let c = 0; c < CELLS; c++) if (shown.blocks[c] !== 0) { nonEmpty++; if (shown.from[c] >= 0) placed++ }
    expect(nonEmpty).toBe(o.mining_in_d_view.non_empty_cells_shown)
    expect(placed).toBe(o.mining_in_d_view.of_them_placed_by_a_layer)
  })
})

describe('in a home (§3.10a, §7.5): only the home owner\'s claims count', () => {
  const h = D.in_the_home
  for (const v of h.views as unknown as VView[]) it(v.name, () => checkView(h.chunk, h.layers as unknown as VLayer[], v))

  // The face chunk's layers are not in the file; they are rebuilt as blocks-vectors.mjs writes them: D develops at 200 and
  // places Glowcore, H (the home owner) surveys at revision 3 at 600.
  const face = h.face
  const plane = face.chunk[3] as 0 | 1
  const fBase = chunkOf(face.chunk, plane)
  const plot = idx(4, 24, 4)
  const dPlane: PlaneObject = { plane, survey: true, surveyed: 200, ground: 0, form: 'diff', pal: [null, 42], cells: encodeRuns(Array.from({ length: CELLS }, (_, c) => (c === plot ? 1 : 0))) }
  const hPlane = encodePlane(plane, true, groundAt(fBase, 3), groundAt(fBase, 3), { revision: 3, surveyed: 600 })
  const id = (n: number): string => n.toString(16).padStart(2, '0').repeat(32)
  const faceD: VLayer = { id: id(0x21), author: D.authors.D, builder: id(0xbb), created_at: 1000, cobuilders: [], planes: [dPlane] }
  const faceH: VLayer = { id: id(0x22), author: D.authors.H, builder: id(0xbb), created_at: 1300, cobuilders: [], planes: [hPlane] }
  const views = face.views as unknown as VView[]
  it(views[0].name, () => checkView(face.chunk, [faceD, faceH], views[0]))
  it(views[1].name, () => checkView(face.chunk, [faceD], views[1]))
})

describe('an older reader (§3.10a "Readers that predate this section")', () => {
  const o = D.older_reader
  const layers = D.outside_the_home.layers_a as unknown as VLayer[]
  for (const v of o.views as unknown as VView[]) it(v.name, () => checkView(D.outside_the_home.chunk, layers, v))

  it('a developed plane in whole form: this reader decodes it over an empty base; an older one reads its values only', () => {
    const w = o.whole_form
    const pl = w.plane as unknown as PlaneObject
    const d = decodePlane(pl, null, 1000)
    if (!d || d === 'aside') throw new Error('plane')
    const want = w.implementing_reader_changed.map((c) => [idx(c.x, c.y, c.z), c.value]).sort((a, b) => a[0] - b[0])
    expect(d.changed.map((c) => [c, d.values[c]])).toEqual(want)
    // The older reader: a surveyed plane at a ground it does not implement takes no part in the Stack.
    const older = readAs({ id: 'w', author: D.authors.D, builder: D.authors.D, created_at: 1000, cobuilders: [], planes: [pl] }, D.outside_the_home.chunk, [2, 3])
    expect(w.older_reader_values_only).toBe(true)
    expect(older.aside.has(pl.plane)).toBe(true)
    expect(older.layer.planes).toEqual([])
    // This client sets aside a ground it does not implement in the same way (§3.10), 1 and 7 alike.
    expect(decodePlane({ ...pl, ground: 7 }, null, 1000)).toBe('aside')
    expect(decodePlane({ ...pl, ground: 1 }, null, 1000)).toBe('aside')
  })
})

describe('a layer written before open ground still reads as before', () => {
  it('a revision 2 diff and a revision 3 whole, as an older ONOSENDAI wrote them, decode against their own grounds', () => {
    const b = chunkOf(D.outside_the_home.chunk, 0)
    const g2 = groundAt(b, 2), g3 = groundAt(b, 3)
    const v2 = g2.slice(); v2[100] = 42; v2[g2.findIndex((x) => x !== 0)] = 0
    const p2 = encodePlane(0, true, v2, g2, { revision: 2, surveyed: 50 })
    const v3 = new Uint8Array(CELLS); v3[7] = 8
    const p3 = encodePlane(1, true, v3, g3, { revision: 3, surveyed: 60 })
    expect(p3.form).toBe('whole')
    const text = plaintextJson({ planes: [p2, p3], cobuilders: [] })
    const plain = parsePlaintext(text)!
    expect(plaintextWritable(plain)).toBe(true)
    const d2 = decodePlane(plain.planes[0], g2, 100), d3 = decodePlane(plain.planes[1], g3, 100)
    if (!d2 || d2 === 'aside' || !d3 || d3 === 'aside') throw new Error('plane')
    expect(d2.ground).toBe(2)
    expect(d3.ground).toBe(3)
    expect(Array.from(d2.values)).toEqual(Array.from(v2))
    expect(Array.from(d3.values)).toEqual(Array.from(v3))
    // A plane that does not survey reads over open space at any `ground`, 0 included.
    const unclaimed: PlaneObject = { plane: 0, survey: false, ground: 0, form: 'diff', pal: [null, 8], cells: [1, 0, -32766] }
    const du = decodePlane(unclaimed, null, 100)
    if (!du || du === 'aside') throw new Error('plane')
    expect(du.survey).toBe(false)
    expect(du.values[0]).toBe(8)
    expect(planeWritable(unclaimed)).toBe(true)
  })
})

describe('tie-breaks between a survey and a develop (§7.5)', () => {
  for (const t of D.ties as unknown as Array<{ name: string; surveys: SurveyEntry[]; base_ground: number }>) {
    it(t.name, () => expect(baseRevision(t.surveys)).toBe(t.base_ground))
  }
})

describe('writer checks (§3.10a rules 1 and 2): mayDevelop and firstClaimGround', () => {
  type Case = { name: string; view: SurveyEntry[]; author_claims: Array<{ ground: number; surveyed: number }>; choice: 'survey' | 'develop'; in_own_home?: boolean; may_develop: boolean; first_claim_ground: number | null }
  for (const c of D.writer_checks.cases as unknown as Case[]) {
    it(c.name, () => {
      const o = { view: c.view, authorClaims: c.author_claims, inOwnHome: c.in_own_home === true }
      expect(mayDevelop(o)).toBe(c.may_develop)
      // The DECK's newest revision is 5 (cyberspace, ground revision 5); this release still passes 4, its write revision
      // (groundWriteRevision), which the vectors cannot know, so the check uses the DECK's newest.
      expect(firstClaimGround({ ...o, choice: c.choice, newest: 5 })).toBe(c.first_claim_ground)
    })
  }
})

describe('the write release (§3.10a): a develop is written, and a claim never changes', () => {
  const b = chunkOf(D.outside_the_home.chunk, 0)
  const g3 = () => groundAt(b, 3)
  const empty = () => new Uint8Array(CELLS)
  const developed = (plane: 0 | 1): PlaneObject => ({ plane, survey: true, surveyed: 200, ground: 0, form: 'diff', pal: [null, 42], cells: [0, -7, 1, 0, -32758] })

  it('a develop with nothing built is the DECK\'s develop-only plane, byte for byte', () => {
    const pl = encodePlane(0, true, empty(), g3(), { revision: OPEN_GROUND, surveyed: 1_800_000_000 })
    expect(plaintextJson({ planes: [pl], cobuilders: [] })).toBe(D.develop_only_plaintext.replace(/}$/, ',"cobuilders":[]}'))
  })

  it('encodePlane writes open ground as a diff over an empty base (the ground passed is never read), and refuses a ground it does not make', () => {
    const values = empty(); values[9] = 42; values[10] = 77
    const pl = encodePlane(0, true, values, g3(), { revision: OPEN_GROUND, surveyed: 500 }, new Set([11]))
    expect(pl).toMatchObject({ plane: 0, survey: true, ground: 0, surveyed: 500, form: 'diff' })
    const d = decodePlane(pl, null, 600)
    if (!d || d === 'aside') throw new Error('plane')
    expect(d.changed).toEqual([9, 10, 11])
    expect([d.values[9], d.values[10], d.values[11], d.values[12]]).toEqual([42, 77, 0, 0])
    // Even a develop that fills the whole chunk stays a diff (the DECK's form, which an older reader sets aside unread).
    expect(encodePlane(0, true, new Uint8Array(CELLS).fill(5), g3(), { revision: OPEN_GROUND, surveyed: 1 }).form).toBe('diff')
    expect(() => encodePlane(0, true, g3(), g3(), { revision: 7 as unknown as GroundRevision, surveyed: 1 })).toThrow()
    expect(() => encodePlane(0, true, g3(), g3(), { revision: 1 as unknown as GroundRevision, surveyed: 1 })).toThrow()
  })

  it('a claim never changes: nextPlaintext never surveys a developed plane nor develops a surveyed one; a ground set aside is never rewritten', () => {
    const prev: LayerPlaintext = { planes: [developed(0)], cobuilders: [] }
    expect(() => nextPlaintext(prev, 0, g3(), g3(), { revision: 3, surveyed: 200 })).toThrow(/never changes/)
    const surveyed: LayerPlaintext = { planes: [encodePlane(0, true, g3(), g3(), { revision: 3, surveyed: 100 })], cobuilders: [] }
    expect(() => nextPlaintext(surveyed, 0, empty(), empty(), { revision: OPEN_GROUND, surveyed: 100 })).toThrow(/never changes/)
    const unknown: LayerPlaintext = { planes: [{ ...developed(0), ground: 7 }], cobuilders: [] }
    expect(() => nextPlaintext(unknown, 0, g3(), g3(), { revision: 3, surveyed: 500 })).toThrow(/never rewritten/)
    // Building on your plot: a new version of the develop, its date carried.
    const values = empty(); values[8] = 42; values[20] = 9
    const next = nextPlaintext(prev, 0, values, empty(), { revision: OPEN_GROUND, surveyed: 200 }, [], new Set(), 900)!
    expect(next.planes[0]).toMatchObject({ plane: 0, survey: true, ground: 0, surveyed: 200, form: 'diff' })
    expect(() => assertOpenGroundCarried(next, [prev])).not.toThrow()
  })

  it('restore: a develop goes out again over the survey an earlier build wrote at its date, those cells explicit', () => {
    const rewritten: LayerPlaintext = { planes: [encodePlane(0, true, g3(), g3(), { revision: 3, surveyed: 200 }, new Set([3]))], cobuilders: [] }
    const values = empty()
    const next = nextPlaintext(rewritten, 0, values, empty(), { revision: OPEN_GROUND, surveyed: 200 }, [], new Set([3]), 900, true)!
    expect(next.planes[0]).toMatchObject({ ground: 0, surveyed: 200, form: 'diff' })
    const d = decodePlane(next.planes[0], null, 901)
    if (!d || d === 'aside') throw new Error('plane')
    expect(d.changed).toEqual([3])
    // Signed with the develop's grant, over a survey of the same date; never over a survey of another date.
    expect(() => assertOpenGroundCarried(next, [rewritten], [{ plane: 0, surveyed: 200 }])).not.toThrow()
    const other: LayerPlaintext = { planes: [encodePlane(0, true, g3(), g3(), { revision: 3, surveyed: 150 })], cobuilders: [] }
    expect(() => assertOpenGroundCarried(next, [other], [{ plane: 0, surveyed: 200 }])).toThrow(/never over another claim/)
  })

  it('writing the other plane keeps the developed twin exactly as written, ground 0 included', () => {
    const twin = developed(1)
    const prev: LayerPlaintext = { planes: [twin], cobuilders: [] }
    const values = g3().slice(); values[5] = 8
    const next = nextPlaintext(prev, 0, values, g3(), { revision: 3, surveyed: 500 }, [], new Set(), 900)!
    expect(next.planes.map((p) => p.plane)).toEqual([0, 1])
    expect(next.planes[0]).toMatchObject({ survey: true, ground: 3 })
    expect(next.planes[1]).toEqual(twin)
    const back = parsePlaintext(plaintextJson(next))!
    expect(back.planes[1]).toEqual(twin)
    expect(back.planes[1].ground).toBe(0)
  })

  it('an emptied version keeps a develop a develop, its date kept and its cells gone; a ground set aside is carried as it is', () => {
    const p: LayerPlaintext = { planes: [developed(0), encodePlane(1, true, g3(), g3(), { revision: 3, surveyed: 100 })], cobuilders: [] }
    const e = emptiedPlaintext(p, [], 1000)
    expect(e.planes[0]).toEqual({ plane: 0, survey: true, surveyed: 200, ground: 0, form: 'diff', pal: [null], cells: [0, -32767] })
    expect(e.planes[1]).toMatchObject({ plane: 1, survey: true, ground: 3, pal: [null], cells: [0, -32767] })
    expect(() => assertOpenGroundCarried(e, [p])).not.toThrow()
    const aside = { ...developed(0), ground: 7 }
    expect(emptiedPlaintext({ planes: [aside], cobuilders: [] }, [], 1000).planes[0]).toEqual(aside)
  })

  it('a new key names the author\'s own earliest claim, a develop included: startFrom writes it over open ground', () => {
    const dev = { changes: { survey: true, cells: new Map<number, number>([[8, 42]]), revision: OPEN_GROUND as 0, surveyed: 200 }, builder: 'a'.repeat(64), id: 'b'.repeat(64) }
    const sur = { changes: { survey: true, cells: new Map<number, number>(), revision: 3 as const, surveyed: 300 }, builder: 'c'.repeat(64), id: 'd'.repeat(64) }
    expect(startAt([sur, dev])).toEqual({ revision: 0, surveyed: 200 })
    const fromDev = new Map([[0 as const, dev.changes]])
    const mine = new Map([[0 as const, { survey: true, cells: new Map<number, number>([[30, 7]]), revision: 3 as const, surveyed: 300 }]])
    const plain = startFrom([{ changes: fromDev, createdAt: 1000, builder: dev.builder, id: dev.id }], mine, (_p, r) => groundAt(b, r), [])
    expect(plain.planes[0]).toMatchObject({ plane: 0, survey: true, ground: 0, surveyed: 200, form: 'diff' })
    const ch = changesOf(plain, () => null, 1001).get(0)!
    expect([...ch.cells].sort((x, y) => x[0] - y[0])).toEqual([[8, 42], [30, 7]])
    // Signed: it names a develop one of the layers it was built from makes.
    expect(() => assertOpenGroundCarried(plain, [{ planes: [developed(0)], cobuilders: [] }])).not.toThrow()
    expect(plaintextWritable({ planes: [developed(0)], cobuilders: [] })).toBe(true)
  })

  it('the signing guard: a new develop goes out only with the develop action\'s grant; a develop is never surveyed', () => {
    const twin = developed(1)
    const survey = encodePlane(0, true, g3(), g3(), { revision: 3, surveyed: 100 })
    const prev: LayerPlaintext = { planes: [survey, twin], cobuilders: [] }
    // Carried as it was, from the previous version or from another key's layer: signed.
    expect(() => assertOpenGroundCarried({ planes: [survey, twin], cobuilders: ['f'.repeat(64)] }, [prev])).not.toThrow()
    expect(() => assertOpenGroundCarried({ planes: [twin], cobuilders: [] }, [null, { planes: [twin], cobuilders: [] }])).not.toThrow()
    // No develop at all: nothing to check.
    expect(() => assertOpenGroundCarried({ planes: [survey], cobuilders: [] }, [])).not.toThrow()
    // A new version of a develop (same plane, same date), built on: signed.
    expect(() => assertOpenGroundCarried({ planes: [survey, { ...twin, pal: [null, 8] }], cobuilders: [] }, [prev])).not.toThrow()
    // A new develop with no grant, one redated, one moved to the other plane, one over a survey: never signed.
    expect(() => assertOpenGroundCarried({ planes: [twin], cobuilders: [] }, [null])).toThrow(/develop action/)
    expect(() => assertOpenGroundCarried({ planes: [survey, { ...twin, surveyed: 199 }], cobuilders: [] }, [prev])).toThrow(/develop action/)
    expect(() => assertOpenGroundCarried({ planes: [developed(0), twin], cobuilders: [] }, [prev])).toThrow(/develop action/)
    // With the develop action's grant (its plane and date): a first develop is signed; a grant for another date or plane is not.
    expect(() => assertOpenGroundCarried({ planes: [developed(0)], cobuilders: [] }, [null], [{ plane: 0, surveyed: 200 }])).not.toThrow()
    expect(() => assertOpenGroundCarried({ planes: [developed(0)], cobuilders: [] }, [null], [{ plane: 0, surveyed: 201 }])).toThrow(/develop action/)
    expect(() => assertOpenGroundCarried({ planes: [developed(0)], cobuilders: [] }, [null], [{ plane: 1, surveyed: 200 }])).toThrow(/develop action/)
    // A grant never develops over a claim of another date: the survey at 100 stays.
    expect(() => assertOpenGroundCarried({ planes: [developed(0)], cobuilders: [] }, [prev], [{ plane: 0, surveyed: 200 }])).toThrow(/never over another claim/)
    // A developed plane is never surveyed again: a survey where the previous version developed is not signed.
    expect(() => assertOpenGroundCarried({ planes: [encodePlane(1, true, g3(), g3(), { revision: 3, surveyed: 200 })], cobuilders: [] }, [prev])).toThrow(/never surveyed/)
  })

  it('firstClaim names the survey or develop that decides the base', () => {
    const t = (D.ties as unknown as Array<{ surveys: SurveyEntry[]; base_ground: number }>)[0]
    expect(firstClaim(t.surveys)?.revision).toBe(t.base_ground)
    expect(firstClaim([])).toBeNull()
  })

  it('only the develop paths name ground 0 for a write: the develop action, a first claim on a plot, and the device\'s develop record', () => {
    const root = join(__dirname, '..', '..')
    const files: string[] = []
    const walk = (dir: string): void => {
      for (const f of readdirSync(dir)) {
        const p = join(dir, f)
        if (f === '__tests__' || f === 'test') continue
        if (statSync(p).isDirectory()) walk(p)
        else if (/\.(ts|tsx)$/.test(f)) files.push(p)
      }
    }
    walk(root)
    expect(files.length).toBeGreaterThan(100)
    const hits = new Set<string>()
    for (const f of files) {
      const text = readFileSync(f, 'utf8')
      const lines = text.split('\n')
      lines.forEach((line) => {
        if (/^\s*(\*|\/\/)/.test(line)) return
        if (/choice:\s*'develop'/.test(line) || /\bground:\s*(0|OPEN_GROUND)\b/.test(line) || /\brevision:\s*(0|OPEN_GROUND)\b/.test(line)
          || /(encodePlane|nextPlaintext|startFrom|writeSurveyed|encodeLayer)\([^)]*OPEN_GROUND/.test(line)
          || /claimChunk\([^)]*'develop'/.test(line)) hits.add(f.slice(root.length + 1))
      })
    }
    // store/useTerrain.ts: the develop action and a first claim on a plot (§3.10a rule 2); lib/terrain/terrainDb.ts: develops read back
    // from where they are kept on the device.
    expect([...hits].sort()).toEqual(['lib/terrain/terrainDb.ts', 'store/useTerrain.ts'])
  })
})
