/**
 * firstShip.ts - the first ship's blocks, as the owner built it in the blueprint tool (2026-12-21, three layers, Y4
 * to Y6; ships/owner-first-ship-2026-12-21). +Z is the nose, +Y is up, +X is the pilot's right. Every block was named
 * from the palette in lib/terrain/blocks.ts by drawing its tiles beside the shots, never by guess.
 *
 * This is the ship as its LOOK needs it: the cockpit is these blocks seen from the empty cell in front of the
 * Singularity core, the item model and the hotbar picture are these blocks from outside. The recipe itself is the
 * flight side's (lib/ships/shipDef.ts); the two are the same blocks and are checked against each other when the
 * branches meet.
 */

/** One block of a ship: its cell and its DECK id. */
export type ShipBlock = readonly [x: number, y: number, z: number, id: number]

const RUSTBAND = 5, FROSTSHALE = 6, UMBERSLATE = 2, COBALTINE = 41, RIMEGLASS = 10, MAGMAFLOW = 12, CANOPY_GLASS = 14, SINGULARITY = 196

function build(): ShipBlock[] {
  const b: ShipBlock[] = []
  // Y4: the twin Rustband rails, the Frostshale keel between them, the Canopy glass wings.
  for (let z = 8; z <= 14; z++) { b.push([6, 4, z, RUSTBAND], [8, 4, z, RUSTBAND]) }
  for (const z of [9, 10, 11]) b.push([7, 4, z, FROSTSHALE])
  b.push([7, 4, 8, UMBERSLATE], [7, 4, 7, COBALTINE])
  for (const x of [4, 5, 9, 10]) b.push([x, 4, 9, CANOPY_GLASS])
  for (const x of [3, 4, 5, 9, 10, 11]) b.push([x, 4, 8, CANOPY_GLASS])
  // Y5: the windshield, the seat's walls, the core with the empty seat in front of it, the Magmaflow engine.
  b.push([7, 5, 11, RIMEGLASS])
  for (const z of [10, 9]) b.push([6, 5, z, FROSTSHALE], [8, 5, z, FROSTSHALE])
  b.push([7, 5, 9, SINGULARITY])
  b.push([6, 5, 8, UMBERSLATE], [8, 5, 8, UMBERSLATE], [7, 5, 8, MAGMAFLOW])
  b.push([6, 5, 7, COBALTINE], [8, 5, 7, COBALTINE], [7, 5, 7, MAGMAFLOW])
  // Y6: the canopy's roof and the spine behind it.
  b.push([7, 6, 11, RIMEGLASS], [7, 6, 10, RIMEGLASS], [7, 6, 9, FROSTSHALE], [7, 6, 8, UMBERSLATE], [7, 6, 7, COBALTINE])
  return b
}

/** The first ship's blocks. */
export const FIRST_SHIP_BLOCKS: readonly ShipBlock[] = build()

/** The seat: the empty cell in front of the core. */
export const FIRST_SHIP_SEAT: readonly [number, number, number] = [7, 5, 10]

/** The core's cell, right behind the seat. */
export const FIRST_SHIP_CORE: readonly [number, number, number] = [7, 5, 9]

/** How a ship looks: its blocks, where the pilot sits and where its core is. */
export interface ShipLook {
  id: string
  blocks: readonly ShipBlock[]
  seat: readonly [number, number, number]
  core: readonly [number, number, number]
}

export const FIRST_SHIP_LOOK: ShipLook = { id: 'first-ship', blocks: FIRST_SHIP_BLOCKS, seat: FIRST_SHIP_SEAT, core: FIRST_SHIP_CORE }
