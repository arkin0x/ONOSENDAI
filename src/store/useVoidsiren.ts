/**
 * useVoidsiren.ts: whether the Voidsiren in your hand is being played (terrain/voidsiren/). In the hand it hangs low and
 * everything works as with anything else there. Played, it has the screen to itself over the pads it is played on, and
 * the mouse is free from the moment it opens until it closes.
 */

import { create } from 'zustand'
import { freeMouse, recaptureSoon } from '../hooks/useMouseLock'

/** `ready`: it is in your hand, drawn, and nothing covers it (HeldVoidsiren.tsx says so). Only then can it be played. */
export const useVoidsiren = create<{ playing: boolean; ready: boolean }>(() => ({ playing: false, ready: false }))

export const voidsirenPlaying = (): boolean => useVoidsiren.getState().playing

/**
 * Open it to be played, or close it. Opened, a desktop's mouse is let go at once, not a drawn frame later, so the first
 * click is on a pad. Closed by a key or a tap, it goes back to looking.
 */
export function raiseVoidsiren(up: boolean = !voidsirenPlaying()): void {
  if (up === voidsirenPlaying() || (up && !useVoidsiren.getState().ready)) return
  useVoidsiren.setState({ playing: up })
  if (up) freeMouse()
  else recaptureSoon()
}

/** Whether it can be played. No longer: closed, whatever took its place. */
export function voidsirenReady(on: boolean): void {
  if (!on) raiseVoidsiren(false)
  if (useVoidsiren.getState().ready !== on) useVoidsiren.setState({ ready: on })
}
