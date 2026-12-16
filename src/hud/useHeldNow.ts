/**
 * useHeldNow.ts - SPEAKEASY MODE: whether a box's text was just held (its
 * NOT SENT toast still within its time: lib/speakeasyRoute.ts heldShowing),
 * for SEND to wait meanwhile. By the toast's age, not only its label: where
 * the toast chip is not on screen, nothing dismisses the toast, and a label
 * alone would hold the button for good. Reads only when the hold ends, so a
 * toast about anything else draws nothing again; drawn again the moment the
 * hold's time is up.
 */
import { useEffect, useState } from 'react'
import { BRIEF_TOAST_MS, useToast } from '../store/useToast'
import { NOT_SENT } from '../lib/speakeasyRoute'

export function useHeldNow(): boolean {
  const until = useToast((s) => (s.toast?.label === NOT_SENT ? s.toast.at + (s.toast.ms ?? BRIEF_TOAST_MS) : 0))
  return useUntil(until)
}

/** Whether `until` (ms since the epoch; 0: none) is still ahead, drawn again once it passes. */
export function useUntil(until: number): boolean {
  const [, redraw] = useState(0)
  const left = until - Date.now()
  useEffect(() => {
    if (left <= 0) return
    const timer = setTimeout(() => redraw((n) => n + 1), left + 5)
    return () => clearTimeout(timer)
    // Once per hold: its time left is read from its own clock.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [until])
  return left > 0
}
