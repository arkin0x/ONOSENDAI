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
 * changes), with the edge that has more faded out. The chosen tab is
 * scrolled into the strip when it changes.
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

export function TabStrip<T extends string>({ tabs, value, onChange, label, idBase, className }: Props<T>): JSX.Element {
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
    const seen = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update)
    seen?.observe(el)
    return () => { el.removeEventListener('scroll', update); seen?.disconnect() }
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
    <div className={className ? `tabstrip ${className}` : 'tabstrip'} data-edges={edges}>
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
              aria-controls={`${idBase}-panel`}
              tabIndex={on || (at < 0 && i === 0) ? 0 : -1}
              className={`tabstrip__tab${on ? ' is-on' : ''}`}
              onClick={() => onChange(t.id)}
            >
              <span className="tabstrip__word">{t.label}</span>
              {t.count !== undefined && <span className="tabstrip__count">{t.count}</span>}
            </button>
          )
        })}
      </div>
      {tabs.length > 1 && <span className="tabstrip__keys" aria-hidden title="With a tab focused, Left and Right switch tabs"><kbd>←</kbd><kbd>→</kbd></span>}
    </div>
  )
}
