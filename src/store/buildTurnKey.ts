/**
 * buildTurnKey.ts - Z in BUILD turns what is lined up a quarter about Y
 * (owner, 2026-12-03: "In BUILD, pressing Z rotates around Y"), as the Y
 * button on the TURN card does (hud/DeployBar.tsx). Only where that button
 * would answer: something with a pose is lined up (a shard, a chest wearing a
 * model, a seed), it is not a LIVE LINK (whose pose is its author's), no hide
 * is running, no HOSAKA ask is up, and no portal endpoint is being picked
 * (the deck shows the PORTAL card alone then).
 */

import { useShards } from './useShards'
import { usePortalDraft } from './portalDraft'

/** The axis Z turns about: Y, the TURN card's middle button. */
export const Z_TURN_AXIS = 1

type TurnState = Pick<ReturnType<typeof useShards.getState>, 'pending' | 'deployLink' | 'deployStatus' | 'deployAsk'>

/** Whether the TURN card's buttons would answer now. */
export function turnOffered(s: TurnState, selecting: boolean): boolean {
  const type = s.pending?.type
  if (type !== 'shard' && type !== 'chest' && type !== 'seed') return false
  return !s.deployLink && s.deployStatus !== 'working' && !s.deployAsk && !selecting
}

/** Z: a quarter turn about Y when TURN is offered. True when it turned. */
export function turnByKey(): boolean {
  const s = useShards.getState()
  if (!turnOffered(s, usePortalDraft.getState().selecting !== null)) return false
  s.turnDeploy(Z_TURN_AXIS)
  return true
}
