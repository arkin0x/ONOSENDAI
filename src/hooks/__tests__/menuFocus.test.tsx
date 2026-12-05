/**
 * menuFocus.test.tsx - keyboard focus follows the menu's own open and close (review of #1130; hooks/useMenuOpen.ts
 * useMenuFocus). Opened by the menu button or M, focus is on the ✕ (the button itself, its lines turned to a ✕);
 * closed by the ✕, M or Escape, on the menu button. The tutorial opening or folding the menu (setMenuOpen) leaves
 * focus alone. The harness is App's button as App draws it, its name and look following the menu. And the ✕'s
 * place: the screen's bottom-left corner in MAIN and VIEW alike (owner, 2026-12-05: "should be left corner. must looks
 * the same as in the other mode"; "view mode has it correct").
 */
import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount, settled, type Host, type Mounted } from '../../test/elementRoot'

vi.hoisted(() => {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
})

import { menuFocusFollows, setMenuOpen, toggleMenuOpen, useMenuFocus, useMenuOpen } from '../useMenuOpen'

/** What each focus went to: the control's accessible name. */
const focused: string[] = []
/** Escape, as App's useEscape('menu') handler: the setter the harness lends out. */
let escape: () => void = () => {}

function Menu(): JSX.Element {
  const [open, setOpen] = useMenuOpen(false)
  const ref = useMenuFocus(open, (el) => { focused.push(String((el as unknown as Host).props['aria-label'])) })
  escape = () => { menuFocusFollows(); setOpen(false) }
  return (
    <button ref={ref} aria-label={open ? 'Hide panels' : 'Show panels'} aria-expanded={open} onClick={() => { menuFocusFollows(); setOpen((o) => !o) }}>
      {open ? '✕' : 'MENU'}
    </button>
  )
}

let m: Mounted | null = null
afterEach(async () => { await m?.unmount(); m = null; focused.length = 0 })

describe('focus follows the menu', () => {
  it('opened by the button, focus is on the ✕; closed by the ✕, back on the button', async () => {
    m = await mount(<Menu />)
    expect(focused).toEqual([])
    await m.press('MENU')
    expect(focused).toEqual(['Hide panels'])
    await m.press('✕')
    expect(focused).toEqual(['Hide panels', 'Show panels'])
  })

  it('M opens and closes it, focus going with it each way', async () => {
    m = await mount(<Menu />)
    toggleMenuOpen()
    await settled()
    expect(focused).toEqual(['Hide panels'])
    toggleMenuOpen()
    await settled()
    expect(focused).toEqual(['Hide panels', 'Show panels'])
  })

  it('Escape closes it, focus back on the button', async () => {
    m = await mount(<Menu />)
    await m.press('MENU')
    escape()
    await settled()
    expect(focused).toEqual(['Hide panels', 'Show panels'])
  })

  it('opened or folded from elsewhere (the tutorial, a deploy): focus stays where it is', async () => {
    m = await mount(<Menu />)
    setMenuOpen(true)
    await settled()
    expect(m.buttons('✕')).toHaveLength(1)
    setMenuOpen(false)
    await settled()
    expect(m.buttons('MENU')).toHaveLength(1)
    expect(focused).toEqual([])
  })
})

// The ✕'s place and look: one rule for MAIN and VIEW, over either row's placing (styles.css .hamburger-menu--open).
describe('the open menu\'s ✕ in the bottom-left corner', () => {
  const CSS = readFileSync(new URL('../../styles.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  const APP = readFileSync(new URL('../../App.tsx', import.meta.url), 'utf8')
  const body = (sel: string): string => {
    const found = [...CSS.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, s]) => s.trim() === sel)
    expect(found, sel).toHaveLength(1)
    return found[0][2]
  }

  it('App draws the open menu as the button on its own plate, whatever the mode', () => {
    expect(APP).toContain("showPanels ? ' hamburger-menu--open chamfered'")
    expect(APP).not.toMatch(/<ModalClose[^>]*menu-close/)
  })

  it('stands in the button\'s own corner at its own size, slid with the HUD, the ✕ full size', () => {
    const b = body(':root .app.app > .hamburger-menu.hamburger-menu--open.chamfered')
    for (const line of ['left: var(--menu-left);', 'bottom: var(--menu-bottom);', 'width: var(--menu-size);', 'height: var(--menu-size);', 'translate: var(--hud-shift-l) 0;']) expect(b).toContain(line)
    expect(body(':root .app.app > .hamburger-menu.hamburger-menu--open .hamburger-icon')).toContain('transform: none;')
  })

  it('outranks both rows\' placing of the button (MAIN\'s TERRAIN view and VIEW\'s row)', () => {
    // :root, .app, .app, .hamburger-menu, .hamburger-menu--open, .chamfered: six classes and pseudo-classes, over the
    // rows' three (.app:has(.terrainview) .hamburger-menu) and VIEW's line-less plate's five.
    expect(CSS).toContain('.app:has(.terrainview) .hamburger-menu {')
    expect(CSS).toContain('.app:not(.app--nohud):has(.terraindock--view) > .hamburger-menu.chamfered {')
  })

  it('MAIN\'s row lets CHAT and the star be their columns\' width, as VIEW\'s does (no 44px least width)', () => {
    expect(CSS).toContain('.app:has(.terrainview, .terraindock--view) :is(.goalgroup > .chip.starchip, .chip.chatdock__chip:not(.goalgroup, .starchip, .goalchip)) { min-width: 0; }')
  })

  it('the row\'s star draws in the blue of MENU and CHAT, in MAIN and VIEW alike', () => {
    expect(body('.terraindock__btn--star')).toContain('color: var(--accent, #00e5ff);')
    expect(body('.viewstar')).toContain('color: var(--accent, #00e5ff);')
  })
})
