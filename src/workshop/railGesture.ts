/**
 * railGesture.ts - the press on a horizontal rail (railRow's sliders,
 * MOTION's scrubber) inside a panel that scrolls up and down (owner item #72,
 * 2026-12-11: "in the workshop i cant touch and scroll on most of the shard
 * menu elements, leaving me stuck. every element, even if disabled, should
 * allow me to drag to scroll").
 *
 * A mouse or a pen moves the rail the moment it presses, as before. A finger
 * waits to see which way it goes: past TAP_SLOP_PX sideways first and it
 * slides the rail from there; up or down first and it is the panel's scroll
 * (the rail's CSS is `touch-action: pan-y`, so the browser scrolls and sends
 * pointercancel) and the rail never moves; lifted inside the slop, it is a
 * tap and the rail goes to where it landed, unless it only stopped the panel
 * still gliding from a flick (lib/flingStop); a sideways drag from there still
 * slides. A greyed rail does nothing, and a finger on it still scrolls the
 * panel.
 */

import { useRef } from 'react'
import { stopsAFling } from '../lib/flingStop'
import { TAP_SLOP_PX } from '../lib/viewTap'

export interface RailMoves {
  /** A drag or a tap begins: false refuses it (nothing to edit). */
  begin: () => boolean
  /** The pointer is over this x on the screen: move the rail there. */
  slide: (clientX: number) => void
  /** The drag or the tap is over. */
  end: () => void
  /** Greyed: no press does anything. */
  disabled?: boolean
}

/** Which way a finger that has moved (dx, dy) from where it landed is going: still a tap, sliding the rail, or scrolling the panel. */
export function railIntent(dx: number, dy: number): 'press' | 'slide' | 'scroll' {
  const ax = Math.abs(dx), ay = Math.abs(dy)
  if (ax <= TAP_SLOP_PX && ay <= TAP_SLOP_PX) return 'press'
  return ax > ay ? 'slide' : 'scroll'
}

/** A press: its finger, where it landed, whether it slides the rail yet, and whether it landed on a gliding panel (then it is no tap). */
type Live = { id: number; x0: number; y0: number; phase: 'press' | 'drag'; stop: boolean }

/** The pointer handlers for a rail: spread them on the element whose box is the rail. */
export function useRailGesture(moves: RailMoves): {
  onPointerDown: (e: React.PointerEvent<HTMLElement>) => void
  onPointerMove: (e: React.PointerEvent<HTMLElement>) => void
  onPointerUp: (e?: { pointerId: number }) => void
  onPointerCancel: (e?: { pointerId: number }) => void
  onLostPointerCapture: (e?: { pointerId: number }) => void
} {
  const m = useRef(moves)
  m.current = moves
  const live = useRef<Live | null>(null)
  const grab = (e: React.PointerEvent<HTMLElement>, at: Live): boolean => {
    if (!m.current.begin()) { live.current = null; return false }
    at.phase = 'drag'
    try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* followed while over the rail anyway */ }
    e.currentTarget.focus({ preventScroll: true })
    m.current.slide(e.clientX)
    return true
  }
  // Another finger's lift or cancel is not this press's: a second finger never ends or takes over a drag.
  const mine = (e?: { pointerId: number }): boolean => !e || live.current?.id === e.pointerId
  const finish = (e?: { pointerId: number }): void => {
    if (!mine(e)) return
    const at = live.current
    live.current = null
    if (at?.phase === 'drag') m.current.end()
  }
  return {
    onPointerDown: (e) => {
      if (m.current.disabled) return
      // Never the bench's: the press is the rail's (or the panel's scroll).
      e.stopPropagation()
      // A second finger while one drags the rail is not a new press.
      if (live.current?.phase === 'drag' && live.current.id !== e.pointerId) return
      // A finger that lands while the panel still glides stops it: lifted there, it is no tap (a sideways drag still slides).
      const stop = e.pointerType === 'touch' && stopsAFling(e.currentTarget)
      const at: Live = { id: e.pointerId, x0: e.clientX, y0: e.clientY, phase: 'press', stop }
      live.current = at
      if (e.pointerType === 'touch') return
      e.preventDefault()
      grab(e, at)
    },
    onPointerMove: (e) => {
      const at = live.current
      if (!at || at.id !== e.pointerId) return
      if (at.phase === 'drag') { m.current.slide(e.clientX); return }
      const intent = railIntent(e.clientX - at.x0, e.clientY - at.y0)
      if (intent === 'slide') grab(e, at)
      else if (intent === 'scroll') live.current = null
    },
    onPointerUp: (e) => {
      if (!mine(e)) return
      const at = live.current
      if (at?.phase === 'press') {
        // A tap: the rail goes where the finger landed, one edit.
        live.current = null
        if (at.stop || m.current.disabled || !m.current.begin()) return
        m.current.slide(at.x0)
        m.current.end()
        return
      }
      finish(e)
    },
    onPointerCancel: finish,
    onLostPointerCapture: finish,
  }
}
