/**
 * useVoidsiren.ts: whether the Voidsiren in your hand is being played (terrain/voidsiren/). In the hand it hangs low and
 * everything works as with anything else there. Played, it has the screen to itself over the pads it is played on, and
 * the mouse is free from the moment it opens until it closes.
 */

import { create } from 'zustand'
import { freeMouse, recaptureSoon } from '../hooks/useMouseLock'
import { resumeAudio } from '../lib/audioContext'
import { sfxAllowed } from '../lib/sfx'

/**
 * `ready`: it is in your hand, drawn, and nothing covers it (HeldVoidsiren.tsx says so). Only then can it be played.
 * `lock`: raised in front of a chest or a door that opens to a melody (store/useMelody.ts), whatever is in your hand.
 * `hand`: what draws it in GO is there (VoidsirenHand.tsx), so it raises it from the hand at a lock too.
 */
export const useVoidsiren = create<{ playing: boolean; ready: boolean; lock: boolean; hand: boolean }>(() => ({ playing: false, ready: false, lock: false, hand: false }))

export const voidsirenPlaying = (): boolean => { const s = useVoidsiren.getState(); return s.playing || s.lock }

/**
 * Open it to be played, or close it. Opened, a desktop's mouse is let go at once, not a drawn frame later, so the first
 * click is on a pad. Closed by a key or a tap, it goes back to looking.
 */
export function raiseVoidsiren(up: boolean = !useVoidsiren.getState().playing): void {
  if (up === useVoidsiren.getState().playing || (up && !useVoidsiren.getState().ready)) return
  useVoidsiren.setState({ playing: up })
  if (up) freeMouse()
  else recaptureSoon()
}

/** When its slot was chosen to play it, before it was there to be played. */
let asked = -Infinity
/** How long that holds, ms: a slow phone may take a while to fetch and draw it the first time. */
const ASKED_MS = 15_000

/** Its slot tapped, clicked or its number pressed: it opens, at once or as soon as it is drawn. The press lets sound out too. */
export function playVoidsiren(): void {
  if (sfxAllowed()) resumeAudio()
  asked = performance.now()
  if (useVoidsiren.getState().ready) { asked = -Infinity; raiseVoidsiren(true) }
}
/** Out of the hand before it was there: it does not open by itself later. */
export function forgetVoidsiren(): void { asked = -Infinity }

/** Whether it can be played. No longer: closed, whatever took its place. */
export function voidsirenReady(on: boolean): void {
  if (!on) raiseVoidsiren(false)
  if (useVoidsiren.getState().ready !== on) useVoidsiren.setState({ ready: on })
  if (on && performance.now() - asked < ASKED_MS) { asked = -Infinity; raiseVoidsiren(true) }
}
