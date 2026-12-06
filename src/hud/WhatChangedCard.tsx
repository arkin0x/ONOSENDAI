/**
 * WhatChangedCard.tsx - WHAT CHANGED, once per returning identity (store/whatChanged.ts; PROPOSAL-v2.md section 6):
 * three short lines with their keys, the buttons' names on a touch screen, and the shared ✕. Escape, a tap outside
 * or GOT IT dismiss it for good.
 */

import { Box, Crosshair, Eye } from 'lucide-react'
import { CHANGED_ROWS, useWhatChanged } from '../store/whatChanged'
import { useFingerInput } from '../hooks/useFingerInput'
import { Stacked, useModalStack } from './modalStack'
import { ModalClose } from './ui/ModalClose'

const ICONS = { box: Box, eye: Eye, crosshair: Crosshair } as const
const COLOURS = { box: '#52e39f', eye: '#a98bff', crosshair: '#00e5ff' } as const

export function WhatChangedCard(): JSX.Element | null {
  const open = useWhatChanged((s) => s.open)
  const finger = useFingerInput()
  const dismiss = (): void => useWhatChanged.getState().dismiss()
  useModalStack(open, dismiss)
  if (!open) return null
  return (
    <Stacked>
      <div className="modal modal--top" role="dialog" aria-modal="true" aria-label="What changed" onPointerDown={dismiss}>
        <div className="modal__card changed chamfered" onPointerDown={(e) => e.stopPropagation()}>
          <div className="changed__head">
            <h2>WHAT CHANGED</h2>
            <ModalClose onClose={dismiss} />
          </div>
          {CHANGED_ROWS.map((r) => {
            const Icon = ICONS[r.icon]
            const [line, sub] = finger ? r.finger : r.keys
            return (
              <div key={r.icon} className="changed__row">
                <span className="changed__icon chamfered" aria-hidden><Icon size={20} strokeWidth={2} color={COLOURS[r.icon]} /></span>
                <span className="changed__text"><b>{line}</b><span>{sub}</span></span>
              </div>
            )
          })}
          <button className="avatars__go changed__ok" onClick={dismiss}>GOT IT</button>
        </div>
      </div>
    </Stacked>
  )
}
