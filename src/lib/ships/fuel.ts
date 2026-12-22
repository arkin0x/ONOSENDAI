/**
 * fuel.ts - what a ship runs on, and the sums of it (owner, 2026-12-22: "for
 * the starter ship, i think because it runs on glowcore, it should have a fuel
 * limit. singularity core ships will be infinite" and "the fuel limit should be
 * generous but noticeable, run out faster with afterburner or top sleed than
 * lower speeds, and should cost a glowcore to produce").
 *
 * A kind of ship says what it runs on (shipDef.ts ShipKind `power`). A
 * singularity ship never burns anything. A glowcore ship has a tank: one
 * Glowcore fills it.
 *
 * WHERE IT IS KEPT. In the synced inventory record (lib/inventoryRecord.ts),
 * beside the ship itself, so it goes wherever the ship does:
 *   - every ship of the kind built adds a tank: one grow-only name each,
 *     `tank_<kind>_<build>`, so the same build seen twice (a reload, another
 *     tab, another device) is still one tank. Owning a ship is one tank at
 *     least;
 *   - `fuel_<kind>`, a count like the blocks': what refuels added, less what
 *     flight burned, each device only ever raising its own two numbers.
 * What is left is all the tanks, plus the added, less the burned. More than a
 * tank (a second ship built, two devices that each refuelled offline) waits
 * under a full gauge. An older version of the app carries all of it along.
 *
 * NOT IN THE SPEC. Fuel is this app's own rule. Nobody else can check it: a
 * ship's moves are WALK's movement actions, and nothing in them says a ship
 * made them or what was left in it. So nothing about fuel, its table or these
 * names belongs in the DECKs; a ship as a prize does, and that text is the
 * same with or without fuel.
 *
 * Pure: the store is store/shipFuel.ts.
 */

import { heldOf, totalsOf, type InventoryDelta, type InventoryRecord } from '../inventoryRecord'

/** What a kind of ship runs on. */
export type ShipPower = 'singularity' | 'glowcore'

/** The Glowcore (lib/terrain/blocks.ts id 42). */
export const GLOWCORE = 42

/** A full tank, in the units the record counts. */
export const TANK = 1_000_000

/**
 * THE TABLE: how long a full tank lasts, minutes, at each speed, gibsons a
 * second. A smooth curve runs through the points; under the slowest it costs
 * in proportion, and standing still costs nothing.
 */
export const TANK_MINUTES: ReadonlyArray<readonly [speed: number, minutes: number]> = [
  [14, 60],
  [18, 40],
  [22, 24],
  [36, 10],
]

/** The gauge is low at and under this. */
export const FUEL_LOW = 0.2

/**
 * An empty tank (owner, RULED 2026-12-22): the ship crawls, at this at most,
 * gibsons a second, every direction together, and with no afterburner. It is
 * never stopped, dropped or left, so nobody is stranded in the void.
 */
export const EMPTY_CRAWL = 6
/** How gently a ship that runs dry slows to it, gibsons a second per second. The throttle at zero still brakes as ever. */
export const EMPTY_DECEL = 6

// ---------------------------------------------------------------------------
// The curve.

const speeds = [0, ...TANK_MINUTES.map(([v]) => v)]
/** Tanks a minute at each speed. */
const rates = [0, ...TANK_MINUTES.map(([, m]) => 1 / m)]
const slopes = speeds.slice(1).map((v, i) => (rates[i + 1] - rates[i]) / (v - speeds[i]))
/** The curve's slope at each point (Fritsch and Carlson): it never dips between two points. */
const bends = speeds.map((_, i) => {
  if (i === 0) return slopes[0]
  if (i === speeds.length - 1) return slopes[i - 1]
  return (2 * slopes[i - 1] * slopes[i]) / (slopes[i - 1] + slopes[i])
})

/** What holding `speed` burns, tanks a minute. */
export function burnRate(speed: number): number {
  if (!(speed > 0)) return 0
  if (speed <= speeds[1]) return slopes[0] * speed
  const last = speeds.length - 1
  if (speed >= speeds[last]) return rates[last] + slopes[last - 1] * (speed - speeds[last])
  let i = 1
  while (speed > speeds[i + 1]) i++
  const h = speeds[i + 1] - speeds[i]
  const t = (speed - speeds[i]) / h
  const t2 = t * t, t3 = t2 * t
  return (2 * t3 - 3 * t2 + 1) * rates[i] + (t3 - 2 * t2 + t) * h * bends[i] + (3 * t2 - 2 * t3) * rates[i + 1] + (t3 - t2) * h * bends[i + 1]
}

/**
 * What one frame burned, in units: `dt` seconds, the ship going `now`
 * gibsons a second and `was` the frame before, its thrust asking for `asked`.
 *
 * - No thrust, nothing: coasting, or pulled by a well, however fast.
 * - Speed past what the thrust asks for is not the thrust's: never charged.
 * - Holding a speed costs that speed; held by a wall, the speed it still has.
 * - Speeding up costs what is asked for, and pays for its own coast: a gain
 *   of speed also costs the time it takes to brake off again (`decel`,
 *   gibsons a second per second). Without that, tapping the afterburner and
 *   coasting was cheaper a gibson than holding it.
 */
export function burned(dt: number, was: number, now: number, asked: number, decel: number): number {
  if (!(dt > 0) || !(asked > 0)) return 0
  const held = Math.min(now, asked)
  const gained = Math.max(0, held - Math.min(was, asked))
  const seconds = gained > 0 ? burnRate(asked) * (dt + (decel > 0 ? gained / decel : 0)) : burnRate(held) * dt
  return (seconds / 60) * TANK
}

// ---------------------------------------------------------------------------
// In the record.

/** The kind's fuel as an item of the record: added by refuels, spent by flight. */
export const fuelItem = (kind: string): string => `fuel_${kind}`
const tankPrefix = (kind: string): string => `tank_${kind}_`

/** The name one build's tank goes by: the same build, the same name (`build` is its prize's own row: lib/blueprint/smashRun.ts). */
export function tankName(kind: string, build: string): string {
  // FNV-1a twice, from two starts: a name, not a secret.
  const hash = (seed: number): string => {
    let h = seed
    for (let i = 0; i < build.length; i++) { h ^= build.charCodeAt(i); h = Math.imul(h, 0x01000193) }
    return (h >>> 0).toString(16).padStart(8, '0')
  }
  return `${tankPrefix(kind)}${hash(0x811c9dc5)}${hash(0x9747b28c).slice(0, 4)}`
}

/** What is left for the kind, in units: past TANK with a reserve, below 0 when two devices burned the same fuel. */
export function fuelLeft(r: InventoryRecord, kind: string): number {
  const prefix = tankPrefix(kind)
  let tanks = 0
  for (const name of Object.keys(r.tools)) if (name.startsWith(prefix)) tanks++
  return Math.max(1, tanks) * TANK + (totalsOf(r)[fuelItem(kind)] ?? 0)
}

/** Flight's burn, never past what is left: null when there is nothing to take. */
export function burnDelta(r: InventoryRecord, kind: string, units: number): InventoryDelta | null {
  const n = Math.min(Math.floor(units), Math.max(0, fuelLeft(r, kind)))
  return n > 0 ? { add: {}, spend: { [fuelItem(kind)]: n }, compiler: false } : null
}

/** One Glowcore for a full tank, as one change: null with none held, or with the tank already full, and then nothing is spent. */
export function refuelDelta(r: InventoryRecord, kind: string): InventoryDelta | null {
  if (heldOf(totalsOf(r), String(GLOWCORE)) < 1) return null
  const room = TANK - fuelLeft(r, kind)
  return room > 0 ? { add: { [fuelItem(kind)]: room }, spend: { [GLOWCORE]: 1 }, compiler: false } : null
}

/** A build's own tank, once: null when it is counted already. */
export function tankDelta(r: InventoryRecord, kind: string, build: string): InventoryDelta | null {
  const name = tankName(kind, build)
  return r.tools[name] === undefined ? { add: {}, spend: {}, compiler: false, tools: [name] } : null
}
