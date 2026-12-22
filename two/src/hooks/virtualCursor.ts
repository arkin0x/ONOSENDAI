/**
 * virtualCursor.ts - the yellow triangle drawn as the mouse while the mouse
 * stays captured over a card (owner, 2026-12-03: "can we keep the mouse
 * captured even when the card opens? How can we still use the mouse on the
 * card? Do we need to create a virtual mouse then? ... In the very first
 * onosendai prototype, that triangle was the mouse cursor").
 *
 * TERRAIN and WALK capture the mouse to look (hooks/useMouseLock.ts). A card
 * or panel opening over the scene used to free it, and the browser said "To
 * show your cursor, press Esc" every time it was taken again. Now the capture
 * is kept: the real pointer stays hidden and this module draws the triangle
 * in its place, moved by the captured mouse's movementX and movementY,
 * kept on the screen, starting where it was last left (the screen's centre
 * the first time). Whatever lies under its centre (its hotspot) hears the mouse as if the
 * real pointer were there: moves, hover (over, out, enter, leave, and the
 * page's :hover looks, mirrored on [data-vhover]), presses, clicks, double
 * clicks, the right button, and the wheel, which scrolls what it is over.
 * A press on a text field focuses it. While it shows, the mouse does not
 * turn the view. Esc still frees the real pointer, as browsers require; the
 * card closing hides the triangle and the mouse looks again, with no click,
 * since the capture was never lost.
 *
 * The real cursor is the same triangle everywhere in the app (styles.css,
 * the triangle cursor), at the same size and hotspot, so the two never look
 * different (owner, 2026-12-03: "I dont want the look of the cursor to switch
 * between a normal mouse arrow and the yellow triangle").
 *
 * Never on touch (owner, 2026-12-03: "make sure the cursor doesnt show up
 * unnecessarily on mobile touches"): it only runs while the mouse is captured,
 * which happens only for a fine pointer that can hover, and a touch meanwhile
 * (a touch-screen laptop) hides it and passes through untouched; the next
 * mouse move shows it again.
 *
 * How the real events are taken: a captured mouse's events all land on the
 * scene's canvas. They are heard first, on the window in capture (armed at
 * boot, before anything else listens there), stopped, and sent again, made
 * up, to the element under the triangle. The scene itself never hears them:
 * over open scene they go to the page's root, so a panel that closes on a
 * click outside still closes, and nothing in the scene is mined, placed or
 * opened. A control only a real pointer can work (a drop-down list, a colour
 * or date picker) frees the mouse when pressed and opens its picker.
 *
 * Drawn as one fixed element moved by a transform as the mouse moves: no
 * React render per move, and no animation (reduced motion has nothing to
 * stop).
 */

import { isSceneCanvas } from '../scene/sceneCanvas'
import { endHandoff } from './cursorHandoff'

/** The triangle's size, in CSS pixels, for the real cursor and the drawn one alike (owner, 2026-12-11: "the cursor could be 4px larger"). */
export const CURSOR_SIZE = 20
/**
 * The centre of the triangle's shape, in CSS pixels from its top left: the centre of its three-fold symmetry, where its
 * three corners are equally far, so it reads centred in a circle. The art is framed so it falls on a whole pixel
 * (scripts/cursor-art.mjs). MAIN's centre reticle stands this on the aim (styles.css .terrain-crosshair; owner,
 * 2026-12-11: "i want the new reticle to be exactly centered").
 */
export const RETICLE_CENTRE = { x: 10, y: 8 } as const
/**
 * Where the triangle points and clicks: its centre, the same point as the reticle's (owner, 2026-12-11: "the bottom
 * corner is the hot pixel for clicking instead of the exact center of the triangle"), so capturing or freeing the mouse
 * puts the pointer exactly where the reticle was, and a click lands on what is under the triangle's middle.
 */
export const CURSOR_HOTSPOT = RETICLE_CENTRE
/** The triangle at 1x, 2x and 4x (public/cursor/, drawn by scripts/cursor-art.mjs). */
export const CURSOR_ART = ['/cursor/triangle-20.png', '/cursor/triangle-40.png', '/cursor/triangle-80.png'] as const
/** The attribute that stands for :hover on what is under the triangle (the page's :hover rules are mirrored onto it). */
export const HOVER_ATTR = 'data-vhover'

/** Controls a made-up press cannot open: pressed, they free the mouse and open their picker. */
const REAL_POINTER_ONLY = 'select, input[type="color"], input[type="date"], input[type="datetime-local"], input[type="month"], input[type="week"], input[type="time"]'
/** Inputs a press does not focus for typing. */
const NOT_TYPED = new Set(['button', 'submit', 'reset', 'checkbox', 'radio', 'range', 'color', 'file', 'image', 'hidden'])

/** What the real mouse event carried that the made-up one copies. */
type RealMouse = Partial<Pick<PointerEvent, 'button' | 'buttons' | 'detail' | 'ctrlKey' | 'shiftKey' | 'altKey' | 'metaKey' | 'movementX' | 'movementY' | 'pointerId'>>
type WheelDeltas = Partial<Pick<WheelEvent, 'deltaX' | 'deltaY' | 'deltaZ' | 'deltaMode' | 'ctrlKey' | 'shiftKey' | 'altKey' | 'metaKey'>>
type Listen = (type: string, fn: (e: Event) => void, opts: AddEventListenerOptions) => void
type Win = { addEventListener: Listen; removeEventListener?: Listen }

let on = false
/** Shown: on, and the last pointer was the mouse (a touch hides it until the mouse moves). */
let shown = false
/** Where the triangle points, in client pixels; NaN until it first shows (the screen's centre then). */
let x = NaN
let y = NaN
let node: HTMLElement | null = null
/** What is under the triangle now, as far as the page's hover goes. */
let hovered: Element | null = null
/** The chain of elements wearing the hover attribute (the hovered one and its ancestors). */
let hoverChain: Element[] = []
/** The press under way: where it went down, where it came up, for the click. */
let downAt: Element | null = null
let upAt: Element | null = null
let clickedAt: Element | null = null
/** A made-up pointerdown a page cancelled: its mouse events are not sent, as a browser does. */
let mouseQuiet = false
/** An element that took the made-up pointer (setPointerCapture): moves and the lift go to it. */
let captured: Element | null = null
/** A range input being dragged. */
let sliding: HTMLInputElement | null = null
/** The mouse's pointer id, from its real events. */
let pointerId = 1
/** The last real pointer's kind. */
let lastPointer = 'mouse'
/** The press that freed the mouse for a picker: the rest of it (its lift, its click) lands wherever the freed pointer stands and is stopped there. */
let pickerPress = false
/** Until when (performance.now()) that press's rest is stopped: never a later click, a key's above all. */
let pickerUntil = 0
/** How long a picker's press may take to lift and still have its lift and click stopped, in ms. */
const PICKER_PRESS_MS = 1500
/** True while a made-up event is being sent, so the window's listener lets it through. */
let sending = 0
/** What frees the mouse for a control only a real pointer can work: hooks/useMouseLock.ts freeMouse, lent by each claim (no Esc freed it, so no Esc after it is swallowed). */
let freeMouse: () => void = () => { try { document.exitPointerLock() } catch { /* already free */ } }
/** The windows heard (one in the app). */
const armed: Win[] = []
const OPTS: AddEventListenerOptions = { capture: true, passive: false }
let savedCapture: { set: Element['setPointerCapture']; release: Element['releasePointerCapture']; has: Element['hasPointerCapture'] } | null = null

/** Whether the triangle is standing in for the captured mouse now. */
export function virtualCursorOn(): boolean {
  return on
}

/** Whether the triangle is drawn now (on, and not hidden by a touch). */
export function virtualCursorShown(): boolean {
  return on && shown
}

/** True while a made-up event of the triangle's is being sent: a listener that acts on the captured mouse leaves it alone. */
export function virtualEventSending(): boolean {
  return sending > 0
}

/** Where the triangle points, in client pixels. */
export function virtualCursorAt(): { x: number; y: number } {
  return { x, y }
}

/**
 * Hear the captured mouse first: on `win`, in capture, before anything else
 * listens there (boot.tsx, and again by each claim: once per window).
 * Nothing happens while the triangle is off. The wheel is heard only while
 * it shows: a wheel listener that can cancel makes every scroll wait for the
 * page, so it is not left on.
 */
export function armVirtualCursor(win: Win | null = typeof window !== 'undefined' ? window : null): void {
  if (!win || typeof win.addEventListener !== 'function' || armed.includes(win)) return
  armed.push(win)
  for (const type of ['pointermove', 'mousemove', 'pointerdown', 'mousedown', 'pointerup', 'mouseup', 'pointercancel', 'click', 'dblclick', 'auxclick', 'contextmenu']) {
    win.addEventListener(type, real, OPTS)
  }
  if (on) win.addEventListener('wheel', real, OPTS)
}

function hearWheel(yes: boolean): void {
  for (const win of armed) {
    if (yes) win.addEventListener('wheel', real, OPTS)
    else win.removeEventListener?.('wheel', real, OPTS)
  }
}

/** Show the triangle in place of the captured mouse (hooks/useMouseLock.ts, while a card is open). */
export function startVirtualCursor(): void {
  if (on || typeof document === 'undefined') return
  on = true
  // A handoff's yellow copy under way (hooks/cursorHandoff.ts) goes: this triangle is the one now.
  endHandoff()
  const w = viewport()
  // At first, drawn over the reticle exactly: its centre on the aim.
  x = Number.isFinite(x) ? clamp(x, 0, w.width - 1) : Math.round(w.width / 2 + CURSOR_HOTSPOT.x - RETICLE_CENTRE.x)
  y = Number.isFinite(y) ? clamp(y, 0, w.height - 1) : Math.round(w.height / 2 + CURSOR_HOTSPOT.y - RETICLE_CENTRE.y)
  mirrorHoverRules()
  patchCapture()
  hearWheel(true)
  shown = lastPointer === 'mouse'
  markOn(true)
  draw()
  if (shown) hover(targetAt())
}

/** Hide it: the mouse looks again, or the real pointer is back (Esc). */
export function stopVirtualCursor(): void {
  if (!on) return
  if (sliding) { send('change', sliding); sliding = null }
  hover(null)
  on = false
  shown = false
  downAt = upAt = clickedAt = captured = null
  mouseQuiet = false
  unpatchCapture()
  hearWheel(false)
  markOn(false)
  draw()
}

/** The attribute on the page's root while the triangle stands in for the mouse: the centre reticle (the same triangle) hides for it (styles.css). */
export const ON_ATTR = 'data-vcursor'

/** Mark the page's root while the triangle is on, so the reticle never shows beside it. */
function markOn(yes: boolean): void {
  const root = typeof document !== 'undefined' ? document.documentElement : null
  if (!root || typeof root.setAttribute !== 'function') return
  if (yes) root.setAttribute(ON_ATTR, '')
  else root.removeAttribute(ON_ATTR)
}

/** The one element that draws the triangle, made on first use. */
function cursorNode(): HTMLElement | null {
  if (node?.isConnected) return node
  if (typeof document === 'undefined' || !document.body) return null
  node = document.createElement('div')
  node.className = 'vcursor'
  node.setAttribute('aria-hidden', 'true')
  document.body.appendChild(node)
  return node
}

function draw(): void {
  const el = on && shown ? cursorNode() : node
  if (!el) return
  el.style.display = on && shown ? 'block' : 'none'
  if (on && shown) el.style.transform = `translate3d(${x - CURSOR_HOTSPOT.x}px, ${y - CURSOR_HOTSPOT.y}px, 0)`
}

function viewport(): { width: number; height: number } {
  const w = typeof window !== 'undefined' ? window : null
  return { width: Math.max(1, w?.innerWidth ?? 1), height: Math.max(1, w?.innerHeight ?? 1) }
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v))
}

/** What the triangle points at: the element there, or the page's root over open scene (never the scene itself). */
function targetAt(): Element | null {
  if (typeof document === 'undefined') return null
  const el = typeof document.elementFromPoint === 'function' ? document.elementFromPoint(x, y) : null
  if (!el || isSceneCanvas(el as HTMLElement)) return document.documentElement ?? null
  return el
}

/** A captured mouse's real event, on the window in capture. */
function real(ev: Event): void {
  if (sending > 0) return
  const e = ev as PointerEvent
  if (ev.type.startsWith('pointer')) {
    lastPointer = e.pointerType || 'mouse'
    if (lastPointer === 'mouse' && typeof e.pointerId === 'number') pointerId = e.pointerId
  }
  // The rest of the press that opened a picker (its lift and click, which land wherever the freed pointer stands) is
  // stopped; moves pass. Only a mouse's own lift and click (a key's click and a click from code have detail 0), and
  // only for a moment, so it never eats a later click when none followed.
  if (pickerPress) {
    if (now() > pickerUntil) pickerPress = false
    else if (pickerRest(ev)) {
      if (ev.type === 'click' || ev.type === 'auxclick') pickerPress = false
      ev.stopImmediatePropagation()
      if (ev.cancelable) ev.preventDefault()
      return
    } else if (ev.type === 'pointerdown' && lastPointer === 'mouse') pickerPress = false
  }
  if (!on) return
  // A touch (or a pen) meanwhile: it hides the triangle and goes where it lands, untouched, with the mouse events it makes.
  if (lastPointer !== 'mouse') {
    if (shown) { shown = false; hover(null); draw() }
    return
  }
  // Only the captured mouse's own: while the mouse is captured all its events target the capturing element (the scene's
  // canvas). A key's click (Enter or Space on a focused button, Enter submitting a form, Ctrl+Enter) and a click from
  // code (a.click() after an await) target the page's own elements: they pass untouched, never sent to the last press.
  if (!fromCapturedMouse(ev)) return
  ev.stopImmediatePropagation()
  // A pointerdown is let be, so its mouse events still come; everything else's own effect (focus, the page's wheel) is stopped.
  if (ev.type !== 'pointerdown' && ev.cancelable) ev.preventDefault()
  switch (ev.type) {
    case 'pointermove': return move(e)
    case 'mousemove': if (!mouseQuiet) send('mousemove', captured ?? hovered, mouseInit(e)); return
    case 'pointerdown': return down(e)
    case 'mousedown': return mousedown(e)
    case 'pointerup': return up(e)
    case 'pointercancel': upAt = null; captured = null; return
    case 'mouseup': if (!mouseQuiet) send('mouseup', upAt, mouseInit(e)); return
    case 'click': return clicked('click', e)
    case 'auxclick': return clicked('auxclick', e)
    case 'dblclick': if (clickedAt) send('dblclick', clickedAt, mouseInit(e)); return
    case 'contextmenu': send('contextmenu', downAt ?? hovered, mouseInit(e)); return
    case 'wheel': return wheel(ev as WheelEvent)
  }
}

/** Whether a real event is the captured mouse's: aimed at the element holding the capture. */
function fromCapturedMouse(ev: Event): boolean {
  const lock = typeof document !== 'undefined' ? document.pointerLockElement : null
  return !!lock && ev.target === lock
}

/** Whether a real event is the rest of the press that opened a picker: the mouse's lift, or a click a mouse made. */
function pickerRest(ev: Event): boolean {
  const e = ev as PointerEvent
  switch (ev.type) {
    case 'pointerup': return (e.pointerType || 'mouse') === 'mouse'
    case 'mouseup': return true
    case 'click':
    case 'auxclick': return (e.detail ?? 0) > 0
    default: return false
  }
}

function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now()
}

function move(e: PointerEvent): void {
  const w = viewport()
  x = clamp(x + (e.movementX ?? 0), 0, w.width - 1)
  y = clamp(y + (e.movementY ?? 0), 0, w.height - 1)
  if (!shown) shown = true
  draw()
  // A pointer taken by an element stays over it, as a browser keeps it, until let go.
  hover(captured ?? targetAt())
  send('pointermove', captured ?? hovered, pointerInit(e))
  if (sliding && ((e.buttons ?? 0) & 1)) slide(sliding)
}

function down(e: PointerEvent): void {
  const t = captured ?? targetAt()
  if (t !== hovered) hover(t)
  // A drop-down list or a picker: only a real pointer works it, so the mouse is freed and its picker opened.
  const only = e.button === 0 ? (t as Element | null)?.closest?.(REAL_POINTER_ONLY) as HTMLInputElement | HTMLSelectElement | null : null
  if (only && !only.disabled) {
    pickerPress = true
    pickerUntil = now() + PICKER_PRESS_MS
    // Freed first: the letting go keeps where the triangle stands for the yellow copy, then takes it down
    // (useMouseLock.ts letGo; review of #1239: taken down first, the copy started from the centre).
    freeMouse()
    stopVirtualCursor()
    try { (only as HTMLInputElement & { showPicker?: () => void }).showPicker?.() } catch { /* no picker from here: a click on it opens it */ }
    return
  }
  downAt = t
  upAt = null
  mouseQuiet = !send('pointerdown', t, pointerInit(e))
  if (!mouseQuiet && e.button === 0 && isRange(t)) { sliding = t; slide(t) }
}

function mousedown(e: PointerEvent): void {
  if (mouseQuiet || !downAt) return
  if (send('mousedown', downAt, mouseInit(e)) && e.button === 0) focusFor(downAt)
}

function up(e: PointerEvent): void {
  const t = captured ?? targetAt()
  upAt = t
  send('pointerup', t, pointerInit(e))
  if (sliding && e.button === 0) { send('change', sliding); sliding = null }
  if (captured) { const c = captured; captured = null; send('lostpointercapture', c, pointerInit(e)) }
}

/** The click goes where the press went down and came up: their nearest shared element. */
function clicked(type: 'click' | 'auxclick', e: PointerEvent): void {
  const target = downAt && upAt ? shared(downAt, upAt) : null
  if (type === 'click') clickedAt = target
  mouseQuiet = false
  // The press is spent: nothing later is ever sent to it.
  downAt = upAt = null
  if (target) send(type, target, mouseInit(e))
}

function wheel(e: WheelEvent): void {
  const t = hovered
  if (!t) return
  if (send('wheel', t, { ...mouseInit(e as unknown as PointerEvent), deltaX: e.deltaX, deltaY: e.deltaY, deltaZ: e.deltaZ, deltaMode: e.deltaMode } as WheelDeltas)) scrollFrom(t, e)
}

/** Hover moves to `t`: out and leave on what it left, over and enter on what it reached, and the hover attribute along the chain. */
function hover(t: Element | null): void {
  if (t === hovered) return
  const from = hovered
  const fromChain = hoverChain
  const toChain = t ? chainOf(t) : []
  hovered = t
  hoverChain = toChain
  for (const el of fromChain) if (!toChain.includes(el)) el.removeAttribute?.(HOVER_ATTR)
  for (const el of toChain) if (!fromChain.includes(el)) el.setAttribute?.(HOVER_ATTR, '')
  const base = { relatedTarget: t }
  if (from) {
    send('pointerout', from, { ...pointerInit({}), ...base })
    for (const el of fromChain) if (!toChain.includes(el)) send('pointerleave', el, { ...pointerInit({}), ...base }, false)
    send('mouseout', from, { ...mouseInit({}), ...base })
    for (const el of fromChain) if (!toChain.includes(el)) send('mouseleave', el, { ...mouseInit({}), ...base }, false)
  }
  if (t) {
    const back = { relatedTarget: from }
    const entered = toChain.filter((el) => !fromChain.includes(el)).reverse()
    send('pointerover', t, { ...pointerInit({}), ...back })
    for (const el of entered) send('pointerenter', el, { ...pointerInit({}), ...back }, false)
    send('mouseover', t, { ...mouseInit({}), ...back })
    for (const el of entered) send('mouseenter', el, { ...mouseInit({}), ...back }, false)
  }
}

/** An element and its ancestors, nearest first. */
function chainOf(el: Element): Element[] {
  const out: Element[] = []
  for (let n: Element | null = el; n; n = n.parentElement) out.push(n)
  return out
}

/** The nearest element holding both. */
function shared(a: Element, b: Element): Element | null {
  const up = chainOf(a)
  for (let n: Element | null = b; n; n = n.parentElement) if (up.includes(n)) return n
  return null
}

function mouseInit(e: RealMouse): MouseEventInit {
  return {
    clientX: x,
    clientY: y,
    screenX: (typeof window !== 'undefined' ? window.screenX ?? 0 : 0) + x,
    screenY: (typeof window !== 'undefined' ? window.screenY ?? 0 : 0) + y,
    button: e.button ?? 0,
    buttons: e.buttons ?? 0,
    detail: e.detail ?? 0,
    ctrlKey: !!e.ctrlKey,
    shiftKey: !!e.shiftKey,
    altKey: !!e.altKey,
    metaKey: !!e.metaKey,
    movementX: e.movementX ?? 0,
    movementY: e.movementY ?? 0,
  }
}

function pointerInit(e: RealMouse): PointerEventInit {
  return { ...mouseInit(e), pointerId, pointerType: 'mouse', isPrimary: true, width: 1, height: 1, pressure: (e.buttons ?? 0) ? 0.5 : 0 }
}

/** Send a made-up event to `target`; true when nothing cancelled it. */
function send(type: string, target: Element | null, init: MouseEventInit | PointerEventInit | WheelDeltas = {}, bubbles = true): boolean {
  if (!target || typeof target.dispatchEvent !== 'function') return true
  const g = globalThis as unknown as Record<string, (new (t: string, i: object) => Event) | undefined>
  const kind = type === 'input' || type === 'change' ? g.Event : type.startsWith('pointer') || type.endsWith('pointercapture') ? g.PointerEvent : type === 'wheel' ? g.WheelEvent : g.MouseEvent
  const Make = (kind ?? g.MouseEvent ?? Event) as new (t: string, i: object) => Event
  const ev = new Make(type, { bubbles, cancelable: bubbles, composed: true, view: typeof window !== 'undefined' ? window : null, ...init })
  sending += 1
  try {
    return target.dispatchEvent(ev)
  } finally {
    sending -= 1
  }
}

/** A press on a text field focuses it for typing; a press elsewhere takes the focus off a field, as a real click does. Buttons keep no focus. */
function focusFor(t: Element): void {
  const field = t.closest?.('input, textarea, [contenteditable=""], [contenteditable="true"]') as HTMLInputElement | HTMLElement | null
  if (field && typed(field) && !(field as HTMLInputElement).disabled) {
    try { field.focus({ preventScroll: true }) } catch { field.focus() }
    return
  }
  const active = typeof document !== 'undefined' ? document.activeElement as HTMLElement | null : null
  if (active && typed(active) && !active.contains(t)) active.blur?.()
}

function typed(el: Element): boolean {
  const tag = el.tagName
  if (tag === 'TEXTAREA') return true
  if (tag === 'INPUT') return !NOT_TYPED.has(((el as HTMLInputElement).type || 'text').toLowerCase())
  return (el as HTMLElement).isContentEditable === true || el.getAttribute?.('contenteditable') === 'true' || el.getAttribute?.('contenteditable') === ''
}

function isRange(t: Element | null): t is HTMLInputElement {
  return !!t && t.tagName === 'INPUT' && (t as HTMLInputElement).type === 'range' && !(t as HTMLInputElement).disabled
}

/** A range input under a press or a drag: its value from where the triangle is across it, as a page's own input event. */
function slide(el: HTMLInputElement): void {
  const r = el.getBoundingClientRect()
  if (!(r.width > 0)) return
  const min = Number(el.min || 0)
  const max = Number(el.max || 100)
  const step = el.step === 'any' ? 0 : Number(el.step || 1)
  let v = min + clamp((x - r.left) / r.width, 0, 1) * (max - min)
  if (step > 0) v = clamp(min + Math.round((v - min) / step) * step, min, max)
  const next = String(Number(v.toFixed(6)))
  if (next === el.value) return
  // The value through the input's own setter, so React hears the change as a person's.
  const setter = typeof HTMLInputElement !== 'undefined' ? Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set : undefined
  if (setter) setter.call(el, next); else el.value = next
  send('input', el)
}

/** The wheel over `from`: the nearest box that can still scroll that way scrolls, as the real wheel would. */
function scrollFrom(from: Element, e: WheelDeltas): void {
  if (typeof getComputedStyle !== 'function') return
  for (let n: Element | null = from; n; n = n.parentElement) {
    const el = n as HTMLElement
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? el.clientHeight : 1
    let dy = (e.deltaY ?? 0) * unit
    let dx = (e.deltaX ?? 0) * unit
    // Shift turns a mouse's wheel sideways, as browsers do.
    if (e.shiftKey && dx === 0) { dx = dy; dy = 0 }
    const cs = getComputedStyle(el)
    const canY = dy !== 0 && /(auto|scroll|overlay)/.test(cs.overflowY) && (dy > 0 ? el.scrollTop + el.clientHeight < el.scrollHeight - 1 : el.scrollTop > 0)
    const canX = dx !== 0 && /(auto|scroll|overlay)/.test(cs.overflowX) && (dx > 0 ? el.scrollLeft + el.clientWidth < el.scrollWidth - 1 : el.scrollLeft > 0)
    if (canY || canX) { el.scrollBy({ left: canX ? dx : 0, top: canY ? dy : 0 }); return }
  }
}

/**
 * The page's :hover looks for what is under the triangle: each rule with
 * :hover gets a twin right after it with [data-vhover] in its place (so the
 * cascade is as it was), once per style sheet. A sheet that cannot be read
 * (another origin) keeps only its real :hover.
 */
const mirrored = new WeakSet<object>()
export function mirrorHoverRules(sheets: ArrayLike<CSSStyleSheet> | null = typeof document !== 'undefined' ? document.styleSheets ?? null : null): void {
  if (!sheets) return
  for (const sheet of Array.from(sheets)) {
    if (mirrored.has(sheet)) continue
    // Marked done only once its rules can be read: one still loading is tried again the next time the triangle shows;
    // another origin's (a SecurityError) never can be, and is left.
    let rules: CSSRuleList | null = null
    try { rules = sheet.cssRules } catch (err) { if ((err as { name?: string } | null)?.name === 'SecurityError') mirrored.add(sheet); continue }
    if (!rules) continue
    mirrored.add(sheet)
    try { mirrorIn(sheet) } catch { /* a rule it cannot take */ }
  }
}

type RuleGroup = { cssRules: CSSRuleList; insertRule: (rule: string, index?: number) => number }
function mirrorIn(group: RuleGroup): void {
  const rules = group.cssRules
  for (let i = rules.length - 1; i >= 0; i--) {
    const rule = rules[i] as CSSRule & Partial<RuleGroup> & { selectorText?: string; style?: CSSStyleDeclaration }
    if (typeof rule.selectorText === 'string') {
      if (rule.selectorText.includes(':hover') && rule.style) {
        try { group.insertRule(`${rule.selectorText.replace(/:hover\b/g, `[${HOVER_ATTR}]`)}{${rule.style.cssText}}`, i + 1) } catch { /* a selector the twin cannot take (a scrollbar's) */ }
      }
    } else if (rule.cssRules && typeof rule.insertRule === 'function') {
      mirrorIn(rule as RuleGroup)
    }
  }
}

/**
 * A pointer taken by an element (setPointerCapture) while the triangle shows:
 * a browser refuses a capture while the mouse is captured, so the triangle
 * keeps it instead, and sends that element the moves and the lift. Only for
 * the mouse's own pointer id; any other pointer goes to the browser.
 */
function patchCapture(): void {
  if (savedCapture || typeof Element === 'undefined' || !Element.prototype) return
  const proto = Element.prototype
  savedCapture = { set: proto.setPointerCapture, release: proto.releasePointerCapture, has: proto.hasPointerCapture }
  const saved = savedCapture
  proto.setPointerCapture = function (this: Element, id: number): void {
    if (!on || id !== pointerId) return saved.set?.call(this, id)
    captured = this
  }
  proto.releasePointerCapture = function (this: Element, id: number): void {
    if (!on || id !== pointerId) return saved.release?.call(this, id)
    if (captured === this) { captured = null; send('lostpointercapture', this, pointerInit({})) }
  }
  proto.hasPointerCapture = function (this: Element, id: number): boolean {
    if (!on || id !== pointerId) return saved.has?.call(this, id) ?? false
    return captured === this
  }
}

function unpatchCapture(): void {
  if (!savedCapture || typeof Element === 'undefined') return
  const proto = Element.prototype
  proto.setPointerCapture = savedCapture.set
  proto.releasePointerCapture = savedCapture.release
  proto.hasPointerCapture = savedCapture.has
  savedCapture = null
}

/** What frees the mouse for a picker: hooks/useMouseLock.ts lends its freeMouse with each claim (and the tests their own). */
export function setVirtualCursorFreeMouse(fn: () => void): void {
  freeMouse = fn
}

/** Tests only: forget everything, the drawn element included. */
export function resetVirtualCursorForTests(): void {
  if (on) stopVirtualCursor()
  on = false
  shown = false
  x = NaN
  y = NaN
  node = null
  hovered = null
  hoverChain = []
  downAt = upAt = clickedAt = captured = null
  sliding = null
  mouseQuiet = false
  pickerPress = false
  pickerUntil = 0
  armed.length = 0
  pointerId = 1
  lastPointer = 'mouse'
  sending = 0
  freeMouse = () => { try { document.exitPointerLock() } catch { /* already free */ } }
}
