/**
 * The deploy bar docked in the lower left (arkinox, 2026-10-12): at the top of
 * the screen it covered the model being placed. It docks where the route
 * overlay docks, from the same rules. Its settings are cards, one in view
 * (owner, 2026-11-30), and the small green unit notes are gone: a value held
 * shows its size instead (DeployCards CardValue).
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { deployBarClass, usePlaceKey } from '../DeployBar'
import { mountHook, settle } from '../../test/hookRoot'
import { CardValue } from '../deploy/DeployCards'
import { useNudge } from '../../store/nudge'

const BAR = readFileSync(join(__dirname, '..', 'DeployBar.tsx'), 'utf8')
const APP = readFileSync(join(__dirname, '..', '..', 'App.tsx'), 'utf8')
const CSS = readFileSync(join(__dirname, '..', '..', 'styles.css'), 'utf8')

/** The declarations of the first rule whose selector list is exactly `selector`. */
function rule(selector: string): string {
  const start = CSS.indexOf(`\n${selector} {`)
  expect(start, selector).toBeGreaterThan(-1)
  return CSS.slice(start, CSS.indexOf('}', start))
}

describe('deployBarClass', () => {
  it('stops short of the controls only while the pad is on screen', () => {
    expect(deployBarClass(true)).toBe('deploybar deploybar--pad')
    expect(deployBarClass(false)).toBe('deploybar')
  })

  it('up over MAIN, docks over the hotbar and MAIN\'s controls step aside in their places (store/mainPlace.ts)', () => {
    expect(deployBarClass(true, true)).toBe('deploybar deploybar--main')
    expect(deployBarClass(false, true)).toBe('deploybar deploybar--main')
    expect(CSS).toContain('.app:has(.deploybar--main) :is(.terrain-tools, .walkstick, .walkstick-home, .walkside, .touchpad--mode-walk) { visibility: hidden; pointer-events: none; }')
  })
})

describe('the green unit notes (owner, 2026-11-30: "not really helpful for users, not even for me")', () => {
  it('are gone from the bar: no note line, no unit words beside a value', () => {
    expect(BAR).not.toContain('deploybar__hint')
    expect(BAR).not.toContain('deploybar__radius')
    expect(BAR).not.toContain('DeployRow')
  })

  it('the size is the value held: STEP, HEIGHT, SCALE and ROOM SIZE carry it as the value\'s tip', () => {
    for (const tip of ['tip={formatCellSize(moveStep)}', "found within ${formatCellSize(height)}", 'one unit = ${formatCellSize(unit)}', 'a ${formatCellSize(doorHeight)} cube']) expect(BAR).toContain(tip)
  })

  it('a value with a tip says it on hover, and shows no words until held', () => {
    const html = renderToStaticMarkup(<CardValue tip="116 pm">2<sup>0</sup></CardValue>)
    expect(html).toContain('title="116 pm"')
    expect(html.replace(/title="[^"]*"/, '')).not.toContain('116 pm')
  })
})

describe('the deploy bar source', () => {
  it('is told by App whether the pad is on screen, and the route overlay steps out of the corner while placing', () => {
    expect(APP).toMatch(/<DeployBar pad=\{showPad && !offerUp && !modalUp\} \/>/)
    expect(APP).toMatch(/showPad && !offerUp && !deploying && <RouteOverlay \/>/)
  })
})

describe('the dock rules', () => {
  it('are the route overlay\'s, shared rather than copied', () => {
    const dock = rule('.routeov,\n.deploybar')
    expect(dock).toContain('left: var(--menu-left)')
    expect(dock).toContain('bottom: calc(var(--menu-bottom) + var(--menu-size) + var(--routeov-gap))')
    expect(dock).toContain('max-height: 35dvh')
    expect(rule('.routeov,\n.deploybar--pad')).toContain('right: calc(var(--controls-right) + var(--controls-width) + var(--routeov-gap) + var(--hud-shift-l) + var(--hud-shift-r))')
    expect(CSS).toContain('.app:has(.hosaka-pulse) .routeov,\n.app:has(.hosaka-pulse) .deploybar {')
  })

  it('leaves no top placement or old height cap on the bar', () => {
    const base = rule('.deploybar')
    expect(base).not.toMatch(/\btop:/)
    expect(base).toContain('right: calc(var(--controls-right) + var(--hud-shift-l) + var(--hud-shift-r))')
    expect(CSS).not.toMatch(/\.deploybar \{\s*left: 332px/)
    expect(CSS).not.toMatch(/\.deploybar \{\s*max-height: 30vh/)
  })
})

describe('one placing flow from MAIN and from VIEW (owner, 2026-12-05: "as uniform and good-ux and intuitive as possible")', () => {
  it('E presses the main button, with its E printed, whether the cards came up over MAIN, from PLACE HERE in VIEW, or any VIEW placing session in the one layout', () => {
    expect(BAR).toContain('const viewPlaceKey = fromHotbar || (quietSession && placingLayout)')
    expect(BAR).toContain('const placeKey = (overMain || viewPlaceKey) && !nudgeOpen')
    // No key printed twice (review of #1348): VIEW's E on the MOVE card's zoom only where E zooms, and none of the MOVE
    // card's keys while the cards' NUDGE pad, which prints them, is open; HIDE's E gone while NUDGE is open.
    expect(BAR).toContain('const zoomInKey = !overMain && !viewPlaceKey && !padKeys')
    expect(BAR).toContain('const moveHints = !overMain && !padKeys')
    // E in GO with NUDGE open places nothing (owner, 2026-12-15: with NUDGE open E only zooms).
    expect(readFileSync(join(__dirname, '..', '..', 'terrain', 'TerrainView.tsx'), 'utf8')).toContain("if (!e.repeat && !useNudge.getState().open) terrainInput.action = { kind: 'place', at: null }")
    expect(BAR).toContain("aria-keyshortcuts={placeKey ? 'E' : 'Control+Enter'}")
    expect(BAR).toContain('{placeKey && !working && <Key desktop>E</Key>}')
    // VIEW's own E (zoom) gives way only while a placement is up in VIEW; over MAIN, MAIN's E already presses it.
    expect(BAR).toContain('usePlaceKey(viewPlaceKey && !overMain, mainRef)')
    expect(BAR).toMatch(/window\.addEventListener\('keydown', down, true\)/)
  })

  it('usePlaceKey: E clicks the main button, ahead of VIEW\'s zoom; not with a modifier, not while typing, not a repeat, and only while on', async () => {
    const keys: Array<(e: unknown) => void> = []
    vi.stubGlobal('window', { addEventListener: (t: string, f: (e: unknown) => void, cap?: boolean) => { if (t === 'keydown' && cap) keys.push(f) }, removeEventListener: (_t: string, f: (e: unknown) => void) => { const i = keys.indexOf(f); if (i >= 0) keys.splice(i, 1) } })
    let clicks = 0
    const button = { disabled: false, click: () => { clicks++ } } as unknown as HTMLButtonElement
    const main = { current: button }
    let stopped = 0
    const press = (more: Record<string, unknown> = {}): void => { for (const f of [...keys]) f({ code: 'KeyE', metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, repeat: false, target: null, preventDefault: () => {}, stopImmediatePropagation: () => { stopped++ }, ...more }) }
    try {
      const h = mountHook((on: boolean) => usePlaceKey(on, main), true as boolean)
      await settle()
      press()
      expect(clicks).toBe(1)
      expect(stopped).toBe(1)
      press({ ctrlKey: true })
      press({ repeat: true })
      press({ target: { closest: () => ({}) } })
      press({ code: 'KeyQ' })
      expect(clicks).toBe(1)
      ;(button as unknown as { disabled: boolean }).disabled = true
      press()
      expect(clicks).toBe(1)
      ;(button as unknown as { disabled: boolean }).disabled = false
      await h.render(false)
      press()
      expect(clicks).toBe(1)
      expect(keys).toHaveLength(0)
      await h.unmount()
    } finally {
      vi.unstubAllGlobals()
    }
  })
  // Owner, 2026-12-15: "when in view mode, if the nudge panel is open, E should only reduce zoom, not activate PLACE".
  it('usePlaceKey: with NUDGE open, E is left to VIEW\'s zoom: no click, nothing stopped', async () => {
    const keys: Array<(e: unknown) => void> = []
    vi.stubGlobal('window', { addEventListener: (t: string, f: (e: unknown) => void, cap?: boolean) => { if (t === 'keydown' && cap) keys.push(f) }, removeEventListener: (_t: string, f: (e: unknown) => void) => { const i = keys.indexOf(f); if (i >= 0) keys.splice(i, 1) } })
    let clicks = 0
    let stopped = 0
    const main = { current: { disabled: false, click: () => { clicks++ } } as unknown as HTMLButtonElement }
    const press = (): void => { for (const f of [...keys]) f({ code: 'KeyE', metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, repeat: false, target: null, preventDefault: () => {}, stopImmediatePropagation: () => { stopped++ } }) }
    try {
      const h = mountHook((on: boolean) => usePlaceKey(on, main), true as boolean)
      await settle()
      useNudge.setState({ open: true })
      press()
      expect(clicks).toBe(0)
      expect(stopped).toBe(0)
      useNudge.setState({ open: false })
      press()
      expect(clicks).toBe(1)
      await h.unmount()
    } finally {
      useNudge.setState({ open: false })
      vi.unstubAllGlobals()
    }
  })
})
