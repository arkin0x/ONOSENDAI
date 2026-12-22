/**
 * useMouseLock.ts - the mouse captured for looking, shared by TERRAIN and WALK.
 *
 * TERRAIN first (owner, 2026-11-24: "Can we capture the mouse when we enter
 * terrain mode for proper mouse looking?"), then WALK (owner, 2026-11-30:
 * "Can we make WALK mode capture the mouse like Terrain mode?"). On a desktop
 * pointer only, never on touch, where the pad and LOOK stay as they are.
 *
 * A mode claims the mouse while it is on (claimMouseLock, or the hook). The
 * claim asks for the lock on the scene's canvas at once; Esc frees it (the
 * browser does that); a click on the scene takes it again; leaving the mode,
 * or a menu, a panel, the chat or a dialog opening, frees it, and nothing
 * takes it again by itself: the next click on the scene does. A refused lock
 * is no harm: the mouse drags to look as it always has.
 *
 * Captured, the mouse turns the view exactly as a drag on the scene does
 * (lib/walkLook.ts walkLookBy, the same gain), so both modes feel the same.
 * What a click does while captured is the mode's own: TERRAIN mines and
 * places at its cross (terrain/TerrainView.tsx terrainPointer); WALK has no
 * cross (owner, 2026-11-30: "WALK is more experiential and peaceful, not a
 * work mode like TERRAIN"), so a click there only frees the mouse, and the
 * pointer is back to tap what it likes (freeOnClick).
 *
 * A card, a panel, the menu, the chat or a dialog opening while the mouse is
 * captured keeps it captured (owner, 2026-12-03: "can we keep the mouse
 * captured even when the card opens?"): the yellow triangle stands in for
 * the pointer over it (hooks/virtualCursor.ts), and the mouse does not turn
 * the view while it shows. The card closing hides the triangle and the mouse
 * looks again, with no click and no "press Esc" notice, since the capture
 * was never lost. Esc frees the real pointer as ever. A mode's own reasons
 * to leave the mouse free (WALK's tutorial run, workshop and game world,
 * busy) still free it.
 *
 * Only one mode claims at a time (TERRAIN rides WALK, and WALK's claim steps
 * aside while TERRAIN's is on), so a switch between them hands the claim
 * over: the lock is let go a beat after the last claim goes, and kept when
 * another claim takes its place in the same beat.
 *
 * With the mouse freed (Esc while a card was up), a card a key opened and
 * the same key closes (TERRAIN's FIELD SURVEY on G, SAVED CHUNKS on G +
 * Space, the bag on I) takes the mouse back as it closes, with no click
 * (owner, 2026-12-03: "pressing G to close the Field Survey card should
 * recapture the mouse automatically"): closeAndRecapture. The key press is
 * the gesture a browser asks for; the browser's own "press Esc" notice shows
 * then, which the triangle above spares in every other case.
 */

import { useEffect } from 'react'
import { flushSync } from 'react-dom'
import { create } from 'zustand'
import { pointerEscapeOpen } from './useEscape'
import { walkLookBy } from '../lib/walkLook'
import { followLook } from '../lib/followLook'
import { guardLookMove, mouseLookGuard, noteLookFrame, resetLookSpikeGuard } from '../lib/lookSpike'
import { SCENE_CANVAS } from '../scene/sceneCanvas'
import { fingerInput, onFingerInputChange } from './useFingerInput'
import { handLock, handUnlock, installHandoff, resetHandoffForTests } from './cursorHandoff'
import { armVirtualCursor, setVirtualCursorFreeMouse, startVirtualCursor, stopVirtualCursor, virtualCursorAt, virtualCursorOn, virtualCursorShown, virtualEventSending } from './virtualCursor'

/** What TERRAIN says (once) and WALK shows (calmly) the first time the mouse is captured. */
export const LOCKED_HINT = 'Esc to free the mouse'
/** What WALK shows a moment after the mouse is freed, or when the capture was refused. */
export const FREED_HINT = 'Click to look'

/** A mode's claim on the mouse. */
export interface MouseLockClaim {
  /** True while something of the mode's own needs the real pointer (WALK's tutorial run, workshop, game world): the mouse is freed for it. */
  busy?: () => boolean
  /** True while a card of the mode's own is open over the scene (TERRAIN's bag): the mouse stays captured and the triangle works it. */
  card?: () => boolean
  /** Called when the mouse is captured; `first` is true only for the page's first capture. */
  onLocked?: (first: boolean) => void
  /** WALK: a click while captured frees the mouse and does nothing else; a tap on open scene (recaptureOnTap) takes it again. */
  freeOnClick?: boolean
}

/** The lock as the HUD reads it: whether a claim wants the mouse, and whether it has it. */
export const useMouseLock = create<{ wanted: boolean; locked: boolean }>(() => ({ wanted: false, locked: false }))

const claims: MouseLockClaim[] = []
/** When the lock last went away, for Esc: the press that freed the mouse does nothing else. */
let lockLostAt = -Infinity
/** Whether the page let the mouse go itself (freeMouse): that is no Esc, so no Esc after it is swallowed. */
let freeing = false
/** Whether the page's first capture has been said: shared by both modes, so the hint is said once, in whichever mode captures first. */
let hinted = false
/** The press that freed or took the mouse: nothing in the scene answers it (scene/TerrainLayer.tsx, App's scene tap). */
let swallowed = false
/** The last press's pointer: only a mouse's tap takes the mouse. */
let lastPointer = ''
let uninstall: (() => void) | null = null
let releasing = false

/** Whether this device's pointer is a mouse that can be captured. */
export function canLockMouse(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false
  if (typeof Element === 'undefined' || !('requestPointerLock' in Element.prototype)) return false
  return window.matchMedia?.('(pointer: fine) and (hover: hover)').matches === true
}

/** Whether the mouse is captured by the scene now. */
export function mouseLocked(): boolean {
  const el = typeof document !== 'undefined' ? document.pointerLockElement : null
  return !!el && el.tagName === 'CANVAS'
}

/** Whether a mode wants the mouse now. */
export function lockWanted(): boolean {
  return claims.length > 0
}

/**
 * Who wants to hear the player's Esc freeing the captured mouse. A desktop browser (Chrome, Brave) takes that Esc for
 * itself: it lets the mouse go and the page never hears the key (Chromium's ExclusiveAccessManager handles it), so the
 * capture ending is the only sign of it. The CHAT folds on it (hud/ChatDock.tsx; owner, 2026-12-14: "Pressing Escape
 * closes chat first"), since that Esc never reaches its line.
 */
const userFreed = new Set<() => void>()

/** Hear the player's Esc freeing the captured mouse (see userFreed), until the returned stop. */
export function onMouseFreedByUser(f: () => void): () => void {
  userFreed.add(f)
  return () => { userFreed.delete(f) }
}

/** Whether the page has the focus: true where it cannot be asked. */
function pageHasFocus(): boolean {
  try { return typeof document === 'undefined' || typeof document.hasFocus !== 'function' || document.hasFocus() } catch { return true }
}

/** True when an Esc now is the one that just freed the mouse (the mode stays, nothing closes). */
/**
 * Let the mouse go from the page, for something that needs the pointer at once (MAIN's placing cards,
 * store/mainPlace.ts): no Esc freed it, so an Esc pressed right after is heard (review of #1135: it was taken
 * for the press that freed the mouse, and the cards stayed).
 */
export function freeMouse(): void {
  if (!mouseLocked()) return
  freeing = true
  if (!letGo()) freeing = false
}

/**
 * The page lets the captured mouse go (a mode's own reason, freeMouse): where the drawn triangle stood over a card, and
 * whether it was up, are kept for the handoff before it is taken down (review of #1239: PLACE from the bag took it down
 * first, and the yellow copy started from the centre). When it was up, the reticle is held hidden until the browser
 * says the mouse is free (pointerlockchange comes a moment later in a browser), so it never flashes between. Asked
 * again before the browser answers (PLACE from the bag asks twice in one press), what was kept stays: the triangle is
 * down by then, and keeping it again would start the copy from the centre. True when asked.
 */
function letGo(): boolean {
  if (!leaving) {
    leaving = { from: virtualCursorShown() ? virtualCursorAt() : undefined, drawn: virtualCursorOn() }
    // Should the browser never say so, nothing is held for long.
    leavingTimer = setTimeout(clearLeaving, LEAVING_MS)
  }
  stopVirtualCursor()
  syncFreeMark()
  try { document.exitPointerLock(); return true } catch { clearLeaving(); return false }
}

/** Forget the page's letting go (letGo): the browser answered, never will, or no mode wants the mouse now. */
function clearLeaving(): void {
  if (leavingTimer !== null) clearTimeout(leavingTimer)
  leavingTimer = null
  if (!leaving) return
  leaving = null
  syncFreeMark()
}

/** The page's own letting go under way (letGo), until the browser's pointerlockchange: what the drawn triangle was. */
let leaving: { from: { x: number; y: number } | undefined; drawn: boolean } | null = null
let leavingTimer: ReturnType<typeof setTimeout> | null = null
const LEAVING_MS = 1000

export function escFreedMouse(now: number = performance.now()): boolean {
  return now - lockLostAt < 400
}

/** Whether the press now under way freed or took the mouse, so the scene leaves it alone. */
export function lockSwallowedPress(): boolean {
  return swallowed
}

/** Whether something is open over the scene that needs the pointer: a menu, a panel, the chat, a dialog, or a mode's own. */
export function lockBusy(): boolean {
  return cardOpen() || freesMouse()
}

/**
 * Whether a card is open over the scene that the triangle works with the mouse kept captured: a menu, a panel, the
 * chat, a dialog, or a mode's card. Not the shard's OPEN chip (owner, 2026-12-14: "clicking a shard will unlock your
 * cursor automatically. it shouldnt do that"): it is on the Escape stack but keeps the look (useEscape keepsLook), and
 * its key opens the shard with the mouse captured (hud/ShardOfferChip.tsx openOfferByKey).
 */
export function cardOpen(): boolean {
  if (pointerEscapeOpen()) return true
  if (typeof document !== 'undefined' && document.querySelector?.('[aria-modal="true"]')) return true
  return claims.some((c) => c.card?.() === true)
}

/**
 * Whether a mode's own card is up (TERRAIN's bag), or a mode's own reason to leave the mouse free is on (MAIN's
 * placing cards, looking back along the chain): the mode's, whatever the Escape stack holds.
 */
export function modeCardOpen(): boolean {
  return claims.some((c) => c.card?.() === true) || freesMouse()
}

/** Whether a mode's own reason to leave the mouse free is on. */
function freesMouse(): boolean {
  return claims.some((c) => c.busy?.() === true)
}

/**
 * The captured mouse and what is open, squared up: a mode's reason to free
 * it frees it; a card open shows the triangle; nothing open, or the mouse
 * free, hides it. Run every frame while a mode wants the mouse, and on every
 * change of the capture.
 */
export function syncCursor(): void {
  syncFreeMark()
  if (!mouseLocked()) { stopVirtualCursor(); return }
  // Once: the browser's answer comes a moment later.
  if (freesMouse()) { if (!leaving) letGo(); return }
  if (cardOpen()) startVirtualCursor()
  else stopVirtualCursor()
}

/**
 * The attribute on the page's root while the mouse is free (owner, 2026-12-11: "if I free the mouse, the reticle should
 * disappear. right now I have 2 yellow triangles when the mouse is free on desktop"): MAIN's centre reticle hides then
 * (styles.css), so the real cursor, the yellow triangle, is the only triangle. Whenever a mouse or a trackpad (a fine
 * pointer that hovers) is used last and the scene does not hold it captured: before the page's first capture, after
 * Esc, while a mode's own reason frees it (MAIN's placing cards, looking back along the chain), with no mode claiming
 * it at all. Free, the reticle aims at nothing: a click on the scene only takes the mouse back, a right click places
 * under the pointer, and the aim follows the pointer (terrain/TerrainView.tsx terrainPointer). Never on touch, nor after
 * a finger on a touch-screen laptop: the reticle shows there as ever. The tutorial's pulse on the reticle (the MINE
 * step, .demo-pulse) hides with it, unless PULSE_SHOWS_WHEN_FREE (styles.css).
 *
 * Kept by watchMouseFree on every change of the capture, of the last input (finger or mouse) and of the pointer, and
 * by syncCursor every frame while a mode wants the mouse, so it never goes stale whether a mode claims the mouse or not.
 */
export const FREE_ATTR = 'data-mouse-free'
/**
 * Whether the tutorial's pulse on the reticle (the MINE step, .demo-pulse) keeps it shown while the mouse is free. Off
 * (the coordinator's recommendation to the owner, 2026-12-11): free, only the yellow cursor shows, pulse or not. On,
 * the root's mark says so (FREE_ATTR="keep-pulse") and the pulsing reticle shows beside the cursor (styles.css).
 */
export const PULSE_SHOWS_WHEN_FREE = false
let markedFree = false

/** Mark the page's root while the mouse is free. */
function markFree(on: boolean): void {
  if (on === markedFree) return
  markedFree = on
  const root = typeof document !== 'undefined' ? document.documentElement : null
  if (!root || typeof root.setAttribute !== 'function') return
  if (on) root.setAttribute(FREE_ATTR, PULSE_SHOWS_WHEN_FREE ? 'keep-pulse' : '')
  else root.removeAttribute(FREE_ATTR)
}

/** The query for a mouse or a trackpad: a fine pointer that hovers (the triangle cursor's own, styles.css). */
const MOUSE_QUERY = '(pointer: fine) and (hover: hover)'

/** The query's list, made once (it is read every frame while a mode wants the mouse). */
let mouseQuery: MediaQueryList | null | undefined

function mouseMedia(): MediaQueryList | null {
  if (mouseQuery !== undefined) return mouseQuery
  try { mouseQuery = typeof window !== 'undefined' ? window.matchMedia?.(MOUSE_QUERY) ?? null : null } catch { mouseQuery = null }
  return mouseQuery
}

/** Whether this device's pointer is a mouse or a trackpad, used last (not a finger on a touch-screen laptop). */
export function mouseInUse(): boolean {
  return mouseMedia()?.matches === true && !fingerInput()
}

/** The free mark squared up with the pointer and the capture now. */
export function syncFreeMark(): void {
  // Held while the page lets go of a drawn triangle only: let go from the reticle, the reticle plays its own fade.
  markFree(mouseInUse() && (!mouseLocked() || leaving?.drawn === true))
}

let watching: (() => void) | null = null

/** Whether MAIN's centre reticle is on the page and not under the phone's open menu (terrain/TerrainView.tsx). */
function reticleHere(): boolean {
  if (typeof document === 'undefined' || typeof document.querySelector !== 'function') return false
  const r = document.querySelector('.terrain-crosshair')
  return !!r && !r.classList?.contains('is-covered')
}

/** Whether the reticle is drawn now, the free mark aside: here, and not under the bag (styles.css .terrainview.is-bag). */
function reticleShows(): boolean {
  return reticleHere() && !document.querySelector('.terrainview.is-bag')
}

/**
 * Keep the free mark (and the handoff between the yellow cursor and the reticle, hooks/cursorHandoff.ts) for the page:
 * on every change of the capture, whoever asked for it, of the last input and of the pointer. Once for the page (TERRAIN's
 * screen, where the reticle is, and every claim call it); it stays.
 */
export function watchMouseFree(): void {
  if (watching || typeof document === 'undefined' || typeof document.addEventListener !== 'function') return
  let was = mouseLocked()
  const change = (): void => {
    const locked = mouseLocked()
    if (locked !== was) {
      was = locked
      // The handoff first, so the reticle letting go is still drawn in the same style change that marks the mouse free.
      // Only in MAIN, where the reticle is: WALK has none, and its capture and free stay instant (review of #1239).
      const plays = mouseInUse() && reticleHere()
      // The page's own letting go (letGo) took the drawn triangle down already: what it was is kept there.
      const left = leaving
      leaving = null
      clearLeaving()
      if (locked) handLock(plays, virtualCursorOn() || cardOpen(), reticleShows())
      // Over a card the drawn triangle stood in and the reticle was hidden: it stays hidden, nothing lets go, and the
      // yellow copy leaves from where the drawn triangle was (kept by letGo when the page let go: it is down by now).
      else {
        const drawn = left ? left.drawn : virtualCursorOn()
        const from = left ? left.from : virtualCursorShown() ? virtualCursorAt() : undefined
        handUnlock(plays, reticleShows() && !drawn, from)
      }
    }
    syncFreeMark()
  }
  document.addEventListener('pointerlockchange', change)
  const offFinger = onFingerInputChange(syncFreeMark)
  const media = mouseMedia()
  media?.addEventListener?.('change', syncFreeMark)
  const offHandoff = installHandoff(mouseLocked)
  syncFreeMark()
  watching = () => {
    document.removeEventListener('pointerlockchange', change)
    offFinger()
    media?.removeEventListener?.('change', syncFreeMark)
    offHandoff()
  }
}

/** The main scene's canvas, by its mark (scene/sceneCanvas.ts). */
function sceneCanvas(): HTMLCanvasElement | null {
  return document.querySelector<HTMLCanvasElement>(`canvas[data-scene="${SCENE_CANVAS}"]`)
}

/** Ask for the lock on the scene's canvas. A refusal leaves the mouse free. */
export function lockMouse(canvas: HTMLCanvasElement | null = sceneCanvas()): void {
  if (!canvas || mouseLocked()) return
  try {
    const asked = canvas.requestPointerLock() as unknown
    if (asked && typeof (asked as Promise<void>).catch === 'function') (asked as Promise<void>).catch(() => { /* refused: the mouse drags to look */ })
  } catch { /* refused */ }
}

/**
 * Take the mouse again from a press on the scene's canvas `canvas`, when a
 * mode wants it and nothing is open that needs the pointer. True when asked.
 */
export function recapture(canvas?: HTMLCanvasElement | null): boolean {
  if (!lockWanted() || mouseLocked() || lockBusy()) return false
  lockMouse(canvas ?? sceneCanvas())
  return true
}

/** How many times, and how far apart, a closing card's recapture is tried while the card leaves the page. */
const RECAPTURE_TRIES = 8
const RECAPTURE_GAP_MS = 40

/**
 * Whether this browser lets a capture asked for a moment after a key press
 * through. Chrome and Safari keep the press's gesture for a few seconds
 * (navigator.userActivation); Firefox takes a capture only inside the press's
 * own handler, and would refuse each late try with a console warning, so
 * there it is not tried late at all.
 */
export function lateCaptureAllowed(nav: { userAgent?: string; userActivation?: { isActive?: boolean } } | null = typeof navigator !== 'undefined' ? navigator : null): boolean {
  if (!nav) return false
  if (/firefox\//i.test(nav.userAgent ?? '')) return false
  return nav.userActivation?.isActive !== false
}

/**
 * Take the mouse again in a moment: tried a few times, a beat apart, so a
 * card still on its way out of the page (on the Escape stack, or drawn as a
 * dialog) does not count as open. Stops once it is captured, a mode no longer
 * wants it, or the tries run out (something else is open); and is called off
 * by anything the player does meanwhile: another key (Esc above all), the
 * page hidden, or a dialog opening. Not where a late capture is refused
 * (lateCaptureAllowed). True when tries were set going.
 */
export function recaptureSoon(): boolean {
  if (!lockWanted() || mouseLocked() || !lateCaptureAllowed()) return false
  let tries = 0
  let timer: ReturnType<typeof setTimeout> | null = null
  // A dialog already up does not call it off (the card on its way out may be one); one opening after does.
  const modalsAtStart = modalCount()
  const off = (): void => {
    if (timer !== null) clearTimeout(timer)
    timer = null
    window.removeEventListener('keydown', off, true)
    document.removeEventListener('visibilitychange', off)
  }
  // Added during the closing key's own dispatch, so that key is not heard here; the next one is.
  window.addEventListener('keydown', off, true)
  document.addEventListener('visibilitychange', off)
  const go = (): void => {
    timer = null
    if (!lockWanted() || mouseLocked() || modalCount() > modalsAtStart) { off(); return }
    if (recapture() || ++tries >= RECAPTURE_TRIES) { off(); return }
    timer = setTimeout(go, RECAPTURE_GAP_MS)
  }
  timer = setTimeout(go, 0)
  return true
}

/** How many dialogs are drawn now. */
function modalCount(): number {
  return typeof document !== 'undefined' && typeof document.querySelectorAll === 'function' ? document.querySelectorAll('[aria-modal="true"]').length : 0
}

/**
 * A key closing a card it opened (`close`), from that key's keydown: the card
 * goes at once (React draws it gone before this returns, so it no longer
 * counts as open), then the mouse is taken again within the press, which is
 * the gesture the browser needs, and if that is too soon, a moment later
 * (recaptureSoon). With no mode wanting the mouse, or the mouse captured, it
 * only closes. True when the capture was asked for at once.
 */
export function closeAndRecapture(close: () => void): boolean {
  if (!lockWanted() || mouseLocked()) { close(); return false }
  flushSync(close)
  if (recapture()) return true
  recaptureSoon()
  return false
}

/** The armed next-key recapture's stop (recaptureOnNextKey), or nothing. */
let nextKeyOff: (() => void) | null = null

/**
 * Take the mouse back at the player's next key press, where nothing could take it at once: the Esc that folded the
 * CHAT freed it too (hud/ChatDock.tsx; owner, 2026-12-16: "pressing ESC while chat is open unlocks the mouse AND closes
 * chat. it should only close chat"). An Esc gives the page no gesture to capture with, and a desktop browser keeps it
 * from the page; a capture a moment later (recaptureSoon) works only while an earlier press's gesture lasts (Chrome and
 * Safari, a few seconds), never in Firefox. Any other key is a gesture, so the next one takes the mouse within its own
 * handler, before its meaning runs. Called off by a press of the pointer (the freed mouse is in use), another Esc, the
 * capture coming back by itself, or the page hidden. A chord with Cmd, Ctrl or Alt (the browser's) waits for the next.
 */
export function recaptureOnNextKey(): void {
  nextKeyOff?.()
  if (typeof window === 'undefined' || !lockWanted() || mouseLocked()) return
  const off = (): void => {
    window.removeEventListener('keydown', key, true)
    window.removeEventListener('pointerdown', off, true)
    document.removeEventListener('pointerlockchange', off)
    document.removeEventListener('visibilitychange', off)
    if (nextKeyOff === off) nextKeyOff = null
  }
  const key = (ev: Event): void => {
    const e = ev as KeyboardEvent
    if (e.key !== 'Escape' && (e.metaKey || e.ctrlKey || e.altKey)) return
    off()
    if (e.key !== 'Escape') recapture()
  }
  window.addEventListener('keydown', key, true)
  window.addEventListener('pointerdown', off, true)
  document.addEventListener('pointerlockchange', off)
  document.addEventListener('visibilitychange', off)
  nextKeyOff = off
}

/**
 * WALK's tap on open scene (App's scene tap, after the scene's own targets
 * have had their say): with a mouse, it takes the mouse again instead of
 * folding the controls. True when it did, so the tap means nothing else.
 */
export function recaptureOnTap(): boolean {
  if (swallowed) return true
  if (lastPointer !== 'mouse' || !claims.some((c) => c.freeOnClick)) return false
  return recapture()
}

/** The captured mouse's recent moves, for telling a lone impossible jump from a turn (lib/lookSpike.ts). */
const spikes = mouseLookGuard

function install(): () => void {
  const sync = (): void => { useMouseLock.setState({ wanted: claims.length > 0, locked: mouseLocked() }) }
  // Whether the mouse was captured at the last change: only a capture that ends is a loss (Esc's window, escFreedMouse).
  let held = mouseLocked()
  // While captured, when each frame is drawn: how the guard tells a stall (moves heaped into one) from a pause (lib/lookSpike.ts).
  let raf = 0
  const frame = (t: number): void => {
    noteLookFrame(spikes, t)
    raf = mouseLocked() ? requestAnimationFrame(frame) : 0
  }
  if (held && typeof requestAnimationFrame === 'function') raf = requestAnimationFrame(frame)
  const change = (): void => {
    // A capture begun or ended: the moves before it are no run to judge by.
    resetLookSpikeGuard(spikes)
    if (mouseLocked()) {
      if (!raf && typeof requestAnimationFrame === 'function') raf = requestAnimationFrame(frame)
      held = true
      const first = !hinted
      hinted = true
      for (const c of [...claims]) c.onLocked?.(first)
    } else if (held) {
      held = false
      if (!freeing) lockLostAt = performance.now()
      // The player's own Esc: neither the page (freeMouse) nor WALK's click (swallowed) let it go, and the window still
      // has the focus (a switch to another window or tab lets go too, and is no Esc).
      if (!freeing && !swallowed && pageHasFocus()) for (const f of [...userFreed]) f()
    }
    freeing = false
    sync()
  }
  // A refused capture loses nothing: no Esc is swallowed for it.
  const refused = (): void => { held = mouseLocked(); sync() }
  // Captured, the mouse looks as a drag on the scene does, in both modes; never while a card is open (the triangle moves then).
  const move = (ev: Event): void => {
    const e = ev as PointerEvent
    if (e.pointerType && e.pointerType !== 'mouse') return
    if (!mouseLocked() || virtualCursorOn() || virtualEventSending() || cardOpen()) return
    // A drag looking round yourself in VIEW mid-ride or mid-jump turns the camera about you, never you (lib/followLook.ts).
    if (followLook.asked && e.buttons !== 0) return
    // A lone impossible jump (Chromium on Windows) is held, not turned (lib/lookSpike.ts).
    const [dx, dy] = guardLookMove(spikes, e.movementX ?? 0, e.movementY ?? 0, e.timeStamp)
    if (dx !== 0 || dy !== 0) walkLookBy(dx, dy)
  }
  // Every press starts unswallowed; in WALK a click while captured frees the mouse and is swallowed.
  const down = (ev: Event): void => {
    // The triangle's own presses are on a card, never the scene's.
    if (virtualEventSending()) return
    const e = ev as PointerEvent
    swallowed = false
    lastPointer = e.pointerType || 'mouse'
    if (lastPointer === 'mouse' && e.button === 0 && mouseLocked() && !virtualCursorOn() && claims.some((c) => c.freeOnClick)) {
      swallowed = true
      try { document.exitPointerLock() } catch { /* already free */ }
    }
  }
  document.addEventListener('pointerlockchange', change)
  document.addEventListener('pointerlockchange', syncCursor)
  document.addEventListener('pointerlockerror', refused)
  document.addEventListener('pointermove', move, true)
  window.addEventListener('pointerdown', down, true)
  // Every frame: a card opening or closing shows or hides the triangle within the frame; a mode's reason to free the mouse frees it.
  const nextFrame = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (f: () => void) => setTimeout(f, 16) as unknown as number
  const cancelFrame = typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame : (id: number) => clearTimeout(id)
  let syncRaf = 0
  const tick = (): void => { syncCursor(); syncRaf = nextFrame(tick) }
  syncRaf = nextFrame(tick)
  return () => {
    cancelFrame(syncRaf)
    stopVirtualCursor()
    document.removeEventListener('pointerlockchange', syncCursor)
    if (raf) cancelAnimationFrame(raf)
    raf = 0
    document.removeEventListener('pointerlockchange', change)
    document.removeEventListener('pointerlockerror', refused)
    document.removeEventListener('pointermove', move, true)
    window.removeEventListener('pointerdown', down, true)
  }
}

/** Let go once no claim is left: a beat later, so a claim handed from one mode to the other keeps the lock. */
function releaseSoon(): void {
  if (releasing) return
  releasing = true
  queueMicrotask(() => {
    releasing = false
    if (claims.length > 0) return
    uninstall?.()
    uninstall = null
    swallowed = false
    clearLeaving()
    syncFreeMark()
    useMouseLock.setState({ wanted: false, locked: false })
    if (mouseLocked()) document.exitPointerLock()
  })
}

/** Claim the mouse for a mode's visit; returns what lets it go. Does nothing on touch. */
export function claimMouseLock(claim: MouseLockClaim = {}): () => void {
  if (!canLockMouse()) return () => {}
  claims.push(claim)
  watchMouseFree()
  armVirtualCursor()
  // A picker under the triangle frees the mouse as the page does (no Esc), so no Esc after it is swallowed.
  setVirtualCursorFreeMouse(freeMouse)
  if (!uninstall) uninstall = install()
  useMouseLock.setState({ wanted: true, locked: mouseLocked() })
  if (!lockBusy()) lockMouse()
  let done = false
  return () => {
    if (done) return
    done = true
    const i = claims.indexOf(claim)
    if (i >= 0) claims.splice(i, 1)
    releaseSoon()
  }
}

/** Claim the mouse while `on`, for a component's life. Call it above any early return. */
export function useMouseLockClaim(on: boolean, claim: MouseLockClaim): void {
  useEffect(() => (on ? claimMouseLock(claim) : undefined), [on]) // eslint-disable-line react-hooks/exhaustive-deps
}

/** Tests only: forget every claim and flag. */
export function resetMouseLockForTests(): void {
  nextKeyOff?.()
  claims.length = 0
  uninstall?.()
  uninstall = null
  watching?.()
  watching = null
  if (leavingTimer !== null) clearTimeout(leavingTimer)
  leavingTimer = null
  leaving = null
  resetHandoffForTests()
  mouseQuery = undefined
  markFree(false)
  markedFree = false
  releasing = false
  lockLostAt = -Infinity
  freeing = false
  hinted = false
  swallowed = false
  lastPointer = ''
  useMouseLock.setState({ wanted: false, locked: false })
}
