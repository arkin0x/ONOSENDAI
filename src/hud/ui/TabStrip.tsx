/**
 * TabStrip.tsx - a row of tabs drawn from a list (owner, 2026-12-05: OTHER
 * LOOT's ALL and one tab per kind held). Each entry is a tab: its words, and
 * how many it holds when it says so. Nothing about what a tab shows is in
 * here; the caller keeps which one is chosen and draws its panel.
 *
 * The look is the BAG's tabs (terrain/TerrainView.tsx, styles.css
 * .terrain-sheet__tab): 44px, bold spaced words, a line under each that
 * lights in the accent on the chosen one. Its own classes (.tabstrip), so
 * the BAG's tab bar, being reworked on its own, is not touched; the colours
 * are variables (--tab-accent) for a surface in another colour.
 *
 * More tabs than fit scroll sideways, never wrap (no layout jump as a count
 * changes), with the edge that has more faded out; a mouse wheel over them
 * scrolls them sideways. The chosen tab is scrolled into the strip when it
 * changes. The strip never widens what it is in: its width is its parent's
 * (contain: inline-size, styles.css).
 *
 * `fit`: each tab only as wide as its words (owner, 2026-12-05: "can the tab
 * just be the width it needs to be to show its text instead of spanning the
 * whole width?"), and a little shorter, for the rows under the BAG's own
 * tabs: OTHER LOOT's kinds, KEY ITEMS' MINE and FEED, BLUEPRINTS' lists.
 *
 * Keyboard, as tabs are (WAI-ARIA tabs, choosing as focus moves): with a tab
 * focused, Left and Right go to the one beside it, Home and End to the ends.
 * Only the chosen tab is in the Tab order. With a mouse the keys are printed
 * at the strip's end. Escape is left to the modal around it.
 */

import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'

export interface TabEntry<T extends string> {
  id: T
  label: string
  /** How many it holds, printed after its words; none printed when left out. */
  count?: number
}

interface Props<T extends string> {
  tabs: ReadonlyArray<TabEntry<T>>
  value: T
  onChange: (id: T) => void
  /** What the tabs sort, for assistive tech ("Kinds of loot"). */
  label: string
  /** The prefix of each tab's id, `${idBase}-tab-${id}`; its panel is `${idBase}-panel`. */
  idBase: string
  className?: string
  /** Each tab only as wide as its words (the BAG's sub-tabs), never stretched to fill the row. */
  fit?: boolean
  /** The id of the panel the tabs show, when it is not `${idBase}-panel` (one list under two rows of tabs). */
  panelId?: string
}

/** Which ends of the strip have tabs past them. */
type Edges = 'none' | 'start' | 'end' | 'both'

function edgesOf(el: HTMLElement): Edges {
  const more = el.scrollWidth - el.clientWidth
  if (more <= 1) return 'none'
  const left = el.scrollLeft > 1
  const right = el.scrollLeft < more - 1
  return left && right ? 'both' : left ? 'start' : right ? 'end' : 'none'
}

/**
 * How far a wheel turn over the strip scrolls it sideways, in pixels, or null when it is not the strip's to take:
 * a mostly sideways swipe (the browser scrolls it already), a pinch (ctrl), or a strip with nothing past its edges.
 */
export function sidewaysBy(e: Pick<WheelEvent, 'deltaX' | 'deltaY' | 'deltaMode' | 'ctrlKey'>, el: Pick<HTMLElement, 'scrollWidth' | 'clientWidth'>): number | null {
  if (e.ctrlKey || Math.abs(e.deltaY) <= Math.abs(e.deltaX) || el.scrollWidth <= el.clientWidth) return null
  // Lines (a wheel on some systems) and pages, in pixels.
  const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? el.clientWidth : 1
  return e.deltaY * unit
}

export function TabStrip<T extends string>({ tabs, value, onChange, label, idBase, className, fit = false, panelId }: Props<T>): JSX.Element {
  const strip = useRef<HTMLDivElement | null>(null)
  const buttons = useRef<Array<HTMLButtonElement | null>>([])
  const [edges, setEdges] = useState<Edges>('none')
  // What the tabs say: a count changing widens a tab, and so may change which edges have more.
  const words = tabs.map((t) => `${t.label} ${t.count ?? ''}`).join('|')

  // The faded edges follow the strip's scroll and its width.
  useEffect(() => {
    const el = strip.current
    if (!el || typeof el.addEventListener !== 'function') return
    const update = (): void => setEdges(edgesOf(el))
    update()
    el.addEventListener('scroll', update, { passive: true })
    // A mouse wheel over the strip scrolls it sideways (a wheel only goes up and down); a trackpad's sideways swipe is the browser's.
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

  // The chosen tab in view inside the strip, sideways only: never the page or the modal's list scrolled.
  const at = tabs.findIndex((t) => t.id === value)
  useLayoutEffect(() => {
    const el = strip.current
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
    <div className={['tabstrip', fit ? 'tabstrip--fit' : '', className ?? ''].filter(Boolean).join(' ')} data-edges={edges}>
      <div className="tabstrip__tabs" role="tablist" aria-label={label} ref={strip} onKeyDown={onKeyDown}>
        {tabs.map((t, i) => {
          const on = t.id === value
          return (
            <button
              key={t.id}
              ref={(b) => { buttons.current[i] = b }}
              id={`${idBase}-tab-${t.id}`}
              type="button"
              role="tab"
              aria-selected={on}
              aria-controls={panelId ?? `${idBase}-panel`}
              tabIndex={on || (at < 0 && i === 0) ? 0 : -1}
              className={`tabstrip__tab${on ? ' is-on' : ''}`}
              onClick={() => onChange(t.id)}
            >
              <span className="tabstrip__word">{t.label}</span>
              {/* A space between the words and the count for assistive tech ("MINE 2"); the flex gap draws it. */}
              {t.count !== undefined && <>{' '}<span className="tabstrip__count">{t.count}</span></>}
            </button>
          )
        })}
      </div>
      {tabs.length > 1 && <span className="tabstrip__keys" aria-hidden title="With a tab focused, Left and Right switch tabs"><kbd>←</kbd><kbd>→</kbd></span>}
    </div>
  )
}
