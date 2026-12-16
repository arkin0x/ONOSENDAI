/**
 * CodexArt.tsx - a CODEX entry's picture, inside the shared 80px chamfered frame (hud/ui/Chamfer.tsx), drawn by hand
 * from what the entry is, with no file to fetch (terrain/BagCodex.tsx; the profile's pins, hud/ProfileView.tsx).
 *
 * - A nebula tier: a soft cloud in the tier's own colour, read straight from the scene's (scene/nebulaPuffs.ts
 *   NEBULA_COLOURS, faint haze to core, so a change there is a change here), with more puffs toward the core. No
 *   colour of its own.
 * - A rare block: the block itself (terrain/Swatch.tsx), glowing as it does on the hotbar.
 * - A famous block: the hyperspace block's gold cube, its height under it.
 * - A landfall on Earth: a fixed globe, the whole world on one face (longitude across, latitude up), a gold point at
 *   the landfall's latitude and longitude. A block not known to be on Earth (no place, or a place off its surface;
 *   a pin on a profile carries the height alone): the canonical shape of all of cyberspace (lib/cyberspaceShape.ts,
 *   the TV minimap's and the 2^85 view's lattices), seen head on with +Z into the screen, a gold point where the
 *   block's place is in it when that is known.
 * Not found: the same shape, dark, nothing else. A silhouette says that something is there, never what or where.
 */

import type { CSSProperties } from 'react'
import { Pin } from 'lucide-react'
import type { CodexEntry } from '../lib/codex'
import { heightWords } from '../lib/codex'
import { xyzOfHex } from '../lib/coordFast'
import { axesToLatLon } from '../lib/hyperspace/landfall'
import { SHAPE_BOTTOM, SHAPE_CENTRE, SHAPE_DIVISIONS, SHAPE_SUN, SHAPE_TOP, axisUnit } from '../lib/cyberspaceShape'
import { NEBULA_COLOURS } from '../scene/nebulaPuffs'
import { Swatch } from '../terrain/Swatch'
import { Chamfer } from './ui/Chamfer'

/** A linear colour (0 to 1) as sRGB 0 to 255, near enough for a picture. */
function srgb(c: readonly number[]): [number, number, number] {
  return c.map((v) => Math.round(255 * Math.min(1, Math.max(0, v)) ** (1 / 2.2))) as [number, number, number]
}

/**
 * A nebula tier's colour (1 faint haze to 4 core) as sRGB 0 to 255: NEBULA_COLOURS' faint and core, and the two
 * between them by the square of the step, as the scene's shader blends them (scene/nebulaPuffs.ts). Nothing of its own.
 */
export function nebulaSwatch(side: 'blue' | 'red', tier: number): [number, number, number] {
  const { faint, core } = NEBULA_COLOURS[side]
  const t = (Math.min(4, Math.max(1, tier)) - 1) / 3
  return srgb(faint.map((f, i) => f + (core[i]! - f) * t * t))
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
  const c = found ? `rgb(${r}, ${g}, ${b})` : 'rgba(150, 168, 190, 0.2)'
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

/** The globe's centre and radius, in its 52-unit box. */
export const GLOBE_C = 26
export const GLOBE_R = 22
/** Off Earth's surface by more than this (metres), a place is not a landfall on Earth. */
const SURFACE_M = 100_000

/** A place's latitude and longitude when it is on Earth's surface; null when it is not a place, or is off it. */
export function earthSpot(coordHex: string | null): { lat: number; lon: number } | null {
  const p = coordHex ? xyzOfHex(coordHex) : null
  if (!p || p.plane !== 0) return null
  const at = axesToLatLon(p.x, p.y, p.z)
  return Number.isFinite(at.lat) && Number.isFinite(at.lon) && Math.abs(at.altM) <= SURFACE_M ? { lat: at.lat, lon: at.lon } : null
}

/**
 * Where a latitude and longitude sit on the fixed globe: the whole world on one face, the meridians as half ellipses
 * (longitude 0 the upright line, 180 east and west the rim), the parallels level lines.
 */
export function globePoint(lat: number, lon: number): { x: number; y: number } {
  const rad = Math.PI / 180
  return { x: GLOBE_C + GLOBE_R * (lon / 180) * Math.cos(lat * rad), y: GLOBE_C - GLOBE_R * Math.sin(lat * rad) }
}

/** The fixed globe's lines: a meridian every 30 degrees, the parallels at 30 and 60, the equator. */
const GLOBE_GRID = ((): string => {
  const c = GLOBE_C
  const R = GLOBE_R
  const rad = Math.PI / 180
  const meridians: string[] = []
  for (let m = 30; m < 180; m += 30) {
    const rx = (R * m / 180).toFixed(2)
    meridians.push(`M${c} ${c - R}A${rx} ${R} 0 0 1 ${c} ${c + R}`, `M${c} ${c - R}A${rx} ${R} 0 0 0 ${c} ${c + R}`)
  }
  const parallels = [-60, -30, 30, 60].map((lat) => {
    const y = c - R * Math.sin(lat * rad)
    const w = R * Math.cos(lat * rad)
    return `M${(c - w).toFixed(2)} ${y.toFixed(2)}H${(c + w).toFixed(2)}`
  })
  return [...meridians, ...parallels, `M${c - R} ${c}H${c + R}`, `M${c} ${c - R}V${c + R}`].join('')
})()

function GlobeArt({ found, spot }: { found: boolean; spot: { lat: number; lon: number } }): JSX.Element {
  const dot = globePoint(spot.lat, spot.lon)
  return (
    <span className={`codex-art codex-art--globe${found ? '' : ' is-dark'}`}>
      <svg viewBox="-3 -3 58 58" width="58" height="58" aria-hidden>
        <circle className="codex-globe__disc" cx={GLOBE_C} cy={GLOBE_C} r={GLOBE_R} />
        <path className="codex-globe__grid" d={GLOBE_GRID} />
        {found && <circle className="codex-globe__glow" cx={dot.x} cy={dot.y} r={5} />}
        {found && <circle className="codex-globe__dot" cx={dot.x} cy={dot.y} r={2.2} />}
      </svg>
    </span>
  )
}

/**
 * The cube of all of cyberspace seen head on, +Z into the screen: one point perspective about the tile's centre, the
 * eye GRID_EYE half sides in front of the centre (a mild angle), the near face GRID_NEAR across each way from the
 * centre and the far face smaller. `x`, `y`, `z` are -1 to 1 over each whole axis (axisUnit).
 */
export const GRID_EYE = 4
export const GRID_NEAR = 21
export function gridPoint(x: number, y: number, z: number): { x: number; y: number } {
  const k = (GRID_EYE - 1) / (GRID_EYE + z)
  return { x: GLOBE_C + x * GRID_NEAR * k, y: GLOBE_C - y * GRID_NEAR * k }
}

/** The lattices drawn small: every other line of the scene's eight, so they stay apart at 80px; the centre lines apart. */
const GRID_STEPS = SHAPE_DIVISIONS / 2
function latticePaths(y: number): { rest: string; centre: string } {
  const rest: string[] = []
  const centre: string[] = []
  const seg = (a: { x: number; y: number }, b: { x: number; y: number }): string => `M${a.x.toFixed(2)} ${a.y.toFixed(2)}L${b.x.toFixed(2)} ${b.y.toFixed(2)}`
  for (let i = 0; i <= GRID_STEPS; i++) {
    const v = -1 + (2 * i) / GRID_STEPS
    const lines = [seg(gridPoint(v, y, -1), gridPoint(v, y, 1)), seg(gridPoint(-1, y, v), gridPoint(1, y, v))]
    ;(i === GRID_STEPS / 2 ? centre : rest).push(...lines)
  }
  return { rest: rest.join(''), centre: centre.join('') }
}
const GRID_TOP = latticePaths(1)
const GRID_FLOOR = latticePaths(-1)
/** The cube's upright edges, near and far, faint: head on, they make the two lattices one box rather than two slabs. */
const GRID_EDGES = [-1, 1].flatMap((z) => [-1, 1].map((x) => {
  const a = gridPoint(x, -1, z)
  const b = gridPoint(x, 1, z)
  return `M${a.x.toFixed(2)} ${a.y.toFixed(2)}V${b.y.toFixed(2)}`
})).join('')
/** The black sun, past +Z: head on, behind the middle of the far face. */
const GRID_SUN = gridPoint(0, 0, 1.75)

/** Where a place is in the cube, each axis -1 to 1; null when it is not a place. */
export function cubeSpot(coordHex: string | null): { x: number; y: number; z: number } | null {
  const p = coordHex ? xyzOfHex(coordHex) : null
  return p ? { x: axisUnit(p.x), y: axisUnit(p.y), z: axisUnit(p.z) } : null
}

/** A block with no place on Earth to show: all of cyberspace, its place a gold point in it when known. */
function GridArt({ found, spot }: { found: boolean; spot: { x: number; y: number; z: number } | null }): JSX.Element {
  const dot = spot ? gridPoint(spot.x, spot.y, spot.z) : null
  const floor = spot ? gridPoint(spot.x, -1, spot.z) : null
  const ink = (c: string): string => (found ? c : 'rgba(255, 255, 255, 0.12)')
  return (
    <span className={`codex-art codex-art--grid${found ? '' : ' is-dark'}`}>
      <svg viewBox="0 0 52 52" width="58" height="58" aria-hidden>
        <circle className="codex-grid__sun" cx={GRID_SUN.x} cy={GRID_SUN.y} r={3} stroke={ink(SHAPE_SUN)} />
        <path className="codex-grid__edge" d={GRID_EDGES} stroke={ink(SHAPE_CENTRE)} />
        <path className="codex-grid__lattice" d={GRID_FLOOR.rest} stroke={ink(SHAPE_BOTTOM)} />
        <path className="codex-grid__lattice" d={GRID_FLOOR.centre} stroke={ink(SHAPE_CENTRE)} />
        <path className="codex-grid__lattice" d={GRID_TOP.rest} stroke={ink(SHAPE_TOP)} />
        <path className="codex-grid__lattice" d={GRID_TOP.centre} stroke={ink(SHAPE_CENTRE)} />
        {found && dot && floor && <line className="codex-grid__drop" x1={dot.x} y1={dot.y} x2={floor.x} y2={floor.y} />}
        {found && dot && <circle className="codex-globe__glow" cx={dot.x} cy={dot.y} r={4.5} />}
        {found && dot && <circle className="codex-globe__dot" cx={dot.x} cy={dot.y} r={2} />}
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
  else if (entry.kind === 'rare') art = <BlockArt id={entry.block} found={found} />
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
