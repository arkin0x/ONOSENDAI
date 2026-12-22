/**
 * statusPanels.ts - one status-row panel open at a time (owner, 2026-12-03:
 * "we shouldn't be able to open multiple of these at a time").
 *
 * The panels that open from the status row at the top left: the CHAIN chip's
 * explorer (useChainUi `explorerOpen`), who is here (PresenceChip), what is
 * playing (NowPlayingChip), NEARBY
 * (useShards `nearbyOpen`), the notice line's +N list (NoticeLine) and, where
 * the chain chip is not drawn (BUILD, the tour), the LIVE dot's switch (LiveChip),
 * the beacon flares burning (FlareChip);
 * the NEXT chip's goal card (NextChip);
 * and under the row, the hyperspace line scrubber (useHyperspace
 * `scrubHeight`, which H and the view menu's HYPERSPACE drive) and the opened
 * XOR BITS readout (BitReadout).
 * Opening any one of them, by a tap, a click or a key, closes whichever other
 * was open. Each keeps its own open flag where it always lived; this store
 * says which one is the open one and closes the rest.
 */

import { useCallback, useEffect, useRef, type RefObject } from 'react'
import { isSceneTarget } from '../hooks/useCanvasTap'
import { create } from 'zustand'
import { useChainUi } from '../store/useChainUi'
import { useShards } from '../store/useShards'
import { closeScrubber, useHyperspace } from '../store/useHyperspace'

export type StatusPanel = 'chain' | 'people' | 'audio' | 'nearby' | 'notices' | 'live' | 'scrub' | 'bits' | 'flares' | 'auroras' | 'next'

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

/**
 * The rest of a press that only closed a panel, swallowed: its lift and its click, heard first (the window, capture)
 * and stopped there, so the scene neither folds the controls nor opens what was under the finger. Until that click,
 * the next press, or a second.
 */
export function swallowRestOfPress(win: Pick<Window, 'addEventListener' | 'removeEventListener' | 'setTimeout' | 'clearTimeout'>): void {
  const stop = (e: Event): void => { e.stopPropagation(); if (e.type === 'click') done() }
  const done = (): void => {
    win.clearTimeout(timer)
    win.removeEventListener('pointerup', stop, true)
    win.removeEventListener('click', stop, true)
    win.removeEventListener('pointerdown', done, true)
  }
  win.addEventListener('pointerup', stop, true)
  win.addEventListener('click', stop, true)
  win.addEventListener('pointerdown', done, true)
  const timer = win.setTimeout(done, 1000)
}

/**
 * While `open`, a tap anywhere outside `ref` (its chip and its panel) closes it, as Esc does. One gesture never has two
 * meanings (App.tsx onSceneTap): a tap on the scene that closes it does nothing else (no fold, no shard opened); a tap
 * on another chip or button closes it and still does that control's job.
 */
export function useCloseOnOutsideTap(ref: RefObject<HTMLElement | null>, open: boolean, close: () => void): void {
  useEffect(() => {
    if (!open || typeof window === 'undefined' || typeof window.addEventListener !== 'function') return
    return installCloseOnOutsideTap(window, () => ref.current, close)
  }, [open, close, ref])
}

/** useCloseOnOutsideTap's listener on a window-like target; returns the uninstall. */
export function installCloseOnOutsideTap(
  win: Pick<Window, 'addEventListener' | 'removeEventListener' | 'setTimeout' | 'clearTimeout'>,
  inside: () => Pick<Node, 'contains'> | null,
  close: () => void,
): () => void {
  const onDown = (e: Event): void => {
    if (!tapIsOutside(inside(), e.target)) return
    close()
    if (isSceneTarget(e.target)) { e.stopPropagation(); swallowRestOfPress(win) }
  }
  win.addEventListener('pointerdown', onDown, true)
  return () => win.removeEventListener('pointerdown', onDown, true)
}

/** The open lower panels' measures: the stack's ResizeObserver (InstrumentStack.tsx useStatusRowHeight) runs them. */
const panelMeasures = new Set<() => void>()

/** Measure every open lower panel again: the stack changed size (a chip came or went, the row wrapped). */
export function remeasurePanels(): void {
  for (const m of panelMeasures) m()
}

/**
 * For a panel lower in the stack than the row (the line scrubber's body, the opened XOR BITS readout): how far under
 * the stack's top it starts, as `--hudpanel-top`, so its height cap (styles.css .hudpanel) still stops above the
 * bottom controls. A callback ref for the panel; measured as it opens and again whenever the stack changes size while
 * it is open (a chip appearing or the row wrapping above it), from the stack's own ResizeObserver.
 */
export function usePanelTop(): (el: HTMLElement | null) => void {
  const stop = useRef<(() => void) | null>(null)
  return useCallback((el: HTMLElement | null) => {
    stop.current?.()
    stop.current = el ? trackPanelTop(el) : null
  }, [])
}

/**
 * usePanelTop's work on one panel: measured now and on every remeasurePanels; the return stops it. Its layout place
 * (offsetTop up to the stack, which no transform moves), so a row wrapping while it is open, which glides everything
 * under the row from where it was (InstrumentStack.tsx liftFoldArrow), never leaves the cap counted from a place the
 * glide is only passing through. Drawn where offsets do not reach the stack, it is read off the screen as before.
 */
export function trackPanelTop(el: Pick<HTMLElement, 'closest' | 'getBoundingClientRect' | 'style' | 'offsetTop' | 'offsetParent'>): () => void {
  if (typeof el.getBoundingClientRect !== 'function') return () => undefined
  const measure = (): void => {
    const stack = el.closest('.instruments')
    if (!stack) return
    let top = 0
    let at: Pick<HTMLElement, 'offsetTop' | 'offsetParent'> | null = el
    while (at && (at as unknown) !== stack) {
      top += at.offsetTop
      at = at.offsetParent as HTMLElement | null
    }
    if ((at as unknown) !== stack) top = el.getBoundingClientRect().top - stack.getBoundingClientRect().top
    el.style.setProperty('--hudpanel-top', `${Math.max(0, Math.round(top))}px`)
  }
  measure()
  panelMeasures.add(measure)
  return () => { panelMeasures.delete(measure) }
}

/**
 * For a panel that drops from a chip in the status row (who is here, PresenceChip): where that chip's foot is in the
 * row, as `--chip-foot`, so the panel starts right under its own chip, the row's panel gap between (styles.css
 * .presence--drop; owner, 2026-12-11: "can we make the nearby chip overlay not have a row of empty space between it and
 * its chip button on mobile?"). Under the row's foot instead, it stood under the row's held second line (InstrumentStack
 * fitStatusRow `reserve`, beside the big compass on a phone), an empty row away from the chip. The chip is the panel's
 * sibling just before it, both laid out in the row (the chip's wrapper takes no box). Layout boxes only, so a fold's
 * glide changes nothing. Self-contained (it runs in a page as it is, presenceDropLayout.test.tsx).
 */
export function placeDropUnderChip(drop: HTMLElement): void {
  const chip = drop.previousElementSibling as HTMLElement | null
  if (!chip || !drop.offsetParent || chip.offsetParent !== drop.offsetParent) { drop.style.removeProperty('--chip-foot'); return }
  drop.style.setProperty('--chip-foot', `${chip.offsetTop + chip.offsetHeight}px`)
}

/**
 * placeDropUnderChip as a callback ref for the panel: placed as it opens and again whenever the stack changes (a chip
 * coming or going, the row wrapping), from the stack's own ResizeObserver (remeasurePanels).
 */
export function useDropUnderChip(): (el: HTMLElement | null) => void {
  const stop = useRef<(() => void) | null>(null)
  return useCallback((el: HTMLElement | null) => {
    stop.current?.()
    stop.current = null
    if (!el || typeof el.getBoundingClientRect !== 'function') return
    const measure = (): void => placeDropUnderChip(el)
    measure()
    panelMeasures.add(measure)
    stop.current = () => { panelMeasures.delete(measure) }
  }, [])
}
