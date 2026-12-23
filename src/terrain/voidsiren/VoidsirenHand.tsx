/**
 * VoidsirenHand.tsx: the door to the Voidsiren in your hand. All of it (its shape, its look, its voice, how it is
 * played: HeldVoidsiren.tsx) is fetched the first time it is held and not before; only its voice begins to be made ready
 * while it is on the bar (store/voidVoiceKeeper.ts).
 */

import { Suspense, lazy, useEffect, useLayoutEffect, useState } from 'react'
import { PlainMelody } from '../../hud/melody/MelodyBar'
import { isVoidsiren } from '../../lib/voidsiren/item'
import { useTerrain } from '../../store/useTerrain'
import { useMelody } from '../../store/useMelody'
import { forgetVoidsiren, useVoidsiren } from '../../store/useVoidsiren'
import { keepVoidVoice } from '../../store/voidVoiceKeeper'

// Not fetched (no network): nothing in the hand, never a broken screen; a lock is played on the plain bar.
const Held = lazy((): Promise<{ default: (p: { shown: boolean; covered: boolean }) => JSX.Element | null }> => import('./HeldVoidsiren').catch(() => ({ default: PlainMelody })))

/** Outside GO, where nothing is in a hand: raised at a chest or a door that opens to a melody, from the first one on. */
export function VoidsirenAtLock({ covered }: { covered: boolean }): JSX.Element | null {
  const asked = useMelody((s) => s.at !== null), hand = useVoidsiren((s) => s.hand)
  const [held, setHeld] = useState(false)
  useEffect(() => { if (asked) setHeld(true) }, [asked])
  return (held || asked) && !hand ? <Suspense fallback={null}><Held shown={false} covered={covered} /></Suspense> : null
}

export function VoidsirenHand({ covered }: { covered: boolean }): JSX.Element | null {
  const shown = useTerrain((s) => isVoidsiren(s.inventory.hotbar[s.inventory.slot]))
  const [held, setHeld] = useState(shown)
  useEffect(() => { if (shown) { setHeld(true); return forgetVoidsiren } }, [shown])
  // At a lock it comes up from the hand, whatever is in it.
  const asked = useMelody((s) => s.at !== null)
  useEffect(() => { if (asked) setHeld(true) }, [asked])
  useLayoutEffect(() => { useVoidsiren.setState({ hand: true }); return () => { useVoidsiren.setState({ hand: false }) } }, [])
  // The bag opened before it was there to be played: it does not open by itself when the bag is closed.
  const bag = useTerrain((s) => s.sheet)
  useEffect(() => { if (bag) forgetVoidsiren() }, [bag])
  useEffect(keepVoidVoice, [])
  return held || asked ? <Suspense fallback={null}><Held shown={shown} covered={covered} /></Suspense> : null
}
