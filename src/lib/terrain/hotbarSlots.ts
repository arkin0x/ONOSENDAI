/**
 * hotbarSlots.ts - the hotbar takes anything (unified inventory, build plan
 * step 3; PROPOSAL-v2.md phase 3).
 *
 * The nine slots have always held blocks and the two tools: `Inventory.hotbar`
 * (lib/terrain/terrainDb.ts), a list of numbers, a block id, COMPILER_ID,
 * QUARRY_ID or 0. That list keeps exactly that meaning and that shape, so an
 * older build reads its own bar as it always did: blocks and tools, with 0 for
 * anything it does not know.
 *
 * Everything else a slot can hold (a shard you made, an item of your own make,
 * a seed's DNA, a blueprint card) is a typed entry here, in `Inventory.held`,
 * one per slot, kept on this device per identity under a new key of its own
 * (terrainDb.ts slotsKey), never inside the old row. A slot holds a typed entry
 * only while the old list has 0 there, so the two never disagree about a slot:
 * an older build that later puts a block in that slot wins, and the entry
 * leaves the bar (the thing itself stays where it is kept, in the workshop or
 * ITEMS: a slot only points at it, so nothing is lost either way).
 *
 * Pure functions; the store (store/useTerrain.ts) calls them.
 */

import { HOTBAR_SLOTS, isCompiler, isQuarry, type Inventory } from './terrainDb'

/**
 * What a typed slot points at:
 * - `shard`: a design in your workshop (store/useWorkshop.ts), by its id;
 * - `item`: a row of ITEMS of your own make (a key, a letter, a sound), by its id (store/useInventory.ts);
 * - `seed`: one of SEED's listed DNAs, by its name (lib/seeds/seedDnas.ts);
 * - `blueprint`: a blueprint card you hold, by its id (store/useBlueprints.ts).
 */
export type HeldKind = 'shard' | 'item' | 'seed' | 'blueprint'

export const HELD_KINDS: readonly HeldKind[] = ['shard', 'item', 'seed', 'blueprint']

/** One typed slot: what it points at, and its name as last seen, for the slot's title while the thing loads. */
export interface HeldEntry {
  kind: HeldKind
  id: string
  name?: string
}

/** The longest id or name kept: anything longer is not one of ours. */
const MAX_ID = 256
const MAX_NAME = 80

/** A typed entry as read back, or null when it is not one. */
export function tidyHeldEntry(v: unknown): HeldEntry | null {
  const e = v as Partial<HeldEntry> | null
  if (!e || typeof e !== 'object' || !HELD_KINDS.includes(e.kind as HeldKind)) return null
  if (typeof e.id !== 'string' || e.id === '' || e.id.length > MAX_ID) return null
  const name = typeof e.name === 'string' && e.name.trim() !== '' ? e.name.slice(0, MAX_NAME) : undefined
  return name ? { kind: e.kind as HeldKind, id: e.id, name } : { kind: e.kind as HeldKind, id: e.id }
}

/** The slots row's shape this build reads and writes (HeldRow `v`). */
export const HELD_VERSION = 1

/** Whether a slots row was kept in a shape this build does not know (a later build's): read as no typed slots, and never written over. */
export function heldFromNewer(v: unknown): boolean {
  return v !== undefined && v !== null && (typeof v !== 'object' || (v as { v?: unknown }).v !== HELD_VERSION)
}

/** The typed slots as read back from their own key: nine, each an entry or null; null when nothing usable was kept, or the row is another version's. */
export function tidyHeld(v: unknown): Array<HeldEntry | null> | null {
  if (heldFromNewer(v)) return null
  const raw = v as { slots?: unknown } | null
  const list = raw && typeof raw === 'object' && Array.isArray(raw.slots) ? raw.slots : null
  if (!list) return null
  const out = new Array<HeldEntry | null>(HOTBAR_SLOTS).fill(null)
  const seen = new Set<string>()
  for (let i = 0; i < HOTBAR_SLOTS; i++) {
    const e = tidyHeldEntry(list[i])
    // One slot per thing: a second copy of the same entry is dropped.
    if (!e || seen.has(entryKey(e))) continue
    seen.add(entryKey(e))
    out[i] = e
  }
  return out
}

/** What the slots key keeps: a version, so a later shape can tell this one apart. */
export interface HeldRow {
  v: 1
  slots: Array<HeldEntry | null>
}

/** The row kept under the slots key for this inventory, or null when it has no typed slots at all. */
export function heldRow(inv: Pick<Inventory, 'held'>): HeldRow | null {
  return inv.held ? { v: HELD_VERSION, slots: inv.held.slice(0, HOTBAR_SLOTS).map((e) => (e ? { ...e } : null)) } : null
}

/** One string per thing, so the same shard or item is found wherever it sits. */
export const entryKey = (e: Pick<HeldEntry, 'kind' | 'id'>): string => `${e.kind}:${e.id}`

/** Whether two entries point at the same thing. */
export const sameEntry = (a: Pick<HeldEntry, 'kind' | 'id'> | null | undefined, b: Pick<HeldEntry, 'kind' | 'id'> | null | undefined): boolean =>
  !!a && !!b && a.kind === b.kind && a.id === b.id

/** The typed entry in slot `i`, or null: only while the old list has nothing there (a block or a tool always wins). */
export function heldAt(inv: Pick<Inventory, 'hotbar' | 'held'>, i: number): HeldEntry | null {
  if (i < 0 || i >= HOTBAR_SLOTS || inv.hotbar[i]) return null
  return inv.held?.[i] ?? null
}

/** The typed entry in the chosen slot, or null. */
export function heldInHand(inv: Pick<Inventory, 'hotbar' | 'held' | 'slot'>): HeldEntry | null {
  return heldAt(inv, inv.slot)
}

/** Whether slot `i` holds nothing at all: no block, no tool, no typed entry. */
export function slotEmpty(inv: Pick<Inventory, 'hotbar' | 'held'>, i: number): boolean {
  return i >= 0 && i < HOTBAR_SLOTS && !inv.hotbar[i] && !heldAt(inv, i)
}

/** The first slot holding nothing, from the left, or -1. */
export function freeSlot(inv: Pick<Inventory, 'hotbar' | 'held'>): number {
  for (let i = 0; i < HOTBAR_SLOTS; i++) if (slotEmpty(inv, i)) return i
  return -1
}

/** Where an entry sits on the bar, or -1. */
export function slotOf(inv: Pick<Inventory, 'hotbar' | 'held'>, e: Pick<HeldEntry, 'kind' | 'id'>): number {
  for (let i = 0; i < HOTBAR_SLOTS; i++) if (sameEntry(heldAt(inv, i), e)) return i
  return -1
}

/** Whether slot `i` is a tool's for good: the Compiler's (slot 1 once made) or the Quarry Charges' (the slot after it). */
export function toolSlot(inv: Pick<Inventory, 'hotbar'>, i: number): boolean {
  const id = inv.hotbar[i]
  return isCompiler(id) || isQuarry(id)
}

/** The typed list with nine places, every place null. */
function blank(): Array<HeldEntry | null> {
  return new Array<HeldEntry | null>(HOTBAR_SLOTS).fill(null)
}

/** The typed list as it should be kept: an entry only where the old list has 0, and none at all left as undefined only when there never were any. */
function settle(inv: Inventory, held: Array<HeldEntry | null>): Inventory {
  const tidy = held.slice(0, HOTBAR_SLOTS).map((e, i) => (e && !inv.hotbar[i] ? e : null))
  while (tidy.length < HOTBAR_SLOTS) tidy.push(null)
  return { ...inv, held: tidy }
}

/**
 * TO SLOT: `e` into slot `at` (the chosen slot when not given), and that slot
 * chosen. One slot per thing, so it leaves any other slot it was in. A block
 * that was in the slot leaves the bar (its blocks stay in the bag, as when
 * another block takes its slot today). Unchanged when `at` is a tool's slot
 * (the Compiler keeps slot 1 and its charges the slot after) or out of range.
 */
export function withHeld(inv: Inventory, e: HeldEntry, at: number = inv.slot): Inventory {
  if (at < 0 || at >= HOTBAR_SLOTS || toolSlot(inv, at)) return inv
  const held = (inv.held ?? blank()).map((h) => (sameEntry(h, e) ? null : h))
  held[at] = { ...e }
  const hotbar = inv.hotbar[at] ? inv.hotbar.map((h, i) => (i === at ? 0 : h)) : inv.hotbar
  return settle({ ...inv, hotbar, slot: at }, held)
}

/**
 * EMPTY SLOT: slot `i` holds nothing. The thing stays where it is kept (a
 * block in the bag, a shard in the workshop, an item in ITEMS): nothing is
 * lost. Unchanged for a tool's slot.
 */
export function emptiedSlot(inv: Inventory, i: number): Inventory {
  if (i < 0 || i >= HOTBAR_SLOTS || toolSlot(inv, i)) return inv
  if (inv.hotbar[i]) return { ...inv, hotbar: inv.hotbar.map((h, j) => (j === i ? 0 : h)) }
  if (!inv.held?.[i]) return inv
  const held = [...inv.held]
  held[i] = null
  return settle(inv, held)
}

/**
 * MOVE: what slot `from` holds goes to slot `to`, and what `to` held comes
 * back to `from` (a swap, so nothing leaves the bar). The chosen slot follows
 * what it held. Unchanged when either is a tool's slot.
 */
export function movedSlot(inv: Inventory, from: number, to: number): Inventory {
  if (from === to || from < 0 || to < 0 || from >= HOTBAR_SLOTS || to >= HOTBAR_SLOTS) return inv
  if (toolSlot(inv, from) || toolSlot(inv, to)) return inv
  const hotbar = [...inv.hotbar]
  ;[hotbar[from], hotbar[to]] = [hotbar[to], hotbar[from]]
  const held = [...(inv.held ?? blank())]
  ;[held[from], held[to]] = [held[to] ?? null, held[from] ?? null]
  const slot = inv.slot === from ? to : inv.slot === to ? from : inv.slot
  return settle({ ...inv, hotbar, slot }, held)
}

/**
 * Something picked up, onto the bar from the left (as a block carried takes
 * the first empty slot, terrainDb.ts carriedInto): `e` takes the first slot
 * holding nothing, and with an empty slot chosen it is chosen instead.
 * Unchanged when it is on the bar already or no slot is free.
 */
export function carriedHeld(inv: Inventory, e: HeldEntry): Inventory {
  if (slotOf(inv, e) >= 0) return inv
  const free = freeSlot(inv)
  if (free < 0) return inv
  const held = [...(inv.held ?? blank())]
  held[free] = { ...e }
  const chosenEmpty = slotEmpty(inv, inv.slot)
  return settle({ ...inv, slot: chosenEmpty ? free : inv.slot }, held)
}

/**
 * The typed entries kept, put back on the inventory read from the old row:
 * only where that row has 0 (a block or a tool an older build put there
 * wins). Unchanged when nothing typed was kept.
 */
export function attachHeld(inv: Inventory, held: Array<HeldEntry | null> | null): Inventory {
  if (!held) return inv
  return settle(inv, held)
}

/** The first id a typed entry stands in for while a slot shift runs (sentinelOf); far past every block id and tool. */
const SENTINEL = 1_000_000

/**
 * A shift of the old list's slots (the Compiler joining slot 1, the charges
 * the slot after, the Compiler leaving) run with the typed entries riding
 * along: each typed slot stands in the list as a number of its own while
 * `shift` runs, so the entries move exactly as blocks do, and one pushed off
 * the end leaves the bar as a block would (the thing stays where it is kept).
 */
export function shiftWithHeld(inv: Inventory, shift: (inv: Inventory) => Inventory): Inventory {
  if (!inv.held || !inv.held.some((e, i) => e && !inv.hotbar[i])) return shift(inv)
  const stand = inv.hotbar.map((id, i) => (!id && inv.held?.[i] ? SENTINEL + i : id))
  const out = shift({ ...inv, hotbar: stand })
  const held = blank()
  const hotbar = out.hotbar.map((id, j) => {
    if (id >= SENTINEL && id < SENTINEL + HOTBAR_SLOTS) {
      held[j] = inv.held?.[id - SENTINEL] ?? null
      return 0
    }
    return id
  })
  return settle({ ...out, hotbar }, held)
}
