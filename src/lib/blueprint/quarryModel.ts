/**
 * quarryModel.ts - the Quarry Charge's look: the Tri-Pack (owner,
 * 2026-11-28), three charges strapped round a detonator mast, banded in
 * hazard orange and wired to the mast's lamp with lines of light, a ring of
 * light turning on the hub. Two models, the same metal in both:
 *
 * - at rest (quarryTriPack.sno.json): the toy a compile leaves, the
 *   pictures on its blueprint and its prize card, the charge in hand;
 * - armed (quarryTriPackArmed.sno.json): the charge burning in the world,
 *   its light hotter and more of it, the hub ring turning faster
 *   (scene/QuarryFx.tsx speeds it up again as the fuse runs out).
 *
 * Quarry Charge+ (owner, 2026-12-24) has two of its own the same way, the
 * Six-Crown: six charges round one mast (quarryChargePlus.sno.json, and
 * quarryChargePlusArmed.sno.json).
 *
 * Original models made for the app, bundled as built-in objects like the
 * Compiler (compilerModel.ts), never one of the owner's private kits. Their
 * parts travel inside them (DECK-0003 §1.10), keyed under the zero pubkey,
 * so they draw with no fetch; each is read only when first drawn.
 */

import { useEffect, useState } from 'react'
import type { ShardModel } from 'sno-core/shards'
import { fromPayload } from 'sno-core/shards'
import { keepOwnTable } from '../carried'
import type { ChargeKind } from '../terrain/quarry'

/** The key its carried parts are filed under. */
export const QUARRY_AUTHOR = '0'.repeat(64)

/** Where the detonator lamp stands in the model's own units: the top of the mast, on its axis. */
export const QUARRY_LAMP: readonly [number, number, number] = [0, 3.5, 0]
/** The model's box in its own units (both looks): the feet at y -3, the lamp at the top. */
export const QUARRY_BOX = { min: [-2.08, -3, -2.32], max: [2.08, 3.6, 1.61] } as const

/** Each charge's two looks, where they are read from. */
const LOOKS: Record<ChargeKind, Record<Look, [name: string, read: () => Promise<unknown>]>> = {
  charge: { rest: ['quarry-tri-pack', () => import('./quarryTriPack.sno.json')], armed: ['quarry-tri-pack-armed', () => import('./quarryTriPackArmed.sno.json')] },
  plus: { rest: ['quarry-charge-plus', () => import('./quarryChargePlus.sno.json')], armed: ['quarry-charge-plus-armed', () => import('./quarryChargePlusArmed.sno.json')] },
}
/** Each charge's box and lamp, in its model's own units. */
export const QUARRY_FRAMES: Record<ChargeKind, { box: { min: readonly [number, number, number]; max: readonly [number, number, number] }; lamp: readonly [number, number, number] }> = {
  charge: { box: QUARRY_BOX, lamp: QUARRY_LAMP },
  plus: { box: { min: [-2.06, -3, -1.78], max: [2.06, 3.52, 1.78] }, lamp: QUARRY_LAMP },
}

type Look = 'rest' | 'armed'
const cache = new Map<string, Promise<ShardModel | null>>()
const ready = new Map<string, ShardModel>()

/** Read a look once; a read that failed is forgotten, so the next use tries again (review of #962). */
function load(which: Look, kind: ChargeKind = 'charge'): Promise<ShardModel | null> {
  const key = `${kind}|${which}`
  const was = cache.get(key)
  if (was) return was
  const [name, read] = LOOKS[kind][which]
  const p = read().then((m) => {
    const s = fromPayload((m as { default: unknown }).default, name)
    const kept = s ? keepOwnTable(s, QUARRY_AUTHOR) : null
    if (kept) ready.set(key, kept)
    else cache.delete(key)
    return kept
  }).catch(() => { cache.delete(key); return null })
  cache.set(key, p)
  return p
}

/** For tests: forget both looks, as a page that never read them. */
export function forgetQuarryModels(): void {
  cache.clear()
  ready.clear()
}

/** The charge at rest, read once. */
export const quarryModel = (kind: ChargeKind = 'charge'): Promise<ShardModel | null> => load('rest', kind)
/** The charge armed, read once. */
export const quarryArmedModel = (kind: ChargeKind = 'charge'): Promise<ShardModel | null> => load('armed', kind)
/** A look already read, or null (it starts the read). */
export function quarryModelNow(which: Look = 'rest', kind: ChargeKind = 'charge'): ShardModel | null {
  const m = ready.get(`${kind}|${which}`) ?? null
  if (!m) void load(which, kind)
  return m
}

/** A look for a component: null until it is read, then the model; nothing is read while `on` is false. */
export function useQuarryModel(on = true, which: Look = 'rest', kind: ChargeKind = 'charge'): ShardModel | null {
  const [m, setM] = useState<ShardModel | null>(() => (on ? ready.get(`${kind}|${which}`) ?? null : null))
  useEffect(() => {
    if (!on) return
    let live = true
    void load(which, kind).then((x) => { if (live) setM(x) })
    return () => { live = false }
  }, [on, which, kind])
  return on ? m : null
}
