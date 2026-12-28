/**
 * shipOdometer.ts - TRIP and ODO of the ship you sit in (lib/ships/odometer.ts has the rules and the sums;
 * store/useShip.ts calls this; hud/ShipOdometer.tsx shows it).
 *
 * | When | What happens |
 * |---|---|
 * | you sit down | TRIP is 0; ODO is what the kind has flown, every device's |
 * | every frame seated | the frame's move is added to both (lib/ships/odometer.ts frameMove: a jump, a frame with no time, a number that is not one count nothing) |
 * | every SAVE_EVERY_S of moving | kept on this device, with no relay write owed yet |
 * | stopped, getting out, the page hidden | kept, and owed to the relay with the inventory's next write |
 * | the page closing | a database write may not finish, so what is not kept yet is noted in localStorage at once, and added the next time you sit in that kind |
 *
 * TWO TABS. Each tab adds only what it flew itself, to its device's own number, so nothing is counted twice.
 *
 * A granted ship (a preview's, lib/ships/shipGrant.ts) keeps its odometer on this device alone and never touches the
 * synced record, as its test tank does (store/shipFuel.ts).
 */

import { frameMove, odoDelta, odoOf, type WalkerAt } from '../lib/ships/odometer'
import type { ShipKind } from '../lib/ships/shipDef'
import type { InventoryRecord } from '../lib/inventoryRecord'
import { kvGet, kvUpdate } from '../lib/kvStore'
import { applyInventory, inventoryRecordFor } from './inventorySync'
import { useTerrain } from './useTerrain'
import { fluidState } from './walkFluid'

/** Moving between two saves, seconds: what a walk takes between two landings, as the fuel's (store/shipFuel.ts). */
export const SAVE_EVERY_S = 10
/** Still this long, the flight is over and kept, seconds. */
const STOPPED_S = 1

/** What the display reads (hud/ShipOdometer.tsx), gibsons: written every frame while seated. */
export const shipOdometer = { on: false, kind: '', trip: 0, odo: 0 }

interface Odo {
  /** What is kept, whole gibsons, this tab's own saves in it. */
  kept(): number
  add(gibsons: number, quiet: boolean): void
  /** Add what a closing page noted, once. */
  claim(): void
  /** This odometer's notes, one a tab. */
  notes: string
}

const NOTE_PREFIX = 'onosendai:ship-odo-owed:'
const TAB = Math.random().toString(36).slice(2, 10)
const notesOf = (me: string, kind: string, which: 'real' | 'test'): string => `${NOTE_PREFIX}${me}:${kind}:${which}:`

/** Every note under `prefix` taken away and added up. Taken before it is counted: a crash between loses a few seconds of flight, never counts them twice. */
function takeNotes(prefix: string): number {
  let n = 0
  try {
    const keys: string[] = []
    for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k?.startsWith(prefix)) keys.push(k) }
    for (const k of keys) { const v = Number(localStorage.getItem(k)); localStorage.removeItem(k); if (Number.isSafeInteger(v) && v > 0) n += v }
  } catch { /* no storage: nothing was noted either */ }
  return n
}
function leaveNote(prefix: string, gibsons: number): void {
  if (!(gibsons > 0) || !Number.isSafeInteger(gibsons)) return
  try { const k = prefix + TAB; localStorage.setItem(k, String((Number(localStorage.getItem(k)) || 0) + gibsons)) } catch { /* no storage: those seconds go uncounted */ }
}

function recordOdo(me: string, kind: string): Odo {
  const notes = notesOf(me, kind, 'real')
  let seen: InventoryRecord | null = null
  let kept = 0
  const add = (n: number, quiet: boolean): void => { void applyInventory(me, () => odoDelta(kind, n), quiet) }
  return {
    notes,
    kept: () => {
      const r = inventoryRecordFor(me)
      if (r !== seen) { seen = r; kept = odoOf(r, kind) }
      return kept
    },
    add,
    claim: () => { const n = takeNotes(notes); if (n > 0) add(n, false) },
  }
}

const testKey = (me: string, kind: string): string => `onosendai:ship-odo-test:${me}:${kind}`
function readTest(raw: string | null): number {
  const n = Number(raw)
  return raw !== null && Number.isSafeInteger(n) && n > 0 ? n : 0
}
/** One each a visit, so what one flight still has to store is counted in the next. */
const testOdos = new Map<string, Odo>()
function testOdo(me: string, kind: string): Odo {
  const key = testKey(me, kind)
  const had = testOdos.get(key)
  if (had) return had
  const notes = notesOf(me, kind, 'test')
  /** Added here and not stored yet. */
  let waiting = 0
  const add = (n: number): void => {
    if (!(n > 0)) return
    waiting += n
    // Counted as stored in the step that stores it, never both.
    void kvUpdate(key, (raw) => { waiting -= n; return String(readTest(raw) + n) }).catch(() => { waiting -= n; leaveNote(notes, n) })
  }
  const odo: Odo = {
    notes,
    kept: () => readTest(kvGet(key)) + waiting,
    add,
    claim: () => add(takeNotes(notes)),
  }
  testOdos.set(key, odo)
  return odo
}

// ---------------------------------------------------------------------------
// In the seat.

interface Seat { kind: ShipKind; odo: Odo }
let seat: Seat | null = null
/** Flown and not kept yet, gibsons, the part of a gibson too. */
let unsaved = 0
/** Kept here but not owed to the relay yet. */
let quiet = false
/** Where the walker was the frame before; null to start again from wherever it is next. */
let was: WalkerAt | null = null
/** Seconds of moving since the last save, and seconds since it stopped. */
let moving = 0
let still = 0

function save(soft: boolean): void {
  if (!seat) return
  const n = Math.floor(unsaved)
  moving = 0
  if (n > 0) { unsaved -= n; seat.odo.add(n, soft) } else if (soft || !quiet) return
  else seat.odo.add(0, false)
  quiet = soft
}

function show(): void {
  shipOdometer.on = !!seat
  shipOdometer.kind = seat?.kind.id ?? ''
  shipOdometer.odo = seat ? seat.odo.kept() + Math.floor(unsaved) : 0
}

/** Where fluid WALK holds the walker now, or null while it is not running. */
function walkerNow(): WalkerAt | null {
  const st = fluidState()
  if (!st.anchor) return null
  return { anchor: { ...st.anchor }, frac: { ...st.frac }, stepGibsons: 2 ** st.scaleExp }
}

/** You sat in `kind`, as `me`: TRIP starts at 0. */
export function odoEnter(kind: ShipKind, me: string): void {
  if (seat) odoExit()
  unsaved = 0; quiet = false; moving = 0; still = 0
  shipOdometer.trip = 0
  was = walkerNow()
  const made = useTerrain.getState().inventory.ships?.[kind.id] === 'made' && /^[0-9a-f]{64}$/.test(me)
  seat = { kind, odo: made ? recordOdo(me, kind.id) : testOdo(me, kind.id) }
  seat.odo.claim()
  show()
}

/** You got out: the flight is kept. TRIP stays on the display's last reading until the next seat. */
export function odoExit(): void {
  if (!seat) return
  save(false)
  seat = null
  was = null
  show()
}

/** One frame seated, `dt` seconds long (store/useShip.ts tickShip). */
export function odoFrame(dt: number): void {
  if (!seat) return
  const now = walkerNow()
  const d = was && now ? frameMove(was, now, dt, seat.kind.burn) : 0
  was = now
  if (d > 0) {
    shipOdometer.trip += d
    unsaved += d
  }
  // A frame's move under a hundredth of a gibson is standing still, however long it lasts.
  if (d > 0.01) { moving += dt; still = 0 } else still += dt
  if (moving >= SAVE_EVERY_S) save(true)
  else if (still >= STOPPED_S && (unsaved >= 1 || quiet)) save(false)
  show()
}

/** The flight is over for now (the page hidden, the focus gone): kept. */
export function odoStop(): void { save(false) }

/** The page is closing, before anything else hears of it: what is not kept yet is noted where it lands at once. */
function closing(): void {
  if (!seat) return
  const n = Math.floor(unsaved)
  unsaved -= n
  leaveNote(seat.odo.notes, n)
}
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  // Captured, so it comes before useShip.ts and its save, which a closing page may not finish.
  window.addEventListener('pagehide', closing, true)
  // Back from the browser's page cache, still seated: its own note first.
  window.addEventListener('pageshow', (e) => { if ((e as PageTransitionEvent).persisted) seat?.odo.claim() })
}

/** For tests: as a page just loaded. */
export function resetShipOdometerForTest(): void {
  seat = null; unsaved = 0; quiet = false; was = null; moving = 0; still = 0
  testOdos.clear()
  shipOdometer.trip = 0
  show()
}
export const closingForTest = closing
