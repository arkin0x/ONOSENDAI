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
import { describe, expect, it } from 'vitest'
import { deployBarClass } from '../DeployBar'
import { CardValue } from '../deploy/DeployCards'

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
  it('E presses the main button over MAIN, with its E printed; in VIEW E is the zoom\'s (owner, 2026-12-20)', () => {
    expect(BAR).toContain('const placeKey = overMain && !nudgeOpen')
    // No key printed twice (review of #1348): none of the MOVE card's keys while the cards' NUDGE pad, which prints them,
    // is open, or over MAIN; HIDE's E gone while NUDGE is open.
    expect(BAR).toContain('const moveHints = !overMain && !padKeys')
    // E in GO with NUDGE open places nothing (owner, 2026-12-15: with NUDGE open E only zooms).
    expect(readFileSync(join(__dirname, '..', '..', 'terrain', 'TerrainView.tsx'), 'utf8')).toContain("if (!e.repeat && !useNudge.getState().open) terrainInput.action = { kind: 'place', at: null }")
    expect(BAR).toContain("aria-keyshortcuts={placeKey ? 'E' : 'Control+Enter'}")
    expect(BAR).toContain('{placeKey && !working && <Key desktop>E</Key>}')
  })
})
