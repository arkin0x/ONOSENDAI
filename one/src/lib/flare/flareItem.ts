/**
 * flareItem.ts - a beacon flare as something carried.
 *
 * A flare is a counted item per colour, `flare_<block id>` in the synced
 * inventory (lib/inventoryRecord.ts: a named item, carried through by any
 * older client), and `Inventory.flares` on this device, by block id. One
 * compile of its recipe gives one. Lighting one does not spend it: it is out
 * in the world while it burns and back in the bag when it goes out, so the
 * count never moves for a lighting and nothing is written to the record for
 * it (a lighting lost to a closed tab loses nothing). While it burns, its
 * slot and its tile show one fewer (flaresFree).
 *
 * On the hotbar a flare is FLARE_BASE plus its block id, in the old list of
 * numbers (lib/terrain/terrainDb.ts Inventory.hotbar): an older build reads
 * it as an id it does not know and empties the slot, leaving the flare in
 * the bag. Pure.
 */

/** A flare's place on the hotbar: FLARE_BASE + its block id, never a block (1 to 255) or a tool (1000, 1001). */
export const FLARE_BASE = 2000

/** Whether a hotbar entry is a flare. */
export function isFlareSlot(id: number): boolean {
  return Number.isInteger(id) && id > FLARE_BASE && id <= FLARE_BASE + 255
}

/** A flare slot's block, or 0 for any other entry. */
export function flareBlockOfSlot(id: number): number {
  return isFlareSlot(id) ? id - FLARE_BASE : 0
}

/** The hotbar entry for a flare of this block. */
export function flareSlotOf(block: number): number {
  return FLARE_BASE + block
}

/** The synced item's name for a flare of this block. */
export function flareItem(block: number): string {
  return `flare_${block}`
}

const ITEM = /^flare_([1-9]\d{0,2})$/

/** A synced item's block, when it is a flare; null otherwise. */
export function flareItemBlock(item: string): number | null {
  const m = ITEM.exec(item)
  if (!m) return null
  const b = Number(m[1])
  return b >= 1 && b <= 255 ? b : null
}

/** Flares held as read back: block id to a count above 0. */
export function tidyFlares(v: unknown): Record<number, number> | undefined {
  if (!v || typeof v !== 'object') return undefined
  const out: Record<number, number> = {}
  for (const [k, n] of Object.entries(v as Record<string, unknown>)) {
    const b = Number(k)
    if (Number.isInteger(b) && b >= 1 && b <= 255 && Number.isSafeInteger(n) && (n as number) > 0) out[b] = n as number
  }
  return Object.keys(out).length ? out : undefined
}

/** How many flares of `block` are in the bag now: held, less the one burning when it is that colour. */
export function flaresFree(flares: Readonly<Record<number, number>> | undefined, block: number, burningBlock: number | null): number {
  const n = flares?.[block] ?? 0
  return Math.max(0, n - (burningBlock === block ? 1 : 0))
}
