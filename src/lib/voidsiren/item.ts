/**
 * item.ts: the Voidsiren on the hotbar: your own, built from its blueprint (recipe.ts), or one lent for one visit on a
 * preview build (lib/blueprint/devGrant.ts previewHost).
 *
 * Your own is kept and synced as any tool is (Inventory.voidsiren), and once you have one nothing is lent to you: all of
 * what follows is about a loan.
 *
 * `?voidsiren=1` puts one on the bar of whoever opens the link. It is in the inventory in memory only: every write of
 * the inventory goes through withoutVoidsiren (lib/terrain/terrainDb.ts inventoryRows), and the synced record never
 * holds the bar at all, so nothing of it is kept on the device or sent anywhere. With every slot taken it stands over
 * one, and what it stands over is remembered beside it and is what gets written. Read again without the address, the
 * bar is as it was.
 */

import { previewHost } from '../blueprint/devGrant'
import type { Inventory } from '../terrain/terrainDb'
import { sameEntry, type HeldEntry } from '../terrain/hotbarSlots'

/** Its slot id, past every block kind, in the tools' range. */
export const VOIDSIREN_ID = 1010
export { VOIDSIREN_NAME } from './recipe'
export const isVoidsiren = (id: number | undefined): boolean => id === VOIDSIREN_ID

/** What the slot it stands in held: kept in memory beside it, and written in its place. */
export interface Covered { id: number; held: HeldEntry | null }

function asked(what: string): boolean {
  if (!previewHost()) return false
  try { return new URLSearchParams(location.search).get(what) === '1' } catch { return false }
}

// Read as the page opens: the address changes later.
let lent = asked('voidsiren')
/** Whether this visit hears its first voice (`?voice=1`), to set beside the one it has. */
export const firstVoiceAsked = asked('voice')
/** Taken off the bar by hand: it stays off for the visit, however often the field is made again. */
let away = false

/** Whether this visit has one. */
export const voidsirenLent = (): boolean => lent
export function setVoidsirenLent(on: boolean): void { lent = on; away = false }
/** The bar changed by the player from `was` to `now` (store/useTerrain.ts saveInventory): whether it was put away. */
export function noteVoidsirenBar(was: Inventory, now: Inventory): void {
  if (now.voidsiren !== 'made' && was.hotbar.includes(VOIDSIREN_ID) && !now.hotbar.includes(VOIDSIREN_ID)) away = true
}

/** Whether you have one: your own, on the bar or not, or one lent for the visit and not put away. */
export const voidsirenOwned = (inv: Inventory): boolean => inv.voidsiren === 'made' || inv.hotbar.includes(VOIDSIREN_ID) || (lent && !away)

/** Its slot: the first empty one; else the first whose block has run out; else the last that holds no tool. */
function slotFor(inv: Inventory): number {
  const { hotbar, held, counts } = inv
  const empty = hotbar.findIndex((id, i) => !id && !held?.[i])
  if (empty >= 0) return empty
  const out = hotbar.findIndex((id) => id > 0 && id < 256 && !((counts[id] ?? 0) > 0))
  if (out >= 0) return out
  for (let i = hotbar.length - 1; i >= 0; i--) if (hotbar[i] < 256) return i
  return hotbar.length - 1
}

/** The bar with one on it, in slot `at` when that is given (where it was a moment ago, as the field is made again). */
export function withVoidsiren(inv: Inventory, at = -1): Inventory {
  if (!lent || away || inv.voidsiren === 'made' || inv.hotbar.includes(VOIDSIREN_ID)) return inv
  const i = at >= 0 && at < inv.hotbar.length ? at : slotFor(inv)
  const covered: Covered = { id: inv.hotbar[i] ?? 0, held: inv.held?.[i] ?? null }
  const out: Inventory = { ...inv, hotbar: inv.hotbar.map((id, j) => (j === i ? VOIDSIREN_ID : id)), covered }
  if (inv.held) out.held = inv.held.map((e, j) => (j === i ? null : e))
  return out
}

/** The bar as it is kept: without a lent one (your own stays), what it stood over back in its slot unless that has joined the bar elsewhere since. */
export function withoutVoidsiren(inv: Inventory): Inventory {
  const { covered, ...rest } = inv
  const i = inv.voidsiren === 'made' ? -1 : rest.hotbar.indexOf(VOIDSIREN_ID)
  if (i < 0) return covered ? rest : inv
  const id = covered && !rest.hotbar.includes(covered.id) ? covered.id : 0
  const e = !id && covered?.held && !rest.held?.some((h) => h?.kind === covered.held!.kind && h.id === covered.held!.id) ? covered.held : null
  const out: Inventory = { ...rest, hotbar: rest.hotbar.map((h, j) => (h === VOIDSIREN_ID ? (j === i ? id : 0) : h)) }
  if (e) out.held = (rest.held ?? new Array<HeldEntry | null>(rest.hotbar.length).fill(null)).map((h, j) => (j === i ? e : h))
  return out
}

/** What it stands over gone from where it was kept (a blueprint deleted): never back in the slot. The very bar when it stands over something else. */
export function withoutCovered(inv: Inventory, entry: Pick<HeldEntry, 'kind' | 'id'>): Inventory {
  return sameEntry(inv.covered?.held, entry) ? { ...inv, covered: { id: 0, held: null } } : inv
}
/** That undone: `entry` under it again, in slot `at`, while it stands there over nothing. */
export function withCovered(inv: Inventory, entry: HeldEntry, at: number): Inventory {
  return isVoidsiren(inv.hotbar[at]) && inv.covered && !inv.covered.id && !inv.covered.held ? { ...inv, covered: { id: 0, held: entry } } : inv
}
