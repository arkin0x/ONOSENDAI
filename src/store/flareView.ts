/**
 * flareView.ts - spectating a beacon flare: tapping its plume, its marker (or
 * the line on its marker when it is far off), its notification or a row of
 * the flare chip's list SPECTATES its lighter (owner, 2026-12-11: "clicking
 * on the flair chip should spectate that user, so then everything loads as
 * expected"), the same spectation the avatar modal's SPECTATE starts
 * (lib/spectator.ts): their chain, their avatar and every move they make
 * next, the scene anchored on them, so their flare burns in view. RETURN
 * ends it as it ends any spectation.
 *
 * No zoom is forced ("it defaults to 2^3 when clicking the chip, not sure
 * why. the user should be able to adjust that themselves"): the view keeps
 * the zoom it is at, and the player changes it as they like.
 *
 * Every tap goes through spectateFlare, so what spectating a flare means is
 * decided in one place.
 */

import type { Plane } from 'cyberspace-core'
import type { Position } from '../lib/space'
import { useCyberspace } from './useCyberspace'
import { useProfiles } from './useProfiles'
import { spectate } from '../lib/spectator'

/** What the view says it is looking at: the lighter's name, or a short key. */
export function flareLabel(pubkey: string): string {
  const name = useProfiles.getState().profiles[pubkey]?.name
  return `${name || `${pubkey.slice(0, 8)}…`} · FLARE`
}

/**
 * Spectate a flare's lighter. Your own flare has nobody else to
 * spectate: the view goes where it burns, at the zoom you are at.
 */
export function spectateFlare(f: { at: Position; plane: Plane | number; pubkey: string }): void {
  const cs = useCyberspace.getState()
  if (f.pubkey === cs.identity.pubkey) {
    cs.viewAt(f.at, f.plane as Plane, flareLabel(f.pubkey))
    return
  }
  void spectate(f.pubkey)
}
