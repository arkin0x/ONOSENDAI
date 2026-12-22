/**
 * PaidRideAsk.tsx - "You have a paid ride from here." (or a paid hop), asked before a move that would waste it, with RESUME and FORFEIT
 * (store/paidRide.ts has the rules). Mounted by App whatever the mode. Esc, the ✕ or a tap outside answers nothing.
 */

import { useRef } from 'react'
import { ConfirmModal } from './ConfirmModal'
import { SETTLE_MS } from './twoPress'
import { usePaidRideAsk, type PaidRideAnswer } from '../store/paidRide'

export const PAID_RIDE_TITLE = 'You have a paid ride from here.'
export const PAID_HOP_TITLE = 'You have a paid hop from here.'

export function PaidRideAsk(): JSX.Element | null {
  const ask = usePaidRideAsk((s) => s.ask)
  if (!ask) return null
  return <PaidRideModal key={ask.id} ask={ask} />
}

function PaidRideModal({ ask }: { ask: NonNullable<ReturnType<typeof usePaidRideAsk.getState>['ask']> }): JSX.Element {
  // It opens under a thumb that is stepping: a press that soon was meant for the step, never for FORFEIT.
  const opened = useRef(Date.now())
  const say = (a: PaidRideAnswer) => (): void => { if (Date.now() - opened.current >= SETTLE_MS) ask.answer(a) }
  const sats = ask.costMsats ? Math.ceil(ask.costMsats / 1000) : 0
  return (
    <ConfirmModal
      title={ask.what === 'hop' ? PAID_HOP_TITLE : PAID_RIDE_TITLE}
      body={(ask.toHeight !== null || sats > 0) && <p className="smash-ask__words">{[ask.toHeight !== null ? `To block ${ask.toHeight}` : '', sats > 0 ? `${sats} sat${sats === 1 ? '' : 's'}` : ''].filter(Boolean).join(', ')}.</p>}
      confirmLabel="RESUME"
      danger={false}
      cancelLabel="FORFEIT"
      onConfirm={say('resume')}
      onCancel={say('leave')}
      onBackdrop={say('aside')}
    />
  )
}
