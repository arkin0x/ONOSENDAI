/**
 * pressGuard.test.ts: a click goes only to what was pressed (hooks/usePressGuard.ts).
 *
 * The owner's reset (2026-11-29), with the controls pad open: a FADE stepper
 * acts on the lift, the bar's layout moves, and the phone's click, hit-tested
 * after the lift, lands on whatever is under the finger then (AUTO, SEAL IN
 * ROOM, the scene). Measured in a real phone-sized browser
 * (scripts/audio-panel-probe.mjs TEXT=1.35): pointerdown and pointerup on the
 * stepper's +, the click on the row beside it.
 */
import { describe, expect, it, vi } from 'vitest'
import { installPressGuard } from '../usePressGuard'

const BAR = { name: 'bar' }
/** An element: inside the bar or not, and the control it sits in (itself for a button), if any. */
function el(name: string, inBar: boolean, control: 'self' | object | null = null): Element {
  const me: Record<string, unknown> = { name }
  me.closest = (sel: string) => {
    if (sel === '.deploybar') return inBar ? BAR : null
    if (sel.includes('button')) return control === 'self' ? me : control
    return null
  }
  return me as unknown as Element
}

type Fn = (e: Event) => void
class FakeWin {
  ls: { type: string; fn: Fn; capture: boolean }[] = []
  addEventListener(type: string, fn: Fn, opts?: boolean | AddEventListenerOptions): void { this.ls.push({ type, fn, capture: typeof opts === 'object' ? !!opts.capture : !!opts }) }
  removeEventListener(type: string, fn: Fn, opts?: boolean | EventListenerOptions): void {
    const capture = typeof opts === 'object' ? !!opts.capture : !!opts
    this.ls = this.ls.filter((l) => !(l.type === type && l.fn === fn && l.capture === capture))
  }
  /** Capture listeners first, then whoever is below (the button's onClick, the scene): false when the click was stopped before them. */
  dispatch(type: string, target: object, detail = 1): { stopped: boolean; prevented: boolean } {
    const e = new Event(type, { cancelable: true })
    let stopped = false
    Object.defineProperties(e, { target: { value: target }, detail: { value: detail } })
    e.stopImmediatePropagation = () => { stopped = true }
    for (const l of this.ls.filter((l) => l.type === type && l.capture)) { l.fn(e); if (stopped) break }
    return { stopped, prevented: e.defaultPrevented }
  }
}

function setup() {
  const win = new FakeWin()
  let clock = 0
  const off = installPressGuard(win as unknown as EventTarget, (x) => (x.closest('.deploybar') as Element | null), () => clock)
  const tap = (down: Element, click: Element, opts: { gapMs?: number; detail?: number } = {}) => {
    win.dispatch('pointerdown', down)
    clock += opts.gapMs ?? 90
    return win.dispatch('click', click, opts.detail ?? 1)
  }
  return { win, off, tap, tick: (ms: number) => { clock += ms } }
}

describe('a click goes only to what was pressed', () => {
  const plus = el('+', true, 'self')
  const auto = el('AUTO', true, 'self')
  const sealInRoom = el('SEAL IN ROOM', true, 'self')
  const roomName = el('room name', true, sealInRoom)
  const row = el('row', true)
  const scene = el('canvas', false)

  it('a tap on a stepper whose click lands on it again goes through', () => {
    const { tap } = setup()
    expect(tap(plus, plus).stopped).toBe(false)
  })

  it('the owner’s reset: the stepper moved under the finger and the click came down on AUTO, SEAL IN ROOM or the scene; each is stopped', () => {
    const { tap } = setup()
    for (const landed of [auto, sealInRoom, roomName, scene, row]) {
      const r = tap(plus, landed)
      expect(r.stopped).toBe(true)
      expect(r.prevented).toBe(true)
    }
  })

  it('a click on a part of the control pressed (its label inside it) is that control', () => {
    const { tap } = setup()
    expect(tap(roomName, sealInRoom).stopped).toBe(false)
    expect(tap(sealInRoom, roomName).stopped).toBe(false)
  })

  it('presses that begin outside the bar are none of its business', () => {
    const { tap } = setup()
    expect(tap(scene, auto).stopped).toBe(false)
    expect(tap(scene, scene).stopped).toBe(false)
  })

  it('one click per press: a label’s own follow-up click on its field goes through', () => {
    const { win, tap } = setup()
    const label = el('label', true, 'self')
    const field = el('switch', true, 'self')
    expect(tap(label, label).stopped).toBe(false)
    expect(win.dispatch('click', field).stopped).toBe(false)
  })

  it('a keyboard’s click (no press, detail 0) and a click long after its press are left alone', () => {
    const { win, tap } = setup()
    expect(win.dispatch('click', auto, 0).stopped).toBe(false)
    expect(tap(plus, auto, { detail: 0 }).stopped).toBe(false)
    expect(tap(plus, auto, { gapMs: 5000 }).stopped).toBe(false)
  })

  it('a long hold keeps its click: the window runs from the lift, not the press', () => {
    const { win, tick } = setup()
    win.dispatch('pointerdown', plus)
    tick(5000)
    win.dispatch('pointerup', plus)
    tick(90)
    expect(win.dispatch('click', auto).stopped).toBe(true)
  })

  it('uninstalls whole', () => {
    const { win, off } = setup()
    expect(win.ls.length).toBe(3)
    off()
    expect(win.ls.length).toBe(0)
  })

  it('stops the click before any listener below the window’s capture phase', () => {
    const { win, tap } = setup()
    const below = vi.fn()
    win.addEventListener('click', below, { capture: true })
    tap(plus, auto)
    expect(below).not.toHaveBeenCalled()
  })
})
