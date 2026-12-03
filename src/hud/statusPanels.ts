/**
 * statusPanels.ts - one status-row panel open at a time (owner, 2026-12-03:
 * "we shouldn't be able to open multiple of these at a time").
 *
 * The panels that open from the status row at the top left: the CHAIN chip's
 * explorer (useChainUi `explorerOpen`), who is here (PresenceChip), NEARBY
 * (useShards `nearbyOpen`), the notice line's +N list (NoticeLine) and, where
 * the chain chip is not drawn (BUILD, the tour), the LIVE dot's switch (LiveChip);
 * and under the row, the hyperspace line scrubber (useHyperspace
 * `scrubHeight`, which H and the view menu's HYPERSPACE drive) and the opened
 * XOR BITS readout (BitReadout).
 * Opening any one of them, by a tap, a click or a key, closes whichever other
 * was open. Each keeps its own open flag where it always lived; this store
 * says which one is the open one and closes the rest.
 */

import { useCallback, useEffect, useRef, type RefObject } from 'react'
import { create } from 'zustand'
import { useChainUi } from '../store/useChainUi'
import { useShards } from '../store/useShards'
import { closeScrubber, useHyperspace } from '../store/useHyperspace'

export type StatusPanel = 'chain' | 'people' | 'nearby' | 'notices' | 'live' | 'scrub' | 'bits'

/** Which status-row panel is open, or null. */
export const useStatusPanel = create<{ open: StatusPanel | null }>(() => ({ open: null }))

/** Open `panel` (closing any other) or close it. */
export function setStatusPanel(panel: StatusPanel, open: boolean): void {
  const now = useStatusPanel.getState().open
  if (open) { if (now !== panel) useStatusPanel.setState({ open: panel }) }
  else if (now === panel) useStatusPanel.setState({ open: null })
}

/** Whether `panel` is the open one, for a component's render. */
export function useStatusPanelOpen(panel: StatusPanel): boolean {
  return useStatusPanel((s) => s.open === panel)
}

// The panels whose flags live in other stores: their flag opening makes them the open one, and another opening
// closes them. Each side only writes on a change, so neither loops.
useChainUi.subscribe((s, prev) => {
  if (s.explorerOpen !== prev.explorerOpen) setStatusPanel('chain', s.explorerOpen)
})
useShards.subscribe((s, prev) => {
  if (s.nearbyOpen !== prev.nearbyOpen) setStatusPanel('nearby', s.nearbyOpen)
})
useHyperspace.subscribe((s, prev) => {
  if ((s.scrubHeight === null) !== (prev.scrubHeight === null)) setStatusPanel('scrub', s.scrubHeight !== null)
})
useStatusPanel.subscribe((s) => {
  if (s.open !== 'scrub' && useHyperspace.getState().scrubHeight !== null) closeScrubber()
  if (s.open !== 'chain' && useChainUi.getState().explorerOpen) useChainUi.setState({ explorerOpen: false })
  if (s.open !== 'nearby' && useShards.getState().nearbyOpen) useShards.getState().setNearbyOpen(false)
})

/** Whether a tap at `target` is outside `inside`: not in it, nor in a dialog (a confirmation it opened is portalled out). */
export function tapIsOutside(inside: Pick<Node, 'contains'> | null, target: EventTarget | null): boolean {
  if (!inside || !target) return false
  const el = target as Node & { closest?: (s: string) => Element | null }
  if (inside.contains(el)) return false
  return !(typeof el.closest === 'function' && el.closest('.modal, [role="dialog"]'))
}

/** While `open`, a tap anywhere outside `ref` (its chip and its panel) closes it, as Esc does. */
export function useCloseOnOutsideTap(ref: RefObject<HTMLElement | null>, open: boolean, close: () => void): void {
  useEffect(() => {
    if (!open || typeof document === 'undefined') return
    const onDown = (e: PointerEvent): void => { if (tapIsOutside(ref.current, e.target)) close() }
    document.addEventListener('pointerdown', onDown, true)
    return () => document.removeEventListener('pointerdown', onDown, true)
  }, [open, close, ref])
}

/**
 * For a panel lower in the stack than the row (the line scrubber's body, the opened XOR BITS readout): how far under
 * the stack's top it starts, as `--hudpanel-top`, so its height cap (styles.css .hudpanel) still stops above the
 * bottom controls. A callback ref for the panel; measured as it opens and when the window changes size.
 */
export function usePanelTop(): (el: HTMLElement | null) => void {
  const stop = useRef<(() => void) | null>(null)
  return useCallback((el: HTMLElement | null) => {
    stop.current?.()
    stop.current = null
    if (!el || typeof window === 'undefined' || typeof el.getBoundingClientRect !== 'function') return
    const measure = (): void => {
      const stack = el.closest('.instruments')
      if (!stack) return
      el.style.setProperty('--hudpanel-top', `${Math.max(0, Math.round(el.getBoundingClientRect().top - stack.getBoundingClientRect().top))}px`)
    }
    measure()
    window.addEventListener('resize', measure)
    stop.current = () => window.removeEventListener('resize', measure)
  }, [])
}
