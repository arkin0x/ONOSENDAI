/**
 * holdLook.test.ts - a finger holding SURVEY, SMASH (LAUNCH), JUMP or DOWN
 * drags to look until it lifts (terrain/holdLook.ts; owner, 2026-12-17):
 * the drag turns the view past a small dead zone, by the scene's own look
 * (lib/walkLook.ts); the hold ends on the lift or a pointercancel, never on
 * sliding off; the lift's click presses nothing else; two fingers never turn
 * the view twice; a mouse is left as it was.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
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

import { HOLD_LOOK_CLICK_MS, HOLD_LOOK_DEAD_PX, forgetHoldLooks, holdLook, holdLookHeld, holdLooks, type HoldLookWindow } from '../holdLook'
import { LOOK_FINGER_KEEP_MS, clearWalkLook, takeWalkLook, walkLookByPointer, walkLookPointerDone } from '../../lib/walkLook'
import { useCyberspace } from '../../store/useCyberspace'

/** Everything the look has pending, spent at once: the turn asked, in CSS pixels. */
function turned(): [number, number] {
  const sum: [number, number] = [0, 0]
  for (let i = 0; i < 5000; i++) {
    const [x, y] = takeWalkLook(1)
    if (x === 0 && y === 0) break
    sum[0] += x
    sum[1] += y
  }
  return sum
}

/** A window of its own, so the test sends the finger's events: listeners by type, as the DOM keeps them. */
function fakeWindow(): HoldLookWindow & { send: (type: string, props: Record<string, unknown>) => { defaultPrevented: boolean } } {
  const listeners = new Map<string, Set<(e: Event) => void>>()
  return {
    addEventListener: (type, fn) => { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type)!.add(fn) },
    removeEventListener: (type, fn) => { listeners.get(type)?.delete(fn) },
    send: (type, props) => {
      const e = { type, defaultPrevented: false, preventDefault() { e.defaultPrevented = true }, stopPropagation() {}, stopImmediatePropagation() {}, ...props }
      const now = listeners.get(type)
      // A listener removed by one before it is not called, as in the DOM.
      for (const fn of [...(now ?? [])]) if (now?.has(fn)) fn(e as unknown as Event)
      return e
    },
  }
}

const touch = (id: number, x: number, y: number) => ({ pointerId: id, pointerType: 'touch', clientX: x, clientY: y })
const button = () => ({ setPointerCapture: vi.fn(), contains: (n: unknown) => n === inside })
const inside = { name: 'inside the button' }

let clock = 0
const now = (): number => clock

beforeEach(() => {
  clock = 1000
  clearWalkLook()
  useCyberspace.setState({ walking: true })
})
afterEach(() => {
  forgetHoldLooks()
  clearWalkLook()
  useCyberspace.setState({ walking: false })
  vi.useRealTimers()
})

describe('holding a button and dragging turns the view', () => {
  it('the finger is captured, and past the dead zone each move turns the view by what it moved, as the scene drag does', () => {
    const win = fakeWindow()
    const el = button()
    const up = vi.fn()
    expect(holdLook(touch(1, 100, 500), el, { up }, win, now)).toBe(true)
    expect(el.setPointerCapture).toHaveBeenCalledWith(1)
    expect(holdLookHeld(1)).toBe(true)
    win.send('pointermove', touch(1, 100 + HOLD_LOOK_DEAD_PX, 500))
    win.send('pointermove', touch(1, 140, 480))
    win.send('pointermove', touch(1, 190, 470))
    const [dx, dy] = turned()
    expect(dx).toBeCloseTo(190 - (100 + HOLD_LOOK_DEAD_PX), 6)
    expect(dy).toBeCloseTo(-30, 6)
    expect(up).not.toHaveBeenCalled()
  })

  it('turns nothing outside WALK, where no rig spends it', () => {
    useCyberspace.setState({ walking: false })
    const win = fakeWindow()
    holdLook(touch(1, 0, 0), button(), { up: () => {} }, win, now)
    win.send('pointermove', touch(1, 20, 0))
    win.send('pointermove', touch(1, 80, 0))
    expect(turned()).toEqual([0, 0])
  })

  it('in SURVEY and DEVELOP\'s column (level), the drag turns left and right only', () => {
    const win = fakeWindow()
    holdLook(touch(1, 0, 100), button(), { up: () => {}, level: (_x, y) => y > 40 }, win, now)
    win.send('pointermove', touch(1, 0, 90))
    win.send('pointermove', touch(1, 10, 50))
    const [dx, dy] = turned()
    expect(dx).toBeCloseTo(10, 6)
    expect(dy).toBe(0)
    // Out of the column, up and down turn too, from where the finger is: nothing stored up from inside it.
    win.send('pointermove', touch(1, 10, 20))
    expect(turned()[1]).toBeCloseTo(-30, 6)
  })
})

describe('the dead zone', () => {
  it('a finger moving less than HOLD_LOOK_DEAD_PX turns nothing; past it, only what it moves next turns', () => {
    expect(HOLD_LOOK_DEAD_PX).toBeGreaterThanOrEqual(6)
    expect(HOLD_LOOK_DEAD_PX).toBeLessThanOrEqual(8)
    const win = fakeWindow()
    const looked = vi.fn()
    holdLook(touch(1, 200, 200), button(), { up: () => {}, looked }, win, now)
    win.send('pointermove', touch(1, 203, 202))
    win.send('pointermove', touch(1, 196, 197))
    win.send('pointermove', touch(1, 200 + HOLD_LOOK_DEAD_PX - 1, 200))
    expect(turned()).toEqual([0, 0])
    expect(looked).not.toHaveBeenCalled()
    win.send('pointermove', touch(1, 210, 200))
    expect(looked).toHaveBeenCalledTimes(1)
    expect(turned()).toEqual([0, 0])
    win.send('pointermove', touch(1, 215, 200))
    expect(turned()[0]).toBeCloseTo(5, 6)
  })
})

describe('the hold ends only when the finger lifts', () => {
  it('a lift anywhere ends it once and lets the finger go', () => {
    const win = fakeWindow()
    const up = vi.fn()
    const cancel = vi.fn()
    holdLook(touch(1, 0, 0), button(), { up, cancel }, win, now)
    // Far off the button: still held.
    win.send('pointermove', touch(1, 400, -300))
    expect(up).not.toHaveBeenCalled()
    expect(holdLookHeld(1)).toBe(true)
    // Another finger's lift is not this one's.
    win.send('pointerup', touch(2, 400, -300))
    expect(up).not.toHaveBeenCalled()
    win.send('pointerup', touch(1, 400, -300))
    expect(up).toHaveBeenCalledTimes(1)
    expect(cancel).not.toHaveBeenCalled()
    expect(holdLookHeld(1)).toBe(false)
    // Gone: its moves turn nothing, and a second lift ends nothing.
    win.send('pointermove', touch(1, 0, 0))
    win.send('pointerup', touch(1, 0, 0))
    expect(up).toHaveBeenCalledTimes(1)
  })

  it('pointercancel ends the hold (cancel, or up when the button has none)', () => {
    const win = fakeWindow()
    const up = vi.fn()
    const cancel = vi.fn()
    holdLook(touch(1, 0, 0), button(), { up, cancel }, win, now)
    win.send('pointercancel', touch(1, 0, 0))
    expect(cancel).toHaveBeenCalledTimes(1)
    expect(up).not.toHaveBeenCalled()
    expect(holdLookHeld(1)).toBe(false)
    const up2 = vi.fn()
    holdLook(touch(3, 0, 0), button(), { up: up2 }, win, now)
    win.send('pointercancel', touch(3, 0, 0))
    expect(up2).toHaveBeenCalledTimes(1)
  })
})

describe('lifting over another button presses nothing', () => {
  it('the click the lift makes outside the button is swallowed; one on the button, a far one and a late one are not', () => {
    vi.useFakeTimers()
    const win = fakeWindow()
    const el = button()
    holdLook(touch(1, 0, 0), el, { up: () => {} }, win, now)
    win.send('pointerup', touch(1, 300, 300))
    // Another finger's tap elsewhere is its own.
    expect(win.send('click', { clientX: 20, clientY: 20, target: { name: 'other' } }).defaultPrevented).toBe(false)
    // The lift's own click, landing on what the finger was over.
    expect(win.send('click', { clientX: 302, clientY: 299, target: { name: 'other button' } }).defaultPrevented).toBe(true)
    // Once only.
    expect(win.send('click', { clientX: 302, clientY: 299, target: { name: 'other button' } }).defaultPrevented).toBe(false)

    holdLook(touch(2, 0, 0), el, { up: () => {} }, win, now)
    win.send('pointerup', touch(2, 5, 5))
    expect(win.send('click', { clientX: 5, clientY: 5, target: inside }).defaultPrevented).toBe(false)

    holdLook(touch(3, 0, 0), el, { up: () => {} }, win, now)
    win.send('pointerup', touch(3, 50, 50))
    clock += HOLD_LOOK_CLICK_MS + 1
    expect(win.send('click', { clientX: 50, clientY: 50, target: { name: 'other' } }).defaultPrevented).toBe(false)
  })
})

describe('a second finger', () => {
  it('two fingers dragging at once never turn the view twice: the one turning keeps it until it lifts or rests', () => {
    const win = fakeWindow()
    holdLook(touch(1, 0, 0), button(), { up: () => {} }, win, now)
    win.send('pointermove', touch(1, 10, 0))
    // Finger 1 turns; the scene's finger (2) drags at the same time and turns nothing.
    for (let i = 1; i <= 5; i++) {
      clock += 16
      win.send('pointermove', touch(1, 10 + i * 10, 0))
      expect(walkLookByPointer(2, 10, 0, clock)).toBe(false)
    }
    expect(turned()[0]).toBeCloseTo(50, 6)
    // Finger 1 rests: the scene's finger takes the turn over.
    clock += LOOK_FINGER_KEEP_MS
    expect(walkLookByPointer(2, 10, 0, clock)).toBe(true)
    expect(turned()[0]).toBeCloseTo(10, 6)
    // And finger 1 waits its turn now.
    clock += 16
    win.send('pointermove', touch(1, 100, 0))
    expect(turned()[0]).toBe(0)
    // The scene's finger lifts: finger 1 turns again at once, from where it is.
    walkLookPointerDone(2)
    clock += 1
    win.send('pointermove', touch(1, 110, 0))
    expect(turned()[0]).toBeCloseTo(10, 6)
  })

  it('a lift lets the other finger turn at once', () => {
    const win = fakeWindow()
    holdLook(touch(1, 0, 0), button(), { up: () => {} }, win, now)
    win.send('pointermove', touch(1, 10, 0))
    win.send('pointermove', touch(1, 20, 0))
    expect(walkLookByPointer(2, 5, 0, clock)).toBe(false)
    win.send('pointerup', touch(1, 20, 0))
    expect(walkLookByPointer(2, 5, 0, clock)).toBe(true)
  })

  it('each finger holds its own button: one lifting ends its own hold only', () => {
    const win = fakeWindow()
    const a = vi.fn()
    const b = vi.fn()
    holdLook(touch(1, 0, 0), button(), { up: a }, win, now)
    holdLook(touch(2, 50, 0), button(), { up: b }, win, now)
    win.send('pointerup', touch(2, 50, 0))
    expect(b).toHaveBeenCalledTimes(1)
    expect(a).not.toHaveBeenCalled()
    expect(holdLookHeld(1)).toBe(true)
  })
})

describe('a mouse is unchanged', () => {
  it('a mouse press is never followed: no capture, no look, no listeners', () => {
    const win = fakeWindow()
    const el = button()
    const up = vi.fn()
    expect(holdLooks({ pointerType: 'mouse' })).toBe(false)
    expect(holdLooks({ pointerType: 'touch' })).toBe(true)
    expect(holdLook({ pointerId: 1, pointerType: 'mouse', clientX: 0, clientY: 0 }, el, { up }, win, now)).toBe(false)
    expect(el.setPointerCapture).not.toHaveBeenCalled()
    expect(holdLookHeld(1)).toBe(false)
    win.send('pointermove', { pointerId: 1, pointerType: 'mouse', clientX: 300, clientY: 0 })
    win.send('pointerup', { pointerId: 1, pointerType: 'mouse', clientX: 300, clientY: 0 })
    expect(turned()).toEqual([0, 0])
    expect(up).not.toHaveBeenCalled()
  })

  it('the mouse dragging the scene alone turns as it always did', () => {
    expect(walkLookByPointer(1, 30, -4, clock)).toBe(true)
    clock += 500
    expect(walkLookByPointer(1, 20, 0, clock)).toBe(true)
    const [dx, dy] = turned()
    expect(dx).toBeCloseTo(50, 6)
    expect(dy).toBeCloseTo(-4, 6)
  })
})
