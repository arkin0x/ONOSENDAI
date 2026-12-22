/**
 * VoidsirenHand.tsx: the door to the Voidsiren in your hand. All of it (its shape, its look, its voice, how it is
 * played: HeldVoidsiren.tsx) is fetched and made ready once it is on the bar, so taking it in hand waits for nothing;
 * its voice too (store/voidVoiceKeeper.ts). Not on the bar, nothing of it is fetched.
 */

import { Suspense, lazy, useEffect, useState } from 'react'
import { VOIDSIREN_ID, isVoidsiren } from '../../lib/voidsiren/item'
import { useTerrain } from '../../store/useTerrain'
import { keepVoidVoice } from '../../store/voidVoiceKeeper'

// Not fetched (no network): nothing in the hand, never a broken screen.
const Held = lazy((): Promise<{ default: (p: { shown: boolean; onBar: boolean; covered: boolean }) => JSX.Element | null }> => import('./HeldVoidsiren').catch(() => ({ default: () => null })))

export function VoidsirenHand({ covered }: { covered: boolean }): JSX.Element | null {
  const shown = useTerrain((s) => isVoidsiren(s.inventory.hotbar[s.inventory.slot]))
  const onBar = useTerrain((s) => s.inventory.hotbar.includes(VOIDSIREN_ID))
  const [held, setHeld] = useState(shown || onBar)
  useEffect(() => { if (shown || onBar) setHeld(true) }, [shown, onBar])
  useEffect(keepVoidVoice, [])
  return held ? <Suspense fallback={null}><Held shown={shown} onBar={onBar} covered={covered} /></Suspense> : null
}
