/**
 * SurveyCard.tsx - the survey card (owner, 2026-11-27: "i want the card to
 * have a distinct look like the blueprint does"). The blueprint's EXAMINE is
 * a blue drafting sheet; this is a geologist's field card: warm dark earth,
 * amber and copper ink, a core sample of the chunk's layers across the top,
 * a SURVEYED stamp with the date, topographic contour lines faint behind the
 * data, and every number in monospace. Drawn from field notebooks, assay
 * reports and core logs (references in the PR).
 *
 * What it says (lib/terrain/assay.ts): the ground type with its signature
 * rock, the hardness (terrain K out of 16; on revision 4 and 5 ground |K - 8| out
 * of 8, DECK-0009 §3.9), a gentle line for each recipe
 * block here, then every kind in the chunk, rarest first, with how many you
 * MINED here and how many are LEFT, and under its name how many of what is
 * left you could see without digging and how many are buried (owner,
 * 2026-11-28: "surely they arent always one or the other"): "2 visible ·
 * 5 buried", "all visible" or "all buried". A block beside air that is
 * closed off from the outside, or on the chunk's edge against the next
 * chunk's rock, is buried (lib/terrain/assay.ts). A list only, never where:
 * the finding stays yours. A tap or a slide across the core reads out each
 * layer's kind (Core, below).
 *
 * Live (owner, 2026-11-28: "can we make the card live update how many of the
 * blocks in the chunk you've mined and how many are left total?"): while it is
 * open it counts again whenever the chunk changes, at most four times a second
 * (surveyCardState.ts watchCard). The numbers sit in fixed columns in tabular
 * figures, and a kind mined out stays on the list at 0 until the card closes,
 * so nothing on it moves.
 *
 * STAY IN THIS CHUNK, at the top (owner, 2026-11-28: walking into the next
 * chunk by accident while digging this one for a resource): a switch that
 * holds you inside this chunk's edge while it is on (terrain/chunkStay.ts),
 * in TERRAIN's mint, the colour of the wall it raises. Only for the chunk you
 * stand in; never offered during the tutorial's tour.
 *
 * Starred (owner, 2026-11-28: "How can we provide a UI UX to save and star
 * this chunk so that I can find it later"): the star in the head saves the
 * chunk, with this card as it is now, to your saved chunks (MINING's SAVED
 * CHUNKS, store/starredChunks.ts); tapped again it comes off, with an UNDO.
 * The line under the head says where the chunk is with you, always one
 * line high whatever it says: a card with a rare find (Glowcore, Cinderrock
 * and the rare band) asks you to star it, and the star glows until you do.
 * While a saved chunk's card is open, what it counts is kept with the star.
 *
 * A plot (DECK-0009 §3.10a: a chunk developed instead of surveyed, its base
 * open ground for you) has no ground type and no hardness: the card says
 * "Ground: open (developed)", stamps it DEVELOPED, and lists only the blocks
 * people placed there.
 *
 * It closes by the shared ✕, a tap outside it or Esc (hud/modalStack.tsx). Opened from the ULTRASURVEY report
 * (terrain/UltraReport.tsx, a FIND tapped), BACK at the head's start goes back to the report; the ✕ closes both.
 */

import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { ChevronLeft, LandPlot, Layers, Lock, LockOpen, Pickaxe, ScrollText, Star, Undo2 } from 'lucide-react'
import { ModalClose } from '../hud/ui/ModalClose'
import { Chamfer } from '../hud/ui/Chamfer'
import { Stacked, useModalStack } from '../hud/modalStack'
import { useTerrain } from '../store/useTerrain'
import { blockKind } from '../lib/terrain/blocks'
import { coreLayers, coreSliceAt, hardnessLine, hardnessScale, type CardRow, type SurveyCardData } from '../lib/terrain/assay'
import { backToReport, cardFor, closeSurveyCard, stampDate, useSurveyCard, watchCard, type CardFor } from './surveyCardState'
import { Swatch } from './Swatch'
import { chunkHere, leaveStay, stayIn, useChunkStay, useStayKey } from './chunkStay'
import { useTutorial } from '../store/useTutorial'
import { findsHere, promptFinds, snapshotOf } from '../lib/terrain/starredChunk'
import { refreshSnapshot, starChunkWhy, undoRemove, unstarChunk, useStarredChunks } from '../store/starredChunks'
import { openSavedChunks } from './savedChunksUi'
import { BRIEF_TOAST_MS, useToast } from '../store/useToast'

const count = (n: number): string => n.toLocaleString('en-US')

/** While a saved chunk's card is open and you mine, its kept card is brought up to date at most this often (and as it closes). */
export const SNAPSHOT_EVERY_MS = 10_000

/** The line over the lists: "Mined: 214 · Left: 31,902". */
export function tallyLine(mined: number, left: number): string {
  return `Mined: ${count(mined)} · Left: ${count(left)}`
}

/** A plot's ground, as the card says it (DECK-0009 §3.10a): a label and a value. */
export const PLOT_LABEL = 'Ground:'
export const PLOT_VALUE = 'open (developed)'

/** The line under a kind's name: "2 visible · 5 buried", "all visible" or "all buried"; "none left" once it is all gone. */
export function visibilityLine(visible: number, buried: number): string {
  if (visible + buried === 0) return 'none left'
  if (buried === 0) return 'all visible'
  if (visible === 0) return 'all buried'
  return `${count(visible)} visible · ${count(buried)} buried`
}

/** A kind's line inside its row: swatch, name, leader, MINED, LEFT, and how much shows, then `more` on that line (the ULTRASURVEY report's FIND groups reuse it). */
export function RowCells({ row, more }: { row: CardRow; more?: string }): JSX.Element {
  const mark = row.count === 0 ? 'is-gone' : row.visible === 0 ? 'is-buried' : row.buried === 0 ? 'is-visible' : 'is-some'
  return (
    <>
      <Chamfer size={34}><Swatch id={row.id} size={24} /></Chamfer>
      <span className="survey-row__name">{row.name}</span>
      <span className="survey-row__leader" aria-hidden />
      <span className={`survey-row__mined${row.mined > 0 ? '' : ' is-none'}`} aria-label={`${count(row.mined)} mined`}>{row.mined > 0 ? count(row.mined) : '-'}</span>
      <span className="survey-row__count" aria-label={`${count(row.count)} left`}>{count(row.count)}</span>
      <span className={`survey-row__seen ${mark}`}>{more ? `${visibilityLine(row.visible, row.buried)} · ${more}` : visibilityLine(row.visible, row.buried)}</span>
    </>
  )
}

export function Row({ row }: { row: CardRow }): JSX.Element {
  return <li className={`survey-row${row.prized ? ' is-prized' : ''}`}><RowCells row={row} /></li>
}

/** The star in a card's head (or on a report's FIND): on, the chunk comes off your saved chunks; off, it is saved with its card as it is now. */
export function toggleChunkStar(key: string, card: SurveyCardData, at: number | null): void {
  if (useStarredChunks.getState().keys.has(key)) { unstarChunk(key); return }
  const why = starChunkWhy(key, snapshotOf(card, at))
  if (why === 'full') useToast.getState().show({ label: 'No room left in your saved chunks', meta: 'They fill one private record. Remove one in SAVED CHUNKS to star this one.', mark: 'star', ms: BRIEF_TOAST_MS })
  else if (why === 'no-identity') useToast.getState().show({ label: 'Sign in to save chunks', meta: 'A saved chunk is kept for the identity you are signed in as.', mark: 'star', ms: BRIEF_TOAST_MS })
}

/** A list's heading, with the two columns' names over the numbers. */
/**
 * The hardness row: a heat bar, the number and its scale. Revisions 2 and 3
 * show terrain K of the costliest cube, out of 16; revisions 4 and 5 show hardness
 * folded, |K - 8| of the most extreme cube, out of 8 (DECK-0009 §3.9), the
 * number its rare band reads. Neither says which cube.
 */
export function HardnessRow({ h }: { h: SurveyCardData['hardness'] }): JSX.Element {
  const { max, average } = hardnessScale(h?.folded)
  return (
    <div className="survey-card__hardness">
      <span className="survey-card__label">HARDNESS</span>
      {h ? (
        <>
          <span className={`survey-meter${h.folded ? ' is-folded' : ''}`} role="meter" aria-valuemin={0} aria-valuemax={max} aria-valuenow={h.max} aria-label={`Hardness ${h.max} of ${max}`}>
            {Array.from({ length: max }, (_, i) => <span key={i} className={`survey-meter__cell${i < h.max ? ' is-on' : ''}${i === average - 1 ? ' is-mean' : ''}`} />)}
          </span>
          <span className="survey-card__value survey-card__value--num">{h.max}<small> / {max}</small></span>
        </>
      ) : <span className="survey-card__value">Not known</span>}
    </div>
  )
}

export function Section({ name, star = false }: { name: string; star?: boolean }): JSX.Element {
  return (
    <h3 className={`survey-card__section${star ? ' has-star' : ''}`}>
      <span>{name}</span>
      <span className="survey-card__rule" aria-hidden />
      <span className="survey-card__section-n">MINED</span>
      <span className="survey-card__section-n">LEFT</span>
    </h3>
  )
}

/** The caption the readout shows while no slice is picked. */
export const CORE_CAPTION = 'Core sample: this chunk\'s 32 layers'

type BandEvent = ReactPointerEvent<HTMLDivElement>

/**
 * The chunk's 32 layers as a drilled core lying in its tray, top of the chunk
 * on the left as a core log reads: each slice the kind that layer is mostly
 * made of, a layer that is mostly open space hatched (a core's lost length).
 *
 * A finger tapped or slid across it (a mouse hovered or dragged) picks the
 * slice under it, lit, and the line above the core reads it out: its swatch,
 * "Layer 7: Cinderrock" or "Layer 12: mostly open". The pointer is captured,
 * so a slide keeps its slice past either end; touch-action is none on the core
 * alone, so the card still scrolls everywhere else. The line keeps its height
 * whatever it says, and shows the caption while no slice is picked. A slider
 * to the keyboard and a screen reader: arrows, Home and End move along it.
 * It says no more than the colours do.
 */
export function Core({ strata }: { strata: Uint8Array }): JSX.Element {
  const layers = useMemo(() => coreLayers(strata), [strata])
  const [active, setActive] = useState<number | null>(null)
  // Where the keyboard is along the core, kept while nothing is picked, so focus comes back to the same slice.
  const [pos, setPos] = useState(0)
  const dragging = useRef<number | null>(null)
  const pick = (i: number): void => { setActive(i); setPos(i) }
  const at = (e: BandEvent): number => {
    const r = e.currentTarget.getBoundingClientRect()
    return coreSliceAt(e.clientX, r.left, r.width, layers.length)
  }
  const onPointerDown = (e: BandEvent): void => {
    dragging.current = e.pointerId
    try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* a pointer already gone */ }
    pick(at(e))
  }
  const onPointerMove = (e: BandEvent): void => {
    if (dragging.current === e.pointerId || (dragging.current === null && e.pointerType === 'mouse')) pick(at(e))
  }
  const onPointerEnd = (e: BandEvent): void => {
    if (dragging.current !== e.pointerId) return
    dragging.current = null
    try { e.currentTarget.releasePointerCapture(e.pointerId) } catch { /* released already */ }
  }
  // A mouse leaving lets go of its slice; a finger lifted keeps its slice up to read until focus moves on.
  const onPointerLeave = (e: BandEvent): void => {
    if (dragging.current === null && e.pointerType === 'mouse') setActive(null)
  }
  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>): void => {
    const from = active ?? pos
    const last = layers.length - 1
    const to = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? from + 1
      : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? from - 1
        : e.key === 'Home' ? 0
          : e.key === 'End' ? last
            : null
    if (to === null) return
    e.preventDefault()
    pick(Math.min(last, Math.max(0, to)))
  }
  const shown = active === null ? null : layers[active]
  const now = layers[active ?? pos]
  return (
    <div className="survey-card__tray">
      <span className={`survey-card__readout${shown ? ' is-active' : ''}`} aria-hidden>
        {shown ? (
          <>
            {shown.id ? <Swatch id={shown.id} size={12} /> : <span className="survey-card__readout-open" />}
            <span className="survey-card__readout-line">{shown.line}</span>
          </>
        ) : <span className="survey-card__readout-line">{CORE_CAPTION}</span>}
      </span>
      <div
        className="survey-card__core"
        role="slider"
        tabIndex={0}
        aria-label={CORE_CAPTION}
        aria-orientation="horizontal"
        aria-valuemin={1}
        aria-valuemax={layers.length}
        aria-valuenow={now.layer}
        aria-valuetext={now.line}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        onLostPointerCapture={onPointerEnd}
        onPointerLeave={onPointerLeave}
        onFocus={() => setActive((a) => (a === null ? pos : a))}
        onBlur={() => { dragging.current = null; setActive(null) }}
        onKeyDown={onKeyDown}
      >
        {layers.map(({ id }, i) => {
          const k = id ? blockKind(id) : null
          const cls = `survey-band${k ? '' : ' is-open'}${i === active ? ' is-active' : ''}`
          return <span key={i} className={cls} style={k ? ({ '--band': k.color, '--band-edge': k.edge } as CSSProperties) : undefined} />
        })}
      </div>
      <span className="survey-card__tray-labels" aria-hidden><span>TOP</span><span>BOTTOM</span></span>
    </div>
  )
}

/** The words under STAY IN THIS CHUNK, by state: on, offered, or not here. */
export const STAY_ON = 'The edge holds you while you dig. Tap to let go.'
export const STAY_OFF = 'Hold yourself inside this chunk while you dig.'
export const STAY_AWAY = 'Walk into this chunk to stay in it.'

/**
 * STAY IN THIS CHUNK: a switch row, the lock's icon in a chamfer, its name and
 * one line, and the switch. Its height is the same in every state, so nothing
 * on the card moves when it is flipped.
 */
export function StayRow({ chunk }: { chunk: string }): JSX.Element {
  const stay = useStayKey()
  // Where you stand changes only on a crossing (chunkStay.ts), so this re-renders only then.
  const here = useChunkStay((s) => s.here) ?? chunkHere()
  const on = stay === chunk
  const away = !on && here !== chunk
  const flip = (): void => { if (on) leaveStay(); else stayIn(chunk) }
  return (
    <button
      type="button"
      className={`survey-stay${on ? ' is-on' : ''}`}
      role="switch"
      aria-checked={on}
      disabled={away}
      onClick={flip}
    >
      <span className="survey-stay__icon" aria-hidden>{on ? <Lock size={16} strokeWidth={2.25} /> : <LockOpen size={16} strokeWidth={2.25} />}</span>
      <span className="survey-stay__text">
        <span className="survey-stay__name">STAY IN THIS CHUNK</span>
        <span className="survey-stay__line">{on ? STAY_ON : away ? STAY_AWAY : STAY_OFF}</span>
      </span>
      <span className="survey-stay__switch" aria-hidden><span className="survey-stay__knob" /></span>
    </button>
  )
}

/**
 * The star's line, under the card's head: one line high in every state, so
 * starring never moves the card. A rare find asks to be starred; a starred
 * chunk says where to find it again; one just taken off offers UNDO.
 */
export function StarLine({ chunk, rare, starred, removed }: { chunk: string; rare: string | null; starred: boolean; removed: boolean }): JSX.Element {
  let body: JSX.Element
  if (removed && !starred) {
    body = <><span className="survey-star__words">Taken off your saved chunks.</span><button type="button" className="survey-star__undo" onClick={() => undoRemove()}><Undo2 size={12} strokeWidth={2.25} aria-hidden />UNDO</button></>
  } else if (starred) {
    body = <><span className="survey-star__words">{rare ? `${rare} Saved: ` : 'Saved: '}</span><button type="button" className="survey-star__link" onClick={() => openSavedChunks(chunk)}>SAVED CHUNKS</button></>
  } else {
    body = <span className="survey-star__words">{rare ? `${rare} Star this chunk to find it again.` : 'Star this chunk to find it again.'}</span>
  }
  return <p className={`survey-star${rare && !starred && !removed ? ' is-asking' : ''}${starred ? ' is-starred' : ''}`} role="status">{body}</p>
}

export function SurveyCard(): JSX.Element | null {
  const key = useSurveyCard((s) => s.open)
  const fromReport = useSurveyCard((s) => s.report !== null)
  const owns = useTerrain((s) => !!s.inventory.compiler)
  const touring = useTutorial((s) => s.active)
  const starred = useStarredChunks((s) => !!key && s.keys.has(key))
  const removed = useStarredChunks((s) => !!key && s.removed?.entry.c === key)
  // Leaving TERRAIN takes the card with it.
  useEffect(() => () => closeSurveyCard(), [])
  // One pass over the chunk as it opens, at the revision you see it at (kept per chunk and version: lib/terrain/assay.ts
  // chunkAssay), never per frame. The ground is read through groundFor, which may wait on the blocks worker. While it is
  // open, counted again when the chunk changes (watchCard: at most four times a second), one count at a time.
  const [got, setGot] = useState<{ key: string; card: CardFor } | null>(null)
  useEffect(() => {
    if (!key) { setGot(null); return }
    let live = true
    let busy = false
    let again = false
    // Every kind the open card has listed stays listed, at 0 once it is all gone, so no row jumps off it.
    const shown = new Set<number>()
    let latest: CardFor | null = null
    let keptAt = 0
    const keep = (): void => {
      keptAt = Date.now()
      if (latest && useStarredChunks.getState().keys.has(key)) refreshSnapshot(key, snapshotOf(latest.card, latest.at))
      latest = null
    }
    const recount = (): void => {
      if (busy) { again = true; return }
      busy = true
      const done = (): void => {
        busy = false
        if (live && again) { again = false; recount() }
      }
      void cardFor(key, shown).then((card) => {
        if (!live) return
        if (card) for (const r of [...card.card.finds, ...card.card.common]) shown.add(r.id)
        // A saved chunk keeps its card as you see it now: at most once every SNAPSHOT_EVERY_MS while you mine
        // (never the whole list per block), and the last count as the card closes. Never a write to the relay by itself.
        if (card) { latest = card; if (Date.now() - keptAt >= SNAPSHOT_EVERY_MS) keep() }
        setGot(card ? { key, card } : null)
        done()
      }, () => { if (live) setGot(null); done() })
    }
    recount()
    const stop = watchCard(key, recount)
    return () => { live = false; stop(); keep() }
  }, [key, owns])
  // On the Escape stack only while the card is drawn: one that could not be read never swallows Esc (review of #956).
  const shown = !!key && !!got && got.key === key
  useModalStack(shown, closeSurveyCard)
  if (!shown) return null
  const { card, at, revision, plot } = got.card
  const date = stampDate(at)
  const stampWord = plot ? 'DEVELOPED' : 'SURVEYED'
  const h = card.hardness
  const rareRows = promptFinds(card)
  const rare = rareRows.length ? findsHere(rareRows) : null
  const toggleStar = (): void => { toggleChunkStar(key, card, at) }
  return (
    <Stacked>
      <div className="modal survey-modal" role="dialog" aria-modal="true" aria-label="Survey card" onPointerDown={closeSurveyCard}>
        <div className="survey-card" onPointerDown={(e) => e.stopPropagation()}>
          <div className="survey-card__head">
            {fromReport
              ? <button type="button" className="saved-back survey-card__back" onClick={backToReport} aria-label="Back to the ULTRASURVEY report" title="Back"><ChevronLeft size={16} strokeWidth={2.25} aria-hidden />BACK</button>
              : <ScrollText size={16} strokeWidth={2} aria-hidden />}
            <h2>FIELD SURVEY</h2>
            <button
              type="button"
              className={`survey-card__star${starred ? ' is-on' : ''}${rare && !starred ? ' is-asking' : ''}`}
              onClick={toggleStar}
              aria-pressed={starred}
              aria-label={starred ? 'Starred: tap to take it off your saved chunks' : 'Star this chunk to find it again'}
              title={starred ? 'Starred: tap to take it off your saved chunks' : 'Star this chunk to find it again'}
            >
              <Star size={15} strokeWidth={2.25} aria-hidden fill={starred ? 'currentColor' : 'none'} />
            </button>
            <ModalClose onClose={closeSurveyCard} title="Close (G or Esc)" />
          </div>
          <StarLine chunk={key} rare={rare} starred={starred} removed={removed} />
          <div className="survey-card__body">
            {!touring && <StayRow chunk={got.key} />}
            <Core strata={card.strata} />
            <div className="survey-card__facts">
              <div className="survey-card__ground">
                {plot ? <Chamfer size={44}><LandPlot size={22} strokeWidth={1.75} aria-hidden /></Chamfer>
                  : card.ground ? <Chamfer size={44}><Swatch id={card.ground.rock} size={30} /></Chamfer> : <Chamfer size={44}><Layers size={22} strokeWidth={1.75} aria-hidden /></Chamfer>}
                {plot ? (
                  <span className="survey-card__fact">
                    <span className="survey-card__label">{PLOT_LABEL}</span>
                    <span className="survey-card__value">{PLOT_VALUE}</span>
                  </span>
                ) : (
                  <span className="survey-card__fact">
                    <span className="survey-card__label">Ground type:</span>
                    <span className="survey-card__value">{card.ground ? card.ground.name : 'Unknown'}</span>
                  </span>
                )}
              </div>
              <span className="survey-card__stamp" aria-label={`${plot ? 'Developed' : 'Surveyed'} ${date}`}><span className="survey-card__stamp-word">{stampWord}</span><span className="survey-card__stamp-date">{date}</span></span>
            </div>
            {!plot && <HardnessRow h={h} />}
            {!plot && h && <p className="survey-card__sub">{hardnessLine(h.max, h.folded)}</p>}

            {card.notes.length > 0 && (
              <ul className="survey-card__notes">
                {card.notes.map((n) => <li key={n}><Pickaxe size={13} strokeWidth={2.25} aria-hidden />{n}</li>)}
              </ul>
            )}

            <p className="survey-card__tally">{tallyLine(card.minedTotal, card.total)}</p>
            <Section name="FINDS" />
            {card.finds.length > 0
              ? <ul className="survey-card__list">{card.finds.map((r) => <Row key={r.id} row={r} />)}</ul>
              : <p className="survey-card__empty">None.</p>}
            <Section name="COMMON MATERIALS" />
            {card.common.length > 0
              ? <ul className="survey-card__list">{card.common.map((r) => <Row key={r.id} row={r} />)}</ul>
              : <p className="survey-card__empty">Open space.</p>}
            <p className="survey-card__foot"><span>Survey material audit.</span><span>{plot ? 'Open ground' : `Ground revision ${revision}`}</span></p>
          </div>
        </div>
      </div>
    </Stacked>
  )
}
