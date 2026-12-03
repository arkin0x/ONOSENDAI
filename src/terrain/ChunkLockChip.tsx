/**
 * ChunkLockChip.tsx: CHUNK LOCK in the top-left instrument stack while STAY
 * IN THIS CHUNK is on (owner, 2026-12-02: "a top-left CHUNK LOCK chip with
 * UNLOCK, especially when I'm pressed against the chunk wall, and a key for
 * UNLOCK while the mouse is captured").
 *
 * | When | It shows |
 * |---|---|
 * | the lock is on (terrain/chunkStay.ts) | the lock, CHUNK LOCK, and UNLOCK |
 * | the edge holds you (WALK's WALL line names the lock) | the same, brighter, with a slow breath |
 * | UNLOCK, or J on a keyboard | the lock lets go and the chip goes |
 * | the lock is off | nothing |
 *
 * J is heard by TERRAIN's keys (TerrainView.tsx terrainKeys), so it works
 * with the mouse captured for looking, when no button can be pressed; it is
 * printed on UNLOCK where there is a mouse. One line and one height in every
 * state: holding at the wall changes only colours and the glow, so nothing in
 * the chip or under it moves. TERRAIN's mint, the colour of the wall the lock
 * raises (scene/ChunkWall.tsx), in the house chamfer (hud/ui/chamfer.css).
 */

import { Lock } from 'lucide-react'
import { STAY_WALL_NAME } from '../lib/terrain/chunkWall'
import { useTerrain } from '../store/useTerrain'
import { useToast } from '../store/useToast'
import { UNLOCK_KEY, leaveStay, useStayKey } from './chunkStay'

/** The chip's words: its name, and its button. */
export const CHUNK_LOCK_LABEL = 'CHUNK LOCK'
export const UNLOCK_LABEL = 'UNLOCK'
/** What UNLOCK says on hover and to a screen reader. */
export const UNLOCK_TITLE = `Let go of this chunk's edge (${UNLOCK_KEY})`

/** Whether the edge is holding you now: WALK's WALL line is up and names the lock (store/useWalk.ts wallChip). */
export function useHeldAtEdge(): boolean {
  return useToast((s) => s.toast?.label === 'WALL' && s.toast.meta === STAY_WALL_NAME)
}

export function ChunkLockChip(): JSX.Element | null {
  const key = useStayKey()
  const terrain = useTerrain((s) => s.active)
  const held = useHeldAtEdge()
  if (!key || !terrain) return null
  return (
    <div className={`chunklock${held ? ' is-held' : ''}`} role="group" aria-label={CHUNK_LOCK_LABEL}>
      <Lock className="chunklock__mark" size={15} strokeWidth={2.25} aria-hidden />
      <span className="chunklock__label">{CHUNK_LOCK_LABEL}</span>
      <button
        type="button"
        className="chunklock__unlock"
        onClick={(e) => { e.currentTarget.blur(); leaveStay() }}
        title={UNLOCK_TITLE}
        aria-label={UNLOCK_TITLE}
        aria-keyshortcuts={UNLOCK_KEY}
      >
        {UNLOCK_LABEL}
        <span className="touchpad__keyhint chunklock__key" aria-hidden>{UNLOCK_KEY}</span>
      </button>
    </div>
  )
}
