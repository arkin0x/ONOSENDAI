/**
 * ChipTabs.tsx - a row of chamfered buttons that act as tabs, for every row under the BAG's own tabs (owner,
 * 2026-12-10: "the only tabs will be top level; the rest will be buttons acting as tabs. Make sure all the buttons
 * across all tabs are the same height and text size as the buttons in the SHARDS tab"). One look, SHARDS' MINE and
 * FEED (styles.css .bagshards__chip: 32px, the house chamfer, the chosen one outlined in mint), for:
 * - SHARDS: MINE / FEED (terrain/BagShards.tsx);
 * - ITEMS: KEY ITEMS / OTHER LOOT, then KEY ITEMS' MINE / FEED / ARCHIVED, OTHER LOOT's kinds and its
 *   INVENTORY / ARCHIVED (hud/InventoryPanel.tsx);
 * - BLUEPRINTS: TOOLS / VEHICLES / MATERIALS / SHARDS / ALL / MY DESIGNS / BUILT (hud/blueprint/BlueprintsModal.tsx), on a phone
 *   in two rows of three (styles.css .bp-lists).
 * SHARDS' folder chips (hud/FolderChips.tsx) wear the same chip class, so they are the same size.
 *
 * Each entry is a button: its words, an icon when it has one, and how many it holds when it says so. Nothing about
 * what a button shows is in here; the caller keeps which one is chosen and draws what it shows.
 *
 * More buttons than fit scroll sideways, never wrap (no layout jump as a count changes), the edge with more faded out;
 * a mouse wheel over them scrolls them sideways. The chosen one is scrolled into the row when it changes. The row
 * never widens what it is in (contain: inline-size, styles.css .chiptabs).
 *
 * Keyboard, as tabs are (WAI-ARIA tabs, choosing as focus moves): with one focused, Left and Right go to the one
 * beside it, Home and End to the ends. Only the chosen one is in the Tab order. Nothing printed for the keys.
 */

import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import type { LucideIcon } from 'lucide-react'

export interface ChipTab<T extends string> {
  id: T
  label: string
  /** How many it holds, printed after its words; none printed when left out. */
  count?: number
  /** A lucide icon before its words (ITEMS' KEY ITEMS and OTHER LOOT). */
  icon?: LucideIcon
  /** A tooltip. */
  title?: string
}

interface Props<T extends string> {
  tabs: ReadonlyArray<ChipTab<T>>
  value: T
  onChange: (id: T) => void
  /** What the buttons sort, for assistive tech ("Kinds of loot"). */
  label: string
  /** The prefix of each button's id, `${idBase}-tab-${id}`, and of its panel, `${idBase}-panel`. None: no ids. */
  idBase?: string
  /** The id of the panel the buttons show, when it is not `${idBase}-panel` (one list under two rows). */
  panelId?: string
  /** More classes on the row. */
  className?: string
  /** More classes on each button (SHARDS' MINE and FEED: one width). */
  tabClass?: string
  /** A data attribute naming each button by its id (`source` gives data-source="mine"). */
  dataName?: string
}

/** Which ends of the row have buttons past them. */
type Edges = 'none' | 'start' | 'end' | 'both'

function edgesOf(el: HTMLElement): Edges {
  const more = el.scrollWidth - el.clientWidth
  if (more <= 1) return 'none'
  const left = el.scrollLeft > 1
  const right = el.scrollLeft < more - 1
  return left && right ? 'both' : left ? 'start' : right ? 'end' : 'none'
}

/**
 * How far a wheel turn over the row scrolls it sideways, in pixels, or null when it is not the row's to take:
 * a mostly sideways swipe (the browser scrolls it already), a pinch (ctrl), or a row with nothing past its edges.
 */
export function sidewaysBy(e: Pick<WheelEvent, 'deltaX' | 'deltaY' | 'deltaMode' | 'ctrlKey'>, el: Pick<HTMLElement, 'scrollWidth' | 'clientWidth'>): number | null {
  if (e.ctrlKey || Math.abs(e.deltaY) <= Math.abs(e.deltaX) || el.scrollWidth <= el.clientWidth) return null
  // Lines (a wheel on some systems) and pages, in pixels.
  const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? el.clientWidth : 1
  return e.deltaY * unit
}

export function ChipTabs<T extends string>({ tabs, value, onChange, label, idBase, panelId, className, tabClass, dataName }: Props<T>): JSX.Element {
  const row = useRef<HTMLDivElement | null>(null)
  const buttons = useRef<Array<HTMLButtonElement | null>>([])
  const [edges, setEdges] = useState<Edges>('none')
  // What the buttons say: a count changing widens a button, and so may change which edges have more.
  const words = tabs.map((t) => `${t.label} ${t.count ?? ''}`).join('|')

  // The faded edges follow the row's scroll and its width.
  useEffect(() => {
    const el = row.current
    if (!el || typeof el.addEventListener !== 'function') return
    const update = (): void => setEdges(edgesOf(el))
    update()
    el.addEventListener('scroll', update, { passive: true })
    // A mouse wheel over the row scrolls it sideways (a wheel only goes up and down); a trackpad's sideways swipe is the browser's.
    const wheel = (e: WheelEvent): void => {
      const by = sidewaysBy(e, el)
      if (by === null) return
      e.preventDefault()
      el.scrollLeft += by
    }
    el.addEventListener('wheel', wheel, { passive: false })
    const seen = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update)
    seen?.observe(el)
    return () => { el.removeEventListener('scroll', update); el.removeEventListener('wheel', wheel); seen?.disconnect() }
  }, [words])

  // The chosen one in view inside the row, sideways only: never the page or the bag's list scrolled.
  const at = tabs.findIndex((t) => t.id === value)
  useLayoutEffect(() => {
    const el = row.current
    const on = buttons.current[at]
    if (!el || !on || typeof on.offsetLeft !== 'number') return
    const pad = 24
    if (on.offsetLeft - pad < el.scrollLeft) el.scrollLeft = Math.max(0, on.offsetLeft - pad)
    else if (on.offsetLeft + on.offsetWidth + pad > el.scrollLeft + el.clientWidth) el.scrollLeft = on.offsetLeft + on.offsetWidth + pad - el.clientWidth
  }, [at, words])

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (e.altKey || e.ctrlKey || e.metaKey || tabs.length === 0) return
    const from = Math.max(0, at)
    const to = e.key === 'ArrowRight' ? (from + 1) % tabs.length
      : e.key === 'ArrowLeft' ? (from - 1 + tabs.length) % tabs.length
        : e.key === 'Home' ? 0
          : e.key === 'End' ? tabs.length - 1
            : -1
    if (to < 0) return
    e.preventDefault()
    e.stopPropagation()
    if (tabs[to].id !== value) onChange(tabs[to].id)
    buttons.current[to]?.focus()
  }

  return (
    <div className={['bagshards__chips', 'chiptabs', className ?? ''].filter(Boolean).join(' ')} data-edges={edges} role="tablist" aria-label={label} ref={row} onKeyDown={onKeyDown}>
      {tabs.map((t, i) => {
        const on = t.id === value
        const Icon = t.icon
        return (
          <button
            key={t.id}
            ref={(b) => { buttons.current[i] = b }}
            id={idBase ? `${idBase}-tab-${t.id}` : undefined}
            type="button"
            role="tab"
            aria-selected={on}
            aria-controls={panelId ?? (idBase ? `${idBase}-panel` : undefined)}
            tabIndex={on || (at < 0 && i === 0) ? 0 : -1}
            title={t.title}
            {...(dataName ? { [`data-${dataName}`]: t.id } : {})}
            className={['bagshards__chip', 'chiptabs__tab', 'chamfered', tabClass ?? '', on ? 'is-on' : ''].filter(Boolean).join(' ')}
            // Every tap is told, the lit one's too: a caller showing a fallback (ARCHIVED emptied, so MINE is lit while
            // ARCHIVED is still kept) needs the tap to keep MINE, and a tap again lets go of the row picked.
            onClick={() => onChange(t.id)}
          >
            {Icon && <Icon size={12} strokeWidth={2.5} aria-hidden />}
            <span className="chiptabs__word">{t.label}</span>
            {/* A space between the words and the count for assistive tech ("MINE 2"); the flex gap draws it. */}
            {t.count !== undefined && <>{' '}<span className="chiptabs__count">{t.count}</span></>}
          </button>
        )
      })}
    </div>
  )
}
