/**
 * ultraReport.test.tsx - the ULTRASURVEY report (owner, 2026-12-29; onosendai/brawler-build-2026-12-28/ULTRA-REPORT-BRIEF.md):
 * - COMMON MATERIALS summed over every scanned chunk of the 27; FINDS one row each, never summed;
 * - round 2 (owner, 2026-12-29): FINDS first, grouped by kind, rarest kind first, each group's totals the sum of its
 *   chunks' rows; a group opens and closes like an accordion (all closed as the report opens), and a chunk's card
 *   opened from an open group comes BACK to it still open; COMMON MATERIALS stays a flat list;
 * - the cubes: scanned chunks lit, unscanned ones dark, yours edged;
 * - a FIND tapped opens its chunk's own field card, with BACK to the report; its star saves that chunk;
 * - in a seat whose kind has ULTRASURVEY: a tap of its key opens the card of the chunk you are in, a hold charges;
 *   its report key (H) opens the report and closes it; its button's tap opens the report, a hold charges;
 * - out of such a seat H and G are left as they were (HOP's H, the walking survey's G).
 * Nothing here sends anything: the saved chunks are LOCAL (live off).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../terrain/HeldCompiler', () => ({ HeldCompiler: () => null }))

;(globalThis as { window?: unknown }).window ??= globalThis
;(globalThis as { addEventListener?: unknown }).addEventListener ??= () => {}
;(globalThis as { removeEventListener?: unknown }).removeEventListener ??= () => {}
if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
    key: () => null,
    get length() { return mem.size },
  }
}

const aim = vi.hoisted(() => ({ card: null as string | null, here: null as string | null, target: null as string | null }))
vi.mock('../../store/useTerrain', async (orig) => {
  const real = await orig<typeof import('../../store/useTerrain')>()
  return { ...real, get terrainSession() { return real.terrainSession }, cardChunkHere: () => aim.card, chunkKeyHere: () => aim.here, surveyTarget: () => aim.target }
})

import { createElement, Fragment } from 'react'
import { mount, textOf, type Host, type Mounted } from '../../test/elementRoot'
import { SeatWeaponTools, terrainKeys } from '../TerrainView'
import { SurveyCard } from '../SurveyCard'
import { ChunkCubes, UltraReport } from '../UltraReport'
import { setTerrainSession, useTerrain, type TerrainSession } from '../../store/useTerrain'
import { useCyberspace } from '../../store/useCyberspace'
import { useShip } from '../../store/useShip'
import { emptyInventory } from '../../lib/terrain/terrainDb'
import { TerrainWorld } from '../../lib/terrain/world'
import { CELLS, idx, type ChunkBase } from '../../lib/terrain/coords'
import { forgetAssays, type CardRow, type SurveyCardData } from '../../lib/terrain/assay'
import { cellOffset, findGroups, reportCell, sumRows, ultraReport, type ReportCell, type ReportFind } from '../../lib/terrain/ultraReport'
import { backToReport, closeSurveyCard, openUltraReport, resetSurveyCards, useSurveyCard } from '../surveyCardState'
import { BRAWLER, SAILFIN, type ShipKind } from '../../lib/ships/shipDef'
import { ULTRA_TAP_MS, cellIndex, releaseUltra, resetSeatUtilityForTest, useUltra } from '../../store/useSeatUtility'
import { releaseSeatKeys, resetSeatKeysForTest } from '../../store/seatKeys'
import { cancelSurveyHold, useSurveyHold } from '../surveyHold'
import { abandonCard } from '../TerrainView'
import { resetStarredChunks, setStarredDeps, useStarredChunks } from '../../store/starredChunks'

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
const byClass = (m: Mounted, cls: string): Host[] => m.all().filter((h) => String(h.props.className ?? '').split(' ').includes(cls))
const seat = (k: ShipKind | null): void => { useShip.setState({ seated: k }) }

const row = (id: number, name: string, count: number, more: Partial<CardRow> = {}): CardRow => ({ id, name, count, mined: 0, visible: count, buried: 0, prized: false, ...more })
const card = (finds: CardRow[], common: CardRow[]): SurveyCardData => ({
  ground: null, hardness: null, finds, common, notes: [], strata: new Uint8Array(32),
  total: [...finds, ...common].reduce((n, r) => n + r.count, 0), minedTotal: [...finds, ...common].reduce((n, r) => n + r.mined, 0),
})

describe('the report\'s sums', () => {
  it('COMMON MATERIALS add up over every scanned chunk; FINDS stay one row each, never summed; unscanned chunks count for nothing', () => {
    const cells: ReportCell[] = Array.from({ length: 27 }, () => ({ key: null, scanned: false, card: null, at: null }))
    const glow = (n: number): CardRow => row(42, 'Glowcore', n, { prized: true })
    cells[13] = { key: 'mid', scanned: true, card: card([glow(1)], [row(1, 'Gridstone', 100, { mined: 4, visible: 30, buried: 70 })]), at: 1 }
    cells[0] = { key: 'corner', scanned: true, card: card([glow(2)], [row(1, 'Gridstone', 50, { visible: 10, buried: 40 }), row(4, 'Mossveil', 7)]), at: 2 }
    // Known but not scanned: its card is never counted.
    cells[26] = { key: 'dark', scanned: false, card: card([glow(9)], [row(1, 'Gridstone', 999)]), at: null }
    cells[5] = { key: 'unloaded', scanned: false, card: null, at: null }
    const r = ultraReport(cells)
    expect(r.scanned).toBe(2)
    expect(r.middle).toBe(13)
    const grid = r.common.find((x) => x.id === 1)!
    expect(grid).toMatchObject({ count: 150, mined: 4, visible: 40, buried: 110 })
    expect(r.common.map((x) => x.id).sort()).toEqual([1, 4])
    // Two Glowcore finds in two chunks: two rows, each its own count and chunk, never 3 in one.
    expect(r.finds.map((f) => [f.key, f.cell, f.row.count])).toEqual([['corner', 0, 2], ['mid', 13, 1]])
    expect(r.total).toBe(101 + 59)
    expect(r.minedTotal).toBe(4)
    // The rows given are never changed by the sum.
    expect(cells[13].card!.common[0].count).toBe(100)
    expect(sumRows([row(1, 'Gridstone', 1), row(1, 'Gridstone', 2)])).toHaveLength(1)
  })

  it('FINDS grouped by kind: one group per kind, rarest first (the game\'s RARITY), its chunks by cell, its totals their sum', () => {
    const at = (cell: number, r: CardRow): ReportFind => ({ key: `k${cell}`, cell, row: r, card: card([r], []), at: null })
    const finds = [
      at(4, row(7, 'Cinderrock', 3, { visible: 1, buried: 2, mined: 1 })),
      at(20, row(42, 'Glowcore', 2, { visible: 0, buried: 2, mined: 4, prized: true })),
      at(2, row(42, 'Glowcore', 5, { visible: 3, buried: 2, mined: 0, prized: true })),
      at(9, row(193, 'Voidpearl', 1, { visible: 1, buried: 0, prized: true })),
      at(11, row(7, 'Cinderrock', 1, { visible: 0, buried: 1 })),
    ]
    const g = findGroups(finds)
    // Voidpearl (the rare band) over Glowcore over Cinderrock, each kind once.
    expect(g.map((x) => x.id)).toEqual([193, 42, 7])
    expect(g.map((x) => x.chunks.map((f) => f.cell))).toEqual([[9], [2, 20], [4, 11]])
    for (const x of g) {
      const sum = (k: 'count' | 'mined' | 'visible' | 'buried'): number => x.chunks.reduce((n, f) => n + f.row[k], 0)
      expect(x.total).toMatchObject({ id: x.id, count: sum('count'), mined: sum('mined'), visible: sum('visible'), buried: sum('buried') })
    }
    expect(g[1].total).toMatchObject({ name: 'Glowcore', count: 7, mined: 4, visible: 3, buried: 4, prized: true })
    // The rows given are never changed by the sum.
    expect(finds[2].row.count).toBe(5)
    // The report carries them.
    const cells: ReportCell[] = Array.from({ length: 27 }, () => ({ key: null, scanned: false, card: null, at: null }))
    for (const f of finds) cells[f.cell] = { key: f.key, scanned: true, card: card([f.row], []), at: null }
    expect(ultraReport(cells).groups.map((x) => [x.id, x.chunks.length])).toEqual([[193, 1], [42, 2], [7, 2]])
  })

  it('places each chunk in its cell as the HUD\'s cluster does: x, then y, then z; the middle at 13', () => {
    for (let i = 0; i < 27; i++) expect(reportCell(cellOffset(i))).toBe(i)
    expect(cellOffset(13)).toEqual([0, 0, 0])
    expect(reportCell([1, -1, 0])).toBe(19)
    for (let i = 0; i < 27; i++) expect(cellIndex(cellOffset(i))).toBe(i)
  })
})

const BASE: ChunkBase = { x: 0x1234567890abcdef12340n, y: 0xfedcba0987654321fed80n, z: 0x0f0f0f0f0f0f0f0f0f0e0n, plane: 0 }

/**
 * A field of the 27 chunks round the middle, each Gridstone with an open top layer; the chunks at `finds` hold a
 * Glowcore; the chunks at `scanned` (cells) surveyed for you. Returns each cell's key.
 */
function field(scanned: readonly number[], finds: readonly number[] = []): string[] {
  const world = new TerrainWorld(BASE, { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } })
  const keys: string[] = []
  const revisions = new Map<string, { revision: number; surveyed: number }>()
  for (let i = 0; i < 27; i++) {
    const o = cellOffset(i)
    const slot = world.slotAt(o[0], o[1], o[2], true)!
    const b = new Uint8Array(CELLS).fill(1)
    for (let c = 31 * 1024; c < CELLS; c++) b[c] = 0
    if (finds.includes(i)) b[idx(10, 10, 10)] = 42
    world.setBlocks(slot.key, b, b.slice())
    slot.ground = { family: 'volcanic', maxK: 11, meanK: 7.6, top: 7 }
    revisions.set(slot.key, { revision: 2, surveyed: 1_700_000_000 })
    keys.push(slot.key)
  }
  setTerrainSession({ world, revisions, surveyedKeys: new Set(scanned.map((i) => keys[i])), building: new Set() } as unknown as TerrainSession)
  return keys
}

const ME = 'ab'.repeat(32)

beforeEach(() => {
  forgetAssays()
  resetSurveyCards()
  resetStarredChunks()
  setStarredDeps({ self: () => ME, live: () => false, storage: null, prefs: null, publish: () => { throw new Error('never sent') }, fetch: () => { throw new Error('never read') } })
  useCyberspace.setState({ walking: true })
  useTerrain.setState({ active: true, loading: false, sheet: false, surveying: [], inventory: emptyInventory() })
})
afterEach(() => {
  releaseSeatKeys()
  resetSeatKeysForTest()
  resetSeatUtilityForTest()
  seat(null)
  cancelSurveyHold()
  abandonCard()
  aim.card = null; aim.here = null; aim.target = null
  setTerrainSession(null)
  setStarredDeps(null)
  resetStarredChunks()
  useTerrain.setState({ active: false, inventory: emptyInventory() })
  useCyberspace.setState({ walking: false })
})

/** Wait until `ok`, a little at a time (the report counts its chunks one by one). */
async function until(ok: () => boolean, ms = 3000): Promise<void> {
  const end = Date.now() + ms
  while (!ok() && Date.now() < end) await wait(10)
}

describe('the report on screen', () => {
  it('lights the scanned chunks and darkens the rest, yours edged; sums the common rock and lists each find with its chunk lit', async () => {
    const keys = field([13, 0, 4, 22], [0, 22])
    openUltraReport(keys[13])
    const m = await mount(createElement(UltraReport))
    try {
      await until(() => m.says('ULTRASURVEY'))
      expect(m.says('ULTRASURVEY')).toBe(true)
      const big = m.all().find((h) => h.type === 'svg' && String(h.props.className) === 'ureport-cubes')!
      const cubes = (root: Host): Host[] => { const out: Host[] = []; const walk = (h: Host | string): void => { if (typeof h === 'string') return; if (h.type === 'g') out.push(h); h.children.forEach(walk) }; walk(root); return out }
      const looks = cubes(big)
      expect(looks).toHaveLength(27)
      const lit = looks.filter((g) => String(g.props.className).includes('is-lit')).map((g) => g.props['data-cell']).sort((a, b) => Number(a) - Number(b))
      expect(lit).toEqual([0, 4, 13, 22])
      expect(looks.filter((g) => String(g.props.className).includes('is-dark'))).toHaveLength(23)
      expect(looks.filter((g) => String(g.props.className).includes('is-here')).map((g) => g.props['data-cell'])).toEqual([13])
      expect(m.says('SURVEYED4 / 27')).toBe(true)
      // Two Glowcores in two chunks: one Glowcore group, totals over both; in it two rows, each with its own small cubes
      // lighting only its chunk.
      const groups = byClass(m, 'ureport-group')
      expect(groups).toHaveLength(1)
      expect(textOf(byClass(m, 'ureport-group__head')[0])).toBe('Glowcore-2all buried · 2 chunks')
      const finds = byClass(m, 'ureport-find')
      expect(finds).toHaveLength(2)
      const picked = finds.map((f) => cubes(f).filter((g) => String(g.props.className).includes('is-pick')).map((g) => g.props['data-cell']))
      expect(picked).toEqual([[0], [22]])
      expect(finds.map((f) => textOf(f))).toEqual(['0 visible-11 buried', '0 visible-11 buried'])
      // The Gridstone of the four scanned chunks, summed (each 31 layers of 1,024, less its one Glowcore where it has one).
      const common = byClass(m, 'survey-row').filter((h) => !String(h.props.className).includes('ureport-group__head'))
      expect(common.map(textOf)[0]).toContain(`Gridstone-${(4 * 31 * 1024 - 2).toLocaleString('en-US')}`)
      // No instruction text, no emoji: lucide icons only.
      expect(m.says('Tap')).toBe(false)
      expect(m.says('Press')).toBe(false)
    } finally {
      await m.unmount()
    }
  })

  it('FINDS come first, under the cubes and counts, then COMMON MATERIALS, a flat list with no groups', async () => {
    const keys = field([13, 22], [22])
    openUltraReport(keys[13])
    const m = await mount(createElement(UltraReport))
    try {
      await until(() => m.says('ULTRASURVEY'))
      const heads = m.all().filter((h) => h.type === 'h3').map(textOf)
      expect(heads.map((t) => t.replace(/MINEDLEFT$/, ''))).toEqual(['FINDS', 'COMMON MATERIALS'])
      const order = m.all().map((h) => (h.type === 'h3' ? textOf(h) : String(h.props.className ?? '').split(' ').includes('ureport__tray') ? 'ureport__tray' : '')).filter((c) => c === 'ureport__tray' || c.startsWith('FINDS') || c.startsWith('COMMON'))
      expect(order.map((c) => c.replace(/MINEDLEFT$/, ''))).toEqual(['ureport__tray', 'FINDS', 'COMMON MATERIALS'])
      // One chevron per FIND group only: none on the common rows.
      expect(byClass(m, 'ureport-group__chev')).toHaveLength(1)
      expect(byClass(m, 'survey-row').filter((h) => !String(h.props.className).includes('ureport-group__head')).length).toBeGreaterThan(0)
    } finally {
      await m.unmount()
    }
  })

  it('a group starts closed, opens and closes on a tap, keeps its chunk rows out of reach while closed, and is closed again when the report reopens', async () => {
    const keys = field([13, 0, 22], [0, 22])
    openUltraReport(keys[13])
    const m = await mount(createElement(UltraReport))
    const group = (): Host => byClass(m, 'ureport-group')[0]
    const head = (): Host => byClass(m, 'ureport-group__head')[0]
    const isOpen = (): boolean => String(group().props.className).includes('is-open')
    try {
      await until(() => byClass(m, 'ureport-group').length > 0)
      expect(isOpen()).toBe(false)
      expect(head().props['aria-expanded']).toBe(false)
      expect(byClass(m, 'ureport-group__body')[0].props['aria-hidden']).toBe(true)
      expect(byClass(m, 'ureport-find__open').every((b) => b.props.tabIndex === -1)).toBe(true)
      ;(head().props.onClick as () => void)()
      await wait(5)
      expect(isOpen()).toBe(true)
      expect(head().props['aria-expanded']).toBe(true)
      expect(byClass(m, 'ureport-group__body')[0].props['aria-hidden']).toBe(false)
      expect(byClass(m, 'ureport-find__open').every((b) => b.props.tabIndex === undefined)).toBe(true)
      ;(head().props.onClick as () => void)()
      await wait(5)
      expect(isOpen()).toBe(false)
      // Open, then the report closed and opened again: every group closed.
      ;(head().props.onClick as () => void)()
      await wait(5)
      expect(isOpen()).toBe(true)
      closeSurveyCard()
      await wait(5)
      openUltraReport(keys[13])
      await until(() => byClass(m, 'ureport-group').length > 0)
      expect(isOpen()).toBe(false)
    } finally {
      await m.unmount()
    }
  })

  it('the cube graphic alone: scanned lit, unscanned dark, no chunk faint', async () => {
    const m = await mount(createElement(ChunkCubes, { side: 3, looks: ['lit', 'dark', 'none', ...new Array(24).fill('dark')], here: 13 }))
    try {
      const g = m.all().filter((h) => h.type === 'g')
      expect(g.find((h) => h.props['data-cell'] === 0)!.props.className).toContain('is-lit')
      expect(g.find((h) => h.props['data-cell'] === 1)!.props.className).toContain('is-dark')
      expect(g.find((h) => h.props['data-cell'] === 2)!.props.className).toContain('is-none')
      // Three faces each, never a pixel grid.
      expect(m.all().filter((h) => h.type === 'polygon')).toHaveLength(81)
    } finally {
      await m.unmount()
    }
  })

  it('a FIND tapped opens its chunk\'s own field card with BACK; BACK is the report again; the ✕ closes both', async () => {
    const keys = field([13, 22], [22])
    openUltraReport(keys[13])
    const m = await mount(createElement(Fragment, null, createElement(UltraReport), createElement(SurveyCard)))
    try {
      await until(() => byClass(m, 'ureport-group__head').length > 0)
      ;(byClass(m, 'ureport-group__head')[0].props.onClick as () => void)()
      await wait(5)
      ;(byClass(m, 'ureport-find__open')[0].props.onClick as () => void)()
      await until(() => m.says('FIELD SURVEY'))
      expect(useSurveyCard.getState()).toMatchObject({ open: keys[22], report: keys[13] })
      expect(m.says('FIELD SURVEY')).toBe(true)
      expect(m.says('ULTRASURVEY')).toBe(false)
      const back = byClass(m, 'survey-card__back')
      expect(back).toHaveLength(1)
      expect(textOf(back[0])).toBe('BACK')
      ;(back[0].props.onClick as () => void)()
      await until(() => m.says('ULTRASURVEY'))
      expect(useSurveyCard.getState()).toMatchObject({ open: null, report: keys[13] })
      expect(m.says('FIELD SURVEY')).toBe(false)
      // BACK: the group opened before is still open.
      expect(String(byClass(m, 'ureport-group')[0].props.className)).toContain('is-open')
      expect(byClass(m, 'ureport-group__head')[0].props['aria-expanded']).toBe(true)
      // A card opened on its own (not from the report) has no BACK.
      backToReport()
      ;(byClass(m, 'ureport-find__open')[0].props.onClick as () => void)()
      await until(() => m.says('FIELD SURVEY'))
      const close = m.all().find((h) => h.type === 'button' && String(h.props.className ?? '').includes('modal-close'))!
      ;(close.props.onClick as () => void)()
      await wait(5)
      expect(useSurveyCard.getState()).toMatchObject({ open: null, report: null })
    } finally {
      await m.unmount()
    }
  })

  it('a FIND\'s star saves its chunk to your saved chunks, with its card, and takes it off again', async () => {
    const keys = field([13, 22], [22])
    openUltraReport(keys[13])
    const m = await mount(createElement(UltraReport))
    try {
      await until(() => byClass(m, 'ureport-find__star').length > 0)
      const star = (): Host => byClass(m, 'ureport-find__star')[0]
      expect(star().props['aria-pressed']).toBe(false)
      ;(star().props.onClick as () => void)()
      await wait(5)
      expect(useStarredChunks.getState().keys.has(keys[22])).toBe(true)
      expect(star().props['aria-pressed']).toBe(true)
      ;(star().props.onClick as () => void)()
      await wait(5)
      expect(useStarredChunks.getState().keys.has(keys[22])).toBe(false)
    } finally {
      await m.unmount()
    }
  })
})

describe('keys and taps in a seat with ULTRASURVEY', () => {
  const press = (on: EventTarget, code: string, type: 'keydown' | 'keyup' = 'keydown', repeat = false): boolean => {
    const e = new Event(type, { cancelable: true })
    Object.assign(e, { code, repeat, metaKey: false, ctrlKey: false, altKey: false })
    on.dispatchEvent(e)
    return e.defaultPrevented
  }

  it('G tapped opens the card of the chunk you are in; G held charges ULTRASURVEY and opens no card', async () => {
    seat(BRAWLER)
    aim.card = 'here'
    const on = new EventTarget()
    const stop = terrainKeys(on)
    try {
      press(on, 'KeyG')
      expect(useUltra.getState().since).not.toBeNull()
      press(on, 'KeyG', 'keyup')
      expect(useUltra.getState().since).toBeNull()
      expect(useSurveyCard.getState().open).toBe('here')
      // G again closes it, and charges nothing.
      press(on, 'KeyG')
      expect(useSurveyCard.getState().open).toBeNull()
      expect(useUltra.getState().since).toBeNull()
      press(on, 'KeyG', 'keyup')
      expect(useSurveyCard.getState().open).toBeNull()
      // Held past a tap: the charge runs, and letting go early opens no card.
      press(on, 'KeyG')
      await wait(ULTRA_TAP_MS + 60)
      expect(useUltra.getState().since).not.toBeNull()
      press(on, 'KeyG', 'keyup')
      expect(useSurveyCard.getState().open).toBeNull()
      // In a chunk not surveyed, a tap opens nothing.
      aim.card = null
      press(on, 'KeyG')
      press(on, 'KeyG', 'keyup')
      expect(useSurveyCard.getState().open).toBeNull()
    } finally {
      stop()
    }
  })

  it('H opens the report for the chunks round you, even with none surveyed, and closes it', () => {
    seat(BRAWLER)
    aim.here = 'middle'
    const on = new EventTarget()
    const stop = terrainKeys(on)
    try {
      expect(press(on, 'KeyH')).toBe(true)
      expect(useSurveyCard.getState()).toMatchObject({ report: 'middle', open: null, side: 3 })
      press(on, 'KeyH', 'keyup')
      expect(press(on, 'KeyH')).toBe(true)
      expect(useSurveyCard.getState().report).toBeNull()
    } finally {
      stop()
    }
  })

  it('out of the seat, or in a ship without ULTRASURVEY, H is left to HOP and G is the walking survey as before', () => {
    aim.here = 'middle'
    aim.target = 'ahead'
    const on = new EventTarget()
    const stop = terrainKeys(on)
    try {
      for (const k of [null, SAILFIN]) {
        seat(k)
        expect(press(on, 'KeyH')).toBe(false)
        press(on, 'KeyH', 'keyup')
        expect(useSurveyCard.getState().report).toBeNull()
      }
      seat(null)
      // G on foot: SURVEY's hold for the chunk ahead, never ULTRASURVEY.
      expect(press(on, 'KeyG')).toBe(true)
      expect(useSurveyHold.getState().since).not.toBeNull()
      expect(useUltra.getState().since).toBeNull()
      press(on, 'KeyG', 'keyup')
      expect(useSurveyHold.getState().since).toBeNull()
      // A walking card still opens by a tap of G where you stand in a surveyed chunk.
      aim.card = 'here'
      press(on, 'KeyG')
      press(on, 'KeyG', 'keyup')
      expect(useSurveyCard.getState().open).toBe('here')
    } finally {
      stop()
    }
  })

  it('REPORT (owner, 2026-12-29, round 11): above ULTRASURVEY with the key cap H; a tap folds the menu and opens the report', async () => {
    seat(BRAWLER)
    aim.here = 'middle'
    const m = await mount(createElement(SeatWeaponTools, { holds: BRAWLER.weapon!, utility: BRAWLER.utility!, theme: BRAWLER.seatButtons, keys: BRAWLER.seatKeys }))
    const ev = { preventDefault() {}, stopPropagation() {}, pointerId: 1, pointerType: 'touch', currentTarget: { releasePointerCapture() {}, setPointerCapture() {} } }
    try {
      expect(byClass(m, 'terrain-act--report')).toHaveLength(0)
      ;(byClass(m, 'terrain-act--utility')[0].props.onPointerDown as (e: unknown) => void)(ev)
      await wait(5)
      const [report] = byClass(m, 'terrain-act--report')
      expect(report).toBeTruthy()
      // Above ULTRASURVEY: the way one slot higher, in the same (top) slot.
      expect(String(report.props.className)).toContain('terrain-act--split-up-up')
      expect(textOf(report)).toContain('REPORT')
      expect(m.all().some((h) => h.props['data-icon'] === 'report')).toBe(true)
      expect(textOf(report)).toContain('H')
      expect(report.props.title).toBe('Report (H)')
      ;(report.props.onPointerDown as (e: unknown) => void)(ev)
      expect(useSurveyCard.getState().report).toBe('middle')
      const { useUtilityMenu } = await import('../../store/useSeatUtility')
      expect(useUtilityMenu.getState().open).toBe(false)
    } finally {
      resetSurveyCards()
      await m.unmount()
    }
  })

  it('on a phone: a short tap on the ULTRASURVEY button opens the report and folds the menu; a hold charges it', async () => {
    seat(BRAWLER)
    aim.here = 'middle'
    const m = await mount(createElement(SeatWeaponTools, { holds: BRAWLER.weapon!, utility: BRAWLER.utility!, theme: BRAWLER.seatButtons, keys: BRAWLER.seatKeys }))
    const ev = { preventDefault() {}, stopPropagation() {}, pointerId: 1, pointerType: 'touch', currentTarget: { releasePointerCapture() {}, setPointerCapture() {} } }
    const ultra = (): Host => byClass(m, 'terrain-act--ultra')[0]
    try {
      ;(byClass(m, 'terrain-act--utility')[0].props.onPointerDown as (e: unknown) => void)(ev)
      await wait(5)
      ;(ultra().props.onPointerDown as (e: unknown) => void)(ev)
      expect(useUltra.getState().since).not.toBeNull()
      ;(ultra().props.onPointerUp as (e: unknown) => void)(ev)
      expect(useUltra.getState().since).toBeNull()
      expect(useSurveyCard.getState().report).toBe('middle')
      resetSurveyCards()
      // Held: it charges, and letting go early opens nothing.
      ;(byClass(m, 'terrain-act--utility')[0].props.onPointerDown as (e: unknown) => void)(ev)
      await wait(5)
      ;(ultra().props.onPointerDown as (e: unknown) => void)(ev)
      await wait(ULTRA_TAP_MS + 60)
      expect(useUltra.getState().since).not.toBeNull()
      ;(ultra().props.onPointerUp as (e: unknown) => void)(ev)
      expect(useSurveyCard.getState().report).toBeNull()
      expect(releaseUltra()).toBe(false)
    } finally {
      await m.unmount()
    }
  })
})
