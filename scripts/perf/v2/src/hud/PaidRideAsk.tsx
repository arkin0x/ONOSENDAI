/**
 * PaidRideAsk.tsx - "You have a paid ride from here.", asked before a move that would waste it, with RESUME and LEAVE
 * (store/paidRide.ts has the rules). Mounted by App whatever the mode. Esc, the ✕ or a tap outside answers nothing.
 */

import { useRef } from 'react'
import { ConfirmModal } from './ConfirmModal'
import { SETTLE_MS } from './twoPress'
import { usePaidRideAsk, type PaidRideAnswer } from '../store/paidRide'

export const PAID_RIDE_TITLE = 'You have a paid ride from here.'

export function PaidRideAsk(): JSX.Element | null {
  const ask = usePaidRideAsk((s) => s.ask)
  if (!ask) return null
  return <PaidRideModal key={ask.id} ask={ask} />
}

function PaidRideModal({ ask }: { ask: NonNullable<ReturnType<typeof usePaidRideAsk.getState>['ask']> }): JSX.Element {
  // It opens under a thumb that is stepping: a press that soon was meant for the step, never for LEAVE.
  const opened = useRef(Date.now())
  const say = (a: PaidRideAnswer) => (): void => { if (Date.now() - opened.current >= SETTLE_MS) ask.answer(a) }
  const sats = ask.costMsats ? Math.ceil(ask.costMsats / 1000) : 0
  return (
    <ConfirmModal
      title={PAID_RIDE_TITLE}
      body={ask.toHeight !== null && <p className="smash-ask__words">To block {ask.toHeight}{sats > 0 && `, ${sats} sats`}.</p>}
      confirmLabel="RESUME"
      danger={false}
      cancelLabel="FORFEIT"
      onConfirm={say('resume')}
      onCancel={say('leave')}
      onBackdrop={say('aside')}
    />
  )
}
