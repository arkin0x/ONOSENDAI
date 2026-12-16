/**
 * useHeldNow.ts - SPEAKEASY MODE: whether a box's text was just held (its
 * NOT SENT toast still within its time: lib/speakeasyRoute.ts heldShowing),
 * for SEND and POST to wait meanwhile. By the toast's age, not only its
 * label: where the toast chip is not on screen (an item card open), nothing
 * dismisses the toast, and a label alone would hold the button for good.
 * Drawn again the moment the time is up.
 */
import { useEffect, useState } from 'react'
import { BRIEF_TOAST_MS, useToast } from '../store/useToast'
import { NOT_SENT } from '../lib/speakeasyRoute'

export function useHeldNow(): boolean {
  const toast = useToast((s) => s.toast)
  const [, redraw] = useState(0)
  const left = toast && toast.label === NOT_SENT ? (toast.ms ?? BRIEF_TOAST_MS) - (Date.now() - toast.at) : 0
  useEffect(() => {
    if (left <= 0) return
    const timer = setTimeout(() => redraw((n) => n + 1), left + 5)
    return () => clearTimeout(timer)
    // Once per toast: its time left is read from its own clock.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toast])
  return left > 0
}
