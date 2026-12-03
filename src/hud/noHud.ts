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
 * - Away from your head on a touch screen: in a VIEW, a hyperspace stop, a
 *   secret region opened from its list, region mode or TERRAIN, the way back
 *   is a chip or a plate on the HUD (RETURN, TERRAIN's exit), and on a phone
 *   the open menu covers it too. A keyboard has Escape for each, so No HUD
 *   stays on there; with a finger (hooks/useFingerInput.ts, the last input
 *   used) it steps aside until you are back, rather than keep one chip
 *   showing beside the menu button: the screen is either clean or whole, and
 *   no chip has two places to be.
 * - The reveal (useMenuReveal): a fresh key press, any key, still doing what
 *   it always does, shows the menu button and its key hint for
 *   MENU_REVEAL_MS, the time starting again at each press. A key held down
 *   (its repeats) is one press, so walking on W does not keep the button up.
 *   A press on the menu button while it is hidden only shows it
 *   (menuPressOnlyReveals); a press on it shown opens the menu as always.
 * - What hides is App's and styles.css's (.app--nohud): every part of the
 *   app's screen but the 3D view, the menu button and any dialog.
 */

import { useEffect } from 'react'
import { create } from 'zustand'

/** How long a key or a tap in the corner shows the menu button, ms ("a few seconds"). */
export const MENU_REVEAL_MS = 3000

/** Whether the hidden menu button is shown for now. */
export const useMenuReveal = create<{ shown: boolean }>(() => ({ shown: false }))

let timer: ReturnType<typeof setTimeout> | null = null

function stopTimer(): void {
  if (timer !== null) clearTimeout(timer)
  timer = null
}

/** Show the menu button for MENU_REVEAL_MS from now, however long it was already showing. */
export function revealMenuButton(): void {
  stopTimer()
  useMenuReveal.setState({ shown: true })
  timer = setTimeout(() => { timer = null; useMenuReveal.setState({ shown: false }) }, MENU_REVEAL_MS)
}

/** Put the menu button away at once, as when No HUD stops applying. */
export function endMenuReveal(): void {
  stopTimer()
  if (useMenuReveal.getState().shown) useMenuReveal.setState({ shown: false })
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
  /** Away from your head where the way back is on the HUD: a VIEW, a hyperspace stop, a secret region, region mode, TERRAIN. */
  away: boolean
  /** The last input was a finger (no Escape to leave `away` with). */
  finger: boolean
}

/** Whether No HUD hides the screen now. */
export function noHudApplies(s: NoHudScene): boolean {
  return s.on && !s.menuOpen && s.menuReachable && !s.guided && !s.task && !s.elsewhere && !s.waiting && !(s.away && s.finger)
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

/** Whether a press on the menu button only shows it: No HUD hiding it and not yet shown. */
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
