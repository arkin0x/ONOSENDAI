/**
 * useFinishChestHold.ts: whether a new blueprint's card goes on waiting for the tutorial's finish chest: the chest is there,
 * not opened yet, and the player stands near it. It is the one thing to tap there, so no card comes up beside it until it is
 * opened or walked away from. Standing near is what counts, not looking at it: a look aside and back brings no card and
 * takes none away.
 *
 * FINISH keeps the chest (tutorial/director.ts), so this goes on after the tutorial; a skip takes the chest away, and with it this.
 */
import { useTutorialStage } from '../tutorial/director'
import { useCyberspace } from '../store/useCyberspace'
import { openedByHand, openedKey, useOpenedChests } from '../store/useOpenedChests'
import { useShards } from '../store/useShards'
import type { Position } from '../lib/space'

/** How far from the chest is walked away from it, in gibsons along any axis: past the finish deck on every side. */
export const CHEST_NEAR = 8

export function nearChest(at: Position, chest: Position): boolean {
  return (['x', 'y', 'z'] as const).every((k) => { const d = at[k] - chest[k]; return (d < 0n ? -d : d) <= BigInt(CHEST_NEAR) })
}

export function useFinishChestHold(): boolean {
  const id = useTutorialStage((s) => s.stage?.ids.finishChest ?? null)
  const chest = useShards((s) => (id === null ? undefined : s.discovered[id]))
  const near = useCyberspace((s) => !!chest && s.headPlane === chest.plane && nearChest(s.position, chest.at))
  const me = useCyberspace((s) => s.identity.pubkey)
  // Opened in this session, or kept as opened from one before (store/useOpenedChests.ts).
  const opened = useOpenedChests((s) => id !== null && openedKey(me, id) in s.opened)
  return near && id !== null && !!chest?.chest && !opened && !openedByHand(me, id, chest.chest.lockPubkey)
}
