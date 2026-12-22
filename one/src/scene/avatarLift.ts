/**
 * avatarLift.ts - how far an avatar's drawn group is lifted above where it
 * stands (scene/avatarMarker.ts MARKER_LIFT): the icosahedron onto its
 * lowest vertex, a worn shape not at all. Kept apart from AvatarShape so the
 * places that position an avatar (Avatar.tsx, OtherAvatar.tsx) can ask it.
 */

import type { ShardModel } from 'sno-core/shards'
import { avatarDraw, avatarDrawKept, spectatorScale } from '../lib/avatar'
import { useAvatarShard } from '../store/useAvatars'
import { useCyberspace } from '../store/useCyberspace'
import { useTryEye } from '../store/tryEye'
import { MARKER_LIFT } from './avatarMarker'

/** What an avatar is drawn as right now: the shard it wears (or tries on), and its mesh's scale or the marker. */
export interface AvatarDrawn {
  shard: ShardModel | null
  draw: { mesh: number } | 'marker'
  /** The marker's shrink at the top of the scale ladder (lib/avatar spectatorScale). */
  spectator: number
}

/**
 * What an avatar is drawn as, by the same rule AvatarShape draws it by: its
 * shard's mesh at the zoom's scale, or the marker (always its shape with
 * `keepShape`, Cyberspace TV).
 */
export function useAvatarDrawn(pubkey: string, keepShape = false): AvatarDrawn {
  const worn = useAvatarShard(pubkey)
  const tried = useTryEye((t) => (t.pubkey === pubkey ? t.shard : null))
  const shard = tried ?? worn
  const scaleExp = useCyberspace((s) => s.scaleExp)
  const spectator = spectatorScale(scaleExp)
  const draw = shard && shard.vertices.length > 0 ? (keepShape ? avatarDrawKept(shard, scaleExp, spectator) : avatarDraw(shard, scaleExp)) : 'marker'
  return { shard, draw, spectator }
}

/** The lift of what is drawn (useAvatarLift), from useAvatarDrawn. */
export function liftOf({ draw, spectator }: AvatarDrawn): number {
  return draw === 'marker' ? MARKER_LIFT * spectator : 0
}

/**
 * How far above where it rests an avatar's drawn group goes, in render
 * cells, outside the turn that faces it (scene/avatarMarker.ts MARKER_LIFT):
 * the icosahedron's half height (times its spectator shrink) when the
 * marker is what is drawn, so its lowest vertex is on the ground; 0 for a
 * worn shape, whose origin is its feet.
 */
export function useAvatarLift(pubkey: string, keepShape = false): number {
  return liftOf(useAvatarDrawn(pubkey, keepShape))
}
