/**
 * virtualCursor.test.ts - the yellow triangle standing in for the captured
 * mouse over a card (hooks/virtualCursor.ts; owner, 2026-12-03: "can we keep
 * the mouse captured even when the card opens? How can we still use the
 * mouse on the card?").
 *
 * - it starts at the screen's centre (then where it was left), moves by the
 *   captured mouse's movementX and movementY, and stays on the screen;
 * - hover, presses, clicks, the right button and the wheel reach the
 *   element under its centre, with its coordinates; never the scene;
 * - a press on a text field focuses it, a button keeps no focus;
 * - the wheel scrolls what it is over, unless the page cancels it;
 * - a touch never shows it and passes through untouched;
 * - a drop-down list frees the mouse and opens its picker;
 * - a range input follows a drag; an element that takes the pointer keeps it;
 * - the page's :hover looks are mirrored onto [data-vhover];
 * - the real cursor is the same triangle everywhere in the app (styles.css),
 *   at the same size and hotspot, never on the TV stream;
 * - the centre reticle is the same triangle, its centre on the aim, and hides
 *   while the drawn one shows (owner, 2026-12-10).
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  CURSOR_ART, CURSOR_HOTSPOT, CURSOR_SIZE, HOVER_ATTR, ON_ATTR, RETICLE_CENTRE, armVirtualCursor, mirrorHoverRules, resetVirtualCursorForTests,
  setVirtualCursorFreeMouse, startVirtualCursor, stopVirtualCursor, virtualCursorAt, virtualCursorOn, virtualCursorShown,
} from '../virtualCursor'

/** A made-up event of the browser's kinds: an Event carrying its init's fields. */
class FakeMouseEvent extends Event {
  constructor(type: string, init: Record<string, unknown> = {}) {
    super(type, init as EventInit)
    for (const [k, v] of Object.entries(init)) if (!(k in Event.prototype) && k !== 'bubbles' && k !== 'cancelable' && k !== 'composed') Object.defineProperty(this, k, { value: v })
  }
}

const RECORDED = ['pointerover', 'pointerenter', 'pointerout', 'pointerleave', 'pointermove', 'pointerdown', 'pointerup', 'mouseover', 'mouseenter', 'mouseout', 'mouseleave', 'mousemove', 'mousedown', 'mouseup', 'click', 'dblclick', 'contextmenu', 'wheel', 'input', 'change', 'lostpointercapture']

/** One element of a page with no DOM: its place in the tree, its box, and every event it heard. */
class El extends EventTarget {
  tagName: string
  parentElement: El | null
  attrs = new Map<string, string>()
  style: Record<string, string> = {}
  dataset: Record<string, string> = {}
  heard: Array<Event & Record<string, unknown>> = []
  rect = { left: 0, top: 0, width: 0, height: 0 }
  type = ''
  value = ''
  min = ''
  max = ''
  step = ''
  disabled = false
  isConnected = true
  computed = { overflowX: 'visible', overflowY: 'visible' }
  scrollTop = 0
  scrollLeft = 0
  scrollHeight = 0
  clientHeight = 0
  scrollWidth = 0
  clientWidth = 0
  scrolled: Array<{ left: number; top: number }> = []
  constructor(tag: string, parent: El | null = null) {
    super()
    this.tagName = tag.toUpperCase()
    this.parentElement = parent
    for (const t of RECORDED) this.addEventListener(t, (e) => { this.heard.push(e as Event & Record<string, unknown>) })
  }
  types(): string[] { return this.heard.map((e) => e.type) }
  setAttribute(k: string, v: string): void { this.attrs.set(k, v) }
  removeAttribute(k: string): void { this.attrs.delete(k) }
  getAttribute(k: string): string | null { return this.attrs.get(k) ?? null }
  hasAttribute(k: string): boolean { return this.attrs.has(k) }
  contains(o: El | null): boolean { for (let n = o; n; n = n.parentElement) if (n === this) return true; return false }
  matches(sel: string): boolean {
    return sel.split(',').map((s) => s.trim()).some((one) => {
      const m = /^([a-z]*)(?:\[([a-z-]+)(?:="([^"]*)")?\])?$/.exec(one)
      if (!m) return false
      const [, tag, attr, val] = m
      if (tag && this.tagName !== tag.toUpperCase()) return false
      if (!attr) return true
      const have = attr === 'type' ? this.type : this.getAttribute(attr)
      return val === undefined ? have !== null : have === val
    })
  }
  closest(sel: string): El | null { for (let n: El | null = this; n; n = n.parentElement) if (n.matches(sel)) return n; return null }
  focus(): void { page.activeElement = this }
  blur(): void { if (page.activeElement === this) page.activeElement = null }
  getBoundingClientRect(): { left: number; top: number; width: number; height: number } { return this.rect }
  scrollBy(o: { left: number; top: number }): void { this.scrolled.push(o) }
  appendChild(c: El): void { c.parentElement = this }
  get isContentEditable(): boolean { return this.getAttribute('contenteditable') === 'true' }
}

const root = new El('html')
const body = new El('body', root)
/** The scene's canvas fills the screen behind the card. */
const scene = Object.assign(new El('canvas', body), { dataset: { scene: 'main' } })
/** The card: a box from (400, 200) to (880, 600) with a button, a field and a scrolling list. */
const card = new El('div', body)
const button = new El('button', card)
const label = new El('span', button)
const field = Object.assign(new El('input', card), { type: 'text' })
const list = new El('div', card)
const row = new El('div', list)
const select = new El('select', card)
const slider = Object.assign(new El('input', card), { type: 'range', min: '0', max: '10', step: '1', value: '0', rect: { left: 400, top: 560, width: 100, height: 20 } })
/** What lies where: the card's parts by box, the scene everywhere else. */
const layout: Array<[El, number, number, number, number]> = [
  [label, 410, 210, 450, 230],
  [button, 400, 200, 500, 240],
  [field, 400, 260, 600, 290],
  [row, 400, 300, 880, 340],
  [list, 400, 300, 880, 500],
  [select, 400, 520, 500, 550],
  [slider, 400, 560, 500, 580],
  [card, 400, 200, 880, 600],
]
const at = (x: number, y: number): El => layout.find(([, l, t, r, b]) => x >= l && x < r && y >= t && y < b)?.[0] ?? scene

const page = {
  activeElement: null as El | null,
  documentElement: root,
  body,
  styleSheets: [] as unknown[],
  elementFromPoint: (x: number, y: number): El => at(x, y),
  createElement: (tag: string): El => new El(tag),
  exitPointerLock: vi.fn(),
  /** The captured mouse's events all target the scene's canvas, the element holding the capture. */
  pointerLockElement: scene as El | null,
}

let win: EventTarget
const all = [root, body, scene, card, button, label, field, list, row, select, slider]

beforeEach(() => {
  for (const el of all) { el.heard.length = 0; el.attrs.clear() }
  page.activeElement = null
  page.pointerLockElement = scene
  win = new EventTarget()
  vi.stubGlobal('document', page)
  vi.stubGlobal('window', Object.assign(win, { innerWidth: 1280, innerHeight: 800, screenX: 0, screenY: 0 }))
  vi.stubGlobal('MouseEvent', FakeMouseEvent)
  vi.stubGlobal('PointerEvent', FakeMouseEvent)
  vi.stubGlobal('WheelEvent', FakeMouseEvent)
  vi.stubGlobal('getComputedStyle', (el: El) => el.computed)
  resetVirtualCursorForTests()
  armVirtualCursor(win as unknown as Window)
})
afterEach(() => {
  resetVirtualCursorForTests()
  vi.unstubAllGlobals()
})

/** An event the window hears, aimed at `target` (as a browser sets it). */
const fire = (type: string, target: El, init: Record<string, unknown> = {}): Event => {
  const e = new FakeMouseEvent(type, { bubbles: true, cancelable: true, pointerType: type.startsWith('pointer') ? 'mouse' : undefined, pointerId: 1, button: 0, buttons: 0, ...init })
  Object.defineProperty(e, 'target', { value: target })
  win.dispatchEvent(e)
  return e
}
/** The captured mouse's real event, as the browser sends it to the window: aimed at the element holding the capture. */
const real = (type: string, init: Record<string, unknown> = {}): Event => fire(type, scene, init)
/** A click no mouse made (Enter or Space on a focused button, Enter submitting a form, a.click() from code): aimed at that element, detail 0. */
const keyClick = (target: El): Event => fire('click', target, { detail: 0, pointerType: '' })
const moveBy = (dx: number, dy: number): void => { real('pointermove', { movementX: dx, movementY: dy }); real('mousemove', { movementX: dx, movementY: dy }) }
/** Point the triangle at (px, py) from where it is. */
const moveTo = (px: number, py: number): void => { const { x, y } = virtualCursorAt(); moveBy(px - x, py - y) }
const clickHere = (button = 0): void => {
  real('pointerdown', { button, buttons: 1 })
  real('mousedown', { button, buttons: 1, detail: 1 })
  real('pointerup', { button })
  real('mouseup', { button, detail: 1 })
  real(button === 0 ? 'click' : 'auxclick', { button, detail: 1 })
}
const drawn = (): El => body as unknown as El

describe('where it is', () => {
  it('starts over the centre reticle exactly (its centre, where it clicks, on the reticle\'s), moves by movementX/Y, stays on the screen, and comes back where it was left', () => {
    startVirtualCursor()
    expect(virtualCursorOn()).toBe(true)
    expect(virtualCursorShown()).toBe(true)
    // The reticle's centre on the screen's middle (640, 400), and the triangle clicks with that same centre.
    expect(virtualCursorAt()).toEqual({ x: 640, y: 400 })
    moveBy(15, -7)
    expect(virtualCursorAt()).toEqual({ x: 655, y: 393 })
    moveBy(-5000, 5000)
    expect(virtualCursorAt()).toEqual({ x: 0, y: 799 })
    moveBy(9000, -9000)
    expect(virtualCursorAt()).toEqual({ x: 1279, y: 0 })
    moveTo(700, 300)
    stopVirtualCursor()
    expect(virtualCursorOn()).toBe(false)
    startVirtualCursor()
    expect(virtualCursorAt()).toEqual({ x: 700, y: 300 })
  })

  it('is one element moved by a transform, its centre on the spot, hidden when off', () => {
    let made: El | null = null
    page.createElement = (tag: string) => (made = new El(tag))
    startVirtualCursor()
    moveTo(500, 300)
    expect(made).not.toBeNull()
    const node = made as unknown as El & { className: string }
    expect(node.className).toBe('vcursor')
    expect(node.parentElement).toBe(drawn())
    expect(node.style.display).toBe('block')
    expect(node.style.transform).toBe(`translate3d(${500 - CURSOR_HOTSPOT.x}px, ${300 - CURSOR_HOTSPOT.y}px, 0)`)
    stopVirtualCursor()
    expect(node.style.display).toBe('none')
    page.createElement = (tag: string) => new El(tag)
  })

  it('marks the page\'s root while on, so the centre reticle (the same triangle) hides and there are never two', () => {
    expect(root.hasAttribute(ON_ATTR)).toBe(false)
    startVirtualCursor()
    expect(root.hasAttribute(ON_ATTR)).toBe(true)
    // A touch hides the drawn triangle but the card is still up: the reticle stays hidden.
    real('pointermove', { pointerType: 'touch', movementX: 0, movementY: 0 })
    expect(virtualCursorShown()).toBe(false)
    expect(root.hasAttribute(ON_ATTR)).toBe(true)
    stopVirtualCursor()
    expect(root.hasAttribute(ON_ATTR)).toBe(false)
  })
})

describe('what it points at', () => {
  it('hover: over and enter on what it reaches, out and leave on what it left, with its coordinates, and the hover mark along the chain', () => {
    startVirtualCursor()
    moveTo(420, 220)
    expect(label.types()).toEqual(expect.arrayContaining(['pointerover', 'pointerenter', 'mouseover', 'mouseenter', 'pointermove', 'mousemove']))
    expect(button.types()).toContain('pointerenter')
    expect(card.types()).toContain('mouseenter')
    const over = label.heard.find((e) => e.type === 'mouseover')!
    expect([over.clientX, over.clientY]).toEqual([420, 220])
    for (const el of [label, button, card, body, root]) expect(el.hasAttribute(HOVER_ATTR)).toBe(true)
    expect(field.hasAttribute(HOVER_ATTR)).toBe(false)
    moveTo(450, 270)
    expect(label.types()).toEqual(expect.arrayContaining(['pointerout', 'pointerleave', 'mouseout', 'mouseleave']))
    expect(button.types()).toContain('mouseleave')
    expect(card.types()).not.toContain('mouseleave')
    expect(label.hasAttribute(HOVER_ATTR)).toBe(false)
    expect(button.hasAttribute(HOVER_ATTR)).toBe(false)
    expect(field.hasAttribute(HOVER_ATTR)).toBe(true)
    // Off, nothing keeps the mark, and what was hovered is left.
    stopVirtualCursor()
    expect(field.hasAttribute(HOVER_ATTR)).toBe(false)
    expect(field.types()).toContain('mouseleave')
  })

  it('a click reaches the element under its centre, with its coordinates, in the browser\'s order', () => {
    startVirtualCursor()
    moveTo(420, 220)
    label.heard.length = 0
    clickHere()
    expect(label.types()).toEqual(['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'])
    const click = label.heard.at(-1)!
    expect([click.clientX, click.clientY, click.button, click.detail, click.pointerType]).toEqual([420, 220, 0, 1, undefined])
    expect(label.heard[0].pointerType).toBe('mouse')
    expect(label.heard[0].bubbles).toBe(true)
  })

  it('a press and a lift on different parts click their nearest shared element; a double click follows the click', () => {
    startVirtualCursor()
    moveTo(420, 220)
    real('pointerdown', { buttons: 1 })
    real('mousedown', { buttons: 1 })
    moveTo(490, 235)
    real('pointerup')
    real('mouseup')
    real('click', { detail: 1 })
    expect(label.types()).not.toContain('click')
    expect(button.types()).toContain('click')
    real('dblclick', { detail: 2 })
    expect(button.types()).toContain('dblclick')
  })

  it('a cancelled pointerdown sends no mouse events, as a browser does; the click still comes', () => {
    startVirtualCursor()
    moveTo(420, 220)
    const cancel = (e: Event): void => e.preventDefault()
    label.addEventListener('pointerdown', cancel)
    label.heard.length = 0
    clickHere()
    expect(label.types()).toEqual(['pointerdown', 'pointerup', 'click'])
    label.removeEventListener('pointerdown', cancel)
  })

  it('the right button: its press and the context menu go to the element under it', () => {
    startVirtualCursor()
    moveTo(450, 320)
    real('pointerdown', { button: 2, buttons: 2 })
    real('mousedown', { button: 2, buttons: 2 })
    real('contextmenu', { button: 2 })
    expect(row.types()).toEqual(expect.arrayContaining(['pointerdown', 'mousedown', 'contextmenu']))
  })

  it('never the scene: over open scene its events go to the page\'s root (a click outside a panel still closes it), and the scene hears none', () => {
    startVirtualCursor()
    moveTo(100, 100)
    clickHere()
    real('wheel', { deltaY: 100 })
    expect(scene.heard).toEqual([])
    expect(root.types()).toEqual(expect.arrayContaining(['pointerdown', 'mousedown', 'click', 'wheel']))
  })

  it('the real event is stopped: nothing after it on the window hears a captured mouse while it shows; off, everything does', () => {
    const later = vi.fn()
    win.addEventListener('pointerdown', later, true)
    win.addEventListener('click', later, true)
    startVirtualCursor()
    clickHere()
    expect(later).not.toHaveBeenCalled()
    stopVirtualCursor()
    clickHere()
    expect(later).toHaveBeenCalledTimes(2)
  })
})

describe('clicks no mouse made pass untouched while it shows (review of #1089)', () => {
  /** What a listener after the triangle's on the window hears, and whether it was cancelled. */
  const after = (): Array<{ target: unknown; prevented: boolean }> => {
    const heard: Array<{ target: unknown; prevented: boolean }> = []
    win.addEventListener('click', (e) => { heard.push({ target: e.target, prevented: e.defaultPrevented }) })
    return heard
  }

  it('Enter or Space on a focused button: its own click goes on, not stopped, not cancelled, and nothing is sent to the last press', () => {
    startVirtualCursor()
    moveTo(450, 220)
    clickHere()
    expect(button.types().filter((t) => t === 'click')).toHaveLength(1)
    const heard = after()
    const close = new El('button', card)
    keyClick(close)
    expect(heard).toEqual([{ target: close, prevented: false }])
    expect(button.types().filter((t) => t === 'click')).toHaveLength(1)
  })

  it('Enter submitting a form: the click on its submit button goes on', () => {
    startVirtualCursor()
    const form = new El('form', card)
    const submit = Object.assign(new El('button', form), { type: 'submit' })
    const heard = after()
    keyClick(submit)
    expect(heard).toEqual([{ target: submit, prevented: false }])
  })

  it('a.click() from a promise (a download after an await) goes on', async () => {
    startVirtualCursor()
    moveTo(450, 220)
    clickHere()
    const link = new El('a', body)
    const heard = after()
    await Promise.resolve()
    keyClick(link)
    expect(heard).toEqual([{ target: link, prevented: false }])
    expect(button.types().filter((t) => t === 'click')).toHaveLength(1)
  })

  it('Tab then Enter after a triangle click fires the focused button, never the one clicked before', () => {
    startVirtualCursor()
    moveTo(450, 220)
    clickHere()
    const next = new El('button', card)
    const heard = after()
    keyClick(next)
    keyClick(next)
    expect(heard.map((h) => h.target)).toEqual([next, next])
    expect(button.types().filter((t) => t === 'click')).toHaveLength(1)
    // A stray real click with no press of its own sends nothing: the last press was spent by its click.
    real('click', { detail: 1 })
    expect(button.types().filter((t) => t === 'click')).toHaveLength(1)
  })
})

describe('focus', () => {
  it('a press on a text field focuses it; a press elsewhere takes the focus off it; a button keeps no focus', () => {
    startVirtualCursor()
    moveTo(450, 270)
    clickHere()
    expect(page.activeElement).toBe(field)
    moveTo(450, 320)
    clickHere()
    expect(page.activeElement).toBeNull()
    moveTo(420, 220)
    clickHere()
    expect(page.activeElement).toBeNull()
  })
})

describe('the wheel', () => {
  it('goes to the element under it and scrolls the box that can scroll that way', () => {
    Object.assign(list, { computed: { overflowX: 'hidden', overflowY: 'auto' }, scrollHeight: 1000, clientHeight: 200, scrollTop: 0 })
    startVirtualCursor()
    moveTo(450, 320)
    real('wheel', { deltaY: 120, deltaMode: 0 })
    expect(row.types()).toContain('wheel')
    expect((row.heard.find((e) => e.type === 'wheel') as unknown as { deltaY: number }).deltaY).toBe(120)
    expect(list.scrolled).toEqual([{ left: 0, top: 120 }])
    // Lines are 16 pixels; at the top, up does nothing.
    real('wheel', { deltaY: -3, deltaMode: 1 })
    expect(list.scrolled).toHaveLength(1)
    real('wheel', { deltaY: 3, deltaMode: 1 })
    expect(list.scrolled.at(-1)).toEqual({ left: 0, top: 48 })
  })

  it('a page that takes the wheel itself (cancels it) is left to it', () => {
    Object.assign(list, { computed: { overflowX: 'hidden', overflowY: 'auto' }, scrollHeight: 1000, clientHeight: 200, scrollTop: 0, scrolled: [] })
    const own = (e: Event): void => e.preventDefault()
    row.addEventListener('wheel', own)
    startVirtualCursor()
    moveTo(450, 320)
    real('wheel', { deltaY: 120 })
    expect(list.scrolled).toEqual([])
    row.removeEventListener('wheel', own)
  })

  it('the real wheel is cancelled, so the page behind never scrolls or zooms; off, the wheel is not even heard (no scroll waits on it)', () => {
    expect(real('wheel', { deltaY: 50 }).defaultPrevented).toBe(false)
    startVirtualCursor()
    expect(real('wheel', { deltaY: 50 }).defaultPrevented).toBe(true)
    stopVirtualCursor()
    expect(real('wheel', { deltaY: 50 }).defaultPrevented).toBe(false)
  })
})

describe('touch (owner, 2026-12-03: "make sure the cursor doesnt show up unnecessarily on mobile touches")', () => {
  it('a touch never shows it: hidden at once, and the touch goes on untouched to whatever listens', () => {
    const later = vi.fn()
    win.addEventListener('pointerdown', later, true)
    startVirtualCursor()
    moveTo(420, 220)
    expect(virtualCursorShown()).toBe(true)
    real('pointerdown', { pointerType: 'touch', pointerId: 7 })
    real('mousedown', {})
    expect(virtualCursorShown()).toBe(false)
    expect(later).toHaveBeenCalledTimes(1)
    expect(label.types()).not.toContain('pointerdown')
    expect(label.hasAttribute(HOVER_ATTR)).toBe(false)
    // The mouse moving again shows it.
    moveBy(1, 0)
    expect(virtualCursorShown()).toBe(true)
  })

  it('last used by a finger, it starts hidden', () => {
    real('pointerdown', { pointerType: 'touch', pointerId: 3 })
    startVirtualCursor()
    expect(virtualCursorOn()).toBe(true)
    expect(virtualCursorShown()).toBe(false)
  })
})

describe('controls a made-up press cannot work', () => {
  it('a drop-down list frees the mouse and opens its picker', () => {
    const free = vi.fn()
    setVirtualCursorFreeMouse(free)
    const showPicker = vi.fn()
    Object.assign(select, { showPicker })
    startVirtualCursor()
    moveTo(450, 530)
    real('pointerdown', { buttons: 1 })
    expect(free).toHaveBeenCalledTimes(1)
    expect(showPicker).toHaveBeenCalledTimes(1)
    expect(virtualCursorOn()).toBe(false)
    // The rest of that press lands on the scene's canvas once the mouse is free: stopped, so nothing in the scene answers it.
    const later = vi.fn()
    win.addEventListener('click', later, true)
    win.addEventListener('pointerdown', later, true)
    real('mousedown', { buttons: 1 })
    real('pointermove', { movementX: 2, movementY: 0, buttons: 1 })
    real('pointerup')
    real('mouseup')
    real('click', { detail: 1 })
    expect(later).not.toHaveBeenCalled()
    // The next press is the page's own again.
    real('pointerdown', { buttons: 1 })
    expect(later).toHaveBeenCalledTimes(1)
  })

  it('a picker\'s press never eats a later key\'s click, nor any click after a moment, when no click of its own came', () => {
    setVirtualCursorFreeMouse(vi.fn())
    Object.assign(select, { showPicker: vi.fn() })
    startVirtualCursor()
    moveTo(450, 530)
    real('pointerdown', { buttons: 1 })
    real('pointerup')
    const heard: unknown[] = []
    win.addEventListener('click', (e) => { heard.push(e.target) })
    // No click came (the lift was off the list): Enter on a focused button.
    keyClick(button)
    expect(heard).toEqual([button])
    // Past the moment, even a mouse's click is the page's.
    const t0 = performance.now()
    const spy = vi.spyOn(performance, 'now').mockReturnValue(t0 + 5000)
    try {
      fire('click', card, { detail: 1 })
      expect(heard).toEqual([button, card])
    } finally { spy.mockRestore() }
  })

  it('a range input follows a press and a drag, as a person\'s input, and says change on the lift', () => {
    startVirtualCursor()
    moveTo(430, 570)
    real('pointerdown', { buttons: 1 })
    expect(slider.value).toBe('3')
    real('pointermove', { movementX: 50, movementY: 0, buttons: 1 })
    expect(slider.value).toBe('8')
    real('pointerup')
    expect(slider.types().filter((t) => t === 'input')).toHaveLength(2)
    expect(slider.types()).toContain('change')
    moveTo(410, 570)
    expect(slider.value).toBe('8')
  })

  it('an element that takes the pointer (a drag) keeps hearing its moves and its lift wherever the triangle goes', () => {
    vi.stubGlobal('Element', class {})
    const P = (globalThis as unknown as { Element: { prototype: Element } }).Element.prototype
    const realSet = vi.fn()
    P.setPointerCapture = realSet
    startVirtualCursor()
    moveTo(420, 220)
    const take = (e: Event): void => { P.setPointerCapture.call(label as unknown as Element, (e as PointerEvent).pointerId) }
    label.addEventListener('pointerdown', take)
    real('pointerdown', { buttons: 1 })
    expect(realSet).not.toHaveBeenCalled()
    expect(P.hasPointerCapture.call(label as unknown as Element, 1)).toBe(true)
    label.heard.length = 0
    moveTo(700, 450)
    expect(label.types()).toContain('pointermove')
    expect(list.types()).not.toContain('pointermove')
    real('pointerup')
    expect(label.types()).toEqual(expect.arrayContaining(['pointerup', 'lostpointercapture']))
    label.removeEventListener('pointerdown', take)
    // Off, the browser's own capture is back.
    stopVirtualCursor()
    expect(P.setPointerCapture).toBe(realSet)
  })
})

describe('the page\'s :hover looks', () => {
  it('each :hover rule gets a [data-vhover] twin right after it, inside media rules too, once per sheet', () => {
    const rules: Array<Record<string, unknown>> = []
    const group = (list: Array<Record<string, unknown>>) => ({
      cssRules: list,
      insertRule: (text: string, i: number) => { list.splice(i, 0, { cssText: text }); return i },
    })
    const media = { ...group([{ selectorText: '.b:hover .c', style: { cssText: 'opacity: 1;' } }]) }
    rules.push({ selectorText: '.a:hover', style: { cssText: 'color: red;' } }, { selectorText: '.plain', style: { cssText: 'color: blue;' } }, media)
    const sheet = group(rules)
    mirrorHoverRules([sheet as unknown as CSSStyleSheet])
    expect(rules.map((r) => r.selectorText ?? r.cssText ?? 'media')).toEqual(['.a:hover', `.a[${HOVER_ATTR}]{color: red;}`, '.plain', 'media'])
    expect((media.cssRules as Array<Record<string, unknown>>)[1].cssText).toBe(`.b[${HOVER_ATTR}] .c{opacity: 1;}`)
    mirrorHoverRules([sheet as unknown as CSSStyleSheet])
    expect(rules).toHaveLength(4)
  })

  it('a sheet still loading (its rules not readable yet) is tried again; another origin\'s is left for good', () => {
    const list: Array<Record<string, unknown>> = [{ selectorText: '.a:hover', style: { cssText: 'color: red;' } }]
    let ready = false
    const loading = {
      get cssRules() { if (!ready) throw Object.assign(new Error('loading'), { name: 'InvalidAccessError' }); return list },
      insertRule: (text: string, i: number) => { list.splice(i, 0, { cssText: text }); return i },
    }
    let asked = 0
    const foreign = { get cssRules(): never { asked++; throw Object.assign(new Error('cross origin'), { name: 'SecurityError' }) }, insertRule: () => 0 }
    const sheets = [loading, foreign] as unknown as CSSStyleSheet[]
    mirrorHoverRules(sheets)
    expect(list).toHaveLength(1)
    ready = true
    mirrorHoverRules(sheets)
    expect(list.map((r) => r.selectorText ?? r.cssText)).toEqual(['.a:hover', `.a[${HOVER_ATTR}]{color: red;}`])
    expect(asked).toBe(1)
  })
})

describe('the real cursor (owner, 2026-12-03: "keep it the yellow arrow always")', () => {
  const css = readFileSync(resolve(__dirname, '../../styles.css'), 'utf8')
  it('is the triangle everywhere in the app, over buttons, links and fields too, for a mouse only, at the drawn one\'s hotspot', () => {
    const block = /@media \(hover: hover\) and \(pointer: fine\) \{\s*html,\s*html \*,\s*html \*::before,\s*html \*::after \{([^}]*)\}/.exec(css)
    expect(block).not.toBeNull()
    const rules = block![1]
    const spot = `${CURSOR_HOTSPOT.x} ${CURSOR_HOTSPOT.y}`
    expect(rules).toContain(`cursor: url('${CURSOR_ART[0]}') ${spot}, auto !important;`)
    expect(rules).toContain(`cursor: image-set(url('${CURSOR_ART[0]}') 1x, url('${CURSOR_ART[1]}') 2x, url('${CURSOR_ART[2]}') 4x) ${spot}, auto !important;`)
    expect(rules).toContain('-webkit-image-set(')
    // The drawn one: the same picture at the same size.
    // The handoff's triangle as the mouse is captured or freed (hooks/cursorHandoff.ts) is drawn by the same rule.
    const drawnRule = /\.vcursor,\s*\.cursor-ghost \{([^}]*)\}/.exec(css)![1]
    expect(drawnRule).toContain(`width: ${CURSOR_SIZE}px;`)
    expect(drawnRule).toContain(`height: ${CURSOR_SIZE}px;`)
    expect(drawnRule).toContain(`image-set(url('${CURSOR_ART[0]}') 1x, url('${CURSOR_ART[1]}') 2x, url('${CURSOR_ART[2]}') 4x)`)
    expect(drawnRule).toContain('pointer-events: none;')
  })

  it('its art is there at 1x, 2x and 4x of its size', () => {
    CURSOR_ART.forEach((path, i) => {
      const png = readFileSync(resolve(__dirname, '../../../public', `.${path}`))
      expect(png.readUInt32BE(16)).toBe(CURSOR_SIZE * 2 ** i)
      expect(png.readUInt32BE(20)).toBe(CURSOR_SIZE * 2 ** i)
    })
  })

  it('is none for the handoff as the mouse is freed (hooks/cursorHandoff.ts), over the triangle rule (more specific, also important)', () => {
    expect(css).toContain(':root[data-cursor-handoff],\n  :root[data-cursor-handoff] *,\n  :root[data-cursor-handoff] *::before,\n  :root[data-cursor-handoff] *::after {\n    cursor: none !important;')
  })

  it('the TV stream\'s no-pointer rule still wins (more specific, also important), over ::before and ::after too', () => {
    expect(css).toContain('html.tv-broadcast,\nhtml.tv-broadcast *,\nhtml.tv-broadcast *::before,\nhtml.tv-broadcast *::after { cursor: none !important; }')
  })
})

describe('the centre reticle (owner, 2026-12-10: "replace the + reticle with it"; 2026-12-11: "a color inversion of what is behind it", "boost contrast regardless of the underlying color")', () => {
  const css = readFileSync(resolve(__dirname, '../../styles.css'), 'utf8')
  const box = /\n\.terrain-crosshair,\n\.terrain-crosshair-ring \{([^}]*)\}/.exec(css)?.[1] ?? ''
  // The blend, by default: the box itself.
  const blendRule = /\n\.terrain-crosshair \{([^}]*)\}/.exec(css)?.[1] ?? ''
  // The threshold, under the engine's class (lib/reticleEngine.ts): the box made bare, then its two layers.
  const T = ':root\\.reticle-threshold \\.terrain-crosshair'
  const bare = new RegExp(`\\n${T} \\{([^}]*)\\}`).exec(css)?.[1] ?? ''
  const layers = new RegExp(`\\n${T}::before,\\n${T}::after \\{([^}]*)\\}`).exec(css)?.[1] ?? ''
  // Each layer's own rule (after the rule for both).
  const halo = new RegExp(`\\}\\n${T}::before \\{([^}]*)\\}`).exec(css)?.[1] ?? ''
  const fill = new RegExp(`\\}\\n${T}::after \\{([^}]*)\\}`).exec(css)?.[1] ?? ''
  it('without the engine\'s class (WebKit, and anything unproven), the blend that shipped first: the art as a mask on white, by difference', () => {
    expect(blendRule).toContain('background: #fff;')
    expect(blendRule).toContain(`-webkit-mask: url('${CURSOR_ART[0]}') 0 0 / ${CURSOR_SIZE}px ${CURSOR_SIZE}px no-repeat;`)
    expect(blendRule).toContain(`mask: url('${CURSOR_ART[0]}') 0 0 / ${CURSOR_SIZE}px ${CURSOR_SIZE}px no-repeat;`)
    expect(blendRule).toContain(`-webkit-mask-image: -webkit-image-set(url('${CURSOR_ART[0]}') 1x, url('${CURSOR_ART[1]}') 2x, url('${CURSOR_ART[2]}') 4x);`)
    expect(blendRule).toContain(`mask-image: image-set(url('${CURSOR_ART[0]}') 1x, url('${CURSOR_ART[1]}') 2x, url('${CURSOR_ART[2]}') 4x);`)
    expect(blendRule).toContain('mix-blend-mode: difference;')
    expect(blendRule).toContain(`transform-origin: ${RETICLE_CENTRE.x}px ${RETICLE_CENTRE.y}px;`)
    // No layer of the threshold is drawn without the class: every ::before and ::after rule of it is under the class.
    expect(css).not.toMatch(/\n\.terrain-crosshair::(before|after)/)
    // Its handoff moves the box; the threshold's moves the layers.
    expect(css).toContain(':root:not(.reticle-threshold)[data-reticle-motion="settle-scale"] .terrain-crosshair,\n:root.reticle-threshold[data-reticle-motion="settle-scale"] .terrain-crosshair::before,')
  })

  it('with the engine\'s class (Blink), the cursor\'s triangle at its size: the scene behind it thresholded to pure white or black, over a hairline of the other; no yellow, no blend, no mask', () => {
    expect(bare).toContain('background: none;')
    expect(bare).toContain('mask: none;')
    expect(bare).toContain('-webkit-mask: none;')
    expect(bare).toContain('mix-blend-mode: normal;')
    expect(box).toContain(`width: ${CURSOR_SIZE}px;`)
    expect(box).toContain(`height: ${CURSOR_SIZE}px;`)
    expect(box).toContain('pointer-events: none;')
    // Both layers threshold what is behind them; the triangle inverts it, the hairline under it does not.
    expect(layers).toContain('-webkit-backdrop-filter: grayscale(1) contrast(1000);')
    expect(layers).toContain('backdrop-filter: grayscale(1) contrast(1000);')
    expect(layers).toContain('inset: -2px;')
    expect(fill).toContain('backdrop-filter: grayscale(1) contrast(1000) invert(1);')
    expect(fill).toContain('-webkit-backdrop-filter: grayscale(1) contrast(1000) invert(1);')
    expect(halo).not.toContain('invert')
    // Cut by clip paths, never a mask (not to be trusted with backdrop-filter in Safari); no blend.
    expect(fill).toMatch(/clip-path: path\('M[^']+'\);/)
    expect(halo).toMatch(/clip-path: path\('M[^']+'\);/)
    expect(halo + fill + layers).not.toMatch(/mask|mix-blend-mode/)
    // Where backdrop-filter is not known: white over a black hairline.
    expect(css).toContain('@supports not ((backdrop-filter: grayscale(1)) or (-webkit-backdrop-filter: grayscale(1))) {\n  :root.reticle-threshold .terrain-crosshair::before { background: #000; }\n  :root.reticle-threshold .terrain-crosshair::after { background: #fff; }\n}')
  })

  it('stands its own centre exactly on the screen\'s middle, the aim (owner, 2026-12-11: "exactly centered"), with no transform (the handoff\'s scale is its layers\' own, round that centre)', () => {
    // On a whole pixel, its centre within half a pixel of the aim; a whole-pixel fallback first.
    expect(box).toContain(`left: round(nearest, calc(50% - ${RETICLE_CENTRE.x}px), 1px);`)
    expect(box).toContain(`top: round(nearest, calc(50% - ${RETICLE_CENTRE.y}px), 1px);`)
    expect(box).toContain(`top: calc(50% - ${RETICLE_CENTRE.y}px);`)
    expect(box).not.toContain('transform')
    // The layers' box is 2 px bigger all round, so their origin is the centre 2 px in.
    expect(layers).toContain(`transform-origin: ${RETICLE_CENTRE.x + 2}px ${RETICLE_CENTRE.y + 2}px;`)
    // The mouse cursor clicks with the same centre (owner, 2026-12-11: "the exact center of the triangle").
    expect(CURSOR_HOTSPOT).toEqual(RETICLE_CENTRE)
    expect(Number.isInteger(RETICLE_CENTRE.x) && Number.isInteger(RETICLE_CENTRE.y)).toBe(true)
  })

  it('hides while the drawn triangle stands in for the mouse over a card', () => {
    expect(css).toContain(`:root[${ON_ATTR}] :is(.terrain-crosshair, .terrain-crosshair-ring) { visibility: hidden; }`)
  })

  it('hides while the mouse is free, so the real cursor is the only triangle (hooks/useMouseLock.ts FREE_ATTR), save while it lets go; the tutorial\'s pulse too, unless kept', () => {
    expect(css).toContain(':root[data-mouse-free]:not([data-reticle-motion^="release"]) .terrain-crosshair { visibility: hidden; }')
    // Kept, it never beats the drawn triangle, the bag or the phone's menu.
    expect(css).toContain(':root[data-mouse-free="keep-pulse"]:not([data-vcursor]):not(:has(.terrainview.is-bag)) .terrain-crosshair.demo-pulse:not(.is-covered) { visibility: visible; }')
  })

  it('hides under the open bag, which it is no longer inside (review of #1239)', () => {
    expect(css).toContain('body:has(.terrainview.is-bag) :is(.terrain-crosshair, .terrain-crosshair-ring) { visibility: hidden; }')
  })
})
