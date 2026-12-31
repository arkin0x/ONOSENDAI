/**
 * WatchedWellMarks.tsx - a small mark over each wild well you watch (coordinator, 2026-12-27): a thin lucide binoculars
 * and the well's code (lib/wildWells/wellCode.ts), white, the same size on screen however far the well is.
 *
 * Only wells you watch, and only while the scene draws them (scene/wellMarkRegistry.ts). Drawn on the page over the 3D
 * view, so a well's mirror never reflects it. It sits just over the core's top edge and stays bright however far the well
 * is (never under MARK_FAR_SHOW, coordinator 2026-12-27: the point is spotting the wells you saved), goes when the well is
 * behind you or out of sight, and fades away near the reticle so it never sits on what you aim at. Moved on its own
 * animation frame, never by a render, and only for the few wells you watch, so many wells round you cost nothing.
 */

import { useEffect, useMemo, useRef } from 'react'
import { Binoculars } from 'lucide-react'
import { useCyberspace } from '../store/useCyberspace'
import { useWildWells } from '../store/useWildWells'
import { useWildWatch } from '../store/wildWatch'
import { wildWellsOn } from '../lib/wildWells/switch'
import { wildCode } from '../lib/wildWells/wellCode'
import { currentMark } from '../lib/wildWells/watch'
import { readWellMark, type WellMark } from '../scene/wellMarkRegistry'

/** How far over the core's top edge the mark sits, CSS px. */
export const MARK_LIFT_PX = 8
/** Within this many CSS px of the screen's middle (the reticle) a mark is gone; it is whole past MARK_CLEAR_TO_PX. */
export const MARK_CLEAR_FROM_PX = 40
export const MARK_CLEAR_TO_PX = 80
/** The least a mark shows for distance alone, while the well is in sight ahead of you. */
export const MARK_FAR_SHOW = 0.7
/** How quickly a mark fades in or out, per second. */
const FADE_RATE = 6

/** A nearer copy's original id ("near:<id>@..."), so a copy and its well are one watched well. */
const realId = (id: string): string => /^near:(.*)@[^@]*$/.exec(id)?.[1] ?? id

/**
 * Where a mark goes and how much it shows, on a screen `w` by `h` CSS px: just over the core's top edge; never under
 * MARK_FAR_SHOW for distance while the well is in sight ahead, none behind you or out of sight, faded near the reticle.
 */
export function markPlace(m: WellMark | undefined, w: number, h: number): { x: number; y: number; show: number } {
  if (!m || !(m.seen > 0)) return { x: 0, y: 0, show: 0 }
  const x = m.x * w
  const y = (1 - m.y) * h - m.r * h - MARK_LIFT_PX
  const d = Math.hypot(x - w / 2, y - h / 2)
  const clear = Math.max(0, Math.min(1, (d - MARK_CLEAR_FROM_PX) / (MARK_CLEAR_TO_PX - MARK_CLEAR_FROM_PX)))
  return { x, y, show: Math.max(MARK_FAR_SHOW, Math.min(1, m.seen * 1.5)) * clear }
}

export function WatchedWellMarks(): JSX.Element | null {
  const on = wildWellsOn()
  const me = useCyberspace((s) => s.identity.pubkey)
  const plane = useCyberspace((s) => s.anchorPlane)
  const wells = useWildWells((s) => s.wells)
  const record = useWildWatch((s) => (s.owner === me ? s.record : null))
  // The wells you watch that the scene can draw now, once each.
  const ids = useMemo(() => {
    if (!on || !record) return []
    const out = new Set<string>()
    for (const w of wells) { const id = realId(w.id); if (w.plane === plane && currentMark(record, id) !== null) out.add(id) }
    return [...out]
  }, [on, record, wells, plane])
  const host = useRef<HTMLDivElement | null>(null)
  // How much each mark shows now, kept across changes to the wells loaded round you, so crossing into a new region never
  // starts a shown mark's fade again from nothing.
  const shownRef = useRef(new Map<string, number>())
  const key = ids.join(',')
  useEffect(() => {
    if (ids.length === 0 || typeof requestAnimationFrame === 'undefined') return
    const shown = shownRef.current
    for (const id of [...shown.keys()]) if (!ids.includes(id)) shown.delete(id)
    let raf = 0, last = performance.now()
    const tick = (): void => {
      raf = requestAnimationFrame(tick)
      const el = host.current
      if (!el) return
      const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000)
      last = now
      const w = el.clientWidth || window.innerWidth, h = el.clientHeight || window.innerHeight
      for (const child of Array.from(el.children) as HTMLElement[]) {
        const id = child.dataset.well ?? ''
        const p = markPlace(readWellMark(id), w, h)
        const was = shown.get(id) ?? 0
        const op = was + (p.show - was) * Math.min(1, dt * FADE_RATE)
        shown.set(id, op)
        if (op < 0.01) { if (child.style.visibility !== 'hidden') child.style.visibility = 'hidden'; continue }
        child.style.visibility = ''
        child.style.opacity = op.toFixed(2)
        if (p.show > 0) child.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px) translate(-50%, -100%)`
      }
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the ids themselves, not each new list of them
  }, [key])
  if (ids.length === 0) return null
  return (
    <div className="wellmarks" ref={host} aria-hidden>
      {ids.map((id) => (
        <span key={id} className="wellmark" data-well={id} style={{ visibility: 'hidden' }}>
          <Binoculars size={11} strokeWidth={1.5} aria-hidden />
          <span className="wellmark__code">{wildCode(id)}</span>
        </span>
      ))}
    </div>
  )
}
