/**
 * terrainDb.ts - what TERRAIN mode keeps on the device, in IndexedDB, per identity.
 *
 * All local data per npub, in IndexedDB, and a switch never deletes (arkinox,
 * 2026-11-19). One database, four stores, every row carrying its owner (the
 * identity's pubkey) and indexed by it, so one identity's rows are read in
 * one request and another identity's are never touched:
 *
 * - ops: the op log, one row per mine or place, in order, not yet folded
 *   into a layer. Applied over the generated ground and the layer, it is what
 *   you see; it survives a reload.
 * - layers: per chunk, the changes folded so far (layer.ts: the diff from the
 *   generated ground, or the whole chunk when smaller). Folding happens when a
 *   chunk's log reaches FOLD_AT and when TERRAIN closes, in one transaction
 *   with the removal of the ops it folded, so nothing is ever lost between.
 * - surveyed: the chunks this identity has surveyed, each with the ground
 *   revision it was first surveyed at and when (DECK-0009 §3.10, §7.5: a
 *   chunk keeps its first survey's revision). A row written before revision
 *   3 names none, and is revision 2; a row naming any other value is
 *   unknown (lib/terrain/groundRevision.ts storedRevision): not drawn, not
 *   written. The ground itself is never stored: everyone computes it again.
 *   A chunk this identity DEVELOPED (DECK-0009 §3.10a, open ground) is never
 *   a surveyed row: builds from before develops existed read every surveyed
 *   row's unknown revision as 2, and would draw rock under the plot and
 *   could publish it again as a survey (cyberspace #130's Note). Develops
 *   are kept in the meta store instead, one row each under
 *   `<owner>|develop|<chunk>`, a key no earlier build reads.
 * - meta: the inventory (counts by block id, the hotbar, the chosen slot, the
 *   Quarry Charges), and the Quarry Charge's
 *   drops still floating, one row each (`<owner>|drop|...`: carrying a few
 *   writes only theirs; never published), and the charges still burning,
 *   `<owner>|charges` (never published), so a reload or another tab finds a
 *   fuse where it was and its blast happens exactly once. The hotbar's typed slots (a
 *   shard, an item, a seed, a blueprint: lib/terrain/hotbarSlots.ts) have a
 *   row of their own, `<owner>|slots`, a key no earlier build reads; the
 *   inventory row keeps its old shape, `hotbar` a list of numbers, so an
 *   earlier build still reads its own bar.
 *
 * Nothing here is published. The same promise wrapper as the rest of the app
 * (lib/idb.ts); nothing here knows about zustand.
 */

import { salvageOf } from '../salvage/salvage'
import { shipNamesOf, shipsOf, withBuild } from '../ships/count'
import { openDatabase, putMany, request } from '../idb'
import { isLayer, type Layer } from './layer'
import type { StepRow } from './chunkStore'
import { OPEN_GROUND, storedRevision, type BaseGround } from './groundRevision'
import { joinDrops, tidyDrops, type Drop, type DropJoin, type KeptCharge } from './quarry'
import { flareBlockOfSlot, isFlareSlot, tidyFlares } from '../flare/flareItem'
import { flaresHeld } from '../flare/flareGrant'
import { aurorasGranted } from '../aurora/auroraGrant'
import { markerOn, markersGranted } from '../marker/markerFlag'
import { previewHost } from '../blueprint/devGrant'
import { CORE_BLOCK } from '../gravityWell/wellRules'
import { shipOpen } from '../ships/released'
import { SHIP_KINDS, isShipItem, shipByItem, shipKind, type ShipKind } from '../ships/shipDef'
import { validLayout, type PadLayout } from '../ships/workPad'
import { VOIDSIREN_ID, isVoidsiren, withoutVoidsiren, type Covered } from '../voidsiren/item'
import { attachHeld, freeSlot, slotForShip, heldFromNewer, heldRow, keptTools, shiftWithHeld, slotEmpty, tidyHeld, type HeldEntry } from './hotbarSlots'

export const TERRAIN_DB = 'onosendai:terrain'
export const DB_VERSION = 1
export const OPS = 'ops'
export const LAYERS = 'layers'
export const SURVEYED = 'surveyed'
export const META = 'meta'
const BY_OWNER = 'byOwner'
/** Ops by identity and chunk, so a visit reads only the log of its own 27 chunks. */
const BY_OWNER_CHUNK = 'byOwnerChunk'

/** A chunk's log is folded into its layer once it holds this many changes (decision D12's 200). */
export const FOLD_AT = 200

/** How long opening may take before TERRAIN keeps everything in memory for the session. */
export const OPEN_TIMEOUT_MS = 8000

/** One mine or place. `id` is what the cell holds after it: 0 for a mine. */
export interface OpRow {
  rowKey: string
  owner: string
  chunk: string
  seq: number
  cell: number
  id: number
  t: number
}

export interface LayerRow {
  rowKey: string
  owner: string
  chunk: string
  layer: Layer
  t: number
}

export interface SurveyedRow {
  rowKey: string
  owner: string
  chunk: string
  t: number
  /** The ground revision it was first surveyed at; absent on rows from before revision 3, which are revision 2 (surveyedOf). */
  revision?: number
  /** When it was first surveyed, Unix seconds; absent on older rows (surveyedOf reads `t`). */
  surveyed?: number
}

/** A chunk's claim and its first date, as kept (an old row: revision 2, its `t`): a revision of the ground, or open ground (0) for a develop (§3.10a). */
export interface ChunkSurvey {
  revision: BaseGround
  surveyed: number
}

/** A surveyed row as this client reads it, or null when it names a revision this client does not know (storedRevision): not drawn, not written. */
export function surveyedOf(r: Pick<SurveyedRow, 't' | 'revision' | 'surveyed'>): ChunkSurvey | null {
  const s = r.surveyed
  const t = typeof r.t === 'number' && Number.isFinite(r.t) ? Math.max(0, Math.floor(r.t / 1000)) : 0
  const revision = storedRevision(r.revision)
  return revision === null ? null : { revision, surveyed: typeof s === 'number' && Number.isInteger(s) && s >= 0 ? s : t }
}

/** A develop as kept in the meta store (§3.10a): when it was made, Unix seconds, and when written, ms. */
export interface DevelopRow {
  surveyed: number
  t: number
}

const developPrefix = (owner: string): string => `${owner}|develop|`
/** Where a chunk's develop is kept: the meta store, never the surveyed store earlier builds read. */
export const developKey = (owner: string, chunk: string): string => `${developPrefix(owner)}${chunk}`

/** A develop row as read back, or null when it is not one. */
function developOf(v: unknown): DevelopRow | null {
  const r = v as Partial<DevelopRow> | null
  if (!r || typeof r !== 'object' || typeof r.surveyed !== 'number' || !Number.isInteger(r.surveyed) || r.surveyed < 0) return null
  return { surveyed: r.surveyed, t: typeof r.t === 'number' ? r.t : 0 }
}

/** A chunk's claim from its two rows (a develop goes before a survey, as readOwner reads them), or null for none this build knows. */
export function claimOf(surveyed: unknown, develop: unknown): ChunkSurvey | null {
  const d = developOf(develop)
  return d ? { revision: OPEN_GROUND, surveyed: d.surveyed } : surveyed ? surveyedOf(surveyed as SurveyedRow) : null
}

/**
 * What a builder carries, kept on this device: counts by block id, the nine
 * hotbar slots (a block id, COMPILER_ID, QUARRY_ID, or 0), and the chosen slot.
 * `compiler`: 'made' when this identity made the Compiler from its recipe,
 * 'granted' when a preview build handed it one to test with
 * (lib/blueprint/devGrant.ts; production never does). When it is first
 * made it joins the bar in slot 1, and the block slots shift one along (owner,
 * 2026-11-27): the ninth block slot is pushed off the bar (its blocks stay in
 * the bag). From then on its slot is a slot like any other (owner, 2026-12-05:
 * "we should be able to put anything in hotbar slot 1 and 2"): it can be moved,
 * emptied or filled with something else, and the Compiler stays yours, off the
 * bar, until it is equipped again from the bag.
 * `charges`: how many Quarry Charges it holds, once it has compiled any
 * (DECK-0010 §8.6, owner 2026-11-27): no cap, 7 a compile, 1 a placing. They
 * join the bar the slot after the Compiler on the first compile, shown at 0
 * when none are left, and then move, leave and come back as the Compiler does.
 */
export interface Inventory {
  counts: Record<number, number>
  hotbar: number[]
  slot: number
  compiler?: 'made' | 'granted'
  /**
   * The Hammer (owner, 2026-12-26): 'found' once it fell out of a block taken and was picked up (lib/hammer/hammerFind.ts).
   * Kept for good, synced as `hammer`, but the Compiler replaces it: while the Compiler is yours the Hammer is off the
   * bar and out of the bag (ownsHammer), and a Compiler made takes the Hammer's slot (withCompiler).
   */
  hammer?: 'found'
  charges?: number
  /** Quarry Charge+, once any was compiled: a count like the charges', with a slot of its own (withChargesPlus). */
  chargesPlus?: number
  /**
   * This device's own entry in the synced inventory (store/inventorySync.ts):
   * its id for this identity and what it added and spent, kept beside the
   * counts it produced. It is the mark that what this bag holds is already
   * counted in the record: losing the sync record never counts it again
   * under a new device id (review of #972); the entry comes back under its
   * own id instead.
   */
  own?: OwnEntry
  /**
   * The typed slots (lib/terrain/hotbarSlots.ts): per slot, what it points at
   * when it is not a block or a tool, or null. Only where `hotbar` has 0.
   * Kept under its own key (`<owner>|slots`), never in the inventory row.
   */
  held?: Array<HeldEntry | null>
  /** In memory only: what the slot a lent Voidsiren stands in held (lib/voidsiren/item.ts). Never kept (inventoryRows). */
  covered?: Covered
  /** The Voidsiren (lib/voidsiren/item.ts): 'made' when this identity compiled its blueprint. Never spent; how many are yours is worked out as for ships (voidsirensHeld); one lent for a visit is never written here. */
  voidsiren?: 'made'
  /**
   * Beacon flares held, by the block that colours each (lib/flare/flareItem.ts): synced as `flare_<id>`, one a
   * compile, never spent by a lighting. Absent until the first one.
   */
  flares?: Record<number, number>
  /**
   * The swarm pod (owner, 2026-12-14; DESIGN-2026-12-16 §1.1): 'made' when this identity compiled it, 'granted' when a
   * preview build handed it one to test with (lib/swarm/swarmGrant.ts; production never does, and only 'made' is
   * synced). Built once, never spent. On the bar as POD_ID: an older build reads that slot as 0 and leaves the pod in
   * the bag (hotbarSlots.ts keptTools).
   */
  pod?: 'made' | 'granted'
  /** Missiles held, once any were compiled: 10 a compile, 1 a launch, no cap. Shown on the pod's slot. Synced as `missile`. */
  missiles?: number
  /**
   * A ship's gatling rounds (shipDef.ts ShipKind rounds; owner, 2026-12-28: "let's start with 9999 bullets"): a new ship
   * of a kind with a gatling comes with its rounds, in the same step as the ship; one a shot. Synced as `gatling_round`.
   */
  rounds?: number
  /** Rounds a preview build gave with its granted ships, spent before real ones: never synced, never read on production. */
  testRounds?: number
  /**
   * Ammo Cans held (lib/ships/ammoCan.ts), once any was compiled: a count like the missiles, no slot of its own, one opened
   * into rounds when the rounds run out (openedCan). Synced as `ammo_can`.
   */
  ammoCans?: number
  /**
   * Auroras held (DECK-0010 §8.7, §8.8): one a compile, never spent by placing. A placed Aurora is out in a room's
   * sky and back in the bag when picked up, so its slot shows one fewer while it stands (store/useAuroras.ts
   * aurorasFree). Synced as `aurora`. On the bar as AURORA_ID: an older build reads that slot as 0.
   */
  auroras?: number
  /**
   * Region Markers held (DECK-0010 §8.19): one a compile, never spent by placing. A placed Marker stands in its room and
   * is back in the bag when picked up, so its slot shows one fewer while it stands (store/useMarkers.ts markersFree).
   * Synced as `marker`. On the bar as MARKER_ID, only while the Marker is on (lib/marker/markerFlag.ts): off, the
   * count is kept and carried, and the slot is not shown. These are the Grid's (the recipe of three Voidpearl).
   */
  markers?: number
  /**
   * Region Markers of the other sizes held, by tier ("5", "8", "16", "20", "24", "30"; lib/marker/markerRecipe.ts: one more
   * Voidpearl each rank, owner 2026-12-31), as `markers` is for the Grid: one a compile, never spent by placing. Synced as
   * `marker_<tier>`. All of them share the one slot, MARKER_ID; the placing card picks the size (hud/MarkerChip.tsx).
   */
  markerTiers?: Record<string, number>
  /**
   * Salvages made and fitted, by their names in the synced record, each with its date (lib/salvage/salvage.ts): what is
   * on which tool is worked out from them (salvageState). Absent until the first one.
   */
  salvage?: Record<string, number>
  /**
   * Test missiles a preview build gave (lib/swarm/swarmGrant.ts), spent before real ones: never synced, and never read
   * on the production host (tidyInventory drops them there).
   */
  testMissiles?: number
  /**
   * How many of the Singularity cores in `counts` a preview build gave to test gravity wells with (withCoreGrant):
   * never synced (lib/inventoryRecord.ts counts only the rest), spent on wells before real ones, and never read on the
   * production host (tidyInventory takes them out of the counts there).
   */
  testCores?: number
  /**
   * The ships you own, by kind (lib/ships/shipDef.ts): 'made' when this identity compiled its blueprint, 'granted' when
   * a preview build handed it one to fly (lib/ships/shipGrant.ts; production never does, and only 'made' is synced, as
   * `ship_<kind>`). Built once, never spent. On the bar as the kind's itemId: an older build reads that slot as 0.
   */
  ships?: Record<string, 'made' | 'granted'>
  /**
   * Ships made whose kind is not open on this page (lib/ships/released.ts): kept, and that is all. Nothing owns, shows,
   * counts or flies one. The day its kind opens it joins `ships` and the bar as one made that moment (shipsOpened).
   */
  shipsShut?: Record<string, 'made'>
  /** What happened to your ships, by their names in the synced record, each with its date: how many you have is worked out from them (lib/ships/count.ts, shipsHeld). */
  shipNames?: Record<string, number>
  /**
   * The blocks each ship's WORK PAD holds, by the ship's kind (lib/ships/workPad.ts PadLayout; owner, RULED
   * 2026-12-29: "blocks the pad holds itself", stowed with it): its own, never in the chunks, never published. Kept
   * with the ship in your bag and synced (lib/inventoryRecord.ts PADS), the latest change on any device winning.
   */
  pads?: Record<string, PadLayout>
}

/** A device's entry in the synced inventory, as the TERRAIN row keeps it (lib/inventoryRecord.ts DeviceInventory). */
export interface OwnEntry {
  d: string
  a: Record<string, number>
  s: Record<string, number>
  u: number
  /** The last prizes given into it (inventorySync.ts InventoryLocal `given`): they come back with what they gave, or not at all. */
  given?: string[]
}

const OWN_ITEM = /^(?:[1-9]\d?|1\d\d|2[0-4]\d|25[0-5]|[a-z][a-z0-9_]{0,31})$/

/** A kept entry as read, or undefined when it is not one. */
export function tidyOwn(v: unknown): OwnEntry | undefined {
  const o = v as Partial<OwnEntry> | null
  if (!o || typeof o !== 'object' || typeof o.d !== 'string' || !/^[0-9a-f]{16}$/.test(o.d)) return undefined
  const counts = (x: unknown): Record<string, number> => {
    const out: Record<string, number> = {}
    if (x && typeof x === 'object') for (const [k, n] of Object.entries(x as Record<string, unknown>)) if (OWN_ITEM.test(k) && Number.isSafeInteger(n) && (n as number) > 0) out[k] = n as number
    return out
  }
  return { d: o.d, a: counts(o.a), s: counts(o.s), u: Number.isInteger(o.u) && (o.u as number) > 0 ? o.u as number : 0, ...(Array.isArray(o.given) ? { given: o.given.filter((k) => typeof k === 'string') } : {}) }
}

export const HOTBAR_SLOTS = 9
/** The Compiler's place in the hotbar: never a block id (those are 1 to 255). */
export const COMPILER_ID = 1000
/** The Quarry Charges' place in the hotbar: never a block id either. */
export const QUARRY_ID = 1001
/** Quarry Charge+'s place in the hotbar: a slot of its own beside the charges'. */
export const QUARRY_PLUS_ID = 1004
/** The swarm pod's place in the hotbar (DESIGN-2026-12-16 §1.1): after the Compiler's and the charges'. */
export const POD_ID = 1002
/** The Aurora's place in the hotbar (DECK-0010 §8.8): never a block id. */
export const AURORA_ID = 1003
/** The Hammer's place in the hotbar: never a block id. */
export const HAMMER_ID = 1005
/** The Region Marker's place in the hotbar (DECK-0010 §8.19): never a block id. */
export const MARKER_ID = 1006

/**
 * `n` more blocks of kind `id` carried: a kind newly carried takes the first
 * empty slot, so it is ready to place, and with an empty slot chosen it is
 * chosen instead. Everything else the inventory holds stays. Unchanged for an
 * id that is not a block kind (1 to 254) or no blocks.
 */
export function carriedInto(inv: Inventory, id: number, n = 1): Inventory {
  if (!(id > 0 && id < 255) || !(n > 0)) return inv
  const counts = { ...inv.counts, [id]: (inv.counts[id] ?? 0) + n }
  let hotbar = inv.hotbar
  // The first slot holding nothing: a typed slot (a shard, an item: hotbarSlots.ts) is not free.
  if (!hotbar.includes(id)) {
    const free = freeSlot(inv)
    if (free >= 0) { hotbar = [...hotbar]; hotbar[free] = id }
  }
  const slot = slotEmpty(inv, inv.slot) && hotbar.includes(id) ? hotbar.indexOf(id) : inv.slot
  return { ...inv, counts, hotbar, slot }
}

/** Whether a hotbar entry is the Compiler. */
export const isCompiler = (id: number): boolean => id === COMPILER_ID
/** Whether a hotbar entry is the Hammer. */
export const isHammer = (id: number): boolean => id === HAMMER_ID
/** Whether the Hammer is yours to use: found, and no Compiler, which replaces it (owner, 2026-12-26). */
export const ownsHammer = (inv: Pick<Inventory, 'hammer' | 'compiler'>): boolean => inv.hammer === 'found' && inv.compiler !== 'made' && inv.compiler !== 'granted'
/** Whether a hotbar entry is a striking tool: the Hammer or the Compiler (they loosen placed blocks and smash). */
export const isStrikingTool = (id: number): boolean => id === HAMMER_ID || id === COMPILER_ID
/** Whether a hotbar entry is a charge: the Quarry Charges, or Quarry Charge+. */
export const isQuarry = (id: number): boolean => id === QUARRY_ID || id === QUARRY_PLUS_ID
/** How many of the charge `id` (isQuarry) are left. */
export const chargesOf = (inv: Pick<Inventory, 'charges' | 'chargesPlus'>, id: number): number => (id === QUARRY_PLUS_ID ? inv.chargesPlus : inv.charges) ?? 0

/** Whether a hotbar entry is the swarm pod. */
export const isPod = (id: number): boolean => id === POD_ID
/** Whether a hotbar entry is a ship (lib/ships/shipDef.ts). */
export const isShip = (id: number): boolean => isShipItem(id)
/** Whether an inventory owns the ship `kind`: made, one of them at least still yours, where its kind is open (lib/ships/released.ts), or granted on a preview build. */
export const ownsShip = (inv: Pick<Inventory, 'ships' | 'shipNames'>, kind: string): boolean => (shipsHeld(inv, kind) > 0 && shipOpen(kind)) || (inv.ships?.[kind] === 'granted' && previewHost())
/**
 * How many ships of `kind` are yours: 0 for one only granted (it is lent), and one for a made one no name of which is
 * known here yet (another version's row, before the record is read).
 */
export function shipsHeld(inv: Pick<Inventory, 'ships' | 'shipNames'>, kind: string): number {
  if (inv.ships?.[kind] !== 'made') return 0
  return inv.shipNames?.[`ship_${kind}`] === undefined ? Math.max(1, shipsOf(inv.shipNames ?? {}, kind)) : shipsOf(inv.shipNames, kind)
}
/** Whether an inventory owns the ship on the bar as `id`. */
export const ownsShipItem = (inv: Pick<Inventory, 'ships' | 'shipNames'>, id: number): boolean => { const k = shipByItem(id); return !!k && ownsShip(inv, k.id) }

/**
 * A ship is yours. Made (or granted) for the first time it joins the bar in the first slot holding nothing, as an
 * Aurora does (with the bar full it waits in the bag); already yours, only how it came changes (made beats granted),
 * its slot left as it is.
 */
export function withShip(inv: Inventory, kind: ShipKind, how: 'made' | 'granted' = 'made'): Inventory {
  // Made, of a kind not open here (another device's, in the synced record): kept aside, owned by nothing.
  if (how === 'made' && !shipOpen(kind.id)) return inv.shipsShut?.[kind.id] ? inv : { ...inv, shipsShut: { ...(inv.shipsShut ?? {}), [kind.id]: 'made' } }
  const had = inv.ships?.[kind.id]
  const now = had === 'made' ? 'made' : how
  if (had === now) return inv
  const ships = { ...(inv.ships ?? {}), [kind.id]: now }
  // A ship made comes with its gatling's rounds, in the same step (synced with it); a granted one with test rounds.
  if (kind.rounds && now === 'made' && had !== 'made' && inv.rounds === undefined) inv = { ...inv, rounds: kind.rounds }
  if (kind.rounds && now === 'granted' && inv.testRounds === undefined) inv = { ...inv, testRounds: kind.rounds }
  // Made now, so no longer aside.
  if (now === 'made' && inv.shipsShut?.[kind.id]) {
    const { [kind.id]: _k, ...shut } = inv.shipsShut
    void _k
    const { shipsShut: _s, ...rest } = inv
    void _s
    inv = Object.keys(shut).length ? { ...rest, shipsShut: shut } : rest
  }
  if (had || inv.hotbar.includes(kind.itemId)) return { ...inv, ships }
  // An empty slot, else one whose block has run out; with neither it waits in the bag (hotbarSlots.ts slotForShip).
  const free = slotForShip(inv)
  if (free < 0) return { ...inv, ships }
  const hotbar = [...inv.hotbar]
  hotbar[free] = kind.itemId
  return { ...inv, ships, hotbar, slot: slotEmpty(inv, inv.slot) ? free : inv.slot }
}

/**
 * The Voidsiren is yours. Made for the first time it joins the bar as a ship does (with no slot for it, it waits in the
 * bag); already yours, nothing changes here (how many: withBuiltVoidsiren). One lent for this visit goes first, what it stood over back in its slot.
 */
export function withOwnVoidsiren(given: Inventory): Inventory {
  if (given.voidsiren === 'made') return given
  const inv: Inventory = { ...withoutVoidsiren(given), voidsiren: 'made' }
  const free = slotForShip(inv)
  if (free < 0) return inv
  const hotbar = [...inv.hotbar]
  hotbar[free] = VOIDSIREN_ID
  return { ...inv, hotbar, slot: slotEmpty(inv, inv.slot) ? free : inv.slot }
}

/** The kind a Voidsiren's names go by among the ships' (lib/ships/count.ts): counted the same way, and no ship. */
export const VOIDSIREN_KIND = 'voidsiren'
/**
 * How many Voidsirens are yours (owner, 2026-12-25: several, as ships): none lent, and one for a made one no name of
 * which is known here (made before builds had names, or another version's row before the record is read).
 */
export function voidsirensHeld(inv: Pick<Inventory, 'voidsiren' | 'shipNames'>): number {
  if (inv.voidsiren !== 'made') return 0
  return inv.shipNames?.[`ship_${VOIDSIREN_KIND}`] === undefined ? Math.max(1, shipsOf(inv.shipNames ?? {}, VOIDSIREN_KIND)) : shipsOf(inv.shipNames, VOIDSIREN_KIND)
}
/**
 * One more Voidsiren of yours, built: `build` is its prize's own row, and the same one again is no other. Each has a
 * name of its own in the record, as a ship built has. `at`: now, seconds.
 */
export function withBuiltVoidsiren(inv: Inventory, build: string, at: number): Inventory {
  const names = withBuild(inv.shipNames, VOIDSIREN_KIND, build, at, inv.voidsiren === 'made')
  const next = withOwnVoidsiren(inv)
  return names === inv.shipNames ? next : { ...next, shipNames: names }
}

/**
 * One more ship of yours, built: `build` is its prize's own row, and the same one again is no other ship. In one change
 * with the kind becoming yours, so the two are never stored apart (lib/ships/count.ts). `at`: now, seconds.
 */
export function withBuiltShip(inv: Inventory, kind: ShipKind, build: string, at: number): Inventory {
  const names = withBuild(inv.shipNames, kind.id, build, at, inv.ships?.[kind.id] === 'made')
  const next = withShip(inv, kind, 'made')
  return names === inv.shipNames ? next : { ...next, shipNames: names }
}

/**
 * The ships kept aside whose kind is open now: each joins the bar as one made this moment. And the other way, should a
 * kind ever close again: a made one goes aside and its slot empties.
 */
export function shipsOpened(inv: Inventory): Inventory {
  let out = inv
  for (const k of SHIP_KINDS) {
    const open = shipOpen(k.id)
    if (open && out.shipsShut?.[k.id] && out.ships?.[k.id] !== 'made') {
      out = withShip(out, k, 'made')
    } else if (!open && out.ships?.[k.id] === 'made') {
      const { [k.id]: _k, ...ships } = out.ships
      void _k
      const { ships: _s, ...rest } = out
      void _s
      out = { ...rest, ...(Object.keys(ships).length ? { ships } : {}), shipsShut: { ...(out.shipsShut ?? {}), [k.id]: 'made' }, hotbar: out.hotbar.map((id) => (id === k.itemId ? 0 : id)) }
    }
  }
  return out
}

/** Every granted ship gone (a preview's grant switched off, or a production page): its slot empties. One made stays. */
export function withoutGrantedShips(inv: Inventory): Inventory {
  const granted = Object.entries(inv.ships ?? {}).filter(([, how]) => how === 'granted').map(([k]) => k)
  if (!granted.length) return inv
  const ships = { ...(inv.ships ?? {}) }
  for (const k of granted) delete ships[k]
  const gone = new Set(granted.map((k) => shipKind(k)?.itemId ?? -1))
  const { ships: _s, testRounds: _r, ...rest } = inv
  void _s; void _r
  return { ...rest, ...(Object.keys(ships).length ? { ships } : {}), hotbar: inv.hotbar.map((id) => (gone.has(id) ? 0 : id)) }
}

/** Whether a hotbar entry is the Aurora. */
export const isAurora = (id: number): boolean => id === AURORA_ID
/** Auroras an inventory holds, placed ones included: its own, and on a preview build those granted to test with. */
export const aurorasHeld = (inv: Pick<Inventory, 'auroras'>): number => Math.max(0, inv.auroras ?? 0) + aurorasGranted()
/** Whether a hotbar entry is the Region Marker. */
export const isMarker = (id: number): boolean => id === MARKER_ID
/** The sizes of Region Marker, by the height of the region each names, smallest first (the Grid's is 12). */
export const MARKER_ITEM_TIERS: readonly number[] = [5, 8, 12, 16, 20, 24, 30]
/**
 * Region Markers of one size an inventory holds, placed ones included, while the Marker is on: its own, and on a preview
 * build those granted to test with (as many of every size, so each can be felt).
 */
export const markersOfTier = (inv: Pick<Inventory, 'markers' | 'markerTiers'>, tier: number): number => {
  if (!markerOn()) return 0
  const own = tier === 12 ? inv.markers ?? 0 : inv.markerTiers?.[String(tier)] ?? 0
  return Math.max(0, own) + markersGranted()
}
/** Region Markers of every size an inventory holds, placed ones included, while the Marker is on. */
export const markersHeld = (inv: Pick<Inventory, 'markers' | 'markerTiers'>): number => MARKER_ITEM_TIERS.reduce((n, t) => n + markersOfTier(inv, t), 0)

/** How many Singularity cores a preview build tops you up to on each load, the most one well takes (DECK-0010 §8.12.3). */
export const CORE_GRANT = 32

/** The Singularity cores in an inventory a preview build gave to test with (Inventory.testCores), never more than held. */
export const testCoresOf = (inv: Pick<Inventory, 'counts' | 'testCores'>): number => Math.max(0, Math.min(inv.testCores ?? 0, inv.counts[CORE_BLOCK] ?? 0))
/** Your own Singularity cores in an inventory: those held less a preview's test cores. What the synced record counts. */
export const realCoresOf = (inv: Pick<Inventory, 'counts' | 'testCores'>): number => Math.max(0, (inv.counts[CORE_BLOCK] ?? 0) - testCoresOf(inv))

/** How many Singularity cores a gravity well may take now: a preview's test cores alone while you hold any, else all. */
export const wellCoresOf = (inv: Pick<Inventory, 'counts' | 'testCores'>): number => testCoresOf(inv) > 0 ? testCoresOf(inv) : inv.counts[CORE_BLOCK] ?? 0

/** An inventory with its test cores never more than the cores held (none kept as none), the same one when already so. */
export function withTestCoresClamped(inv: Inventory): Inventory {
  if (inv.testCores === undefined) return inv
  const t = testCoresOf(inv)
  if (t > 0) return t === inv.testCores ? inv : { ...inv, testCores: t }
  const { testCores: _t, ...rest } = inv
  return rest
}

/**
 * Singularity cores to test gravity wells with, on preview builds only (lib/blueprint/devGrant.ts previewHost: a Vercel
 * preview build, localhost or a dev server; never the production host in any build, nor a production deployment's
 * own address). Fewer than CORE_GRANT held: topped up to CORE_GRANT, on the bar, the cores added marked as test cores
 * (never synced, so none follows your identity to production). Anywhere the grant is off, test cores are taken away.
 * A well paid with them is a test well, kept on that preview only (store/wellTest.ts).
 */
export function withCoreGrant(given: Inventory): Inventory {
  const inv = withTestCoresClamped(given)
  if (previewHost()) {
    const have = inv.counts[CORE_BLOCK] ?? 0
    if (have >= CORE_GRANT) return inv
    const add = CORE_GRANT - have
    return { ...carriedInto(inv, CORE_BLOCK, add), testCores: testCoresOf(inv) + add }
  }
  if (inv.testCores === undefined) return inv
  const { testCores: _t, ...rest } = inv
  const left = realCoresOf(inv)
  const counts = { ...inv.counts }
  if (left > 0) counts[CORE_BLOCK] = left
  else delete counts[CORE_BLOCK]
  return { ...rest, counts }
}

/**
 * `n` Singularity cores taken out for a gravity well (store/useGravityWells.ts): test cores for a test well (`test`), else
 * your own. Never a mix: a well placed while test cores are held takes those only (wellCoresOf caps it).
 */
export function coresSpent(given: Inventory, n: number, test: boolean): Inventory {
  const inv = withTestCoresClamped(given)
  const take = Math.max(0, Math.min(n, test ? testCoresOf(inv) : realCoresOf(inv)))
  const left = (inv.counts[CORE_BLOCK] ?? 0) - take
  const counts = { ...inv.counts }
  if (left > 0) counts[CORE_BLOCK] = left
  else delete counts[CORE_BLOCK]
  return withTestCoresClamped({ ...inv, counts, ...(test ? { testCores: testCoresOf(inv) - take } : {}) })
}

/**
 * `n` Singularity cores back from a well picked up: test cores from a test well (`test`), your own from any well of a
 * bag, read on this device or from the relays. No test core ever becomes one of your own, nor one of yours a test core.
 */
export function coresBack(given: Inventory, n: number, test: boolean): Inventory {
  const inv = withTestCoresClamped(given)
  const out = carriedInto(inv, CORE_BLOCK, n)
  const testCores = testCoresOf(inv) + (test ? n : 0)
  if (testCores > 0) return { ...out, testCores }
  const { testCores: _t, ...rest } = out
  return rest
}

/** Whether an inventory owns the swarm pod (made, or granted on a preview build). */
export const ownsPod = (inv: Pick<Inventory, 'pod'>): boolean => inv.pod === 'made' || (inv.pod === 'granted' && previewHost())

/** Missiles an inventory holds for LAUNCH: its own, and test missiles on a preview build. */
export function missilesHeld(inv: Pick<Inventory, 'missiles' | 'testMissiles'>): number {
  return Math.max(0, inv.missiles ?? 0) + (previewHost() ? Math.max(0, inv.testMissiles ?? 0) : 0)
}

/** Gatling rounds an inventory holds: its own, and a preview's test rounds there. */
export function roundsHeld(inv: Pick<Inventory, 'rounds' | 'testRounds'>): number {
  return Math.max(0, inv.rounds ?? 0) + (previewHost() ? Math.max(0, inv.testRounds ?? 0) : 0)
}

/** `n` rounds spent (as many as there are): test rounds first, then real ones. Unchanged with none. */
export function spentRounds(inv: Inventory, n: number): Inventory {
  let left = Math.max(0, Math.floor(n))
  if (!left) return inv
  let out = inv
  const test = previewHost() ? Math.max(0, inv.testRounds ?? 0) : 0
  if (test > 0) { const t = Math.min(test, left); out = { ...out, testRounds: test - t }; left -= t }
  const real = Math.max(0, inv.rounds ?? 0)
  if (left > 0 && real > 0) out = { ...out, rounds: real - Math.min(real, left) }
  return out
}

/** The rounds, `n` of them (0 or more). */
export function withRounds(inv: Inventory, n: number): Inventory {
  const m = Math.max(0, Math.floor(n))
  return inv.rounds === m ? inv : { ...inv, rounds: m }
}

/** Ammo Cans held. */
export const ammoCansHeld = (inv: Pick<Inventory, 'ammoCans'>): number => Math.max(0, inv.ammoCans ?? 0)

/** The Ammo Cans, `n` of them (0 or more): only the count. */
export function withAmmoCans(inv: Inventory, n: number): Inventory {
  const m = Math.max(0, Math.floor(n))
  return inv.ammoCans === m ? inv : { ...inv, ammoCans: m }
}

/** One Ammo Can opened: one fewer, and its `rounds` added to your own rounds, in the one change. Unchanged with none. */
export function openedCan(inv: Inventory, rounds: number): Inventory {
  if (ammoCansHeld(inv) <= 0 || !(rounds > 0)) return inv
  return { ...inv, ammoCans: ammoCansHeld(inv) - 1, rounds: Math.max(0, inv.rounds ?? 0) + Math.floor(rounds) }
}

/** One missile spent: a test missile first, then a real one. Unchanged with none. */
export function spentMissile(inv: Inventory): Inventory {
  if (previewHost() && (inv.testMissiles ?? 0) > 0) return { ...inv, testMissiles: (inv.testMissiles ?? 0) - 1 }
  if ((inv.missiles ?? 0) > 0) return { ...inv, missiles: (inv.missiles ?? 0) - 1 }
  return inv
}

/** What PLACE would put down from the chosen slot: a block with some left, the charges with some left, or null. */
export function placeable(inv: Inventory): number | null {
  const id = inv.hotbar[inv.slot]
  if (!id || isCompiler(id) || isPod(id) || isShip(id) || isVoidsiren(id)) return null
  if (isQuarry(id)) return chargesOf(inv, id) > 0 ? id : null
  if (isFlareSlot(id)) return flaresHeld(inv, flareBlockOfSlot(id)) > 0 ? id : null
  if (isAurora(id)) return aurorasHeld(inv) > 0 ? id : null
  if (isMarker(id)) return markersHeld(inv) > 0 ? id : null
  return (inv.counts[id] ?? 0) > 0 ? id : null
}

export function emptyInventory(): Inventory {
  return { counts: {}, hotbar: new Array(HOTBAR_SLOTS).fill(0), slot: 0 }
}

/** A slot's id in a shift, with the slot it came from (-1 for one joining), so the chosen slot follows what it held. */
type Shifted = { id: number; from: number }

/**
 * A shift's slots back to nine: what is pushed off the end is the last slot that is not a tool, so a shift never takes
 * the Compiler or the charges off the bar (a block pushed off stays in the bag); short, filled with empty slots.
 */
function fitBar(list: Shifted[]): Shifted[] {
  const out = [...list]
  while (out.length > HOTBAR_SLOTS) {
    let k = out.length - 1
    while (k >= 0 && (isCompiler(out[k].id) || isQuarry(out[k].id) || isPod(out[k].id) || isShip(out[k].id) || isVoidsiren(out[k].id))) k--
    out.splice(k < 0 ? out.length - 1 : k, 1)
  }
  while (out.length < HOTBAR_SLOTS) out.push({ id: 0, from: -1 })
  return out
}

/** The shifted slots as an inventory's: their ids, and the chosen slot where what it held went (the last slot when it was pushed off). */
function settleShift(inv: Inventory, list: Shifted[], chosen: number): Pick<Inventory, 'hotbar' | 'slot'> {
  const out = fitBar(list)
  const at = chosen >= 0 ? out.findIndex((x) => x.from === chosen) : -1
  return { hotbar: out.map((x) => x.id), slot: at >= 0 ? at : chosen >= 0 ? HOTBAR_SLOTS - 1 : inv.slot }
}

/**
 * The Compiler is yours. Made (or granted) for the first time it joins the bar: slot 1, with the block slots shifted
 * one along and the chosen slot following its block. Already yours, only how it came changes (made beats granted):
 * its slot, wherever it is, or none (taken off by hand), is left as it is.
 */
export function withCompiler(inv: Inventory, how: 'made' | 'granted' = 'made'): Inventory {
  // Made beats granted: a Compiler made by hand is kept whatever the preview switch says.
  const compiler = inv.compiler === 'made' ? 'made' : how
  if (inv.compiler === 'made' || inv.compiler === 'granted') return inv.compiler === compiler ? inv : { ...inv, compiler }
  // The Compiler replaces the Hammer (owner, 2026-12-26): it takes the Hammer's slot, and nothing else moves.
  if (inv.hotbar.includes(HAMMER_ID)) return { ...inv, compiler, hotbar: inv.hotbar.map((id) => (id === HAMMER_ID ? COMPILER_ID : id)) }
  // The typed slots ride along with the block slots (hotbarSlots.ts shiftWithHeld).
  return shiftWithHeld(inv, (i) => withCompilerIds(i, compiler))
}

function withCompilerIds(inv: Inventory, compiler: 'made' | 'granted'): Inventory {
  if (isCompiler(inv.hotbar[0]) && !inv.hotbar.slice(1).some(isCompiler)) return { ...inv, compiler }
  const rest = inv.hotbar.map((id, from) => ({ id, from })).filter((x) => !isCompiler(x.id))
  // The chosen slot follows its block; with the Compiler in hand, slot 1.
  const chosen = isCompiler(inv.hotbar[inv.slot]) ? -1 : inv.slot
  const { hotbar, slot } = settleShift(inv, [{ id: COMPILER_ID, from: -1 }, ...rest], chosen)
  return { ...inv, compiler, hotbar, slot: chosen < 0 ? 0 : slot }
}

/** The Compiler off the bar (a preview's grant switched off): the block slots after it shift back. */
export function withoutCompiler(inv: Inventory): Inventory {
  return shiftWithHeld(inv, withoutCompilerIds)
}

function withoutCompilerIds(inv: Inventory): Inventory {
  if (!inv.compiler && !inv.hotbar.some(isCompiler)) return inv
  // A Hammer found before is yours again: it takes the Compiler's slot back (a preview's grant switched off).
  if (inv.hammer === 'found' && inv.hotbar.includes(COMPILER_ID) && !inv.hotbar.includes(HAMMER_ID)) {
    const { compiler: _c, ...rest } = inv
    return { ...rest, hotbar: inv.hotbar.map((id) => (id === COMPILER_ID ? HAMMER_ID : id)) }
  }
  const blocks = inv.hotbar.filter((id) => !isCompiler(id))
  const hotbar = [...blocks, ...new Array(HOTBAR_SLOTS).fill(0)].slice(0, HOTBAR_SLOTS)
  const at = inv.hotbar.indexOf(COMPILER_ID)
  const slot = at >= 0 && inv.slot > at ? inv.slot - 1 : at === inv.slot ? 0 : inv.slot
  // Everything else it holds stays (the charges among it).
  const { compiler: _compiler, ...rest } = inv
  return { ...rest, hotbar, slot }
}

/**
 * The Hammer is yours (it fell out of a block taken, and was picked up: store/hammerFind.ts). Found for the first time
 * it goes into the first slot holding nothing, and nothing else on the bar moves (owner, 2026-12-26: no layout jumps,
 * the tutorial's card asks for a block at that moment); with no slot free it is in the bag's TOOLS, to put on the bar
 * from there (hammerSlot says which). With the Compiler yours it is only noted: the Compiler replaces it. Found before,
 * nothing changes.
 */
export function withHammer(inv: Inventory): Inventory {
  if (inv.hammer === 'found') return inv
  if (!ownsHammer({ ...inv, hammer: 'found' })) return { ...inv, hammer: 'found' }
  const at = hammerSlot(inv)
  if (at < 0) return { ...inv, hammer: 'found' }
  const hotbar = [...inv.hotbar]
  hotbar[at] = HAMMER_ID
  return { ...inv, hammer: 'found', hotbar }
}

/** The slot the Hammer goes into when found: the first holding nothing (no block, no tool, no typed entry), or -1 with the bar full. */
export function hammerSlot(inv: Pick<Inventory, 'hotbar' | 'held'>): number {
  for (let i = 0; i < HOTBAR_SLOTS; i++) if (!inv.hotbar[i] && !inv.held?.[i]) return i
  return -1
}

/**
 * The charges, `charges` of them. The first compile puts them on the bar: in the slot after the Compiler (slot 1 with
 * the Compiler off the bar), the slots from there shifted one along, the last that is not a tool pushed off the bar
 * (its blocks stay in the bag), the chosen slot following what it held. After that only the count changes: their slot,
 * wherever it is, or none (taken off by hand), is left as it is.
 */
export function withCharges(inv: Inventory, charges: number): Inventory {
  const n = Math.max(0, Math.floor(charges))
  if (inv.charges !== undefined) return inv.charges === n ? inv : { ...inv, charges: n }
  return shiftWithHeld(inv, (i) => withChargesIds(i, n))
}

function withChargesIds(inv: Inventory, n: number): Inventory {
  const c = inv.hotbar.indexOf(COMPILER_ID)
  const at = c >= 0 && c < HOTBAR_SLOTS - 1 ? c + 1 : 0
  if (inv.hotbar[at] === QUARRY_ID && inv.hotbar.indexOf(QUARRY_ID) === at && inv.hotbar.lastIndexOf(QUARRY_ID) === at) return { ...inv, charges: n }
  const slots = inv.hotbar.map((id, from) => ({ id, from }))
  const before = slots.slice(0, at).map((x) => (x.id === QUARRY_ID ? { id: 0, from: -1 } : x))
  const after = slots.slice(at).filter((x) => x.id !== QUARRY_ID)
  // The chosen slot follows what it held; with the charges in hand, their new slot.
  const chosen = inv.hotbar[inv.slot] === QUARRY_ID ? -1 : inv.slot
  const { hotbar, slot } = settleShift(inv, [...before, { id: QUARRY_ID, from: -1 }, ...after], chosen)
  return { ...inv, hotbar, slot: chosen < 0 ? at : slot, charges: n }
}

/**
 * Quarry Charge+, `charges` of them. The first joins the bar as a ship does (with no slot for it, it waits in the bag);
 * after that only the count changes.
 */
export function withChargesPlus(inv: Inventory, charges: number): Inventory {
  const n = Math.max(0, Math.floor(charges))
  if (inv.chargesPlus === n) return inv
  const next = { ...inv, chargesPlus: n }
  return inv.chargesPlus !== undefined || inv.hotbar.includes(QUARRY_PLUS_ID) ? next : chargesPlusOnBar(next)
}
/** Quarry Charge+ on the bar, in the slot a ship would take; as it was with none. */
export function chargesPlusOnBar(inv: Inventory): Inventory {
  const free = slotForShip(inv)
  if (free < 0) return inv
  const hotbar = [...inv.hotbar]
  hotbar[free] = QUARRY_PLUS_ID
  return { ...inv, hotbar, slot: slotEmpty(inv, inv.slot) ? free : inv.slot }
}

/**
 * The swarm pod is yours (DESIGN-2026-12-16 §1.1). Made (or granted) for the first time it joins the bar right after
 * the last tool (the Compiler, the charges), the slots from there shifted one along into the first empty one (with
 * none empty, the last that is not a tool is pushed off the bar; its blocks stay in the bag). Already yours, only how it came changes
 * (made beats granted), its slot left as it is.
 */
export function withPod(inv: Inventory, how: 'made' | 'granted' = 'made'): Inventory {
  const pod = inv.pod === 'made' ? 'made' : how
  if (inv.pod === 'made' || inv.pod === 'granted') return inv.pod === pod ? inv : { ...inv, pod }
  return shiftWithHeld(inv, (i) => withPodIds(i, pod))
}

function withPodIds(inv: Inventory, pod: 'made' | 'granted'): Inventory {
  if (inv.hotbar.includes(POD_ID)) return { ...inv, pod }
  // Right after the last tool (the Compiler, the charges), the slots from there shifted one along into the first empty
  // one, or, with none empty, the last that is not a tool pushed off the bar (its blocks stay in the bag).
  let last = -1
  inv.hotbar.forEach((id, i) => { if (isCompiler(id) || isQuarry(id)) last = i })
  const at = Math.min(HOTBAR_SLOTS - 1, last + 1)
  const slots = inv.hotbar.map((id, from) => ({ id, from }))
  const free = slots.findIndex((_, i) => i >= at && slotEmpty(inv, i))
  const after = free >= 0 ? [...slots.slice(at, free), ...slots.slice(free + 1)] : slots.slice(at)
  // The chosen slot follows what it held; an empty one chosen, the pod is chosen.
  const chosen = slotEmpty(inv, inv.slot) ? -1 : inv.slot
  const { hotbar, slot } = settleShift(inv, [...slots.slice(0, at), { id: POD_ID, from: -1 }, ...after], chosen)
  return { ...inv, pod, hotbar, slot: chosen < 0 ? at : slot }
}

/** The swarm pod off the bar and no longer yours (a preview's grant switched off, or a production page): its slot empties. */
export function withoutPod(inv: Inventory): Inventory {
  if (!inv.pod && !inv.hotbar.includes(POD_ID) && inv.testMissiles === undefined) return inv
  const { pod: _pod, testMissiles: _test, ...rest } = inv
  return { ...rest, hotbar: inv.hotbar.map((id) => (isPod(id) ? 0 : id)) }
}

/**
 * The Auroras, `n` of them (0 or more). The first time any are held they join the bar in the first empty slot (or not
 * at all with the bar full: they wait in the bag); after that only the count changes, and one taken off the bar by
 * hand stays off. None held: the count goes, and so does the slot.
 */
export function withAuroras(inv: Inventory, n: number): Inventory {
  const a = Math.max(0, Math.floor(n))
  if (a === 0) {
    if (inv.auroras === undefined && !inv.hotbar.includes(AURORA_ID)) return inv
    const { auroras: _a, ...rest } = inv
    void _a
    return { ...rest, hotbar: inv.hotbar.map((h) => (h === AURORA_ID ? 0 : h)) }
  }
  if (inv.auroras !== undefined) return inv.auroras === a ? inv : { ...inv, auroras: a }
  if (inv.hotbar.includes(AURORA_ID)) return { ...inv, auroras: a }
  const free = freeSlot(inv)
  if (free < 0) return { ...inv, auroras: a }
  const hotbar = [...inv.hotbar]
  hotbar[free] = AURORA_ID
  return { ...inv, auroras: a, hotbar, slot: slotEmpty(inv, inv.slot) ? free : inv.slot }
}

/**
 * The Region Markers, `n` of them (0 or more), as withAuroras: the first time any are held they join the bar in the
 * first empty slot (with the bar full they wait in the bag), after that only the count changes; none held, the count
 * goes and so does the slot. While the Marker is off the count is kept and the bar left alone.
 */
export function withMarkers(inv: Inventory, n: number): Inventory {
  const a = Math.max(0, Math.floor(n))
  if (a === 0) {
    if (inv.markers === undefined && !inv.hotbar.includes(MARKER_ID)) return inv
    const { markers: _m, ...rest } = inv
    void _m
    // The one slot stays while a Marker of another size is held.
    if (inv.markerTiers && Object.keys(inv.markerTiers).length) return rest
    return { ...rest, hotbar: inv.hotbar.map((h) => (h === MARKER_ID ? 0 : h)) }
  }
  if (inv.markers !== undefined) return inv.markers === a ? inv : { ...inv, markers: a }
  if (!markerOn() || inv.hotbar.includes(MARKER_ID)) return { ...inv, markers: a }
  const free = freeSlot(inv)
  if (free < 0) return { ...inv, markers: a }
  const hotbar = [...inv.hotbar]
  hotbar[free] = MARKER_ID
  return { ...inv, markers: a, hotbar, slot: slotEmpty(inv, inv.slot) ? free : inv.slot }
}

/**
 * The Region Markers of size `tier`, `n` of them, as withMarkers is for the Grid's: the Grid's go there; any other size
 * is kept in markerTiers, and the one slot joins the bar the first time any size is held and leaves it once none is.
 */
export function withMarkerTier(inv: Inventory, tier: number, n: number): Inventory {
  if (tier === 12) return withMarkers(inv, n)
  const a = Math.max(0, Math.floor(n))
  const k = String(tier)
  const had = inv.markerTiers?.[k]
  if ((had ?? 0) === a && (a > 0 || had === undefined)) return inv
  const tiers = { ...inv.markerTiers }
  if (a > 0) tiers[k] = a
  else delete tiers[k]
  const { markerTiers: _t, ...rest } = inv
  void _t
  let next: Inventory = Object.keys(tiers).length ? { ...rest, markerTiers: tiers } : rest
  const any = (next.markers ?? 0) > 0 || Object.keys(tiers).length > 0
  if (!any) return { ...next, hotbar: next.hotbar.map((h) => (h === MARKER_ID ? 0 : h)) }
  if (!markerOn() || next.hotbar.includes(MARKER_ID) || had !== undefined) return next
  const free = freeSlot(next)
  if (free < 0) return next
  const hotbar = [...next.hotbar]
  hotbar[free] = MARKER_ID
  next = { ...next, hotbar, slot: slotEmpty(next, next.slot) ? free : next.slot }
  return next
}

/** The missiles, `n` of them (0 or more): only the count; the pod's slot shows it. */
export function withMissiles(inv: Inventory, n: number): Inventory {
  const m = Math.max(0, Math.floor(n))
  return inv.missiles === m ? inv : { ...inv, missiles: m }
}

/** Everything one identity has kept. */
export interface Kept {
  ops: OpRow[]
  layers: LayerRow[]
  surveyed: SurveyedRow[]
  inventory: Inventory
  /** Past the identity's newest op anywhere. */
  nextSeq: number
}

const pad = (n: number): string => n.toString().padStart(12, '0')
export const opKey = (owner: string, seq: number): string => `${owner}|${pad(seq)}`
export const chunkRowKey = (owner: string, chunk: string): string => `${owner}|${chunk}`
/**
 * A meta row's key. (`<owner>|hint`, the first-visit guide's progress, is no longer read or written: the guide is gone,
 * owner 2026-12-11. Rows kept by earlier builds stay on disk untouched.)
 */
const metaKey = (owner: string, what: 'inventory' | 'drops' | 'slots' | 'charges'): string => `${owner}|${what}`
/** Where the hotbar's typed slots are kept (hotbarSlots.ts): a key of their own, so the inventory row keeps its old shape. */
export const slotsKey = (owner: string): string => metaKey(owner, 'slots')

export function openTerrainDb(timeoutMs: number = OPEN_TIMEOUT_MS): Promise<IDBDatabase> {
  const opening = openDatabase(TERRAIN_DB, DB_VERSION, [
    [OPS, 'rowKey', [{ name: BY_OWNER, keyPath: 'owner' }, { name: BY_OWNER_CHUNK, keyPath: ['owner', 'chunk'] }]],
    [LAYERS, 'rowKey', [{ name: BY_OWNER, keyPath: 'owner' }]],
    [SURVEYED, 'rowKey', [{ name: BY_OWNER, keyPath: 'owner' }]],
    [META, 'key'],
  ])
  let timedOut = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => { timedOut = true; reject(new Error('IndexedDB did not open in time')) }, timeoutMs)
  })
  opening.then((db) => { if (timedOut) db.close() }, () => { /* the race reports it */ })
  return Promise.race([opening, timeout]).finally(() => clearTimeout(timer))
}

function isInventory(v: unknown): v is Inventory {
  const i = v as Inventory | null
  return !!i && typeof i === 'object' && !!i.counts && typeof i.counts === 'object' && Array.isArray(i.hotbar) && typeof i.slot === 'number'
}

/** Clean an inventory read from storage: counts whole and positive, nine slots, a slot in range. */
/** The WORK PAD layouts as kept: well formed ones only, by a kind's id. */
function tidyPads(v: unknown): Record<string, PadLayout> | null {
  if (!v || typeof v !== 'object') return null
  const out: Record<string, PadLayout> = {}
  for (const [k, l] of Object.entries(v as Record<string, unknown>)) {
    const ok = /^[a-z][a-z0-9_]{0,31}$/.test(k) ? validLayout(l) : null
    if (ok) out[k] = ok
  }
  return Object.keys(out).length ? out : null
}

export function tidyInventory(v: unknown): Inventory {
  if (!isInventory(v)) return emptyInventory()
  const counts: Record<number, number> = {}
  for (const [k, n] of Object.entries(v.counts)) {
    const id = Number(k)
    if (Number.isInteger(id) && id > 0 && id < 256 && Number.isInteger(n) && n > 0) counts[id] = n
  }
  // The charges, once any were compiled: a whole count, 0 or more (DECK-0010 §8.6).
  const charges = Number.isInteger(v.charges) && (v.charges as number) >= 0 ? v.charges as number : null
  const chargesPlus = Number.isInteger(v.chargesPlus) && (v.chargesPlus as number) >= 0 ? v.chargesPlus as number : null
  const compiler = v.compiler === 'made' || v.compiler === 'granted' ? v.compiler : null
  const hammer = v.hammer === 'found' ? 'found' : null
  // Blocks, and each tool you own kept where it was saved (hotbarSlots.ts keptTools): every build before the tools were
  // unpinned saved the Compiler in slot 1 and the charges after it, so an old bar reads exactly as it was, and nothing
  // is moved or pushed off the bar on reading.
  const flares = tidyFlares(v.flares)
  // The swarm pod, made or (on a preview build only) granted, its missiles and a preview's test missiles.
  const pod = v.pod === 'made' || (v.pod === 'granted' && previewHost()) ? v.pod : null
  const missiles = Number.isInteger(v.missiles) && (v.missiles as number) >= 0 ? v.missiles as number : null
  const testMissiles = previewHost() && Number.isInteger(v.testMissiles) && (v.testMissiles as number) >= 0 ? v.testMissiles as number : null
  const rounds = Number.isInteger(v.rounds) && (v.rounds as number) >= 0 ? v.rounds as number : null
  const testRounds = previewHost() && Number.isInteger(v.testRounds) && (v.testRounds as number) >= 0 ? v.testRounds as number : null
  const ammoCans = Number.isInteger(v.ammoCans) && (v.ammoCans as number) >= 0 ? v.ammoCans as number : null
  // A preview's test cores: kept on a preview build, no more than the cores counted; anywhere else taken out of the count.
  const givenCores = Number.isInteger(v.testCores) && (v.testCores as number) > 0 ? Math.min(v.testCores as number, counts[CORE_BLOCK] ?? 0) : 0
  const testCores = previewHost() && givenCores > 0 ? givenCores : null
  if (!previewHost() && givenCores > 0) {
    const left = (counts[CORE_BLOCK] ?? 0) - givenCores
    if (left > 0) counts[CORE_BLOCK] = left
    else delete counts[CORE_BLOCK]
  }
  const auroras = Number.isInteger(v.auroras) && (v.auroras as number) > 0 ? v.auroras as number : null
  const markers = Number.isInteger(v.markers) && (v.markers as number) > 0 ? v.markers as number : null
  const markerTiers: Record<string, number> = {}
  if (v.markerTiers && typeof v.markerTiers === 'object') for (const [k, n] of Object.entries(v.markerTiers as Record<string, unknown>)) if (['5', '8', '16', '20', '24', '30'].includes(k) && Number.isInteger(n) && (n as number) > 0) markerTiers[k] = n as number
  const anyMarkerTier = Object.keys(markerTiers).length > 0
  // The ships: a kind this build knows, made or (on a preview build only) granted. One made whose kind is not open on
  // this page is kept aside, off the bar, and stays there until shipsOpened finds its kind open.
  const ships: Record<string, 'made' | 'granted'> = {}
  const shipsShut: Record<string, 'made'> = {}
  const shut = v.shipsShut && typeof v.shipsShut === 'object' ? v.shipsShut as Record<string, unknown> : {}
  for (const k of SHIP_KINDS) {
    const how = v.ships && typeof v.ships === 'object' ? (v.ships as Record<string, unknown>)[k.id] : undefined
    if (how === 'made' && shipOpen(k.id)) ships[k.id] = how
    else if (how === 'made' || shut[k.id] === 'made') shipsShut[k.id] = 'made'
    else if (how === 'granted' && previewHost()) ships[k.id] = how
  }
  const shipNames = shipNamesOf(v.shipNames && typeof v.shipNames === 'object' ? v.shipNames as Record<string, number> : undefined)
  const hotbar = keptTools(v.hotbar.slice(0, HOTBAR_SLOTS), { compiler: compiler !== null, hammer: hammer !== null && compiler === null, charges: charges !== null, chargesPlus: chargesPlus !== null, flare: (b) => flaresHeld({ flares }, b) > 0, pod: pod !== null, aurora: auroras !== null || aurorasGranted() > 0, marker: markerOn() && (markers !== null || anyMarkerTier || markersGranted() > 0), ship: (id) => ownsShipItem({ ships, shipNames }, id), voidsiren: v.voidsiren === 'made' })
  const slot = Number.isInteger(v.slot) && v.slot >= 0 && v.slot < HOTBAR_SLOTS ? v.slot : 0
  const out: Inventory = { counts, hotbar, slot }
  if (flares) out.flares = flares
  if (compiler) out.compiler = compiler
  if (hammer) out.hammer = hammer
  if (charges !== null) out.charges = charges
  if (chargesPlus !== null) out.chargesPlus = chargesPlus
  if (pod) out.pod = pod
  if (missiles !== null) out.missiles = missiles
  if (testMissiles !== null) out.testMissiles = testMissiles
  if (rounds !== null) out.rounds = rounds
  if (testRounds !== null) out.testRounds = testRounds
  if (ammoCans !== null) out.ammoCans = ammoCans
  if (testCores !== null) out.testCores = testCores
  if (auroras !== null) out.auroras = auroras
  if (markers !== null) out.markers = markers
  if (anyMarkerTier) out.markerTiers = markerTiers
  if (v.voidsiren === 'made') out.voidsiren = 'made'
  if (Object.keys(ships).length) out.ships = ships
  if (Object.keys(shipsShut).length) out.shipsShut = shipsShut
  const salvage = salvageOf(v.salvage && typeof v.salvage === 'object' ? v.salvage as Record<string, number> : undefined)
  if (salvage) out.salvage = salvage
  if (shipNames) out.shipNames = shipNames
  const pads = tidyPads(v.pads)
  if (pads) out.pads = pads
  // The synced inventory's entry for this device, when kept.
  const own = tidyOwn(v.own)
  return own ? { ...out, own } : out
}

/**
 * The inventory as kept: the old row read as it always was (blocks and
 * tools, tidyInventory), then the typed slots from their own row put back
 * where the old row has 0 (hotbarSlots.ts attachHeld). The old row is only
 * read here, never rewritten into another shape.
 */
export function keptInventory(row: unknown, slots: unknown): Inventory {
  return attachHeld(tidyInventory(row), tidyHeld(slots))
}

/** Identities whose slots row a later build kept (another version): this build reads it as no typed slots and never writes it. */
const newerSlots = new Set<string>()

/** Whether `owner`'s slots row was kept by a later build, so typed slots cannot be changed here (TO SLOT says so). */
export function slotsFromNewer(owner: string): boolean {
  return newerSlots.has(owner)
}

/** Note what the slots row read for `owner` was: a later version's is left alone from now on. */
function noteSlots(owner: string, slots: unknown): void {
  if (heldFromNewer(slots)) newerSlots.add(owner)
  else newerSlots.delete(owner)
}

/**
 * The meta rows an inventory is kept as: the old row in its old shape (no typed slots in it), and the typed slots' own
 * row when there are any (never over a later build's). Every write goes through here, so a lent Voidsiren is never in one.
 */
function inventoryRows(owner: string, given: Inventory): Array<{ key: string; value: unknown }> {
  const inv = withoutVoidsiren(given)
  const { held: _held, ...row } = inv
  void _held
  const slots = newerSlots.has(owner) ? null : heldRow(inv)
  return slots ? [{ key: metaKey(owner, 'inventory'), value: row }, { key: slotsKey(owner), value: slots }] : [{ key: metaKey(owner, 'inventory'), value: row }]
}

/**
 * What one identity kept for the chunks of one visit (their keys), read row
 * by row, so a visit costs the same however much the identity built
 * elsewhere. The log comes back in order; `nextSeq` is past the identity's
 * last op anywhere, so a new op never takes an old one's key.
 */
export async function readKept(db: IDBDatabase, owner: string, chunks: readonly string[]): Promise<Kept> {
  const tx = db.transaction([OPS, LAYERS, SURVEYED, META], 'readonly')
  const opsIndex = tx.objectStore(OPS).index(BY_OWNER_CHUNK)
  const [opLists, layers, surveyed, inv, slots, last] = await Promise.all([
    Promise.all(chunks.map((c) => request(opsIndex.getAll([owner, c])) as Promise<OpRow[]>)),
    Promise.all(chunks.map((c) => request(tx.objectStore(LAYERS).get(chunkRowKey(owner, c))) as Promise<LayerRow | undefined>)),
    Promise.all(chunks.map((c) => request(tx.objectStore(SURVEYED).get(chunkRowKey(owner, c))) as Promise<SurveyedRow | undefined>)),
    request(tx.objectStore(META).get(metaKey(owner, 'inventory'))) as Promise<{ value?: unknown } | undefined>,
    request(tx.objectStore(META).get(slotsKey(owner))) as Promise<{ value?: unknown } | undefined>,
    // The identity's newest op key: rowKeys are owner|seq, padded, so the last in the owner's range is the newest.
    request(tx.objectStore(OPS).openCursor(IDBKeyRange.bound(`${owner}|`, `${owner}|~`), 'prev')) as Promise<IDBCursorWithValue | null>,
  ])
  const ops = opLists.flat()
  noteSlots(owner, slots?.value)
  const lastSeq = last && typeof (last.value as OpRow).seq === 'number' ? (last.value as OpRow).seq : 0
  return {
    ops: ops.filter((o) => typeof o.chunk === 'string' && Number.isInteger(o.cell) && Number.isInteger(o.id) && Number.isInteger(o.seq)).sort((a, b) => a.seq - b.seq),
    layers: layers.filter((l): l is LayerRow => !!l && typeof l.chunk === 'string' && isLayer(l.layer)),
    surveyed: surveyed.filter((r): r is SurveyedRow => !!r && typeof r.chunk === 'string'),
    inventory: keptInventory(inv?.value, slots?.value),
    nextSeq: lastSeq + 1,
  }
}

/**
 * What one identity kept that is not per chunk: every chunk it surveyed or
 * developed (keys, and each one's claim), the chunks whose stored revision
 * this client does not know (`unknown`: kept as claimed, so they are never
 * surveyed again, but not drawn as yours and never written), the
 * inventory, and past its newest op. A develop wins over a
 * surveyed row of the same chunk: a claim never changes (§3.10a rule 3), and
 * such a row can only be an earlier build's survey over the plot.
 */
/**
 * One chunk's layer and log for an identity, and nothing else: read only, with no effect on anything kept or in
 * memory (readKept also reads the inventory and notes the slots). For a far chunk's copy (store/farBuild.ts), which
 * is drawn and never built in.
 */
export async function readChunkKept(db: IDBDatabase, owner: string, chunk: string): Promise<{ layer: Layer | null; ops: OpRow[] }> {
  const tx = db.transaction([OPS, LAYERS], 'readonly')
  const [ops, row] = await Promise.all([
    request(tx.objectStore(OPS).index(BY_OWNER_CHUNK).getAll([owner, chunk])) as Promise<OpRow[]>,
    request(tx.objectStore(LAYERS).get(chunkRowKey(owner, chunk))) as Promise<LayerRow | undefined>,
  ])
  return { layer: row && isLayer(row.layer) ? row.layer : null, ops: ops.sort((a, b) => a.seq - b.seq) }
}

export async function readOwner(db: IDBDatabase, owner: string): Promise<{ surveyed: string[]; revisions: Map<string, ChunkSurvey>; unknown: string[]; inventory: Inventory; nextSeq: number }> {
  const tx = db.transaction([OPS, SURVEYED, META], 'readonly')
  const [rows, develops, inv, slots, last] = await Promise.all([
    request(tx.objectStore(SURVEYED).index(BY_OWNER).getAll(owner)) as Promise<SurveyedRow[]>,
    request(tx.objectStore(META).getAll(IDBKeyRange.bound(developPrefix(owner), `${developPrefix(owner)}~`))) as Promise<Array<{ key: string; value?: unknown }>>,
    request(tx.objectStore(META).get(metaKey(owner, 'inventory'))) as Promise<{ value?: unknown } | undefined>,
    request(tx.objectStore(META).get(slotsKey(owner))) as Promise<{ value?: unknown } | undefined>,
    request(tx.objectStore(OPS).openCursor(IDBKeyRange.bound(`${owner}|`, `${owner}|~`), 'prev')) as Promise<IDBCursorWithValue | null>,
  ])
  const lastSeq = last && typeof (last.value as OpRow).seq === 'number' ? (last.value as OpRow).seq : 0
  noteSlots(owner, slots?.value)
  const revisions = new Map<string, ChunkSurvey>()
  const unknown = new Set<string>()
  const surveyed = new Set<string>()
  for (const r of rows) {
    if (!r || typeof r.chunk !== 'string') continue
    surveyed.add(r.chunk)
    const at = surveyedOf(r)
    if (at) revisions.set(r.chunk, at)
    else unknown.add(r.chunk)
  }
  for (const r of develops ?? []) {
    const d = developOf(r?.value)
    if (!d || typeof r.key !== 'string') continue
    const chunk = r.key.slice(developPrefix(owner).length)
    surveyed.add(chunk)
    unknown.delete(chunk)
    revisions.set(chunk, { revision: OPEN_GROUND, surveyed: d.surveyed })
  }
  return {
    surveyed: [...surveyed],
    revisions,
    unknown: [...unknown],
    inventory: keptInventory(inv?.value, slots?.value),
    nextSeq: lastSeq + 1,
  }
}

export function writeOps(db: IDBDatabase, rows: OpRow[]): Promise<void> {
  return rows.length === 0 ? Promise.resolve() : putMany(db, OPS, rows)
}

/**
 * A chunk claimed (at `t`, ms): surveyed at a ground revision, as a surveyed
 * row (any develop row of the chunk removed with it), or developed (open
 * ground, §3.10a), as a develop row in the meta store and never as a
 * surveyed row, so no earlier build reads a develop as a survey.
 * `surveyed` is the claim's first date (Unix seconds).
 */
export function writeSurveyed(db: IDBDatabase, owner: string, chunk: string, t: number, at: ChunkSurvey): Promise<void> {
  if (at.revision === OPEN_GROUND) return putMany(db, META, [{ key: developKey(owner, chunk), value: { surveyed: at.surveyed, t } satisfies DevelopRow }])
  // A survey kept: a develop row of the same chunk goes, in the same transaction, so a claim that moved onto a survey (another tab, or
  // another device of yours, claimed first: §3.10a rule 3) is never read back as a develop, nor hands out a develop's grant.
  return new Promise((resolve, reject) => {
    const tx = db.transaction([SURVEYED, META], 'readwrite')
    tx.objectStore(SURVEYED).put({ rowKey: chunkRowKey(owner, chunk), owner, chunk, t, revision: at.revision, surveyed: at.surveyed } satisfies SurveyedRow)
    tx.objectStore(META).delete(developKey(owner, chunk))
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB write failed'))
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB write aborted'))
  })
}

export function writeInventory(db: IDBDatabase, owner: string, inv: Inventory): Promise<void> {
  return putMany(db, META, inventoryRows(owner, inv))
}
/**
 * The bag in a step under way (`meta` is its store): stored with what changed it, or neither is. `make` is asked once
 * storage's turn has come, for the bag as it may be stored then; null writes none. This device's entry never goes back
 * on what the row says (another tab may have counted since): its numbers only rise.
 */
export function putInventory(meta: IDBObjectStore, owner: string, make: () => Inventory | null): void {
  const had = meta.get(metaKey(owner, 'inventory'))
  had.onsuccess = () => {
    const inv = make()
    if (inv) for (const row of inventoryRows(owner, withOwnOf(inv, ((had.result as { value?: unknown } | undefined)?.value as Inventory | undefined)?.own))) meta.put(row)
  }
}
function withOwnOf(inv: Inventory, was: OwnEntry | undefined): Inventory {
  if (!inv.own || !was || was.d !== inv.own.d) return inv
  const most = (a: Record<string, number>, b: Record<string, number> | undefined): Record<string, number> => {
    const out = { ...a }
    for (const [k, n] of Object.entries(b ?? {})) if (typeof n === 'number' && n > (out[k] ?? 0)) out[k] = n
    return out
  }
  // With their numbers, the prizes another tab was given meanwhile: one without the other could be given again.
  const given = Array.isArray(was.given) ? [...new Set([...was.given.filter((k) => typeof k === 'string'), ...inv.own.given ?? []])] : inv.own.given
  return { ...inv, own: { ...inv.own, a: most(inv.own.a, was.a), s: most(inv.own.s, was.s), u: Math.max(inv.own.u, was.u || 0), ...(given ? { given } : {}) } }
}
/** The bag in a step of its own (putInventory), with `drops` floating for the same identity, if any, a row each: both or neither. */
export function writeBag(db: IDBDatabase, owner: string, make: () => Inventory | null, drops: readonly DropLike[] = []): Promise<void> {
  return inMeta(db, (meta) => {
    putInventory(meta, owner, make)
    for (const d of drops) meta.put({ key: dropRowKey(owner, d), value: d })
  })
}

/** What a drop row needs of a drop: its cell's key, its kind and when it evaporates (lib/terrain/quarry.ts Drop). */
interface DropLike { key: string; id: number; expires: number }

/** Where one drop is kept: its own row, `<owner>|drop|<cell>|<kind>|<evaporates>`, so carrying a few touches only theirs. */
export const dropRowKey = (owner: string, d: DropLike): string => `${owner}|drop|${d.key}|${d.id}|${d.expires}`
/** Every drop row of one identity, and none of anyone else's (nor the old one-row list, `<owner>|drops`). */
const dropRange = (owner: string): IDBKeyRange => IDBKeyRange.bound(`${owner}|drop|`, `${owner}|drop|\uffff`)

/**
 * The Quarry Charge's drops one identity has floating (lib/terrain/quarry.ts),
 * one row each (owner, 2026-12-03: picking up a few writes only those, not
 * every drop still floating, which made the frames drop with many left over):
 * kept on this device only, never published, so a reload within their ten
 * minutes finds them where they were. Read back raw: the caller tidies them
 * (quarry.ts tidyDrops). Drops an earlier build kept as one list
 * (`<owner>|drops`) are read too, and moved to rows of their own.
 */
export async function readDrops(db: IDBDatabase, owner: string): Promise<unknown> {
  const tx = db.transaction(META, 'readonly')
  const store = tx.objectStore(META)
  const [old, rows] = await Promise.all([
    request(store.get(metaKey(owner, 'drops'))) as Promise<{ value?: unknown } | undefined>,
    request(store.getAll(dropRange(owner))) as Promise<Array<{ value?: unknown }>>,
  ])
  const out = rows.map((r) => r.value)
  const list = Array.isArray(old?.value) ? old.value : null
  if (old) void moveOldDrops(db, owner, list ?? [], Date.now()).catch(() => { /* read again next time */ })
  return list ? [...list, ...out] : out
}

/**
 * The old one-row list moved to rows of their own, in one transaction: well-formed drops still floating only (one
 * evaporated is never copied into a row; the caller tidies again).
 */
function moveOldDrops(db: IDBDatabase, owner: string, list: readonly unknown[], now: number): Promise<void> {
  const ok = list.filter((d): d is DropLike => !!d && typeof d === 'object' && typeof (d as DropLike).key === 'string' && typeof (d as DropLike).id === 'number' && typeof (d as DropLike).expires === 'number' && (d as DropLike).expires > now)
  return changeDrops(db, owner, ok, [], true)
}

/** One transaction on the meta store: `f` with the store, resolved with what `f` returned once it is written; aborted by `f`, resolved all the same. */
function inMeta<T>(db: IDBDatabase, f: (store: IDBObjectStore, tx: IDBTransaction) => T): Promise<T> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(META, 'readwrite')
    let out: T
    tx.oncomplete = () => resolve(out)
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB write failed'))
    // No error: let go on purpose (carryDrops with nothing to carry), so nothing was written.
    tx.onabort = () => { if (tx.error) reject(tx.error); else resolve(out) }
    out = f(tx.objectStore(META), tx)
  })
}

/**
 * The drop rows `gone` names (evaporated, malformed, or collected here while a read was under way) deleted, asked of
 * each row as it is now, in one transaction. A row another tab wrote since the read is not among them: a drop is
 * carried only while its row is there (carryDrops), so it must never go for being unknown here.
 */
export function letGoDrops(db: IDBDatabase, owner: string, gone: (row: unknown) => boolean): Promise<void> {
  return inMeta(db, (store) => {
    const rows = store.getAll(dropRange(owner))
    rows.onsuccess = () => { for (const r of rows.result as Array<{ key: string; value?: unknown }>) if (gone(r.value)) store.delete(r.key) }
  })
}

/** Drop rows put and deleted, and the old list let go when asked: one transaction. */
function changeDrops(db: IDBDatabase, owner: string, add: readonly DropLike[], gone: readonly DropLike[], dropOld = false): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(META, 'readwrite')
    const store = tx.objectStore(META)
    for (const d of gone) store.delete(dropRowKey(owner, d))
    for (const d of add) store.put({ key: dropRowKey(owner, d), value: d })
    if (dropOld) store.delete(metaKey(owner, 'drops'))
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB write failed'))
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB write aborted'))
  })
}

/** New drops kept (a blast's), each in its own row. */
export function addDrops(db: IDBDatabase, owner: string, drops: readonly DropLike[]): Promise<void> {
  return drops.length ? changeDrops(db, owner, drops, []) : Promise.resolve()
}

/** Drops let go (evaporated, or found collected), their rows alone. */
export function removeDrops(db: IDBDatabase, owner: string, drops: readonly DropLike[]): Promise<void> {
  return drops.length ? changeDrops(db, owner, [], drops) : Promise.resolve()
}

/**
 * Drops carried, in one transaction (review of #952): their rows read as they are now, those still there handed to
 * `carry` (null in the place of one another tab carried or let go), and the inventory it gives back written as those
 * rows are deleted. So of two tabs holding one drop exactly one carries it (review of #1413), with what its row says it
 * stands for, and a crash can never leave a drop both carried and still floating. `carry` gives null to carry none:
 * nothing is written then; 'rows' to let only the rows go, for a field whose inventory is not this storage's to write
 * (it never read it). Touches only the drops named.
 */
export function carryDrops(db: IDBDatabase, owner: string, gone: readonly DropLike[], carry: (rows: unknown[]) => (() => Inventory) | 'rows' | null): Promise<void> {
  if (!gone.length) return Promise.resolve()
  return inMeta(db, (store, tx) => {
    const rows: unknown[] = gone.map(() => null)
    let left = gone.length
    gone.forEach((d, i) => {
      const get = store.get(dropRowKey(owner, d))
      get.onsuccess = () => {
        rows[i] = (get.result as { value?: unknown } | undefined)?.value ?? null
        if (--left) return
        const inv = carry(rows)
        if (!inv) { tx.abort(); return }
        for (const g of gone) store.delete(dropRowKey(owner, g))
        if (inv !== 'rows') putInventory(store, owner, inv)
      }
    })
  })
}

/**
 * What a smash brings back, kept while its answer is worked out (store/useQuarry.ts holdBack): one row, never drops yet.
 * `named`: its page holds its name (lib/claimRow.ts) for as long as it lives, so with the name free nobody waits for it
 * any more. An older app writes no such mark, and leaves it as it is.
 */
interface ReturnsRow { at: number; drops: Drop[]; named?: true }
const returnsKey = (owner: string, key: string): string => `${owner}|returns|${key}`
const returnsRange = (owner: string): IDBKeyRange => IDBKeyRange.bound(`${owner}|returns|`, `${owner}|returns|\uffff`)

/** Keep a smash's returns until its answer, in the step that takes its blocks away: landDrops floats them, letGoReturns forgets them. */
export function putReturns(meta: IDBObjectStore, owner: string, key: string, drops: readonly Drop[], at: number, named: boolean): void {
  meta.put({ key: returnsKey(owner, key), value: { at, drops: [...drops], ...(named ? { named: true as const } : {}) } satisfies ReturnsRow })
}
/** The same in a step of its own, for a field that stores no blocks. */
export function holdReturns(db: IDBDatabase, owner: string, key: string, drops: readonly Drop[], at: number, named = false): Promise<void> {
  return inMeta(db, (store) => putReturns(store, owner, key, drops, at, named))
}

/** Returns still waiting for their answer at `at`, the page that asked still open: no other page takes them for left (floatOldReturns). `named`: it holds their name now (ReturnsRow). */
export function keepReturns(db: IDBDatabase, owner: string, key: string, at: number, named = false): Promise<void> {
  return inMeta(db, (store) => {
    const get = store.get(returnsKey(owner, key))
    get.onsuccess = () => { const row = get.result as { key: string; value: ReturnsRow } | undefined; if (row) store.put({ ...row, value: { ...row.value, at, ...(named ? { named: true } : {}) } }) }
  })
}

/** A smash that compiled: its returns forgotten, those another page floated meanwhile too (this page slept through its answer). */
export function letGoReturns(db: IDBDatabase, owner: string, key: string, drops: readonly DropLike[]): Promise<void> {
  return inMeta(db, (store) => {
    store.delete(returnsKey(owner, key))
    for (const d of drops) store.delete(dropRowKey(owner, d))
  })
}

/** A smash whose answer is not known yet, written in the same step as its blocks go: a page gone before the prize is stored leaves this, and the next one works the answer out (lib/blueprint/smashLeft.ts). */
export interface SmashNote {
  id: string
  owner: string
  size: [number, number, number]
  cells: Uint16Array
  /** The arrangement's low corner, and where its prize waits: cyberspace gibsons (decimal strings). */
  lo: { x: string; y: string; z: string }
  at: { x: string; y: string; z: string; plane: number }
  made: number
  /** Whether it was struck while Live, so that the relay has a say in its answer. */
  live: boolean
  /** The returns kept for it (holdReturns), which a prize replaces. */
  returns?: string
}
const smashKey = (owner: string, id: string): string => `${owner}|smash|${id}`
const smashRange = (owner: string): IDBKeyRange => IDBKeyRange.bound(`${owner}|smash|`, `${owner}|smash|\uffff`)
export function putSmash(meta: IDBObjectStore, n: SmashNote): void { meta.put({ key: smashKey(n.owner, n.id), value: n }) }
export function readSmashes(db: IDBDatabase, owner: string): Promise<SmashNote[]> {
  return inMeta(db, (store) => {
    const out: SmashNote[] = []
    const rows = store.getAll(smashRange(owner))
    rows.onsuccess = () => { for (const r of rows.result as Array<{ value: SmashNote }>) out.push(r.value) }
    return out
  })
}
/** A smash answered: its note goes, and with `won` the returns kept for it in the same step. */
export function settleSmash(db: IDBDatabase, n: SmashNote, won: boolean): Promise<void> {
  return inMeta(db, (store) => {
    store.delete(smashKey(n.owner, n.id))
    if (won && n.returns) store.delete(returnsKey(n.owner, n.returns))
  })
}

/**
 * Returns kept by `before` or earlier whose answer never came (the page closed first), floated: their drops become
 * rows in the same transaction. `mine` names those this page still works on, `left` those whose page is known to be
 * gone, however lately they were kept. Gives the drops floated, when the oldest one left was kept (null with none), and
 * which of those left have a page that holds their name (ReturnsRow).
 */
export function floatOldReturns(db: IDBDatabase, owner: string, before: number, now: number, mine: ReadonlySet<string>, left?: ReadonlySet<string>): Promise<{ drops: Drop[]; next: number | null; named: string[] }> {
  return inMeta(db, (store) => {
    const out: { drops: Drop[]; next: number | null; named: string[] } = { drops: [], next: null, named: [] }
    // Those of a smash still to be answered wait for it.
    const asked = new Set<string | undefined>()
    const notes = store.getAll(smashRange(owner))
    notes.onsuccess = () => { for (const n of notes.result as Array<{ value: SmashNote }>) asked.add(n.value.returns) }
    const rows = store.getAll(returnsRange(owner))
    rows.onsuccess = () => {
      for (const r of rows.result as Array<{ key: string; value?: Partial<ReturnsRow> }>) {
        const key = r.key.slice(returnsKey(owner, '').length)
        if (mine.has(key)) continue
        if (asked.has(key)) { out.next = Math.min(out.next ?? now, now); continue }
        const at = typeof r.value?.at === 'number' ? r.value.at : 0
        if (at > before && !left?.has(key)) { out.next = Math.min(out.next ?? at, at); if (r.value?.named === true) out.named.push(key); continue }
        for (const d of tidyDrops(r.value?.drops, now)) { store.put({ key: dropRowKey(owner, d), value: d }); out.drops.push(d) }
        store.delete(r.key)
      }
    }
    return out
  })
}

/**
 * A smash's drops kept, in one transaction: the new ones in rows of their own, and those that join one already floating
 * put into its row as it is now. One another tab carried meanwhile is not there to join: the row is these blocks alone.
 * `kept` says whether a drop to join has a row at all (one in memory only is joined as it is there). `returns` are the
 * returns these were kept as until now: gone with this, and with none there any more (another page floated them)
 * nothing is written.
 */
export function landDrops(db: IDBDatabase, owner: string, add: readonly Drop[], joins: readonly DropJoin[], kept: (d: Drop) => boolean, returns?: { key: string; saved: () => boolean }): Promise<void> {
  return inMeta(db, (store) => {
    const land = (): void => {
      for (const d of add) store.put({ key: dropRowKey(owner, d), value: d })
      for (const j of joins) {
        const key = dropRowKey(owner, j.was)
        const get = store.get(key)
        get.onsuccess = () => {
          const there = (get.result as { value?: Drop } | undefined)?.value
          const now = joinDrops(there ?? (kept(j.was) ? { ...j.was, n: 0, salvaged: undefined, cells: undefined } : j.was), j.more, j.expires)
          store.delete(key)
          store.put({ key: dropRowKey(owner, now), value: now })
        }
      }
    }
    if (!returns) { land(); return }
    const key = returnsKey(owner, returns.key)
    const get = store.get(key)
    get.onsuccess = () => {
      if (!get.result && returns.saved()) return
      store.delete(key)
      land()
    }
  })
}

/** Every drop of one identity replaced by these, in one transaction (the rows read and rewritten: not for a pickup). */
export async function writeDrops(db: IDBDatabase, owner: string, drops: readonly DropLike[]): Promise<void> {
  const keys = await request(db.transaction(META, 'readonly').objectStore(META).getAllKeys(dropRange(owner))) as string[]
  const keep = new Set(drops.map((d) => dropRowKey(owner, d)))
  return new Promise((resolve, reject) => {
    const tx = db.transaction(META, 'readwrite')
    const store = tx.objectStore(META)
    for (const k of keys) if (!keep.has(k)) store.delete(k)
    for (const d of drops) store.put({ key: dropRowKey(owner, d), value: d })
    store.delete(metaKey(owner, 'drops'))
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB write failed'))
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB write aborted'))
  })
}

/** The charges one identity has burning, raw: the caller tidies them (quarry.ts tidyKeptCharges). */
export async function readCharges(db: IDBDatabase, owner: string): Promise<unknown> {
  const row = await request(db.transaction(META, 'readonly').objectStore(META).get(metaKey(owner, 'charges'))) as { value?: unknown } | undefined
  return row?.value
}

/**
 * Change the charges row in one transaction, from the row as stored now (another tab may have written it since this one
 * read it). `f` gets the stored list and gives the new one, or null to leave it. Resolves to what `f` returned.
 */
function updateCharges<T>(db: IDBDatabase, owner: string, f: (stored: unknown[]) => { next: unknown[] | null; out: T }, bag?: () => Inventory | null): Promise<T> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(META, 'readwrite')
    const store = tx.objectStore(META)
    const key = metaKey(owner, 'charges')
    let out: T
    const get = store.get(key)
    get.onsuccess = () => {
      const v = (get.result as { value?: unknown } | undefined)?.value
      const r = f(Array.isArray(v) ? v : [])
      out = r.out
      if (r.next) store.put({ key, value: r.next })
      if (bag) putInventory(store, owner, bag)
    }
    tx.oncomplete = () => resolve(out)
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB write failed'))
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB write aborted'))
  })
}

/** Keep a charge just armed beside the others burning, and in the same step the bag without it (`bag`, putInventory). */
export function addCharge(db: IDBDatabase, owner: string, charge: KeptCharge, bag?: () => Inventory | null): Promise<void> {
  return updateCharges(db, owner, (stored) => ({ next: [...stored.filter((c) => (c as KeptCharge | null)?.key !== charge.key), charge], out: undefined }), bag)
}

/** How long a tab that set a charge off has it to itself, ms: gone before its blast is stored, the charge is any tab's again. */
export const CLAIM_MS = 5000
interface Claimed { key?: unknown; claim?: { by?: unknown; at?: unknown } }

/**
 * A charge's fuse is over in the tab named `by`: it is that tab's to blast (`ours`), and still in the row until its blast
 * is stored (chargeSpent). `theirs`: another tab has it just now; `gone`: it went off, or out.
 */
export function claimCharge(db: IDBDatabase, owner: string, key: string, by: string, now: number): Promise<'ours' | 'theirs' | 'gone'> {
  return updateCharges<'ours' | 'theirs' | 'gone'>(db, owner, (stored) => {
    const at = stored.findIndex((c) => (c as Claimed | null)?.key === key)
    if (at < 0) return { next: null, out: 'gone' }
    const claim = (stored[at] as Claimed).claim
    if (claim && claim.by !== by && typeof claim.at === 'number' && Math.abs(now - claim.at) < CLAIM_MS) return { next: null, out: 'theirs' }
    return { next: stored.map((c, i) => (i === at ? { ...(c as object), claim: { by, at: now } } : c)), out: 'ours' }
  })
}

/** A charge out of the row in the very step that stores its blast (chunkStore.ts StepRow): only while no other tab has it. */
export function chargeSpent(owner: string, key: string, by: string): StepRow {
  return {
    key: metaKey(owner, 'charges'),
    take: (value) => {
      const stored = Array.isArray(value) ? value as Array<Claimed | null> : [], c = stored.find((l) => l?.key === key)
      return !c || (c.claim && c.claim.by !== by) ? null : { next: stored.filter((l) => l !== c) }
    },
  }
}

/** Take a charge out of the row, by key, in one transaction: true when it was there. One that blasts goes with its blast instead (chargeSpent). */
export function takeCharge(db: IDBDatabase, owner: string, key: string): Promise<boolean> {
  return updateCharges(db, owner, (stored) => {
    const left = stored.filter((c) => (c as KeptCharge | null)?.key !== key)
    return left.length === stored.length ? { next: null, out: false } : { next: left, out: true }
  })
}

/**
 * Fold: write a chunk's layer and remove the ops it now holds, in one
 * transaction, so a crash leaves either the old layer and its ops or the new
 * layer alone, never a gap.
 */
export function foldChunk(db: IDBDatabase, owner: string, chunk: string, layer: Layer, folded: number[], t: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction([LAYERS, OPS], 'readwrite')
    tx.objectStore(LAYERS).put({ rowKey: chunkRowKey(owner, chunk), owner, chunk, layer, t } satisfies LayerRow)
    const ops = tx.objectStore(OPS)
    for (const seq of folded) ops.delete(opKey(owner, seq))
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB fold failed'))
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB fold aborted'))
  })
}

/**
 * The cells a swarm pod's strikes destroyed in one chunk (DESIGN-2026-12-16 §1.5), kept on this device only, never
 * published: `<owner>|destroyed|<chunk>`, a list of cell indices. The survey card's "you mined" leaves them out
 * (lib/terrain/assay.ts minedBlocks), since your layer cannot tell a mined cell from a destroyed one. On another device
 * they read as mined, which costs nothing.
 *
 * Written as `{ cells, real: true }`: this build's. A strike made under a preview's swarm grant is tagged as well,
 * `grant: true` (once a chunk's row has it, it keeps it): those cells are kept on the device too (owner, 2026-12-17: a
 * reload keeps the craters) but must never be published. A bare list is an older preview build's, whose grant strikes
 * were written too. Both hold a preview origin (anyDestroyedKept); a real strike's alone does not.
 */
export const destroyedKey = (owner: string, chunk: string): string => `${owner}|destroyed|${chunk}`

/** The destroyed cells kept for a chunk, or an empty list; and whether a strike under the preview grant made any. */
export async function readDestroyedRow(db: IDBDatabase, owner: string, chunk: string): Promise<{ cells: number[]; grant: boolean }> {
  const row = await request(db.transaction(META, 'readonly').objectStore(META).get(destroyedKey(owner, chunk))) as { value?: unknown } | undefined
  return destroyedRow(row?.value)
}

function destroyedRow(v: unknown): { cells: number[]; grant: boolean } {
  const list = Array.isArray(v) ? v : v && typeof v === 'object' && Array.isArray((v as { cells?: unknown }).cells) ? (v as { cells: unknown[] }).cells : []
  const grant = !!v && typeof v === 'object' && !Array.isArray(v) && (v as { grant?: unknown }).grant === true
  return { cells: list.filter((c): c is number => Number.isInteger(c) && c >= 0 && c < 32768), grant }
}

/** The destroyed cells kept for a chunk, or an empty list. */
export async function readDestroyed(db: IDBDatabase, owner: string, chunk: string): Promise<number[]> {
  return (await readDestroyedRow(db, owner, chunk)).cells
}

/**
 * The preview grant's aiming wall, per identity (store/useTerrain.ts markWall): the cells it filled and the block it
 * left in each, `<owner>|swarm-wall`, next to the copy in localStorage. Kept here so a reload never lets the wall be
 * mined into blocks when localStorage was refused or cleared, and so the device stays held (anyDestroyedKept).
 */
export const swarmWallKey = (owner: string): string => `${owner}|swarm-wall`
export type SwarmWallRow = Record<string, Array<[number, number]>>

export async function readSwarmWall(db: IDBDatabase, owner: string): Promise<SwarmWallRow> {
  const row = await request(db.transaction(META, 'readonly').objectStore(META).get(swarmWallKey(owner))) as { value?: unknown } | undefined
  const v = row?.value as { chunks?: unknown } | undefined
  const out: SwarmWallRow = {}
  if (!v || typeof v.chunks !== 'object' || !v.chunks) return out
  for (const [chunk, cells] of Object.entries(v.chunks as Record<string, unknown>)) {
    if (!Array.isArray(cells)) continue
    out[chunk] = cells.filter((c): c is [number, number] => Array.isArray(c) && Number.isInteger(c[0]) && Number.isInteger(c[1]))
  }
  return out
}

/** Keep the wall's cells (all of them, as they now stand). The row stays, emptied, once a wall was ever built: it holds. */
export function writeSwarmWall(db: IDBDatabase, owner: string, chunks: SwarmWallRow): Promise<void> {
  return putMany(db, META, [{ key: swarmWallKey(owner), value: { grant: true, chunks } }])
}

/** Left once a preview held a material, or the blocks given to make them: this device stays held (anyDestroyedKept) with localStorage cleared. */
const MADE_HELD = '|made-held'
export function writeMadeHeld(db: IDBDatabase, owner: string): Promise<void> {
  return putMany(db, META, [{ key: `${owner}${MADE_HELD}`, value: true }])
}

/**
 * Whether any identity on this device kept something the preview's swarm grant made, what lib/swarm/swarmGrant.ts
 * scanSwarmLeftovers looks for on a preview host: destroyed cells of a strike under the grant (tagged `grant`, or an
 * older preview build's bare list), or the grant's aiming wall. Then the device stays held even with localStorage
 * cleared (review of 475faa81). A real strike's (tagged `real` alone) is no leftover.
 */
export async function anyDestroyedKept(timeoutMs: number = OPEN_TIMEOUT_MS): Promise<boolean> {
  const db = await openTerrainDb(timeoutMs)
  try {
    const keys = (await request(db.transaction(META, 'readonly').objectStore(META).getAllKeys()) as IDBValidKey[])
      .filter((k): k is string => typeof k === 'string' && (k.includes('|destroyed|') || k.endsWith('|swarm-wall') || k.endsWith(MADE_HELD)))
    for (const k of keys) {
      if (k.endsWith('|swarm-wall') || k.endsWith(MADE_HELD)) return true
      const row = await request(db.transaction(META, 'readonly').objectStore(META).get(k)) as { value?: unknown } | undefined
      const v = row?.value
      const tagged = v && typeof v === 'object' && !Array.isArray(v) ? v as { real?: unknown; grant?: unknown } : null
      if (!tagged || tagged.real !== true || tagged.grant === true) return true
    }
    return false
  } finally { db.close() }
}

/** Keep these destroyed cells of a chunk, with those kept already; `grant` when a strike under the preview grant made any (a row that has it keeps it). */
export function writeDestroyed(db: IDBDatabase, owner: string, chunk: string, cells: Iterable<number>, grant = false): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction([META], 'readwrite'), meta = tx.objectStore(META), key = destroyedKey(owner, chunk)
    const got = meta.get(key)
    got.onsuccess = () => {
      const kept = destroyedRow((got.result as { value?: unknown } | undefined)?.value)
      const all = [...new Set([...kept.cells, ...cells])]
      meta.put({ key, value: grant || kept.grant ? { cells: all, real: true, grant: true } : { cells: all, real: true } })
    }
    tx.oncomplete = () => resolve()
    tx.onerror = tx.onabort = () => reject(tx.error ?? new Error('IndexedDB write failed'))
  })
}
