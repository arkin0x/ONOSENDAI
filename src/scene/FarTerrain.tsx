/**
 * FarTerrain.tsx - the blocks round a far focus, as of now: the avatar you
 * spectate (owner, 2026-12-11: "clicking on the flair chip should spectate
 * that user, so then everything loads as expected"), or wherever VIEW looks
 * away from your own field (owner, 2026-12-11: "I'm trying to view what's at
 * block 101 and nothing is loading??? I know stuff is there..."): hyperspace
 * VIEW, a stop or a /C/ link, a starred place, or just panning there.
 *
 * Your own field (TerrainLayer) loads only round your own head, so a far
 * focus stood in empty space. While there is one, the chunk it is in and its
 * 26 neighbours are read with TV's reader (lib/tv/terrainReader.ts: anyone's
 * chunks, their region keys worked out from the public coordinate), stacked
 * as of now, meshed off the page and drawn as TV draws a TERRAIN shot
 * (scene/TvTerrain.tsx), less the chunks your own field already draws, which
 * keep yours. A live subscription for layers (kind 33339) in those chunks
 * reads one again as a layer lands. store/useTvTerrain.ts farTerrainTick
 * does the work, a few times a second, never per frame.
 *
 * Bounded, so the relay is never flooded (owner: do not overload the relay):
 * a focus counts only at zooms where blocks are drawn at all (TerrainLayer
 * MAX_SCALE), spectating too, and VIEW only where your own field does not
 * already draw the focus's chunk (farFocus); a focus is taken up only once
 * it has stayed in one chunk FAR_SETTLE_MS, so panning fast across many
 * chunks reads and subscribes to none of them on the way (FocusSettle); the
 * reader asks at most a few batches at once and skips those for a ring no
 * longer drawn, keeps less on a phone (lib/tv/terrainReader.ts
 * farReaderLimits); one live subscription, on the canonical relay alone,
 * its layers read again together a few times a second at most; the drawing
 * is worked out again only when something it is drawn from changed
 * (store/useTvTerrain.ts farTerrainTick); and the reader is let go
 * FAR_LINGER_MS after the last focus (RETURN, back at your head, zoomed out),
 * so a zoom out and in again does not start it over. Never while TV is on.
 *
 * Reading only: nothing here signs, publishes or keeps anything past the
 * focus.
 */

import { useEffect, useState } from 'react'
import type { Position, ViewAxes } from '../lib/space'
import { useCyberspace } from '../store/useCyberspace'
import { startFarTerrain, farTerrainTick, stopFarTerrain } from '../store/useTvTerrain'
import { terrainSession } from '../store/useTerrain'
import { chunkKey, chunkOf } from '../lib/terrain/coords'
import { MAX_SCALE } from './TerrainLayer'
import { TvTerrain } from './TvTerrain'

/** How often the focus's chunks are worked out again, ms. */
export const FAR_TERRAIN_MS = 500
/** How long a focus must stay in one chunk before its chunks are read, ms. */
export const FAR_SETTLE_MS = 700
/** How long the reader is kept after the last focus, ms. */
export const FAR_LINGER_MS = 5000

/** Whether your own field draws the chunk `key` (lib/terrain/coords.ts chunkKey): its blocks are in hand. */
export function ownFieldDraws(key: string): boolean {
  const slot = terrainSession?.world.slotByKey(key)
  return !!slot && !!slot.blocks
}

/** A far focus: whose (the spectated pubkey) or 'view', where it is, and its plane. */
export interface FarFocus { id: string; position: Position; plane: number }

/** What farFocus reads of the scene's state. */
export interface FocusState {
  spectate: { pubkey: string } | null
  anchor: Position
  anchorPlane: number
  scaleExp: number
  atHead: () => boolean
}

/**
 * The far focus now, or null: only at a zoom blocks are drawn at all
 * (TerrainLayer MAX_SCALE), so zoomed out nothing is read or meshed (review
 * of #1257); there, the spectated avatar; else VIEW away from your head,
 * where your own field does not draw the chunk looked at.
 */
export function farFocus(s: FocusState, ownDraws: (key: string) => boolean = ownFieldDraws): FarFocus | null {
  if (s.scaleExp > MAX_SCALE) return null
  if (s.spectate) return { id: s.spectate.pubkey, position: s.anchor, plane: s.anchorPlane }
  if (s.atHead()) return null
  const p = s.anchor
  if (ownDraws(chunkKey(chunkOf(p.x, p.y, p.z, s.anchorPlane)))) return null
  return { id: 'view', position: p, plane: s.anchorPlane }
}

/**
 * Holds a focus back until it has stayed in one chunk FAR_SETTLE_MS: what
 * `take` hands on is the settled focus (moving freely inside its chunk), or
 * the last settled one while a new chunk is waiting, or null with none.
 */
export class FocusSettle {
  private settled: FarFocus | null = null
  private settledKey = ''
  private waiting = ''
  private since = 0
  take(f: FarFocus | null, now: number): FarFocus | null {
    if (!f) { this.settled = null; this.settledKey = ''; this.waiting = ''; return null }
    const key = `${f.id}|${chunkKey(chunkOf(f.position.x, f.position.y, f.position.z, f.plane))}`
    if (key === this.settledKey) { this.settled = f; this.waiting = ''; return f }
    if (key !== this.waiting) { this.waiting = key; this.since = now }
    if (now - this.since >= FAR_SETTLE_MS) { this.settled = f; this.settledKey = key; this.waiting = ''; return f }
    return this.settled
  }
}

/** Whether there is a far focus now (the scene re-renders only when this changes). */
function focusNow(s: FocusState): boolean {
  return farFocus(s) !== null
}

/** The blocks round the far focus, as of now, while there is one. */
export function FarTerrain({ axes }: { axes: ViewAxes }): JSX.Element | null {
  const active = useCyberspace(focusNow)
  // The reader stays a while after the last focus, so a zoom out and in, or a step home and back, does not start it over.
  const [on, setOn] = useState(false)
  useEffect(() => {
    if (active) { setOn(true); return }
    const t = setTimeout(() => setOn(false), FAR_LINGER_MS)
    return () => clearTimeout(t)
  }, [active])
  useEffect(() => {
    if (!on) return
    startFarTerrain()
    const settle = new FocusSettle()
    const tick = (): void => {
      const f = settle.take(farFocus(useCyberspace.getState()), performance.now())
      farTerrainTick(f ? { ...f, now: Math.floor(Date.now() / 1000), ownDraws: ownFieldDraws } : null)
    }
    tick()
    const timer = setInterval(tick, FAR_TERRAIN_MS)
    return () => { clearInterval(timer); stopFarTerrain() }
  }, [on])
  return on ? <TvTerrain axes={axes} cutaway={false} /> : null
}
