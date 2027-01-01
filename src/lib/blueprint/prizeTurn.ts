/**
 * prizeTurn.ts - the model a prize turns as on its tap card (terrain/PrizePanel.tsx) and is pictured as in the bag's
 * prize row (hud/blueprint/BlueprintsModal.tsx), for the prizes that had only a flat icon there (owner, 2026-12-25:
 * "missile battery is missing its 3D graphic"): the Missile Battery's own model (batteryModel.ts), the Compiler's
 * (compilerModel.ts), and the ones made in code, as a shard (geometryShard.ts): the missiles' dart, a Salvage's
 * rings, a ship, the Voidsiren. The same shapes these prizes already stand as in the world (toyModel.ts).
 *
 * Not here: the prizes that already turn (the Quarry Charges, the Swarm Pod, the Aurora, the flare, a shard), a
 * block, which shows its swatch, and the Skiff, which keeps its mark.
 */

import { useEffect, useState } from 'react'
import type { ShardModel } from 'sno-core/shards'
import { isAuroraPrize, isMarkerPrize, isBatteryPrize, isBlockPrize, isCompilerPrize, isFlarePrize, isPodPrize, isQuarryPlusPrize, isQuarryPrize } from './gameCard'
import { SKIFF, shipOfPrize } from '../ships/shipDef'
import { toyGeometryFor, toyGeometryLater } from './toyModel'
import { shardOfGeometry } from './geometryShard'

type Prize = { type: string; tool?: string; count?: number; tier?: number; ship?: unknown }

/** Whether a prize's turning model comes from here. */
export function turnsFromHere(prize: Prize): boolean {
  if (prize.type !== 'tool') return false
  if (isQuarryPrize(prize) || isQuarryPlusPrize(prize) || isPodPrize(prize) || isAuroraPrize(prize) || isMarkerPrize(prize) || isFlarePrize(prize) || isBlockPrize(prize)) return false
  return shipOfPrize(prize)?.id !== SKIFF.id
}

/** What tells one such prize's model from another's. */
const keyOf = (prize: Prize): string => `${prize.tool ?? ''}|${prize.count ?? ''}|${prize.tier ?? ''}|${typeof prize.ship === 'string' ? prize.ship : ''}`

const made = new Map<string, Promise<ShardModel | null>>()
const ready = new Map<string, ShardModel>()

/** The model of a prize that turns from here, made once for each kind; null for the rest, and where it could not be made (asked again next time). */
export function prizeTurnModel(prize: Prize): Promise<ShardModel | null> {
  if (!turnsFromHere(prize)) return Promise.resolve(null)
  const key = keyOf(prize)
  let p = made.get(key)
  if (!p) {
    p = make(prize, key).then((m) => { if (m) ready.set(key, m); else made.delete(key); return m }, () => { made.delete(key); return null })
    made.set(key, p)
  }
  return p
}

async function make(prize: Prize, key: string): Promise<ShardModel | null> {
  if (isBatteryPrize(prize)) return (await import('./batteryModel')).batteryModel()
  if (isCompilerPrize(prize)) return (await import('./compilerModel')).compilerModel()
  const now = toyGeometryFor(prize)
  if (now) return shardOfGeometry(now(), `prize-turn:${key}`, 'Prize')
  const later = toyGeometryLater(prize)
  return later ? shardOfGeometry(await later(), `prize-turn:${key}`, 'Prize') : null
}

/** The model for a component: null until it is made; nothing is made while `prize` is null or turns some other way. */
export function usePrizeTurn(prize: Prize | null): ShardModel | null {
  const key = prize && turnsFromHere(prize) ? keyOf(prize) : null
  const [m, setM] = useState<{ key: string; model: ShardModel } | null>(() => (key && ready.has(key) ? { key, model: ready.get(key)! } : null))
  useEffect(() => {
    if (!prize || !key) return
    let live = true
    void prizeTurnModel(prize).then((x) => { if (live && x) setM({ key, model: x }) })
    return () => { live = false }
    // The key says everything of the prize that matters here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return key && m?.key === key ? m.model : key ? ready.get(key) ?? null : null
}
