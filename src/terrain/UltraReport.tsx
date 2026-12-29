/**
 * UltraReport.tsx - the ULTRASURVEY report (owner, 2026-12-29: "when we do an ultrasurvey, we need a new field survey
 * card that covers all 27 chunks. I think it should basically aggregate the common materials, and then list the FINDS
 * and show a small 27-chunk diagram highlighing the block that FIND is in. Next to it should be a button to Star that
 * chunk so you can add it to your saved chunks. Tapping on any FIND will take you to that chunk's individual field
 * survey card with a back button to get back to the ultrasurvey summary. FINDS are not aggregated ... The ultrasurvey
 * report should have a cube graphic with dark cubes to indicate any chunks that are not yet scanned.")
 *
 * It is the field survey card (terrain/SurveyCard.tsx): the same paper, ink, rows, sections and close, in its state
 * (terrain/surveyCardState.ts useSurveyCard `report`), counted from each chunk's own card (lib/terrain/ultraReport.ts).
 *   - The cubes: the side x side x side chunks round you, seen from above at an angle (hud/chunkCube.ts, the shape of
 *     the HUD's cluster, turned so every chunk stands apart), each scanned one lit, each not yet scanned dark, yours edged in white; beside them how many
 *     are surveyed.
 *   (Order, owner 2026-12-29 "aggregate the common materials, and then list the FINDS": COMMON MATERIALS first.)
 *   - FINDS: one row for each find in each chunk, never summed: a small copy of the cubes with only its chunk lit, the
 *     find's own row, and the star that saves that chunk (store/starredChunks.ts, the card's own star). A tap on the
 *     row opens that chunk's card over the report, with BACK to it.
 *   - COMMON MATERIALS: each kind summed over every scanned chunk.
 * Where it opens: by itself once an ULTRASURVEY's surveys are done, by the ULTRASURVEY button's tap and the kind's
 * report key in its seat (store/useSeatUtility.ts openReportHere). It closes by the ✕, a tap outside it or Esc, and
 * that key again. No instructions on it.
 */

import { useEffect, useState } from 'react'
import { SatelliteDish, Star } from 'lucide-react'
import { ModalClose } from '../hud/ui/ModalClose'
import { Stacked, useModalStack } from '../hud/modalStack'
import { REPORT_VIEW, cubesBox, cubesOf } from '../hud/chunkCube'
import { useTerrain } from '../store/useTerrain'
import { useShip } from '../store/useShip'
import { useStarredChunks } from '../store/starredChunks'
import type { UltraReportData, ReportFind } from '../lib/terrain/ultraReport'
import { closeSurveyCard, openFromReport, reportFor, useSurveyCard, watchReport } from './surveyCardState'
import { RowCells, Row, Section, tallyLine, toggleChunkStar } from './SurveyCard'
import { keyLabel } from '../store/seatKeys'

/** How a cube is drawn: lit (scanned), dark (not yet scanned), or none (no chunk there: past the edge of space). */
export type CubeLook = 'lit' | 'dark' | 'none'

/** The cubes' sizes: the report's large picture and a FIND's small one (side, and the step between cubes). */
const BIG = { u: 15, step: 23 }
const SMALL = { u: 13, step: 18 }

/**
 * The side x side x side chunks as cubes: `looks` by cell (lit, dark or none), `here` edged in white, `pick` the one
 * lit alone (a FIND's chunk: every other cube only a faint outline). Their faces in three tones, as lit from above.
 */
export function ChunkCubes({ side, looks, here, pick, small = false }: { side: number; looks?: readonly CubeLook[]; here?: number; pick?: number; small?: boolean }): JSX.Element {
  const { u, step } = small ? SMALL : BIG
  const cubes = cubesOf(side, u, step, REPORT_VIEW)
  return (
    <svg className={`ureport-cubes${small ? ' is-small' : ''}`} viewBox={cubesBox(side, u, step, 3, REPORT_VIEW)} aria-hidden>
      {cubes.map((c) => {
        const look = pick !== undefined ? (c.i === pick ? 'pick' : 'faint') : looks?.[c.i] ?? 'none'
        return (
          <g key={c.i} className={`ureport-cube is-${look}${c.i === here ? ' is-here' : ''}`} data-cell={c.i}>
            {c.faces.map((f, k) => <polygon key={k} className={`ureport-cube__f${k}`} points={f} />)}
          </g>
        )
      })}
    </svg>
  )
}

/** One FIND: its chunk's small cubes, its row, its chunk's star. A tap on the row opens that chunk's card. */
export function FindRow({ f, side, starred }: { f: ReportFind; side: number; starred: boolean }): JSX.Element {
  return (
    <li className={`ureport-find${f.row.prized ? ' is-prized' : ''}`}>
      <button type="button" className={`survey-row ureport-find__open${f.row.prized ? ' is-prized' : ''}`} onClick={() => openFromReport(f.key)} aria-label={`${f.row.name}: its chunk's field survey`}>
        <ChunkCubes side={side} pick={f.cell} small />
        <RowCells row={f.row} />
      </button>
      <button
        type="button"
        className={`survey-card__star ureport-find__star${starred ? ' is-on' : ''}`}
        onClick={() => toggleChunkStar(f.key, f.card, f.at)}
        aria-pressed={starred}
        aria-label={starred ? 'Starred: tap to take its chunk off your saved chunks' : 'Star its chunk to find it again'}
        title={starred ? 'Starred' : 'Star this chunk'}
      >
        <Star size={14} strokeWidth={2.25} aria-hidden fill={starred ? 'currentColor' : 'none'} />
      </button>
    </li>
  )
}

export function UltraReport(): JSX.Element | null {
  const report = useSurveyCard((s) => s.report)
  const covered = useSurveyCard((s) => s.open !== null)
  const side = useSurveyCard((s) => s.side)
  const owns = useTerrain((s) => !!s.inventory.compiler)
  const starred = useStarredChunks((s) => s.keys)
  const reportKey = useShip((s) => s.seated?.ultrasurvey?.reportKey)
  // Leaving TERRAIN takes it with it.
  useEffect(() => () => closeSurveyCard(), [])
  // Counted as it opens, chunk by chunk from each one's own card (kept per chunk and version), and again when any of its
  // chunks changes or is surveyed (watchReport), one count at a time; kept while a FIND's card covers it, for BACK.
  const [got, setGot] = useState<{ report: string; data: UltraReportData } | null>(null)
  useEffect(() => {
    if (!report) { setGot(null); return }
    let live = true
    let busy = false
    let again = false
    const recount = (): void => {
      if (busy) { again = true; return }
      busy = true
      const done = (): void => {
        busy = false
        if (live && again) { again = false; recount() }
      }
      void reportFor(report, side).then((data) => {
        if (!live) return
        setGot(data ? { report, data } : null)
        done()
      }, () => { if (live) setGot(null); done() })
    }
    recount()
    const stop = watchReport(report, side, recount)
    return () => { live = false; stop() }
  }, [report, side, owns])
  const shown = !!report && !covered && !!got && got.report === report
  useModalStack(shown, closeSurveyCard)
  if (!shown) return null
  const d = got.data
  const looks: CubeLook[] = d.cells.map((c) => (!c.key ? 'none' : c.scanned ? 'lit' : 'dark'))
  const n = side * side * side
  return (
    <Stacked>
      <div className="modal survey-modal" role="dialog" aria-modal="true" aria-label="Ultrasurvey report" onPointerDown={closeSurveyCard}>
        <div className="survey-card ureport" onPointerDown={(e) => e.stopPropagation()}>
          <div className="survey-card__head">
            <SatelliteDish size={16} strokeWidth={2} aria-hidden />
            <h2>ULTRASURVEY</h2>
            <span className="ureport__head-gap" />
            <ModalClose onClose={closeSurveyCard} title={reportKey ? `Close (${keyLabel(reportKey)} or Esc)` : 'Close (Esc)'} />
          </div>
          <div className="survey-card__body">
            <div className="survey-card__tray ureport__tray">
              <ChunkCubes side={side} looks={looks} here={d.middle} />
              <span className="ureport__count">
                <span className="survey-card__label">SURVEYED</span>
                <span className="survey-card__value survey-card__value--num" aria-label={`${d.scanned} of ${n} chunks surveyed`}>{d.scanned}<small> / {n}</small></span>
                <span className="survey-card__label">FINDS</span>
                <span className="survey-card__value survey-card__value--num">{d.finds.length}</span>
              </span>
            </div>
            <p className="survey-card__tally">{tallyLine(d.minedTotal, d.total)}</p>
            <Section name="COMMON MATERIALS" />
            {d.common.length > 0
              ? <ul className="survey-card__list">{d.common.map((r) => <Row key={r.id} row={r} />)}</ul>
              : <p className="survey-card__empty">{d.scanned > 0 ? 'Open space.' : 'None.'}</p>}
            <Section name="FINDS" star />
            {d.finds.length > 0
              ? <ul className="survey-card__list">{d.finds.map((f) => <FindRow key={`${f.key}|${f.row.id}`} f={f} side={side} starred={starred.has(f.key)} />)}</ul>
              : <p className="survey-card__empty">None.</p>}
            <p className="survey-card__foot"><span>Survey material audit.</span><span>{`${side} x ${side} x ${side} chunks`}</span></p>
          </div>
        </div>
      </div>
    </Stacked>
  )
}
