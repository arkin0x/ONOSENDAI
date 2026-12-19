/**
 * auroraModel.ts - the Aurora's look: the Sky Projector (owner, 2026-12-18: "the Aurora needs to have a techie
 * vibe. Crystals can be involved"; his pick of three machines), a dish on a gold-capped yoke over a vented drum on a
 * hex base, a focusing crystal in the dish's throat, three ribbons of light thrown upward in the aurora's colours.
 * It is drawn on the Aurora's blueprint card, stands as its prize toy, turns on its tap card and the bag's prize row,
 * and stands at each placed Aurora's coordinate (scene/AuroraSky.tsx AuroraStones); the hotbar's picture is drawn
 * from it (assets/aurora.png, by scripts/aurora-icon.mjs).
 *
 * An original model made for the app, bundled as a built-in object like the Compiler (lib/blueprint/compilerModel.ts)
 * and the Swarm Pod's Hex Hive (lib/blueprint/podModel.ts), never one of the owner's private kits. Its lights travel
 * inside it (DECK-0003 §1.10), keyed under the zero pubkey, so it draws with no fetch; it is read only when first
 * drawn, and a read that failed is forgotten, so the next use tries again.
 *
 * The ribbons are points and lines of light, so they show wherever glow is drawn (the world, the hotbar's picture)
 * and not on the card's pictures, which draw faces only.
 */

import { useEffect, useState } from 'react'
import { fromPayload, type ShardModel } from 'sno-core/shards'
import { keepOwnTable } from '../carried'

/** The key its carried parts are filed under. */
export const AURORA_AUTHOR = '0'.repeat(64)

/** The machine's box in its own units, its ribbons of light not counted: the feet at the bottom, the dish's rim at the top. */
export const AURORA_BOX = { min: [-2.95, -4.06, -2.44], max: [2.95, 1.98, 3.18] } as const

let model: Promise<ShardModel | null> | null = null
let ready: ShardModel | null = null

/** The Aurora's model, read once. */
export function auroraModel(): Promise<ShardModel | null> {
  const p = model ??= import('./auroraSkyProjector.sno.json').then((m) => {
    const s = fromPayload((m as { default: unknown }).default, 'aurora-sky-projector')
    const kept = s ? keepOwnTable(s, AURORA_AUTHOR) : null
    ready = kept
    if (!kept) model = null
    return kept
  }).catch(() => { model = null; return null })
  return p
}

/** The model already read, or null (it starts the read). */
export function auroraModelNow(): ShardModel | null {
  if (!ready) void auroraModel()
  return ready
}

/** The model for a component (the prize's tap card, the bag's prize row, the placed machine): null until it is read; nothing is read while `on` is false. */
export function useAuroraModel(on = true): ShardModel | null {
  const [m, setM] = useState<ShardModel | null>(() => (on ? ready : null))
  useEffect(() => {
    if (!on) return
    let live = true
    void auroraModel().then((x) => { if (live) setM(x) })
    return () => { live = false }
  }, [on])
  return on ? m : null
}
