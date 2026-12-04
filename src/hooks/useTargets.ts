/**
 * useTargets.ts — what is worth pointing at right now.
 *
 * Deliberately a list rather than a hardcoded Earth. The same marker serves any
 * fixed landmark and, once there is anyone else here, any other avatar: the
 * problem a target solves is "this thing is somewhere in 2^85 and I cannot see
 * it", which is identical whether the thing is a planet or a person.
 */

import { useMemo } from 'react'
import { EARTH } from '../lib/palette'
import { targetColor, type CyberTarget } from '../lib/targets'
import { usePresence } from '../store/usePresence'
import { samePosition, useCyberspace } from '../store/useCyberspace'
import type { Position } from '../lib/space'
import { useMutes } from '../store/useMutes'
import { useStarredChunks } from '../store/starredChunks'
import { useGoal } from '../store/useGoal'
import { parseChunkKey } from '../lib/terrain/coords'
import { STAR_GOLD, chunkCentre, chunkName } from '../lib/terrain/starredChunk'
import { AVATAR_REACH, avatarDrawnInView } from '../scene/avatarInView'
import { useDrawReach } from '../scene/buildZoom'

/** The avatar's own red, so the marker for you is the color you are drawn in. */
const YOU = '#ff2323'

/** §9.7: dataspace is centred on the half-axis point, 1 km = 1000 * 2^33. */
const EARTH_CENTRE = 1n << 84n
const EARTH_RADIUS = 6371n * 1000n * (1n << 33n)

/**
 * Whether a focus is on the planet: its centre, a point on its surface, or a
 * landfall block. Judged by where the focus is rather than by what it is
 * called, so every way of looking at Earth counts. Earth is 2^55.6 gibsons
 * in radius and the next thing in dataspace is some 10^8 radii away, so a
 * box of 2^57 a side around the centre holds the planet and nothing else.
 */
export function onEarth(focus: { position: { x: bigint; y: bigint; z: bigint }; plane: number } | null): boolean {
  if (!focus || focus.plane !== 0) return false
  const reach = 1n << 57n
  const near = (v: bigint): boolean => (v > EARTH_CENTRE ? v - EARTH_CENTRE : EARTH_CENTRE - v) <= reach
  return near(focus.position.x) && near(focus.position.y) && near(focus.position.z)
}

/** Whether you stand in the chunk of a plotted spot (or on the spot itself): its marker has done its work. */
export function plotReached(target: Position, plane: number, here: Position, herePlane: number): boolean {
  return plane === herePlane && target.x >> 5n === here.x >> 5n && target.y >> 5n === here.y >> 5n && target.z >> 5n === here.z >> 5n
}

export function useTargets(): CyberTarget[] {
  const plane = useCyberspace((s) => s.anchorPlane)
  const spectating = useCyberspace((s) => s.spectate !== null)
  const focused = useCyberspace((s) => s.focus !== null)
  const position = useCyberspace((s) => s.position)
  const headPlane = useCyberspace((s) => s.headPlane)
  // Your avatar drawn in your own VIEW (scene/Avatar.tsx; owner, 2026-12-03: "I should be able to see my avatar in
  // VIEW mode and not a 'YOU' hud pointer"): no marker for what is in the scene already. Out past the field's reach,
  // or in a VIEW of the other plane, the marker is the way home again.
  const reach = useDrawReach((s) => Math.max(AVATAR_REACH, s.reach))
  const youDrawn = useCyberspace((s) => avatarDrawnInView(s, reach))
  const tracked = useCyberspace((s) => s.targets)
  const focus = useCyberspace((s) => s.focusPubkey())
  // Looking at the planet, from anywhere on or in it: the marker points at
  // its core, and says so, since from the surface the centre is straight down.
  const viewingEarth = useCyberspace((s) => onEarth(s.focus))
  const people = usePresence((s) => s.people)
  const me = useCyberspace((s) => s.identity.pubkey)
  // Nobody blocked gets a marker, a target included (store/useMutes).
  const blocked = useMutes((s) => s.muted.pubkeys)
  // A saved chunk set as the HUD TARGET (terrain/SavedChunks.tsx): its key and name.
  const chunkTarget = useStarredChunks((s) => (s.guide?.hud ? s.guide.key : null))
  const chunkLabel = useStarredChunks((s) => {
    const e = s.guide?.hud ? s.entries.find((x) => x.c === s.guide!.key) : undefined
    return e ? chunkName(e) : ''
  })
  // A spot PLOT set from SAVED (terrain/savedActs.ts plotTo): marked until you reach its chunk or the goal goes.
  const plotted = useGoal((s) => (s.goal?.plotted ? s.goal : null))

  return useMemo(() => {
    const out: CyberTarget[] = []
    // Tracked pubkeys first, except the one the scene is looking through: a
    // marker for the avatar you are standing on would sit on your own centre.
    // Only targets in the plane the scene is showing: a coordinate in the
    // other plane is not a place in this one (§2.4).
    for (const t of useCyberspace.getState().targetList()) {
      if (t.id === focus || blocked.has(t.id)) continue
      const tr = tracked[t.id]
      if (tr && tr.plane !== plane) continue
      out.push(t)
    }
    // Everyone else in the sector, at any distance: the same marker a target
    // gets, dimmer, so a person shows at the screen's edge before they are in
    // the field, and passing one without knowing stops being the normal case.
    // Same plane rule as a target; your targets and you are already covered.
    for (const p of Object.values(people)) {
      if (p.pubkey === me || p.pubkey === focus || tracked[p.pubkey] || p.plane !== plane || blocked.has(p.pubkey)) continue
      out.push({ id: p.pubkey, label: `${p.pubkey.slice(0, 8)}…`.toUpperCase(), color: targetColor(p.pubkey), at: p.position, presence: true, person: true })
    }
    // While the camera is anywhere you are not (someone else's eyes, a
    // hyperspace stop, EARTH, a shard), the way home is a thing worth
    // pointing at from anywhere; the projector's distance readout doubles as
    // how far the viewed place is from where you actually stand.
    if ((spectating || focused) && headPlane === plane && !youDrawn) out.push({ id: 'you', label: 'YOU', color: YOU, at: position })
    // The saved chunk you set as the HUD TARGET: its centre, in gold, in its own plane only.
    const chunk = chunkTarget ? parseChunkKey(chunkTarget) : null
    if (chunk && chunk.plane === plane) out.push({ id: 'starred-chunk', label: (chunkLabel || 'SAVED CHUNK').toUpperCase(), color: STAR_GOLD, at: chunkCentre(chunk) })
    // The spot PLOT marked, in gold, in its own plane, gone once you stand in its chunk; not again where the chunk's TARGET is.
    if (plotted && plotted.plane === plane && !plotReached(plotted.target, plotted.plane, position, headPlane) && !(chunk && chunk.plane === plotted.plane && samePosition(chunkCentre(chunk), plotted.target))) {
      out.push({ id: 'plot', label: plotted.label.toUpperCase(), color: STAR_GOLD, at: plotted.target })
    }
    // Ideaspace has no physical mapping, so there is no planet in it to point at.
    if (plane === 0) {
      out.push({
        id: 'earth',
        label: viewingEarth ? "EARTH'S CORE" : 'EARTH',
        color: EARTH,
        at: { x: EARTH_CENTRE, y: EARTH_CENTRE, z: EARTH_CENTRE },
        radius: EARTH_RADIUS,
      })
    }
    return out
    // tracked is what targetList reads; listed so the memo follows it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plane, headPlane, spectating, focused, youDrawn, position, tracked, focus, people, me, viewingEarth, blocked, chunkTarget, chunkLabel, plotted])
}
