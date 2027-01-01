/**
 * examineSizes.test.tsx: the Region Marker's blueprint shows all seven of its sizes (owner, 2027-01-01: "The blueprint
 * should show every size, every model for that size, and explain what each yields in detail so people understand
 * it"). A size row over the sheet, smallest first, the Grid chosen first; choosing a size switches the whole sheet
 * (its materials with that size's Voidpearl, its volume, every layer, the prize's name) and says what that size
 * yields; every drawing keeps the biggest size's room, so nothing moves. [ and ] step through them. Mounted with no
 * DOM: the canvases have no context and are left blank.
 */
import { describe, expect, it } from 'vitest'

;(globalThis as { window?: unknown }).window ??= globalThis

import { createElement, useState } from 'react'
import { fullView } from '../../lib/blueprint/format'
import { mount, textOf, type Host } from '../../test/elementRoot'
import { MARKER_BUILD_TIERS, MARKER_TIER_RECIPES, markerItemName } from '../../lib/marker/markerRecipe'
import { markerSizeFacts } from '../../lib/marker/markerSizes'
import { gameSizes, MARKER_CARD_ID, COMPILER_CARD_ID } from '../../lib/blueprint/gameCard'
import { ExamineSheet, type ExamineBlueprint } from '../blueprint/ExamineSheet'
import { MARKER_SIZES_LABEL, useMarkerSizes } from '../blueprint/markerSheet'

const noop = (): void => {}
const GRID_VIEW = fullView(MARKER_TIER_RECIPES[12]!)
const base = (): ExamineBlueprint => ({
  name: 'The Region Marker', maker: 'ONOSENDAI', description: '', view: GRID_VIEW, game: true, gamePrize: 'The Region Marker',
  prize: { reveal: 'render', views: {}, name: 'The Region Marker' }, lock: 'standard', drawnAt: 1_800_000_000,
})

/** The sheet as cardSheet.ts gives it for the Marker's card: its sizes from useMarkerSizes. */
function MarkerSheet(): JSX.Element {
  const [bp] = useState(base)
  const sizes = useMarkerSizes(true, bp.prize)
  return <ExamineSheet bp={{ ...bp, sizes: sizes ?? undefined }} onClose={noop} />
}

const sizeButtons = (m: { all: () => Host[] }): Host[] => m.all().filter((h) => h.type === 'button' && h.props.role === 'radio' && String(h.props.className).includes('bp-ex__size'))
const chosen = (m: { all: () => Host[] }): string => textOf(sizeButtons(m).find((b) => b.props['aria-checked'] === true)!)
const partsTotal = (m: { all: () => Host[] }): string => textOf(m.all().find((h) => h.props.className === 'bp-ex__btot')!)
const drawnLayers = (m: { all: () => Host[] }): number => m.all().filter((h) => h.props.className === 'bp-ex__slice').length
const spareLayers = (m: { all: () => Host[] }): number => m.all().filter((h) => String(h.props.className).includes('bp-ex__slice--spare')).length
const shownBox = (m: { all: () => Host[] }, part: 'yields' | 'placed'): string => {
  const box = m.all().find((h) => String(h.props.className).startsWith(`bp-ex__sizebox bp-ex__sizebox--${part}`))!
  const on = (box.children as Array<Host | string>).find((c) => typeof c !== 'string' && c.props['aria-hidden'] !== true)
  return on ? textOf(on) : ''
}

describe('the words for each size', () => {
  it('names its own size or any smaller one, sealed to the Strata and public from the Lattice', () => {
    expect(markerSizeFacts(5).names).toBe('The Chunk you stand in.')
    expect(markerSizeFacts(16).names).toBe('The Strata you stand in, or a Grid, Quarter or Chunk inside it.')
    expect(MARKER_BUILD_TIERS.map((t) => markerSizeFacts(t).public)).toEqual([false, false, false, false, true, true, true])
    expect(MARKER_BUILD_TIERS.map((t) => markerSizeFacts(t).voidpearls)).toEqual([1, 2, 3, 4, 5, 6, 7])
    expect(markerSizeFacts(20).region).toBe('A Lattice, 1,048,576 gibsons on a side.')
    expect(markerSizeFacts(12).placing).toBe('Instant. No proof of work.')
    expect(markerSizeFacts(20).placing).toMatch(/^A proof of work, about \d+\u00a0(s|min) on a desktop\.$/)
    expect(MARKER_BUILD_TIERS.map((t) => markerSizeFacts(t).desktopOnly)).toEqual([false, false, false, false, false, true, true])
    expect(markerSizeFacts(30).stands).toBe('3.35 gibsons tall, over 3 by 3 gibsons, placed on the middle one.')
    expect(markerSizeFacts(12).item).toBe('The Region Marker')
  })

  it('says no em dash anywhere', () => {
    for (const t of MARKER_BUILD_TIERS) expect(JSON.stringify(markerSizeFacts(t))).not.toMatch(/\u2014/)
  })

  it('the Marker\'s row in BLUEPRINTS gives the range; no other blueprint has one', () => {
    expect(gameSizes(MARKER_CARD_ID)).toBe('7, Chunk to Sector')
    expect(gameSizes(COMPILER_CARD_ID)).toBeUndefined()
  })
})

describe('the Region Marker\'s blueprint, size by size', () => {
  it('shows all seven, smallest first, the Grid chosen first with its 22 blocks', async () => {
    const m = await mount(createElement(MarkerSheet))
    expect(m.says(MARKER_SIZES_LABEL)).toBe(true)
    expect(sizeButtons(m).map((b) => textOf(b))).toEqual(['CHUNK1 VOIDPEARL', 'QUARTER2 VOIDPEARL', 'GRID3 VOIDPEARL', 'STRATA4 VOIDPEARL', 'LATTICE5 VOIDPEARL', 'NEXUS6 VOIDPEARL', 'SECTOR7 VOIDPEARL'])
    expect(chosen(m)).toBe('GRID3 VOIDPEARL')
    expect(partsTotal(m)).toBe('22 BLOCKS IN ALL · VOLUME 3 × 5 × 3')
    expect(shownBox(m, 'yields')).toContain('The Region Marker')
    await m.unmount()
  })

  it('switches the whole sheet, keeping the biggest size\'s room for every layer', async () => {
    const m = await mount(createElement(MarkerSheet))
    await m.press('SECTOR7 VOIDPEARL')
    expect(chosen(m)).toBe('SECTOR7 VOIDPEARL')
    expect(partsTotal(m)).toBe('26 BLOCKS IN ALL · VOLUME 3 × 8 × 3')
    expect(m.says('× 7')).toBe(true)
    expect(drawnLayers(m) + spareLayers(m)).toBe(8)
    expect(spareLayers(m)).toBe(0)
    expect(shownBox(m, 'yields')).toContain(markerItemName(30))
    expect(shownBox(m, 'yields')).toContain('DESKTOP ONLY')
    expect(shownBox(m, 'yields')).toContain('PUBLIC')
    await m.press('CHUNK1 VOIDPEARL')
    expect(partsTotal(m)).toBe('20 BLOCKS IN ALL · VOLUME 3 × 5 × 3')
    expect(drawnLayers(m)).toBe(5)
    expect(spareLayers(m)).toBe(3)
    expect(shownBox(m, 'yields')).toContain('SEALED')
    expect(shownBox(m, 'yields')).toContain('Only people who have been inside the region.')
    expect(shownBox(m, 'placed')).toContain('0.55 gibsons tall, on its own gibson.')
    // The tiles keep the Grid's order in every size: the Voidpearl stays second though the Chunk takes one.
    const names = m.all().filter((h) => h.props.className === 'bp-ex__pname').slice(0, 4).map(textOf)
    expect(names).toEqual(['Chromeblade', 'Voidpearl', 'Strut', 'Lens'])
    await m.unmount()
  })

  it('every size\'s words stay laid out, the others hidden, so the boxes keep one height', async () => {
    const m = await mount(createElement(MarkerSheet))
    const boxes = m.all().filter((h) => String(h.props.className).startsWith('bp-ex__sizebox '))
    expect(boxes).toHaveLength(2)
    for (const b of boxes) expect((b.children as unknown[]).length).toBe(7)
    await m.unmount()
  })

  it('[ and ] step down and up through the sizes, and stop at the ends', async () => {
    const m = await mount(createElement(MarkerSheet))
    const key = async (code: string): Promise<void> => {
      const e = { code, ctrlKey: false, metaKey: false, altKey: false, target: null, preventDefault: noop, stopPropagation: noop }
      for (const l of listeners) l(e as unknown as KeyboardEvent)
      await new Promise((r) => setTimeout(r, 0))
    }
    await key('BracketRight')
    expect(chosen(m)).toBe('STRATA4 VOIDPEARL')
    for (let i = 0; i < 9; i++) await key('BracketLeft')
    expect(chosen(m)).toBe('CHUNK1 VOIDPEARL')
    await m.unmount()
  })

  it('a blueprint of one size has no size row', async () => {
    const m = await mount(createElement(ExamineSheet, { bp: base(), onClose: noop }))
    expect(sizeButtons(m)).toHaveLength(0)
    expect(m.says(MARKER_SIZES_LABEL)).toBe(false)
    await m.unmount()
  })
})

/** The keydown listeners the sheet adds to the window, called by hand (there is no DOM here). */
const listeners = new Set<(e: KeyboardEvent) => void>()
{
  const win = window as unknown as { addEventListener?: unknown; removeEventListener?: unknown }
  win.addEventListener = (type: string, l: (e: KeyboardEvent) => void) => { if (type === 'keydown') listeners.add(l) }
  win.removeEventListener = (type: string, l: (e: KeyboardEvent) => void) => { if (type === 'keydown') listeners.delete(l) }
}
