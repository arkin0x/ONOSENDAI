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
    const hotbar = rule('.app:has(.terrainview) .terrainview .terrain-hotbar')
    expect(hotbar).toContain('gap: var(--dock-gap);')
    // With the menu's columns open on a wide screen too: one row of the row's slots on the row's centre (review of #1084).
    expect(hotbar).toContain('--terrain-slot: var(--dock-slot);')
    expect(hotbar).toContain('display: flex;')
    expect(hotbar).toContain('translate: var(--hud-skew) 0;')
    expect(rule('.terraindock')).toContain('translate: var(--hud-skew) 0;')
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
    expect(rule('.terraindock__cell--back')).toContain('grid-column: 4 / span 2;')
    expect(rule('.terraindock__cell--stop')).toContain('grid-column: 5;')
    expect(rule('.terraindock__btn--pinned')).toContain('grid-column: 6;')
    expect(rule('.terraindock__btn--bag')).toContain('grid-column: 7;')
    expect(rule('.terraindock__btn--view')).toContain('grid-column: 8 / span 2;')
    // The menu button and the chat chip stay the elements they were, moved onto the first two plates, no line of their own.
    const menu = rule('.app:has(.terrainview) .hamburger-menu')
    expect(menu).toContain('left: calc(50% - var(--dock-w) / 2);')
    expect(menu).toContain('border: 0;')
    // Only CHAT's own chip moves: the star and GOAL's group, and the chips in it, keep their places (review of #1084).
    const chat = rule('.app:has(.terrainview) .chatdock__chip:not(.goalgroup, .starchip, .goalchip)')
    expect(chat).toContain('left: calc(50% - var(--dock-w) / 2 + var(--dock-slot) + var(--dock-gap));')
    expect(chat).toContain('border: 0;')
    expect(CSS).not.toMatch(/\.app:has\(\.terrainview\) \.chatdock__chip[ {]/)
  })

  it('no CHAT chip on screen: its plate\'s frame goes too, the slot kept', () => {
    expect(rule('.app:not(:has(.chatdock__chip:not(.goalgroup, .starchip, .goalchip))) .terraindock__plate--chat')).toContain('visibility: hidden;')
  })

  it('the bag left the hotbar for the row; VIEW replaces the pad\'s mode block in MAIN', () => {
    expect(VIEW).not.toContain('terrain-slot--bag')
    expect(DOCK).toContain('setSheet(true)')
    expect(DOCK).toContain('press={pressViewInGo}')
    expect(DOCK).not.toContain('pressView()')
    expect(rule('.app:has(.terrainview) .touchops')).toContain('display: none;')
  })
})

describe('the right thumb\'s column, left of JUMP and DOWN', () => {
  it('SMASH over SURVEY (DEVELOP rises out of SURVEY into SMASH\'s slot, above it), PLACE at the bottom', () => {
    expect(rule('.app:has(.terrainview) .terrain-tools > .terrain-tools__slot--smash')).toContain('grid-row: 1;')
    expect(rule('.app:has(.terrainview) .terrain-tools > .terrain-tools__slot--survey')).toContain('grid-row: 2;')
    const place = rule('.app:has(.terrainview) .terrain-tools > .terrain-act--place')
    expect(place).toContain('grid-row: 3;')
    expect(place).toContain('grid-column: 2;')
    // DEVELOP stays in SMASH's slot, and the finger's zones still read DEVELOP above SURVEY.
    expect(VIEW).toContain('terrain-tools__slot--smash${offering')
    expect(VIEW).toContain('y <= develop.bottom')
    const tools = rule('.app:has(.terrainview) .terrain-tools')
    expect(tools).toContain('right: calc(var(--controls-right) + var(--walkside-width) + 8px);')
    expect(tools).toContain('bottom: var(--tools-bottom);')
    expect(rule('.app:has(.terrainview)')).toContain('--tools-bottom: calc(var(--dock-top) + 8px);')
  })

  it('the distance, small, tucked under JUMP and DOWN just over the hotbar\'s right end (owner, 2026-12-03); 44px tall', () => {
    const air = rule('.app:has(.terrainview) .terrain-tools > .terrain-tools__slot--air')
    expect(air).toContain('position: absolute;')
    // The column stops 8px short of JUMP and DOWN's column: 8px past its right edge is theirs. Their width, but never under
    // 132px (three 44px cells, review of #1092), centred under them where they are narrower.
    expect(air).toContain('--air-w: max(var(--walkside-width), 132px);')
    // Where the hotbar's row has room (--air-room), on it, its bottom the hotbar's and its right edge DOWN's
    // (owner, 2026-12-05; measured in src/hud/__tests__/airStripLayout.test.ts).
    expect(air).toContain('left: calc(100% + 8px + (var(--walkside-width) - var(--air-w)) / 2 - clamp(0px, 1000 * var(--air-room), (var(--air-w) - var(--walkside-width)) / 2));')
    expect(air).toContain('width: var(--air-w);')
    // Else the column's bottom, 8px over the hotbar.
    expect(air).toContain('bottom: calc(-1 * clamp(0px, 1000 * var(--air-room), var(--tools-bottom) - var(--hotbar-bottom)));')
    expect(air).toContain('height: 44px;')
    expect(rule('.app:has(.terrainview) .terrain-tools .terrain-air')).toContain('grid-template-columns: repeat(3, 1fr);')
    // Never over the column any more, so the strip over the tools never rises for it.
    expect(CSS).not.toContain('has(.terrain-tools__slot--air:not(.is-off)) .terrainview .terrain-hint')
    expect(CSS).not.toContain('.terrain-tools__slot--air { grid-area: auto; position: absolute; right: 0; bottom: calc(100% + 6px); }')
  })

  it('JUMP, DOWN and the stick keep v2\'s places (owner, 2026-12-03): the PR moves none of them', () => {
    // Save one: a ground vehicle's speed from behind on the hotbar's right end lifts them just clear of it (owner,
    // 2026-12-31: "aligned to the right edge of the hotbar"; terrain/ShipSpeed.tsx liftPad), only while it shows.
    const lift = '.app:has(.ship-speed--edge) .walkside { translate: 0 calc(-1 * var(--speed-lift, 0px)); }'
    expect(CSS).toContain(lift)
    const block = CSS.slice(CSS.indexOf("/* ---- MAIN's bottom, decluttered")).replace(lift, '')
    expect(block).not.toMatch(/--walkside-(bottom|lift|h)\s*:/)
    expect(block).not.toMatch(/--(gravity-h|arc-gap|jump-rise|jump-size|down-size)\s*:/)
    expect(block).not.toMatch(/\.touchpad \{ bottom/)
    expect(block).not.toMatch(/\.walkside \{/)
    // On a phone (no hover, a coarse pointer) they stand where v2 put them: every --walkside-* set anywhere is v2's own,
    // save the one a desktop with a touch screen as well sets, under hover and a fine pointer, in MAIN's dock only
    // (desktop-jump-overlap: there the mouse's taller hotbar rose into their row).
    const sets = [...CSS.matchAll(/^.*--walkside-(?:bottom|lift|h|width)\s*:.*$/gm)].map((m) => m[0].trim())
    const desk = '.app:has(.terrainview .terraindock--touch) { --walkside-bottom: calc(var(--tools-bottom) + 4px); }'
    expect(sets.filter((l) => l !== desk)).toEqual([
      '--walkside-bottom: 92px;',
      '--walkside-width: 122px;',
      '--walkside-lift: -4px;',
      '--walkside-h: calc(var(--gravity-h) + var(--arc-gap) + var(--jump-rise) + var(--jump-size));',
      '--walkside-bottom: calc(92px + var(--terrain-lift));',
      '--walkside-lift: 0px;',
    ])
    const touchDesk = CSS.slice(CSS.indexOf('/* ---- A desktop with a touch screen as well'), CSS.indexOf("/* ---- MAIN's bottom, decluttered"))
    expect(touchDesk).toContain(`@media (hover: hover) and (pointer: fine) {\n  ${desk}`)
    // Every rule there is scoped to MAIN's own dock: VIEW's finger dock (TouchControls.tsx) is a .terraindock--touch too.
    const rules = [...touchDesk.matchAll(/^ {2}(\S[^{\n]*)\{/gm)].map((m) => m[1].trim())
    expect(rules.length).toBeGreaterThan(0)
    for (const r of rules) expect(r.startsWith('.app:has(.terrainview .terraindock--touch)')).toBe(true)
  })
})

describe('a desktop: no key line, and no thumb buttons', () => {
  it('no key line under the hotbar; the stick box, JUMP and DOWN and the three tools give way, the distance stays', () => {
    // No key line (owner, 2026-12-03: "we dont need this hint bar with the keys since every button has its key on it
    // already"): the whole list is in the menu's Controls (hud/Hud.tsx).
    expect(CSS).not.toContain('.terrainkeys')
    const mouse = CSS.slice(CSS.indexOf('/* A desktop: no thumb buttons.'))
    // Not on a laptop with a touch screen as well: the row says so (TerrainDock.tsx touchCapable), and its fingers keep them.
    // The placing cards' NUDGE pad stays: a mouse opens it from NUDGE over the cards (hud/PlaceNudge.tsx).
    expect(mouse).toContain('.app:has(.terraindock:not(.terraindock--touch)) :is(.touchpad:not(.touchpad--place), .walkside) { display: none; }')
    expect(mouse).toContain('.app:has(.terraindock:not(.terraindock--touch)) .terrain-tools > :is(.terrain-act--place, .terrain-tools__slot--smash, .terrain-tools__slot--survey) { visibility: hidden; pointer-events: none; }')
    expect(mouse).not.toMatch(/terrain-tools__slot--air[^{]*\{[^}]*visibility: hidden/)
    // With a mouse there is no JUMP or DOWN to tuck the distance under: it keeps its cell beside PLACE's.
    expect(mouse).toContain('.terrain-tools > .terrain-tools__slot--air { grid-column: 1; grid-row: 3; align-self: end; position: relative;')
    expect(DOCK).toContain("terraindock--touch")
    expect(DOCK).toContain('maxTouchPoints')
    expect(DOCK).toContain('(any-pointer: coarse)')
    expect(DOCK).not.toContain('TerrainKeyLine')
    expect(DOCK).not.toContain("['T / ESC', 'EXIT']")
  })
})

describe('No HUD (hud/noHud.ts, #1085) in MAIN', () => {
  const MENU_BUTTON = readFileSync(new URL('../../hud/MenuButton.tsx', import.meta.url), 'utf8')
  it('the row and the column go with TERRAIN\'s screen; the menu button draws its row plate itself', () => {
    // TERRAIN's screen is one of the app's own children, which No HUD hides (all but the view, the menu button, a dialog).
    expect(CSS).toContain('.app--nohud > :not(.scene-view):not(.hamburger-menu)')
    expect(VIEW).toContain('<TerrainDock />')
    expect(VIEW).not.toContain('<TerrainKeyLine')
    // In MAIN the row draws MENU's plate, so the button draws it only under No HUD; elsewhere it is always plated, and
    // open over a covered scene (the ✕ in the bottom-left corner, MAIN and VIEW alike) it is plated on its own.
    expect(MENU_BUTTON).toContain("${corner ? ' hamburger-menu--corner chamfered' : !terrainOn || noHudNow ? ' chamfered' : ''}")
    const plate = rule('.app.app--nohud:has(.terrainview) > .hamburger-menu.chamfered')
    expect(plate).toContain('--chamfer: 6px;')
    expect(plate).toContain('background: rgba(6, 14, 22, 0.82);')
  })
})


describe('the chat open over the controls: no CONTROLS chip (owner, 2026-12-03: "That shouldn\'t be there")', () => {
  const APP = readFileSync(new URL('../../App.tsx', import.meta.url), 'utf8')
  it('the chip waits while the open chat has the controls\' column, the same width rule usePad folds them by', () => {
    expect(APP).toContain('const chatHasColumn = useChat((s) => s.open) && chatCoversNow')
    // Read on every change of the query, so a phone turned on its side is read again (review of #1092).
    expect(APP).toContain("mq.addEventListener?.('change', on)")
    const chip = APP.slice(APP.indexOf('aria-label="Show controls"') - 600, APP.indexOf('aria-label="Show controls"'))
    expect(chip).toContain('!padOpen && !offerUp && !modalUp && !chatHasColumn &&')
  })
})
