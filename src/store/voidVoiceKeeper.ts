/**
 * voidVoiceKeeper.ts: when the Voidsiren's voice (lib/voidsiren/voidVoice.ts) may take up room. Its notes are prepared
 * in the background from the moment it is on the hotbar, so the first one played is whole. Off the bar, or with the page
 * hidden for HIDDEN_MS, preparing stops and the room is given back; the page seen again, they are prepared again.
 *
 * Started by the one thing drawn only for a visit that has a Voidsiren (terrain/voidsiren/VoidsirenHand.tsx). The voice
 * itself is fetched only then.
 */

import { VOIDSIREN_ID, firstVoiceAsked } from '../lib/voidsiren/item'
import { useTerrain } from './useTerrain'

/** How long the page is hidden before the room is given back, ms. */
export const HIDDEN_MS = 60_000
/** How long the last note may still be heard after it is put down, ms. */
const RING_OUT_MS = 5000

let voice: Promise<typeof import('../lib/voidsiren/voidVoice') | null> | null = null
let wanted = false
let started = false

function want(on: boolean): void {
  if (on === wanted) return
  wanted = on
  // Not fetched (no network): tried again the next time it is wanted.
  voice ??= import('../lib/voidsiren/voidVoice').catch(() => { voice = null; return null })
  void voice.then((v) => { if (wanted) v?.holdVoidVoice(); else v?.releaseVoidVoice() })
}

/** Others who play on it with none on the bar: a lock's notes being made or played. */
let borrowed = 0
let look: () => void = () => want(borrowed > 0)

/** Its notes wanted for as long as something plays them, whatever is on the bar; what is returned gives them back. */
export function borrowVoidVoice(): () => void {
  if (firstVoiceAsked) return () => {}
  borrowed++
  look()
  let over = false
  return () => { if (over) return; over = true; borrowed--; setTimeout(() => look(), RING_OUT_MS) }
}

/** Watch the bar and the page, for the rest of the visit. */
export function keepVoidVoice(): void {
  if (started || firstVoiceAsked) return
  started = true
  let gone = false, timer: ReturnType<typeof setTimeout> | null = null
  look = () => want(!gone && (borrowed > 0 || useTerrain.getState().inventory.hotbar.includes(VOIDSIREN_ID)))
  const seen = (): void => {
    if (timer !== null) clearTimeout(timer)
    timer = null
    if (document.visibilityState === 'hidden') timer = setTimeout(() => { gone = true; look() }, HIDDEN_MS)
    else { gone = false; look() }
  }
  useTerrain.subscribe(() => look())
  document.addEventListener('visibilitychange', seen)
  seen()
  look()
}
