/**
 * inventoryRecord.ts: your TERRAIN inventory, the same on every device signed
 * in as you (owner, 2026-11-28: "oh man. we gotta sync inventory across
 * devices. yeah. please make that happen."). This overrules ADR-0001's note
 * that the inventory stays on the device; the addendum there records it.
 *
 * THE EVENT. NIP-78 app data, as MINING's record is (lib/miningRecord.ts):
 * kind 30078, addressable, `d` = `onosendai/inventory`. One event. Not a
 * Cyberspace kind, and the spec does not change.
 *
 * THE CONTENT. `1:<wrapped>:<body>`, exactly MINING's and the hidden list's:
 * `body` is the record's JSON, deflated and base64'd, sealed with NIP-44 v2
 * under a random 32-byte record key; `wrapped` is that key sealed with NIP-44
 * from you to you through your signer. Only the `d` tag is public.
 *
 * WHAT IT HOLDS. How many of each thing you carry, as counts per device, and
 * the tools you own with the date each was first made. Never a coordinate, a
 * chunk, a hotbar or a floating drop: those stay on the device.
 *
 * MERGING: a PN-counter per device. Each device has its own entry, under a
 * random id it keeps per identity (as MINING's), with two numbers per item:
 * `a`, how many it added, and `s`, how many it spent. A device only ever
 * raises its own numbers. Two copies merge by taking, per device, per item
 * and per number, the larger, so the merge is commutative, associative and
 * idempotent, and no device's gain or spend is ever lost however the writes
 * cross. What you hold is the sum of every `a` less the sum of every `s`.
 *
 * THE HONOR SYSTEM. Two devices that spend the same blocks before either has
 * synced spend more than there was, and the sum goes below zero. Then 0 is
 * shown, play is never blocked, and the debt is kept: later gains pay it off
 * before they show. Nothing stops a player from doing this on purpose, and
 * nothing tries to: it is a game inventory, not money.
 *
 * TOOLS are grow-only: a tool is owned once any device recorded it, and the
 * earliest date is kept (the Compiler's crafted date). Quarry Charges are an
 * item like the blocks (`charge`), gained 7 a compile and spent 1 a placing.
 *
 * ITEM NAMES. An item is named by a string, the same in `a` and `s`:
 *   - a block kind: its DECK id in decimal, "1" to "255", no leading zero;
 *   - a named item: a lowercase letter, then up to 31 lowercase letters,
 *     digits or underscores (`charge` is the Quarry Charges).
 * A tool is named the same way as a named item (`compiler`). Anything else
 * is dropped as read. At most MAX_ITEMS items per number per device, and
 * MAX_ITEMS tools.
 *
 * SALVAGE (lib/salvage/salvage.ts) keeps what was made and fitted as tools of
 * its own names, and what counts toward its next recipes as items only this
 * device raises. A client from before it carries both through like any tool
 * and item it does not know. Its counters are counted apart from MAX_ITEMS
 * and written last, so they never crowd out a thing carried.
 *
 * RETIRED DEVICES. Every device keeps an entry forever, so a record could in
 * time outgrow one event. Before it would (RETIRE_AT), the device writing
 * folds the devices idle longest (nothing changed for RETIRE_IDLE_S, never
 * itself, never one another device already folded) into its own entry in
 * `retired`, keyed by its own id: the ids it folded (with when each last
 * changed) and their added and spent summed, so every total stays the same.
 * Only that device ever raises its entry there (it only adds devices and
 * their numbers), so two copies of it merge by the larger, per id and per
 * number, exactly as a device's own entry does; entries of different
 * folders are never taken whole over one another. A device listed in any
 * folder's entry is dropped from `devices` wherever it shows up again.
 * A fold reaches other devices only through the relay: it is written into
 * the event and never into this device's own copy, which takes it from the
 * relay like any other change. So every fold is made on top of every fold
 * already on the relay (a write reads first, and reads again after signing).
 * Two folders can still fold the same device: two writes signed in the same
 * moment, the loser's event read by a third device before the winner's
 * replaced it. Such folders are then one fold (oneFoldEach): kept under the
 * lowest folder id, every id once, each number the larger of theirs, so a
 * device two folders hold is counted once. Where their ids only partly
 * overlap this counts a little less, never twice. A device that finds itself
 * folded takes a new id and starts it with what it had not yet written
 * (store/inventorySync.ts): it may count a little less, never twice.
 *
 * WHAT A NEWER CLIENT ADDS is carried through, never dropped: an item this
 * version does not know merges as a PN-counter like the rest, a tool by the
 * earlier date, and any other field (at the top or in a device's entry) is
 * kept as read, the copy just read taking the place of the one held.
 */

import { deflateSync, inflateSync, strFromU8, strToU8 } from 'fflate'
import type { EventTemplate, NostrEvent } from './events'
import { fromBase64, newRecordKey, openShard, sealShard, shardContent, toBase64 } from './hidesRecord'
import { extrasOf, flatOf, isDeviceId, mergeExtra, newDeviceId, type Extra } from './miningRecord'
import { HOTBAR_SLOTS, realCoresOf, testCoresOf, withAuroras, withMarkers, withMarkerTier, withCharges, withChargesPlus, withCompiler, withHammer, withMissiles, withPod, withRounds, withAmmoCans, withShip, withOwnVoidsiren, type Inventory } from './terrain/terrainDb'
import { SHIP_KINDS, shipToolName } from './ships/shipDef'
import { isShipName, shipNamesOf } from './ships/count'
import { CORE_BLOCK } from './gravityWell/wellRules'
import { freeSlot } from './terrain/hotbarSlots'
import { flareItem, flareItemBlock } from './flare/flareItem'
import { isSalvageCounter, isSalvageName, salvageOf } from './salvage/salvage'
import { validLayout, type PadLayout } from './ships/workPad'

export { newDeviceId, isDeviceId, newRecordKey, openShard as openRecord, sealShard as sealRecord, shardContent as recordContent }

/** NIP-78 application-specific data. */
export const INVENTORY_KIND = 30078
export const INVENTORY_D = 'onosendai/inventory'
/** The longest the sealed text may be, as one hidden-list shard (hidesRecord MAX_SHARD_CHARS): an event under 56 KB. */
export const MAX_RECORD_CHARS = 40_000
/** The Quarry Charges, as an item. */
export const CHARGE = 'charge'
/** Quarry Charge+, as an item. An older client carries it through. */
export const CHARGE_PLUS = 'charge_plus'
/** The Compiler, as a tool. */
export const COMPILER = 'compiler'
/** The swarm pod, as a tool (DESIGN-2026-12-16 §1.1): owned once any device made it. An older client carries it through. */
export const SWARM_POD = 'swarm_pod'
/** The Hammer, as a tool: found once on any device (it fell out of a block taken). An older client carries it through. */
export const HAMMER = 'hammer'
/** The Voidsiren, as a tool: owned once any device made it (one lent never counts). An older client carries it through. */
export const VOIDSIREN = 'voidsiren'
/** Missiles, as an item: 10 a compile, 1 a launch. A preview's test missiles are never counted. */
export const MISSILE = 'missile'
/** A ship's gatling rounds, as an item: a new ship's rounds, 1 a shot (terrainDb.ts Inventory rounds). An older client carries it through. */
export const ROUNDS = 'gatling_round'
/** Ammo Cans, as an item (lib/ships/ammoCan.ts): 1 a compile, 1 opened into rounds. An older client carries it through. */
export const AMMO_CAN = 'ammo_can'
/** Auroras, as an item: 1 a compile, never spent by placing (DECK-0010 §8.8). An older client carries it through. */
export const AURORA = 'aurora'
/** Region Markers, as an item: 1 a compile, never spent by placing (DECK-0010 §8.19). An older client carries it through. */
export const MARKER = 'marker'
/** Region Markers of the other sizes, one item each (terrainDb.ts Inventory markerTiers): `marker_5` to `marker_30`. An older client carries them through. */
export const MARKER_TIER_ITEMS: Readonly<Record<string, string>> = { 5: 'marker_5', 8: 'marker_8', 16: 'marker_16', 20: 'marker_20', 24: 'marker_24', 30: 'marker_30' }
const MARKER_TIER_OF: Readonly<Record<string, number>> = Object.fromEntries(Object.entries(MARKER_TIER_ITEMS).map(([t, item]) => [item, Number(t)]))

/** One device's own numbers. Only that device ever raises them. */
export interface DeviceInventory {
  /** Added, by item: a block kind's id ("1" to "255") or a named item ("charge"). A zero is left out. */
  a: Record<string, number>
  /** Spent, by item. A zero is left out. */
  s: Record<string, number>
  /** When it last changed, unix seconds. */
  u: number
  /** Any other field of the entry, carried through. */
  x?: Extra
}

/** Devices one folder folded together (RETIRED DEVICES above): their ids, each with when it last changed, and their numbers summed. */
export interface RetiredDevices {
  ids: Record<string, number>
  a: Record<string, number>
  s: Record<string, number>
}

export interface InventoryRecord {
  devices: Record<string, DeviceInventory>
  /** Tools owned, by name, with the earliest date any device recorded (unix seconds). */
  tools: Record<string, number>
  /** Devices folded together, by the id of the device that folded them; absent until a record first nears the size limit. */
  retired?: Record<string, RetiredDevices>
  /** Folded devices' own fields from a newer version (FOLDED FIELDS below); absent when there are none. */
  folded?: FoldedFields
  /** Any other top-level field, carried through. */
  x?: Extra
}

/**
 * FOLDED FIELDS. A device's entry may hold fields from a newer version beside its numbers (`x`). Folding sums the
 * numbers and drops the entry, so those fields are kept here, at the top of the record, for all folded devices
 * together: `x` the fields, `t` for each field when the device it came from last changed.
 *
 * Two folded devices with the same field and different values: THE DEVICE THAT WROTE LAST WINS, and nothing is ever
 * added up, because this version does not know what the field means. Decided per field, by `t`; at the very same
 * second, the value whose JSON sorts later, so that two copies merge to the same thing either way round.
 *
 * They never stop a save: when the record would be too large to write, they give way, the largest first (planRecord).
 *
 * At the top of the record and not inside a fold's entry, because a version before this one keeps a top-level field
 * it does not read and hands it on unchanged, and keeps nothing it does not read inside a fold.
 */
export interface FoldedFields {
  x: Extra
  t: Record<string, number>
}

/** A record's text past this many characters folds the idlest devices (RETIRED DEVICES above), */
export const RETIRE_AT = 36_000
/** down to this many, */
export const RETIRE_TO = 30_000
/** folding only devices with nothing changed in this long (seconds). */
export const RETIRE_IDLE_S = 30 * 86_400

export function emptyRecord(): InventoryRecord { return { devices: {}, tools: {} } }
export function emptyDevice(): DeviceInventory { return { a: {}, s: {}, u: 0 } }

/** A block kind's id, 1 to 255, or a named item or tool. */
const BLOCK_KEY = /^(?:[1-9]\d?|1\d\d|2[0-4]\d|25[0-5])$/
const NAME_KEY = /^[a-z][a-z0-9_]{0,31}$/
/** The most items kept per device and number, and tools per record, so a record never swells. */
const MAX_ITEMS = 512
const RECORD_FIELDS = new Set(['v', 'devices', 'tools', 'retired', 'folded'])
const NO_FIELDS: ReadonlySet<string> = new Set()
const DEVICE_FIELDS = new Set(['a', 's', 'u'])

export const isItem = (k: string): boolean => BLOCK_KEY.test(k) || NAME_KEY.test(k)
function okCount(n: unknown): n is number { return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 }
function okTime(t: unknown): t is number { return typeof t === 'number' && Number.isInteger(t) && t > 0 && t < 1e11 }

function countsOf(o: unknown): Record<string, number> {
  const out: Record<string, number> = {}
  if (!o || typeof o !== 'object') return out
  let n = 0
  let counters = 0
  for (const [k, v] of Object.entries(o as Record<string, unknown>)) {
    if (!isItem(k) || !okCount(v) || v === 0) continue
    if (isSalvageCounter(k) ? ++counters > MAX_ITEMS : ++n > MAX_ITEMS) continue
    out[k] = v
  }
  return out
}

function validFold(o: unknown): RetiredDevices | undefined {
  if (!o || typeof o !== 'object') return undefined
  const v = o as Record<string, unknown>
  const ids: Record<string, number> = {}
  if (v.ids && typeof v.ids === 'object') for (const [id, t] of Object.entries(v.ids as Record<string, unknown>)) if (isDeviceId(id) && okCount(t)) ids[id] = t
  if (!Object.keys(ids).length) return undefined
  return { ids, a: countsOf(v.a), s: countsOf(v.s) }
}

/** Folded fields as read, or undefined when there are none. */
function validFolded(o: unknown): FoldedFields | undefined {
  if (!o || typeof o !== 'object') return undefined
  const v = o as Record<string, unknown>
  const x = v.x && typeof v.x === 'object' && !Array.isArray(v.x) ? extrasOf(v.x as Record<string, unknown>, NO_FIELDS) : undefined
  if (!x) return undefined
  const times = (v.t && typeof v.t === 'object' ? v.t : {}) as Record<string, unknown>
  const t: Record<string, number> = {}
  for (const name of Object.keys(x)) t[name] = okCount(times[name]) ? (times[name] as number) : 0
  return { x, t }
}

/** Whether a field written at `t` with `value` stands over the one held: the later one; at the same second, the one whose JSON sorts later. */
function fieldStands(value: unknown, t: number, held: unknown, heldT: number): boolean {
  if (t !== heldT) return t > heldT
  return JSON.stringify(value) > JSON.stringify(held)
}

/** `into` with `fields`, written at `t` each by name, put in where they stand (FOLDED FIELDS). */
function foldFields(into: FoldedFields | undefined, fields: Extra | undefined, t: (name: string) => number): FoldedFields | undefined {
  if (!fields) return into
  const out: FoldedFields = into ? { x: { ...into.x }, t: { ...into.t } } : { x: {}, t: {} }
  for (const [name, value] of Object.entries(fields)) {
    if (value === undefined) continue
    const at = t(name)
    if (Object.hasOwn(out.x, name) && !fieldStands(value, at, out.x[name], out.t[name] ?? 0)) continue
    out.x[name] = value
    out.t[name] = at
  }
  return Object.keys(out.x).length ? out : undefined
}

/** Two copies' folded fields as one: per field, the one that stands (FOLDED FIELDS). */
export function mergeFolded(a: FoldedFields | undefined, b: FoldedFields | undefined): FoldedFields | undefined {
  if (!a || !b) return a ?? b
  return foldFields(a, b.x, (name) => b.t[name] ?? 0)
}

function validRetired(o: unknown): Record<string, RetiredDevices> | undefined {
  if (!o || typeof o !== 'object') return undefined
  const out: Record<string, RetiredDevices> = {}
  for (const [folder, f] of Object.entries(o as Record<string, unknown>)) {
    if (!isDeviceId(folder)) continue
    const fold = validFold(f)
    if (fold) out[folder] = fold
  }
  return Object.keys(out).length ? oneFoldEach(out) : undefined
}

/**
 * Folders whose entries share a device as one fold (RETIRED DEVICES above):
 * kept under the lowest folder id, every id once (its latest date), each
 * number the larger of theirs. A fold holds its devices' numbers summed, so
 * a device cannot be taken out of one alone; the larger number counts every
 * device of the bigger fold, and a device two folders hold, once.
 */
export function oneFoldEach(retired: Record<string, RetiredDevices>): Record<string, RetiredDevices> {
  const folders = Object.keys(retired).sort()
  let groups: Array<{ key: string; fold: RetiredDevices }> = []
  let shared = false
  for (const folder of folders) {
    const f = retired[folder]
    const meets = groups.filter((g) => Object.keys(f.ids).some((id) => g.fold.ids[id] !== undefined))
    if (!meets.length) { groups.push({ key: folder, fold: f }); continue }
    shared = true
    const fold = meets.reduce((acc, g) => ({ ids: maxCounts(acc.ids, g.fold.ids), a: maxCounts(acc.a, g.fold.a), s: maxCounts(acc.s, g.fold.s) }), f)
    // The lowest folder id of them: groups are made in folder order, so the first met.
    const key = meets[0].key
    groups = groups.filter((g) => !meets.includes(g))
    groups.push({ key, fold })
  }
  if (!shared) return retired
  return Object.fromEntries(groups.sort((x, y) => (x.key < y.key ? -1 : 1)).map((g) => [g.key, g.fold]))
}

/** Every fold, a device two folders hold counted once (oneFoldEach). */
const foldsOf = (r: Pick<InventoryRecord, 'retired'>): RetiredDevices[] => Object.values(r.retired ? oneFoldEach(r.retired) : {})

/** `devices` without the ones any folder folded. */
function withoutRetired(devices: Record<string, DeviceInventory>, retired: Record<string, RetiredDevices> | undefined): Record<string, DeviceInventory> {
  if (!retired) return devices
  const folds = Object.values(retired)
  const out: Record<string, DeviceInventory> = {}
  for (const [id, d] of Object.entries(devices)) if (!folds.some((f) => f.ids[id] !== undefined)) out[id] = d
  return out
}

/** Two copies' retired devices as one (RETIRED DEVICES above): per folder, per id and per number, the larger. */
export function mergeRetired(a: Record<string, RetiredDevices> | undefined, b: Record<string, RetiredDevices> | undefined): Record<string, RetiredDevices> | undefined {
  if (!a || !b) return a ?? b
  const out: Record<string, RetiredDevices> = {}
  for (const folder of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const fa = a[folder]
    const fb = b[folder]
    out[folder] = fa && fb ? { ids: maxCounts(fa.ids, fb.ids), a: maxCounts(fa.a, fb.a), s: maxCounts(fa.s, fb.s) } : (fa ?? fb)!
  }
  return oneFoldEach(out)
}

/** A device's entry as read, or null: one malformed number is dropped alone. */
export function validDevice(o: unknown): DeviceInventory | null {
  if (!o || typeof o !== 'object') return null
  const v = flatOf(o as Record<string, unknown>)
  const out: DeviceInventory = { a: countsOf(v.a), s: countsOf(v.s), u: okTime(v.u) ? v.u : 0 }
  const x = extrasOf(v, DEVICE_FIELDS)
  if (x) out.x = x
  return out
}

/** The record as read: anything malformed in it dropped, piece by piece. */
export function validRecord(o: unknown): InventoryRecord {
  const out = emptyRecord()
  if (!o || typeof o !== 'object') return out
  const v = flatOf(o as Record<string, unknown>)
  const devices = v.devices && typeof v.devices === 'object' ? (v.devices as Record<string, unknown>) : {}
  for (const [id, d] of Object.entries(devices)) {
    if (!isDeviceId(id)) continue
    const dev = validDevice(d)
    if (dev) out.devices[id] = dev
  }
  const tools = v.tools && typeof v.tools === 'object' ? (v.tools as Record<string, unknown>) : {}
  let n = 0
  for (const [name, t] of Object.entries(tools)) {
    if (!NAME_KEY.test(name) || !okTime(t)) continue
    if (++n > MAX_ITEMS) break
    out.tools[name] = t
  }
  const retired = validRetired(v.retired)
  if (retired) { out.retired = retired; out.devices = withoutRetired(out.devices, retired) }
  const folded = validFolded(v.folded)
  if (folded) out.folded = folded
  const x = extrasOf(v, RECORD_FIELDS)
  if (x) out.x = x
  return out
}

function maxCounts(a: Record<string, number>, b: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = {}
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const n = Math.max(a[k] ?? 0, b[k] ?? 0)
    if (n) out[k] = n
  }
  return out
}

/** Two entries for one device as one: every number the larger. */
export function mergeDevice(a: DeviceInventory, b: DeviceInventory): DeviceInventory {
  const out: DeviceInventory = { a: maxCounts(a.a, b.a), s: maxCounts(a.s, b.s), u: Math.max(a.u, b.u) }
  const x = mergeExtra(a.x, b.x)
  // Its WORK PAD layouts: per kind the later, never a copy read from the relay over a newer one written here.
  if (x && (a.x?.[PADS] !== undefined || b.x?.[PADS] !== undefined)) x[PADS] = newerPads(padsOf(a.x), padsOf(b.x))
  if (x) out.x = x
  return out
}

/** Two records as one (see MERGING above). Nothing either holds is lost; of fields this version does not read, `b`'s are kept. */
export function mergeRecords(a: InventoryRecord, b: InventoryRecord): InventoryRecord {
  const out = emptyRecord()
  for (const id of new Set([...Object.keys(a.devices), ...Object.keys(b.devices)])) {
    const da = a.devices[id]
    const db = b.devices[id]
    out.devices[id] = da && db ? mergeDevice(da, db) : (da ?? db)!
  }
  for (const name of new Set([...Object.keys(a.tools), ...Object.keys(b.tools)])) {
    const ta = a.tools[name]
    const tb = b.tools[name]
    out.tools[name] = ta === undefined ? tb : tb === undefined ? ta : Math.min(ta, tb)
  }
  const retired = mergeRetired(a.retired, b.retired)
  if (retired) { out.retired = retired; out.devices = withoutRetired(out.devices, retired) }
  const folded = mergeFolded(a.folded, b.folded)
  if (folded) out.folded = folded
  const x = mergeExtra(a.x, b.x)
  if (x) out.x = x
  return onePadCopy(out)
}

/**
 * Fold the idlest devices into `folder`'s own entry in `retired` until the
 * record's text is at most `to` characters (RETIRED DEVICES above): never the
 * folder itself, never one changed within RETIRE_IDLE_S of `nowS`, never one
 * another folder already folded, and at most `most` of them. Every total
 * stays the same. The record back unchanged when it already fits, or with no
 * folder named.
 */
export function foldIdle(r: InventoryRecord, folder: string, nowS: number, to = RETIRE_TO, most = Infinity): InventoryRecord {
  if (!isDeviceId(folder) || encodeRecord(r).length <= to) return r
  const idle = Object.entries(r.devices).filter(([id, d]) => id !== folder && nowS - d.u >= RETIRE_IDLE_S && !isRetired(r, id)).sort((x, y) => x[1].u - y[1].u || (x[0] < y[0] ? -1 : 1)).slice(0, most)
  let out = r
  // A few at a time: each text costs a deflate.
  const step = Math.max(1, Math.ceil(idle.length / 16))
  for (let i = 0; i < idle.length; i += step) {
    const was = out.retired?.[folder]
    const fold: RetiredDevices = was ? { ids: { ...was.ids }, a: { ...was.a }, s: { ...was.s } } : { ids: {}, a: {}, s: {} }
    const devices = { ...out.devices }
    let folded = out.folded
    for (const [id, d] of idle.slice(i, i + step)) {
      // Its own fields from a newer version are kept apart: the device that wrote last wins (FOLDED FIELDS).
      folded = foldFields(folded, d.x, () => d.u)
      fold.ids[id] = d.u
      for (const [k, n] of Object.entries(d.a)) fold.a[k] = (fold.a[k] ?? 0) + n
      for (const [k, n] of Object.entries(d.s)) fold.s[k] = (fold.s[k] ?? 0) + n
      delete devices[id]
    }
    out = { ...out, devices, retired: { ...out.retired, [folder]: fold }, ...(folded ? { folded } : {}) }
    if (encodeRecord(out).length <= to) break
  }
  return out
}

/** Whether this device's id was folded into `retired` by any folder (it then takes a new one). */
export const isRetired = (r: Pick<InventoryRecord, 'retired'>, id: string): boolean => foldsOf(r).some((f) => f.ids[id] !== undefined)

function canonical(r: InventoryRecord): string {
  const sorted = (o: Record<string, unknown> | undefined): Array<[string, unknown]> => (o ? Object.keys(o).sort().map((k) => [k, o[k]]) : [])
  const devices = Object.keys(r.devices).sort().map((id) => [id, sorted(r.devices[id].a), sorted(r.devices[id].s), r.devices[id].u, JSON.stringify(sorted(r.devices[id].x))])
  const retired = r.retired ? Object.keys(r.retired).sort().map((f) => [f, sorted(r.retired![f].ids), sorted(r.retired![f].a), sorted(r.retired![f].s)]) : null
  const folded = r.folded ? [JSON.stringify(sorted(r.folded.x)), sorted(r.folded.t)] : null
  return JSON.stringify(folded ? [devices, sorted(r.tools), retired, JSON.stringify(sorted(r.x)), folded] : [devices, sorted(r.tools), retired, JSON.stringify(sorted(r.x))])
}

/** Whether two records say the same thing. */
export function sameRecord(a: InventoryRecord, b: InventoryRecord): boolean { return canonical(a) === canonical(b) }

// -- what you hold -------------------------------------------------------------

/** Every item's sum over the devices: added less spent. Below zero is a debt (THE HONOR SYSTEM above). */
export function totalsOf(r: InventoryRecord): Record<string, number> {
  const out: Record<string, number> = {}
  for (const d of [...Object.values(r.devices), ...foldsOf(r)]) {
    for (const [k, n] of Object.entries(d.a)) out[k] = (out[k] ?? 0) + n
    for (const [k, n] of Object.entries(d.s)) out[k] = (out[k] ?? 0) - n
  }
  return out
}

/** How many of an item you hold: never below 0, whatever the debt. */
export function heldOf(totals: Readonly<Record<string, number>>, item: string): number { return Math.max(0, totals[item] ?? 0) }

/** Whether any device ever added or spent the item. */
export function knowsItem(r: InventoryRecord, item: string): boolean {
  return [...Object.values(r.devices), ...foldsOf(r)].some((d) => (d.a[item] ?? 0) > 0 || (d.s[item] ?? 0) > 0)
}

/** Every block kind ever collected, on any device, and how many: what the game's own blueprints are granted by (gameBlueprint.ts). */
export function collectedKinds(r: InventoryRecord): Record<number, number> {
  const out: Record<number, number> = {}
  for (const d of [...Object.values(r.devices), ...foldsOf(r)]) for (const [k, n] of Object.entries(d.a)) if (BLOCK_KEY.test(k)) out[Number(k)] = (out[Number(k)] ?? 0) + n
  return out
}

/** What one change to the inventory did, as gains and spends by item, and a tool made. */
export interface InventoryDelta {
  add: Record<string, number>
  spend: Record<string, number>
  /** The Compiler made by hand (a preview's grant never counts). */
  compiler: boolean
  /** The swarm pod made from its recipe (a preview's grant never counts). Absent counts as not. */
  pod?: boolean
  /** Other tools made from their recipes, by name (a ship: `ship_<kind>`, lib/ships/shipDef.ts; the Voidsiren; a preview's grant never counts). Absent counts as none. */
  tools?: string[]
  /** Salvages made or fitted: their names with their dates (lib/salvage/salvage.ts). Absent counts as none. */
  salvage?: Record<string, number>
  /** What happened to ships: names with their dates (lib/ships/count.ts). Absent counts as none. */
  shipNames?: Record<string, number>
  /** A ship's WORK PAD blocks changed (lib/ships/workPad.ts PadLayout), by the ship's kind: the whole layout, stamped. Absent counts as none. */
  pads?: Record<string, PadLayout>
}

/** What changed from `prev` to `next`: the blocks and the charges up or down, and the Compiler made. */
export function deltaOf(prev: Inventory, next: Inventory): InventoryDelta {
  const out: InventoryDelta = { add: {}, spend: {}, compiler: next.compiler === 'made' && prev.compiler !== 'made' }
  if (next.pod === 'made' && prev.pod !== 'made') out.pod = true
  const tools = SHIP_KINDS.filter((k) => next.ships?.[k.id] === 'made' && prev.ships?.[k.id] !== 'made').map(shipToolName)
  if (next.voidsiren === 'made' && prev.voidsiren !== 'made') tools.push(VOIDSIREN)
  if (next.hammer === 'found' && prev.hammer !== 'found') tools.push(HAMMER)
  if (tools.length) out.tools = tools
  for (const [k, t] of Object.entries(next.salvage ?? {})) if (prev.salvage?.[k] === undefined) (out.salvage ??= {})[k] = t
  for (const [k, t] of Object.entries(next.shipNames ?? {})) if (prev.shipNames?.[k] === undefined) (out.shipNames ??= {})[k] = t
  for (const [k, l] of Object.entries(next.pads ?? {})) if (l !== prev.pads?.[k] && l.t > (prev.pads?.[k]?.t ?? -1)) (out.pads ??= {})[k] = l
  const note = (item: string, d: number): void => { if (d > 0) out.add[item] = d; else if (d < 0) out.spend[item] = -d }
  // Singularity cores: only your own; a preview's test cores (Inventory.testCores) are never counted.
  const held = (inv: Inventory, id: number): number => (id === CORE_BLOCK ? realCoresOf(inv) : inv.counts[id] ?? 0)
  for (const id of new Set([...Object.keys(prev.counts), ...Object.keys(next.counts)])) note(id, held(next, Number(id)) - held(prev, Number(id)))
  note(CHARGE, (next.charges ?? 0) - (prev.charges ?? 0))
  note(CHARGE_PLUS, (next.chargesPlus ?? 0) - (prev.chargesPlus ?? 0))
  // Missiles: only real ones; a preview's test missiles (Inventory.testMissiles) are never counted.
  note(MISSILE, (next.missiles ?? 0) - (prev.missiles ?? 0))
  // Rounds: only real ones; a preview's test rounds (Inventory.testRounds) are never counted.
  note(ROUNDS, (next.rounds ?? 0) - (prev.rounds ?? 0))
  note(AMMO_CAN, (next.ammoCans ?? 0) - (prev.ammoCans ?? 0))
  note(AURORA, (next.auroras ?? 0) - (prev.auroras ?? 0))
  note(MARKER, (next.markers ?? 0) - (prev.markers ?? 0))
  for (const [t, item] of Object.entries(MARKER_TIER_ITEMS)) note(item, (next.markerTiers?.[t] ?? 0) - (prev.markerTiers?.[t] ?? 0))
  // Beacon flares, one item per colour (lib/flare/flareItem.ts): a lighting never changes the count, a compile adds one.
  for (const b of new Set([...Object.keys(prev.flares ?? {}), ...Object.keys(next.flares ?? {})])) note(flareItem(Number(b)), (next.flares?.[Number(b)] ?? 0) - (prev.flares?.[Number(b)] ?? 0))
  return out
}

/** `inv` as if `delta` had not happened to it: its blocks and charges of both kinds, and this device's own entry with them. */
export function withoutDelta(inv: Inventory, delta: InventoryDelta): Inventory {
  const counts = { ...inv.counts }, own = inv.own ? { ...inv.own, a: { ...inv.own.a }, s: { ...inv.own.s } } : undefined
  let charges = inv.charges, plus = inv.chargesPlus
  const back = (item: string, n: number, entry: Record<string, number> | undefined, by: number): void => {
    if (entry) { const left = (entry[item] ?? 0) - n; if (left > 0) entry[item] = left; else delete entry[item] }
    if (item === CHARGE) { charges = Math.max(0, (charges ?? 0) + by * n); return }
    if (item === CHARGE_PLUS) { plus = Math.max(0, (plus ?? 0) + by * n); return }
    if (!BLOCK_KEY.test(item)) return
    const now = (counts[Number(item)] ?? 0) + by * n
    if (now > 0) counts[Number(item)] = now
    else delete counts[Number(item)]
  }
  // What was spent back first: a block mined and placed again leaves none to take out before.
  for (const [item, n] of Object.entries(delta.spend)) back(item, n, own?.s, 1)
  for (const [item, n] of Object.entries(delta.add)) back(item, n, own?.a, -1)
  return { ...inv, counts, ...(charges === undefined ? {} : { charges }), ...(plus === undefined ? {} : { chargesPlus: plus }), ...(own ? { own } : {}) }
}

export const emptyDelta = (d: InventoryDelta): boolean => !d.compiler && !d.pod && !d.tools?.length && !d.salvage && !d.shipNames && !d.pads && !Object.keys(d.add).length && !Object.keys(d.spend).length

/** Whether a few tools more still fit the record: a reader keeps the first MAX_ITEMS, so a writer stops short of that. */
export const roomForTools = (r: InventoryRecord): boolean => Object.keys(r.tools).length + 8 <= MAX_ITEMS

/** `delta` on device `id`'s entry, at `nowS`: only ever raising its numbers. The Compiler's date the earlier of `madeAt` and what was there. */
export function withDelta(r: InventoryRecord, id: string, delta: InventoryDelta, nowS: number, madeAt: number = nowS): InventoryRecord {
  const dev = r.devices[id] ?? emptyDevice()
  const a = { ...dev.a }
  const s = { ...dev.s }
  for (const [k, n] of Object.entries(delta.add)) if (isItem(k) && n > 0) a[k] = (a[k] ?? 0) + n
  for (const [k, n] of Object.entries(delta.spend)) if (isItem(k) && n > 0) s[k] = (s[k] ?? 0) + n
  let tools = delta.compiler ? { ...r.tools, [COMPILER]: Math.min(r.tools[COMPILER] ?? madeAt, madeAt) } : r.tools
  if (delta.pod) tools = { ...tools, [SWARM_POD]: Math.min(r.tools[SWARM_POD] ?? nowS, nowS) }
  for (const t of delta.tools ?? []) if (NAME_KEY.test(t)) tools = { ...tools, [t]: Math.min(r.tools[t] ?? nowS, nowS) }
  if (delta.salvage) {
    tools = { ...tools }
    for (const [k, t] of Object.entries(delta.salvage)) if (isSalvageName(k) && okTime(t)) tools[k] = Math.min(tools[k] ?? t, t)
  }
  if (delta.shipNames) {
    tools = { ...tools }
    for (const [k, t] of Object.entries(delta.shipNames)) if (NAME_KEY.test(k) && isShipName(k) && okTime(t)) tools[k] = Math.min(tools[k] ?? t, t)
  }
  // A ship's WORK PAD blocks: this device's own copy of the layout, the later of what it held and what changed.
  const x = delta.pads ? { ...dev.x, [PADS]: newerPads(padsOf(dev.x), delta.pads) } : dev.x
  const out = { ...r, devices: { ...r.devices, [id]: { ...dev, a, s, u: Math.max(dev.u, nowS), ...(x ? { x } : {}) } }, tools }
  return delta.pads ? onePadCopy(out) : out
}

/**
 * WORK PADS (lib/ships/workPad.ts; owner, RULED 2026-12-29: the blocks a pad holds stow with it, "kept with the
 * Brawler's own bag entry, so it syncs"). Each device keeps the layouts it last wrote in its own entry, under `pads`,
 * by the ship's kind, each stamped with when it changed. What you hold is the latest stamp of any device's (or any
 * folded device's): the device that changed it last wins, a layout at a time. An older client carries the field
 * through as any it does not know.
 *
 * Each layout is kept in ONE place (onePadCopy, review of 2026-12-29): the entry holding its latest stamp. A newer one
 * written drops that kind from every other device's `pads` (and the folded fields'), so stale copies never pile up
 * device by device toward MAX_RECORD_CHARS. With at most PAD_MAX_BLOCKS blocks a pad (lib/ships/workPad.ts), one
 * full layout is a few thousand characters.
 *
 * Known limit (review of 2026-12-29, minor 6): a layout is the latest writer's whole, while the block counts that
 * paid for it add up. Edits to one pad on two devices before they sync keep only the later device's layout: blocks
 * the other placed are gone (their cost spent), and a block both mined is counted twice. A pad is a work bench, used
 * on one device at a time; merging layouts cell by cell would need a stamp per cell.
 */
export const PADS = 'pads'

/** The layouts in a device's (or the folded devices') fields, as read: only well formed ones. */
export function padsOf(x: Extra | undefined): Record<string, PadLayout> {
  const o = x?.[PADS]
  const out: Record<string, PadLayout> = {}
  if (!o || typeof o !== 'object') return out
  for (const [k, l] of Object.entries(o as Record<string, unknown>)) {
    if (!NAME_KEY.test(k)) continue
    const v = validLayout(l)
    if (v) out[k] = v
  }
  return out
}

/** Two sets of layouts as one: per kind, the later stamp. */
export function newerPads(a: Record<string, PadLayout>, b: Record<string, PadLayout>): Record<string, PadLayout> {
  const out = { ...a }
  for (const [k, l] of Object.entries(b)) if (!out[k] || l.t > out[k].t) out[k] = l
  return out
}

/**
 * The record with each kind's layout kept in one place only: the device entry with its latest stamp (at the same stamp,
 * the first device id in order), or the folded fields when theirs is later than every device's. Every other copy of
 * that kind is dropped, and a `pads` left empty goes. Unchanged entries are the same objects.
 */
export function onePadCopy(r: InventoryRecord): InventoryRecord {
  const ids = Object.keys(r.devices).sort()
  const best: Record<string, { at: string | null; t: number }> = {}
  for (const id of ids) for (const [k, l] of Object.entries(padsOf(r.devices[id].x))) if (!best[k] || l.t > best[k].t) best[k] = { at: id, t: l.t }
  for (const [k, l] of Object.entries(padsOf(r.folded?.x))) if (!best[k] || l.t > best[k].t) best[k] = { at: null, t: l.t }
  /** `x` with only the layouts kept at `at`, or the same `x` when nothing changes. */
  const trimmed = (x: Extra | undefined, at: string | null): Extra | undefined => {
    const raw = x?.[PADS]
    if (!x || raw === undefined) return x
    const keep: Record<string, PadLayout> = {}
    for (const [k, l] of Object.entries(padsOf(x))) if (best[k]?.at === at) keep[k] = l
    const before = raw && typeof raw === 'object' ? Object.keys(raw) : []
    if (before.length === Object.keys(keep).length && before.every((k) => k in keep)) return x
    const out = { ...x }
    if (Object.keys(keep).length) out[PADS] = keep
    else delete out[PADS]
    return out
  }
  let devices = r.devices
  for (const id of ids) {
    const d = r.devices[id]
    const x = trimmed(d.x, id)
    if (x === d.x) continue
    if (devices === r.devices) devices = { ...r.devices }
    const nd: DeviceInventory = { a: d.a, s: d.s, u: d.u }
    if (x && Object.keys(x).length) nd.x = x
    devices[id] = nd
  }
  let folded = r.folded
  if (folded) {
    const x = trimmed(folded.x, null)
    if (x !== folded.x) {
      const t = { ...folded.t }
      if (!x || x[PADS] === undefined) delete t[PADS]
      folded = x && Object.keys(x).length ? { x, t } : undefined
    }
  }
  if (devices === r.devices && folded === r.folded) return r
  const out: InventoryRecord = { ...r, devices }
  if (folded) out.folded = folded
  else delete out.folded
  return out
}

/** The layouts you hold: per kind, the latest any device wrote. */
export function padsHeld(r: InventoryRecord): Record<string, PadLayout> {
  let out: Record<string, PadLayout> = {}
  for (const d of Object.values(r.devices)) out = newerPads(out, padsOf(d.x))
  return newerPads(out, padsOf(r.folded?.x))
}

/** What a device held before it ever synced, as its first gains (the Compiler, made by hand, with it). */
export function deltaFromInventory(inv: Inventory): InventoryDelta {
  return deltaOf({ counts: {}, hotbar: [], slot: 0 }, inv)
}

/**
 * The inventory as the record says: each block kind's count and the charges
 * from the totals (0 shown for a debt), the Compiler yours once any device
 * made it (joining the bar in slot 1 the first time, terrainDb.ts withCompiler). The hotbar and the chosen slot stay this device's own: a kind newly
 * held takes the first empty slot (as carrying one does), and one gone keeps
 * its slot (as placing the last one does). The same inventory back when
 * nothing changes.
 */
export function inventoryFrom(inv: Inventory, r: InventoryRecord): Inventory {
  const totals = totalsOf(r)
  const counts: Record<number, number> = {}
  for (const k of Object.keys(totals)) {
    if (!BLOCK_KEY.test(k) || Number(k) >= 255) continue
    const n = heldOf(totals, k)
    if (n > 0) counts[Number(k)] = n
  }
  // A preview's test cores ride on top of your own, as this device holds them (never in the record).
  const testCores = testCoresOf(inv)
  if (testCores > 0) counts[CORE_BLOCK] = (counts[CORE_BLOCK] ?? 0) + testCores
  let hotbar = inv.hotbar
  for (const id of Object.keys(counts).map(Number).sort((x, y) => x - y)) {
    // Only a kind newly held: one taken off the bar by hand stays off (the hotbar is this device's own).
    if ((inv.counts[id] ?? 0) > 0 || hotbar.includes(id)) continue
    // The first slot holding nothing: a typed slot (a shard, an item: lib/terrain/hotbarSlots.ts) is not free.
    const free = freeSlot({ hotbar, held: inv.held })
    if (free < 0 || free >= HOTBAR_SLOTS) continue
    hotbar = [...hotbar]
    hotbar[free] = id
  }
  const sameCounts = Object.keys(counts).length === Object.keys(inv.counts).length && Object.entries(counts).every(([k, n]) => inv.counts[Number(k)] === n)
  let out: Inventory = sameCounts && hotbar === inv.hotbar ? inv : { ...inv, counts: sameCounts ? inv.counts : counts, hotbar }
  // The Hammer once any device found it, before the Compiler, which then takes its slot (terrainDb.ts withHammer, withCompiler).
  if (r.tools[HAMMER] !== undefined && out.hammer !== 'found') out = withHammer(out)
  if (r.tools[COMPILER] !== undefined && out.compiler !== 'made') out = withCompiler(out, 'made')
  // The charges once any device had any, or this one shows them: on the bar the first time, then only the count (terrainDb.ts withCharges).
  if (out.charges !== undefined || knowsItem(r, CHARGE)) out = withCharges(out, heldOf(totals, CHARGE))
  if (out.chargesPlus !== undefined || knowsItem(r, CHARGE_PLUS)) out = withChargesPlus(out, heldOf(totals, CHARGE_PLUS))
  // The swarm pod once any device made it (joining the bar the first time, terrainDb.ts withPod), and its missiles.
  if (r.tools[SWARM_POD] !== undefined && out.pod !== 'made') out = withPod(out, 'made')
  if (out.missiles !== undefined || knowsItem(r, MISSILE)) out = withMissiles(out, heldOf(totals, MISSILE))
  // A ship once any device made it (joining the bar the first time, terrainDb.ts withShip). An older client carries it through.
  for (const k of SHIP_KINDS) if (r.tools[shipToolName(k)] !== undefined && out.ships?.[k.id] !== 'made') out = withShip(out, k, 'made')
  // The gatling's rounds as the totals say, once any device had any (after the ships: a ship read from the record brings none of its own).
  if (out.rounds !== undefined || knowsItem(r, ROUNDS)) out = withRounds(out, heldOf(totals, ROUNDS))
  // Ammo Cans, once any device had any: the count as the totals say.
  if (out.ammoCans !== undefined || knowsItem(r, AMMO_CAN)) out = withAmmoCans(out, heldOf(totals, AMMO_CAN))
  // How many of them, by what happened to each, on any device (lib/ships/count.ts).
  const shipNames = shipNamesOf(r.tools)
  if (shipNames && (!out.shipNames || Object.keys(shipNames).length !== Object.keys(out.shipNames).length || Object.entries(shipNames).some(([k, t]) => out.shipNames![k] !== t))) out = { ...out, shipNames }
  // The Voidsiren once any device made it (joining the bar the first time, terrainDb.ts withOwnVoidsiren).
  if (r.tools[VOIDSIREN] !== undefined) out = withOwnVoidsiren(out)
  // Auroras, once any device compiled one: the count as the totals say (on the bar the first time, terrainDb.ts withAuroras).
  if (out.auroras !== undefined || knowsItem(r, AURORA)) out = withAuroras(out, heldOf(totals, AURORA))
  // Region Markers the same (terrainDb.ts withMarkers: off the bar while the Marker is off, the count kept).
  if (out.markers !== undefined || knowsItem(r, MARKER)) out = withMarkers(out, heldOf(totals, MARKER))
  for (const [t, item] of Object.entries(MARKER_TIER_ITEMS)) if (out.markerTiers?.[t] !== undefined || knowsItem(r, item)) out = withMarkerTier(out, Number(t), heldOf(totals, item))
  // Salvages made and fitted, on any device (lib/salvage/salvage.ts).
  const salvage = salvageOf(r.tools)
  if (salvage && (!out.salvage || Object.keys(salvage).length !== Object.keys(out.salvage).length || Object.entries(salvage).some(([k, t]) => out.salvage![k] !== t))) out = { ...out, salvage }
  // A ship's WORK PAD blocks, as the latest any device wrote (PADS above).
  const pads = padsHeld(r)
  const padKinds = new Set([...Object.keys(pads), ...Object.keys(out.pads ?? {})])
  if ([...padKinds].some((k) => pads[k] && (out.pads?.[k]?.t ?? -1) < pads[k].t)) out = { ...out, pads: newerPads(out.pads ?? {}, pads) }
  // Beacon flares, by colour, as the totals say.
  const flares: Record<number, number> = {}
  for (const k of Object.keys(totals)) {
    const b = flareItemBlock(k)
    const n = b === null ? 0 : heldOf(totals, k)
    if (b !== null && n > 0) flares[b] = n
  }
  const had = out.flares ?? {}
  const same = Object.keys(flares).length === Object.keys(had).length && Object.entries(flares).every(([k, n]) => had[Number(k)] === n)
  if (!same) {
    const { flares: _old, ...rest } = out
    void _old
    out = Object.keys(flares).length ? { ...rest, flares } : rest
  }
  return out
}

/**
 * After a change made here: the items it touched shown as the totals say
 * (a gain while in debt pays the debt and shows 0), everything else as it is.
 * The same inventory back when the totals agree.
 */
export function heldAfter(next: Inventory, r: InventoryRecord, delta: InventoryDelta): Inventory {
  const totals = totalsOf(r)
  let out = next
  for (const k of new Set([...Object.keys(delta.add), ...Object.keys(delta.spend)])) {
    if (k === CHARGE) {
      if (out.charges !== undefined && out.charges !== heldOf(totals, CHARGE)) out = withCharges(out, heldOf(totals, CHARGE))
      continue
    }
    if (k === CHARGE_PLUS) {
      if (out.chargesPlus !== undefined) out = withChargesPlus(out, heldOf(totals, CHARGE_PLUS))
      continue
    }
    if (k === MISSILE) {
      out = withMissiles(out, heldOf(totals, MISSILE))
      continue
    }
    if (k === AURORA) {
      out = withAuroras(out, heldOf(totals, AURORA))
      continue
    }
    if (k === MARKER) {
      out = withMarkers(out, heldOf(totals, MARKER))
      continue
    }
    if (MARKER_TIER_OF[k] !== undefined) {
      out = withMarkerTier(out, MARKER_TIER_OF[k], heldOf(totals, k))
      continue
    }
    // The gatling's rounds and the Ammo Cans: named items, never a block's count.
    if (k === ROUNDS) {
      if (out.rounds !== undefined) out = withRounds(out, heldOf(totals, ROUNDS))
      continue
    }
    if (k === AMMO_CAN) {
      out = withAmmoCans(out, heldOf(totals, AMMO_CAN))
      continue
    }
    const fb = flareItemBlock(k)
    if (fb !== null) {
      const n = heldOf(totals, k)
      if ((out.flares?.[fb] ?? 0) === n) continue
      const flares = { ...out.flares }
      if (n > 0) flares[fb] = n
      else delete flares[fb]
      out = { ...out, flares }
      continue
    }
    const id = Number(k)
    // Singularity cores: your own as the totals say, a preview's test cores on top (never in the record).
    const n = heldOf(totals, k) + (id === CORE_BLOCK ? testCoresOf(out) : 0)
    if ((out.counts[id] ?? 0) === n) continue
    const counts = { ...out.counts }
    if (n > 0) counts[id] = n
    else delete counts[id]
    out = { ...out, counts }
  }
  return out
}

// -- the event -----------------------------------------------------------------

/** Items with Salvage's counters after the rest: an older client keeps the first MAX_ITEMS it reads, so what you carry comes first. */
function countersLast(a: Record<string, number>): Record<string, number> {
  const last = Object.entries(a).filter(([k]) => isSalvageCounter(k))
  return last.length ? Object.fromEntries([...Object.entries(a).filter(([k]) => !isSalvageCounter(k)), ...last]) : a
}

/** The record's text before sealing: its JSON, deflated, base64. */
export function encodeRecord(r: InventoryRecord): string {
  // Carried fields first, so this version's own always win.
  const devices = Object.fromEntries(Object.keys(r.devices).sort().map((id) => {
    const { x, ...d } = r.devices[id]
    return [id, { ...x, ...d, a: countersLast(d.a) }]
  }))
  const retired = r.retired && Object.fromEntries(Object.entries(r.retired).map(([id, f]) => [id, { ...f, a: countersLast(f.a) }]))
  return toBase64(deflateSync(strToU8(JSON.stringify({ ...r.x, v: 1, devices, tools: r.tools, ...(retired ? { retired } : {}), ...(r.folded ? { folded: r.folded } : {}) })), { level: 9 }))
}

/** The record's text, read back. Throws when it is not an inventory record at all. */
export function decodeRecord(text: string): InventoryRecord {
  const raw = JSON.parse(strFromU8(inflateSync(fromBase64(text)))) as { v?: unknown }
  if (raw.v !== 1) throw new Error('not an inventory record this client reads')
  return validRecord(raw)
}

export class InventoryTooLarge extends Error {
  constructor() { super('Your inventory is too large to save to the relay.') }
}

/**
 * The record's text to write, and the record it says: past RETIRE_AT, the
 * idlest devices folded first into `folder`'s entry (the device writing).
 * Folded devices' kept fields give way before a save fails (largest first). Throws only when even then it is past
 * MAX_RECORD_CHARS.
 */
export function planRecord(r: InventoryRecord, folder = '', nowS = Math.floor(Date.now() / 1000)): { text: string; rec: InventoryRecord } {
  let rec = onePadCopy(r)
  let text = encodeRecord(rec)
  if (text.length > RETIRE_AT) { rec = foldIdle(rec, folder, nowS); text = encodeRecord(rec) }
  // A save never fails because of something this version does not even read: the folded devices' kept fields give
  // way, the largest first, until the record fits (FOLDED FIELDS).
  if (text.length > MAX_RECORD_CHARS && rec.folded) {
    const size = (name: string): number => JSON.stringify(rec.folded!.x[name]).length
    const names = Object.keys(rec.folded.x).sort((p, q) => size(q) - size(p) || (p < q ? -1 : 1))
    for (const name of names) {
      const x = { ...rec.folded!.x }
      const t = { ...rec.folded!.t }
      delete x[name]
      delete t[name]
      const rest = { ...rec }
      delete rest.folded
      rec = Object.keys(x).length ? { ...rest, folded: { x, t } } : rest
      text = encodeRecord(rec)
      if (text.length <= MAX_RECORD_CHARS) break
    }
  }
  if (text.length > MAX_RECORD_CHARS) throw new InventoryTooLarge()
  return { text, rec }
}

/** The record's event, unsigned. Only the `d`: nothing else about it is public. */
export function recordTemplate(content: string, createdAt: number): EventTemplate {
  return { kind: INVENTORY_KIND, created_at: createdAt, tags: [['d', INVENTORY_D]], content }
}

/** The newest record event of this author's (a replaceable event: the newest, ties to the lowest id), or null. */
export function newestRecord(events: readonly NostrEvent[], me: string): NostrEvent | null {
  let out: NostrEvent | null = null
  for (const ev of events) {
    if (ev.pubkey !== me || ev.kind !== INVENTORY_KIND) continue
    if (ev.tags.find((t) => t[0] === 'd')?.[1] !== INVENTORY_D) continue
    if (!out || ev.created_at > out.created_at || (ev.created_at === out.created_at && ev.id < out.id)) out = ev
  }
  return out
}
