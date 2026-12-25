/**
 * PresenceAvatars.tsx — the people here whom you have not targeted.
 *
 * Drawn exactly as a target is, in their own color with their name over
 * them, from the presence feed's idea of where they are: the same wireframe
 * or the shard they chose, culled to the field the way targets are. The
 * label is dimmer than a target's, which is the one thing that says "not
 * yet yours". Targeting one is in the sector chip, where the name is, and
 * so is hiding one (store/avatarHide.ts): a hidden avatar is not drawn here.
 * A target is TargetAvatars', so hiding never takes it away.
 *
 * The people where VIEW rests are drawn here too (store/viewPresence.ts; owner, 2026-12-25: "draw people where view?
 * yes"), the same way and within the same reach and zoom, presence's own entry winning for anyone in both.
 */

import { useMemo } from 'react'
import { GRID_RADIUS, placeCentre, type ViewAxes } from '../lib/space'
import { targetColor } from '../lib/targets'
import { alignedOrigin, useCyberspace } from '../store/useCyberspace'
import { presenceDrawn, usePresence, type Person as Present } from '../store/usePresence'
import { useProfile } from '../hooks/useProfile'
import { OtherAvatar } from './OtherAvatar'
import { useMutes } from '../store/useMutes'
import { useDrawReach } from './buildZoom'
import { hiddenIn, useHideChoice } from '../store/avatarHide'
import { AVATAR_SCALE_LIMIT, useViewPresence } from '../store/viewPresence'
import { useLiveOf } from '../store/liveState'

const REACH = GRID_RADIUS * 8

interface PersonProps {
  pubkey: string
  center: [number, number, number]
  position: Present['position']
  /** When the action that put them there was signed (Person `lastActive`): a walk's moves glide over the time between them. */
  movedAt: number
  /** The type of that action: only a walk's moves glide at a walk's pace. */
  movedKind: string
  place: (p: Present['position']) => [number, number, number]
  spawned: boolean
}

function Person({ pubkey, center, position, movedAt, movedKind, place, spawned }: PersonProps): JSX.Element {
  const profile = useProfile(pubkey)
  // As they move now, while they are live (store/liveState.ts); else from their chain alone.
  const live = useLiveOf(pubkey)
  const text = (profile?.name ?? `${pubkey.slice(0, 8)}…`).toUpperCase()
  return <OtherAvatar pubkey={pubkey} color={targetColor(pubkey)} center={center} position={position} movedAt={movedAt} movedKind={movedKind} place={place} spawned={spawned} label={text} labelOpacity={0.6} live={live} />
}

export function PresenceAvatars({ axes }: { axes: ViewAxes }): JSX.Element | null {
  const here = usePresence((s) => s.people)
  const there = useViewPresence((s) => s.people)
  const people = useMemo(() => (Object.keys(there).length === 0 ? here : { ...there, ...here }), [here, there])
  const blocked = useMutes((s) => s.muted.pubkeys)
  const targets = useCyberspace((s) => s.targets)
  const me = useCyberspace((s) => s.identity.pubkey)
  // Whoever scene/Avatar draws: you, or the avatar you spectate.
  const focus = useCyberspace((s) => s.focusPubkey())
  const anchor = useCyberspace((s) => s.anchor)
  const anchorPlane = useCyberspace((s) => s.anchorPlane)
  const scaleExp = useCyberspace((s) => s.scaleExp)
  // The avatars hidden in the sector chip, on this device only.
  const hide = useHideChoice()

  // Where a position is drawn in this render frame; OtherAvatar asks it where
  // someone was, to glide them from there.
  const place = useMemo(() => {
    const origin = alignedOrigin(anchor, scaleExp)
    return (p: Present['position']) => placeCentre(p, origin, scaleExp, axes)
  }, [anchor, scaleExp, axes])

  // As far as the fog's end needs (buildZoom.ts).
  const reach = useDrawReach((s) => Math.max(REACH, s.reach))
  const near = useMemo(() => {
    if (scaleExp >= AVATAR_SCALE_LIMIT) return []
    return presenceDrawn(people, { me, focus, targets, plane: anchorPlane, muted: blocked })
      .filter((p) => !hiddenIn(hide, p.pubkey))
      .map((p) => ({ ...p, centre: place(p.position) }))
      .filter((p) => Math.hypot(...p.centre) <= reach)
  }, [people, targets, me, focus, anchorPlane, scaleExp, place, blocked, reach, hide])

  // Each faces the way its own last move seen here went, turned with the
  // view like every shard and your own avatar (OtherAvatar, lib/facing.ts
  // seenTurn), so a compass turn that puts the world upside down puts them
  // upside down with it.
  if (near.length === 0) return null

  return (
    <>
      {near.map((p) => (
        <Person key={p.pubkey} pubkey={p.pubkey} center={p.centre} position={p.position} movedAt={p.lastActive} movedKind={p.type} place={place} spawned={p.type === 'spawn'} />
      ))}
    </>
  )
}
