/**
 * flareView.ts - VIEW a beacon flare: tapping its plume, its marker (or the
 * line on its marker when it is far off), its notification or its chip puts
 * the view where it burns, to spectate (owner's rulings of 2026-12-11).
 */

import type { Plane } from 'cyberspace-core'
import type { Position } from '../lib/space'
import { useCyberspace } from './useCyberspace'
import { useProfiles } from './useProfiles'

/** The zoom a flare is looked at from: its hundred gibsons in view. */
export const FLARE_VIEW_SCALE = 3

/** What the view says it is looking at: the lighter's name, or a short key. */
export function flareLabel(pubkey: string): string {
  const name = useProfiles.getState().profiles[pubkey]?.name
  return `${name || `${pubkey.slice(0, 8)}…`} · FLARE`
}

/** Put the view on a flare where it burns. */
export function viewFlare(f: { at: Position; plane: Plane | number; pubkey: string }): void {
  useCyberspace.getState().viewAt(f.at, f.plane as Plane, flareLabel(f.pubkey), FLARE_VIEW_SCALE)
}
