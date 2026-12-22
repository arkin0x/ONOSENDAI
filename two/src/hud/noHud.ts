/**
 * noHud.ts: Settings > Interface > No HUD at work (owner, 2026-12-03: "an NO
 * HUD option that hides everything while the menu is closed"; "while the NO
 * HUD option is on, pressing random keys will reveal the menu button and its
 * key hint for a few seconds. On mobile, tapping where the menu button is
 * reveals it for the same short duration").
 *
 * The switch itself is kept per identity in store/hudSwitches.ts. Here:
 *
 * - When it applies (noHudApplies): the switch on and the menu closed, in
 *   ordinary play. It steps aside wherever its hiding would strand you or
 *   take a screen that is not the HUD: while the menu cannot be opened
 *   (spectating, the newcomer view before the menu shows), in the tutorial
 *   and the /demo tour (they point at the HUD), while BUILD, a placing or a
 *   hidden thing you opened needs its own bar or card, while the HOSAKA
 *   offer is up, and over the workshop, a game and Cyberspace TV. It steps
 *   aside too while something waits for you on the HUD: a chip that stops
 *   you (hud/ChipFold.tsx useChipStops: RELOAD TO MOVE, a broken chain, a
 *   stalled signer, a game left open, CHUNK LOCK) or a red notice on the
 *   notice line (badNoticeUp). On a phone the open menu covers those chips,
 *   so hidden they could never be seen at all (review of #1085).
 * - Everywhere else, on a phone as on a desktop (owner, 2026-12-10, item
 *   #50: "the no hud toggle doesnt do anything"; ruling B, "B, but you can
 *   still move and jump/down/gravity"): in a VIEW, a hyperspace stop, a
 *   secret region, region mode and TERRAIN too. It used to step aside there
 *   with a finger, which is where a phone spends almost all its time.
 * - Hidden but live: WALK's stick and JUMP and DOWN (DOWN's other face is
 *   GRAVITY, store/downGravity.ts, the phone's one gravity control), and
 *   VIEW's fly forward and back (hud/ViewFlyButtons.tsx, how VIEW moves),
 *   still take a finger where they always sit, unseen (styles.css .hudpad). Every
 *   other hidden part takes no touch, so a tap there is the scene's, and a
 *   tap on the scene folds nothing while hidden (App's onSceneTap): the
 *   unseen controls stay where the finger expects them.
 * - The reveal (useMenuReveal): a fresh key press, any key, still doing what
 *   it always does, shows the menu button and its key hint for
 *   MENU_REVEAL_MS, the time starting again at each press. A key held down
 *   (its repeats) is one press, so walking on W does not keep the button up.
 *   A press where the hidden menu button sits brings the WHOLE HUD back for
 *   MENU_REVEAL_MS (revealHud), so RETURN, TERRAIN's exit and every chip can
 *   be reached; each touch of the HUD while it is back starts the time again
 *   (watchHudTouches), a touch of the scene does not. A finger still down on
 *   the HUD holds it back (SMASH's 4-7 s, SURVEY's and DEVELOP's 5-10 s
 *   holds: review of #1220), and its lift starts the time again; so does an
 *   open bag or view menu (holdHud), until it closes, and the chat while it
 *   is the player's (chatHeldNext: opened under No HUD, or focused). The chat
 *   never opens itself under No HUD (store/useChat.ts quietUnfold), so other
 *   players speaking cannot bring the HUD back. A key only ever shows
 *   the menu button: walking on keys would otherwise keep the whole HUD up.
 *   With the menu button shown, a press on it opens the menu as always
 *   (menuPressOnlyReveals).
 * - What hides is App's and styles.css's (.app--nohud, put off while the
 *   whole HUD is back): every part of the app's screen but the 3D view, the
 *   menu button, any dialog, and the live controls above, unseen.
 */

import { useEffect } from 'react'
import { create } from 'zustand'

/** How long a key shows the menu button, or a tap in its corner the whole HUD, ms ("a few seconds"). */
export const MENU_REVEAL_MS = 3000

/** Whether the hidden menu button is shown for now (`shown`), and with it the whole HUD (`all`). */
export const useMenuReveal = create<{ shown: boolean; all: boolean }>(() => ({ shown: false, all: false }))

let timer: ReturnType<typeof setTimeout> | null = null

function stopTimer(): void {
  if (timer !== null) clearTimeout(timer)
  timer = null
}

/** The pointers down on the HUD while it is back: each holds it back until it lifts (watchHudTouches). */
const heldPointers = new Set<number>()
/** An open bag, chat or view menu while No HUD is on: holds the HUD back until it closes (holdHud). */
let inUse = false

function startTimer(): void {
  stopTimer()
  timer = setTimeout(() => {
    timer = null
    // Held (a finger down on the HUD, an open sheet): left back; the lift or the close starts the time again.
    if (useMenuReveal.getState().all && (heldPointers.size > 0 || inUse)) return
    useMenuReveal.setState({ shown: false, all: false })
  }, MENU_REVEAL_MS)
}

/** Show the menu button for MENU_REVEAL_MS from now, however long it was already showing. The whole HUD, if back, stays back as long. */
export function revealMenuButton(): void {
  startTimer()
  useMenuReveal.setState({ shown: true })
}

/** Bring the whole HUD back, the menu button with it, for MENU_REVEAL_MS from now (a press where the hidden menu button sits). */
export function revealHud(): void {
  startTimer()
  useMenuReveal.setState({ shown: true, all: true })
}

/** A touch of the HUD: while the whole HUD is back, its time starts again; otherwise nothing. */
export function touchHud(): void {
  if (useMenuReveal.getState().all) revealHud()
}

/**
 * An open bag, chat or view menu while No HUD is on (App): open, the whole HUD
 * is back and stays back; closed, it goes MENU_REVEAL_MS later, as after a touch.
 */
export function holdHud(open: boolean): void {
  if (open === inUse) return
  inUse = open
  if (open) { stopTimer(); useMenuReveal.setState({ shown: true, all: true }) } else touchHud()
}

/**
 * Whether the open chat holds the HUD back: only a chat the player opened.
 * It opened while No HUD was on (the chat never opens itself then: someone
 * pressed CHAT or its key during a reveal), and stays held until it folds or
 * No HUD goes off. A chat already open when No HUD took over is not held
 * (a focused one is, through App's focus watch).
 */
export function chatHeldNext(s: { wasOpen: boolean; open: boolean; noHudOn: boolean; held: boolean }): boolean {
  if (!s.open || !s.noHudOn) return false
  return s.held || !s.wasOpen
}

/** Put the menu button and the HUD away at once, as when No HUD stops applying. */
export function endMenuReveal(): void {
  heldPointers.clear()
  inUse = false
  stopTimer()
  const { shown, all } = useMenuReveal.getState()
  if (shown || all) useMenuReveal.setState({ shown: false, all: false })
}

/** What steps No HUD aside, as App knows it. */
export interface NoHudScene {
  /** The No HUD switch. */
  on: boolean
  /** The menu is open. */
  menuOpen: boolean
  /** The menu button can open the menu now (not spectating, not veiled by the newcomer view). */
  menuReachable: boolean
  /** The tutorial or the /demo tour is running. */
  guided: boolean
  /** BUILD, a placing, a hidden thing open or the HOSAKA offer: something with its own bar or card. */
  task: boolean
  /** The workshop, a game or Cyberspace TV has the screen. */
  elsewhere: boolean
  /** A chip that stops you or a red notice waits on the HUD. */
  waiting: boolean
}

/** Whether No HUD is on now (hidden, or back for a moment by revealHud). */
export function noHudApplies(s: NoHudScene): boolean {
  return s.on && !s.menuOpen && s.menuReachable && !s.guided && !s.task && !s.elsewhere && !s.waiting
}

/**
 * Whether a red notice is on the notice line (hud/NoticeLine.tsx): something
 * wrong that needs you, as a replaced chain, dropped actions, CHAIN NOT
 * CHECKED (nothing signs) or publishing stopped or in conflict. The amber and
 * plain ones are states that pass or wait by themselves (loading, catching
 * up, moves kept on this device, HYPERSPACE READY or RETRYING), and one of
 * them is up much of the time, LOCAL with moves kept above all: counting
 * them would leave No HUD almost never on.
 */
export function badNoticeUp(items: Record<string, { tone: string }>): boolean {
  return Object.values(items).some((n) => n.tone === 'bad')
}

/** Whether a press on the menu button only reveals: No HUD hiding it and not yet shown (it then brings the whole HUD back). */
export function menuPressOnlyReveals(applies: boolean, shown: boolean): boolean {
  return applies && !shown
}

/**
 * While No HUD applies, every fresh key press shows the menu button. The
 * press is only watched (capture, never stopped or prevented), so the key
 * does what it always did. Put away at once when No HUD stops applying.
 */
export function useNoHudKeys(applies: boolean): void {
  useEffect(() => (applies ? watchRevealKeys(window) : undefined), [applies])
}

/** Every fresh key press on `target` shows the menu button, until the returned stop, which also puts it away. */
export function watchRevealKeys(target: Pick<EventTarget, 'addEventListener' | 'removeEventListener'>): () => void {
  const onKey = (e: Event): void => { if (!(e as KeyboardEvent).repeat) revealMenuButton() }
  target.addEventListener('keydown', onKey, true)
  return () => { target.removeEventListener('keydown', onKey, true); endMenuReveal() }
}

/** While the whole HUD is back (`on`), each touch of it starts its time again (touchHud). */
export function useNoHudTouches(on: boolean): void {
  useEffect(() => (on ? watchHudTouches(window) : undefined), [on])
}

/**
 * Each press on `target` that is not on the 3D view (.scene-view) is a touch
 * of the HUD (touchHud), and holds the HUD back until that pointer lifts or is
 * cancelled, which is a touch again: a long hold (SMASH, SURVEY, DEVELOP) is
 * never cut off under the finger. A lost window lets every hold go. Only
 * watched, in the capture phase, never stopped, so the press does what it
 * always does. Returns the stop, which lets every hold go too.
 */
export function watchHudTouches(target: Pick<EventTarget, 'addEventListener' | 'removeEventListener'>): () => void {
  const onDown = (e: Event): void => {
    const el = e.target as { closest?: (q: string) => unknown } | null
    if (typeof el?.closest === 'function' && el.closest('.scene-view')) return
    const id = (e as PointerEvent).pointerId
    if (typeof id === 'number') heldPointers.add(id)
    touchHud()
  }
  const onUp = (e: Event): void => { if (heldPointers.delete((e as PointerEvent).pointerId)) touchHud() }
  const onBlur = (): void => { if (heldPointers.size > 0) { heldPointers.clear(); touchHud() } }
  target.addEventListener('pointerdown', onDown, true)
  target.addEventListener('pointerup', onUp, true)
  target.addEventListener('pointercancel', onUp, true)
  target.addEventListener('blur', onBlur)
  return () => {
    target.removeEventListener('pointerdown', onDown, true)
    target.removeEventListener('pointerup', onUp, true)
    target.removeEventListener('pointercancel', onUp, true)
    target.removeEventListener('blur', onBlur)
    heldPointers.clear()
  }
}
