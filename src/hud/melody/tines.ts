/**
 * tines.ts: the Voidsiren's voice for the notes of a melody lock (lib/voidsiren/voice.ts), fetched the first time one is
 * made or heard. A note before it is there, or under its lowest, is struck glass (lib/melody/voice.ts).
 */

import { useEffect } from 'react'
import { playNote } from '../../lib/melody/voice'
import { LOWEST, TINES } from '../../lib/voidsiren/notes'
import { borrowVoidVoice } from '../../store/voidVoiceKeeper'

let voice: typeof import('../../lib/voidsiren/voice') | null = null

/** Its voice, for as long as this is on screen (and `wanted`). */
export function useTines(wanted = true): void {
  useEffect(() => {
    if (!wanted) return
    void import('../../lib/voidsiren/voice').then((v) => { voice = v }, () => { /* no network: glass */ })
    return borrowVoidVoice()
  }, [wanted])
}

/** Sound one note, now. */
export function playTine(midi: number): void {
  const tine = midi - LOWEST
  if (voice && tine >= 0 && tine < TINES) voice.pluckTine(tine)
  else playNote(midi)
}
