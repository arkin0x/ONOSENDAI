/**
 * targets.ts — things worth pointing at, wherever they are.
 *
 * A target is anything in cyberspace you should be able to find from anywhere:
 * Earth today, the black sun once it exists, and other avatars once there is
 * anyone else here. They all pose the same problem, which is that the space is
 * 2^85 across and the view is about fifty cells, so the overwhelmingly likely
 * state of any given landmark is "not on screen and very far away".
 *
 * One mechanism covers both cases rather than two that have to agree. In frame,
 * a target is a reticle on the thing itself. Out of frame, the same target is a
 * chevron on the edge nearest it. Either way the label and the distance are the
 * same, so it reads as one object that happens to be visible or not.
 *
 * The projection is written here per frame by a component inside the Canvas and
 * read by a DOM overlay outside it. A module-level record rather than store
 * state for the usual reason: it changes every frame and nothing should re-render
 * because of it. React only sees the target LIST, which changes when the world
 * does.
 */

import type { Object3D } from 'three'
import { formatDistance } from 'sno-core/scale'
import type { LabelAnchor } from './avatarLabel'
import type { Position } from './space'

export interface CyberTarget {
  id: string
  label: string
  color: string
  /** Absolute cyberspace coordinate. */
  at: Position
  /**
   * A target that moves (a wild well on its orbit: lib/wildWells): where it is now, asked by the projector every frame,
   * so its marker and a ship's pointer follow it. `at` is where it was when the list was made.
   */
  track?: () => Position
  /** Drawn as a ring of this many gibsons, when it has a real extent. */
  radius?: bigint
  /** Someone in the sector you have not targeted: the same marker, dimmer. */
  presence?: boolean
  /**
   * A beacon flare burning (store/useFlares.ts): its lighter, its block's colour, and whether the marker carries the
   * thin line with sparks that stands for its plume when the plume is out of reach (lib/flare/flareView.ts).
   */
  flare?: { pubkey: string; plane: number; color: string; line: boolean; onTarget?: boolean }
  /** Whose marker this is when its id is not their pubkey: the tag left where a proven break took them from. */
  pubkey?: string
  /**
   * A proven break's move (store/usePresence.ts `fading`, Person `verdictAt`): the marker fades out where they were
   * and in at their spawn with the avatar (scene/verdictFade.ts verdictFadeAt), never snapping ahead of it.
   */
  fade?: { mode: 'out' | 'in'; at: number }
}

/**
 * The targets the HUD marks, less the avatars hidden in the sector chip
 * (store/avatarHide.ts; owner, 2026-12-09: "an avatar in your target panel
 * still appears even if muted here"): only a `presence` marker, someone
 * nearby you have not targeted, is ever left out. A target, Earth, a saved
 * chunk and YOU always keep theirs. Nobody hidden, the same list.
 */
export function withoutHidden(targets: CyberTarget[], hidden: (pubkey: string) => boolean, any = true): CyberTarget[] {
  // A flare's marker stands for its lighter as a presence marker does: hidden with them (review of #1250). One on a
  // target's own marker is the target's, and stays.
  const standIn = (t: CyberTarget): string | null => (t.presence ? t.pubkey ?? t.id : t.flare && !t.flare.onTarget ? t.flare.pubkey : null)
  return any ? targets.filter((t) => { const pk = standIn(t); return pk === null || !hidden(pk) }) : targets
}

/** The targets less every beacon flare's marker, and the flare's mark on a target's own (the first-arrival tutorial shows none). */
export function withoutFlares(targets: CyberTarget[]): CyberTarget[] {
  return targets.filter((t) => !t.flare || t.flare.onTarget).map((t) => (t.flare ? { ...t, flare: undefined } : t))
}

export interface TargetScreen {
  /** Normalised device coordinates, before the edge clamp. */
  x: number
  y: number
  /** False when behind the camera or outside the frustum. */
  onScreen: boolean
  /** Behind the camera's side, this frame, with nothing held (the HUD holds it: lib/behindMarker backMode). */
  behind: boolean
  /**
   * The unit vector toward the target in the camera's own frame (x right, y
   * up, the camera looking down -z): which way round to turn to face it
   * (lib/behindMarker).
   */
  vx: number
  vy: number
  vz: number
  /** Distance from the avatar, in gibsons. */
  distance: bigint
  /** On-screen radius in pixels, 0 when the target has no extent to show. */
  px: number
  /**
   * The avatar as drawn, when it is drawn: the middle of its bounds and their
   * lowest point on screen, so the name and picture sit under the avatar
   * itself rather than at its cell's corner (lib/avatarLabel; arkinox,
   * 2026-10-11). Absent while no avatar is drawn for the target.
   */
  avatar?: LabelAnchor
  /**
   * Set only on what the player chose to be pointed at: the saved chunk, the saved place or the gravity well set as the
   * HUD target, or a player on their targets list (chosenKind). Earth, YOU, a stranger in the sector and a flare have none. A ship's
   * target mark reads only these (lib/ships/look/senses.ts).
   */
  chosen?: Chosen
}

/** What the player chose to be pointed at: the saved chunk, the saved place or the well set as the HUD target (one of the three at most), or a player. */
export type Chosen = 'chunk' | 'place' | 'well' | 'player'

/** Whether it is the HUD target (a saved chunk, a saved place or a gravity well), not a player: there is one at most. */
export const hudChosen = (c: Chosen | undefined): boolean => c === 'chunk' || c === 'place' || c === 'well'

/** The id of the saved chunk set as the HUD target, as a target (hooks/useTargets.ts). */
export const STARRED_CHUNK_TARGET = 'starred-chunk'
/** The id of the saved place set as the HUD target, as a target: the same marker, at the coordinate itself. */
export const STARRED_PLACE_TARGET = 'starred-place'
/** The id of the gravity well set as the HUD target (store/starredChunks.ts `well`), placed or wild: the same marker. */
export const WELL_TARGET = 'starred-well'

/** A chunk's edge in gibsons, and the most chunks a distance is still told in ("131,072 chunks": lib/terrain/starredChunk.ts PLAIN_COUNT_MAX). */
const CHUNK_EDGE = 32n, CHUNKS_TOLD = 1n << 17n

/**
 * How far the HUD target is, as its marker says it: the distance as every marker gives it, then the same length in
 * chunk edges, rounded ("6.29 nm - 247 chunks", "3.73 nm - 1 chunk", "4.49 \u03bcm - 1,204 chunks"; owner, 2026-12-24:
 * "another cyberspace unit to feel the distance by"). The distance alone under one chunk, and past CHUNKS_TOLD, where
 * the count would say nothing.
 */
export function targetDistance(gibsons: bigint): string {
  const first = formatDistance(gibsons)
  if (gibsons < CHUNK_EDGE) return first
  const chunks = (gibsons + CHUNK_EDGE / 2n) / CHUNK_EDGE
  if (chunks > CHUNKS_TOLD) return first
  return `${first} - ${chunks.toLocaleString('en-US')} ${chunks === 1n ? 'chunk' : 'chunks'}`
}

/**
 * Standing on a targeted place (owner's ruling, 2026-12-24): within PLACE_HERE gibsons of it, on the longest axis as
 * its distance is told, its marker and the ship's pointer go away; from PLACE_AWAY they are back. Between the two it
 * stays as it was, so it never flickers. The target itself stays on.
 */
export const PLACE_HERE = 3n, PLACE_AWAY = 4n
export function placeReached(was: boolean, from: { x: bigint; y: bigint; z: bigint }, at: { x: bigint; y: bigint; z: bigint }): boolean {
  const gap = (a: bigint, b: bigint): bigint => (a > b ? a - b : b - a)
  const dx = gap(from.x, at.x), dy = gap(from.y, at.y), dz = gap(from.z, at.z)
  const far = dx > dy ? (dx > dz ? dx : dz) : dy > dz ? dy : dz
  return far <= PLACE_HERE ? true : far >= PLACE_AWAY ? false : was
}

/**
 * Whether the player chose this target, and as what: the saved chunk, place or well they set as the HUD target, or a player on their
 * targets list (the only targets whose id is a pubkey and that are not a `presence` marker). Everything else the HUD
 * marks was not chosen: Earth, YOU, someone in the sector, a flare standing for its lighter.
 */
export function chosenKind(t: Pick<CyberTarget, 'id' | 'presence'>): Chosen | undefined {
  if (t.id === STARRED_CHUNK_TARGET) return 'chunk'
  if (t.id === STARRED_PLACE_TARGET) return 'place'
  if (t.id === WELL_TARGET) return 'well'
  if (t.presence) return undefined
  return /^[0-9a-f]{64}$/.test(t.id) ? 'player' : undefined
}

/** Written per frame inside the Canvas, read per frame by the HUD. */
export const targetScreens: Record<string, TargetScreen> = {}

/**
 * Where the camera's line of sight crosses the screen, in normalised device
 * coordinates, written with targetScreens: (0, 0) unless BUILD has shifted
 * the picture to frame the cursor past the HUD (lib/coverBand.ts). A marker
 * off screen points from here, the middle of the picture, not from the
 * middle of the window.
 */
export const viewAxis = { x: 0, y: 0 }

/**
 * The projection's x and y scale (its matrix's elements 0 and 5), written
 * with targetScreens, so a marker for a target behind you points at the
 * same slope as the chevron would at the camera's side (lib/behindMarker
 * backDirection).
 */
export const viewLens = { x: 1, y: 1 }

/**
 * The avatars of other people drawn in the scene right now, by pubkey: the
 * group that holds the shape, so the projector can measure what is actually
 * drawn (arkinox, 2026-10-11). Put here by the scene while one is mounted and
 * taken out when it unmounts.
 */
export const drawnAvatars: Record<string, Object3D> = {}

/**
 * A color for a pubkey, from its own bits, so a target keeps its color
 * across sessions and devices and two targets rarely share one. Hue only;
 * saturation and lightness are fixed so every one of them reads against the
 * dark field and none collides with Earth's blue or the avatar's red by being
 * a wash of either.
 */
export function targetColor(pubkey: string): string {
  const hue = (parseInt(pubkey.slice(0, 4), 16) / 0xffff) * 360
  return `hsl(${hue.toFixed(0)} 90% 62%)`
}
