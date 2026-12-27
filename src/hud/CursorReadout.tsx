/**
 * CursorReadout.tsx - VIEW's cursor readout: how far the cursor is from your avatar, and what a hop there pays (owner,
 * 2026-12-13: "I am missing the cantor ops, k, and LCA per axis we used to display when you were moving the cursor
 * ... i think a new ui for the ops, k, LCA axes could be designed for VIEW mode when the cursor is not on the avatar";
 * 2026-12-27: the cursor's distance, its K and the rest).
 *
 * The old readout was the move label under the cursor (scene/CoveringBox.tsx), drawn only at your head, so it went
 * when moving the cursor became VIEW's (#1093, #1105). This is its figures on a HUD plate instead: DISTANCE in gibsons
 * (spelled out, gibsonWords) and in the app's metric words (sno-core formatDistance, as the chips say how far a person or a portal is), OPS (the
 * estimate's Cantor ops, formatOps), K (the terrain height at the cursor, as POSITION and VIEW show it) and LCA, the
 * boundary height on each axis, in the compass's axis colours. Every figure is estimateHopCost's for your avatar and
 * the cursor, in the plane the hop lands in (hopPlane), as HOP HERE prices it, so the two never disagree.
 *
 * Only in VIEW, with the cursor off your avatar, and not while something else has the screen: SCAN, BUILD or a
 * placing session, HOP HERE's hold (its own panel says what the hop costs), the view menu (which opens in its corner),
 * the newcomer view (which hides movement proof terms, newcomer/reveal.ts 'proof-labels', as the old label did) and
 * WALK. Under the compass, on the right (styles.css): the bottom band is NUDGE's arrows and ROUTE's plan. Always mounted while it may show, its
 * slot kept and only hidden (visibility), so nothing moves when it comes or goes; each cell is as wide as its widest
 * figure, so nothing inside moves as the figures change.
 *
 * Cheap on a phone: one estimate per cursor step (memoized on the two places and the plane: three XORs and the four
 * hashes of terrainK, about 0.1 ms), the distance in plain numbers while it is small enough to be exact in them. It adds
 * no player state.
 */

import { memo, useMemo } from 'react'
import { estimateHopCost, type Plane } from 'cyberspace-core'
import { formatDistance } from 'sno-core/scale'
import { formatOps, type Position } from '../lib/space'
import { gibsonsBetween } from '../lib/portal'
import { hopPlane, MAX_COMPUTE_HEIGHT, samePosition, useCyberspace } from '../store/useCyberspace'
import { useBuilder } from '../store/useBuilder'
import { useScan } from '../store/useScan'
import { useHopHold } from '../store/hopHold'
import { useNewcomerView } from '../newcomer/useNewcomer'

export interface ReadoutFigures {
  /** The cursor's straight-line distance from your avatar, whole gibsons. */
  gibsons: bigint
  /** That in gibsons ("3 gibsons", "1.04K gibsons") and in metric words ("143 nm"). */
  distG: string
  distM: string
  /** The estimate's Cantor ops, compact ("2.05K"). */
  ops: string
  /** Terrain K at the cursor, 0 to 16. */
  k: number
  /** The LCA height per axis. */
  lca: { x: number; y: number; z: number }
}

/** Below this on every axis the squared distance is exact in a double (3 x 2^48 < 2^53), and so is its square root's floor. */
const SMALL = 1 << 24

/** gibsonsBetween, in plain numbers while every axis is under SMALL apart (nearly every cursor step), exact either way. */
export function cursorGibsons(a: Position, b: Position): bigint {
  const dx = a.x - b.x, dy = a.y - b.y, dz = a.z - b.z
  const n = (v: bigint): number => (v < 0n ? -Number(v) : Number(v))
  const x = n(dx), y = n(dy), z = n(dz)
  if (x >= SMALL || y >= SMALL || z >= SMALL) return gibsonsBetween(a, b)
  const sq = x * x + y * y + z * z
  let r = Math.floor(Math.sqrt(sq))
  while (r * r > sq) r--
  while ((r + 1) * (r + 1) <= sq) r++
  return BigInt(r)
}

/**
 * Gibsons spelled out, as SCALE and the well details say them ("1 gibson", "4 gibsons"), whole below a thousand and
 * compact past it with the OPS figure's prefixes ("1.04K gibsons", "38.7Y gibsons"): never wider than 13 characters, the
 * plate's fixed width.
 */
export function gibsonWords(g: bigint): string {
  if (g === 1n) return '1 gibson'
  if (g < 1000n) return `${g} gibsons`
  return `${formatOps(Number(g))} gibsons`
}

/** The readout's figures for a hop from `position` to `cursor` landing in `plane`: estimateHopCost's, worded. */
export function readoutFigures(position: Position, cursor: Position, plane: Plane): ReadoutFigures {
  const est = estimateHopCost(position.x, position.y, position.z, cursor.x, cursor.y, cursor.z, plane, MAX_COMPUTE_HEIGHT)
  const gibsons = cursorGibsons(position, cursor)
  return {
    gibsons,
    distG: gibsonWords(gibsons),
    distM: formatDistance(gibsons),
    ops: formatOps(est.totalOps),
    k: est.terrainK,
    lca: { x: est.lcaX, y: est.lcaY, z: est.lcaZ },
  }
}

/** Whether the readout is up, from the stores as they stand: VIEW, the cursor off your avatar, nothing else on screen. */
export function useCursorReadoutShown(): boolean {
  const off = useCyberspace((s) => s.viewing() && !s.walking && !samePosition(s.position, s.cursor))
  const building = useBuilder((b) => b.active)
  const scanning = useScan((sc) => sc.active)
  const holding = useHopHold((h) => h.phase !== null)
  const plain = useNewcomerView()
  return off && !building && !scanning && !holding && !plain
}

const AXES = ['x', 'y', 'z'] as const

/** The plate itself: pure in its figures, so a re-render with the same ones draws nothing new. */
const Plate = memo(function Plate({ f }: { f: ReadoutFigures | null }): JSX.Element {
  return (
    <dl className="cursorreadout__grid">
      <div className="cursorreadout__cell cursorreadout__cell--dist">
        <dt>DISTANCE</dt>
        <dd data-v="dist">{f ? f.distG : ''}</dd>
        <dd className="cursorreadout__sub" data-v="metric">{f ? f.distM : ''}</dd>
      </div>
      <div className="cursorreadout__cell cursorreadout__cell--ops">
        <dt>OPS</dt>
        <dd data-v="ops">{f ? f.ops : ''}</dd>
      </div>
      <div className="cursorreadout__cell cursorreadout__cell--k">
        <dt>K</dt>
        <dd data-v="k">{f ? f.k : ''}</dd>
      </div>
      <div className="cursorreadout__cell cursorreadout__cell--lca">
        <dt>LCA</dt>
        <dd className="cursorreadout__lca">
          {AXES.map((a) => (
            <span key={a} className={`cursorreadout__axis cursorreadout__axis--${a}`}>
              <span className="cursorreadout__axisname">{a.toUpperCase()}</span>
              <span data-v={a}>{f ? f.lca[a] : ''}</span>
            </span>
          ))}
        </dd>
      </div>
    </dl>
  )
})

/** `hidden`: something else has the corner under the compass (the view menu), so the plate steps aside in place. */
export function CursorReadout({ hidden = false }: { hidden?: boolean }): JSX.Element {
  const shown = useCursorReadoutShown() && !hidden
  const position = useCyberspace((s) => s.position)
  const cursor = useCyberspace((s) => s.cursor)
  const plane = useCyberspace(hopPlane)
  // Worked out only while shown, once per cursor step.
  const figures = useMemo(() => (shown ? readoutFigures(position, cursor, plane) : null), [shown, position, cursor, plane])
  return (
    <div className={`cursorreadout hudplate chamfered${shown ? '' : ' is-away'}`} role="status" aria-live="off" aria-hidden={!shown || undefined} aria-label="Cursor">
      <Plate f={figures} />
    </div>
  )
}
