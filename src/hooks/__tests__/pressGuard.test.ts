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

/**
 * A fresh press (owner, 2026-12-19: "when you let go of place, you end up hitting the gravity well modal confirmation
 * button ... dont allow a pre-existing down touch to trigger the button without a fresh down touch"). The guard is
 * installed as the card opens; the finger on the hotbar's PLACE went down before that.
 */
describe('a fresh press: a card opened under a finger still down', () => {
  const CARD = { name: 'card' }
  /** An element of the well's card (or not), and its control. */
  function cardEl(name: string, inCard: boolean, control: 'self' | object | null = 'self'): Element {
    const me: Record<string, unknown> = { name }
    me.closest = (sel: string) => {
      if (sel === '.wellplace') return inCard ? CARD : null
      if (sel.includes('button')) return control === 'self' ? me : control
      return null
    }
    return me as unknown as Element
  }
  const confirm = cardEl('PLACE (card)', true)
  const twoX = cardEl('2X', true)
  const label = cardEl('label', true)
  const field = cardEl('switch', true)
  const toolPlace = cardEl('PLACE (tools)', false)
  const scene = cardEl('canvas', false, null)

  function open() {
    const win = new FakeWin()
    let clock = 0
    const off = installPressGuard(win as unknown as EventTarget, (x) => (x.closest('.wellplace') as Element | null), () => clock, { fresh: true })
    return { win, off, tick: (ms: number) => { clock += ms } }
  }

  it('the press that opened the card began before it: its lift (pointerup) and its click on the card\'s PLACE do nothing', () => {
    // The finger went down on the tools' PLACE before the card opened: no guard yet to see it.
    const { win, tick } = open()
    tick(80)
    // Its lift: pointerup is never stopped (the card's buttons act on the click; holds elsewhere follow the lift).
    expect(win.dispatch('pointerup', toolPlace).stopped).toBe(false)
    const r = win.dispatch('click', confirm)
    expect(r.stopped).toBe(true)
    expect(r.prevented).toBe(true)
  })

  it('the same for a choice: the lift never picks 2X', () => {
    const { win } = open()
    expect(win.dispatch('click', twoX).stopped).toBe(true)
  })

  it('a press seen beginning outside the card (PLACE pressed again with the card up) never clicks inside it', () => {
    const { win } = open()
    win.dispatch('pointerdown', toolPlace)
    win.dispatch('pointerup', toolPlace)
    expect(win.dispatch('click', confirm).stopped).toBe(true)
  })

  it('a fresh press on the card\'s PLACE (pointerdown, pointerup, click) goes through', () => {
    const { win, tick } = open()
    tick(400)
    win.dispatch('pointerdown', confirm)
    tick(90)
    win.dispatch('pointerup', confirm)
    expect(win.dispatch('click', confirm).stopped).toBe(false)
  })

  it('a fresh press that slides off to another control is stopped there, as ever', () => {
    const { win } = open()
    win.dispatch('pointerdown', twoX)
    expect(win.dispatch('click', confirm).stopped).toBe(true)
  })

  it('one press, one click: a second click with no press of its own is stopped', () => {
    const { win, tick } = open()
    win.dispatch('pointerdown', confirm)
    expect(win.dispatch('click', confirm).stopped).toBe(false)
    tick(300)
    expect(win.dispatch('click', confirm).stopped).toBe(true)
  })

  it('the keyboard: Enter or Space on a focused button (a click with detail 0) still presses it', () => {
    const { win } = open()
    expect(win.dispatch('click', confirm, 0).stopped).toBe(false)
    expect(win.dispatch('click', twoX, 0).stopped).toBe(false)
  })

  it('a label\'s own click on its field, sent at once after a click let through, goes through', () => {
    const { win, tick } = open()
    win.dispatch('pointerdown', label)
    expect(win.dispatch('click', label).stopped).toBe(false)
    expect(win.dispatch('click', field).stopped).toBe(false)
    tick(500)
    expect(win.dispatch('click', field).stopped).toBe(true)
  })

  it('clicks outside the card are none of its business', () => {
    const { win } = open()
    expect(win.dispatch('click', scene).stopped).toBe(false)
    expect(win.dispatch('click', toolPlace).stopped).toBe(false)
  })

  it('the guard without fresh keeps its old way: a click inside with no press of its own goes through', () => {
    const win = new FakeWin()
    installPressGuard(win as unknown as EventTarget, (x) => (x.closest('.wellplace') as Element | null), () => 0)
    expect(win.dispatch('click', confirm).stopped).toBe(false)
  })

  it('uninstalls whole', () => {
    const { win, off } = open()
    expect(win.ls.length).toBe(3)
    off()
    expect(win.ls.length).toBe(0)
  })
})
