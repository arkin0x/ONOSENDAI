/**
 * toyModel.ts - which built-in model a game tool's prize toy stands as
 * (scene/PrizeToys.tsx): the Quarry Charge's Tri-Pack, the Swarm Pod's Hex
 * Hive (owner, 2026-12-17), the Aurora's Sky Projector (owner, 2026-12-18; lib/aurora/auroraModel.ts), or the Compiler. The missiles' toy is the swarm's
 * own dart, made in code as their card's pictures are (lib/swarm/missileModel.ts;
 * owner, 2026-12-17: "the missile model does not show up in the prize bubble"),
 * so it is a geometry, not a shard (toyGeometryFor); the Missile Battery's 400 stand as
 * its own model, a rack of four drums of them (batteryModel.ts; owner, 2026-12-25). The beacon flare's is drawn
 * from its block (lib/flare/flareModel.ts), not read, so it is not chosen here.
 */

import type { ShardModel } from 'sno-core/shards'
import { compilerModel } from './compilerModel'
import { quarryModel } from './quarryModel'
import { podModel } from './podModel'
import { isBatteryPrize, isBlockPrize, isMissilePrize, isPodPrize, isQuarryPlusPrize, isQuarryPrize, isSalvagePrize } from './gameCard'
import { salvageGeometry } from '../salvage/salvageModel'
import { materialShape } from '../materials/materialShape'
import { missileGeometry } from '../swarm/missileModel'
import { batteryModel } from './batteryModel'
import { isAuroraPrize, isMarkerPrize, isVoidsirenPrize } from './gameCard'
import { isShipPrize, shipOfPrize } from '../ships/shipDef'
import { shipToyGeometry } from '../ships/shipToy'
import { shipLook } from '../ships/flight'
import { auroraModel } from '../aurora/auroraModel'
import { MARKER_MODEL_TIER, markerModel, markerModelTier } from '../marker/markerModel'
import { isAmmoCanPrize } from './gameCard'
import { ammoCanGeometry } from '../ships/ammoCanModel'

/** A toy made in code: triangles in render axes (as ShardMesh draws a shard's), each corner coloured (sRGB 0..1). */
export interface ToyGeometry {
  positions: Float32Array
  colors: Float32Array
  index: number[]
}

const plusModel = (): Promise<ShardModel | null> => quarryModel('plus')
/** A Marker prize's reader by its tier, one each, so a tier's reader is always the same function; the Grid's is markerModel itself. */
const markerReaders = new Map<number, () => Promise<ShardModel | null>>([[MARKER_MODEL_TIER, markerModel]])
function markerReader(prize: object): () => Promise<ShardModel | null> {
  // The prize's tier where it carries one (read as it comes: missing, malformed or unknown is the Grid's).
  const tier = markerModelTier((prize as { tier?: unknown }).tier)
  let read = markerReaders.get(tier)
  if (!read) { read = () => markerModel(tier); markerReaders.set(tier, read) }
  return read
}
/** The reader of a tool prize's toy model, or null where it has none (the missiles, whose toy is a geometry: toyGeometryFor). */
export function toyModelFor(prize: { type: string; tool?: string }): (() => Promise<ShardModel | null>) | null {
  // The Missile Battery's own model, the rack of drums (batteryModel.ts): before the missiles, which it is one of.
  if (isBatteryPrize(prize)) return batteryModel
  if (isMissilePrize(prize) || isShipPrize(prize) || isBlockPrize(prize) || isSalvagePrize(prize) || isVoidsirenPrize(prize) || isAmmoCanPrize(prize)) return null
  // The Aurora's Sky Projector, the machine that stands in the room (lib/aurora/auroraModel.ts).
  if (isAuroraPrize(prize)) return auroraModel
  // The Region Marker's model of the prize's tier, the Grid's Tablet Disc with none (lib/marker/markerModel.ts).
  if (isMarkerPrize(prize)) return markerReader(prize)
  if (isPodPrize(prize)) return podModel
  if (isQuarryPrize(prize)) return quarryModel
  if (isQuarryPlusPrize(prize)) return plusModel
  return compilerModel
}

/**
 * The maker of a tool prize's toy geometry, made in code: the missiles' dart, or a Salvage's rings; null for
 * the rest, whose toys are models.
 */
export function toyGeometryFor(prize: { type: string; tool?: string; count?: number; tier?: number }): (() => ToyGeometry) | null {
  if (isSalvagePrize(prize)) { const { tier } = prize; return () => salvageGeometry(tier) }
  const ship = shipOfPrize(prize)
  // The look side's model of it when it has one (lib/ships/looks.ts), else its recipe as cubes.
  // A model in a chunk of its own not here yet: toyGeometryLater fetches it first.
  if (ship) return shipModelWaits(ship.id) ? null : shipLook(ship.id).geometry ?? (() => shipToyGeometry(ship))
  if (isBatteryPrize(prize)) return null
  if (isBlockPrize(prize)) { const shape = materialShape(prize.block); return shape && (() => shape) }
  // The Ammo Can, its belt of rounds out of its side (lib/ships/ammoCanModel.ts).
  if (isAmmoCanPrize(prize)) return ammoCanGeometry
  return isMissilePrize(prize) ? missileGeometry : null
}

/** The maker of a toy geometry that takes a moment, off the page's thread: the Voidsiren's (lib/voidsiren/toy.ts); null for the rest. */
export function toyGeometryLater(prize: { type: string; tool?: string; ship?: unknown }): (() => Promise<ToyGeometry>) | null {
  // A ship whose model comes in a chunk of its own (the Brawler's), fetched only now it is wanted (lib/ships/looks.ts).
  const ship = shipOfPrize(prize)
  if (ship && shipModelWaits(ship.id)) {
    const look = shipLook(ship.id)
    return async () => { await look.model!.load(); return (look.geometry ?? (() => shipToyGeometry(ship)))() }
  }
  return isVoidsirenPrize(prize) ? async () => (await import('../voidsiren/toy')).voidsirenToy() : null
}

/** Whether the ship kind `id` has a model in a chunk of its own that has not come yet. */
function shipModelWaits(id: string): boolean {
  const m = shipLook(id).model
  return !!m && !m.loaded()
}

/** A geometry's frame, as a shard's (scene/ThumbStage.tsx frameOfBounds): the centre of its box and the half diagonal. */
export function geometryFrame(g: Pick<ToyGeometry, 'positions'>): { centre: [number, number, number]; reach: number } {
  if (!g.positions.length) return { centre: [0, 0, 0], reach: 2 }
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < g.positions.length; i += 3) {
    for (let a = 0; a < 3; a++) {
      const v = g.positions[i + a]
      if (v < min[a]) min[a] = v
      if (v > max[a]) max[a] = v
    }
  }
  const centre = [0, 1, 2].map((a) => (min[a] + max[a]) / 2) as [number, number, number]
  const half = [0, 1, 2].map((a) => (max[a] - min[a]) / 2)
  return { centre, reach: Math.max(0.5, Math.hypot(half[0], half[1], half[2])) }
}
