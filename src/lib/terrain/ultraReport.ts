/**
 * ultraReport.ts - what the ULTRASURVEY report says (owner, 2026-12-29: "when we do an ultrasurvey, we need a new field
 * survey card that covers all 27 chunks. I think it should basically aggregate the common materials, and then list the
 * FINDS and show a small 27-chunk diagram highlighing the block that FIND is in ... FINDS are not aggregated"). The card
 * is terrain/UltraReport.tsx, its state terrain/surveyCardState.ts; each chunk's own card is lib/terrain/assay.ts's.
 *
 * - The chunks: the side x side x side block round a middle one, each in its cell (x, then y, then z, as the HUD's
 *   cluster places them: store/useSeatUtility.ts cellIndex). A chunk is scanned when it has a survey card for you.
 * - COMMON MATERIALS: each kind summed over every scanned chunk (LEFT, MINED, visible and buried), rarest first.
 * - FINDS: one row for each kind in each chunk, never summed, rarest first, then by the chunk's cell; and the same rows
 *   grouped by kind (owner, 2026-12-29, round 2: "it summarizes each one by block type"), one group per kind, rarest
 *   first (assay.ts RARITY: the rare band, then rarer to commoner), each with its totals and its chunks.
 * Nothing here reads the field: it only adds up cards.
 */

import { rankOf, type CardRow, type SurveyCardData } from './assay'

/** One chunk of the report: its key (null where no chunk is loaded), whether it is scanned, and its card once counted. */
export interface ReportCell { key: string | null; scanned: boolean; card: SurveyCardData | null; at: number | null }

/** One FIND: the chunk it is in (its key and cell) and its row from that chunk's card. */
export interface ReportFind { key: string; cell: number; row: CardRow; card: SurveyCardData; at: number | null }

/** One kind's FINDS: its totals over its chunks (LEFT, MINED, visible and buried) and each chunk's own row, by cell. */
export interface FindGroup { id: number; total: CardRow; chunks: ReportFind[] }

/** The report, ready to draw. */
export interface UltraReportData {
  /** Every cell, scanned or not. */
  cells: ReportCell[]
  /** The cell of the middle chunk (yours). */
  middle: number
  scanned: number
  common: CardRow[]
  finds: ReportFind[]
  /** The FINDS by kind, rarest kind first. */
  groups: FindGroup[]
  total: number
  minedTotal: number
}

/** A cell's place in the side x side x side block, offsets each -r to r: x, then y, then z (the HUD's cellIndex). */
export const reportCell = (o: readonly number[], side = 3): number => { const r = Math.floor(side / 2); return ((o[0] + r) * side + (o[1] + r)) * side + (o[2] + r) }

/** The offset of a cell, the inverse of reportCell. */
export function cellOffset(i: number, side = 3): [number, number, number] {
  const r = Math.floor(side / 2)
  return [Math.floor(i / (side * side)) - r, Math.floor(i / side) % side - r, (i % side) - r]
}

/** The same kind's rows from several chunks, added up into one: LEFT, MINED, visible and buried. */
export function sumRows(rows: Iterable<CardRow>): CardRow[] {
  const by = new Map<number, CardRow>()
  for (const r of rows) {
    const had = by.get(r.id)
    if (!had) by.set(r.id, { ...r })
    else { had.count += r.count; had.mined += r.mined; had.visible += r.visible; had.buried += r.buried }
  }
  return [...by.values()].sort((a, b) => rankOf(a.id) - rankOf(b.id))
}

/** FINDS grouped by kind: one group per kind, rarest first (assay.ts rankOf), its chunks by cell, its totals their sum. */
export function findGroups(finds: readonly ReportFind[]): FindGroup[] {
  const by = new Map<number, ReportFind[]>()
  for (const f of finds) {
    const had = by.get(f.row.id)
    if (had) had.push(f)
    else by.set(f.row.id, [f])
  }
  return [...by.entries()]
    .sort(([a], [b]) => rankOf(a) - rankOf(b))
    .map(([id, chunks]) => {
      const sorted = [...chunks].sort((a, b) => a.cell - b.cell)
      return { id, total: sumRows(sorted.map((f) => f.row))[0], chunks: sorted }
    })
}

/** The report of `cells` (side x side x side, by reportCell): COMMON MATERIALS summed, FINDS one by one. */
export function ultraReport(cells: readonly ReportCell[], side = 3): UltraReportData {
  const counted = cells.filter((c): c is ReportCell & { key: string; card: SurveyCardData } => c.scanned && !!c.key && !!c.card)
  const finds: ReportFind[] = []
  cells.forEach((c, cell) => {
    if (!c.scanned || !c.key || !c.card) return
    for (const row of c.card.finds) finds.push({ key: c.key, cell, row, card: c.card, at: c.at })
  })
  finds.sort((a, b) => rankOf(a.row.id) - rankOf(b.row.id) || a.cell - b.cell)
  return {
    cells: [...cells],
    middle: reportCell([0, 0, 0], side),
    scanned: cells.filter((c) => c.scanned).length,
    common: sumRows(counted.flatMap((c) => c.card.common)),
    finds,
    groups: findGroups(finds),
    total: counted.reduce((n, c) => n + c.card.total, 0),
    minedTotal: counted.reduce((n, c) => n + c.card.minedTotal, 0),
  }
}
