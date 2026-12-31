/**
 * nudgeGapsRecall.test.tsx - the owner's two asks of 2026-12-27: "i hate that sometimes I touch BETWEEN the nudge pad
 * buttons. also, when my cursor is not on my avatar, pressing recall should return my cursor to my avatar, not exit
 * cursor mode back to 3rd person".
 *
 * NUDGE's pad: a press in a gap between keys, on a key's cut corner or at the pad's corners lands on the nearest key
 * (hud/padGap.ts), which shows it pressed until the lift and does what its own press does. RECALL in VIEW: with the
 * cursor off your avatar it comes home and VIEW stays; with it on your avatar, back behind you as before.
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
  ...(await import('../../test/offlineRelay')).offlineRelay,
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

import { mount, settled, type Host, type Mounted } from '../../test/elementRoot'
import { keyWindow, wears, type KeyWindow } from '../../test/keyWindow'
import { TouchControls } from '../TouchControls'
import { PlaceNudgePad } from '../PlaceNudge'
import { PAD_PRESSED, boxDistance, nearestBox, pressNearestKey, type KeyBox } from '../padGap'
import { useKeyboard } from '../../hooks/useKeyboard'
import { useCyberspace } from '../../store/useCyberspace'
import { useBuilder } from '../../store/useBuilder'
import { useShards } from '../../store/useShards'
import { useScan } from '../../store/useScan'
import { useRegion } from '../../store/useRegion'
import { useNudge } from '../../store/nudge'
import { following } from '../../store/followView'
import { useTerrain } from '../../store/useTerrain'
import { currentPadMode } from '../../store/padMode'
import { useNewcomer } from '../../newcomer/useNewcomer'
import { placeSpawn } from '../../store/fixtures/placeSpawn'
import { moveDirection, type MoveName } from '../../lib/moves'

const S = () => useCyberspace.getState()

/** The pad as styles.css lays it out behind NUDGE: three 44px columns, four rows, 4px gaps. */
const KEY = 44
const GAP = 4
const AREAS = [
  ['pin', 'earth', 'cube'],
  ['away', 'up', 'toward'],
  ['left', 'down', 'right'],
  ['zoomout', 'hub', 'zoomin'],
] as const
type Area = (typeof AREAS)[number][number]
function boxOf(area: Area): KeyBox {
  const row = AREAS.findIndex((r) => (r as readonly string[]).includes(area))
  const col = (AREAS[row] as readonly string[]).indexOf(area)
  const left = col * (KEY + GAP)
  const top = row * (KEY + GAP)
  return { left, top, right: left + KEY, bottom: top + KEY }
}
const PAD_W = 3 * KEY + 2 * GAP
const PAD_H = 4 * KEY + 3 * GAP

/** Taps on the pad and the key each must land on: in the gaps, on the cut corners, at the pad's corners, at centres. */
const TAPS: Array<[string, number, number, Area]> = [
  ['away\'s centre', 22, 70, 'away'],
  ['up\'s centre', 70, 70, 'up'],
  ['the gap between away and up, nearer away', 45, 70, 'away'],
  ['the gap between away and up, nearer up', 47, 70, 'up'],
  ['the gap between up and down, nearer up', 70, 93, 'up'],
  ['the gap between up and down, nearer down', 70, 95, 'down'],
  ['the gap between down and right, nearer right', 95, 118, 'right'],
  ['the gap between left and down, nearer left', 45, 118, 'left'],
  ['where four gaps meet, toward up', 93, 93, 'up'],
  ['where four gaps meet, toward NEAR', 95, 93, 'toward'],
  ['where four gaps meet, toward down', 93, 95, 'down'],
  ['where four gaps meet, toward right', 95, 95, 'right'],
  ['up\'s cut top left corner', 49, 49, 'up'],
  ['down\'s cut bottom right corner', 91, 139, 'down'],
  ['the pad\'s left edge at the gap between FAR and left', 0, 93.5, 'away'],
  ['the pad\'s right edge at the gap between NEAR and right', PAD_W, 94.5, 'right'],
  ['the pad\'s top left corner', 0, 0, 'pin'],
  ['the pad\'s bottom right corner', PAD_W, PAD_H, 'zoomin'],
  ['the gap between the region picker and FAR', 22, 45, 'pin'],
  ['the gap between the cube and NEAR', 118, 47, 'toward'],
  ['the gap between down and the 2^x', 70, 141, 'down'],
  ['the gap between + and the 2^x, nearer +', 45, 166, 'zoomout'],
]

describe('the nearest key', () => {
  const areas = AREAS.flat()
  const boxes = areas.map(boxOf)
  it('is the key under the point, and the nearest one from a gap, a cut corner or the pad\'s edge', () => {
    for (const [where, x, y, want] of TAPS) expect(areas[nearestBox(x, y, boxes)], where).toBe(want)
  })
  it('is 0 away inside a key and on its edge, and none with no keys', () => {
    expect(boxDistance(10, 10, boxOf('pin'))).toBe(0)
    expect(boxDistance(44, 44, boxOf('pin'))).toBe(0)
    expect(boxDistance(47, 47, boxOf('pin'))).toBeCloseTo(Math.hypot(3, 3))
    expect(nearestBox(5, 5, [])).toBe(-1)
  })
  it('leaves no point of the pad unclaimed', () => {
    for (let x = 0; x <= PAD_W; x += 1) for (let y = 0; y <= PAD_H; y += 1) {
      const i = nearestBox(x, y, boxes)
      // Never further than half a gap across, or half a diagonal where four gaps meet.
      expect(boxDistance(x, y, boxes[i])).toBeLessThanOrEqual(Math.hypot(GAP / 2, GAP / 2) + 1e-9)
    }
  })
})

describe('only a key on screen takes a press from the gap', () => {
  /** Two keys side by side, 4px apart; `left` hidden one way or another. */
  function twoKeys(hide: (el: Record<string, unknown>) => void): { pad: Record<string, unknown>; got: string[] } {
    const got: string[] = []
    const key = (name: string, b: KeyBox): Record<string, unknown> => ({
      tagName: 'BUTTON', disabled: false, name,
      getAttribute: () => null,
      getBoundingClientRect: () => b,
      classList: { add: () => {}, remove: () => {} },
      setPointerCapture: () => {}, hasPointerCapture: () => true,
      dispatchEvent: (e: Event) => { got.push(`${name} ${e.type}`); return true },
    })
    const left = key('left', { left: 0, top: 0, right: 44, bottom: 44 })
    const right = key('right', { left: 48, top: 0, right: 92, bottom: 44 })
    hide(left)
    const pad = { children: [left, right], contains: (x: unknown) => x === left || x === right }
    return { pad, got }
  }
  const press = (pad: Record<string, unknown>, x: number): void => pressNearestKey({ currentTarget: pad, target: pad, clientX: x, clientY: 22, pointerId: 3, pointerType: 'touch', isPrimary: true, preventDefault: () => {}, stopPropagation: () => {} } as never)
  afterEach(() => { vi.unstubAllGlobals() })

  it('passes over a key hidden in its place, folded to nothing, unseen or not to be pressed', () => {
    vi.stubGlobal('window', { addEventListener: () => {}, removeEventListener: () => {} })
    const ways: Array<[string, (el: Record<string, unknown>) => void]> = [
      ['aria-hidden', (el) => { el.getAttribute = (n: string) => (n === 'aria-hidden' ? 'true' : null) }],
      ['no size', (el) => { el.getBoundingClientRect = () => ({ left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }) }],
      ['visibility hidden', (el) => { el.hiddenStyle = { visibility: 'hidden' } }],
      ['pointer-events none', (el) => { el.hiddenStyle = { pointerEvents: 'none' } }],
      ['opacity 0', (el) => { el.hiddenStyle = { opacity: '0' } }],
    ]
    for (const [how, hide] of ways) {
      vi.stubGlobal('getComputedStyle', (el: Record<string, unknown>) => ({ visibility: 'visible', pointerEvents: 'auto', display: 'block', opacity: '1', ...(el.hiddenStyle as object | undefined) }))
      const { pad, got } = twoKeys(hide)
      press(pad, 45)
      expect(got, how).toEqual(['right pointerdown'])
    }
  })

  it('shown, the nearer key takes it', () => {
    vi.stubGlobal('window', { addEventListener: () => {}, removeEventListener: () => {} })
    const { pad, got } = twoKeys(() => {})
    press(pad, 45)
    expect(got).toEqual(['left pointerdown'])
  })
})

// ---- The pad mounted, pressed in its gaps as a finger presses it ----

type Listener = (e: unknown) => void
let w: KeyWindow
let lifts: Map<string, Set<Listener>>
let on: Mounted | null = null

/** The window the lift is heard on: the key window, with pointer events it can fire. */
function pointerWindow(): void {
  w = keyWindow()
  lifts = new Map()
  const win = w.window
  const add = win.addEventListener as (t: string, f: Listener, o?: unknown) => void
  const remove = win.removeEventListener as (t: string, f: Listener, o?: unknown) => void
  win.addEventListener = (t: string, f: Listener, o?: unknown) => { if (t.startsWith('pointer')) { if (!lifts.has(t)) lifts.set(t, new Set()); lifts.get(t)!.add(f) } else add(t, f, o) }
  win.removeEventListener = (t: string, f: Listener, o?: unknown) => { if (t.startsWith('pointer')) lifts.get(t)?.delete(f); else remove(t, f, o) }
  vi.stubGlobal('window', win)
  vi.stubGlobal('document', w.document)
}
function lift(type: 'pointerup' | 'pointercancel' = 'pointerup', pointerId = 7): void {
  for (const f of [...(lifts.get(type) ?? [])]) f({ type, pointerId, pointerType: 'touch', clientX: 0, clientY: 0 })
}

const AREA_OF: Record<string, Area> = {
  'touchpad__key--region': 'pin', 'touchpad__key--earth': 'earth', 'touchpad__key--cube': 'cube',
  'touchpad__key--away': 'away', 'touchpad__key--up': 'up', 'touchpad__key--toward': 'toward',
  'touchpad__key--left': 'left', 'touchpad__key--down': 'down', 'touchpad__key--right': 'right',
  'touchpad__key--zoomout': 'zoomout', touchpad__hub: 'hub', 'touchpad__key--zoomin': 'zoomin',
}
const areaOf = (h: Host): Area | undefined => Object.entries(AREA_OF).find(([cls]) => wears(h, cls))?.[1]

interface FakeKey { area: Area; host: Host; el: Record<string, unknown>; classes: Set<string>; got: string[] }

/** The mounted pad as the page would hold it: each key at its place in the grid, its press and lift its own handlers'. */
function padOnPage(pad: Host): { el: Record<string, unknown>; keys: FakeKey[] } {
  const keys: FakeKey[] = []
  for (const c of pad.children) {
    if (typeof c === 'string' || c.type !== 'button') continue
    const area = areaOf(c)
    if (!area) continue
    const classes = new Set<string>()
    const got: string[] = []
    const el: Record<string, unknown> = {
      tagName: 'BUTTON',
      get disabled() { return !!c.props.disabled },
      getAttribute: (n: string) => (c.props[n] === undefined ? null : String(c.props[n])),
      getBoundingClientRect: () => boxOf(area),
      classList: { add: (k: string) => classes.add(k), remove: (k: string) => classes.delete(k), contains: (k: string) => classes.has(k) },
      setPointerCapture: () => { throw new Error('no capture here') },
      hasPointerCapture: () => false,
      closest: () => el,
      dispatchEvent: (ev: Event & { pointerId: number; clientX: number; clientY: number }) => {
        got.push(ev.type)
        const handler = { pointerdown: 'onPointerDown', pointerup: 'onPointerUp', pointercancel: 'onPointerCancel' }[ev.type]
        const react = { type: ev.type, pointerId: ev.pointerId, pointerType: 'touch', clientX: ev.clientX, clientY: ev.clientY, button: 0, detail: 1, nativeEvent: ev, currentTarget: el, target: el, preventDefault: () => {}, stopPropagation: () => {} }
        ;(c.props[handler ?? ''] as ((e: unknown) => void) | undefined)?.(react)
        return true
      },
    }
    keys.push({ area, host: c, el, classes, got })
  }
  const el = { children: keys.map((k) => k.el), contains: (x: unknown) => keys.some((k) => k.el === x) }
  return { el, keys }
}

/** A finger landing on the pad itself (a gap, a cut corner): the pad's own onPointerDown, as React hands it. */
function pressPad(pad: Host, page: { el: Record<string, unknown> }, x: number, y: number, target: unknown = page.el): { prevented: boolean } {
  const out = { prevented: false }
  const e = { type: 'pointerdown', pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y, button: 0, currentTarget: page.el, target, preventDefault: () => { out.prevented = true }, stopPropagation: () => {} }
  ;(pad.props.onPointerDown as (e: unknown) => void)(e)
  return out
}

/** How the cursor moved, on screen, in cells: the one of the six moves it is. */
function movedBy(from: { x: bigint; y: bigint; z: bigint }): MoveName | null {
  const to = S().cursor
  const axes = S().screenAxes ?? S().axes()
  const cell = 1n << BigInt(S().scaleExp)
  return (['away', 'toward', 'up', 'down', 'left', 'right'] as const).find((name) => {
    const d = moveDirection(axes, name)
    return (['x', 'y', 'z'] as const).every((a) => to[a] - from[a] === (a === d.axis ? BigInt(d.dir) * cell : 0n))
  }) ?? null
}

function Keys(): null { useKeyboard(); return null }

async function inView(): Promise<void> {
  if (useTerrain.getState().active) await useTerrain.getState().exit()
  pointerWindow()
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
}

afterEach(async () => {
  await on?.unmount()
  on = null
  useNudge.setState({ open: false })
  useRegion.getState().exit()
  useShards.setState({ pending: null })
  useBuilder.setState({ active: false, quiet: false })
  useScan.getState().exit()
  S().clearFocus()
  vi.unstubAllGlobals()
})

describe('NUDGE\'s pad: a press between its keys lands on the nearest one', () => {
  beforeEach(async () => {
    await inView()
    useNudge.setState({ open: true })
    on = await mount(createElement('div', null, createElement(TouchControls), createElement(Keys)))
  })
  const pad = (): Host => on!.all().find((h) => h.type === 'div' && wears(h, 'touchpad--nudge'))!

  it('the pad answers a press of its own, and only behind NUDGE: never WALK\'s pad', async () => {
    expect(pad().props.onPointerDown).toBe(pressNearestKey)
    await useTerrain.getState().enter()
    await settled()
    const walkPad = on!.all().find((h) => h.type === 'div' && wears(h, 'touchpad'))
    expect(S().walking).toBe(true)
    expect(walkPad?.props.onPointerDown).toBeUndefined()
    await useTerrain.getState().exit()
  })

  it('steps the cursor the way of the key nearest the press, in every gap, cut corner and corner of the six', async () => {
    for (const [where, x, y, want] of TAPS) {
      if (!['away', 'up', 'toward', 'left', 'down', 'right'].includes(want)) continue
      const page = padOnPage(pad())
      const from = { ...S().cursor }
      expect(pressPad(pad(), page, x, y).prevented, where).toBe(true)
      expect(movedBy(from), where).toBe(want)
      // Pressed on the chosen key, and on it alone, until the finger lifts.
      expect(page.keys.filter((k) => k.classes.has(PAD_PRESSED)).map((k) => k.area), where).toEqual([want])
      lift()
      expect(page.keys.some((k) => k.classes.has(PAD_PRESSED)), where).toBe(false)
      expect(page.keys.find((k) => k.area === want)!.got, where).toEqual(['pointerdown', 'pointerup'])
      useCyberspace.setState({ cursor: from })
      await settled(2)
    }
  })

  it('zooms from the gap by + and resets by the 2^x, as their own presses do', async () => {
    let page = padOnPage(pad())
    pressPad(pad(), page, 45, 166)
    lift()
    expect(S().scaleExp).toBe(4)
    await settled(2)
    page = padOnPage(pad())
    pressPad(pad(), page, 70, PAD_H)
    lift()
    expect(S().scaleExp).toBe(0)
  })

  it('a held press repeats as a held key does, and the lift stops it', async () => {
    const page = padOnPage(pad())
    const from = { ...S().cursor }
    pressPad(pad(), page, 93, 70)
    await new Promise((r) => setTimeout(r, 650))
    lift()
    const held = S().cursor.x !== from.x || S().cursor.y !== from.y || S().cursor.z !== from.z
    expect(held).toBe(true)
    const at = { ...S().cursor }
    await new Promise((r) => setTimeout(r, 300))
    expect(S().cursor).toEqual(at)
  })

  it('a cancelled press lets go too', () => {
    const page = padOnPage(pad())
    pressPad(pad(), page, 47, 70)
    lift('pointercancel')
    expect(page.keys.some((k) => k.classes.has(PAD_PRESSED))).toBe(false)
    expect(page.keys.find((k) => k.area === 'up')!.got).toEqual(['pointerdown', 'pointercancel'])
  })

  it('the nearest key disabled, the press does nothing, as a press on it would', async () => {
    useCyberspace.setState({ scaleExp: 0 })
    await settled(2)
    const page = padOnPage(pad())
    const before = { ...S().cursor }
    expect(pressPad(pad(), page, PAD_W, PAD_H).prevented).toBe(true)
    expect(page.keys.some((k) => k.classes.has(PAD_PRESSED))).toBe(false)
    expect(page.keys.every((k) => k.got.length === 0)).toBe(true)
    expect(S().scaleExp).toBe(0)
    expect(S().cursor).toEqual(before)
  })

  it('a press that is a key\'s own is left to the key', () => {
    const page = padOnPage(pad())
    const up = page.keys.find((k) => k.area === 'up')!
    const before = { ...S().cursor }
    expect(pressPad(pad(), page, 70, 70, up.el).prevented).toBe(false)
    expect(up.got).toEqual([])
    expect(S().cursor).toEqual(before)
  })
})

describe('the placing cards\' NUDGE pad: the same', () => {
  it('answers a press between its keys with the nearest key\'s step', async () => {
    await inView()
    useNudge.setState({ open: true })
    on = await mount(createElement(PlaceNudgePad, { inView: true }))
    const pad = on.all().find((h) => h.type === 'div' && wears(h, 'touchpad--place'))!
    expect(pad.props.onPointerDown).toBe(pressNearestKey)
    const page = padOnPage(pad)
    const from = { ...S().cursor }
    pressPad(pad, page, 45, 118)
    lift()
    expect(movedBy(from)).toBe('left')
  })
})

describe('RECALL in VIEW (owner, 2026-12-27)', () => {
  const CELL = 8n
  beforeEach(async () => {
    await inView()
    on = await mount(createElement('div', null, createElement(TouchControls), createElement(Keys)))
  })
  const recallButton = (): Host => on!.all().find((h) => h.type === 'button' && wears(h, 'touchops__recall'))!
  const press = (h: Host): void => (h.props.onPointerDown as (e: unknown) => void)({ preventDefault: () => {}, stopPropagation: () => {}, pointerId: 1 })
  const home = (): boolean => S().cursor.x === S().position.x && S().cursor.y === S().position.y && S().cursor.z === S().position.z

  it('with the cursor off your avatar brings it home and stays in VIEW; on your avatar, back to third person', async () => {
    useCyberspace.setState({ cursor: { ...S().position, x: S().position.x + CELL } })
    await settled()
    expect(home()).toBe(false)
    expect(recallButton(), 'RECALL in VIEW\'s slot').toBeTruthy()
    expect(String(recallButton().props.title)).toContain('still in VIEW')
    expect(String(recallButton().props.title)).not.toContain('behind you')
    press(recallButton())
    await settled()
    expect(home()).toBe(true)
    expect(S().viewing()).toBe(true)
    expect(currentPadMode()).toBe('view')
    expect(following()).toBe(false)
    // The button keeps its name: RECALL still, in its place; its title says what the next press does.
    expect(recallButton()).toBeTruthy()
    expect(String(recallButton().props.title)).toContain('behind you')
    press(recallButton())
    await settled()
    expect(following()).toBe(true)
    expect(S().viewing()).toBe(false)
  })

  it('X keeps the same rule: home first, VIEW staying; then behind you', async () => {
    useCyberspace.setState({ cursor: { ...S().position, x: S().position.x + CELL } })
    await settled()
    w.key('KeyX')
    expect(home()).toBe(true)
    expect(S().viewing()).toBe(true)
    expect(following()).toBe(false)
    w.key('KeyX')
    expect(following()).toBe(true)
  })

  for (const code of ['KeyV', 'Tab']) {
    it(`${code}, which presses RECALL in its slot, keeps it too`, async () => {
      useCyberspace.setState({ cursor: { ...S().position, x: S().position.x + CELL } })
      await settled()
      w.key(code)
      expect(home()).toBe(true)
      expect(currentPadMode()).toBe('view')
      expect(following()).toBe(false)
      w.key(code)
      expect(following()).toBe(true)
    })
  }
})
