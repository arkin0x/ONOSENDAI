/**
 * SizeRail.tsx: the row of sizes over a blueprint that has several (the Region Marker's seven), smallest first.
 *
 * The tiles keep their full 80px on every screen (owner, 2027-01-01: "the fix is that you can scroll the tabs, not making
 * them always fit on screen"). Where seven do not fit, the row scrolls sideways: by touch, by the wheel or trackpad (a
 * wheel turned down over it moves it along), by [ and ]. The chosen tile is kept in view, and a fade with a chevron
 * shows at an edge while tiles lie past it.
 */

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useReducedMotion } from '../../hooks/useReducedMotion'

export interface SizeRailTile {
  key: number
  name: string
  sub: string
  icon: string
  public?: boolean
}

interface Props {
  label: string
  list: readonly SizeRailTile[]
  at: number
  /** Print [ and ] beside the heading (a keyboard is the way in). */
  keys: boolean
  onChoose: (i: number) => void
}

/** Past which edges tiles lie. */
interface More { left: boolean; right: boolean }

/** A row laid out in a real page (a render with no DOM gives a stand-in with none of this). */
function live(el: HTMLDivElement | null): el is HTMLDivElement {
  return !!el && typeof el.addEventListener === 'function' && typeof el.scrollWidth === 'number' && !!el.children
}

export function SizeRail({ label, list, at, keys, onChoose }: Props) {
  const row = useRef<HTMLDivElement>(null)
  const reduced = useReducedMotion()
  const [more, setMore] = useState<More>({ left: false, right: false })

  // Which edges have tiles past them: on scroll, and whenever the row or the card changes width.
  useEffect(() => {
    const el = row.current
    if (!live(el)) return
    const measure = (): void => {
      const over = el.scrollWidth - el.clientWidth > 1
      const left = over && el.scrollLeft > 1
      const right = over && el.scrollLeft < el.scrollWidth - el.clientWidth - 1
      setMore((m) => (m.left === left && m.right === right ? m : { left, right }))
    }
    measure()
    el.addEventListener('scroll', measure, { passive: true })
    let ro: ResizeObserver | null = null
    if (typeof ResizeObserver === 'function') { ro = new ResizeObserver(measure); ro.observe(el) }
    window.addEventListener?.('resize', measure)
    return () => {
      el.removeEventListener('scroll', measure)
      ro?.disconnect()
      window.removeEventListener?.('resize', measure)
    }
  }, [])

  // A mouse wheel turns the row while it scrolls; a row that fits lets the wheel be.
  useEffect(() => {
    const el = row.current
    if (!live(el)) return
    const onWheel = (e: WheelEvent): void => {
      const room = el.scrollWidth - el.clientWidth
      if (room <= 1 || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return
      const step = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * el.clientWidth : e.deltaY
      const to = Math.max(0, Math.min(room, el.scrollLeft + step))
      if (to === el.scrollLeft) return
      e.preventDefault()
      el.scrollLeft = to
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  // The chosen tile in view, with a little of its neighbor showing, scrolling only the row (never the sheet).
  useLayoutEffect(() => {
    const el = row.current
    if (!live(el)) return
    const tile = el.children[at] as HTMLElement | undefined
    if (!tile || !(el.scrollWidth - el.clientWidth > 1)) return
    // The row is the tiles' offset parent (position: relative), so offsetLeft is within its scrolled content.
    const pad = 28
    const lo = tile.offsetLeft - pad
    const hi = tile.offsetLeft + tile.offsetWidth + pad - el.clientWidth
    const to = el.scrollLeft > lo ? lo : el.scrollLeft < hi ? hi : el.scrollLeft
    if (to === el.scrollLeft) return
    if (typeof el.scrollTo === 'function') el.scrollTo({ left: to, behavior: reduced ? 'auto' : 'smooth' })
    else el.scrollLeft = to
  }, [at, reduced])

  const nudge = (dir: -1 | 1): void => {
    const el = row.current
    if (!live(el)) return
    const by = Math.max(60, el.clientWidth * 0.6) * dir
    if (typeof el.scrollBy === 'function') el.scrollBy({ left: by, behavior: reduced ? 'auto' : 'smooth' })
    else el.scrollLeft += by
  }

  return (
    <div className="bp-ex__sizes">
      <div className="bp-ex__sizesin">
        <div className="bp-ex__sizeshead">
          <span>{label}</span>
          {/* The keys that step through the sizes, printed where a keyboard is the way in. */}
          {keys && <span className="bp-ex__keys" aria-hidden><kbd>[</kbd><kbd>]</kbd></span>}
        </div>
        <div className={`bp-ex__sizerail${more.left ? ' is-more-left' : ''}${more.right ? ' is-more-right' : ''}`}>
          <div className="bp-ex__sizerow" ref={row} role="radiogroup" aria-label="Size" aria-keyshortcuts="[ ]">
            {list.map((x, i) => (
              <button key={x.key} type="button" role="radio" aria-checked={i === at} className={`bp-ex__size chamfered${i === at ? ' is-on' : ''}${x.public ? ' is-public' : ''}`} onClick={() => onChoose(i)} title={`${x.name.charAt(0)}${x.name.slice(1).toLowerCase()}: ${x.sub.toLowerCase()}`}>
                <img className="bp-ex__sizeart" src={x.icon} alt="" aria-hidden draggable={false} />
                <span className="bp-ex__sizename">{x.name}</span>
                <span className="bp-ex__sizesub">{x.sub}</span>
              </button>
            ))}
          </div>
          {/* Over the row's edges, only while tiles lie past them; they take no room, so nothing moves when they come. */}
          {more.left && <button type="button" className="bp-ex__sizemore bp-ex__sizemore--left" tabIndex={-1} aria-hidden onClick={() => nudge(-1)}><ChevronLeft size={18} strokeWidth={2.25} /></button>}
          {more.right && <button type="button" className="bp-ex__sizemore bp-ex__sizemore--right" tabIndex={-1} aria-hidden onClick={() => nudge(1)}><ChevronRight size={18} strokeWidth={2.25} /></button>}
        </div>
      </div>
    </div>
  )
}
