/**
 * holdLook.ts - a finger holding one of TERRAIN's hold buttons drags to look
 * (owner, 2026-12-17: "for survey, launch/smash, and jump/down I want to be
 * able to touch the button and drag to look around; as long as I don't lift
 * my finger, I'm still counted as holding that button, and I don't trigger
 * other buttons until I lift my finger. While I hold my finger down, I can
 * drag to look.").
 *
 * The button starts its hold on the finger's pointerdown, as ever, and hands
 * the finger here (holdLook). From then on, until it lifts:
 *
 * | Moment | What happens |
 * |---|---|
 * | down | the button captures the pointer, so the finger presses, hovers and taps nothing else, the scene included |
 * | moved less than HOLD_LOOK_DEAD_PX from where it went down | nothing: a plain tap or hold never jitters the view |
 * | moved past it | it turns the view as a drag on the scene does (lib/walkLook.ts walkLookByPointer: the same gain, senses and clamps), wherever it goes; the hold goes on |
 * | slid off the button | the hold goes on (the buttons ignore their pointerleave for this finger: holdLookHeld) |
 * | lifted | the hold ends as letting go of the button ends it (`up`); a click the lift makes over anything else is swallowed |
 * | pointercancel (the system took the touch) | the hold ends the same way (`cancel`, or `up`) |
 *
 * One finger turns the view at a time (lib/walkLook.ts LOOK_FINGER_KEEP_MS):
 * a second finger dragging the scene while this one drags turns nothing
 * until one of them lifts or rests. The move stick and other buttons are
 * other fingers', and work on.
 *
 * A mouse never comes here (holdLooks): on a desktop the buttons and the keys
 * are as they were, sliding off cancels, and the mouse looks as it did.
 */

import { useCyberspace } from '../store/useCyberspace'
import { walkLookByPointer, walkLookPointerDone } from '../lib/walkLook'

/** How far a finger on a hold button moves, CSS pixels, before it turns the view. */
export const HOLD_LOOK_DEAD_PX = 7

/** How long after a lift a click it made somewhere else is swallowed, in ms. */
export const HOLD_LOOK_CLICK_MS = 600

/** The press, as a React or a DOM pointer event gives it. */
export interface HoldLookPress {
  pointerId: number
  pointerType: string
  clientX: number
  clientY: number
}

/** The button: it takes the pointer, and says whether a click's target is inside it. */
export interface HoldLookButton {
  setPointerCapture?: (id: number) => void
  contains?: (node: Node | null) => boolean
}

type Listen = (type: string, fn: (e: Event) => void, capture: boolean) => void
/** The window, or a stand-in for one in tests. */
export interface HoldLookWindow { addEventListener: Listen; removeEventListener: Listen }

/** What the button does as its finger goes. */
export interface HoldLookEnds {
  /** The finger lifted: the hold ends as letting go of the button ends it. */
  up: () => void
  /** The system cancelled the touch; `up` when not given. */
  cancel?: () => void
  /**
   * While true for the finger at (x, y), its drag turns left and right only:
   * SURVEY's column while DEVELOP is offered, where sliding up and down
   * chooses between them (TerrainView.tsx followFinger) and must not tilt the view.
   */
  level?: (x: number, y: number) => boolean
  /** The drag has begun to turn the view (once, past the dead zone). */
  looked?: () => void
}

/** Whether a press is a finger's (or a pen's) and drags to look: never a mouse's. */
export function holdLooks(e: { pointerType: string }): boolean {
  return e.pointerType === 'touch' || e.pointerType === 'pen'
}

interface Finger { looking: boolean; x: number; y: number; stop: () => void }

/** The fingers holding a button now, by pointer id. */
const fingers = new Map<number, Finger>()

/** Whether pointer `id` holds a button and drags to look: its button's pointerleave is not a let-go. */
export function holdLookHeld(id: number): boolean {
  return fingers.has(id)
}

/** Let every finger go without ending its hold (tests; a missed lift). */
export function forgetHoldLooks(): void {
  for (const f of [...fingers.values()]) f.stop()
}

const winNow = (): HoldLookWindow | undefined => (typeof window !== 'undefined' && typeof window.addEventListener === 'function' ? window : undefined)

/**
 * Follow the finger that pressed `button` (`press`) until it lifts: it turns
 * the view as it drags, and it presses nothing else (see the file's head).
 * A mouse is left alone. Returns whether the finger is followed.
 */
export function holdLook(press: HoldLookPress, button: HoldLookButton | null, ends: HoldLookEnds, win: HoldLookWindow | undefined = winNow(), now: () => number = () => performance.now()): boolean {
  if (!holdLooks(press) || !win) return false
  const id = press.pointerId
  // The same pointer down again: its lift was missed. Forget it, without ending the hold just begun.
  fingers.get(id)?.stop()
  // Captured, every event of this finger goes to the button: no other button, hover or the scene hears it.
  try { button?.setPointerCapture?.(id) } catch { /* not an active pointer */ }
  const x0 = press.clientX
  const y0 = press.clientY
  const move = (ev: Event): void => {
    const e = ev as PointerEvent
    if (e.pointerId !== id) return
    if (!f.looking) {
      if (Math.hypot(e.clientX - x0, e.clientY - y0) < HOLD_LOOK_DEAD_PX) return
      // Past the dead zone: the view turns from here on, by what the finger moves next.
      f.looking = true
      f.x = e.clientX
      f.y = e.clientY
      ends.looked?.()
      return
    }
    const dx = e.clientX - f.x
    const dy = ends.level?.(e.clientX, e.clientY) ? 0 : e.clientY - f.y
    f.x = e.clientX
    f.y = e.clientY
    // In WALK only, where the rig spends a drag (scene/Scene.tsx): never a turn kept for later outside it.
    if ((dx !== 0 || dy !== 0) && useCyberspace.getState().walking) walkLookByPointer(id, dx, dy, now())
  }
  const lift = (ev: Event): void => {
    const e = ev as PointerEvent
    if (e.pointerId !== id) return
    f.stop()
    if (ev.type === 'pointercancel') { (ends.cancel ?? ends.up)(); return }
    swallowClick(button, win, now, e.clientX, e.clientY)
    ends.up()
  }
  const f: Finger = {
    looking: false,
    x: x0,
    y: y0,
    stop: () => {
      if (fingers.get(id) !== f) return
      fingers.delete(id)
      walkLookPointerDone(id)
      win.removeEventListener('pointermove', move, true)
      win.removeEventListener('pointerup', lift, true)
      win.removeEventListener('pointercancel', lift, true)
    },
  }
  fingers.set(id, f)
  // On the window in the capture phase, before anything that could stop a lift: a hold never outlives its finger.
  win.addEventListener('pointermove', move, true)
  win.addEventListener('pointerup', lift, true)
  win.addEventListener('pointercancel', lift, true)
  return true
}

/** How near where the finger lifted a click must be, CSS pixels, to be that lift's. */
const CLICK_NEAR_PX = 24

/**
 * The click a lift makes, once, if it lands outside the button (a browser
 * that sends it where the finger lifted, not to the captured button): it
 * never presses what the finger was over. Only within HOLD_LOOK_CLICK_MS and
 * near where it lifted (x, y), so another finger's tap is never eaten.
 */
function swallowClick(button: HoldLookButton | null, win: HoldLookWindow, now: () => number, x: number, y: number): void {
  const until = now() + HOLD_LOOK_CLICK_MS
  const click = (ev: Event): void => {
    const e = ev as MouseEvent
    if (now() > until) { win.removeEventListener('click', click, true); return }
    if (Math.hypot(e.clientX - x, e.clientY - y) > CLICK_NEAR_PX) return
    win.removeEventListener('click', click, true)
    if (button?.contains?.(e.target as Node | null)) return
    ev.preventDefault()
    ev.stopPropagation()
    ;(ev as Event & { stopImmediatePropagation?: () => void }).stopImmediatePropagation?.()
  }
  win.addEventListener('click', click, true)
  setTimeout(() => win.removeEventListener('click', click, true), HOLD_LOOK_CLICK_MS)
}
