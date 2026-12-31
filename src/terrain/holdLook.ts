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
 * | moved more than HOLD_LOOK_DRAG_PX | it was a drag, not a tap (`looked`): CARD opens no card on its lift |
 * | slid off the button | the hold goes on (the buttons ignore their pointerleave for this finger: holdLookHeld) |
 * | lifted | the hold ends as letting go of the button ends it (`up`); a click the lift makes over anything else is swallowed |
 * | pointercancel (the system took the touch) | the hold ends the same way (`cancel`, or `up`) |
 * | the window loses focus | the button ends its own hold, as ever; the finger is forgotten (forgetHoldLooks) |
 * | the same pointer down again (its lift was missed) | the old hold ends as a lift (`up`), then the new press is followed |
 *
 * A button whose finger also chooses within its own gesture (SURVEY's slide
 * up to DEVELOP) says where it chooses (`choosing`): there, until the finger
 * has begun to look, it chooses and turns nothing. Once it looks, it only
 * looks (holdLookLooking): the button keeps the hold it has.
 *
 * One finger turns the view at a time (lib/walkLook.ts LOOK_FINGER_KEEP_MS):
 * a second finger dragging the scene while this one drags turns nothing
 * until one of them lifts or rests. The move stick and other buttons are
 * other fingers', and work on.
 *
 * A pen is a finger here. A mouse never comes here (holdLooks): on a desktop
 * the buttons and the keys are as they were, sliding off cancels, and the
 * mouse looks as it did.
 */

import { useCyberspace } from '../store/useCyberspace'
import { walkLookByPointer, walkLookPointerDone } from '../lib/walkLook'

/** How far a finger on a hold button moves, CSS pixels, before it turns the view. */
export const HOLD_LOOK_DEAD_PX = 7

/** How far a finger moves, CSS pixels, before its press is a drag and not a tap (a sloppy tap rolls 8 to 14). */
export const HOLD_LOOK_DRAG_PX = 15

/** How long after a lift a click it made somewhere else is swallowed, in ms; any pointerdown ends it sooner. */
export const HOLD_LOOK_CLICK_MS = 350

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
  /** The finger lifted: the hold ends as letting go of the button ends it. `at`, the lift's event time (none for a missed lift). */
  up: (at?: number) => void
  /** The system cancelled the touch; `up` when not given. */
  cancel?: () => void
  /**
   * Whether the finger at this move is choosing within the button's own
   * gesture: SURVEY's column while DEVELOP is offered, where sliding up and
   * down chooses between them (TerrainView.tsx followFinger). Asked only
   * until the finger begins to look; while true, nothing turns.
   */
  choosing?: (e: { clientX: number; clientY: number }) => boolean
  /** The press is a drag, not a tap: the finger went past HOLD_LOOK_DRAG_PX (once). */
  looked?: () => void
}

/** Whether a press is a finger's (or a pen's) and drags to look: never a mouse's. */
export function holdLooks(e: { pointerType: string }): boolean {
  return e.pointerType === 'touch' || e.pointerType === 'pen'
}

interface Finger { looking: boolean; dragged: boolean; x: number; y: number; up: () => void; stop: () => void }

/** The fingers holding a button now, by pointer id. */
const fingers = new Map<number, Finger>()

/** Whether pointer `id` holds a button and drags to look: its button's pointerleave is not a let-go. */
export function holdLookHeld(id: number): boolean {
  return fingers.has(id)
}

/** Whether pointer `id` holds a button and has begun to look: from then on it only looks, and chooses nothing. */
export function holdLookLooking(id: number): boolean {
  return fingers.get(id)?.looking === true
}

/** Let every finger go without ending its hold: the window lost focus (each button ends its own hold then), or tests. */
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
  // The same pointer down again: its lift was missed. Its hold ends as a lift would end it, before the new one begins
  // (each button follows the finger before it starts its hold).
  fingers.get(id)?.up()
  // Captured, every event of this finger goes to the button: no other button, hover or the scene hears it.
  try { button?.setPointerCapture?.(id) } catch { /* not an active pointer */ }
  const x0 = press.clientX
  const y0 = press.clientY
  const move = (ev: Event): void => {
    const e = ev as PointerEvent
    if (e.pointerId !== id) return
    const far = Math.hypot(e.clientX - x0, e.clientY - y0)
    if (!f.dragged && far > HOLD_LOOK_DRAG_PX) { f.dragged = true; ends.looked?.() }
    if (!f.looking) {
      // Inside the dead zone, or choosing within the button's own gesture: nothing turns.
      if (far < HOLD_LOOK_DEAD_PX || ends.choosing?.(e)) return
      // The view turns from here on, by what the finger moves next.
      f.looking = true
      f.x = e.clientX
      f.y = e.clientY
      return
    }
    const dx = e.clientX - f.x
    const dy = e.clientY - f.y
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
    ends.up(e.timeStamp)
  }
  const f: Finger = {
    looking: false,
    dragged: false,
    x: x0,
    y: y0,
    up: () => { if (fingers.get(id) !== f) return; f.stop(); ends.up() },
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
 * never presses what the finger was over. Only near where it lifted (x, y),
 * within HOLD_LOOK_CLICK_MS, and before any next pointerdown (the lift's click
 * always comes before it), so a deliberate next tap is never eaten.
 */
function swallowClick(button: HoldLookButton | null, win: HoldLookWindow, now: () => number, x: number, y: number): void {
  const until = now() + HOLD_LOOK_CLICK_MS
  const done = (): void => {
    win.removeEventListener('click', click, true)
    win.removeEventListener('pointerdown', done, true)
  }
  const click = (ev: Event): void => {
    const e = ev as MouseEvent
    if (now() > until) { done(); return }
    if (Math.hypot(e.clientX - x, e.clientY - y) > CLICK_NEAR_PX) return
    done()
    if (button?.contains?.(e.target as Node | null)) return
    ev.preventDefault()
    ev.stopPropagation()
    ;(ev as Event & { stopImmediatePropagation?: () => void }).stopImmediatePropagation?.()
  }
  win.addEventListener('click', click, true)
  win.addEventListener('pointerdown', done, true)
  setTimeout(done, HOLD_LOOK_CLICK_MS)
}
