/**
 * useVoidsiren.ts: whether the Voidsiren in your hand is raised to be played (terrain/voidsiren/). Held, it hangs low
 * and everything works as with anything else in hand. Raised, its tines are under your thumbs or your keys, the mouse
 * is free to play them, and a press on the scene only looks round.
 */

import { create } from 'zustand'
import { freeMouse, recaptureSoon } from '../hooks/useMouseLock'

/** `ready`: it is in your hand, drawn, and nothing covers it (HeldVoidsiren.tsx says so). Only then can it be raised. */
export const useVoidsiren = create<{ playing: boolean; ready: boolean }>(() => ({ playing: false, ready: false }))

export const voidsirenPlaying = (): boolean => useVoidsiren.getState().playing

/**
 * Raise it, or lower it again. Raised, a desktop's mouse is let go at once, not a drawn frame later, so the first click
 * is on a tine. Lowered by a key or a tap, it goes back to looking.
 */
export function raiseVoidsiren(up: boolean = !voidsirenPlaying()): void {
  if (up === voidsirenPlaying() || (up && !useVoidsiren.getState().ready)) return
  useVoidsiren.setState({ playing: up })
  if (up) freeMouse()
  else recaptureSoon()
}

/** Whether it can be raised. No longer: lowered, whatever took its place. */
export function voidsirenReady(on: boolean): void {
  if (!on) raiseVoidsiren(false)
  if (useVoidsiren.getState().ready !== on) useVoidsiren.setState({ ready: on })
}
