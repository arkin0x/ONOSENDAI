/**
 * terrainDock.test.ts - MAIN's decluttered bottom (owner, 2026-12-03: "build
 * it as mocked"): the bottom row on the hotbar's slot rhythm, the bag out of
 * the hotbar, VIEW in place of the pad's mode block, the right thumb's column
 * with DEVELOP's slide kept, and a desktop's key line with no thumb buttons.
 */

import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const CSS = readFileSync(new URL('../../styles.css', import.meta.url), 'utf8')
const VIEW = readFileSync(new URL('../TerrainView.tsx', import.meta.url), 'utf8')
const DOCK = readFileSync(new URL('../TerrainDock.tsx', import.meta.url), 'utf8')

/** The last rule for exactly `sel` (the one that wins), its body. */
function rule(sel: string): string {
  const at = CSS.lastIndexOf(`\n${sel} {`)
  if (at < 0) throw new Error(`no rule ${sel}`)
  return CSS.slice(at, CSS.indexOf('}', at))
}

describe('the bottom row and the hotbar share one slot rhythm', () => {
  it('nine slots, 42px at 412px wide and 37px at 360px, the same gap, 44px tall', () => {
    const vars = rule('.app:has(.terrainview)')
    expect(vars).toContain('--dock-slot: min(42px, calc((100vw - 28px) / 9));')
    expect(vars).toContain('--dock-gap: 2px;')
    expect(vars).toContain('--dock-row: 44px;')
    // (412 - 28) / 9 is over 42, so 42; (360 - 28) / 9 is 36.9.
    expect(Math.min(42, (412 - 28) / 9)).toBe(42)
    expect(Math.round(Math.min(42, (360 - 28) / 9))).toBe(37)
    expect(rule('.app:has(.terrainview) .terrainview')).toContain('--terrain-slot: var(--dock-slot);')
    expect(rule('.app:has(.terrainview) .terrainview .terrain-hotbar')).toContain('gap: var(--dock-gap);')
    expect(rule('.app:has(.terrainview) .terrainview .terrain-slot')).toContain('height: max(44px, var(--terrain-slot));')
    const row = rule('.terraindock')
    expect(row).toContain('grid-template-columns: repeat(9, var(--dock-slot));')
    expect(row).toContain('column-gap: var(--dock-gap);')
    expect(row).toContain('width: var(--dock-w);')
  })

  it('MENU, CHAT and the star in the first three columns; STOP, BAG and VIEW at the right, VIEW two slots wide', () => {
    expect(rule('.terraindock__plate--menu')).toContain('grid-column: 1;')
    expect(rule('.terraindock__plate--chat')).toContain('grid-column: 2;')
    expect(rule('.terraindock__btn--star')).toContain('grid-column: 3;')
    expect(rule('.terraindock__cell--stop')).toContain('grid-column: 6;')
    expect(rule('.terraindock__btn--bag')).toContain('grid-column: 7;')
    expect(rule('.terraindock__btn--view')).toContain('grid-column: 8 / span 2;')
    // The menu button and the chat chip stay the elements they were, moved onto the first two plates, no line of their own.
    const menu = rule('.app:has(.terrainview) .hamburger-menu')
    expect(menu).toContain('left: calc(50% - var(--dock-w) / 2);')
    expect(menu).toContain('border: 0;')
    const chat = rule('.app:has(.terrainview) .chatdock__chip')
    expect(chat).toContain('left: calc(50% - var(--dock-w) / 2 + var(--dock-slot) + var(--dock-gap));')
    expect(chat).toContain('border: 0;')
  })

  it('the bag left the hotbar for the row; VIEW replaces the pad\'s mode block in MAIN', () => {
    expect(VIEW).not.toContain('terrain-slot--bag')
    expect(DOCK).toContain('setSheet(true)')
    expect(DOCK).toContain('pressView()')
    expect(rule('.app:has(.terrainview) .touchops')).toContain('display: none;')
  })
})

describe('the right thumb\'s column, left of JUMP and DOWN', () => {
  it('SMASH over SURVEY (DEVELOP rises out of SURVEY into SMASH\'s slot, above it), PLACE at the bottom, the distance beside PLACE', () => {
    expect(rule('.app:has(.terrainview) .terrain-tools > .terrain-tools__slot--smash')).toContain('grid-row: 1;')
    expect(rule('.app:has(.terrainview) .terrain-tools > .terrain-tools__slot--survey')).toContain('grid-row: 2;')
    const place = rule('.app:has(.terrainview) .terrain-tools > .terrain-act--place')
    expect(place).toContain('grid-row: 3;')
    expect(place).toContain('grid-column: 2;')
    const air = rule('.app:has(.terrainview) .terrain-tools > .terrain-tools__slot--air')
    expect(air).toContain('grid-row: 3;')
    expect(air).toContain('grid-column: 1;')
    // DEVELOP stays in SMASH's slot, and the finger's zones still read DEVELOP above SURVEY.
    expect(VIEW).toContain('terrain-tools__slot--smash${offering')
    expect(VIEW).toContain('y <= develop.bottom')
    const tools = rule('.app:has(.terrainview) .terrain-tools')
    expect(tools).toContain('right: calc(var(--controls-right) + var(--walkside-width) + 8px);')
    expect(tools).toContain('bottom: var(--walkside-bottom);')
  })

  it('JUMP and DOWN keep their look and right edge, 8px over the hotbar, and their box no longer reaches down over it', () => {
    expect(rule('.app:has(.terrainview)')).toContain('--walkside-bottom: calc(var(--dock-top) + 8px);')
    const side = rule('.app:has(.terrainview) .walkside')
    expect(side).toContain('--gravity-h: 0px;')
    expect(side).toContain('--arc-gap: 0px;')
    expect(side).toContain('--walkside-h: calc(var(--jump-rise) + var(--jump-size));')
  })
})

describe('a desktop: the keys once, under the hotbar, and no thumb buttons', () => {
  it('the key line shows with a mouse only; the stick box, JUMP and DOWN and the three tools give way, the distance stays', () => {
    expect(rule('.terrainkeys')).toContain('display: none;')
    const mouse = CSS.slice(CSS.lastIndexOf('@media (hover: hover) and (pointer: fine) {\n  .terrainkeys {'))
    expect(mouse).toContain('.app:has(.terrainview) :is(.touchpad, .walkside) { display: none; }')
    expect(mouse).toContain('.app:has(.terrainview) .terrain-tools > :is(.terrain-act--place, .terrain-tools__slot--smash, .terrain-tools__slot--survey) { visibility: hidden; pointer-events: none; }')
    expect(mouse).not.toContain('terrain-tools__slot--air')
    expect(DOCK).toContain("['Z', 'GRAVITY']")
  })
})
