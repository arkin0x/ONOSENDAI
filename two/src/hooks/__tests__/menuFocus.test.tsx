/**
 * menuFocus.test.tsx - the menu button (hud/MenuButton.tsx, as App draws it) and its ✕, mounted for real.
 *
 * Keyboard focus follows the menu's own open and close (reviews of #1130 and #1134; hooks/useMenuOpen.ts
 * useMenuFocus): opened by the button or M, focus goes to the ✕ (the button itself, its lines turned to a ✕). Closed
 * by a key (M, Escape, or Enter or Space on the focused ✕, a click with no pointer), focus leaves it for the game, so
 * the next Enter is HOP HERE and never opens the menu again. Closed by a pointer's click, focus stays on the button.
 * The tutorial opening or folding the menu (setMenuOpen) leaves focus alone.
 *
 * And the ✕'s place: where the open menu covers the scene, the screen's bottom-left corner on its own plate, in MAIN
 * and VIEW alike (owner, 2026-12-05: "should be left corner. must looks the same as in the other mode"; "view mode has
 * it correct"); wider, the row's MENU slot, as shut.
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

import { escapeTop } from '../useEscape'
import { setMenuOpen, toggleMenuOpen, useMenuOpen } from '../useMenuOpen'
import { MenuButton } from '../../hud/MenuButton'

/** What happened to the button's focus, in order. */
const log: string[] = []

/** App's wiring of the button: the menu's own open state (useMenuOpen, which M and the tutorial reach) handed to it. */
function Harness({ covering = true, terrainOn = true }: { covering?: boolean; terrainOn?: boolean }): JSX.Element {
  const [open, setOpen] = useMenuOpen(false)
  return <MenuButton open={open} panelsOpen={open} setPanelsOpen={setOpen} covering={covering} terrainOn={terrainOn} noHudNow={false} offerUp={false} spectating={false} veil="" guard={() => {}} />
}

let m: Mounted | null = null
afterEach(async () => {
  if (m) { setMenuOpen(false); await settled(); await m.unmount(); m = null }
  log.length = 0
})

/** The button on screen, its focus() and blur() recorded with what the menu was when each ran. */
function button(): Host {
  const b = m!.all().find((h) => h.type === 'button' && String(h.props.className).includes('hamburger-menu'))
  if (!b) throw new Error('no menu button')
  const spy = b as unknown as { focus: () => void; blur: () => void; spied?: boolean }
  if (!spy.spied) {
    spy.spied = true
    spy.focus = () => { log.push(`focus ${String(b.props['aria-label'])}`) }
    spy.blur = () => { log.push(`blur ${String(b.props['aria-label'])}`) }
  }
  return b
}
/** A pointer's click (detail 1) or Enter/Space on the focused button (detail 0), as the browser sends each. */
async function click(detail: 0 | 1): Promise<void> {
  ;(button().props.onClick as (e: { detail: number }) => void)({ detail })
  await settled()
}
async function open(): Promise<void> { await click(1); log.length = 0 }

describe('focus follows the menu (the real button)', () => {
  it('opened by a click, focus is on the ✕; closed by a click on the ✕, it stays on the button', async () => {
    m = await mount(<Harness />)
    button()
    await click(1)
    expect(log).toEqual(['focus Hide panels'])
    await click(1)
    expect(log).toEqual(['focus Hide panels', 'focus Show panels'])
  })

  it('M opens it onto the ✕; M closes it and lets go, so the keys are the game\'s again', async () => {
    m = await mount(<Harness />)
    button()
    toggleMenuOpen()
    await settled()
    expect(log).toEqual(['focus Hide panels'])
    toggleMenuOpen()
    await settled()
    expect(log).toEqual(['focus Hide panels', 'blur Show panels'])
  })

  it('Escape closes it and lets go', async () => {
    m = await mount(<Harness />)
    button()
    await open()
    expect(escapeTop()).toBe(true)
    await settled()
    expect(log).toEqual(['blur Show panels'])
    expect(button().props['aria-expanded']).toBe(false)
  })

  it('Enter or Space on the focused ✕ (a click with no pointer) closes it and lets go: held, it never reopens', async () => {
    m = await mount(<Harness />)
    button()
    await open()
    await click(0)
    expect(log).toEqual(['blur Show panels'])
    expect(button().props['aria-expanded']).toBe(false)
  })

  it('opened or folded from elsewhere (the tutorial, a PLACE): focus stays where it is', async () => {
    m = await mount(<Harness />)
    button()
    setMenuOpen(true)
    await settled()
    expect(button().props['aria-expanded']).toBe(true)
    setMenuOpen(false)
    await settled()
    expect(button().props['aria-expanded']).toBe(false)
    expect(log).toEqual([])
  })
})

describe('where the real button stands', () => {
  const cls = (): string => String(button().props.className)

  it('open over a covered scene: the corner plate, in MAIN and VIEW alike', async () => {
    for (const terrainOn of [true, false]) {
      m = await mount(<Harness covering terrainOn={terrainOn} />)
      expect(cls()).not.toContain('hamburger-menu--corner')
      await open()
      expect(cls()).toContain('hamburger-menu--corner chamfered')
      setMenuOpen(false); await settled()
      await m.unmount(); m = null
    }
  })

  it('open beside the scene (the row still up): in the row\'s MENU slot as shut, never the corner plate', async () => {
    m = await mount(<Harness covering={false} terrainOn />)
    const shut = cls()
    await open()
    expect(cls()).toBe(shut)
    expect(cls()).not.toContain('--corner')
  })
})

/** A selector's specificity [ids, classes, types], as the cascade counts it: :is/:not/:has count their most specific
 * argument, :where nothing. Enough for the selectors here. */
function specificity(sel: string): [number, number, number] {
  const out: [number, number, number] = [0, 0, 0]
  let i = 0
  const add = (s: [number, number, number]): void => { out[0] += s[0]; out[1] += s[1]; out[2] += s[2] }
  const args = (from: number): [string[], number] => {
    let depth = 1; let j = from
    while (depth > 0) { j++; if (sel[j] === '(') depth++; else if (sel[j] === ')') depth--; }
    const inner = sel.slice(from + 1, j)
    const parts: string[] = []; let d = 0; let last = 0
    for (let k = 0; k < inner.length; k++) { if (inner[k] === '(') d++; else if (inner[k] === ')') d--; else if (inner[k] === ',' && d === 0) { parts.push(inner.slice(last, k)); last = k + 1 } }
    parts.push(inner.slice(last))
    return [parts, j + 1]
  }
  while (i < sel.length) {
    const rest = sel.slice(i)
    let mm: RegExpMatchArray | null
    if ((mm = rest.match(/^:(is|not|has|where)\(/))) {
      const [parts, next] = args(i + mm[0].length - 1)
      if (mm[1] !== 'where') add(parts.map((p) => specificity(p.trim())).reduce((a, b) => (a[0] - b[0] || a[1] - b[1] || a[2] - b[2]) >= 0 ? a : b))
      i = next
    } else if ((mm = rest.match(/^::[\w-]+/))) { out[2]++; i += mm[0].length }
    else if ((mm = rest.match(/^[.:][\w-]+/))) { out[1]++; i += mm[0].length }
    else if ((mm = rest.match(/^\[[^\]]*\]/))) { out[1]++; i += mm[0].length }
    else if ((mm = rest.match(/^#[\w-]+/))) { out[0]++; i += mm[0].length }
    else if ((mm = rest.match(/^[a-zA-Z][\w-]*/))) { out[2]++; i += mm[0].length }
    else i++
  }
  return out
}
const beats = (a: string, b: string): boolean => { const x = specificity(a); const y = specificity(b); return (x[0] - y[0] || x[1] - y[1] || x[2] - y[2]) > 0 }

// The ✕'s place and look: one rule for MAIN and VIEW, over either row's placing (styles.css .hamburger-menu--corner).
describe('the open menu\'s ✕ in the bottom-left corner (styles.css)', () => {
  const CSS = readFileSync(new URL('../../styles.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  const APP = readFileSync(new URL('../../App.tsx', import.meta.url), 'utf8')
  const body = (sel: string): string => {
    const found = [...CSS.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, s]) => s.trim() === sel)
    expect(found, sel).toHaveLength(1)
    return found[0][2]
  }
  const CORNER = ':root .app.app > .hamburger-menu.hamburger-menu--corner.chamfered'

  it('App hands the button whether the open menu covers the scene (menuCrowded), and no other ✕', () => {
    expect(APP).toContain('covering={menuCrowded}')
    expect(APP).toContain('const menuCrowded = isMobile && showPanels')
    expect(APP).not.toMatch(/<ModalClose[^>]*menu-close/)
  })

  it('stands in the button\'s own corner at its own size, never sliding, the ✕ full size', () => {
    const b = body(CORNER)
    for (const line of ['left: var(--menu-left);', 'bottom: var(--menu-bottom);', 'width: var(--menu-size);', 'height: var(--menu-size);', 'translate: none;']) expect(b).toContain(line)
    expect(b).not.toContain('--hud-shift-l')
    expect(body(':root .app.app > .hamburger-menu.hamburger-menu--corner .hamburger-icon')).toContain('transform: none;')
  })

  it('outranks every other placing and plate of the button: both rows\', VIEW\'s line-less plate, No HUD\'s plate', () => {
    for (const other of [
      '.app:has(.terrainview) .hamburger-menu',
      '.app:has(.terraindock--view) .hamburger-menu',
      '.app:not(.app--nohud):has(.terraindock--view) > .hamburger-menu.chamfered',
      '.app.app--nohud:has(.terrainview) > .hamburger-menu.chamfered',
      '.app > .hamburger-menu.chamfered',
    ]) {
      body(other)
      expect(beats(CORNER, other), other).toBe(true)
    }
    expect(beats(':root .app.app > .hamburger-menu.hamburger-menu--corner .hamburger-icon', '.app:has(.terraindock--view) .hamburger-icon')).toBe(true)
    expect(beats(':root .app.app > .hamburger-menu.hamburger-menu--corner .hamburger-icon', '.app:has(.terrainview) .hamburger-icon')).toBe(true)
    // Its own hover and focus ring outrank its plate, as the plain plate's do.
    expect(beats(`${CORNER}:hover`, CORNER)).toBe(true)
    expect(beats(`${CORNER}:focus-visible`, CORNER)).toBe(true)
  })

  it('counts specificity as the cascade does', () => {
    expect(specificity('.app:has(.terrainview) .hamburger-menu')).toEqual([0, 3, 0])
    expect(specificity(':where(.chamfered) > b')).toEqual([0, 0, 1])
    expect(specificity('.a:is(.b, #c) span::after')).toEqual([1, 1, 2])
  })

  it('MAIN\'s row lets CHAT and the star be their columns\' width, as VIEW\'s does (no 44px least width)', () => {
    expect(CSS).toContain('.app:has(.terrainview, .terraindock--view) :is(.goalgroup > .chip.starchip, .chip.chatdock__chip:not(.goalgroup, .starchip, .goalchip)) { min-width: 0; }')
  })

  it('the row\'s star draws in the blue of MENU and CHAT, in MAIN and VIEW alike; saved, the one star yellow', () => {
    expect(body('.terraindock__btn--star')).toContain('color: var(--accent, #00e5ff);')
    expect(body('.viewstar')).toContain('color: var(--accent, #00e5ff);')
    expect(body('.terraindock__btn--star.is-saved')).toContain('color: #ffd84d;')
    expect(body('.viewstar.is-saved')).toContain('color: #ffd84d;')
    expect(body('.chip.starchip.is-starred')).toContain('color: #ffd84d;')
  })
})
