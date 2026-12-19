/**
 * wellPlaceFreshPress.test.tsx - the gravity well's placing card (hud/WellPlaceCard.tsx) answers only a fresh press
 * (owner, 2026-12-19: "when you let go of place, you end up hitting the gravity well modal confirmation button, so you
 * don't get to choose anything and it places immediately ... dont allow a pre-existing down touch to trigger the button
 * without a fresh down touch").
 *
 * The card mounted as PLACE leaves it, with a window that runs the capture phase as a browser does: the guard
 * (hooks/usePressGuard.ts useFreshPress) hears it first, and a button's onClick runs only when the click was not stopped.
 * And on a phone the card stands over the tools' PLACE (styles.css; the browser check is scripts/well-modal-layout.mjs).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'

vi.hoisted(() => {
  // No relay is ever dialed from here: a socket that never opens.
  ;(globalThis as { WebSocket?: unknown }).WebSocket = class {
    static OPEN = 1
    readyState = 0
    onopen = null; onclose = null; onerror = null; onmessage = null
    send(): void {}
    close(): void {}
    addEventListener(): void {}
    removeEventListener(): void {}
  }
  const m = new Map<string, string>()
  ;(globalThis as { localStorage?: Storage }).localStorage = {
    get length() { return m.size },
    clear: () => m.clear(),
    getItem: (k: string) => m.get(k) ?? null,
    key: (i: number) => [...m.keys()][i] ?? null,
    removeItem: (k: string) => { m.delete(k) },
    setItem: (k: string, v: string) => { m.set(k, String(v)) },
  }
})

vi.mock('../../lib/workers', () => ({ postProof: vi.fn(), cancelProof: vi.fn(), setProofHandler: vi.fn() }))
vi.mock('../../lib/relay', () => ({
  publishMany: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))
// PLACE on the card: what it would place is recorded, nothing is written.
const placed = vi.hoisted(() => vi.fn((..._a: unknown[]): string | null => null))
vi.mock('../../store/useGravityWells', async (importOriginal) => ({ ...(await importOriginal<object>()), placeWell: placed }))

import { createElement } from 'react'
import { useTerrain } from '../../store/useTerrain'
import { cancelWellPlacing, useGravityWells } from '../../store/useGravityWells'
import { CORE_BLOCK } from '../../lib/gravityWell/wellRules'
import { mount, textOf, type Host } from '../../test/elementRoot'
import { WellPlaceCard } from '../WellPlaceCard'

const AIM = { at: { x: 1n << 70n, y: 1n << 60n, z: 1n << 72n }, plane: 0 as const }

type Fn = (e: Event) => void
/** A window: capture listeners heard first, as the browser's capture phase on the window; a stopped click goes no further. */
class FakeWin {
  ls: { type: string; fn: Fn; capture: boolean }[] = []
  addEventListener(type: string, fn: Fn, opts?: boolean | AddEventListenerOptions): void { this.ls.push({ type, fn, capture: typeof opts === 'object' ? !!opts.capture : !!opts }) }
  removeEventListener(type: string, fn: Fn, opts?: boolean | EventListenerOptions): void {
    const capture = typeof opts === 'object' ? !!opts.capture : !!opts
    this.ls = this.ls.filter((l) => !(l.type === type && l.fn === fn && l.capture === capture))
  }
  dispatch(type: string, target: object, detail = 1): boolean {
    const e = new Event(type, { cancelable: true })
    let stopped = false
    Object.defineProperties(e, { target: { value: target }, detail: { value: detail } })
    e.stopImmediatePropagation = () => { stopped = true }
    for (const l of this.ls.filter((l) => l.type === type && l.capture)) { l.fn(e); if (stopped) break }
    return !stopped
  }
}

const CARD = { name: 'card' }
/** The DOM element a host stands for: inside the card or not, and its own control. */
function element(name: string, inCard: boolean): Element {
  const me: Record<string, unknown> = { name }
  me.closest = (sel: string) => (sel === '.wellplace' ? (inCard ? CARD : null) : sel.includes('button') ? me : null)
  return me as unknown as Element
}
const TOOLS_PLACE = element('PLACE (tools)', false)

let win: FakeWin
const realWindow = (globalThis as { window?: unknown }).window

/** The card as PLACE leaves it: TERRAIN on, 8 Singularity cores in the chosen slot, the aim set. */
async function openCard() {
  const inv = useTerrain.getState().inventory
  useTerrain.setState({ active: true, inventory: { ...inv, hotbar: [CORE_BLOCK, ...inv.hotbar.slice(1)], counts: { ...inv.counts, [CORE_BLOCK]: 8 }, slot: 0 } })
  // The finger goes down on the tools' PLACE before the card is there.
  win.dispatch('pointerdown', TOOLS_PLACE)
  useGravityWells.setState({ placing: AIM })
  const m = await mount(createElement(WellPlaceCard))
  const button = (pick: (h: Host) => boolean): Host => {
    const b = m.all().find((h) => h.type === 'button' && pick(h))
    if (!b) throw new Error('no such button')
    return b
  }
  const confirm = (): Host => button((h) => h.props.className === 'wellplace__place chamfered')
  const choice = (label: string): Host => button((h) => h.props['aria-label'] === label)
  /** A browser's click on a host: through the window's capture phase first, then its onClick unless stopped. */
  const click = async (h: Host, el: Element, detail = 1): Promise<void> => {
    if (win.dispatch('click', el, detail)) (h.props.onClick as () => void)()
    await new Promise((r) => setTimeout(r, 0))
  }
  return { m, confirm, choice, click }
}

beforeEach(() => {
  win = new FakeWin()
  ;(globalThis as { window?: unknown }).window = win
  placed.mockClear()
  cancelWellPlacing()
})
afterEach(async () => {
  cancelWellPlacing()
  ;(globalThis as { window?: unknown }).window = realWindow
  if (useTerrain.getState().active) await useTerrain.getState().exit()
})

describe('the well card answers only a press begun on it after it opened', () => {
  it('the finger that opened it lifts (pointerup, then the click over the card\'s PLACE): nothing is placed', async () => {
    const { m, confirm, click } = await openCard()
    const el = element('PLACE (card)', true)
    expect(win.dispatch('pointerup', TOOLS_PLACE)).toBe(true)
    await click(confirm(), el)
    expect(placed).not.toHaveBeenCalled()
    expect(useGravityWells.getState().placing).not.toBeNull()
    await m.unmount()
  })

  it('that lift over a choice picks nothing either', async () => {
    const { m, choice, click } = await openCard()
    await click(choice('Strength 2'), element('2X', true))
    expect(choice('Strength 2').props['aria-pressed']).toBe(false)
    expect(choice('Strength 1').props['aria-pressed']).toBe(true)
    await m.unmount()
  })

  it('a fresh pointerdown and pointerup on the card\'s PLACE: placed, with what was chosen', async () => {
    const { m, confirm, choice, click } = await openCard()
    const two = element('2X', true)
    win.dispatch('pointerdown', two)
    win.dispatch('pointerup', two)
    await click(choice('Strength 2'), two)
    expect(choice('Strength 2').props['aria-pressed']).toBe(true)
    const el = element('PLACE (card)', true)
    win.dispatch('pointerdown', el)
    win.dispatch('pointerup', el)
    await click(confirm(), el)
    expect(placed).toHaveBeenCalledTimes(1)
    expect(placed.mock.calls[0].slice(0, 2)).toEqual([8, '2'])
    await m.unmount()
  })

  it('the keyboard: Enter or Space on the focused PLACE (a click with detail 0) places', async () => {
    const { m, confirm, click } = await openCard()
    expect(textOf(confirm())).toBe('PLACE')
    await click(confirm(), element('PLACE (card)', true), 0)
    expect(placed).toHaveBeenCalledTimes(1)
    await m.unmount()
  })

  it('the guard is there only while the card is: shut, nothing of it is left on the window', async () => {
    const { m } = await openCard()
    expect(win.ls.filter((l) => l.type === 'click').length).toBe(1)
    cancelWellPlacing()
    await new Promise((r) => setTimeout(r, 5))
    expect(win.ls.length).toBe(0)
    await m.unmount()
  })
})

describe('on a phone the card stands clear over the tools\' PLACE', () => {
  const css = readFileSync(new URL('../../styles.css', import.meta.url), 'utf8')
  it('its bottom 8px over PLACE, the column\'s bottom row of 54px at --tools-bottom', () => {
    expect(css).toContain('grid-template-rows: 44px 44px 54px;')
    expect(css).toContain('.app:has(.terrainview) .terrain-tools > .terrain-act--place { grid-column: 2; grid-row: 3; }')
    expect(css).toMatch(/\.app:has\(\.terrainview \.terraindock--touch\) \.wellplace \{ bottom: max\(calc\(var\(--hotbar-bottom, 56px\) \+ 64px\), calc\(var\(--tools-bottom\) \+ 54px \+ 8px\)\); \}/)
  })
})

describe('the other cards a held or pressed button opens take only a fresh press too', () => {
  const src = (p: string): string => readFileSync(new URL(p, import.meta.url), 'utf8')
  it('the deploy cards (PLACE with a typed slot), a prize\'s card (PLACE or SMASH at a toy), the slot menu (a long press)', () => {
    expect(src('../DeployBar.tsx')).toContain("useFreshPress('.deploybar', pending !== null)")
    expect(src('../../terrain/PrizePanel.tsx')).toContain("useFreshPress('.prize-card', !!toy)")
    expect(src('../../terrain/Hotbar.tsx')).toContain("useFreshPress('.slotmenu', shown)")
    expect(src('../WellPlaceCard.tsx')).toContain("useFreshPress('.wellplace', open)")
  })
})
