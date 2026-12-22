/**
 * useNebulaFar.ts - the nebula past the volume round you (owner, 2026-12-16:
 * "they seem to disappear far too quickly when I'm traveling away from them.
 * I need to be basically in the same chunk to see them. I'd like to see them
 * from a greater distance").
 *
 * The volume round you (useTerrainVolume) reaches VOLUME_RADIUS cells. Past
 * it the cloud is drawn from coarser cells: far level m is a ball of
 * VOLUME_RADIUS cells 2^m times the step apart, centred on the cell of that
 * coarser grid your cursor is in. NEBULA_FAR_LEVELS levels reach 2^4 = 16
 * times as far as the volume, at any zoom.
 *
 * Each far cell is the mean of the cells it stands for, the 8^m cells of your
 * zoom inside it (lib/nebulaField.ts farCellShare): what a far level shows is
 * what you find when you go there (owner, 2026-12-18: "look, giant dark red
 * cloud on the right! let's go there! but when I move my cursor closer, it
 * just gets smaller and smaller"). It was first drawn from the K of one of
 * them, and from 2^11 up, where every cell's K is its own draw, one strong
 * cell stood for a cloud 2^m cells wide.
 *
 * What it costs: a cell's mean needs only the nibbles of K that hold across
 * the whole far cell, one hash each and shared by every far cell in the
 * nibble's block (nebulaField's cache); at a zoom where every nibble changes
 * from cell to cell it needs none. Worked out off the page's thread
 * (workers/nebulaFar.worker.ts), nearest level and nearest cells first, and
 * handed on at most every FAR_FLUSH_MS, while you move as well as when you
 * stop (owner, 2026-12-18: "the clouds only load when I stop moving ... this
 * needs to load constantly while I move"); where there is no worker (a test,
 * or one that failed), on the page a little each frame (FAR_SLICE_MS). A step
 * that moves a level's middle keeps every cell it had and works out only the
 * new ones.
 *
 * Nothing here reads or changes K, a proof, a move or the chain: it is drawing.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import type { Plane } from 'cyberspace-core'
import { alignTo, MAX_SCALE_EXP, type Position } from '../lib/space'
import { BALL, farVolumeOf, newFarJob, stepFarJob, takeFarCells, type FarJob, type FarVolume } from '../lib/nebulaFarJob'
import type { FarAsk, FarCells, FarReady } from '../workers/nebulaFar.worker'
import type { TerrainVolume } from './useTerrainVolume'
import { nebulaExtraLevels, onFarReach } from '../terrain/farTerrain'

export { BALL, farVolumeOf, FAR_RADIUS, newFarJob, stepFarJob, takeFarCells, type FarJob, type FarVolume } from '../lib/nebulaFarJob'

/** How many coarser levels past the volume: the cloud reaches 2^this times the volume's radius. */
export const NEBULA_FAR_LEVELS = 4

/** New far cells are handed on at most this often: a rebuild of a level's puffs each time. */
export const FAR_FLUSH_MS = 150

/** Where there is no worker: the page's time a frame gives to working out far cells. */
export const FAR_SLICE_MS = 2

/** From this zoom up the far field is blank (nothing drawn), so no level is worked out. */
export const FAR_BLANK_FROM = 12

/**
 * The far levels a zoom can have: 1 to NEBULA_FAR_LEVELS, none past the coarsest zoom; and `extra` more past those
 * while Far terrain reaches further than they do (terrain/farTerrain.ts nebulaExtraLevels), each twice as far again.
 */
export function farLevels(scaleExp: number, extra: number = nebulaExtraLevels()): number[] {
  const out: number[] = []
  for (let m = 1; m <= NEBULA_FAR_LEVELS + extra && scaleExp + m <= MAX_SCALE_EXP; m++) out.push(m)
  return out
}

/** The middle of a far level at `scaleExp`: the cell of that grid holding `centre`. */
export function farCentre(centre: Position, scaleExp: number): Position {
  return { x: alignTo(centre.x, scaleExp), y: alignTo(centre.y, scaleExp), z: alignTo(centre.z, scaleExp) }
}

/** The far-level worker, made on first use; null where there is none, or after one failed (the page works them out). */
let worker: Worker | null = null
let workerFailed = typeof Worker === 'undefined'
let gen = 0
/** Who the worker's answers go to: the one hook asking (one nebula is drawn at a time). */
let answer: ((cells: FarCells) => void) | null = null
let failed: (() => void) | null = null

function farWorker(): Worker | null {
  if (worker || workerFailed) return worker
  try {
    const w = new Worker(new URL('../workers/nebulaFar.worker.ts', import.meta.url), { type: 'module' })
    w.addEventListener('message', (event: MessageEvent<FarCells | FarReady>) => {
      if ('ready' in event.data) return
      answer?.(event.data)
    })
    w.addEventListener('error', () => {
      // A worker that throws (or never loads) answers nothing again: the page works the levels out from here on.
      if (worker === w) { w.terminate(); worker = null; workerFailed = true; failed?.() }
    })
    worker = w
  } catch {
    workerFailed = true
  }
  return worker
}

/** Hooks asking now: the worker ends when the last goes (Nebulas off, or the scene gone), and is made again on use. */
let users = 0

/** Ends the worker, if any: what it was working out is dropped, and the next ask makes a new one. */
export function endFarWorker(): void {
  const w = worker
  worker = null
  answer = null
  failed = null
  w?.terminate()
}

// A module swapped while developing takes its worker with it, rather than leaving one running unseen.
if (import.meta.hot) import.meta.hot.dispose(() => endFarWorker())

/**
 * The far levels round `inner` (the volume round you), each a new object only
 * when more of it was worked out. A step keeps every far cell already worked
 * out (newFarJob); a zoom or a turn starts afresh, since the old ones no
 * longer fit the view.
 */
export function useNebulaFar(inner: TerrainVolume, plane: Plane, suspend: boolean): readonly FarVolume[] {
  const [version, setVersion] = useState(0)
  const [onPage, setOnPage] = useState(workerFailed)
  // Far terrain's reach sets how many levels there are: drawn again when it is set.
  const [, setReach] = useState(0)
  useEffect(() => onFarReach(() => setReach((n) => n + 1)), [])
  const levels = suspend || inner.scaleExp >= FAR_BLANK_FROM ? [] : farLevels(inner.scaleExp)
  const centres = levels.map((m) => farCentre(inner.centre, inner.scaleExp + m))
  const key = `${inner.scaleExp},${plane},${centres.map((c) => `${c.x.toString(16)},${c.y.toString(16)},${c.z.toString(16)}`).join('|')}`

  useEffect(() => {
    users++
    return () => {
      users--
      // A turn later: a remount at once (React's development double mount) keeps it.
      setTimeout(() => { if (users === 0) endFarWorker() }, 0)
    }
  }, [])

  const kept = useRef(new Map<number, FarJob>())
  const jobs = useMemo(() => {
    const out = levels.map((level, i) => newFarJob(level, inner.scaleExp + level, centres[i], inner.axes, plane, kept.current.get(level) ?? null))
    kept.current = new Map(out.map((j) => [j.level, j]))
    return out
    // The key carries the zoom, the plane and every level's middle; levels and centres only go along with it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, inner.axes, suspend])

  // Off the page's thread where there is a worker; else a little each frame. Either way the nearest level and nearest
  // cells first, handed on at most every FAR_FLUSH_MS.
  useEffect(() => {
    if (jobs.length === 0) return
    let flushed = performance.now()
    let timer: ReturnType<typeof setTimeout> | null = null
    const flush = (): void => {
      timer = null
      flushed = performance.now()
      setVersion((v) => v + 1)
    }
    // What a step kept is shown at once; the rest as it comes.
    setVersion((v) => v + 1)

    const w = onPage ? null : farWorker()
    if (w) {
      const mine = ++gen
      answer = (got) => {
        if (got.gen !== mine) return
        const job = jobs.find((j) => j.level === got.level)
        if (!job || takeFarCells(job, got.cells, got.share) === 0) return
        if (timer === null) timer = setTimeout(flush, Math.max(0, FAR_FLUSH_MS - (performance.now() - flushed)))
      }
      failed = () => setOnPage(true)
      const ask: FarAsk = {
        gen: mine,
        levels: jobs.map((j) => ({ level: j.level, scaleExp: j.scaleExp, centre: j.centre, axes: j.axes, plane: j.plane, values: j.values.slice() })),
      }
      w.postMessage(ask)
      return () => {
        if (answer && gen === mine) { answer = null; failed = null }
        if (timer !== null) clearTimeout(timer)
      }
    }

    let frame = 0
    let dirty = false
    const tick = (): void => {
      const now = performance.now()
      const until = now + FAR_SLICE_MS
      let left = false
      for (const job of jobs) {
        if (job.next >= BALL.length) continue
        const before = job.done
        const finished = stepFarJob(job, until)
        if (job.done !== before) dirty = true
        if (!finished) { left = true; break }
      }
      const t = performance.now()
      if (dirty && (!left || t - flushed >= FAR_FLUSH_MS)) {
        dirty = false
        flush()
      }
      if (left) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [jobs, onPage])

  const last = useRef<readonly FarVolume[]>([])
  return useMemo(() => {
    const out: FarVolume[] = []
    for (const job of jobs) {
      const v = farVolumeOf(job)
      if (v) out.push(v)
    }
    if (out.length === last.current.length && out.every((v, i) => v === last.current[i])) return last.current
    last.current = out
    return out
    // version: more cells worked out.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobs, version])
}
