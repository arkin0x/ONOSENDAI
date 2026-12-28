/**
 * odometer.ts - how far a ship has flown (owner, 2026-12-28: "add to all ship HUDs: a small count for gibsons traveled
 * this trip and all time. probably just little numbers tucked away in the corner somewhere but useful info. one could
 * say TRIP and the other ODO for odometer").
 *
 * | | What it counts | Where it is kept |
 * |---|---|---|
 * | TRIP | gibsons flown since you got in this time: back to 0 each time you sit down | nowhere: the seat is never saved |
 * | ODO | gibsons flown in this kind of ship, ever, like a car's: each kind keeps its own | the synced inventory record, item `odo_<kind>` |
 *
 * WHAT A GIBSON FLOWN IS. The path the ship really took, the length of each frame's move added up: where fluid WALK
 * holds the walker (its anchor gibson plus its smooth position, never the eye's glide) this frame, less where it held
 * it the last. So a wall that holds the ship adds nothing, and sliding along it adds what it slid. Nothing else moves a
 * ship, so nothing else counts:
 *   - a hyperspace jump, a teleport, a respawn or a derez move the anchor at once, by far more than a ship flies in a
 *     frame: that frame is dropped (frameMove), and so is a frame with no time in it;
 *   - a frame that is not a number anywhere (a broken position) is dropped;
 *   - a change of zoom or a walk that is not fluid starts again from where you are, counting nothing.
 *
 * WHERE ODO IS KEPT. In the synced inventory record (lib/inventoryRecord.ts), beside the ship and its fuel, as an
 * item that is only ever added: `odo_<kind>`, whole gibsons. THE MERGE IS THE RECORD'S OWN: each device has its own
 * entry and only ever raises its own number; two copies merge by the larger number per device; ODO is the sum over the
 * devices (folded devices included). So two devices flying at once, offline, or writing over each other never lose a
 * gibson, and a copy merged twice never counts one twice. It rides the inventory's own Settings switch and its event
 * (kind 30078, `d` onosendai/inventory); there is no new event, kind or tag, and an older client carries the item
 * through as any item it does not know.
 *
 * A ship a preview build granted (lib/ships/shipGrant.ts) is not yours: its odometer is kept on this device alone and
 * never touches the record (store/shipOdometer.ts), as its test tank does.
 *
 * NOT IN THE SPEC: it is this app's own count.
 *
 * Pure: the store is store/shipOdometer.ts; the drawing is hud/ShipOdometer.tsx.
 */

import type { Position } from '../space'
import { totalsOf, type InventoryDelta, type InventoryRecord } from '../inventoryRecord'

/** The kind's odometer as an item of the record. */
export const odoItem = (kind: string): string => `odo_${kind}`

/** The kind's odometer as the record says, in whole gibsons: every device's added up. */
export function odoOf(r: InventoryRecord, kind: string): number {
  const n = totalsOf(r)[odoItem(kind)] ?? 0
  return n > 0 ? n : 0
}

/** Gibsons flown, as a change to this device's entry: whole gibsons only, null for none. */
export function odoDelta(kind: string, gibsons: number): InventoryDelta | null {
  const n = Number.isFinite(gibsons) ? Math.floor(gibsons) : 0
  return n > 0 && Number.isSafeInteger(n) ? { add: { [odoItem(kind)]: n }, spend: {}, compiler: false } : null
}

/**
 * The fastest a ship is believed to move, as a share of its afterburner: past it, a frame's move is a jump and not
 * flight. Three times its top, never under SPIKE_FLOOR gibsons a second, leaves room for a well's slingshot.
 */
export const SPIKE_SHARE = 3
export const SPIKE_FLOOR = 32
/** And a gibson more in any frame: a walk's own small corrections. */
export const SPIKE_SLACK = 1

/** Where the walker is, in gibsons: its anchor, its smooth position from the anchor's middle, in steps, and how long a step is. */
export interface WalkerAt { anchor: Position; frac: { x: number; y: number; z: number }; stepGibsons: number }

/**
 * Gibsons flown between two frames `dt` seconds apart, in a ship whose afterburner is `top` gibsons a second. 0 for a
 * frame that is not flight: no time, a number that is not one, a move past what any ship does (a jump), or another zoom.
 */
export function frameMove(was: WalkerAt, now: WalkerAt, dt: number, top: number): number {
  if (!(dt > 0) || was.stepGibsons !== now.stepGibsons || !(now.stepGibsons > 0)) return 0
  const s = now.stepGibsons
  const dx = Number(now.anchor.x - was.anchor.x) + (now.frac.x - was.frac.x) * s
  const dy = Number(now.anchor.y - was.anchor.y) + (now.frac.y - was.frac.y) * s
  const dz = Number(now.anchor.z - was.anchor.z) + (now.frac.z - was.frac.z) * s
  const d = Math.hypot(dx, dy, dz)
  if (!Number.isFinite(d)) return 0
  const most = (Math.max(SPIKE_FLOOR, SPIKE_SHARE * (Number.isFinite(top) ? top : 0)) * dt + SPIKE_SLACK) * s
  return d > most ? 0 : d
}

/**
 * A distance as the display writes it, always five characters wide, right aligned, so nothing moves as it grows:
 * whole gibsons under ten thousand, then thousands (K), millions (M) and billions (B) with three figures.
 *   0 . 7 . 950 . 9999 . 10.0K . 999K . 1.00M . 12.3M . 1.00B
 */
export const ODO_WIDTH = 5
export function odoText(gibsons: number): string {
  const g = Number.isFinite(gibsons) && gibsons > 0 ? Math.floor(gibsons) : 0
  if (g < 10_000) return String(g).padStart(ODO_WIDTH, ' ')
  // Cut, never rounded up: the display never says more than was flown.
  const [size, mark] = g < 1e6 ? [1e3, 'K'] : g < 1e9 ? [1e6, 'M'] : [1e9, 'B']
  // In hundredths of the unit, whole numbers, so 1.15M is never written 1.14M.
  const h = Math.min(99_999, Math.floor((g * 100) / size))
  const whole = Math.floor(h / 100)
  const text = h < 1000 ? `${whole}.${String(h % 100).padStart(2, '0')}` : h < 10_000 ? `${whole}.${Math.floor((h % 100) / 10)}` : String(whole)
  return `${text}${mark}`.padStart(ODO_WIDTH, ' ')
}
