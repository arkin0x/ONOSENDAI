/**
 * DeployCards.tsx - the deploy bar's settings, one card at a time (owner,
 * 2026-11-30: "each adjustable thing got its own card, and scrolling would
 * flip between the cards in the overlay - one card at a time").
 *
 * Every card is in the DOM, side by side in a track that scroll-snaps one
 * card at a time, so a swipe sideways, a wheel turn over the bar (either
 * way), a tap on the pager, PageUp / PageDown while something is lined up and
 * the arrow keys with focus in the bar all flip it. The next card's edge
 * shows at the right. Every card is the same height and the bar never
 * changes size (styles.css, "Deploy cards"), so nothing moves under a finger.
 *
 * The card in view is tracked by its id, not its place, so when a card joins
 * or leaves (ROOM as the cursor crosses into your room, EARTH at height 27)
 * the one you are looking at stays in view. Only the card in view animates
 * (cardArt.css). Under reduced motion each animation holds a still frame that
 * still says what the card does, and a flip jumps instead of sliding.
 */

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { CARD_ART, type ArtName } from './cardArt'
import { noCallout } from '../../hooks/useRepeatable'

/** One card: what the pager and the card show, and its controls (`body`). */
export interface DeployCardSpec {
  id: string
  label: string
  icon: LucideIcon
  art: ArtName
  /** The room's red: ROOM and ROOM SIZE. */
  room?: boolean
  /** Does not apply here: kept in its place, dimmed, its reason in its foot. */
  dim?: boolean
  /** A warning this card fixes: a dot on its pager tile. */
  warn?: 'amber' | 'red' | null
  /** The pager's divider before the first card of a group. */
  group?: 'BAG'
  body: ReactNode
}

/** How far a wheel has to turn before it flips a card, and how long one flip holds a trackpad's coast off. */
const WHEEL_STEP = 40
const WHEEL_REST_MS = 260

/** Whether motion is turned down. */
function reducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** Whether a key went to a field: arrows and PageUp there are the field's. */
function typing(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  const tag = el?.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || !!el?.isContentEditable
}

/** A real element (refs are plain objects under the tests' own renderer). */
function isEl(x: unknown): x is HTMLElement {
  return typeof HTMLElement !== 'undefined' && x instanceof HTMLElement
}

/** The index of the card with this id, or the nearest place for one that left. */
export function cardIndex(ids: readonly string[], current: string, lastIndex: number): number {
  const i = ids.indexOf(current)
  return i >= 0 ? i : Math.max(0, Math.min(ids.length - 1, lastIndex))
}

/** The next card's index a flip of `by` lands on, held inside the deck. */
export function flipTo(index: number, by: number, count: number): number {
  return Math.max(0, Math.min(count - 1, index + by))
}

/**
 * `jump` flips to a card from outside the deck: the status line's arrow, a new
 * `n` each tap. `locked`: the hide is under way, so the cards dim (they still flip).
 */
export function DeployCards({ cards, locked = false, jump = null }: { cards: DeployCardSpec[]; locked?: boolean; jump?: { id: string; n: number } | null }): JSX.Element {
  const [current, setCurrent] = useState(cards[0]?.id ?? '')
  const last = useRef(0)
  const track = useRef<HTMLFieldSetElement | null>(null)
  const root = useRef<HTMLDivElement | null>(null)
  const pager = useRef<HTMLDivElement | null>(null)
  const ids = cards.map((c) => c.id)
  const index = cardIndex(ids, current, last.current)
  last.current = index
  const shown = cards[index]
  const live = useRef('')

  // One card's width in the track, the step a flip scrolls.
  const stepPx = (): number => {
    const t = track.current
    const first = isEl(t) ? t.firstElementChild as HTMLElement | null : null
    if (!isEl(t) || !first) return 0
    const gap = parseFloat(getComputedStyle(t).columnGap || '0') || 0
    return first.offsetWidth + gap
  }

  // The cards as of this render, for the listeners attached once below (the wheel keeps its sum across renders).
  const cardsRef = useRef(cards)
  cardsRef.current = cards
  const goTo = useCallback((i: number, smooth = true) => {
    const id = cardsRef.current[i]?.id
    if (!id) return
    setCurrent(id)
    last.current = i
    const t = track.current
    const step = stepPx()
    if (isEl(t) && step > 0 && typeof t.scrollTo === 'function') t.scrollTo({ left: i * step, behavior: smooth && !reducedMotion() ? 'smooth' : 'auto' })
    // The lit tile kept in view: the pager slides, it never wraps.
    const p = pager.current
    const tile = isEl(p) ? p.querySelector<HTMLElement>(`[data-card="${id}"]`) : null
    tile?.scrollIntoView?.({ block: 'nearest', inline: 'center', behavior: smooth && !reducedMotion() ? 'smooth' : 'auto' })
  }, [])

  useEffect(() => {
    if (!jump) return
    const i = cards.findIndex((c) => c.id === jump.id)
    if (i >= 0) goTo(i)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jump?.n])

  // A card joining or leaving: the one in view stays in view, at once.
  const idsKey = ids.join('|')
  useLayoutEffect(() => {
    const t = track.current
    const step = stepPx()
    if (isEl(t) && step > 0) t.scrollLeft = index * step
    const p = pager.current
    if (isEl(p)) p.querySelector<HTMLElement>(`[data-card="${cards[index]?.id}"]`)?.scrollIntoView?.({ block: 'nearest', inline: 'center' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idsKey])

  // A swipe: the card the track came to rest on is the one in view.
  const onScroll = (): void => {
    const t = track.current
    const step = stepPx()
    if (!isEl(t) || step <= 0) return
    const i = Math.round(t.scrollLeft / step)
    if (cards[i] && cards[i].id !== current) {
      setCurrent(cards[i].id)
      last.current = i
    }
  }

  // The wheel over the bar flips a card, whichever way it turns; never the scene's zoom behind it.
  useEffect(() => {
    const r = root.current
    const el = isEl(r) ? r.closest('.deploybar') as HTMLElement | null : null
    if (!el) return
    let sum = 0
    let restUntil = 0
    const onWheel = (e: WheelEvent): void => {
      if (typing(e.target)) return
      e.preventDefault()
      e.stopPropagation()
      const now = Date.now()
      if (now < restUntil) return
      sum += Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY
      if (Math.abs(sum) < WHEEL_STEP) return
      const by = sum > 0 ? 1 : -1
      sum = 0
      restUntil = now + WHEEL_REST_MS
      goTo(flipTo(last.current, by, cardsRef.current.length))
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [goTo])

  // PageUp and PageDown flip while something is lined up, wherever focus is (but a field).
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return
    const onKey = (e: KeyboardEvent): void => {
      if (typing(e.target) || e.metaKey || e.ctrlKey || e.altKey) return
      if (e.code !== 'PageUp' && e.code !== 'PageDown') return
      // A modal over the bar keeps its own keys.
      if (typeof document !== 'undefined' && document.querySelector?.('[aria-modal="true"], .modal')) return
      e.preventDefault()
      goTo(flipTo(last.current, e.code === 'PageDown' ? 1 : -1, cardsRef.current.length))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [goTo])

  // The arrows, with focus inside the bar: the bar's, not the build cursor's.
  const onKeyDown = (e: ReactKeyboardEvent): void => {
    if (typing(e.target)) return
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    e.preventDefault()
    e.stopPropagation()
    e.nativeEvent.stopPropagation()
    goTo(flipTo(index, e.key === 'ArrowRight' ? 1 : -1, cards.length))
  }

  // Tab onto a control in another card brings that card into view.
  const onFocus = (e: React.FocusEvent): void => {
    const card = (e.target as HTMLElement).closest?.('[data-card-i]') as HTMLElement | null
    const i = card ? Number(card.dataset.cardI) : NaN
    if (Number.isFinite(i) && i !== index) goTo(i, false)
  }

  // A change of card is said once, politely.
  live.current = shown ? `${shown.label}, ${index + 1} of ${cards.length}` : ''

  return (
    <div ref={root} className={`dcards${locked ? ' dcards--locked' : ''}`} aria-roledescription="carousel" aria-label="Settings" onKeyDown={onKeyDown}>
      <div ref={pager} className="dcards__pager" role="tablist" aria-label="Cards">
        {cards.map((c, i) => (
          <PagerTile key={c.id} card={c} on={i === index} first={!!c.group && (i === 0 || cards[i - 1].group !== c.group)} onPick={() => goTo(i)} />
        ))}
      </div>
      {/* While it hides, every control on the cards is disabled (a fieldset does that for all of them); they still flip. */}
      <fieldset ref={track} className="dcards__track" disabled={locked} onScroll={onScroll} onFocus={onFocus}>
        {cards.map((c, i) => <Card key={c.id} card={c} i={i} n={cards.length} current={i === index} />)}
      </fieldset>
      <span className="dcards__live" aria-live="polite">{live.current}</span>
    </div>
  )
}

function PagerTile({ card, on, first, onPick }: { card: DeployCardSpec; on: boolean; first: boolean; onPick: () => void }): JSX.Element {
  const Icon = card.icon
  return (
    <>
      {first && <span className="dcards__sep" aria-hidden="true">{card.group}</span>}
      <button
        type="button"
        role="tab"
        aria-selected={on}
        aria-label={card.label}
        title={card.label}
        data-card={card.id}
        className={`dcards__tile${on ? ' is-on' : ''}${card.dim ? ' is-dim' : ''}${card.room ? ' is-room' : ''}`}
        onClick={onPick}
        {...noCallout}
      >
        {/* The tile a finger hits is 40px tall; its face is the chamfered square inside. */}
        <span className="dcards__face chamfered">
          <Icon size={14} strokeWidth={2} aria-hidden />
          <span className="dcards__tile-name">{card.label}</span>
          {card.warn && <i className={`dcards__dot dcards__dot--${card.warn}`} aria-hidden="true" />}
        </span>
      </button>
    </>
  )
}

function Card({ card, i, n, current }: { card: DeployCardSpec; i: number; n: number; current: boolean }): JSX.Element {
  const Art = CARD_ART[card.art]
  return (
    <section
      className={`dcard chamfered${current ? ' is-current' : ''}${card.dim ? ' is-dim' : ''}${card.room ? ' is-room' : ''}`}
      data-card-i={i}
      role="group"
      aria-roledescription="card"
      aria-label={`${card.label}, ${i + 1} of ${n}`}
    >
      <div className="dcard__art chamfered" aria-hidden="true"><Art /></div>
      <div className="dcard__head">
        <span className="dcard__label">{card.label}</span>
        {/* A deck of one card (SELECT picking the endpoint, or any mode with a single card) has nowhere to page to: no count, no keys. */}
        {n > 1 && <span className="dcard__n">{i + 1}/{n}<span className="dcard__keys"> · PgUp PgDn</span></span>}
      </div>
      {card.body}
    </section>
  )
}

/** A card's value, large; held (or hovered) it shows `tip`, the size in real units, until let go. */
export function CardValue({ children, tip, room = false, small = false }: { children: ReactNode; tip?: string; room?: boolean; small?: boolean }): JSX.Element {
  const [held, setHeld] = useState(false)
  const timer = useRef<number | undefined>(undefined)
  const swallow = useRef(false)
  const clear = (): void => { if (timer.current) window.clearTimeout(timer.current); timer.current = undefined }
  useEffect(() => clear, [])
  const down = (e: ReactPointerEvent): void => {
    if (!tip || e.button > 0) return
    clear()
    swallow.current = false
    timer.current = window.setTimeout(() => { setHeld(true); swallow.current = true }, 420)
  }
  const up = (): void => { clear(); setHeld(false) }
  return (
    <div
      className={`dcard__value${small ? ' dcard__value--word' : ''}${room ? ' dcard__value--room' : ''}`}
      title={tip}
      onPointerDown={down}
      onPointerUp={up}
      onPointerLeave={up}
      onPointerCancel={up}
      // A hold that showed the size is not also a tap on the value (FADE's tap to type).
      onClickCapture={(e) => { if (swallow.current) { swallow.current = false; e.stopPropagation(); e.preventDefault() } }}
      {...noCallout}
    >
      {children}
      {held && tip && <span className="dcard__tip chamfered" role="status">{tip}</span>}
    </div>
  )
}

/** A card's foot: a few words the player needs to act, or nothing. Always one line's room, so cards never differ. */
export function CardFoot({ children, tone, title, testId }: { children?: ReactNode; tone?: 'amber' | 'red'; title?: string; testId?: string }): JSX.Element {
  return <div className={`dcard__foot${tone ? ` dcard__foot--${tone}` : ''}`} title={title} data-testid={testId}>{children}</div>
}

/** A card's controls row, at the bottom where a thumb rests. */
export function CardControls({ children, label }: { children: ReactNode; label?: string }): JSX.Element {
  return <div className="dcard__controls" role={label ? 'group' : undefined} aria-label={label}>{children}</div>
}

/**
 * One choice of a segmented control: lit while it is the one in use. A tap on
 * the lit one does nothing (picking what is already picked has no side
 * effect, review of #1030), unless it is a `toggle` (ORBIT), which a tap turns off.
 * `stateWords`: its words name the state it is in (the ROOM card's switch), so it
 * carries no aria-pressed: "NOT SEALED - OUTSIDE, not pressed" would read twice negative.
 */
export function Choice({ on, onPick, children, title, disabled, room = false, small = false, label, toggle = false, stateWords = false }: { on: boolean; onPick: () => void; children: ReactNode; title?: string; disabled?: boolean; room?: boolean; small?: boolean; label?: string; toggle?: boolean; stateWords?: boolean }): JSX.Element {
  return (
    <button
      type="button"
      className={`dcard__btn dcard__choice chamfered${on ? ' is-on' : ''}${room ? ' is-room' : ''}${small ? ' is-small' : ''}`}
      aria-pressed={stateWords ? undefined : on}
      aria-label={label}
      title={title}
      disabled={disabled}
      onClick={() => { if (!on || toggle) onPick() }}
      {...noCallout}
    >{children}</button>
  )
}
