/**
 * ChunkLockChip.tsx: CHUNK LOCK in the top-left instrument stack while STAY
 * IN THIS CHUNK is on (owner, 2026-12-02: "a top-left CHUNK LOCK chip with
 * UNLOCK, especially when I'm pressed against the chunk wall, and a key for
 * UNLOCK while the mouse is captured").
 *
 * | When | It shows |
 * |---|---|
 * | the lock is on (terrain/chunkStay.ts) | the lock, CHUNK LOCK, and UNLOCK |
 * | the edge holds you (its wall stopped a step in the last HELD_MS, stayLock.ts) | the same, brighter, with a slow breath |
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

import { useEffect, useRef, useState } from 'react'
import { Lock } from 'lucide-react'
import { useTerrain } from '../store/useTerrain'
import { UNLOCK_KEY, leaveStay, useStayKey } from './chunkStay'
import { useStayLock } from './stayLock'

/** The chip's words: its name, and its button. */
export const CHUNK_LOCK_LABEL = 'CHUNK LOCK'
export const UNLOCK_LABEL = 'UNLOCK'
/** What a screen reader is told, politely, as the lock comes on and goes off. */
export const LOCK_ON_SAID = `CHUNK LOCK on: the edge of this chunk holds you. UNLOCK or ${UNLOCK_KEY} lets go.`
export const LOCK_OFF_SAID = 'CHUNK LOCK off.'

/** What UNLOCK says on hover and to a screen reader: its visible word first. */
export const UNLOCK_TITLE = `UNLOCK: let go of this chunk's edge (${UNLOCK_KEY})`

export function ChunkLockChip(): JSX.Element | null {
  const key = useStayKey()
  const terrain = useTerrain((s) => s.active)
  // Pressed against the edge: the lock's wall stopped a step in the last HELD_MS (stayLock.ts noteHeldAtEdge), steady while you push.
  const held = useStayLock((s) => s.held)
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

/**
 * The lock coming on or going off, said politely to a screen reader (a live
 * region hidden from sight, always in TERRAIN, since the chip itself comes and
 * goes). Nothing is said on entering TERRAIN.
 */
export function ChunkLockSaid(): JSX.Element {
  const on = useStayKey() !== null
  const was = useRef(on)
  const [said, setSaid] = useState('')
  useEffect(() => {
    if (was.current === on) return
    was.current = on
    setSaid(on ? LOCK_ON_SAID : LOCK_OFF_SAID)
  }, [on])
  return <span className="chunklock-said" aria-live="polite">{said}</span>
}
