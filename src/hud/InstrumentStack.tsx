/**
 * InstrumentStack.tsx - the order of the chips in the top-left stack.
 *
 * arkinox's rule (2026-10-14): "Toasts on the bottom, return button
 * notification ui stuff on the top, persistent stuff in the middle." So a
 * chip says which group it belongs to by where App puts it, and the groups
 * are drawn in one fixed order whatever order they are handed in:
 *
 * | Group | What | Examples |
 * |---|---|---|
 * | row | the status row, always first (owner, 2026-12-03): the chain chip, NEARBY and who is here, one line | CHAIN, the gem and its count, the people and theirs |
 * | return | a view you can leave: the chip carries RETURN or EXIT | VIEWING (focus, /C/ link, hyperspace stop), BUILD |
 * | status | what is simply true right now, there until it stops being true | broken chain, the line, a ride, the chain, XOR BITS, notifications, nearby (with what is new), presence |
 * | toast | a word about something that just happened, gone when tapped or timed out | job done, starred, WALK stopped, a /C/ link's block |
 *
 * Each group is `display: contents`, so the stack's own gap and alignment
 * apply across all of them as if they were one list. The arrow chip under
 * them puts the row, the statuses and the toasts away and brings them back
 * (hud/ChipFold.tsx); the return group stays (owner, 2026-12-03: BUILD's
 * bar, and every mode's working bar, shows whether the chips are folded or
 * not), and the arrow sits under it.
 */

import { useCallback, useRef, type ReactNode } from 'react'
import { remeasurePanels } from './statusPanels'

export type InstrumentGroup = 'row' | 'return' | 'status' | 'toast'

/** Top to bottom. */
export const INSTRUMENT_GROUPS: readonly InstrumentGroup[] = ['row', 'return', 'status', 'toast']

/** The groups that stay while the chips are folded away: a mode's working bars (BUILD's, a view's RETURN), never folded. */
export const KEPT_FOLDED: readonly InstrumentGroup[] = ['return']

export function InstrumentStack({ groups, folded = false }: { groups: Partial<Record<InstrumentGroup, ReactNode>>; folded?: boolean }): JSX.Element {
  return (
    <>
      {INSTRUMENT_GROUPS.map((g) => (
        <div key={g} className={`instruments__group instruments__group--${g}`}>{folded && !KEPT_FOLDED.includes(g) ? null : groups[g]}</div>
      ))}
    </>
  )
}

/**
 * The status row's real height on the stack, as `--statusrow-h` (the row wraps beside TERRAIN's big compass on a
 * narrow phone): the panels it opens lie under all of it, and their height cap counts it (styles.css .hudpanel).
 * A callback ref for the stack; it follows the stack's size, which the row's wrapping changes.
 */
export function useStatusRowHeight(): (el: HTMLElement | null) => void {
  const stop = useRef<(() => void) | null>(null)
  return useCallback((el: HTMLElement | null) => {
    stop.current?.()
    stop.current = null
    if (!el || typeof ResizeObserver === 'undefined') return
    const measure = (): void => {
      const row = el.querySelector<HTMLElement>('.statusrow')
      if (row && row.offsetHeight > 0) el.style.setProperty('--statusrow-h', `${row.offsetHeight}px`)
      else el.style.removeProperty('--statusrow-h')
      // A lower panel open while the stack changes (a chip came, the row wrapped) moves down: its cap follows it.
      remeasurePanels()
    }
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    measure()
    stop.current = () => ro.disconnect()
  }, [])
}
