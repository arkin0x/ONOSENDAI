/**
 * walkBody.ts - how tall the walker's body is, for WALK's walls (arkinox,
 * 2026-12-08: the avatar collides with its bounding box, not its feet alone).
 *
 * The body is the avatar you wear (useAvatars), measured by
 * lib/avatar.ts avatarBodyHeight: the top of its box over its feet. While
 * SET EYE's TRY WALK runs, the workshop shard it looks from is the body too
 * (store/tryEye.ts registers it here, so this module never imports the
 * workshop and the walk does not import it either). The same shard the WALK
 * eye looks from (scene/Scene.tsx eyeRig), so the body held clear of a
 * ceiling is the one the camera sits on.
 */

import type { ShardModel } from 'sno-core/shards'
import { avatarBodyHeight } from '../lib/avatar'
import { useAvatars } from './useAvatars'
import { useCyberspace } from './useCyberspace'

/** The shard a try walks as, for a pubkey, or null: store/tryEye.ts tryEyeFor once it has loaded. */
let tried: (pubkey: string) => ShardModel | null = () => null

/** Register TRY WALK's shard reader (store/tryEye.ts). */
export function setTriedAvatar(read: (pubkey: string) => ShardModel | null): void {
  tried = read
}

/** Each avatar's height, measured once per shard object (it is asked at every step and every fluid crossing). */
const heights = new WeakMap<ShardModel, number>()

/** The walker's body height in gibsons: the avatar worn (or tried) by whoever WALK follows, the icosahedron's 1 with none. */
export function walkerBody(): number {
  const pubkey = useCyberspace.getState().focusPubkey()
  const shard = tried(pubkey) ?? useAvatars.getState().shards[pubkey] ?? null
  if (!shard) return avatarBodyHeight(null)
  let h = heights.get(shard)
  if (h === undefined) heights.set(shard, (h = avatarBodyHeight(shard)))
  return h
}
