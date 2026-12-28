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

import { AURORA_ID, COMPILER_ID, HAMMER_ID, HOTBAR_SLOTS, MARKER_ID, POD_ID, QUARRY_ID, QUARRY_PLUS_ID, aurorasHeld, isAurora, isMarker, markersHeld, isCompiler, isHammer, isPod, isQuarry, isShip, ownsHammer, ownsPod, ownsShipItem, type Inventory } from './terrainDb'
import { flareBlockOfSlot, isFlareSlot } from '../flare/flareItem'
import { VOIDSIREN_ID, isVoidsiren, voidsirenLent, withoutVoidsiren } from '../voidsiren/item'
import { flaresHeld } from '../flare/flareGrant'

/**
 * What a typed slot points at:
 * - `shard`: a design in your workshop (store/useWorkshop.ts), by its id;
 * - `item`: a row of ITEMS of your own make (a key, a letter, a sound), by its id (store/useInventory.ts);
 * - `seed`: one of SEED's listed DNAs, by its name (lib/seeds/seedDnas.ts), or a DNA held in ITEMS, by its event id (lib/seeds/heldDna.ts);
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

/**
 * The slot a new ship takes (owner, 2026-12-22): the first holding nothing, else the first whose block has run out (a
 * slot showing 0 is free for this). -1 with neither: nothing is ever pushed off the bar unasked.
 */
export function slotForShip(inv: Pick<Inventory, 'hotbar' | 'held' | 'counts'>): number {
  const free = freeSlot(inv)
  if (free >= 0) return free
  for (let i = 0; i < HOTBAR_SLOTS; i++) { const id = inv.hotbar[i]; if (id > 0 && id < 255 && !heldAt(inv, i) && !((inv.counts[id] ?? 0) > 0)) return i }
  return -1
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

/**
 * Whether `id` is one of the two tools (the Compiler, the Quarry Charges). A tool's slot is a slot like any other
 * (owner, 2026-12-05: "we should be able to put anything in hotbar slot 1 and 2"): it can be emptied, moved, filled
 * with something else, and the tool put back in any slot from the bag.
 */
export function isTool(id: number): boolean {
  return isCompiler(id) || isHammer(id) || isQuarry(id) || isFlareSlot(id) || isPod(id) || isAurora(id) || isMarker(id) || isShip(id) || isVoidsiren(id)
}

/** Whether this inventory owns the tool `id`: the Compiler once made (or granted), the charges once any were compiled. */
export function ownsTool(inv: Pick<Inventory, 'compiler' | 'charges' | 'flares' | 'pod'> & Partial<Pick<Inventory, 'auroras' | 'markers' | 'ships' | 'voidsiren' | 'chargesPlus' | 'hammer'>>, id: number): boolean {
  if (isHammer(id)) return ownsHammer(inv)
  if (isShip(id)) return ownsShipItem(inv, id)
  if (isFlareSlot(id)) return flaresHeld(inv, flareBlockOfSlot(id)) > 0
  if (isPod(id)) return ownsPod(inv)
  if (isVoidsiren(id)) return inv.voidsiren === 'made' || voidsirenLent()
  if (isAurora(id)) return aurorasHeld(inv) > 0
  if (isMarker(id)) return markersHeld(inv) > 0
  return isCompiler(id) ? inv.compiler === 'made' || inv.compiler === 'granted' : isQuarry(id) ? (id === QUARRY_PLUS_ID ? inv.chargesPlus : inv.charges) !== undefined : false
}

/**
 * The tools in an old-shape list as read back (terrainDb.ts tidyInventory): each kept where it was saved, the first of
 * each only, and only while the inventory owns it. Every build before the tools were unpinned saved the Compiler in
 * slot 1 and the charges after it, so a bar saved by one reads exactly as it was; nothing is moved or pushed off the
 * bar on reading, so no block or typed thing ever leaves it here. A tool the inventory owns but the list does not hold
 * was taken off the bar by hand: it stays yours, off the bar, until it is equipped again from the bag.
 */
export function keptTools(raw: readonly unknown[], owns: { compiler: boolean; hammer?: boolean; charges: boolean; chargesPlus?: boolean; flare?: (block: number) => boolean; pod?: boolean; aurora?: boolean; marker?: boolean; ship?: (id: number) => boolean; voidsiren?: boolean }): number[] {
  let compiler = false
  let hammer = false
  let charges = false
  let chargesPlus = false
  let pod = false
  let aurora = false
  let marker = false
  let voidsiren = false
  const flares = new Set<number>()
  const ships = new Set<number>()
  return new Array<number>(HOTBAR_SLOTS).fill(0).map((_, i) => {
    const id = raw[i]
    // A ship's slot (lib/ships/shipDef.ts), once each kind, while it is owned.
    if (typeof id === 'number' && isShip(id)) {
      if (!owns.ship?.(id) || ships.has(id)) return 0
      ships.add(id)
      return id
    }
    // A beacon flare's slot (lib/flare/flareItem.ts), once each colour, while one of that colour is held.
    if (typeof id === 'number' && isFlareSlot(id)) {
      if (!owns.flare?.(flareBlockOfSlot(id)) || flares.has(id)) return 0
      flares.add(id)
      return id
    }
    if (id === COMPILER_ID && owns.compiler && !compiler) { compiler = true; return id }
    if (id === HAMMER_ID && owns.hammer && !hammer) { hammer = true; return id }
    if (id === QUARRY_ID && owns.charges && !charges) { charges = true; return id }
    if (id === QUARRY_PLUS_ID && owns.chargesPlus && !chargesPlus) { chargesPlus = true; return id }
    if (id === POD_ID && owns.pod && !pod) { pod = true; return id }
    if (id === AURORA_ID && owns.aurora && !aurora) { aurora = true; return id }
    if (id === MARKER_ID && owns.marker && !marker) { marker = true; return id }
    if (id === VOIDSIREN_ID && owns.voidsiren && !voidsiren) { voidsiren = true; return id }
    return Number.isInteger(id) && (id as number) > 0 && (id as number) < 256 ? id as number : 0
  })
}

/**
 * Something the old list holds into slot `at`: a block kind you carry, or a tool you own (the Compiler, the charges),
 * from RESOURCES' tile (a tap or a drop). One slot per thing, so it leaves any other slot it was in; what `at` held
 * leaves the bar (a block stays in the bag, a typed thing where it is kept, a tool stays yours): nothing is lost. The
 * chosen slot follows it. Unchanged when `at` is out of range or `id` is neither a block kind nor a tool you own.
 */
export function withSlotId(inv: Inventory, id: number, at: number = inv.slot): Inventory {
  if (at < 0 || at >= HOTBAR_SLOTS) return inv
  if (isTool(id) ? !ownsTool(inv, id) : !(Number.isInteger(id) && id > 0 && id < 256)) return inv
  if (inv.hotbar[at] === id && !heldAt(inv, at)) return inv.slot === at ? inv : { ...inv, slot: at }
  const hotbar = inv.hotbar.map((h) => (h === id ? 0 : h))
  hotbar[at] = id
  return settle({ ...inv, hotbar, slot: at }, inv.held ?? blank())
}

/**
 * Where a tap on a RESOURCES tile (a block kind, the Compiler, the Quarry Charges) sends it, so a tap never pushes a
 * tool off the bar by surprise (review of #1157):
 * - A slot asked for (the bag opened for that slot, or a slot tapped while it is open): that slot, whatever it holds.
 * - A tool already on the bar: its slot is chosen, and nothing moves.
 * - A tool off the bar: the chosen slot when it holds nothing, else the first slot holding nothing; with the bar full,
 *   the chosen slot (what it held stays where it is kept).
 * - A block with a tool in the chosen slot: the block's own slot is chosen when it is on the bar already; else the first
 *   slot holding nothing; with the bar full, the chosen slot (the tool stays yours, to equip again from the bag).
 * - Any other block: the chosen slot, as a tap always put it.
 * `select`: only choose `at`, nothing moves.
 */
export function tapTarget(inv: Pick<Inventory, 'hotbar' | 'held' | 'slot'>, id: number, asked: number | null): { at: number; select: boolean } {
  if (asked !== null) return { at: asked, select: false }
  const on = inv.hotbar.indexOf(id)
  const free = freeSlot(inv)
  if (isTool(id)) {
    if (on >= 0) return { at: on, select: true }
    return { at: slotEmpty(inv, inv.slot) ? inv.slot : free >= 0 ? free : inv.slot, select: false }
  }
  if (!isTool(inv.hotbar[inv.slot])) return { at: inv.slot, select: false }
  if (on >= 0) return { at: on, select: true }
  return { at: free >= 0 ? free : inv.slot, select: false }
}

/**
 * Where EQUIP from the bag sends `e` when no slot was dropped on (review of #1157): a slot asked for (tapped while the
 * bag is open) takes it, whatever it holds. Otherwise the chosen slot, unless a tool is in it (the Compiler just made,
 * say): then `e`'s own slot when it is on the bar already, else the first slot holding nothing, else (a full bar) the
 * chosen slot, the tool staying yours.
 */
export function equipTarget(inv: Pick<Inventory, 'hotbar' | 'held' | 'slot'>, e: Pick<HeldEntry, 'kind' | 'id'>, asked: number | null): number {
  if (asked !== null) return asked
  if (!isTool(inv.hotbar[inv.slot])) return inv.slot
  const on = slotOf(inv, e)
  if (on >= 0) return on
  const free = freeSlot(inv)
  return free >= 0 ? free : inv.slot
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
 * or a tool that was in the slot leaves the bar (its blocks stay in the bag, a
 * tool stays yours, to equip again from the bag). Unchanged when `at` is out
 * of range.
 */
export function withHeld(inv: Inventory, e: HeldEntry, at: number = inv.slot): Inventory {
  if (at < 0 || at >= HOTBAR_SLOTS) return inv
  const held = (inv.held ?? blank()).map((h) => (sameEntry(h, e) ? null : h))
  held[at] = { ...e }
  const hotbar = inv.hotbar[at] ? inv.hotbar.map((h, i) => (i === at ? 0 : h)) : inv.hotbar
  return settle({ ...inv, hotbar, slot: at }, held)
}

/**
 * EMPTY SLOT: slot `i` holds nothing. The thing stays where it is kept (a
 * block in the bag, a shard in the workshop, an item in ITEMS, a tool yours,
 * at the top of the bag's first tab): nothing is lost.
 */
export function emptiedSlot(inv: Inventory, i: number): Inventory {
  if (i < 0 || i >= HOTBAR_SLOTS) return inv
  // A lent Voidsiren put away: what its slot held is back in it.
  if (isVoidsiren(inv.hotbar[i]) && inv.voidsiren !== 'made') return withoutVoidsiren(inv)
  if (inv.hotbar[i]) return { ...inv, hotbar: inv.hotbar.map((h, j) => (j === i ? 0 : h)) }
  if (!inv.held?.[i]) return inv
  const held = [...inv.held]
  held[i] = null
  return settle(inv, held)
}

/**
 * MOVE: what slot `from` holds goes to slot `to`, and what `to` held comes
 * back to `from` (a swap, so nothing leaves the bar). The chosen slot follows
 * what it held. A tool moves as anything else does.
 */
export function movedSlot(inv: Inventory, from: number, to: number): Inventory {
  if (from === to || from < 0 || to < 0 || from >= HOTBAR_SLOTS || to >= HOTBAR_SLOTS) return inv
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
 * A shift of the old list's slots (the Compiler joining slot 1 when first
 * made, the charges the slot after it when first compiled, a preview's
 * Compiler leaving) run with the typed entries riding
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

/** The shard a slot points at, by id, from the workshop's state; null when it is gone. */
export function heldShard<T extends { id: string }>(w: { shards: readonly T[] }, id: string): T | null {
  return w.shards.find((x) => x.id === id) ?? null
}
