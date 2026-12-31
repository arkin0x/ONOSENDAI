/**
 * useTargets.ts — what is worth pointing at right now.
 *
 * Deliberately a list rather than a hardcoded Earth. The same marker serves any
 * fixed landmark and, once there is anyone else here, any other avatar: the
 * problem a target solves is "this thing is somewhere in 2^85 and I cannot see
 * it", which is identical whether the thing is a planet or a person.
 */

import { useMemo, useRef } from 'react'
import { EARTH } from '../lib/palette'
import { STARRED_CHUNK_TARGET, STARRED_PLACE_TARGET, WELL_TARGET, placeReached, targetColor, type CyberTarget } from '../lib/targets'
import { usePresence, type Person } from '../store/usePresence'
import { VERDICT_FADE_MS } from '../lib/verdictFade'
import { useCyberspace } from '../store/useCyberspace'
import { useMutes } from '../store/useMutes'
import { useStarredChunks, type WellTarget } from '../store/starredChunks'
import { useStarred } from '../store/useStarred'
import { placeKey, placeName } from '../lib/starred'
import { parseViewAt } from '../lib/viewAt'
import { parseChunkKey } from '../lib/terrain/coords'
import { STAR_GOLD, chunkCentre, chunkName } from '../lib/terrain/starredChunk'
import { AVATAR_REACH, avatarDrawnInView } from '../scene/avatarInView'
import { useDrawReach } from '../scene/buildZoom'
import { useFlares, shownFlares } from '../store/useFlares'
import { flareLook } from '../lib/flare/flareLook'
import { lineShown, nearestFirst } from '../lib/flare/flareView'
import { wildCentreAt, wildSizeWords } from '../lib/wildWells/watch'
import { placedCode, wildCode } from '../lib/wildWells/wellCode'
import { wildWellsOn } from '../lib/wildWells/switch'
import { wildClock } from '../store/wildClock'

/** The most flare markers (and far lines) shown at once: the nearest. */
export const FLARE_MARKERS = 8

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

/**
 * The markers for the people here you have not targeted: the same marker a target gets, dimmer. Someone a proven break
 * just moved (ruling 1 of 12-25, back to spawn) keeps theirs with the avatar: a marker fading out where they were drawn
 * (`fading`, id `fading:<pubkey>`), and the one at their spawn fading in after it (Person `verdictAt`), so the tag never
 * sits at the spawn beside an empty spot while the avatar is still fading where it stood.
 */
export function presenceTags(
  people: Record<string, Person>,
  fading: Record<string, { position: Person['position']; plane: Person['plane']; at: number }>,
  skip: { me: string; focus: string; tracked: Record<string, unknown>; plane: number; blocked: ReadonlySet<string>; flaring: ReadonlySet<string> },
  now: number,
): CyberTarget[] {
  const out: CyberTarget[] = []
  const left = (pk: string, plane: number): boolean => pk === skip.me || pk === skip.focus || !!skip.tracked[pk] || plane !== skip.plane || skip.blocked.has(pk) || skip.flaring.has(pk)
  for (const p of Object.values(people)) {
    if (left(p.pubkey, p.plane)) continue
    const fadingIn = p.verdictAt !== undefined && now < p.verdictAt + 2 * VERDICT_FADE_MS
    out.push({ id: p.pubkey, label: `${p.pubkey.slice(0, 8)}…`.toUpperCase(), color: targetColor(p.pubkey), at: p.position, presence: true, ...(fadingIn ? { fade: { mode: 'in' as const, at: p.verdictAt! } } : {}) })
  }
  for (const [pk, f] of Object.entries(fading)) {
    if (left(pk, f.plane) || now >= f.at + VERDICT_FADE_MS) continue
    out.push({ id: `fading:${pk}`, pubkey: pk, label: `${pk.slice(0, 8)}…`.toUpperCase(), color: targetColor(pk), at: f.position, presence: true, fade: { mode: 'out', at: f.at } })
  }
  return out
}

/**
 * The marker for the gravity well set as the HUD target, in the plane the scene shows, or null (owner, 2026-12-27: "TARGET
 * for wells ... For wild wells the target moves; it should follow the well"). A placed well's is where it stands, at its
 * gibson's centre as it is drawn. A wild well's follows it: its core (the first of a pair, where VIEW WELL looks) from its
 * orbit and the wild wells' clock every frame, the same as the scene draws it from (scene/WildWells.tsx), so a ship's
 * pointer always heads to where it is now. None while wild wells are off.
 */
export function wellTargetMarker(t: WellTarget | null, plane: number, now: () => number = () => wildClock.now()): CyberTarget | null {
  if (!t) return null
  if (t.kind === 'placed') return t.plane === plane ? { id: WELL_TARGET, label: `WELL ${placedCode(t.event)}`, color: STAR_GOLD, at: t.at } : null
  const w = t.well
  if (w.plane !== plane || !wildWellsOn()) return null
  return { id: WELL_TARGET, label: `${wildSizeWords(w).toUpperCase()} WILD WELL ${wildCode(w.id)}`, color: STAR_GOLD, at: wildCentreAt(w, now()), track: () => wildCentreAt(w, now()) }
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
  const fading = usePresence((s) => s.fading)
  const me = useCyberspace((s) => s.identity.pubkey)
  // Nobody blocked gets a marker, a target included (store/useMutes).
  const blocked = useMutes((s) => s.muted.pubkeys)
  // A saved chunk set as the HUD TARGET (terrain/SavedChunks.tsx): its key and name.
  const chunkTarget = useStarredChunks((s) => (s.guide?.hud ? s.guide.key : null))
  // A saved place set as the HUD TARGET (terrain/SavedPlaces.tsx): the place itself, while it is on the list.
  const placeTarget = useStarredChunks((s) => s.place)
  const places = useStarred((s) => s.places)
  // A gravity well set as the HUD TARGET (hud/AuroraChip.tsx, terrain/BagCodexWells.tsx).
  const wellTarget = useStarredChunks((s) => s.well)
  const spot = useMemo(() => {
    const place = placeTarget ? places.find((p) => placeKey(p) === placeTarget) : undefined
    const at = place ? parseViewAt(place.input, place.plane) : null
    return place && at ? { name: placeName(place), plane: at.plane, position: at.position } : null
  }, [placeTarget, places])
  // Standing on it, it has no marker (lib/targets.ts placeReached): from where the scene is.
  const reached = useRef(false)
  const onSpot = useCyberspace((s) => (reached.current = spot !== null && spot.plane === s.anchorPlane && placeReached(reached.current, s.anchor, spot.position)))
  // Beacon flares burning, and where the view is to a few thousand gibsons (whether a flare's marker needs its line).
  const flaresLive = useFlares((s) => s.live)
  const ownFlare = useFlares((s) => s.own)
  const anchorCoarse = useCyberspace((s) => `${s.anchor.x >> 11n},${s.anchor.y >> 11n},${s.anchor.z >> 11n}`)
  const chunkLabel = useStarredChunks((s) => {
    const e = s.guide?.hud ? s.entries.find((x) => x.c === s.guide!.key) : undefined
    return e ? chunkName(e) : ''
  })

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
    // A beacon flare burning (owner, 2026-12-11): its lighter marked as a target is, at the flare, with the flare's
    // mark after the name; their presence marker gives way to it. Your own needs none. At most FLARE_MARKERS, the
    // nearest by the flare's own coordinate (review of #1250, M2). Someone you target keeps one marker, theirs, with
    // the mark. In either plane (owner, 2026-12-12: a flare in I-space is seen from D-space and the other way round):
    // one in the other plane carries the thin far line, as one out of its sector does (lib/flare/flareView.ts
    // lineShown), and tapping it SPECTATEs as ever.
    const flaring = new Set<string>()
    const anchor = useCyberspace.getState().anchor
    const burning = shownFlares({ live: flaresLive, own: ownFlare }, me, blocked, Math.floor(Date.now() / 1000))
      .filter((f) => !f.mine && f.pubkey !== focus)
    for (const f of nearestFirst(burning, anchor, FLARE_MARKERS)) {
      // Their presence marker here gives way only to a flare in this plane: one in the other plane is not where they are.
      if (f.plane === plane) flaring.add(f.pubkey)
      const color = flareLook(f.block).color
      const mine = out.findIndex((t) => t.id === f.pubkey)
      if (mine >= 0) { out[mine] = { ...out[mine], flare: { pubkey: f.pubkey, plane: f.plane, color, line: false, onTarget: true } }; continue }
      out.push({ id: `flare:${f.pubkey}`, label: `${f.pubkey.slice(0, 8)}…`.toUpperCase(), color: targetColor(f.pubkey), at: f.at, flare: { pubkey: f.pubkey, plane: f.plane, color, line: lineShown(f.at, f.plane, anchor, plane) } })
    }
    for (const t of presenceTags(people, fading, { me, focus, tracked, plane, blocked, flaring }, Date.now())) out.push(t)
    // While the camera is anywhere you are not (someone else's eyes, a
    // hyperspace stop, EARTH, a shard), the way home is a thing worth
    // pointing at from anywhere; the projector's distance readout doubles as
    // how far the viewed place is from where you actually stand.
    if ((spectating || focused) && headPlane === plane && !youDrawn) out.push({ id: 'you', label: 'YOU', color: YOU, at: position })
    // The saved chunk you set as the HUD TARGET: its centre, in gold, in its own plane only.
    const chunk = chunkTarget ? parseChunkKey(chunkTarget) : null
    if (chunk && chunk.plane === plane) out.push({ id: STARRED_CHUNK_TARGET, label: (chunkLabel || 'SAVED CHUNK').toUpperCase(), color: STAR_GOLD, at: chunkCentre(chunk) })
    // The saved place you set as the HUD TARGET: the coordinate itself, as the chunk's marker, in its own plane only.
    // Standing on it, none.
    if (spot && spot.plane === plane && !onSpot) out.push({ id: STARRED_PLACE_TARGET, label: spot.name.toUpperCase(), color: STAR_GOLD, at: spot.position })
    // The well you set as the HUD TARGET, as the place's marker, in its own plane only; a wild one follows its orbit.
    const well = wellTargetMarker(wellTarget, plane)
    if (well) out.push(well)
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
  }, [plane, headPlane, spectating, focused, youDrawn, position, tracked, focus, people, fading, me, viewingEarth, blocked, chunkTarget, chunkLabel, spot, onSpot, wellTarget, flaresLive, ownFlare, anchorCoarse])
}
