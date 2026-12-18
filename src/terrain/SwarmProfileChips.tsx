/**
 * SwarmProfileChips.tsx - SCATTER and FOCUS, the swarm pod's two ways to fire (lib/swarm/swarmProfiles.ts), shown
 * while LAUNCH is held (the LAUNCH key, F, or the left button) and gone when it is let go (owner, 2026-12-18: "show 2
 * different profiles when you are holding the LAUNCH button"; "you can show the profiles above the hotbar").
 *
 * Two chips just over the hotbar, the one in use lit; a tap on the other switches at once, mid-volley too, and the
 * choice is kept. On a phone the thumb not on LAUNCH taps them. With the mouse captured, the wheel picks while
 * LAUNCH is held: up SCATTER, down FOCUS (terrain/TerrainView.tsx terrainWheel). They sit centred over the bar, or
 * slid along it (or up a row)
 * clear of the controls there (the MOVE stick, JUMP, the action keys): measured before they are drawn, fixed to the
 * page, so nothing else moves when they come and go.
 */

import { useLayoutEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useSwarm } from '../store/useSwarm'
import { useTerrain } from '../store/useTerrain'
import { isPod } from '../lib/terrain/terrainDb'
import { PROFILE_WORD, SWARM_PROFILE_IDS, useSwarmProfile } from '../lib/swarm/swarmProfiles'
import { TUNE_AVOID, type Box } from './SwarmTuningPanel'

/** Room between the chips and the bar, and round the controls they keep clear of, px. */
export const CHIPS_GAP = 8

const meets = (a: Box, b: Box): boolean => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom

/**
 * Where the chips go (their box `w` x `h`): just over the bar, centred on it, else the nearest place along it clear
 * of every control (with CHIPS_GAP round each), else a row higher, up to three rows. Pure, for the tests.
 */
export function placeChips(bar: Box, avoid: readonly Box[], w: number, h: number, viewW: number): { left: number; top: number } {
  const grown = avoid.map((r) => ({ left: r.left - CHIPS_GAP, top: r.top - CHIPS_GAP, right: r.right + CHIPS_GAP, bottom: r.bottom + CHIPS_GAP }))
  const mid = (bar.left + bar.right) / 2 - w / 2
  const lo = Math.max(4, Math.min(bar.left, viewW - w - 4)), hi = Math.max(lo, Math.min(bar.right - w, viewW - w - 4))
  const xs: number[] = [Math.min(hi, Math.max(lo, mid))]
  for (let d = 4; d <= hi - lo; d += 4) { if (mid + d <= hi) xs.push(mid + d); if (mid - d >= lo) xs.push(mid - d) }
  xs.push(hi, lo)
  for (let row = 0; row < 3; row++) {
    const top = bar.top - CHIPS_GAP - h - row * (h + CHIPS_GAP)
    for (const left of xs) if (!grown.some((r) => meets({ left, top, right: left + w, bottom: top + h }, r))) return { left: Math.round(left), top: Math.round(top) }
  }
  return { left: Math.round(xs[0]), top: Math.round(bar.top - CHIPS_GAP - h) }
}

export function SwarmProfileChips(): JSX.Element | null {
  const pod = useTerrain((s) => isPod(s.inventory.hotbar[s.inventory.slot]))
  const held = useSwarm((s) => s.phase !== 'idle')
  const active = useSwarmProfile((s) => s.active)
  const root = useRef<HTMLDivElement>(null)
  const shown = pod && held
  useLayoutEffect(() => {
    const el = root.current
    if (!el || !shown) return
    const bar = document.querySelector('.terrain-hotbar')?.getBoundingClientRect()
    if (!bar || bar.height <= 0) { el.style.visibility = 'hidden'; return }
    const avoid: Box[] = []
    for (const e of document.querySelectorAll(TUNE_AVOID)) {
      if (el.contains(e) || e.closest('.terrain-hotbar') || e.closest('.swarm-tune')) continue
      const r = e.getBoundingClientRect()
      if (r.width < 2 || r.height < 2 || r.height > window.innerHeight / 2 || r.bottom > bar.top + 1) continue
      const st = getComputedStyle(e)
      if (st.visibility === 'hidden' || st.display === 'none' || Number(st.opacity) < 0.05) continue
      avoid.push({ left: r.left, top: r.top, right: r.right, bottom: r.bottom })
    }
    const own = el.getBoundingClientRect()
    const at = placeChips({ left: bar.left, top: bar.top, right: bar.right, bottom: bar.bottom }, avoid, own.width, own.height, window.innerWidth)
    el.style.left = `${at.left}px`
    el.style.top = `${at.top}px`
    el.style.visibility = 'visible'
  }, [shown])
  if (!shown) return null
  return createPortal(
    <div ref={root} className="swarm-profiles" role="group" aria-label="Missile profile" style={{ visibility: 'hidden' }}>
      {SWARM_PROFILE_IDS.map((id) => (
        <button
          key={id}
          type="button"
          className={`swarm-profile chamfered${id === active ? ' is-on' : ''}`}
          aria-pressed={id === active}
          // Its own press: never the scene's (a mine, a look), never the end of the hold on LAUNCH.
          onPointerDown={(e) => { e.stopPropagation(); useSwarmProfile.getState().choose(id) }}
          onClick={(e) => { e.stopPropagation(); useSwarmProfile.getState().choose(id) }}
        >
          {PROFILE_WORD[id]}
        </button>
      ))}
    </div>,
    document.body,
  )
}
