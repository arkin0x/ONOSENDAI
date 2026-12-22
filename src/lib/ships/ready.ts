/**
 * ready.ts - a ship made ready before you sit down in it: its hulls and the sky its metal mirrors come from a worker
 * (cutJob.ts), asked for once a ship is on your bar in WALK (scene/ShipCockpitLayer.tsx), and are kept.
 *
 * Until a view of it is ready, `shipReady` says no and nothing is drawn of it, rather than the page standing still. Where
 * there is no worker, or it fails or says nothing for WAIT_MS, everything is ready at once: whoever draws it works it out
 * on the spot, as ever.
 */

import { useSyncExternalStore } from 'react'
import { isCut, keepCut, type ShipView } from './cut'
import type { ShipJob, ShipPart } from './cutJob'
import { skiffQuality } from './skiff/quality'
import { giveSky, skyKnown } from './skiff/sky'

/** In the order they are wanted. */
const VIEWS: readonly ShipView[] = ['seat', 'lite', 'outside']
/** A worker silent for this long is given up on (ms). */
export const WAIT_MS = 6000

const asked = new Set<string>()
const listeners = new Set<() => void>()
let worker: Worker | null = null
let failed = false
let jobs = 0
let silence: ReturnType<typeof setTimeout> | undefined

const changed = (): void => { for (const l of [...listeners]) l() }
const noWorker = (): boolean => failed || typeof Worker === 'undefined'

function stop(): void {
  clearTimeout(silence)
  worker?.terminate()
  worker = null
  jobs = 0
}
function giveUp(): void { failed = true; stop(); changed() }
function listen(): void { clearTimeout(silence); silence = setTimeout(giveUp, WAIT_MS) }

/** Have the ship `id` made ready. Asked again, it does nothing. */
export function prepareShip(id: string): void {
  if (noWorker() || asked.has(id)) return
  asked.add(id)
  const job: ShipJob = { id, sky: skiffQuality() === 'full' && !skyKnown(), views: VIEWS.filter((v) => !isCut(id, v)) }
  if (!job.sky && job.views.length === 0) return
  try {
    if (!worker) {
      worker = new Worker(new URL('../../workers/ships.worker.ts', import.meta.url), { type: 'module' })
      worker.onmessage = (e: MessageEvent<ShipPart | null>) => {
        const part = e.data
        if (part === null) { if (--jobs === 0) stop(); else listen(); return }
        listen()
        if ('sky' in part) giveSky(part.sky); else keepCut(part.id, part.view, part.ship)
        changed()
      }
      worker.onerror = (e) => { e.preventDefault?.(); giveUp() }
    }
    jobs++
    worker.postMessage(job)
    listen()
  } catch { giveUp() }
}

/** Whether `view` of the ship `id` can be drawn without the page standing still for it (or nothing better is to come). */
export function shipReady(id: string, view: ShipView): boolean {
  if (noWorker()) return true
  // The light ship wears the simple metal, which mirrors no sky.
  return isCut(id, view) && (view === 'lite' || skiffQuality() !== 'full' || skyKnown())
}

const subscribe = (l: () => void): (() => void) => { listeners.add(l); return () => { listeners.delete(l) } }

/** shipReady, kept up to date. */
export function useShipReady(id: string | null, view: ShipView): boolean {
  return useSyncExternalStore(subscribe, () => id !== null && shipReady(id, view))
}
