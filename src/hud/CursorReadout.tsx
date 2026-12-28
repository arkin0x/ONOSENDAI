/**
 * CursorReadout.tsx - VIEW's cursor readout: how far the cursor is from your avatar, and what a hop there pays, in the
 * scene beside the cursor (owner, 2026-12-13: "I am missing the cantor ops, k, and LCA per axis we used to display when
 * you were moving the cursor"; 2026-12-27: "this info used to be in the scene next to the cursor. that's where i wanted
 * it", and its size follows the orbit's pull-back, the same at every 2^x zoom).
 *
 * The old readout was the move label beside the cursor (scene/CoveringBox.tsx), drawn only at your head, so it went
 * when moving the cursor became VIEW's (#1093, #1105). This is its figures back beside the cursor: DIST in gibsons
 * (spelled out as SAVED and the wells say them, gibsonWords) and in the app's metric words (sno-core formatDistance),
 * OPS (the estimate's Cantor ops, formatOps), K (the terrain height at the cursor), CELL (the cursor's cell's width at
 * the zoom, SCALE's CURSOR row in short form: sno-core formatCellSize beside its formatCellSizeLong) and LCA, the
 * boundary height on each axis, gray but for the largest, white (owner, 2026-12-28). Every figure is estimateHopCost's
 * for your avatar and the cursor, in the plane the hop lands in (hopPlane), as HOP HERE prices it, so the two never
 * disagree.
 *
 * Words laid in the page over the scene, not a mesh in it: never in a well's reflection, and laid out once per figure
 * change, not per frame. scene/CursorTagAnchor.tsx moves and scales it each frame beside the cursor's cube as drawn
 * (hud/cursorTag.ts says where: the side clear of the screen's edges, the HUD and the cursor's mark, kept while it stays so).
 *
 * Only in VIEW, with the cursor off your avatar, and not while something else has the screen: SCAN, BUILD or a
 * placing session, HOP HERE's hold (its own panel says what the hop costs), the newcomer view (which hides movement
 * proof terms, newcomer/reveal.ts 'proof-labels', as the old label did), WALK, and the bag, the phone's menu or the
 * view menu open (App.tsx `hidden`).
 *
 * Cheap on a phone: one estimate per cursor step (memoized on the two places, the plane and the zoom: three XORs and the four
 * hashes of terrainK, about 0.1 ms), the distance in plain numbers while it is small enough to be exact in them. It adds
 * no player state.
 */

import { memo, useLayoutEffect, useMemo, useRef } from 'react'
import { estimateHopCost, type Plane } from 'cyberspace-core'
import { formatCellSize, formatDistance } from 'sno-core/scale'
import { formatOps, type Position } from '../lib/space'
import { gibsonsBetween } from '../lib/portal'
import { gibsonWords } from '../lib/terrain/starredChunk'
import { hopPlane, MAX_COMPUTE_HEIGHT, samePosition, useCyberspace } from '../store/useCyberspace'
import { useBuilder } from '../store/useBuilder'
import { useScan } from '../store/useScan'
import { useHopHold } from '../store/hopHold'
import { useNewcomerView } from '../newcomer/useNewcomer'
import { cursorTag } from './cursorTag'

export interface ReadoutFigures {
  /** The cursor's straight-line distance from your avatar, whole gibsons. */
  gibsons: bigint
  /** That in gibsons ("3 gibsons", "2^84 gibsons") and in metric words ("143 nm"). */
  distG: string
  distM: string
  /** The estimate's Cantor ops, compact ("2.05K"). */
  ops: string
  /** Terrain K at the cursor, 0 to 16. */
  k: number
  /** The width of the cursor's cell at the zoom, in metric words ("116 pm"), as SCALE's CURSOR row says it. */
  cell: string
  /** The LCA height per axis. */
  lca: { x: number; y: number; z: number }
  /** The axes whose LCA height is the largest (every one tied for it): drawn white, the rest gray. */
  top: ReadonlySet<'x' | 'y' | 'z'>
}

/** The axes whose LCA height is the largest of the three, every one tied for it. */
export function lcaTop(lca: { x: number; y: number; z: number }): ReadonlySet<'x' | 'y' | 'z'> {
  const most = Math.max(lca.x, lca.y, lca.z)
  return new Set((['x', 'y', 'z'] as const).filter((a) => lca[a] === most))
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
 * Gibsons spelled out as SAVED and the well details say them (lib/terrain/starredChunk.ts gibsonWords): "1 gibson",
 * "1,040 gibsons", in full up to 131,072 and as a power of 2 past it ("2^84 gibsons"), never wider than 15 characters.
 */
export { gibsonWords }

/** The readout's figures for a hop from `position` to `cursor` landing in `plane`, the zoom at 2^`scaleExp`: estimateHopCost's, worded. */
export function readoutFigures(position: Position, cursor: Position, plane: Plane, scaleExp = 0): ReadoutFigures {
  const est = estimateHopCost(position.x, position.y, position.z, cursor.x, cursor.y, cursor.z, plane, MAX_COMPUTE_HEIGHT)
  const gibsons = cursorGibsons(position, cursor)
  const lca = { x: est.lcaX, y: est.lcaY, z: est.lcaZ }
  return {
    gibsons,
    distG: gibsonWords(gibsons),
    distM: formatDistance(gibsons),
    ops: formatOps(est.totalOps),
    k: est.terrainK,
    cell: formatCellSize(scaleExp),
    lca,
    top: lcaTop(lca),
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

/** The words themselves: pure in their figures, so a re-render with the same ones draws nothing new. */
const Words = memo(function Words({ f }: { f: ReadoutFigures | null }): JSX.Element {
  return (
    <>
      <span className="cursortag__line">
        <span className="cursortag__k">DIST</span>
        <span className="cursortag__v" data-v="dist">{f ? f.distG : ''}</span>
        <span className="cursortag__sub" data-v="metric">{f ? f.distM : ''}</span>
      </span>
      <span className="cursortag__line">
        <span className="cursortag__k">OPS</span><span className="cursortag__v" data-v="ops">{f ? f.ops : ''}</span>
        <span className="cursortag__k">K</span><span className="cursortag__v" data-v="k">{f ? f.k : ''}</span>
        <span className="cursortag__k">CELL</span><span className="cursortag__v" data-v="cell">{f ? f.cell : ''}</span>
      </span>
      <span className="cursortag__line">
        <span className="cursortag__k">LCA</span>
        {AXES.map((a) => (
          <span key={a} className={`cursortag__axis${f?.top.has(a) ? ' is-top' : ''}`} data-axis={a}>
            <span className="cursortag__axisname">{a.toUpperCase()}</span>
            <span data-v={a}>{f ? f.lca[a] : ''}</span>
          </span>
        ))}
      </span>
    </>
  )
})

/**
 * The readout's words, mounted while it shows. `hidden`: the bag, the phone's menu or the view menu is open, and the
 * readout goes rather than lie under them. Hidden (visibility) until scene/CursorTagAnchor.tsx has placed it
 * beside the cursor; its unscaled size measured here as its figures change, so the scene reads no layout per frame.
 */
export function CursorReadout({ hidden = false }: { hidden?: boolean }): JSX.Element | null {
  const shown = useCursorReadoutShown() && !hidden
  const position = useCyberspace((s) => s.position)
  const cursor = useCyberspace((s) => s.cursor)
  const plane = useCyberspace(hopPlane)
  const scaleExp = useCyberspace((s) => s.scaleExp)
  // Worked out only while shown, once per cursor step.
  const figures = useMemo(() => (shown ? readoutFigures(position, cursor, plane, scaleExp) : null), [shown, position, cursor, plane, scaleExp])
  const el = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const e = el.current
    if (!e) { cursorTag.el = null; cursorTag.shown = false; cursorTag.side = null; return }
    cursorTag.el = e
    cursorTag.w = e.offsetWidth
    cursorTag.h = e.offsetHeight
    cursorTag.shown = true
  }, [figures])
  // Its size again whenever it changes otherwise (the house font arriving late): a transform never changes it.
  useLayoutEffect(() => {
    const e = el.current
    if (!e || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => { if (cursorTag.el === e) { cursorTag.w = e.offsetWidth; cursorTag.h = e.offsetHeight } })
    ro.observe(e)
    return () => ro.disconnect()
  }, [shown])
  useLayoutEffect(() => () => { cursorTag.el = null; cursorTag.shown = false; cursorTag.side = null }, [])
  if (!shown) return null
  return (
    <div ref={el} className="cursortag chamfer-clip" role="status" aria-live="off" aria-label="Cursor">
      <Words f={figures} />
    </div>
  )
}
