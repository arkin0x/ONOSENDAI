/**
 * shipFuel.ts - the fuel of the ship you sit in (lib/ships/fuel.ts has the
 * rules, the table and the sums; store/useShip.ts calls this).
 *
 * | When | What happens to the tank |
 * |---|---|
 * | every frame seated | the burn is added up here from the ship's real speed and what its thrust asked for, over the frame's own time, never more than useShip's quarter second: a tab asleep has no frames, and its first one back counts as one |
 * | every SAVE_EVERY_S of flight (a walk's own time between landings) | kept on this device, with no relay write owed yet |
 * | stopped, getting out, the page hidden, the tank dry | kept, and owed to the relay with the inventory's next write |
 * | the page closing | a database write may not finish, so what is not kept yet is noted in localStorage at once, and the next time you sit in the ship it comes off the tank, once |
 * | a refuel | one Glowcore for one tank more, one change, both or neither (inventorySync.ts decideInventory) |
 *
 * TWO TABS. Each tab adds only what it flew itself, and every change is made
 * to the record as stored, so nothing is burned or filled twice.
 *
 * A TEST TANK. A ship a preview build granted (lib/ships/shipGrant.ts) has a
 * tank of its own on this device and TEST_CORES Glowcores to fill it with:
 * flying it never touches your real fuel or your real Glowcores. `?ship=0`
 * takes it away with the ship, and `?fuel=0.25` sets it, on a preview only.
 */

import { create } from 'zustand'
import { FUEL_LOW, GLOWCORE, TANK, TANK_MAX, burnDelta, burned, fuelLeft, gaugeOf, inTank, refuelDelta, roomForOne } from '../lib/ships/fuel'
import { shipDrive } from '../lib/ships/drive'
import type { ShipKind } from '../lib/ships/shipDef'
import { coreIn } from '../lib/ships/sound/coreIn'
import { previewHost } from '../lib/blueprint/devGrant'
import type { InventoryRecord } from '../lib/inventoryRecord'
import { kvGet, kvUpdate } from '../lib/kvStore'
import { applyInventory, decideInventory, inventoryDrives, inventoryRecordFor } from './inventorySync'
import { useTerrain } from './useTerrain'
import { fluidMotion } from './walkFluid'

/** Flight between two saves, seconds: what a walk takes between two landings (lib/walkAnchor.ts ANCHOR_EVERY_MS). */
export const SAVE_EVERY_S = 10
/** Stopped this long, the flight is over and kept, seconds: a tap of a thruster is not a flight each. */
const STOPPED_S = 1
/** A press this soon after a refuel is the same press, ms. */
export const REFUEL_REST_MS = 1000
/** The Glowcores a granted ship comes with. */
export const TEST_CORES = 3

/** The fuel as the cockpit, the sound and the drive read it (useShip.ts writes it into shipFlight): `gauge` is all anything shows, full from one tank up. A full tank in a ship that never runs out. */
export const shipFuel = { gauge: 1, low: false, empty: false }
/** The tank ran dry, or has fuel again: told to useShip.ts, which this file never imports. */
export const fuelNews = { onEmpty: null as ((empty: boolean) => void) | null }

/** What the refuel plate shows (hud/ShipRefuel.tsx): changed only when something in it does. */
export interface FuelPlate { on: boolean; cores: number; ready: boolean; low: boolean }
const NO_PLATE: FuelPlate = { on: false, cores: 0, ready: false, low: false }
export const useFuelPlate = create<FuelPlate>(() => NO_PLATE)

// ---------------------------------------------------------------------------
// The two tanks.

interface Tank {
  /** What is left, in units, this tab's own changes in it. */
  left(): number
  /** Glowcores that could fill it. */
  cores(): number
  burn(units: number, quiet: boolean): void
  refuel(): Promise<boolean>
  /** Take off what a closing page noted, once. */
  claim(): void
  /** This tank's notes, one a tab. */
  notes: string
}

const NOTE_PREFIX = 'onosendai:ship-fuel-owed:'
const TAB = Math.random().toString(36).slice(2, 10)
const notesOf = (me: string, kind: string, which: 'real' | 'test'): string => `${NOTE_PREFIX}${me}:${kind}:${which}:`

/** Every note under `prefix` taken away and added up. Taken before it is counted: a crash between loses a few seconds' burn, never counts it twice. */
function takeNotes(prefix: string): number {
  let n = 0
  try {
    const keys: string[] = []
    for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k?.startsWith(prefix)) keys.push(k) }
    for (const k of keys) { const v = Number(localStorage.getItem(k)); localStorage.removeItem(k); if (Number.isSafeInteger(v) && v > 0) n += v }
  } catch { /* no storage: nothing was noted either */ }
  return n
}
function leaveNote(prefix: string, units: number): void {
  if (!(units > 0)) return
  try { const k = prefix + TAB; localStorage.setItem(k, String((Number(localStorage.getItem(k)) || 0) + units)) } catch { /* no storage: those seconds were free */ }
}

function recordTank(me: string, kind: string): Tank {
  const notes = notesOf(me, kind, 'real')
  let seen: InventoryRecord | null = null
  let left = 0
  return {
    notes,
    left: () => {
      const r = inventoryRecordFor(me)
      if (r !== seen) { seen = r; left = fuelLeft(r, kind) }
      return left
    },
    cores: () => (inventoryDrives(me) ? useTerrain.getState().inventory.counts[GLOWCORE] ?? 0 : 0),
    burn: (units, quiet) => { void applyInventory(me, (r) => burnDelta(r, kind, units), quiet) },
    refuel: async () => (await decideInventory(me, (r) => refuelDelta(r, kind))) !== null,
    claim: () => {
      let took = 0
      void decideInventory(me, (r) => { took = takeNotes(notes); return burnDelta(r, kind, took) })
        // Not kept after all (or nothing left to take it from): back for the next time.
        .then((did) => { if (!did && took > 0) leaveNote(notes, took) })
    },
  }
}

interface TestTank { left: number; cores: number }
const testKey = (me: string, kind: string): string => `onosendai:ship-fuel-test:${me}:${kind}`
function readTest(raw: string | null): TestTank {
  try {
    const v = JSON.parse(raw ?? '') as Partial<TestTank>
    if (Number.isSafeInteger(v.left) && Number.isSafeInteger(v.cores)) return { left: inTank(v.left!), cores: Math.max(0, v.cores!) }
  } catch { /* none yet */ }
  return { left: TANK, cores: TEST_CORES }
}

/** What the page's address asks of the test tanks, once a visit: `ship=0` takes them away, `fuel` sets the level. */
let asked: { gone: boolean; level: number | null } | null = null
function askedOfTest(): { gone: boolean; level: number | null } {
  if (asked) return asked
  asked = { gone: false, level: null }
  try {
    const q = new URLSearchParams(location.search)
    const v = q.get('fuel')
    const n = v === null || v === '' ? NaN : Number(v)
    if (previewHost()) asked = { gone: q.get('ship') === '0', level: n >= 0 ? Math.min(n, TANK_MAX / TANK) : null }
  } catch { /* no address: nothing asked */ }
  return asked
}

/** One each a visit, so what one flight still has to store is counted in the next. */
const testTanks = new Map<string, Tank>()
function testTank(me: string, kind: string): Tank {
  const key = testKey(me, kind)
  const had = testTanks.get(key)
  if (had) return had
  const notes = notesOf(me, kind, 'test')
  /** Burned here and not stored yet. */
  let waiting = 0
  const change = (f: (t: TestTank) => TestTank): Promise<unknown> => kvUpdate(key, (raw) => JSON.stringify(f(readTest(raw))))
  const ask = askedOfTest()
  if (ask.level !== null) { const left = Math.round(ask.level * TANK); ask.level = null; void change((t) => ({ ...t, left })).catch(() => undefined) }
  const tank: Tank = {
    notes,
    left: () => readTest(kvGet(key)).left - waiting,
    cores: () => readTest(kvGet(key)).cores,
    burn: (units) => {
      waiting += units
      // Counted as stored in the step that stores it, never both.
      void change((t) => { waiting -= units; return { ...t, left: Math.max(0, t.left - units) } }).catch(() => undefined)
    },
    refuel: async () => {
      let did = false
      try { await change((t) => { did = t.cores > 0 && roomForOne(t.left); return did ? { left: t.left + TANK, cores: t.cores - 1 } : t }) } catch { return false }
      return did
    },
    claim: () => { const n = takeNotes(notes); if (n > 0) void change((t) => ({ ...t, left: Math.max(0, t.left - n) })).catch(() => leaveNote(notes, n)) },
  }
  testTanks.set(key, tank)
  return tank
}

if (typeof window !== 'undefined' && askedOfTest().gone) {
  try { for (const k of Object.keys(localStorage)) if (k.startsWith('onosendai:ship-fuel-test:')) localStorage.removeItem(k) } catch { /* no storage: none kept */ }
}

// ---------------------------------------------------------------------------
// In the seat.

interface Seat { kind: ShipKind; tank: Tank }
let seat: Seat | null = null
/** Burned and not kept yet, in units, the part of a unit too. */
let unsaved = 0
/** Kept here but not owed to the relay yet. */
let quiet = false
/** The ship's speed the frame before, gibsons a second. */
let was = 0
/** Seconds of thrust since the last save, and seconds since the thrust stopped. */
let flown = 0
let still = 0
/** Frames in a row with nothing left. */
let dry = 0
let refuelling = false
let refuelledAt = -Infinity

function save(soft: boolean): void {
  if (!seat) return
  const n = Math.floor(unsaved)
  flown = 0
  if (n > 0) { unsaved -= n; seat.tank.burn(n, soft) } else if (soft || !quiet) return
  else seat.tank.burn(0, false)
  quiet = soft
}

/** What is left now, everything counted, in units: none below 0, and past two tanks what waits for room too. */
const leftNow = (): number => (seat ? Math.max(0, seat.tank.left() - unsaved) : TANK)

function show(sure = true): void {
  const left = leftNow()
  const cores = seat ? seat.tank.cores() : 0
  shipFuel.gauge = gaugeOf(left)
  shipFuel.low = shipFuel.gauge <= FUEL_LOW
  dry = left < 1 ? dry + 1 : 0
  // In flight, two frames in a row: a save just landing is in the record and still among this tab's changes for a moment
  // (inventorySync.ts change), and near the end that would put the afterburner out early.
  const empty = left < 1 && (sure || shipFuel.empty || dry > 1)
  const p: FuelPlate = seat ? { on: true, cores, ready: cores > 0 && roomForOne(left), low: shipFuel.low } : NO_PLATE
  const q = useFuelPlate.getState()
  if (p.on !== q.on || p.cores !== q.cores || p.ready !== q.ready || p.low !== q.low) useFuelPlate.setState(p)
  if (empty !== shipFuel.empty) { shipFuel.empty = empty; fuelNews.onEmpty?.(empty) }
}

/** You sat in `kind`, as `me`. Nothing here for a ship that never runs out. */
export function fuelEnter(kind: ShipKind, me: string): void {
  if (seat) fuelExit()
  unsaved = 0; quiet = false; was = 0; flown = 0; still = 0; dry = 0
  if (kind.power === 'glowcore') {
    const made = useTerrain.getState().inventory.ships?.[kind.id] === 'made' && /^[0-9a-f]{64}$/.test(me)
    seat = { kind, tank: made ? recordTank(me, kind.id) : testTank(me, kind.id) }
    seat.tank.claim()
  }
  show()
}

/** You got out: the flight is kept. */
export function fuelExit(): void {
  if (!seat) return
  save(false)
  seat = null
  show()
}

/** One frame seated, `dt` seconds long (store/useShip.ts tickShip). */
export function fuelFrame(dt: number): void {
  if (!seat) return
  const m = fluidMotion()
  // Not walking just now (a pause, the camera away): not moving, and what was last asked asks nothing.
  const now = m.anchor ? Math.hypot(m.velocity.x, m.velocity.y, m.velocity.z) * m.stepGibsons : 0
  const thrust = m.anchor ? shipDrive.asking : 0
  if (!shipFuel.empty) {
    // Never past the bottom: the fuel that is not there was not burned.
    unsaved = Math.min(unsaved + burned(dt, was, now, thrust, seat.kind.decel), Math.max(0, seat.tank.left()))
  }
  was = now
  if (thrust > 0) { flown += dt; still = 0 } else still += dt
  const wasEmpty = shipFuel.empty
  show(false)
  if (shipFuel.empty && !wasEmpty) save(false)
  else if (flown >= SAVE_EVERY_S) save(true)
  else if (still >= STOPPED_S && (unsaved >= 1 || quiet)) save(false)
}

/** The flight is over for now (the page hidden, the focus gone): kept. */
export function fuelStop(): void { save(false) }

/** One Glowcore for one tank more, never past two: the player's own press, and nothing else, calls this. True when it went in. */
export async function refuel(now: number = performance.now()): Promise<boolean> {
  if (!seat || refuelling || now - refuelledAt < REFUEL_REST_MS || !useFuelPlate.getState().ready) return false
  const s = seat
  refuelling = true
  let heard: ReturnType<NonNullable<typeof coreIn.start>> | undefined
  let did = false
  // The refuel never depends on its sound: one that fails to start, or breaks later, costs only the sound.
  const quietly = (f: () => void): void => { try { f() } catch { /* the sound's own trouble */ } }
  try {
    // Heard at the press; whether it went in is known once it is stored.
    quietly(() => { heard = coreIn.start?.() })
    save(true)
    did = await s.tank.refuel()
  } finally {
    refuelling = false
    const h = heard
    if (h) quietly(() => { if (did && seat === s) h.seated(); else h.failed() })
  }
  if (did) refuelledAt = now
  show()
  return did
}

/** The page is closing, before anything else hears of it: what is not kept yet is noted where it lands at once. */
function closing(): void {
  if (!seat) return
  const n = Math.floor(unsaved)
  unsaved -= n
  leaveNote(seat.tank.notes, n)
}
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  // Captured, so it comes before useShip.ts and its save, which a closing page may not finish.
  window.addEventListener('pagehide', closing, true)
  // Back from the browser's page cache, still seated: its own note first.
  window.addEventListener('pageshow', (e) => { if ((e as PageTransitionEvent).persisted) seat?.tank.claim() })
}

/** For tests: as a page just loaded. */
export function resetShipFuelForTest(): void {
  seat = null; unsaved = 0; quiet = false; was = 0; flown = 0; still = 0; dry = 0; refuelling = false; refuelledAt = -Infinity; asked = null
  testTanks.clear()
  shipFuel.empty = false
  show()
}
export const closingForTest = closing
