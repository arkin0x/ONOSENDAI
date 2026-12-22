/**
 * VoidsirenHand.tsx: the door to the Voidsiren in your hand. All of it (its shape, its look, its voice, how it is
 * played: HeldVoidsiren.tsx) is fetched the first time it is held and not before.
 */

import { Suspense, lazy, useEffect, useState } from 'react'
import { isVoidsiren } from '../../lib/voidsiren/item'
import { useTerrain } from '../../store/useTerrain'

// Not fetched (no network): nothing in the hand, never a broken screen.
const Held = lazy((): Promise<{ default: (p: { shown: boolean; covered: boolean }) => JSX.Element | null }> => import('./HeldVoidsiren').catch(() => ({ default: () => null })))

export function VoidsirenHand({ covered }: { covered: boolean }): JSX.Element | null {
  const shown = useTerrain((s) => isVoidsiren(s.inventory.hotbar[s.inventory.slot]))
  const [held, setHeld] = useState(shown)
  useEffect(() => { if (shown) setHeld(true) }, [shown])
  return held ? <Suspense fallback={null}><Held shown={shown} covered={covered} /></Suspense> : null
}
