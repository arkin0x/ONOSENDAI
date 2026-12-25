/**
 * itemsResources.test.tsx: MINING (once RESOURCES) in ITEMS (owner, 2026-11-30: "add a
 * resources section to the items panel in the menu that shows the blocks
 * that you've mined in terrain mode"; hud/ResourcesSection.tsx). The tiles
 * and their counts are TERRAIN's inventory as the store holds it, in the
 * bag's order; they follow a mine, a place or a compile at once; nothing held
 * says so in one line; another identity's inventory never shows.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../lib/relay', () => ({
  onAuthChange: () => () => {},
  onCanonicalSignIn: () => () => {},
  signInFailed: () => false,
  queryChecked: vi.fn(async () => ({ events: [], trouble: null })),
  queryEach: vi.fn(async () => []),
  publishMany: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => []),
  queryAny: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))

// TERRAIN's store as far as the section reads it: the inventory, and the field on screen (whose it is, whether what it kept is read).
// The real one follows the identity into the terrain engine, which these tests never start.
vi.mock('../../store/useTerrain', async () => {
  const { create } = await import('zustand')
  const { emptyInventory } = await import('../../lib/terrain/terrainDb')
  let field: unknown = null
  return {
    NO_CHARGES: 'No Quarry Charges left: compile more.',
    // The bag's open state too: a tile opens it (terrain/openBag.ts).
    useTerrain: create<{ inventory: unknown; sheet: boolean; setSheet: (v: boolean) => void }>((set) => ({ inventory: emptyInventory(), sheet: false, setSheet: (v) => set({ sheet: v }) })),
    salvageTierNow: () => 0,
    fieldLoaded: (s: { kept?: string } | null) => !!s && s.kept !== 'loading',
    get terrainSession() { return field },
    setTerrainSession: (s: unknown) => { field = s },
  }
})

import { createElement } from 'react'
import { mount, settled, textOf, type Host } from '../../test/elementRoot'
import { emptyInventory, withCharges, withCompiler, type Inventory } from '../../lib/terrain/terrainDb'
import { useCyberspace } from '../../store/useCyberspace'
import { NO_CHARGES, setTerrainSession, terrainSession, useTerrain, type TerrainSession } from '../../store/useTerrain'
import { useBagOpen } from '../../terrain/bagOpen'
import { COMPILER_NOTE, MATERIALS_LABEL, NO_RESOURCES, RESOURCE_COLUMNS, ResourcesSection, blockNote, resourceGroups, resourcesOf } from '../ResourcesSection'

const ME = 'a'.repeat(64)
const OTHER = 'b'.repeat(64)
const was = useCyberspace.getState().identity
const wasSession = terrainSession
const wasInventory = useTerrain.getState().inventory

/** A field as far as the section reads one: whose it is and whether what it kept is read. */
const field = (owner: string, kept: TerrainSession['kept'] = 'ready'): TerrainSession => ({ owner, kept } as TerrainSession)
const tiles = (all: Host[]): Host[] => all.filter((h) => h.type === 'button' && h.props['data-res'] !== undefined)
const tileFor = (all: Host[], key: string): Host | undefined => tiles(all).find((h) => h.props['data-res'] === key)
const countOf = (h: Host | undefined): string => {
  const c = h?.children.find((k): k is Host => typeof k !== 'string' && String(k.props.className ?? '').includes('items-res__count'))
  return c ? textOf(c) : ''
}
const blanksIn = (all: Host[]): number => all.filter((h) => h.type === 'span' && String(h.props.className ?? '').includes('items-tile--blank')).length
const noteOf = (all: Host[]): string => textOf(all.find((h) => String(h.props.className ?? '') === 'items-res__note')!)

function holding(counts: Record<number, number>, extra: (inv: Inventory) => Inventory = (i) => i): Inventory {
  return extra({ ...emptyInventory(), counts })
}

beforeEach(() => {
  useCyberspace.setState({ identity: { ...was, pubkey: ME }, live: false })
  setTerrainSession(field(ME))
})
afterEach(() => {
  useCyberspace.setState({ identity: was })
  setTerrainSession(wasSession)
  useTerrain.setState({ inventory: wasInventory })
})

describe('the tiles', () => {
  it('are the Compiler, the Quarry Charges, then each block held by DECK id, as the bag orders them', () => {
    const inv = holding({ 42: 2, 1: 12, 4: 0, 9: 3 }, (i) => withCharges(withCompiler(i), 7))
    const list = resourcesOf(inv)
    expect(list.map((r) => r.key)).toEqual(['compiler', 'quarry', 'b1', 'b9', 'b42'])
    expect(list.map((r) => r.count)).toEqual([null, 7, 12, 3, 2])
    expect(list.map((r) => r.name)).toEqual(['Compiler', 'Quarry Charges', 'Gridstone', 'Basaltine', 'Glowcore'])
    expect(resourcesOf(holding({}, (i) => withCharges(i, 0)))[0]).toMatchObject({ key: 'quarry', count: 0, out: true, note: NO_CHARGES })
  })

  it('show the counts the store holds', async () => {
    useTerrain.setState({ inventory: holding({ 1: 12, 8: 1 }, (i) => withCharges(withCompiler(i), 7)) })
    const m = await mount(createElement(ResourcesSection))
    const all = m.all()
    expect(tiles(all).map((h) => h.props['data-res'])).toEqual(['compiler', 'quarry', 'b1', 'b8'])
    expect(countOf(tileFor(all, 'b1'))).toBe('12')
    expect(countOf(tileFor(all, 'b8'))).toBe('1')
    expect(countOf(tileFor(all, 'quarry'))).toBe('7')
    expect(countOf(tileFor(all, 'compiler'))).toBe('')
    expect(tileFor(all, 'b1')!.props['aria-label']).toBe('Gridstone, 12: open MINING in your bag')
    // The last row filled out with blank slots: four tiles, four blanks.
    expect(blanksIn(all)).toBe(RESOURCE_COLUMNS - 4)
    expect(m.says(NO_RESOURCES)).toBe(false)
    await m.unmount()
  })

  it('follow a mine, a place and a compile at once, each tile\'s words following its count', async () => {
    useTerrain.setState({ inventory: holding({ 1: 2 }) })
    const m = await mount(createElement(ResourcesSection))
    expect(tileFor(m.all(), 'b1')!.props.title).toBe(blockNote('Gridstone', 2))
    // A mine of another kind, and one more Gridstone.
    useTerrain.setState({ inventory: holding({ 1: 3, 5: 1 }) })
    await settled()
    expect(countOf(tileFor(m.all(), 'b1'))).toBe('3')
    expect(countOf(tileFor(m.all(), 'b5'))).toBe('1')
    expect(tileFor(m.all(), 'b1')!.props.title).toBe(blockNote('Gridstone', 3))
    // Every Gridstone placed: its tile goes.
    useTerrain.setState({ inventory: holding({ 5: 1 }) })
    await settled()
    expect(tileFor(m.all(), 'b1')).toBeUndefined()
    // A compile: the Compiler joins first.
    useTerrain.setState({ inventory: holding({ 5: 1 }, (i) => withCompiler(i)) })
    await settled()
    expect(tiles(m.all()).map((h) => h.props['data-res'])).toEqual(['compiler', 'b5'])
    expect(tileFor(m.all(), 'compiler')!.props.title).toBe(COMPILER_NOTE)
    await m.unmount()
  })

  it('a tile or the heading opens the BAG on MINING, where blocks are equipped (unified BAG plan, PR 5)', async () => {
    useTerrain.setState({ inventory: holding({ 1: 2 }) })
    useBagOpen.setState({ tab: 'shards' })
    const m = await mount(createElement(ResourcesSection))
    ;(tileFor(m.all(), 'b1')!.props.onClick as () => void)()
    await settled()
    expect((useTerrain.getState() as unknown as { sheet: boolean }).sheet).toBe(true)
    expect(useBagOpen.getState()).toMatchObject({ tab: 'resources', forSlot: false })
    ;(useTerrain.getState() as unknown as { setSheet: (v: boolean) => void }).setSheet(false)
    useBagOpen.setState({ tab: 'shards' })
    await m.press(/^MINING$/)
    expect((useTerrain.getState() as unknown as { sheet: boolean }).sheet).toBe(true)
    expect(useBagOpen.getState().tab).toBe('resources')
    ;(useTerrain.getState() as unknown as { setSheet: (v: boolean) => void }).setSheet(false)
    await m.unmount()
  })
})

describe('blocks and materials apart (owner, 2026-12-25)', () => {
  const wells = (all: Host[]): Host[] => all.filter((h) => h.props.role === 'group' && String(h.props.className ?? '').includes('items-res__grid'))
  const keysIn = (well: Host): string[] => {
    const out: string[] = []
    const walk = (h: Host): void => { if (h.type === 'button' && h.props['data-res'] !== undefined) out.push(String(h.props['data-res'])); for (const k of h.children) if (typeof k !== 'string') walk(k) }
    walk(well)
    return out
  }
  const blanksOf = (well: Host): number => well.children.filter((k): k is Host => typeof k !== 'string' && String(k.props.className ?? '').includes('items-tile--blank')).length

  it('the tools and the blocks the ground gives in one group, the materials in another, each by DECK id', () => {
    const inv = holding({ 70: 1, 1: 12, 64: 3, 9: 2, 195: 1 }, (i) => withCharges(withCompiler(i), 7))
    const { held, materials } = resourceGroups(inv)
    expect(held.map((r) => r.key)).toEqual(['compiler', 'quarry', 'b1', 'b9', 'b195'])
    expect(materials.map((r) => r.key)).toEqual(['b64', 'b70'])
    expect(materials.map((r) => r.name)).toEqual(['Hullplate', 'Lens'])
    // Every tile in exactly one of them, as the full list has them.
    expect([...held, ...materials].map((r) => r.key).sort()).toEqual(resourcesOf(inv).map((r) => r.key).sort())
  })

  it('the materials sit in a well of their own under the blocks, named as the bag names them, each well filled out', async () => {
    useTerrain.setState({ inventory: holding({ 1: 12, 64: 3, 67: 1, 9: 2 }, (i) => withCompiler(i)) })
    const m = await mount(createElement(ResourcesSection))
    const [blocks, made] = wells(m.all())
    expect(wells(m.all())).toHaveLength(2)
    expect(keysIn(blocks)).toEqual(['compiler', 'b1', 'b9'])
    expect(keysIn(made)).toEqual(['b64', 'b67'])
    expect(blanksOf(blocks)).toBe(RESOURCE_COLUMNS - 3)
    expect(blanksOf(made)).toBe(RESOURCE_COLUMNS - 2)
    expect(made.props['aria-label']).toBe('Materials you carry')
    expect(MATERIALS_LABEL).toBe('MATERIALS')
    expect(m.says(MATERIALS_LABEL)).toBe(true)
    expect(countOf(tileFor(m.all(), 'b64'))).toBe('3')
    // A material's tile opens the bag on MINING too.
    ;(tileFor(m.all(), 'b67')!.props.onClick as () => void)()
    await settled()
    expect(useBagOpen.getState().tab).toBe('resources')
    ;(useTerrain.getState() as unknown as { setSheet: (v: boolean) => void }).setSheet(false)
    // The last material used: its well and its name go, the blocks' well as it was.
    useTerrain.setState({ inventory: holding({ 1: 12, 9: 2 }, (i) => withCompiler(i)) })
    await settled()
    expect(wells(m.all())).toHaveLength(1)
    expect(m.says(MATERIALS_LABEL)).toBe(false)
    expect(keysIn(wells(m.all())[0])).toEqual(['compiler', 'b1', 'b9'])
    await m.unmount()
  })

  it('only materials held: the blocks\' well keeps its row of blank slots, with no line over them', async () => {
    useTerrain.setState({ inventory: holding({ 65: 2 }) })
    const m = await mount(createElement(ResourcesSection))
    const [blocks, made] = wells(m.all())
    expect(keysIn(blocks)).toEqual([])
    expect(blanksOf(blocks)).toBe(RESOURCE_COLUMNS)
    expect(keysIn(made)).toEqual(['b65'])
    expect(m.says(NO_RESOURCES)).toBe(false)
    expect(noteOf(m.all())).toBe('')
    await m.unmount()
  })
})

describe('nothing held', () => {
  it('says so in one line over a row of blank slots', async () => {
    useTerrain.setState({ inventory: emptyInventory() })
    const m = await mount(createElement(ResourcesSection))
    expect(m.says(NO_RESOURCES)).toBe(true)
    expect(tiles(m.all())).toHaveLength(0)
    expect(blanksIn(m.all())).toBe(RESOURCE_COLUMNS)
    // The first block mined: the line goes, the well keeps its row.
    useTerrain.setState({ inventory: holding({ 3: 1 }) })
    await settled()
    expect(m.says(NO_RESOURCES)).toBe(false)
    expect(tiles(m.all())).toHaveLength(1)
    expect(blanksIn(m.all())).toBe(RESOURCE_COLUMNS - 1)
    await m.unmount()
  })

  it('with tools but no blocks, says it under the well, never over a tile', async () => {
    useTerrain.setState({ inventory: holding({}, (i) => withCompiler(i)) })
    const m = await mount(createElement(ResourcesSection))
    expect(tiles(m.all()).map((h) => h.props['data-res'])).toEqual(['compiler'])
    expect(m.all().some((h) => String(h.props.className ?? '') === 'items-grid__empty')).toBe(false)
    expect(noteOf(m.all())).toBe(NO_RESOURCES)
    // A block mined, the line goes.
    useTerrain.setState({ inventory: holding({ 1: 1 }, (i) => withCompiler(i)) })
    await settled()
    expect(noteOf(m.all())).toBe('')
    await m.unmount()
  })
})

describe('whose inventory', () => {
  it('shows nothing of another identity\'s, nor of this one\'s before it is read, then this one\'s', async () => {
    useTerrain.setState({ inventory: holding({ 1: 9 }) })
    setTerrainSession(field(OTHER))
    const m = await mount(createElement(ResourcesSection))
    expect(tiles(m.all())).toHaveLength(0)
    expect(m.says(NO_RESOURCES)).toBe(false)
    expect(blanksIn(m.all())).toBe(RESOURCE_COLUMNS)
    // This identity's field, still reading.
    setTerrainSession(field(ME, 'loading'))
    await new Promise((r) => setTimeout(r, 350))
    expect(tiles(m.all())).toHaveLength(0)
    // Read: it shows, without a store change of its own.
    setTerrainSession(field(ME, 'ready'))
    await new Promise((r) => setTimeout(r, 350))
    expect(countOf(tileFor(m.all(), 'b1'))).toBe('9')
    await m.unmount()
  })

  it('reads the field kept as LOCAL\'s ("local") with no identity signed in', async () => {
    useCyberspace.setState({ identity: { ...was, pubkey: '' } })
    setTerrainSession(field('local'))
    useTerrain.setState({ inventory: holding({ 2: 4 }) })
    const m = await mount(createElement(ResourcesSection))
    expect(countOf(tileFor(m.all(), 'b2'))).toBe('4')
    await m.unmount()
  })
})

describe('in ITEMS', () => {
  it('sits under the grids, its tiles in the house chamfer that outlines the cut corners', () => {
    const panel = readFileSync(resolve(__dirname, '../InventoryPanel.tsx'), 'utf8')
    expect(panel.indexOf('<ResourcesSection />')).toBeGreaterThan(panel.indexOf('<BlueprintsGrid />'))
    const section = readFileSync(resolve(__dirname, '../ResourcesSection.tsx'), 'utf8')
    expect(section).toContain('<Chamfer')
    // No bare clip-path on a bordered MINING element: the cut corners are the house chamfer's, outlined.
    const css = readFileSync(resolve(__dirname, '../../styles.css'), 'utf8')
    const rules = css.split('}').filter((r) => /\.items-res/.test(r.slice(r.lastIndexOf('\n', r.indexOf('{')) + 1, r.indexOf('{'))))
    expect(rules.length).toBeGreaterThan(5)
    for (const r of rules) expect(r).not.toMatch(/clip-path/)
    expect(section).not.toMatch(/—|\bstand(s|ing)?\b/)
  })
})
