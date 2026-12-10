/**
 * DeployCards.tsx - the deploy bar's settings, one card at a time (owner,
 * 2026-11-30: "each adjustable thing got its own card, and scrolling would
 * flip between the cards in the overlay - one card at a time").
 *
 * Every card is in the DOM, side by side in a track that scroll-snaps one
 * card at a time, so a swipe sideways, a wheel turn over the bar (either
 * way), a tap on the pager, PageUp / PageDown while something is lined up
 * and the arrow keys with focus in the bar all flip it. The next card's edge
 * shows at the right.
 *
 * The keys: PageUp and PageDown the card before and after (review of #1109:
 * paging takes no Shift, which VIEW's fly and the owner's later rulings use;
 * [ and ] step the chain, and aim the cursor while placing, so they are not
 * free; owner, 2026-12-03, had Shift+W / Shift+S); - and = move a focus ring between the options
 * on the card in view (they were Shift+A and Shift+D until Shift lost every use in VIEW: owner, 2026-12-04, "SHIFT
 * doesnt have a purpose in VIEW mode anymore"); Space presses the option in the
 * ring (the browser's own press of a focused button; hooks/useKeyboard.ts
 * leaves Space alone there); Ctrl+Enter is the bar's main button (HIDE, EDIT,
 * MOVE, CONFIRM; `onHide`). None of them while typing in a field.
 *
 * A flip slides once (owner, 2026-12-03: the current and next card "both
 * blink on and off twice before the switch"). The cause: a flip lights the
 * new card, then the track's smooth scroll reported where it was on the way,
 * the old card until halfway, so the light went back and forth. While a flip
 * slides, the track's scroll no longer picks the card (settledCard).
 *
 * Every card is the same height and the bar never changes size (styles.css,
 * "Deploy cards"), so nothing moves under a finger.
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
import { useCyberspace } from '../../store/useCyberspace'

/** One card: what the pager and the card show, and its controls (`body`). */
export interface DeployCardSpec {
  id: string
  label: string
  icon: LucideIcon
  art: ArtName
  /** The room's red: ROOM and ROOM SIZE. */
  room?: boolean
  /**
   * The colour of the rings this card sets, as a hint (owner, 2026-12-10): FADE
   * START's blue, FADE END's red (lib/palette, styles.css --fade-start,
   * --fade-end), on the pager tile's icon and the line under the card's number.
   */
  tint?: 'fade-start' | 'fade-end'
  /** Does not apply here: kept in its place, dimmed, its reason in its foot. */
  dim?: boolean
  /** A warning this card fixes: a dot on its pager tile. */
  warn?: 'amber' | 'red' | null
  /** The pager's divider before the first card of a group. */
  group?: 'BAG'
  /** A class of its own on the card, for a card laid out its own way (MOVE's arrows: `dcard--moves`). */
  className?: string
  body: ReactNode
}

/** How far a wheel has to turn before it flips a card, and how long one flip holds a trackpad's coast off. */
const WHEEL_STEP = 40
const WHEEL_REST_MS = 260

/** Whether motion is turned down. */
function reducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** Whether a key went to a field: arrows and the deck's keys there are the field's. */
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

/** What a key does to the deck: flip a card, move the focus ring, or press the main button. */
export type DeckKey = { kind: 'flip'; by: 1 | -1 } | { kind: 'focus'; by: 1 | -1 } | { kind: 'hide' }

/**
 * The deck's keys: PageUp / PageDown the card before and after (no Shift;
 * review of #1109), - / = the option before and after on the card in view (no Shift: VIEW's Shift has no use),
 * Ctrl+Enter (Cmd+Enter on a Mac too) the main button. Anything else is not the deck's.
 */
export function deckKey(e: Pick<KeyboardEvent, 'code' | 'shiftKey' | 'ctrlKey' | 'metaKey' | 'altKey'>): DeckKey | null {
  if (e.altKey) return null
  if (e.ctrlKey || e.metaKey) return !e.shiftKey && (e.code === 'Enter' || e.code === 'NumpadEnter') ? { kind: 'hide' } : null
  if (e.shiftKey) return null
  switch (e.code) {
    case 'PageUp': return { kind: 'flip', by: -1 }
    case 'PageDown': return { kind: 'flip', by: 1 }
    case 'Minus': case 'NumpadSubtract': return { kind: 'focus', by: -1 }
    case 'Equal': case 'NumpadAdd': return { kind: 'focus', by: 1 }
    default: return null
  }
}

/**
 * The option the focus ring moves to among `count`, from `at` (-1: none has
 * it yet, so the first going forward, the last going back), round the end.
 * -1 when the card has none.
 */
export function nextFocus(at: number, by: 1 | -1, count: number): number {
  if (count <= 0) return -1
  if (at < 0 || at >= count) return by > 0 ? 0 : count - 1
  return (at + by + count) % count
}

/** A flip under way: the card it goes to, and when to stop waiting for it (a swipe can cut a slide short). */
export interface Aim { i: number; until: number }

/** How long a flip's slide is waited for at most: a card's worth, and a little more for each card further (the status line's arrow jumps across the deck), within a ceiling. */
export const AIM_MS = 900
const AIM_PER_CARD_MS = 150
const AIM_MAX_MS = 3000

/** How long to wait for a slide across `cards` cards. */
export function aimMs(cards: number): number {
  return Math.min(AIM_MAX_MS, AIM_MS + AIM_PER_CARD_MS * Math.max(0, Math.abs(cards) - 1))
}

/**
 * A pointer let go over the deck (a mouse click or a tap on a stepper, a
 * choice or a tile): the button it left focused is let go, so a later Space
 * places as it should instead of pressing that button out of sight. Only a
 * button - or = focused (with its ring) is pressed by Space.
 * True when it let go.
 */
export function pointerBlur(e: { pointerType?: string }, active: Element | null, inDeck: (el: Element) => boolean): boolean {
  if (!e.pointerType || !active || active.tagName !== 'BUTTON' || !inDeck(active)) return false
  ;(active as HTMLElement).blur()
  return true
}

/**
 * The card the track's scroll says is in view, or null while a flip is still
 * sliding to its card (`aim`), which keeps the light on the card it goes to
 * the whole way. The last card's start can lie past the farthest the track
 * scrolls (`max`): it has arrived there. Returns the aim still waited for.
 */
export function settledCard(left: number, step: number, max: number, aim: Aim | null, now: number): { index: number | null; aim: Aim | null } {
  if (aim && now < aim.until) {
    const target = Math.min(aim.i * step, Math.max(0, max))
    return Math.abs(left - target) <= 1 ? { index: aim.i, aim: null } : { index: null, aim }
  }
  return { index: Math.round(left / step), aim: null }
}

/** What the deck's keys act on (DeployCards wires the real ones). */
export interface DeckEnv {
  /** A modal over the bar keeps its own keys. */
  modalUp: () => boolean
  /** Not the bar's keys now (walking, the workshop open: DeployBar deckKeysOff). */
  off?: () => boolean
  /** The main button (Ctrl+Enter); none, and Ctrl+Enter is left alone. */
  hide?: () => void
  flip: (by: 1 | -1) => void
  focus: (by: 1 | -1) => void
}

/**
 * A key down anywhere while the bar is up: the deck's (deckKey) unless it went
 * to a field, a modal is over the bar, or the keys are `off`. A held Ctrl+Enter
 * presses once; held Shift+S flips on through the deck. True when it was the deck's.
 */
export function deckKeyDown(e: Pick<KeyboardEvent, 'code' | 'shiftKey' | 'ctrlKey' | 'metaKey' | 'altKey' | 'target' | 'repeat' | 'preventDefault'>, env: DeckEnv): boolean {
  if (typing(e.target)) return false
  const k = deckKey(e)
  if (!k || env.modalUp() || env.off?.()) return false
  if (k.kind === 'hide') {
    if (!env.hide) return false
    e.preventDefault()
    if (!e.repeat) env.hide()
    return true
  }
  e.preventDefault()
  if (k.kind === 'flip') env.flip(k.by)
  else env.focus(k.by)
  return true
}

/** The options on a card the focus ring visits: its buttons that can be pressed now. */
const OPTIONS = 'button:not(:disabled)'

/**
 * `jump` flips to a card from outside the deck: the status line's arrow, a new
 * `n` each tap. `locked`: the hide is under way, so the cards dim (they still flip).
 */
export function DeployCards({ cards, locked = false, jump = null, onHide, keysOff }: { cards: DeployCardSpec[]; locked?: boolean; jump?: { id: string; n: number } | null; onHide?: () => void; keysOff?: () => boolean }): JSX.Element {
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
    // The card's real width, fractions and all: offsetWidth rounds, and the error grows card by card.
    return first.getBoundingClientRect().width + gap
  }

  // The cards as of this render, for the listeners attached once below (the wheel keeps its sum across renders).
  const cardsRef = useRef(cards)
  cardsRef.current = cards
  const hideRef = useRef(onHide)
  hideRef.current = onHide
  const offRef = useRef(keysOff)
  offRef.current = keysOff
  // A flip sliding to its card: the track's scroll on the way does not pick the card (settledCard).
  const aim = useRef<Aim | null>(null)
  const goTo = useCallback((i: number, smooth = true) => {
    const id = cardsRef.current[i]?.id
    if (!id) return
    setCurrent(id)
    last.current = i
    const t = track.current
    const step = stepPx()
    const slide = smooth && !reducedMotion()
    // The wait grows with how far the track has to slide from where it is now.
    const from = isEl(t) && step > 0 ? t.scrollLeft / step : i
    aim.current = slide ? { i, until: Date.now() + aimMs(Math.ceil(Math.abs(i - from))) } : null
    if (isEl(t) && step > 0 && typeof t.scrollTo === 'function') t.scrollTo({ left: i * step, behavior: slide ? 'smooth' : 'auto' })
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

  // A swipe: the card the track came to rest on is the one in view. A flip's own slide is not a swipe (settledCard).
  const onScroll = (): void => {
    const t = track.current
    const step = stepPx()
    if (!isEl(t) || step <= 0) return
    const seen = settledCard(t.scrollLeft, step, t.scrollWidth - t.clientWidth, aim.current, Date.now())
    aim.current = seen.aim
    const i = seen.index
    if (i !== null && cards[i] && cards[i].id !== current) {
      setCurrent(cards[i].id)
      last.current = i
    }
  }
  // A finger or the mouse on the track takes over from a flip still sliding: its scroll is a swipe again.
  const onTrackPointer = (): void => { aim.current = null }
  // A pointer let go over the deck leaves no button focused out of sight (pointerBlur).
  const onDeckPointerUp = (e: ReactPointerEvent): void => {
    const r = root.current
    pointerBlur(e, typeof document !== 'undefined' ? document.activeElement : null, (el) => isEl(r) && r.contains(el))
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

  // The deck's keys while something is lined up, wherever focus is (but a field): deckKey.
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return
    const active = (): Element | null => (typeof document !== 'undefined' ? document.activeElement : null)
    const env: DeckEnv = {
      modalUp: () => typeof document !== 'undefined' && !!document.querySelector?.('[aria-modal="true"], .modal'),
      off: () => offRef.current?.() === true,
      get hide() { return hideRef.current },
      flip: (by) => {
        // The ring stays on no card left behind: Space places again until - or = picks an option on the new one.
        const r = root.current
        const a = active()
        if (isEl(r) && isEl(a) && r.contains(a)) a.blur()
        goTo(flipTo(last.current, by, cardsRef.current.length))
      },
      focus: (by) => {
        const t = track.current
        const card = isEl(t) ? t.querySelector<HTMLElement>(`[data-card-i="${last.current}"]`) : null
        if (!card) return
        const options = Array.from(card.querySelectorAll<HTMLElement>(OPTIONS))
        const a = active()
        const i = nextFocus(isEl(a) ? options.indexOf(a) : -1, by, options.length)
        // preventScroll: the track stays where its card is; the ring shows by :focus-visible (styles.css, "Deploy cards").
        if (i >= 0) options[i].focus({ preventScroll: true, focusVisible: true } as FocusOptions)
      },
    }
    const onKey = (e: KeyboardEvent): void => { deckKeyDown(e, env) }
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
    // Against the card a flip went to, which a render may not have caught up with yet.
    if (Number.isFinite(i) && i !== last.current) goTo(i, false)
  }

  // A change of card is said once, politely.
  live.current = shown ? `${shown.label}, ${index + 1} of ${cards.length}` : ''

  return (
    <div ref={root} className={`dcards${locked ? ' dcards--locked' : ''}`} aria-roledescription="carousel" aria-label="Settings" onKeyDown={onKeyDown} onPointerUp={onDeckPointerUp} onPointerCancel={onDeckPointerUp}>
      <div ref={pager} className="dcards__pager" role="tablist" aria-label="Cards">
        {cards.map((c, i) => (
          <PagerTile key={c.id} card={c} on={i === index} first={!!c.group && (i === 0 || cards[i - 1].group !== c.group)} onPick={() => goTo(i)} />
        ))}
      </div>
      {/* While it hides, every control on the cards is disabled (a fieldset does that for all of them); they still flip. */}
      <fieldset ref={track} className="dcards__track" disabled={locked} onScroll={onScroll} onFocus={onFocus} onPointerDown={onTrackPointer} onTouchStart={onTrackPointer}>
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
        className={`dcards__tile${on ? ' is-on' : ''}${card.dim ? ' is-dim' : ''}${card.room ? ' is-room' : ''}${card.tint ? ` is-${card.tint}` : ''}`}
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

/** The deck's keys, printed on a wide screen beside the card's place, and spelled out in its tooltip. */
export const DECK_KEYS = 'PGUP PGDN'
/** The option keys, printed the same way after the paging keys (on a card of one, alone). */
export const OPTION_KEYS = '- ='
export const DECK_KEYS_TIP = 'PageUp / PageDown: card before / after. - / =: pick an option. Space: press it. Ctrl+Enter: HIDE'

function Card({ card, i, n, current }: { card: DeployCardSpec; i: number; n: number; current: boolean }): JSX.Element {
  const Art = CARD_ART[card.art]
  // Over MAIN (store/mainPlace.ts) MAIN's own keys hold PageUp, PageDown, - and =: their prints would promise nothing.
  const overMain = useCyberspace((s) => s.placeAim !== null)
  return (
    <section
      className={`dcard chamfered${card.className ? ` ${card.className}` : ''}${current ? ' is-current' : ''}${card.dim ? ' is-dim' : ''}${card.room ? ' is-room' : ''}${card.tint ? ` is-${card.tint}` : ''}`}
      data-card-i={i}
      role="group"
      aria-roledescription="card"
      aria-label={`${card.label}, ${i + 1} of ${n}`}
    >
      <div className="dcard__art chamfered" aria-hidden="true"><Art /></div>
      <div className="dcard__head">
        <span className="dcard__label">{card.label}</span>
        {/* A deck of one card (SELECT picking the endpoint, or any mode with a single card) has nowhere to page to: no count, no keys. */}
        {/* The paging keys boxed, as every printed key is (terrain/TerrainKey.tsx), with a mouse only (styles.css). */}
        {n > 1 && <span className="dcard__n">{i + 1}/{n}</span>}
        {/* The option keys (- =) after them, on every card: a card of one still has options to pick. */}
        {!overMain && <span className="dcard__keys" title={DECK_KEYS_TIP}>{(n > 1 ? `${DECK_KEYS} ${OPTION_KEYS}` : OPTION_KEYS).split(' ').map((k) => <kbd key={k} className="dcard__key">{k}</kbd>)}</span>}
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
