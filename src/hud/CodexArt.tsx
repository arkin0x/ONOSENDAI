/**
 * CodexArt.tsx - a CODEX entry's picture, inside the shared 80px chamfered frame (hud/ui/Chamfer.tsx), drawn by hand
 * from what the entry is, with no file to fetch (terrain/BagCodex.tsx; the profile's pins, hud/ProfileView.tsx).
 *
 * - A nebula tier: a soft cloud in the nebula's own colours (scene/nebulaPuffs.ts NEBULA_COLOURS, faint to core),
 *   fuller and hotter toward the core.
 * - A rare block: the block itself (terrain/Swatch.tsx), glowing as it does on the hotbar.
 * - A famous block: the hyperspace block's gold cube, its height under it.
 * - A landfall: the Earth turned to face the landfall, a gold point where it fell.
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

/** The nebula's colour at a tier (1 faint haze to 4 core), as an rgba() at `a`. */
function nebulaColour(side: 'blue' | 'red', tier: number, a: number): string {
  const { faint, core } = NEBULA_COLOURS[side]
  const t = (tier - 1) / 3
  const [r, g, b] = srgb(faint.map((f, i) => f + (core[i]! - f) * t))
  return `rgba(${r}, ${g}, ${b}, ${a.toFixed(2)})`
}

/** Where a cloud's puffs sit (percent), and how far each reaches: the same lumpy cloud for every tier. */
const PUFFS: ReadonlyArray<readonly [number, number, number, number]> = [
  [46, 50, 1, 44],
  [64, 40, 0.8, 34],
  [58, 66, 0.7, 32],
  [30, 60, 0.6, 30],
  [34, 36, 0.5, 26],
]

function NebulaArt({ side, tier, found }: { side: 'blue' | 'red'; tier: number; found: boolean }): JSX.Element {
  const strength = 0.35 + 0.16 * tier
  const layers = PUFFS.slice(0, 2 + tier).map(([x, y, w, r]) => {
    const c = found ? nebulaColour(side, tier, strength * w) : `rgba(150, 168, 190, ${(0.2 * w).toFixed(2)})`
    return `radial-gradient(circle at ${x}% ${y}%, ${c} 0, transparent ${r}%)`
  })
  // The core's hot knot, where the cloud is thickest.
  if (found && tier >= 3) layers.unshift(`radial-gradient(circle at 47% 50%, ${nebulaColour(side, 4, 0.55 + 0.2 * (tier - 3))} 0, transparent 14%)`)
  return <span className={`codex-art codex-art--nebula${found ? '' : ' is-dark'}`} style={{ backgroundImage: layers.join(', ') } as CSSProperties} />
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

/** The angle a turn is folded into, -180 to 180. */
const fold = (d: number): number => ((((d + 180) % 360) + 360) % 360) - 180

function GlobeArt({ found, coordHex }: { found: boolean; coordHex: string | null }): JSX.Element {
  const p = coordHex ? xyzOfHex(coordHex) : null
  const at = p ? axesToLatLon(p.x, p.y, p.z) : { lat: 0, lon: 0 }
  const R = 22
  const c = 26
  const rad = Math.PI / 180
  // The globe faces the landfall's longitude, from the equator: parallels are level lines, meridians half ellipses.
  const meridians: string[] = []
  for (let m = -180; m < 180; m += 30) {
    const d = fold(m - at.lon)
    if (Math.abs(d) >= 90 || Math.abs(d) < 1) continue
    const rx = Math.abs(R * Math.sin(d * rad))
    meridians.push(`M${c} ${c - R}A${rx.toFixed(2)} ${R} 0 0 ${d > 0 ? 1 : 0} ${c} ${c + R}`)
  }
  const parallels = [-60, -30, 30, 60].map((lat) => {
    const y = c - R * Math.sin(lat * rad)
    const w = R * Math.cos(lat * rad)
    return `M${(c - w).toFixed(2)} ${y.toFixed(2)}H${(c + w).toFixed(2)}`
  })
  const dotY = c - R * Math.sin(at.lat * rad)
  return (
    <span className={`codex-art codex-art--globe${found ? '' : ' is-dark'}`}>
      <svg viewBox="0 0 52 52" width="52" height="52" aria-hidden>
        <circle className="codex-globe__disc" cx={c} cy={c} r={R} />
        <path className="codex-globe__grid" d={[...meridians, ...parallels, `M${c - R} ${c}H${c + R}`, `M${c} ${c - R}V${c + R}`].join('')} />
        {/* The spot, where it is known: a landfall pinned on a profile carries its height alone. */}
        {found && p && <circle className="codex-globe__glow" cx={c} cy={dotY} r={5} />}
        {found && p && <circle className="codex-globe__dot" cx={c} cy={dotY} r={2.2} />}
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
 * An entry's picture in its frame. `coordHex`: a landfall's place, to turn the globe to it. `pinned`: the pin's mark
 * in the frame's corner.
 */
export function CodexArt({ entry, found, coordHex = null, pinned = false }: { entry: CodexEntry; found: boolean; coordHex?: string | null; pinned?: boolean }): JSX.Element {
  let art: JSX.Element
  if (entry.kind === 'nebula') art = <NebulaArt side={entry.side} tier={entry.tier} found={found} />
  else if (entry.kind === 'rare') art = <BlockArt id={entry.block} found={found} />
  else if (entry.kind === 'famous') art = <CubeArt found={found} height={entry.height} />
  else art = <GlobeArt found={found} coordHex={coordHex} />
  return (
    <Chamfer className={`codex-frame${found ? ' is-found' : ' is-dark'}${pinned ? ' is-pinned' : ''}`}>
      {art}
      {pinned && <span className="codex-frame__pin"><Pin size={11} strokeWidth={2.5} aria-hidden /></span>}
    </Chamfer>
  )
}
