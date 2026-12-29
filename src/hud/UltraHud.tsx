/**
 * UltraHud.tsx - ULTRASURVEY on the Brawler's HUD (owner, 2026-12-29: "We need visuals to go with this Ultra Survey on
 * the HUD. Make sure people understand what's being done, probably show the 27 blocks as cubes and a pulse radiating
 * out through them"). At the flight point, in the dash's amber lines (lib/ships/brawler/hud.ts), a small 3 x 3 x 3
 * cluster of wireframe cubes, one for each chunk round the ship (store/useSeatUtility.ts useUltra cells):
 *   - the hold: each cube's edges draw in, the middle one first and outward shell by shell, as a thin arc round the
 *     cluster fills over the 10 s; chunks surveyed before show filled from the start, dimmer;
 *   - the burst: a pulse rings out from the middle cube through the others;
 *   - then each queued cube fills as its survey lands, so the cluster is the progress; one with nothing to do stays a
 *     faint outline; the number still to go sits small under it;
 *   - once the last has landed it holds a moment and fades out.
 * No words.
 */

import { useEffect, useState } from 'react'
import { ULTRA_CELL, useUltra } from '../store/useSeatUtility'
import { useShip } from '../store/useShip'
import { chargeShare } from '../lib/ships/ultrasurvey'

/** A cube's side and the step between cubes, px in the cluster's own space. */
const U = 14, STEP = 19
const COS = 0.866, SIN = 0.5
const R = 58
const ROUND = 2 * Math.PI * R
/** How long the burst's pulse takes to cross the cluster, and how long the cluster holds and fades once done, ms. */
export const PULSE_MS = 900, HOLD_MS = 1500, FADE_MS = 900

const pt = (x: number, y: number, z: number): string => `${((x - z) * COS).toFixed(2)},${((x + z) * SIN - y).toFixed(2)}`

/** One cube's three faces seen (top, +x, +z), corner at (x, y, z), side U. */
function faces(x: number, y: number, z: number): string[] {
  const u = U
  return [
    [pt(x, y + u, z), pt(x + u, y + u, z), pt(x + u, y + u, z + u), pt(x, y + u, z + u)].join(' '),
    [pt(x + u, y, z), pt(x + u, y + u, z), pt(x + u, y + u, z + u), pt(x + u, y, z + u)].join(' '),
    [pt(x, y, z + u), pt(x + u, y, z + u), pt(x + u, y + u, z + u), pt(x, y + u, z + u)].join(' '),
  ]
}

interface Cube { i: number; shell: number; faces: string[] }

/** The cubes, back to front, centred on the cluster's middle. */
function cubesOf(side: number): Cube[] {
  const r = Math.floor(side / 2)
  const out: Array<Cube & { depth: number }> = []
  for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) for (let c = -r; c <= r; c++) {
    const x = a * STEP - U / 2, y = b * STEP - U / 2, z = c * STEP - U / 2
    out.push({ i: ((a + r) * side + (b + r)) * side + (c + r), shell: Math.abs(a) + Math.abs(b) + Math.abs(c), faces: faces(x, y, z), depth: a + b + c })
  }
  return out.sort((p, q) => p.depth - q.depth)
}

const CUBES = cubesOf(3)

export function UltraHud(): JSX.Element | null {
  const since = useUltra((s) => s.since)
  const left = useUltra((s) => s.left)
  const cells = useUltra((s) => s.cells)
  const burstAt = useUltra((s) => s.burstAt)
  const holdMs = useShip((s) => s.seated?.ultrasurvey?.holdMs ?? 10_000)
  const [now, setNow] = useState(() => performance.now())
  const [doneAt, setDoneAt] = useState<number | null>(null)
  const busy = since !== null || left > 0
  // Done: the last survey landed after a burst.
  useEffect(() => {
    if (since === null && left === 0 && burstAt !== null) setDoneAt((d) => d ?? performance.now())
    else setDoneAt(null)
  }, [since, left, burstAt])
  const fading = doneAt !== null && now - doneAt < HOLD_MS + FADE_MS
  const pulsing = burstAt !== null && now - burstAt < PULSE_MS
  const live = busy || fading || pulsing
  useEffect(() => {
    if (!live) return
    // A frame at a time where there are frames; a timer elsewhere.
    const rq = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (f: () => void): number => setTimeout(f, 16) as unknown as number
    const cancel = typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame : (id: number): void => clearTimeout(id)
    let raf = 0
    const tick = (): void => { setNow(performance.now()); raf = rq(tick) }
    raf = rq(tick)
    return () => cancel(raf)
  }, [live])
  if (!live || (!busy && burstAt === null)) return null
  const share = since !== null ? chargeShare(now - since, holdMs) : 1
  const opacity = doneAt !== null ? Math.max(0, Math.min(1, 1 - (now - doneAt - HOLD_MS) / FADE_MS)) : 1
  const pulseT = burstAt !== null ? (now - burstAt) / PULSE_MS : -1
  return (
    <div className="ultra-hud" aria-hidden style={{ opacity }} data-ultra-left={left}>
      <svg viewBox="-70 -70 140 140" className="ultra-hud__svg">
        {since !== null && <>
          <circle r={R} className="ultra-hud__track" />
          <circle r={R} className="ultra-hud__arc" style={{ strokeDasharray: `${ROUND * share} ${ROUND}` }} transform="rotate(-90)" />
        </>}
        {pulseT >= 0 && pulseT < 1 && <circle r={8 + pulseT * 56} className="ultra-hud__pulse" style={{ opacity: 1 - pulseT }} />}
        {CUBES.map((c) => {
          const state = cells[c.i] ?? ULTRA_CELL.none
          // The hold draws each cube in, the middle first, shell by shell (four shells over the 10 s).
          const drawn = since !== null ? Math.max(0, Math.min(1, share * 4.4 - c.shell)) : 1
          // The burst's pulse passing through its shell.
          const hit = pulseT >= 0 && pulseT < 1 ? Math.exp(-Math.pow((c.shell / 3 - pulseT) * 5, 2)) : 0
          const cls = `ultra-hud__cube is-${state === ULTRA_CELL.done ? 'done' : state === ULTRA_CELL.before ? 'before' : state === ULTRA_CELL.queued ? 'queued' : 'none'}${hit > 0.4 ? ' is-hit' : ''}`
          return (
            <g key={c.i} className={cls} style={{ ['--hit' as string]: hit.toFixed(3) }}>
              {c.faces.map((f, k) => <polygon key={k} points={f} pathLength={1} style={{ strokeDasharray: '1 1', strokeDashoffset: 1 - drawn }} />)}
            </g>
          )
        })}
      </svg>
      {since === null && left > 0 && <span className="ultra-hud__count">{left}</span>}
    </div>
  )
}
