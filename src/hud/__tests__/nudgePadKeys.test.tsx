/**
 * nudgePadKeys.test.tsx - NUDGE's pad in VIEW: for each of its six buttons, the letter printed on it, what a tap does and
 * what that key does are one move (owner, 2026-12-20: "in view, the nudge pad: W and S don't do down and up like I
 * wanted, altohugh the icons on the buttons are how I wanted them. R should go into the screen, and F should come out of
 * the screen"). The placing cards' own pad keeps the keys it had.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'

vi.hoisted(() => {
  const m = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    get length() { return m.size },
    clear: () => m.clear(),
    getItem: (k: string) => m.get(k) ?? null,
    key: (i: number) => [...m.keys()][i] ?? null,
    removeItem: (k: string) => { m.delete(k) },
    setItem: (k: string, v: string) => { m.set(k, String(v)) },
  }
  ;(globalThis as { WebSocket?: unknown }).WebSocket = class {
    static OPEN = 1
    readyState = 0
    send(): void {}
    close(): void {}
    addEventListener(): void {}
    removeEventListener(): void {}
  }
})
vi.mock('../../lib/workers', () => ({ postProof: vi.fn(), cancelProof: vi.fn(), setProofHandler: vi.fn() }))
vi.mock('../../lib/relay', async (orig) => ({
  ...(await orig() as object),
  publishMany: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))
vi.mock('../../lib/chains', async (orig) => ({
  ...(await orig<typeof import('../../lib/chains')>()),
  fetchChainEvents: vi.fn(async () => []),
  confirmChainEvents: vi.fn(async () => []),
  watchAuthor: vi.fn(() => () => {}),
}))
// Mounted with no layout (test/elementRoot.ts): the HUD's covers and guards measure nothing.
vi.mock('../../hooks/useCover', async (orig) => ({ ...(await orig<typeof import('../../hooks/useCover')>()), useCover: () => () => {}, useGuard: () => () => {} }))

import { mount, settled, textOf, type Host, type Mounted } from '../../test/elementRoot'
import { keyWindow, printed, tapHost, wears, type KeyWindow } from '../../test/keyWindow'
import { TouchControls } from '../TouchControls'
import { PlaceNudgePad } from '../PlaceNudge'
import { useKeyboard } from '../../hooks/useKeyboard'
import { useCyberspace } from '../../store/useCyberspace'
import { useBuilder } from '../../store/useBuilder'
import { useShards } from '../../store/useShards'
import { useScan } from '../../store/useScan'
import { useNudge } from '../../store/nudge'
import { useNewcomer } from '../../newcomer/useNewcomer'
import { placeSpawn } from '../../store/fixtures/placeSpawn'
import { moveDirection, type MoveName } from '../../lib/moves'

const S = () => useCyberspace.getState()
let w: KeyWindow
let on: Mounted | null = null

beforeEach(async () => {
  w = keyWindow()
  vi.stubGlobal('window', w.window)
  vi.stubGlobal('document', w.document)
  useShards.setState({ pending: null })
  useBuilder.getState().exit()
  useScan.getState().exit()
  S().clearFocus()
  // Past the tour, where VIEW has NUDGE.
  useNewcomer.setState({ record: { seen: [] } })
  await placeSpawn()
  S().cancel()
  S().viewHere()
  useCyberspace.setState({ scaleExp: 3 })
})
afterEach(async () => {
  await on?.unmount()
  on = null
  useNudge.setState({ open: false })
  useShards.setState({ pending: null })
  useBuilder.setState({ active: false, quiet: false })
  useScan.getState().exit()
  S().clearFocus()
  vi.unstubAllGlobals()
})

const ICON: Record<MoveName, 'svg' | string> = { away: 'svg', toward: 'svg', up: '▲', down: '▼', left: '◀', right: '▶' }
const CODES: Record<string, string> = { '←': 'ArrowLeft', '→': 'ArrowRight' }

/** How the cursor moved, on screen, in cells: the one of the six moves it is. */
async function moved(act: () => void): Promise<MoveName | null> {
  const from = { ...S().cursor }
  act()
  await settled(3)
  const to = { ...S().cursor }
  useCyberspace.setState({ cursor: from })
  await settled(3)
  const axes = S().screenAxes ?? S().axes()
  const cell = 1n << BigInt(S().scaleExp)
  return (['away', 'toward', 'up', 'down', 'left', 'right'] as const).find((name) => {
    const d = moveDirection(axes, name)
    return (['x', 'y', 'z'] as const).every((a) => to[a] - from[a] === (a === d.axis ? BigInt(d.dir) * cell : 0n))
  }) ?? null
}

/** Each of the pad's six: its letter, with its icon, its tap and its key checked to be its own move. */
async function readPad(): Promise<Record<string, string>> {
  const letters: Record<string, string> = {}
  for (const cell of Object.keys(ICON) as MoveName[]) {
    const button = (): Host => on!.all().find((h) => wears(h, `touchpad__key--${cell}`))!
    const letter = printed(button(), 'touchpad__keyhint')
    letters[cell] = letter
    const face = button().children[0] as Host
    expect(face.type === 'svg' ? 'svg' : textOf(face), `${cell}'s icon`).toBe(ICON[cell])
    expect(await moved(() => tapHost(button())), `a tap on ${cell}`).toBe(cell)
    const code = CODES[letter] ?? `Key${letter}`
    expect(await moved(() => { w.key(code); w.key(code, { type: 'keyup' }) }), `${letter}, printed on ${cell}`).toBe(cell)
    if (letter !== '←' && letter !== '→') expect(String(button().props.title), `${cell}'s title`).toContain(`(${letter})`)
  }
  return letters
}

function Keys(): null { useKeyboard(); return null }

describe('NUDGE\'s pad in VIEW: the letter, the icon, the tap and the key are one move', () => {
  const WANT = { up: 'W', down: 'S', away: 'R', toward: 'F', left: '←', right: '→' }

  it('W up, S down, R into the screen, F out of it, each on the arrow that shows it', async () => {
    on = await mount(createElement('div', null, createElement(TouchControls), createElement(Keys)))
    useNudge.setState({ open: true })
    await settled()
    expect(await readPad()).toEqual(WANT)
    // A and D go with the arrow keys printed on left and right; C is down too.
    expect(await moved(() => { w.key('KeyA'); w.key('KeyA', { type: 'keyup' }) })).toBe('left')
    expect(await moved(() => { w.key('KeyD'); w.key('KeyD', { type: 'keyup' }) })).toBe('right')
    expect(await moved(() => { w.key('KeyC'); w.key('KeyC', { type: 'keyup' }) })).toBe('down')
  })

  it('SCAN\'s visor on VIEW changes none of it', async () => {
    on = await mount(createElement('div', null, createElement(TouchControls), createElement(Keys)))
    useScan.getState().enter()
    useNudge.setState({ open: true })
    await settled()
    expect(useScan.getState().active).toBe(true)
    expect(await readPad()).toEqual(WANT)
  })
})

describe('the placing cards\' pad in VIEW keeps its keys', () => {
  it('W and S into the screen and out of it, R and F up and down (owner, 2026-12-18), the pad and the keys together', async () => {
    on = await mount(createElement('div', null, createElement(PlaceNudgePad, { inView: true }), createElement(Keys)))
    useBuilder.setState({ active: true, quiet: true })
    useShards.setState({ pending: { type: 'message', text: 'hi' } as never })
    useNudge.setState({ open: true })
    await settled()
    expect(await readPad()).toEqual({ up: 'R', down: 'F', away: 'W', toward: 'S', left: '←', right: '→' })
  })
})
