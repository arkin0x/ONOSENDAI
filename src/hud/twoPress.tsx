/**
 * twoPress.ts - CANCEL in two presses (owner, 2026-12-18: "maybe cancel should be 2 presses"): the first lights the
 * button as CANCEL? for CONFIRM_MS, a second within that time acts, otherwise it goes back as it was. No words beside it.
 * Shared by the ride's plate (hud/RideDock.tsx), the old ride bar (hud/HyperspaceBar.tsx) and the menu's ride and HOSAKA
 * panels (hud/HyperspacePanel.tsx, hud/CloudPanel.tsx), so every way to cancel a ride asks the same way.
 */

import { useEffect, useRef, useState } from 'react'

/** How long the lit CANCEL? waits for its second press, ms. */
export const CONFIRM_MS = 3000

/** How soon after arming a second press counts: a quicker one is the same tap twice (a phone's double tap), not a yes. */
export const SETTLE_MS = 400

/**
 * Two presses: the first arms for `ms`, a second within it acts; a second within `settle` of arming is ignored, so a
 * double tap never cancels an hours-long ride. `resetOn`: arming forgotten whenever it changes (the action the button
 * stands for, EXIT then CANCEL). Returns whether it is armed and the press.
 */
export function useTwoPress(act: () => void, ms = CONFIRM_MS, resetOn: unknown = null, settle = SETTLE_MS, now: () => number = Date.now): { armed: boolean; press: () => void } {
  const [armed, setArmed] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const armedAt = useRef(0)
  const was = useRef(resetOn)
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])
  // The action changed under an armed press: the arm was for the other one.
  const stale = was.current !== resetOn
  useEffect(() => {
    if (!stale) return
    was.current = resetOn
    if (timer.current) { clearTimeout(timer.current); timer.current = null }
    setArmed(false)
  })
  const live = armed && !stale
  const press = (): void => {
    if (live) {
      if (now() - armedAt.current < settle) return
      if (timer.current) { clearTimeout(timer.current); timer.current = null }
      setArmed(false)
      act()
      return
    }
    if (timer.current) clearTimeout(timer.current)
    was.current = resetOn
    armedAt.current = now()
    setArmed(true)
    timer.current = setTimeout(() => { timer.current = null; setArmed(false) }, ms)
  }
  return { armed: live, press }
}

/**
 * A button that acts on its second press when `twice` (the ride's cancels past the tour), its word then lit with a `?`
 * (`is-armed`), and on its first otherwise, as it always did.
 */
export function TwoPressButton({ twice, act, word, className, title, disabled, resetOn = null }: { twice: boolean; act: () => void; word: string; className: string; title?: string; disabled?: boolean; resetOn?: unknown }): JSX.Element {
  const { armed, press } = useTwoPress(act, CONFIRM_MS, resetOn)
  const lit = twice && armed
  return (
    <button type="button" className={`${className}${lit ? ' is-armed' : ''}`} aria-pressed={twice ? lit : undefined} title={title} disabled={disabled} onClick={() => { if (twice) press(); else act() }}>
      {lit ? `${word}?` : word}
    </button>
  )
}
