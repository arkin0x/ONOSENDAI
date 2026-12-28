/**
 * ready.ts - a ship made ready before you sit down in it: its hulls and the sky its metal mirrors come from a worker
 * (cutJob.ts), asked for once a ship is on your bar in WALK (scene/ShipCockpitLayer.tsx), and are kept.
 *
 * The worker is given one thing at a time, always the one wanted most just then: the cockpit of the ship you sit in goes
 * before anything of another ship, however many were asked for first.
 *
 * Until a view of it is ready, `shipReady` says no and nothing is drawn of it, rather than the page standing still. Where
 * there is no worker, or it fails or says nothing for WAIT_MS, everything is ready at once: whoever draws it works it out
 * on the spot, as ever. So is the cockpit you have sat without for WAIT_MS, whatever the worker is at.
 */

import { useSyncExternalStore } from 'react'
import { isCut, keepCut, type ShipView } from './cut'
import type { ShipPart, ShipWant } from './cutJob'
import { skiffQuality } from './skiff/quality'
import { giveSky, skyKnown } from './skiff/sky'
import { shipLook } from './flight'

/**
 * A kind whose model comes in a chunk of its own (flight.ts ShipLook model, the Brawler's) is cut on the page once it has
 * come, not in the worker: it is ready as soon as its model is.
 */
const ownModel = (id: string): boolean => !!shipLook(id).model

/** In the order they are wanted. */
const VIEWS: readonly ShipView[] = ['seat', 'lite', 'outside']
/** A worker silent for this long is given up on, and nobody sits without a cockpit for longer (ms). */
export const WAIT_MS = 6000
/** It is waited for in steps this long, so that one the page stood still in can be told. */
const STEP_MS = 1000

/** The ships asked for, and what the worker has been given of them. */
const ships = new Set<string>()
const given = new Set<string>()
const listeners = new Set<() => void>()
let worker: Worker | null = null
let busy = false
let failed = false
let silence: (() => void) | undefined
/** The ship you sit in; whether its cockpit has been waited for long enough. */
let sitting: string | null = null
let overdue = false
let patience: (() => void) | undefined

const changed = (): void => { for (const l of [...listeners]) l() }
const noWorker = (): boolean => failed || typeof Worker === 'undefined'

/**
 * `then` after WAIT_MS of the page running, unless what it returns is called first. A second in which the page stood
 * still, or was out of sight, does not count: the worker may have stood still with it, or its answer be waiting.
 */
function afterWait(then: () => void): () => void {
  let left = WAIT_MS / STEP_MS, timer: ReturnType<typeof setTimeout>
  const step = (): void => {
    const due = Date.now() + STEP_MS
    timer = setTimeout(() => {
      if (Date.now() - due < STEP_MS) left--
      if (left > 0) step(); else then()
    }, STEP_MS)
  }
  step()
  return () => clearTimeout(timer)
}

function stop(): void {
  silence?.()
  worker?.terminate()
  worker = null
  busy = false
}
function giveUp(): void { failed = true; stop(); changed() }

/** What is wanted most and not made or given yet: the sky, the cockpit you sit in, the other cockpits, then the rest, your ship's first. */
function next(): ShipWant | null {
  if (skiffQuality() === 'full' && !skyKnown() && !given.has('sky')) return { sky: true }
  const rest: Array<{ id: string; view: ShipView }> = []
  for (const view of VIEWS) for (const id of ships) if (!ownModel(id) && !isCut(id, view) && !given.has(`${id} ${view}`)) rest.push({ id, view })
  const rank = (w: { id: string; view: ShipView }): number => (w.view === 'seat' ? 0 : 2) + (w.id === sitting ? 0 : 1)
  return rest.sort((a, b) => rank(a) - rank(b))[0] ?? null
}

/** Give the worker the next thing, if it has nothing to do; with nothing left it goes. */
function go(): void {
  if (busy || noWorker()) return
  const want = next()
  if (!want) { stop(); return }
  try {
    if (!worker) {
      worker = new Worker(new URL('../../workers/ships.worker.ts', import.meta.url), { type: 'module' })
      worker.onmessage = (e: MessageEvent<ShipPart | null>) => {
        const part = e.data
        busy = false
        silence?.()
        if (part) { if ('sky' in part) giveSky(part.sky); else keepCut(part.id, part.view, part.ship) }
        go()
        if (part) changed()
      }
      worker.onerror = (e) => { e.preventDefault?.(); giveUp() }
    }
    given.add('sky' in want ? 'sky' : `${want.id} ${want.view}`)
    busy = true
    worker.postMessage(want)
    silence?.()
    silence = afterWait(giveUp)
  } catch { giveUp() }
}

/** Have the ship `id` made ready. Asked again, it does nothing. */
export function prepareShip(id: string): void {
  if (ships.has(id)) return
  ships.add(id)
  shipLook(id).model?.load().then(changed, () => { ships.delete(id) })
  go()
}

/** The ship you sit in now, or null: it is made ready before any other, and its cockpit is not waited for past WAIT_MS. */
export function sitInShip(id: string | null): void {
  if (id === sitting) return
  patience?.()
  sitting = id
  overdue = false
  if (id === null) return
  prepareShip(id)
  if (!shipReady(id, 'seat')) patience = afterWait(() => { overdue = true; changed() })
}

/** Whether `view` of the ship `id` can be drawn without the page standing still for it (or nothing better is to come). */
export function shipReady(id: string, view: ShipView): boolean {
  const model = shipLook(id).model
  if (model && !model.loaded()) return false
  if (noWorker() || (overdue && id === sitting && view === 'seat')) return true
  // The light ship wears the simple metal, which mirrors no sky.
  return (ownModel(id) || isCut(id, view)) && (view === 'lite' || skiffQuality() !== 'full' || skyKnown())
}

const subscribe = (l: () => void): (() => void) => { listeners.add(l); return () => { listeners.delete(l) } }

/** shipReady, kept up to date. */
export function useShipReady(id: string | null, view: ShipView): boolean {
  return useSyncExternalStore(subscribe, () => id !== null && shipReady(id, view))
}
