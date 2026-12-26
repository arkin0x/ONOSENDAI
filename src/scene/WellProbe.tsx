/**
 * WellProbe.tsx - the wells' frame-time probe, for a phone run (coordinator's ask, 2026-12-26): how long a frame takes
 * near a gravity well with its mirror and its lens each on and off. Console only: nothing on screen, nothing sent,
 * nothing kept. Asked for with `?wellprobe=1` on a preview build, localhost or a dev server (lib/blueprint/devGrant.ts
 * previewHost); never on the live site, whatever is asked. Without it nothing of this runs.
 *
 * It waits until a well's mirror is being drawn (a core large on screen), then runs five phases of PHASE_MS each,
 * the first SETTLE_MS of each left out: both on, mirror off, lens off, both off, and both on again (the last shows
 * whether the phone warmed or throttled meanwhile). Each phase gives the frames, their median, 95th percentile and
 * worst time, the mirror's faces drawn and its own ms a frame, and the share of frames with a lens drawn. The
 * switches are put back after, whatever happens. `onosendaiWellProbe()` in the console runs it again.
 */

import { useEffect, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { wellMirrorStats, wellMirrorSwitch } from './wellMirror'
import { wildLensStats, wildLensSwitch } from './WildLens'
import { previewHost } from '../lib/blueprint/devGrant'

export const PROBE_TAG = '[wellprobe]'
/** How long each phase runs, ms, and how much of its start is left out while the change settles. */
export const PHASE_MS = 8000
export const SETTLE_MS = 1000
/** How long the mirror must have been drawing before the run starts, ms, and how often a waiting run says so. */
export const READY_MS = 2000
export const WAIT_SAY_MS = 15000

export interface ProbePhase { name: string; mirror: boolean; lens: boolean }
export const PROBE_PHASES: readonly ProbePhase[] = [
  { name: 'mirror on, lens on', mirror: true, lens: true },
  { name: 'mirror off, lens on', mirror: false, lens: true },
  { name: 'mirror on, lens off', mirror: true, lens: false },
  { name: 'mirror off, lens off', mirror: false, lens: false },
  { name: 'mirror on, lens on (again)', mirror: true, lens: true },
]

export interface ProbeRow {
  phase: string
  frames: number
  fps: number
  medianMs: number
  p95Ms: number
  worstMs: number
  mirrorFaces: number
  mirrorMsPerFrame: number
  lensShare: number
}

/** The value `q` (0 to 1) of the way up the sorted `xs` (nearest rank); 0 for none. */
export function quantile(xs: readonly number[], q: number): number {
  if (xs.length === 0) return 0
  const s = [...xs].sort((a, b) => a - b)
  const i = Math.min(s.length - 1, Math.max(0, Math.ceil(q * s.length) - 1))
  return s[i]
}

const round = (x: number, d = 1): number => { const k = 10 ** d; return Math.round(x * k) / k }

/** One phase's row from its frame times (ms) and the counters' growth over the same frames. */
export function rowOf(phase: string, frameMs: readonly number[], mirrorFaces: number, mirrorMs: number, lensFrames: number): ProbeRow {
  const n = frameMs.length
  const total = frameMs.reduce((a, b) => a + b, 0)
  return {
    phase,
    frames: n,
    fps: n > 0 && total > 0 ? round((1000 * n) / total) : 0,
    medianMs: round(quantile(frameMs, 0.5)),
    p95Ms: round(quantile(frameMs, 0.95)),
    worstMs: round(n > 0 ? Math.max(...frameMs) : 0),
    mirrorFaces,
    mirrorMsPerFrame: n > 0 ? round(mirrorMs / n, 2) : 0,
    lensShare: n > 0 ? round(lensFrames / n, 2) : 0,
  }
}

/** Whether this page asked for the probe: `?wellprobe=1` on a preview host, read once as the page loads. */
const asked = ((): boolean => {
  try { return previewHost() && new URLSearchParams(location.search).get('wellprobe') === '1' } catch { return false }
})()
export function wellProbeAsked(): boolean {
  return asked
}

type Run =
  | { kind: 'idle' }
  | { kind: 'waiting'; since: number; saidAt: number; drawingSince: number; views: number }
  | { kind: 'phase'; i: number; since: number; frames: number[]; faces: number; ms: number; lens: number; rows: ProbeRow[] }

/** Each phase's switches, set now. */
function apply(p: ProbePhase): void {
  wellMirrorSwitch.on = p.mirror
  wildLensSwitch.on = p.lens
}
function restore(): void {
  wellMirrorSwitch.on = true
  wildLensSwitch.on = true
}

/** The probe, mounted only when asked: draws nothing. */
export function WellProbe(): null {
  const run = useRef<Run>({ kind: 'idle' })
  const last = useRef<number | null>(null)

  useEffect(() => {
    const start = (): string => {
      restore()
      run.current = { kind: 'waiting', since: performance.now(), saidAt: performance.now(), drawingSince: Number.NaN, views: wellMirrorStats.views }
      console.info(`${PROBE_TAG} waiting for a gravity well's mirror: walk up to a well until its core is large on screen, then hold still`)
      return 'started'
    }
    ;(window as unknown as { onosendaiWellProbe?: () => string }).onosendaiWellProbe = start
    start()
    return () => {
      restore()
      delete (window as unknown as { onosendaiWellProbe?: () => string }).onosendaiWellProbe
    }
  }, [])

  useFrame(() => {
    const now = performance.now()
    const dt = last.current === null ? null : now - last.current
    last.current = now
    const r = run.current
    if (r.kind === 'idle' || dt === null) return
    try {
      if (r.kind === 'waiting') {
        const drawing = wellMirrorStats.views > r.views
        r.views = wellMirrorStats.views
        if (drawing) { if (Number.isNaN(r.drawingSince)) r.drawingSince = now }
        else if (now - r.drawingSince > 500) r.drawingSince = Number.NaN
        if (!Number.isNaN(r.drawingSince) && now - r.drawingSince >= READY_MS) {
          apply(PROBE_PHASES[0])
          run.current = { kind: 'phase', i: 0, since: now, frames: [], faces: wellMirrorStats.views, ms: wellMirrorStats.ms, lens: wildLensStats.frames, rows: [] }
          console.info(`${PROBE_TAG} running: hold still for about ${Math.round((PROBE_PHASES.length * PHASE_MS) / 1000)} s`)
        } else if (now - r.saidAt >= WAIT_SAY_MS) {
          r.saidAt = now
          console.info(`${PROBE_TAG} still waiting: no well's mirror is drawn yet (walk closer to a well)`)
        }
        return
      }
      const age = now - r.since
      if (age < SETTLE_MS) {
        // Not counted: the counters start where the counted frames start.
        r.faces = wellMirrorStats.views; r.ms = wellMirrorStats.ms; r.lens = wildLensStats.frames
        return
      }
      r.frames.push(dt)
      if (age < PHASE_MS) return
      const p = PROBE_PHASES[r.i]
      r.rows.push(rowOf(p.name, r.frames, wellMirrorStats.views - r.faces, wellMirrorStats.ms - r.ms, wildLensStats.frames - r.lens))
      const next = r.i + 1
      if (next < PROBE_PHASES.length) {
        apply(PROBE_PHASES[next])
        run.current = { kind: 'phase', i: next, since: now, frames: [], faces: wellMirrorStats.views, ms: wellMirrorStats.ms, lens: wildLensStats.frames, rows: r.rows }
        return
      }
      restore()
      run.current = { kind: 'idle' }
      const report = {
        when: new Date().toISOString(),
        device: navigator.userAgent,
        css: `${window.innerWidth}x${window.innerHeight}`,
        dpr: window.devicePixelRatio,
        rows: r.rows,
      }
      console.table(r.rows)
      console.info(`${PROBE_TAG} ${JSON.stringify(report)}`)
    } catch (e) {
      restore()
      run.current = { kind: 'idle' }
      console.warn(`${PROBE_TAG} stopped:`, e)
    }
  })

  return null
}
