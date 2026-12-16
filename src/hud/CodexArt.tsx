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
 *   a pin on a profile carries the height alone): a plain hyperspace ring, which says nothing of Earth.
 * Not found: the same shape, dark, nothing else. A silhouette says that something is there, never what or where.
 */

import type { CSSProperties } from 'react'
import { Pin } from 'lucide-react'
import type { CodexEntry } from '../lib/codex'
import { heightWords } from '../lib/codex'
import { xyzOfHex } from '../lib/coordFast'
import { axesToLatLon } from '../lib/hyperspace/landfall'
import { NEBULA_COLOURS } from '../scene/nebulaPuffs'
import { Swatch } from '../terrain/Swatch'
import { Chamfer } from './ui/Chamfer'

/** A linear colour (0 to 1) as sRGB 0 to 255, near enough for a picture. */
function srgb(c: readonly number[]): [number, number, number] {
  return c.map((v) => Math.round(255 * Math.min(1, Math.max(0, v)) ** (1 / 2.2))) as [number, number, number]
}

/**
 * A nebula tier's colour (1 faint haze to 4 core) as sRGB 0 to 255: NEBULA_COLOURS' faint and core, and the two
 * between them evenly, as the scene blends them. Nothing of its own.
 */
export function nebulaSwatch(side: 'blue' | 'red', tier: number): [number, number, number] {
  const { faint, core } = NEBULA_COLOURS[side]
  const t = (Math.min(4, Math.max(1, tier)) - 1) / 3
  return srgb(faint.map((f, i) => f + (core[i]! - f) * t))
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
      <svg viewBox="0 0 52 52" width="52" height="52" aria-hidden>
        <circle className="codex-globe__disc" cx={GLOBE_C} cy={GLOBE_C} r={GLOBE_R} />
        <path className="codex-globe__grid" d={GLOBE_GRID} />
        {found && <circle className="codex-globe__glow" cx={dot.x} cy={dot.y} r={5} />}
        {found && <circle className="codex-globe__dot" cx={dot.x} cy={dot.y} r={2.2} />}
      </svg>
    </span>
  )
}

/** A block with no place on Earth to show: the hyperspace ring, plain. */
function RingArt({ found }: { found: boolean }): JSX.Element {
  return (
    <span className={`codex-art codex-art--ring${found ? '' : ' is-dark'}`}>
      <svg viewBox="0 0 52 52" width="52" height="52" aria-hidden>
        <circle className="codex-ring__outer" cx="26" cy="26" r="19" />
        <circle className="codex-ring__inner" cx="26" cy="26" r="11" />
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
 * An entry's picture in its frame. `coordHex`: a landfall's place, for its point on the globe (none: the ring). `pinned`: the pin's mark
 * in the frame's corner.
 */
export function CodexArt({ entry, found, coordHex = null, pinned = false }: { entry: CodexEntry; found: boolean; coordHex?: string | null; pinned?: boolean }): JSX.Element {
  let art: JSX.Element
  if (entry.kind === 'nebula') art = <NebulaArt side={entry.side} tier={entry.tier} found={found} />
  else if (entry.kind === 'rare') art = <BlockArt id={entry.block} found={found} />
  else if (entry.kind === 'famous') art = <CubeArt found={found} height={entry.height} />
  else {
    const spot = earthSpot(coordHex)
    art = spot ? <GlobeArt found={found} spot={spot} /> : <RingArt found={found} />
  }
  return (
    <Chamfer className={`codex-frame${found ? ' is-found' : ' is-dark'}${pinned ? ' is-pinned' : ''}`}>
      {art}
      {pinned && <span className="codex-frame__pin"><Pin size={11} strokeWidth={2.5} aria-hidden /></span>}
    </Chamfer>
  )
}
