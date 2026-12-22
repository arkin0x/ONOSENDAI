/**
 * CodexArt.tsx - a CODEX entry's picture, inside the shared 80px chamfered frame (hud/ui/Chamfer.tsx), drawn by hand
 * from what the entry is, with no file to fetch (terrain/BagCodex.tsx; the profile's pins, hud/ProfileView.tsx).
 *
 * - A nebula tier: a soft cloud in the tier's own colour, read straight from the scene's (scene/nebulaPuffs.ts
 *   nebulaColour, the weak haze's light tint to the core's full hue, so a change there is a change here), with more
 *   puffs toward the core. No colour of its own.
 * - A rare block or a material: the block itself (terrain/Swatch.tsx), as it is on the hotbar.
 * - A famous block: the hyperspace block's gold cube, its height under it.
 * - A landfall on Earth: the globe in the CODEX's view (lib/codexView.ts; from above at 45 degrees off +Z, north up),
 *   the equator (pink) and the prime meridian (violet blue) picked out, a gold point at the landfall. A place on the far side
 *   turns the camera round the north-south axis to face it (globeViewFor), and the sun's mark goes where +Z then
 *   points. A block not known to be on Earth (no place, or a place off its surface; a pin on a profile carries the
 *   height alone): the canonical shape of all of cyberspace (lib/cyberspaceShape.ts, the TV minimap's and the 2^85
 *   view's lattices) in the default view, a gold point where the block's place is in it when that is known. Both carry the black sun as a mark where +Z points.
 * Not found: the same shape, dark, nothing else. A silhouette says that something is there, never what or where.
 */

import type { CSSProperties } from 'react'
import { Pin } from 'lucide-react'
import type { CodexEntry } from '../lib/codex'
import { heightWords } from '../lib/codex'
import { xyzOfHex } from '../lib/coordFast'
import { axesToLatLon } from '../lib/hyperspace/landfall'
import { SHAPE_BOTTOM, SHAPE_CENTRE, SHAPE_DIVISIONS, SHAPE_SUN, SHAPE_TOP, axisUnit } from '../lib/cyberspaceShape'
import { DEFAULT_VIEW, earthUnit, globeViewFor, viewName, viewOf, type CodexView, type Vec } from '../lib/codexView'
import { nebulaColour } from '../scene/nebulaPuffs'
import { Swatch } from '../terrain/Swatch'
import { Chamfer } from './ui/Chamfer'

/** A linear channel (0 to 1) as sRGB 0 to 255, the screen's curve, as the scene's output is encoded. */
function srgb(c: readonly number[]): [number, number, number] {
  const enc = (v: number): number => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)
  return c.map((v) => Math.round(255 * enc(Math.min(1, Math.max(0, v))))) as [number, number, number]
}

/**
 * A nebula tier's colour (1 the weak haze to 4 the core) as sRGB 0 to 255: the scene's own (scene/nebulaPuffs.ts
 * nebulaColour, nebula pass 2, #1326): the weak haze a light tint of its hue, deeper each tier, the core the full hue.
 * Never white. Nothing of its own.
 */
export function nebulaSwatch(side: 'blue' | 'red', tier: number): [number, number, number] {
  return srgb(nebulaColour(Math.min(4, Math.max(1, tier)), side === 'blue' ? -1 : 1))
}

/**
 * How much of a tier's cloud shows: the weak haze is faint (the scene draws it at a fraction of the others' light,
 * nebulaPuffs.ts WEAK_LIGHT), the rest whole. A tile keeps enough of the haze to tell it from a dark silhouette.
 */
export function nebulaOpacity(tier: number): number {
  return tier <= 1 ? 0.5 : 1
}

/** Where a cloud's puffs sit (percent), and how far each reaches: the same lumpy cloud for every tier. */
const PUFFS: ReadonlyArray<readonly [number, number, number]> = [
  [46, 50, 44],
  [64, 40, 34],
  [58, 66, 32],
  [30, 60, 30],
  [34, 36, 26],
]

function NebulaArt({ side, tier, found }: { side: 'blue' | 'red'; tier: number; found: boolean }): JSX.Element {
  const [r, g, b] = nebulaSwatch(side, tier)
  const c = found ? `rgba(${r}, ${g}, ${b}, ${nebulaOpacity(tier)})` : 'rgba(150, 168, 190, 0.2)'
  const layers = PUFFS.slice(0, 1 + tier).map(([x, y, reach]) => `radial-gradient(circle at ${x}% ${y}%, ${c} 0, transparent ${reach}%)`)
  return <span className={`codex-art codex-art--nebula${found ? '' : ' is-dark'}`} data-colour={found ? `${r},${g},${b}` : undefined} style={{ backgroundImage: layers.join(', ') } as CSSProperties} />
}

function CubeArt({ found, height }: { found: boolean; height: number }): JSX.Element {
  return (
    <span className={`codex-art codex-art--cube${found ? '' : ' is-dark'}`}>
      <svg viewBox="0 0 48 48" width="44" height="44" aria-hidden>
        <path className="codex-cube__top" d="M24 6 40 15 24 24 8 15Z" />
        <path className="codex-cube__left" d="M8 15 24 24 24 42 8 33Z" />
        <path className="codex-cube__right" d="M40 15 24 24 24 42 40 33Z" />
      </svg>
      {found && <span className="codex-art__height">{heightWords(height)}</span>}
    </span>
  )
}

/** The globe's centre and radius, in its 52-unit box (drawn with 3 units' room round it, for a point's glow). */
export const GLOBE_C = 26
export const GLOBE_R = 22
/** Off Earth's surface by more than this (metres), a place is not a landfall on Earth. */
const SURFACE_M = 100_000
/** The picture's box: the 52-unit tile with 3 units' room all round, so nothing near an edge is cut. */
const VIEW_BOX = '-3 -3 58 58'

/** A place's latitude and longitude when it is on Earth's surface; null when it is not a place, or is off it. */
export function earthSpot(coordHex: string | null): { lat: number; lon: number } | null {
  const p = coordHex ? xyzOfHex(coordHex) : null
  if (!p || p.plane !== 0) return null
  const at = axesToLatLon(p.x, p.y, p.z)
  return Number.isFinite(at.lat) && Number.isFinite(at.lon) && Math.abs(at.altM) <= SURFACE_M ? { lat: at.lat, lon: at.lon } : null
}

/** A point on the globe in a view: where on the tile, and whether it faces the viewer. */
export function globePoint(view: CodexView, p: Vec): { x: number; y: number; front: boolean } {
  const q = viewOf(view, p)
  return { x: GLOBE_C + GLOBE_R * q.x, y: GLOBE_C - GLOBE_R * q.y, front: q.toward >= 0 }
}

/**
 * The black sun's mark in a view: just outside the globe's rim (or the cube's middle) in the direction +Z points on
 * screen, so it moves as the globe turns. When +Z points away from the viewer the mark sits across the rim, behind
 * the globe, dimmed and partly hidden by it.
 */
export function sunMark(view: CodexView, past?: number): { x: number; y: number; r: number; behind: boolean } {
  const q = viewOf(view, [0, 0, 1])
  const l = Math.hypot(q.x, q.y)
  const behind = q.toward < 0
  const at = past ?? (behind ? GLOBE_R + 1.2 : GLOBE_R + 3)
  return { x: GLOBE_C + (q.x / l) * at, y: GLOBE_C - (q.y / l) * at, r: 2.6, behind }
}

/** The black sun, the TV minimap's look: a black face and a violet rim, with a soft glow when it is on the near side. */
function SunMark({ found, view, past }: { found: boolean; view: CodexView; past?: number }): JSX.Element {
  const s = sunMark(view, past)
  return (
    <g className={`codex-sun${s.behind ? ' codex-sun--behind' : ''}`}>
      {found && !s.behind && <circle className="codex-sun__glow" cx={s.x} cy={s.y} r={s.r + 1} />}
      <circle className="codex-sun__disc" cx={s.x} cy={s.y} r={s.r} stroke={found ? SHAPE_SUN : 'rgba(255, 255, 255, 0.14)'} />
    </g>
  )
}

/** The equator's and the prime meridian's colours: the TV palette's pink, and its blue taken toward violet, both clear of the cyan grid at 80px. */
export const EQUATOR_INK = '#ff5cb4'
export const MERIDIAN_INK = '#8a7bff'

/** A curve on the globe as two paths, the part facing the viewer and the part behind. */
function curvePaths(view: CodexView, pts: readonly Vec[]): { front: string; back: string } {
  const front: string[] = []
  const back: string[] = []
  let was: boolean | null = null
  for (const p of pts) {
    const g = globePoint(view, p)
    const at = `${g.x.toFixed(2)} ${g.y.toFixed(2)}`
    const into = g.front ? front : back
    // A curve passing the rim joins both sides there, so neither half shows a gap.
    if (was === g.front) into.push(`L${at}`)
    else { if (was !== null) (g.front ? back : front).push(`L${at}`); into.push(`M${at}`) }
    was = g.front
  }
  return { front: front.join(''), back: back.join('') }
}

const STEP = 5
const meridian = (lon: number): Vec[] => Array.from({ length: 180 / STEP + 1 }, (_, i) => earthUnit(-90 + i * STEP, lon))
const parallel = (lat: number): Vec[] => Array.from({ length: 360 / STEP + 1 }, (_, i) => earthUnit(lat, -180 + i * STEP))

interface GlobeLines { grid: string; equator: { front: string; back: string }; prime: { front: string; back: string } }
const globeLines = new Map<string, GlobeLines>()

/** The globe's lines in a view: a meridian every 30 degrees and the parallels at 30 and 60 (their front halves), and the equator and the prime meridian, picked out. */
function linesFor(view: CodexView): GlobeLines {
  const key = viewName(view)
  const had = globeLines.get(key)
  if (had) return had
  const curves = [
    ...Array.from({ length: 11 }, (_, i) => meridian(-150 + i * 30)).filter((_, i) => i !== 5),
    ...[-60, -30, 30, 60].map(parallel),
  ]
  const lines: GlobeLines = {
    grid: curves.map((c) => curvePaths(view, c).front).join(''),
    equator: curvePaths(view, parallel(0)),
    prime: curvePaths(view, meridian(0)),
  }
  globeLines.set(key, lines)
  return lines
}

function GlobeArt({ found, spot }: { found: boolean; spot: { lat: number; lon: number } }): JSX.Element {
  const p = earthUnit(spot.lat, spot.lon)
  const view = found ? globeViewFor(p) : DEFAULT_VIEW
  const lines = linesFor(view)
  const dot = globePoint(view, p)
  const behind = sunMark(view).behind
  const ink = (c: string): string => (found ? c : 'rgba(255, 255, 255, 0.1)')
  return (
    <span className={`codex-art codex-art--globe${found ? '' : ' is-dark'}`} data-view={viewName(view)}>
      <svg viewBox={VIEW_BOX} width="58" height="58" aria-hidden>
        {behind && <SunMark found={found} view={view} />}
        <circle className="codex-globe__disc" cx={GLOBE_C} cy={GLOBE_C} r={GLOBE_R} />
        <path className="codex-globe__ref codex-globe__ref--back" d={lines.equator.back} stroke={ink(EQUATOR_INK)} />
        <path className="codex-globe__ref codex-globe__ref--back" d={lines.prime.back} stroke={ink(MERIDIAN_INK)} />
        <path className="codex-globe__grid" d={lines.grid} />
        <path className="codex-globe__ref codex-globe__equator" d={lines.equator.front} stroke={ink(EQUATOR_INK)} />
        <path className="codex-globe__ref codex-globe__prime" d={lines.prime.front} stroke={ink(MERIDIAN_INK)} />
        {!behind && <SunMark found={found} view={view} />}
        {found && dot.front && <circle className="codex-globe__glow" cx={dot.x} cy={dot.y} r={5} />}
        {found && dot.front && <circle className="codex-globe__dot" cx={dot.x} cy={dot.y} r={2.2} />}
      </svg>
    </span>
  )
}

/**
 * All of cyberspace in the same view as the globe, with a mild perspective (the eye GRID_EYE half sides from the
 * centre, so the near corner is larger than the far one), centred in the tile at the globe's scale. `p` is -1 to 1 on
 * each whole axis (axisUnit).
 */
export const GRID_EYE = 5
/** Half the cube's drawn width and height, tile units: the globe's radius, so both are drawn at one scale. */
const GRID_HALF = GLOBE_R
const gridRaw = (p: Vec): { x: number; y: number } => {
  const q = viewOf(DEFAULT_VIEW, p)
  const k = (GRID_EYE - 1) / (GRID_EYE - q.toward)
  return { x: q.x * k, y: q.y * k }
}
const CORNERS: Vec[] = [-1, 1].flatMap((x) => [-1, 1].flatMap((y) => [-1, 1].map((z) => [x, y, z] as Vec)))
const GRID_FIT = ((): { cx: number; cy: number; s: number } => {
  const pts = CORNERS.map(gridRaw)
  const [x0, x1] = [Math.min(...pts.map((p) => p.x)), Math.max(...pts.map((p) => p.x))]
  const [y0, y1] = [Math.min(...pts.map((p) => p.y)), Math.max(...pts.map((p) => p.y))]
  return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, s: GRID_HALF / Math.max((x1 - x0) / 2, (y1 - y0) / 2) }
})()
export function gridPoint(p: Vec): { x: number; y: number } {
  const r = gridRaw(p)
  return { x: GLOBE_C + (r.x - GRID_FIT.cx) * GRID_FIT.s, y: GLOBE_C - (r.y - GRID_FIT.cy) * GRID_FIT.s }
}

const seg = (a: { x: number; y: number }, b: { x: number; y: number }): string => `M${a.x.toFixed(2)} ${a.y.toFixed(2)}L${b.x.toFixed(2)} ${b.y.toFixed(2)}`

/** The lattices drawn small: every other line of the scene's eight, so they stay apart at 80px; the centre lines apart. */
const GRID_STEPS = SHAPE_DIVISIONS / 2
function latticePaths(y: number): { rest: string; centre: string } {
  const rest: string[] = []
  const centre: string[] = []
  for (let i = 0; i <= GRID_STEPS; i++) {
    const v = -1 + (2 * i) / GRID_STEPS
    const lines = [seg(gridPoint([v, y, -1]), gridPoint([v, y, 1])), seg(gridPoint([-1, y, v]), gridPoint([1, y, v]))]
    ;(i === GRID_STEPS / 2 ? centre : rest).push(...lines)
  }
  return { rest: rest.join(''), centre: centre.join('') }
}
const GRID_TOP = latticePaths(1)
const GRID_FLOOR = latticePaths(-1)
/** The cube's four upright edges, faint: they make the two lattices one box rather than two slabs. */
const GRID_EDGES = [-1, 1].flatMap((z) => [-1, 1].map((x) => seg(gridPoint([x, -1, z]), gridPoint([x, 1, z])))).join('')

/**
 * How far from the middle the cube's sun mark sits: past the cube's farthest reach in +Z's direction on screen, so it
 * stands clear of the outline (behind the cube, so dimmed).
 */
export const CUBE_SUN_PAST = ((): number => {
  const z = viewOf(DEFAULT_VIEW, [0, 0, 1])
  const l = Math.hypot(z.x, z.y)
  const reach = Math.max(...CORNERS.map((c) => { const p = gridPoint(c); return ((p.x - GLOBE_C) * z.x + (GLOBE_C - p.y) * z.y) / l }))
  return reach + 4
})()

/** Where a place is in the cube, each axis -1 to 1; null when it is not a place. */
export function cubeSpot(coordHex: string | null): { x: number; y: number; z: number } | null {
  const p = coordHex ? xyzOfHex(coordHex) : null
  return p ? { x: axisUnit(p.x), y: axisUnit(p.y), z: axisUnit(p.z) } : null
}

/** A block with no place on Earth to show: all of cyberspace, its place a gold point in it when known. */
function GridArt({ found, spot }: { found: boolean; spot: { x: number; y: number; z: number } | null }): JSX.Element {
  const dot = spot ? gridPoint([spot.x, spot.y, spot.z]) : null
  const floor = spot ? gridPoint([spot.x, -1, spot.z]) : null
  const ink = (c: string): string => (found ? c : 'rgba(255, 255, 255, 0.12)')
  return (
    <span className={`codex-art codex-art--grid${found ? '' : ' is-dark'}`}>
      <svg viewBox={VIEW_BOX} width="58" height="58" aria-hidden>
        <SunMark found={found} view={DEFAULT_VIEW} past={CUBE_SUN_PAST} />
        <path className="codex-grid__edge" d={GRID_EDGES} stroke={ink(SHAPE_CENTRE)} />
        <path className="codex-grid__lattice" d={GRID_FLOOR.rest} stroke={ink(SHAPE_BOTTOM)} />
        <path className="codex-grid__lattice" d={GRID_FLOOR.centre} stroke={ink(SHAPE_CENTRE)} />
        <path className="codex-grid__lattice" d={GRID_TOP.rest} stroke={ink(SHAPE_TOP)} />
        <path className="codex-grid__lattice" d={GRID_TOP.centre} stroke={ink(SHAPE_CENTRE)} />
        {found && dot && floor && <line className="codex-grid__drop" x1={dot.x} y1={dot.y} x2={floor.x} y2={floor.y} />}
        {found && dot && <circle className="codex-globe__glow" cx={dot.x} cy={dot.y} r={5} />}
        {found && dot && <circle className="codex-globe__dot" cx={dot.x} cy={dot.y} r={2.2} />}
      </svg>
    </span>
  )
}

function BlockArt({ id, found }: { id: number; found: boolean }): JSX.Element {
  return found
    ? <span className="codex-art codex-art--block"><Swatch id={id} size={44} /></span>
    : <span className="codex-art codex-art--block is-dark"><span className="codex-art__dark-block" /></span>
}

/**
 * An entry's picture in its frame. `coordHex`: a block's place, for its point on the globe, or in the cube when it
 * is not on Earth (none: the cube with no point). `pinned`: the pin's mark
 * in the frame's corner.
 */
export function CodexArt({ entry, found, coordHex = null, pinned = false }: { entry: CodexEntry; found: boolean; coordHex?: string | null; pinned?: boolean }): JSX.Element {
  let art: JSX.Element
  if (entry.kind === 'nebula') art = <NebulaArt side={entry.side} tier={entry.tier} found={found} />
  else if (entry.kind === 'rare' || entry.kind === 'made') art = <BlockArt id={entry.block} found={found} />
  else if (entry.kind === 'famous') art = <CubeArt found={found} height={entry.height} />
  else {
    const spot = earthSpot(coordHex)
    art = spot ? <GlobeArt found={found} spot={spot} /> : <GridArt found={found} spot={cubeSpot(coordHex)} />
  }
  return (
    <Chamfer className={`codex-frame${found ? ' is-found' : ' is-dark'}${pinned ? ' is-pinned' : ''}`}>
      {art}
      {pinned && <span className="codex-frame__pin"><Pin size={11} strokeWidth={2.5} aria-hidden /></span>}
    </Chamfer>
  )
}
