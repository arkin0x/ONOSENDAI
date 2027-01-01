/**
 * useTerrain.ts - TERRAIN: blocks in cyberspace, and the mode that walks them.
 *
 * Two things live here.
 *
 * THE FIELD (always, for the identity on screen). The chunks you surveyed
 * near your avatar, with your changes over their generated ground, are kept
 * loaded and drawn in every mode (scene/TerrainLayer.tsx), and WALK walks on
 * them (lib/terrain/walls.ts gives their faces to WALK's walls). A chunk
 * (aligned h5, 32 cubed, one block a gibson) is empty until SURVEY fills it
 * with DECK-0009's ground (lib/terrain/generate.ts). Everything is kept per
 * identity in IndexedDB (lib/terrain/terrainDb.ts; arkinox 2026-11-19: all
 * local data per npub): the op log of your changes, folded into layers as
 * DECK §5.5 planes (lib/terrain/layer.ts), the chunks surveyed, the
 * inventory. Each chunk you surveyed keeps the
 * ground revision it was first surveyed at (DECK-0009 §3.10, §7.5;
 * lib/terrain/groundRevision.ts), so its ground never shifts under a
 * build: groundFor gives any chunk's ground at the revision you see it at.
 * A chunk whose base is open ground (DECK-0009 §3.10a: a develop came first)
 * draws every cell nobody changed empty, and mining there gives only blocks
 * someone placed. DEVELOP (develop, the explicit action on SURVEY's hold)
 * makes one where nothing is claimed, and a first claim on a plot you see
 * developed develops it too (§3.10a rule 2). A develop is kept on this
 * device where earlier builds do not look (lib/terrain/terrainDb.ts), and
 * a claim never changes. In your own home, a chunk you have not claimed
 * waits for your SURVEY or DEVELOP: nobody else's claim decides it once
 * you build there, so nothing is claimed for you by a placed block. Changes
 * in a plane of yours at a ground this build does not know are refused
 * (lockedHere). While LIVE, each chunk's changes are
 * shared as this device's block layer, and other builders' layers near you
 * are read and stacked with yours (store/terrainShare.ts, DECK-0009 §5 to
 * §7, the Stack); LOCAL shares nothing.
 *
 * TERRAIN THE MODE (owner, 2026-11-24: "I basically just want terrain mode
 * to be a normal WALK mode, but it has tools to survey and interact with
 * blocks ... The blocks should be a part of cyberspace just like any
 * shard"). It is a mode of the pad (store/modeOrder.ts, store/padMode.ts),
 * and the build bar's TERRAIN and T while building open it too. It IS WALK:
 * the same movement, camera, gravity, fluid walk and chain publishing, at a
 * gibson's zoom, with the block tools on top (terrain/TerrainView.tsx:
 * SURVEY, MINE, PLACE, the block cursor, the hotbar and the bag). The chain
 * follows you because it is WALK, which reverses the first version's "the
 * builder's body does not move your chain" (decision D7), at the owner's
 * word. Mining and placing still ask the reach rule (DECK-0009 §6.2), from
 * where the walk has taken you.
 */

import { fitName, madeName, nextFit, salvageState, type SalvagedAt, type SalvageTier, type SalvageTool } from '../lib/salvage/salvage'
import { salvageGranted } from '../lib/salvage/salvageGrant'
import type { PadMode } from './padMode'
import { create } from 'zustand'
import { rideUnderWay } from './rideRun'
import { savedLocal, useCyberspace, type CyberspaceState, ownStand } from './useCyberspace'
import { airPlacing, hintAirOff } from './airSwitch'
import { useShards } from './useShards'
import { crossingIntoGo } from './placeCrossing'
import { setCardSlots } from './useBlueprints'
import { useWalk } from './useWalk'
import { useBlueprintTool } from './useBlueprintTool'
import { walkLookDirection } from './walkFluid'
import { BRIEF_TOAST_MS, useToast } from './useToast'
import { setTerrainWalls } from './walkWalls'
import { escapeState } from '../lib/ships/ultrasurvey'
import { PAD_FULL, PAD_MAX_BLOCKS, SHIP_IN_WAY, layoutAt, layoutCount, layoutWith, padAreaAt, padWall, shipTakes, type PadLayout, type PadSpot } from '../lib/ships/workPad'
import { takeSceneTaps, usePad } from './usePad'
import { CELLS, chunkOf, chunkKey, parseChunkKey, type ChunkBase } from '../lib/terrain/coords'
import { RING, TerrainWorld, REACH, type Change, type ChunkSlot } from '../lib/terrain/world'
import { applyLayer, encodeLayer, layerRevision, rebaseBlocks, type Layer } from '../lib/terrain/layer'
import type { GroundFacts } from '../lib/terrain/assay'
import { generateChunk } from '../lib/terrain/blocksClient'
import { workersNow } from '../lib/terrain/fieldWorkers'
import type { GroundAnswer } from '../lib/terrain/makeBlocksClient'
import { hardnessFolded } from '../lib/terrain/generate'
import { OPEN_GROUND, groundWriteRevision, isGroundRevision, type BaseGround, type GroundRevision } from '../lib/terrain/groundRevision'
import { firstClaimGround, inHome, mayDevelop } from '../lib/terrain/blockLayer'
import { EMPTY, blockName, inMadeRange, isMade, kindId, solid as isSolid } from '../lib/terrain/blocks'
import { MATERIALS_RELEASED, materialsSwitched } from '../lib/materials/released'
import { withMaterialKit } from '../lib/materials/materialGrant'
import { terrainWallItems, wallsHeld } from '../lib/terrain/walls'
import {
  coresBack, coresSpent, testCoresOf, wellCoresOf, withCoreGrant, withTestCoresClamped, AURORA_ID, MARKER_ID, isMarker, markersHeld, COMPILER_ID, FOLD_AT, HOTBAR_SLOTS, POD_ID, QUARRY_ID, QUARRY_PLUS_ID, chargesOf, chargesPlusOnBar, aurorasHeld, isAurora, carriedInto, isPod, isShip, ownsShip, shipsOpened, withBuiltShip, withShip, withBuiltVoidsiren, withoutGrantedShips, missilesHeld, ownsPod, spentMissile, roundsHeld, spentRounds, ammoCansHeld, openedCan, withAmmoCans, withMissiles, withPod, withoutPod, emptyInventory, isCompiler, isHammer, isQuarry, withHammer, HAMMER_ID, openTerrainDb, placeable, readOwner, slotsFromNewer, withCharges, withChargesPlus, withCompiler, withoutCompiler, writeSurveyed, readDestroyedRow, readSwarmWall, writeDestroyed, writeMadeHeld, writeSwarmWall, writeBag, putInventory,
  type ChunkSurvey, type Inventory, type OpRow,
} from '../lib/terrain/terrainDb'
import { foldStored, onChunkNote, readChunk, writeEdits, type CellEdit, type ChunkEdits, type EditsKept, type FoldAsk, type Owed, type PutRows, type StepRow } from '../lib/terrain/chunkStore'
import { attachHeld, emptiedSlot, freeSlot, movedSlot, slotForShip, slotEmpty, slotOf, withHeld, withSlotId, type HeldEntry } from '../lib/terrain/hotbarSlots'
import { compilerGranted, previewHost } from '../lib/blueprint/devGrant'
import { shipGranted } from '../lib/ships/shipGrant'
import { shipReleased } from '../lib/ships/released'
import { SHIP_KINDS, shipByItem, type ShipKind } from '../lib/ships/shipDef'
import { AMMO_CAN_ROUNDS } from '../lib/ships/ammoCan'
import { TEST_MISSILES, markSwarmHeld, whenSwarmScanned, noteForcedLocal, noteGrantBar, swarmAskedThisVisit, swarmGranted, swarmLocalDone, takeForcedLocal, takeGrantBar } from '../lib/swarm/swarmGrant'
import { flareBlockOfSlot, flareSlotOf, isFlareSlot } from '../lib/flare/flareItem'
import { VOIDSIREN_ID, isVoidsiren, noteVoidsirenBar, withCovered, withVoidsiren, withoutCovered } from '../lib/voidsiren/item'
import { flaresHeld } from '../lib/flare/flareGrant'
import { lightFlare, ownFlareAt, putOutFlare, setFlareSay } from './useFlares'
import { ownAuroraStandingAt, pickUpAurora, placeAurora, setAuroraSay } from './useAuroras'
import { beginMarkerPlacing, ownMarkerStandingAt, pickUpMarker, setMarkerSay } from './useMarkers'
import { beginWellPlacing, cancelWellPlacing, ownWellStandingAt, pickUpWell, setWellCores, setWellItems, setWellSay, useGravityWells } from './useGravityWells'
import { isWellItem, wellItemById, wellItemOfCores, wellItemsOpen } from '../lib/gravityWell/wellItem'
import { withWellKit } from '../lib/gravityWell/wellKit'
import { wellsGranted } from '../lib/gravityWell/wellGrant'
import { CORE_BLOCK } from '../lib/gravityWell/wellRules'
import type { Plane } from 'cyberspace-core'
import type { Position, ViewAxes } from '../lib/space'
import { deltaFromInventory, deltaOf, emptyDelta, emptyRecord, inventoryFrom, withDelta, withoutDelta, type InventoryDelta } from '../lib/inventoryRecord'
import type { RayHit } from '../lib/terrain/raycast'
import { airProblem, bodyCells, placeTarget, type Cell } from '../lib/terrain/airPlace'
import {
  aboutToLetGo, addExplicit, applyCarried, connectShareHost, explicitAfter, explicitCells, explicitKnown, fieldClosing, liveChanged, noteChange, noteChanges, noteMove, owesShown, oweStored, othersRevision, othersSurveys, planeLocked, prepareChunk, publishedPlane, rereadRow, READ_RING, identityLeaving, fieldKept,
  baseShown, drawAhead, drawLook, readNear, sharedKeys, shownFromBase, shownFromYourOtherDevice, shownRevision, surveyedForYou, terrainClosed, terrainOpened, viewOf, yourOthersHere, NEWER_NEEDED,
  authorClaims, chunkRead, homeOwnerHere, rewrittenDevelop, saidAtByYourOthers, saidByYourOthers, takenBy, shownFromCopy, cellAuthor, othersHomeHere,
} from './terrainShare'
import { loadBuilder, releaseBuilderDb } from '../lib/terrain/builderKey'
import { quarryHooks } from './quarryHooks'
import { GRIEF_RULE } from '../lib/swarm/swarmRules'
import { terrainCursor } from '../lib/terrain/terrainCursor'
import { blastChunkBases, exactOffset } from '../lib/terrain/quarry'
import './terrainShareLive'
import { noteMining } from './miningStats'
import { noteDug, stayWallFor } from '../terrain/stayLock'
import { rareKindsIn, sweptAlready, sweptBy } from '../lib/feats/ground'
import { flushInventorySoon, inventoryRecordFor, loadedInventory, noteDelta, holdPrize, noteInventory, nudgeInventory, onInventoryMerged, prizeGiven, recordDrives, recordHeldPrize, syncedInventory, untied, type Tied } from './inventorySync'
import { LOOK_LINGER_MS, lookCentre, lookKeeps, lookRing, type LookHeld } from '../terrain/lookCentre'
import { TOUR_BUILDS_NOTHING, tourBuildsNothing } from './tourBuilds'
import { pulseSlot } from '../terrain/slotPulseState'
import { ahead, beside, chunkDist, chunkRank, fullMax, fullOffsets, meshWanted, pathOffsets, setFullFit } from '../terrain/ahead'
import { groundPath, setGroundPending } from './groundAhead'
import { wallsNear, wallsStillHold, type WallsGiven } from '../terrain/wallsHold'
import { fieldRing } from '../terrain/fieldRing'
import { preloadSfx, preloadToolSfx, sfx } from '../lib/sfx'
import { loosenLine, takeRule } from '../lib/hammer/hammerRules'
import { HIT_IMPACT_MS } from '../lib/blueprint/hammerAnim'
import { startToolHit } from '../terrain/toolHit'
import { noteStuck } from './useLooseFx'
import { armHammerGlow } from './hammerGlow'
import { noteTake } from './hammerFind'
import { COMPILER_CLANG, HAMMER_CLANG, rareSoundOf } from '../lib/sfxFiles'

/** How long a message stays on screen, ms. */
export const MESSAGE_MS = 3200

/** Said when the Hammer is picked up with no hotbar slot free (store/hammerFind.ts): where it is. */
export const HAMMER_IN_BAG = 'The Hammer is in your bag.'

/**
 * How many chunks round you the surveyed ones (yours, and others' read from the
 * relay) were loaded, drawn and walkable, on each axis: the relay's ring. Now
 * the field holds the device's ring (terrain/fieldRing.ts fieldRing, this at the
 * least): the chunks past this one load from the device alone, as the look
 * centre's do (build forLook), and only this ring's are yours to publish from.
 */
export const DRAW_RING = READ_RING

/** Past this many gibsons from the field's origin, the field starts again round you: numbers stay exact. */
const FAR = 2 ** 30

/**
 * The field's frame is cyberspace's own: a cell is named by its cs offset
 * from the field's origin, and the "view" axes are the identity, so a ray hit
 * (lib/terrain/raycast.ts) is in cs offsets too.
 */
const CS_AXES: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } }

/** A change not folded yet. `state`: on its way to storage, or not stored (no storage then, or it failed) and tried again with the fold; absent once stored. */
interface PendingChange {
  seq: number
  change: Change
  state?: 'flight' | 'lost'
  edit?: CellEdit
  /** It paid a block owed (putBagRight), and is not placed. */
  paid?: boolean
  /** What the change did to the bag, `[block, n]`: undone when it is refused. */
  bag?: readonly [number, number] | null
  /** Refused: it is never stored. */
  out?: boolean
  /** The count of what it did to the bag, which waits for it. */
  tied?: Tied
}

/** The blocks this device holds for the identity on screen. */
export interface TerrainSession {
  owner: string
  plane: number
  world: TerrainWorld
  /** Changes per chunk not yet folded: seq and the change. */
  pending: Map<string, PendingChange[]>
  /** The mark of each layer in `layers` as read or folded here (chunkStore.ts stampOf): another tab's fold changes it. */
  stamps?: Map<string, string>
  /** What else came into the bag or went out of it with something not stored yet: drops picked up, a charge armed (bagFor). */
  apart?: Set<InventoryDelta>
  /** The bag as another field took this one's place: what this one still stores goes in with it (settleField). */
  bag?: Inventory
  /** Writes under way that something in the bag waits for. */
  flying?: Set<Promise<unknown>>
  /** Pickups storage refused so far: `last` tries once more as the field closes, `never` puts the drops back where they were. */
  open?: Set<{ last: () => Promise<unknown>; never: () => void }>
  /** Blocks a refused change still owes, when they were gone from the bag already: the next one placed pays (putBagRight). */
  debt?: Map<number, number>
  /** How many writes failed in a row, and the next try after one (tryAgain). */
  storeFails?: number
  storeTimer?: { at: number; id: ReturnType<typeof setTimeout> }
  /** Full chunks being folded: one fold at a time each, however many changes land meanwhile. */
  folding?: Set<string>
  /** Changes waited for until all of them are stored (blocksStored). */
  landing?: Array<[PendingChange[], () => void]>
  /** Told when changes of theirs are refused: their places in the batch (whenTaken). */
  watching?: Array<[PendingChange[], (no: ReadonlySet<number>) => void]>
  /** Layers folded so far, by chunk. */
  layers: Map<string, Layer>
  /** Every chunk this identity has surveyed, by key (the coordinate): the lookup that finds them wherever you are. */
  surveyedKeys: Set<string>
  /** Each surveyed chunk's ground revision and first survey's date (DECK-0009 §7.5): kept from its first survey on. */
  revisions: Map<string, ChunkSurvey>
  /** Chunks whose stored layer this build cannot read: drawn as the bare ground and never folded, so the layer is never overwritten. */
  unreadable: Set<string>
  /** Chunks drawn without what is stored of them, which could not be read: never shared so, or the layer would miss it (terrainShareHost read). */
  unread?: Set<string>
  /** Chunks this identity claimed at a stored revision this build does not know (terrainDb.ts storedRevision): not drawn as yours, never written. */
  unknown: Set<string>
  /** Chunks being read and generated. */
  building: Set<string>
  nextSeq: number
  db: IDBDatabase | null
  /** Bumped by every change to the blocks the field holds. */
  version: number
  /** What the identity kept is read (the inventory, the surveyed list). */
  ready: Promise<void>
  /**
   * What it kept, as TERRAIN's inventory in memory stands to it: 'loading'
   * while the saved inventory is still being read (the inventory in memory is
   * then the field before's, and the read overwrites it), 'ready' once read,
   * 'memory' while IndexedDB has not opened (kept in memory, and stored once
   * it opens: STORAGE THAT OPENS LATE below). Absent counts as ready (a field
   * made by hand, in tests).
   */
  kept?: 'loading' | 'ready' | 'memory'
  /** While 'memory': what this visit did that is not stored. */
  unsaved?: Unsaved
}

/** What a field did while its storage had not opened, beside its changes (`pending`) and claims. */
interface Unsaved {
  /** What mining, placing and pickups did to the bag: recorded only once the blocks are stored, or a visit that never is would leave a block in the bag and in the ground. */
  bag: InventoryDelta
  salvaged: SalvagedAt[]
  /** The prizes taken, and what each gave: made of blocks that are not stored either, so recorded with them, or the page closed would leave both. */
  prizes: Array<{ key: string; gave: InventoryDelta }>
  /** The bag when storage was given up on. */
  from: Inventory
  /** The bag when its field left the screen. */
  left?: Inventory
  /** The storage, open, while the changes go in (the field gets it once they are). */
  db?: IDBDatabase
  /** The grounds the changes are checked against, by chunk. */
  grounds?: Map<string, { blocks: Uint8Array; revision: BaseGround }>
}

/** Whether a field's saved inventory is read (or there is none to read), so TERRAIN's inventory in memory is its own. */
export const fieldLoaded = (s: Pick<TerrainSession, 'kept'> | null): boolean => !!s && s.kept !== 'loading'

/** The field, or null before one is made (by syncTerrain). */
export let terrainSession: TerrainSession | null = null

/** For tests: replace the field. */
export function setTerrainSession(s: TerrainSession | null): void {
  if (!s) unsavedFields.clear()
  terrainSession = s
}

/** TO SLOT before the saved hotbar is read. */
export const HOTBAR_LOADING = 'Your hotbar is still loading.'
/** TO SLOT's answer when a later version of ONOSENDAI kept this hotbar's slots. */
export const HOTBAR_NEWER = 'A newer ONOSENDAI saved this hotbar. Reload to change its slots.'

/** The zoom TERRAIN found, given back when it closes. */
let zoomBefore: number | null = null

export interface TerrainState {
  active: boolean
  /** Reading what this device kept and generating the chunks round you. */
  loading: boolean
  inventory: Inventory
  /** A message under the cross, or null. Its slot is always there, so nothing moves. */
  message: string | null
  /** The inventory sheet is open. */
  sheet: boolean
  /** Chunks being surveyed now, by key. */
  surveying: string[]
  /** Changes waiting in the log (not yet folded into layers). */
  waiting: number
  /**
   * How many times this page has seen each of these done (the tutorial's
   * blocks steps wait on them: tutorial/terrainRoute.ts): a chunk
   * surveyed, a block mined, one placed, a hotbar slot picked.
   */
  tally: { surveyed: number; mined: number; placed: number; picked: number }

  /** TERRAIN on: WALK with the block tools (store/padMode.ts enterTerrainMode is the pad's way in). */
  /** `noFall`: opened by the app itself, not a press (useWalk enter). */
  enter: (opts?: { noFall?: boolean }) => Promise<void>
  /**
   * TERRAIN off, everything waiting folded. WALK ends with it unless `keepWalking` (TERRAIN entered from WALK goes back
   * to WALK). The zoom from before TERRAIN comes back unless `keepZoom`: a view that took the scene at a zoom of its own
   * (EARTH) keeps that.
   */
  exit: (opts?: { keepWalking?: boolean; keepZoom?: boolean }) => Promise<void>
  /** The mode TERRAIN was entered from: the way back, which the mode button names (store/padMode.ts). */
  from: PadMode
  /** SURVEY a chunk, by key. */
  /** `anyReach`: ULTRASURVEY's 27 chunks, past the reach rule (owner, 2026-12-29: see claimChunk). */
  survey: (key: string, opts?: { anyReach?: boolean }) => Promise<void>
  /**
   * DEVELOP a chunk, by key (DECK-0009 §3.10a): claim it on open ground, a
   * flat plot with no generated rock, ore or rare blocks, to build on with
   * blocks mined elsewhere. Only where it is offered (developOffered).
   * `taken` runs once the offer has been asked again and holds, as the
   * develop goes ahead (the bright flash waits for it).
   */
  develop: (key: string, taken?: () => void) => Promise<void>
  /**
   * Mine the block a ray hit (cs offsets). True when it was mined. A placed block or material (not natural ground) is
   * never taken by a bare touch (owner, 2026-12-26): without the Hammer or the Compiler in hand it only wiggles, and one
   * line names the tool; with one in hand it is struck, taken as any block is, and at the blow it pops free and flies
   * into you.
   */
  mine: (hit: RayHit | null) => boolean
  /**
   * Place the chosen block on the face a ray hit, or, when the ray hit
   * nothing, in the open-air cell of the ghost at arm's length (`air`,
   * lib/terrain/airPlace.ts). True when it was placed.
   */
  place: (hit: RayHit | null, air?: AirAim | null) => boolean
  /**
   * One block of `id` taken from the bag and kept, as PLACE takes it: for a block set on a well's surface in the
   * `?wellbuild=1` sandbox (store/wellBuilds.ts), whose origin sends nothing. False with none left.
   */
  spend: (id: number) => boolean
  selectSlot: (slot: number) => void
  /** Put a block kind, or a tool you own (COMPILER_ID, QUARRY_ID), in a hotbar slot (the chosen one when absent): any slot. */
  assignSlot: (id: number, slot?: number) => void
  /**
   * TO SLOT: a shard, an item, a seed or a blueprint into a hotbar slot (the
   * chosen one when absent), and that slot chosen (lib/terrain/hotbarSlots.ts
   * withHeld): any slot, a tool's too (the tool stays yours). True when it went in.
   */
  toSlot: (entry: HeldEntry, slot?: number) => boolean
  /** EMPTY SLOT: slot `i` holds nothing; the thing stays where it is kept. */
  emptySlot: (i: number) => void
  /**
   * A thing gone from where it was kept (a blueprint deleted from ARCHIVED):
   * the slot of `owner`'s hotbar pointing at it empties, nothing else. Slots
   * are per device and per identity, so another identity's bar is never
   * touched. Returns the slot it was in, or -1; a field still loading empties
   * it once its saved hotbar is read.
   */
  forgetHeld: (entry: Pick<HeldEntry, 'kind' | 'id'>, owner: string) => number
  /**
   * UNDO of forgetHeld: an emptying still waiting for the field is called
   * off, and `entry` goes back in slot `at` of `owner`'s hotbar (-1: none),
   * only while that slot still holds nothing. The chosen slot stays as it is.
   */
  putBackHeld: (entry: HeldEntry, at: number, owner: string) => boolean
  /** MOVE: slot `from`'s thing to slot `to`, `to`'s back to `from`. */
  moveSlot: (from: number, to: number) => void
  /** The Compiler is yours: made the first time, it joins the bar in slot 1; made again while off the bar, it takes the first empty slot (made from its recipe: lib/blueprint/smash.ts). */
  gainCompiler: () => void
  /** `n` more Quarry Charges (a compile of its recipe gives 7: lib/blueprint/smash.ts); the first compile puts them on the bar after the Compiler, a later one while they are off the bar in the first empty slot. */
  gainCharges: (n: number) => void
  /** `n` more Quarry Charge+, the same way: the first, and a later one while they are off the bar, takes the slot a ship would (terrainDb.ts withChargesPlus). */
  gainChargesPlus: (n: number) => void
  /** The swarm pod is yours (made from its recipe: lib/blueprint/smash.ts): built once; made again while off the bar, it comes back to the first empty slot. */
  gainPod: () => void
  /** One more ship of this kind is yours (made from its recipe: lib/blueprint/smash.ts), once for each `build` (lib/ships/count.ts); made while its kind is off the bar, it comes back to the first empty slot. */
  gainShip: (kind: ShipKind, build: string) => void
  /** The Voidsiren is yours (made from its recipe: lib/voidsiren/recipe.ts): each build (`build`: its prize's own row) is one more of them; made again while off the bar, it comes back to a free slot. */
  gainVoidsiren: (build: string) => void
  /** The Hammer is yours (picked up where it fell out: store/hammerFind.ts): on the bar the first time, kept for good, synced. */
  gainHammer: () => void
  /** One more Aurora (DECK-0010 §8.8): on the bar in the first empty slot when it is not there yet. */
  gainAurora: () => void
  /** One more Region Marker (DECK-0010 §8.19) of size `tier` (12, the Grid's, by default; lib/marker/markerRecipe.ts): on the bar in the first empty slot when it is not there yet. */
  gainMarker: (tier?: number) => void
  /** A Salvage taken (lib/salvage/salvage.ts), into the bag, on no tool yet: the prize `prize` makes one however often it is taken. */
  gainSalvage: (tier: SalvageTier, prize: string) => void
  /** The next Salvage fitted to a tool you own, for good: its tier, or null when there is none for it. */
  fitSalvage: (tool: SalvageTool) => SalvageTier | null
  /** `n` more missiles (a compile of their recipe gives 10): a count shown on the pod's slot. */
  gainMissiles: (n: number) => void
  /** One missile spent at a launch (store/useSwarm.ts): a preview's test missile first. False with none left. */
  spendMissile: () => boolean
  /**
   * `n` gatling rounds spent (terrainDb.ts spentRounds): how many were. Too few left for them and an Ammo Can held, a can
   * opens first, by itself (lib/ships/ammoCan.ts): one can fewer and its rounds yours, in the same change.
   */
  spendRounds: (n: number) => number
  /** `n` more Ammo Cans (a compile of their recipe gives one): a count, in the bag. */
  gainAmmoCans: (n: number) => void
  /**
   * A swarm pod strike (lib/swarm/swarmRules.ts planStrike): the cells given emptied as edits in your own layer in one
   * batch, as a Quarry Charge's blast is, with no reach check (missiles only, RULED 12-14) but only in the chunks you
   * publish from (DRAW_RING round you), a chunk you can build in, a cell holding a block. Carries nothing and counts
   * nothing as mined: each cell's `carry` is what a drop would hold (0 for nothing), and the cells not coming back as
   * a drop are kept as destroyed for the survey card (DESIGN §1.5). The tour writes nothing. Under the preview grant,
   * and on any cell the aiming wall left, it is recorded on the device all the same (a reload keeps it) and never
   * published (the preview's hold): those rows come back `test`, their drops carrying nothing, every cell destroyed.
   */
  /**
   * The preview's aiming wall (DESIGN-2026-12-16 §2.5): a wall of common blocks `ahead` cells in front of you, square
   * to where you look, for the swarm pod to be tried on. Only on a preview build with its grant on, and only while
   * LOCAL. Recorded on the device like any edit (a reload keeps it), never published (the preview's hold), and its
   * cells kept as the wall's: never carried, never smashed into a prize. Returns how many blocks it set.
   */
  testWall: (ahead?: number) => number
  strike: (cells: ReadonlyArray<{ at: readonly [number, number, number]; loose: boolean }>, rows?: PutRows) => Array<{ at: [number, number, number]; id: number; carry: number; loose: boolean; natural: boolean; test?: boolean; grant?: boolean }>
  /** One more beacon flare of `block` (lib/flare/flareItem.ts): on the bar in the first empty slot when it is not there yet. */
  gainFlare: (block: number) => void
  /** `n` more blocks of kind `id` carried (a drop picked up: store/useQuarry.ts), as mining carries them. */
  carry: (id: number, n?: number) => void
  /**
   * A Quarry Charge's blast (lib/terrain/quarry.ts): every cell given that
   * mining could take (in reach, in a chunk you can build in, holding a
   * block), cleared as edits in your own layer in one batch, as mining
   * would; the rest left as they are. Carries nothing: what mining would have
   * carried comes back as the `carry` of each cell taken (0 for nothing),
   * for the drops. `id` is the block as it was drawn, for the shatter.
   * Reach is measured from `from` when given: where you stood when the
   * charge was armed, so it blasts wherever you have gone since (owner,
   * 2026-12-03); from where you are now otherwise. `rows` writes the drops in the step that stores the holes, by the
   * places in what is returned (chunkStore.ts CellEdit).
   */
  blast: (cells: ReadonlyArray<readonly [number, number, number]>, from?: Position, rows?: PutRows, spends?: StepRow) => Array<{ at: [number, number, number]; id: number; carry: number; natural: boolean }>
  /**
   * Clear cells (cs offsets) to open space as edits in your own layer, as
   * mining would but carrying nothing: a smash spends its blocks (lib/blueprint/smash.ts).
   * All or nothing: a refusal in plain words when any cell is out of reach or in a chunk you cannot build in, with
   * nothing changed at all, no chunk claimed. `before` runs once nothing refuses, the blocks still there.
   */
  clear: (cells: ReadonlyArray<readonly [number, number, number]>, before?: () => void, also?: CellEdit['also']) => string | null
  setSheet: (open: boolean) => void
  say: (message: string | null) => void
}

let messageTimer: ReturnType<typeof setTimeout> | undefined

/** Persist quietly: a failed write keeps the session going in memory. */
function keep(p: Promise<void> | undefined): void {
  void p?.catch(() => { /* kept in memory for this session */ })
}

/** A tool you own back on the bar in the first empty slot, chosen when the chosen slot is empty; unchanged with no slot empty. */
function backOnBar(inv: Inventory, id: number): Inventory {
  const free = freeSlot(inv)
  if (free < 0) return inv
  const hotbar = [...inv.hotbar]
  hotbar[free] = id
  return { ...inv, hotbar, slot: slotEmpty(inv, inv.slot) ? free : inv.slot }
}

/**
 * The swarm pod to test with on a preview build (lib/swarm/swarmGrant.ts): granted, its test missiles topped up when
 * the address asked, and the app switched to LOCAL for that visit; taken away where the grant is off (production
 * always). A pod made from its recipe is never touched.
 */
export function grantedSwarm(inv: Inventory, owner = ''): Inventory {
  let out = inv
  if (swarmGranted()) {
    const before = out
    out = withPod(out, 'granted')
    // The bar before and after the pod joined it, to put back when the grant goes (`?swarm=0`).
    if (!before.pod && out.hotbar !== before.hotbar) noteGrantBar(owner, before.hotbar, before.slot, out.hotbar)
    if (swarmAskedThisVisit() || out.testMissiles === undefined) out = { ...out, testMissiles: TEST_MISSILES }
    if (swarmAskedThisVisit()) {
      swarmLocalDone()
      try { const app = useCyberspace.getState(); noteForcedLocal(app.live); app.setLive(false, true) } catch { /* no app state here */ }
    }
  } else if (out.pod === 'granted' || out.testMissiles !== undefined) {
    const granted = out.pod === 'granted'
    out = granted ? withoutPod(out) : (() => { const { testMissiles: _t, ...rest } = out; return rest })()
    // Undone: the bar as it was before the pod joined it (when nothing on it changed since), and LIVE when it was on.
    const bar = granted ? takeGrantBar(owner, inv.hotbar) : null
    if (bar) out = { ...out, hotbar: bar.hotbar, slot: bar.slot }
    if (takeForcedLocal()) { try { const app = useCyberspace.getState(); if (!savedLocal(app.identity.pubkey)) app.setLive(true) } catch { /* no app state here */ } }
  }
  return out
}

/**
 * Every kind of ship to fly on a preview build (lib/ships/shipGrant.ts): granted while the grant is on, taken away
 * where it is off (production always). A ship made from its recipe is never touched.
 */
export function grantedShips(inv: Inventory): Inventory {
  // One made while its kind was shut comes out the day the kind opens; one whose kind is shut goes aside (terrainDb.ts shipsOpened).
  if (!shipGranted()) return withoutGrantedShips(shipsOpened(inv))
  let out = shipsOpened(inv)
  // A colorway (shipDef.ts ShipKind paint) is never granted: it is built, from its family's blueprint.
  for (const k of SHIP_KINDS) if (k.paint === undefined) out = withShip(out, k, 'granted')
  return out
}

/** The kind of ship in the chosen slot, when you own it; else null (store/useShip.ts sits in it). */
export function shipInHand(inv: Pick<Inventory, 'hotbar' | 'slot' | 'ships'> = useTerrain.getState().inventory): ShipKind | null {
  const k = shipByItem(inv.hotbar[inv.slot] ?? 0)
  return k && ownsShip(inv, k.id) ? k : null
}

/** Whether the swarm pod is the chosen slot: SMASH reads LAUNCH (store/useSwarm.ts). */
export function podInHand(inv: Pick<Inventory, 'hotbar' | 'slot' | 'pod'> = useTerrain.getState().inventory): boolean {
  return isPod(inv.hotbar[inv.slot]) && ownsPod(inv)
}

/** Missiles ready for LAUNCH: your own and a preview's test missiles (lib/terrain/terrainDb.ts missilesHeld). */
export function missilesInHand(inv: Inventory = useTerrain.getState().inventory): number {
  return missilesHeld(inv)
}

/** Whether you own the tool a Salvage goes on (a preview's granted one too). */
export const fitsOwned = (inv: Inventory, tool: SalvageTool): boolean => (tool === 'pod' ? ownsPod(inv) : !!inv.compiler)

/** The Salvage tier on a tool of yours now (a preview's `?salvage=` counts: lib/salvage/salvageGrant.ts). */
export const salvageTierNow = (tool: SalvageTool, inv: Inventory = useTerrain.getState().inventory): 0 | SalvageTier => salvageGranted() ?? salvageState(inv.salvage).tier[tool]

/**
 * What mining each of these cells (cs offsets) would carry now (0 for nothing), and whether it is natural ground
 * nobody changed: asked as a smash goes ahead (clear's `before`), for what Salvage brings back (lib/blueprint/smash.ts
 * dropStep). Reads only: a cell of a chunk that is not yours gives nothing, and nothing is claimed for asking.
 */
export function yieldsAt(cells: ReadonlyArray<readonly [number, number, number]>): Array<{ at: [number, number, number]; carry: number; natural: boolean }> {
  const s = terrainSession
  if (!s) return []
  return cells.flatMap((c) => {
    const id = s.world.blockCs(c[0], c[1], c[2])
    const at = s.world.locate(c[0], c[1], c[2])
    if (id <= EMPTY || !isYours(at.slot) || sandboxed(s, c)) return []
    const yours = yieldOf(at.slot, at.cell, id)
    const carry = yours > EMPTY ? kindId(yours) : 0
    return [{ at: [c[0], c[1], c[2]] as [number, number, number], carry: carry === 255 ? 0 : carry, natural: s.world.naturalCs(c[0], c[1], c[2]) }]
  })
}

/** Whether the Compiler is the chosen slot. */
export function compilerInHand(): boolean {
  const inv = useTerrain.getState().inventory
  return isCompiler(inv.hotbar[inv.slot])
}

/**
 * A quick hit on the placed block at `hit` with the striking tool in hand (owner, 2026-12-26): the tool swings
 * (terrain/toolHit.ts), and at the blow its clang sounds (HAMMER_CLANG, or the Compiler's deeper COMPILER_CLANG) and
 * the block is taken as any take does (mine with `loose`), so it keeps every rule a take follows. A visit that ended,
 * or another identity on screen, by the blow takes nothing.
 */
/** Whether the person asked for less motion. */
function calmNow(): boolean {
  try { return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches } catch { return false }
}

/** Whether the Hammer is the chosen slot. */
export function hammerInHand(): boolean {
  const inv = useTerrain.getState().inventory
  return isHammer(inv.hotbar[inv.slot])
}

/** The striking tool in hand (the Hammer or the Compiler: they smash, and loosen placed blocks), or null. */
export function strikerInHand(inv: Pick<Inventory, 'hotbar' | 'slot'> = useTerrain.getState().inventory): 'hammer' | 'compiler' | null {
  const id = inv.hotbar[inv.slot]
  return isCompiler(id) ? 'compiler' : isHammer(id) ? 'hammer' : null
}

/** The striking tool this inventory has, in hand or not, for the words that name it: the Compiler, else the Hammer (also before it is found). */
export function strikerName(inv: Pick<Inventory, 'compiler'> = useTerrain.getState().inventory): 'Hammer' | 'Compiler' {
  return inv.compiler === 'made' || inv.compiler === 'granted' ? 'Compiler' : 'Hammer'
}

/**
 * Whether the hand may pick your own flare up with PLACE: a flare in hand, or
 * nothing (an empty slot, or a block with none left). Never a block you carry
 * or a tool (review of #1250).
 */
export function pickUpHand(inv: Pick<Inventory, 'counts'>, id: number | undefined): boolean {
  if (!id) return true
  if (isFlareSlot(id) || isAurora(id) || isMarker(id)) return true
  // A Well in hand picks your own well up, as a flare or an Aurora in hand does theirs (lib/gravityWell/wellItem.ts).
  if (isWellItem(id) && wellItemsOpen()) return true
  if (isCompiler(id) || isHammer(id) || isQuarry(id) || isPod(id) || isShip(id) || isVoidsiren(id)) return false
  return !((inv.counts[id] ?? 0) > 0)
}

/** Where you are, as the field loads round it and reach is measured from it: the walk's gibson (the cursor) while walking, your head otherwise. */
export function headNow(): Position {
  const cs = useCyberspace.getState()
  return ownStand(cs)
}

/** A position's cs offset from the field's origin. */
export function offsetOf(s: Pick<TerrainSession, 'world'>, p: Position): [number, number, number] {
  const o = s.world.origin
  return [Number(p.x - o.x), Number(p.y - o.y), Number(p.z - o.z)]
}

/** Whether the chunk holding a cell (cs offsets) is within reach of the chain (world.ts inReach, DECK-0009 §6.2). */
export function cellInReach(s: Pick<TerrainSession, 'world'>, cell: readonly [number, number, number], head: Position = headNow()): boolean {
  return TerrainWorld.inReach(cell[0], cell[1], cell[2], offsetOf(s, head))
}

/** Whether a chunk, by key, is within reach of the chain. */
export function slotInReach(s: Pick<TerrainSession, 'world'>, key: string, head: Position = headNow()): boolean {
  const sl = s.world.slotByKey(key)
  if (!sl) return false
  return TerrainWorld.inReach(32 * sl.off[0], 32 * sl.off[1], 32 * sl.off[2], offsetOf(s, head))
}

/**
 * Whether every chunk `cells` (cs offsets) touch that can hold blocks for you is loaded, so a blast there takes what is
 * there: a chunk you or someone you read surveyed, still being read or generated, or let go, is not; one nobody
 * surveyed is open air, and ready as it is. A Quarry Charge waits for this (store/useQuarry.ts), never blasting empty
 * space where blocks stand.
 */
export function blastReady(s: TerrainSession, cells: ReadonlyArray<readonly [number, number, number]>): boolean {
  const shared = sharedKeys()
  const seen = new Set<string>()
  for (const c of cells) {
    const [cx, cy, cz] = TerrainWorld.chunkOf(c[0], c[1], c[2])
    const k = `${cx},${cy},${cz}`
    if (seen.has(k)) continue
    seen.add(k)
    const o = s.world.origin
    const key = chunkKey({ x: o.x + BigInt(32 * cx), y: o.y + BigInt(32 * cy), z: o.z + BigInt(32 * cz), plane: s.plane })
    if (s.building.has(key)) return false
    const slot = s.world.slotAt(cx, cy, cz)
    if (slot?.blocks) continue
    if (s.surveyedKeys.has(key) || shared.has(key)) return false
  }
  return true
}

/** The plain words for PLACE with the charges chosen and none left. */
export const NO_CHARGES = 'No Quarry Charges left: compile more.'
export const NO_CHARGES_PLUS = 'No Quarry Charge+ left: compile more.'

// Where a Quarry Charge is armed (store/quarryHooks.ts; store/useQuarry.ts sets it).
export { quarryHooks } from './quarryHooks'

/** The plain words for a block out of reach. */
export const OUT_OF_REACH = `Too far. You build within ${REACH} blocks of your avatar.`

const nowSeconds = (): number => Math.floor(Date.now() / 1000)

/**
 * Apply a chunk's folded layer and its waiting log over its generated ground
 * (`generated`, at `revision`). A layer kept against another revision's
 * ground (`layerGround`, at the layer's own revision) is read over that one,
 * and the cells it never changed take this one's (layer.ts rebaseBlocks).
 */
function builtBlocks(s: TerrainSession, key: string, generated: Uint8Array, revision: BaseGround, layerGround: Uint8Array | null = null): Uint8Array {
  const layer = s.layers.get(key)
  const lr = layer ? layerRevision(layer) : null
  let applied: Uint8Array | null = null
  if (layer && (lr === revision || (lr === null && layer.form === 'whole'))) applied = applyLayer(generated, layer, revision)
  else if (layer && lr !== null && layerGround) {
    const at = applyLayer(layerGround, layer, lr)
    applied = at && rebaseBlocks(at, layerGround, generated)
    // A cell you changed to what is now this revision's ground stays a change (§5.4), as after a merge (host.rebase).
    if (at) {
      const kept: number[] = []
      for (let c = 0; c < CELLS; c++) if (at[c] !== layerGround[c] && at[c] === generated[c]) kept.push(c)
      if (kept.length) addExplicit(key, kept)
    }
  }
  if (layer && !applied) s.unreadable.add(key)
  const blocks = applied ?? generated.slice()
  for (const { change } of s.pending.get(key) ?? []) blocks[change.cell] = change.id
  return blocks
}

/**
 * Whether a block is your own from a visit before, on screen from the layer you shared while what is kept has not been
 * read: your own copy here knows only its ground. It gives itself, and its change goes in only where this device has it stored.
 */
function ownFromRelay(s: TerrainSession | null, slot: ChunkSlot | null | undefined, cell: number, shown: number): boolean {
  if (s?.kept !== 'memory' || shown <= EMPTY || !slot?.own || !slot.generated) return false
  // One known to be from another device of yours is mined as any of its blocks is (yieldOf).
  return slot.own[cell] === slot.generated[cell] && shown !== slot.own[cell] && cellAuthor(slot.key, cell) === s.owner && !shownFromYourOtherDevice(slot.key, cell)
}

/**
 * What mining a cell carries: your own block there, or, where you never
 * changed it and it shows the base (no layer changed it), the base you were
 * shown: the ground at the base revision, which is not your own revision's
 * where someone who ranks above you surveyed at another (a home owner, or
 * another device of yours that surveyed first). So what you carry is what
 * you saw, as the mining stats record it. `shown` is the cell as drawn.
 */
function yieldOf(slot: ChunkSlot & { own: Uint8Array }, cell: number, shown: number): number {
  const yours = slot.own[cell]
  if (ownFromRelay(terrainSession, slot, cell, shown)) return shown
  // One you placed on another device of yours, in a cell this one never changed or is about to let go of: yours here too.
  if (slot.generated && shownFromYourOtherDevice(slot.key, cell) && !keepsCell(slot, cell)) return shown
  // The common case: a cell you changed gives your own block.
  if (!slot.generated || yours !== slot.generated[cell]) return yours
  const base = shownRevision(slot.key)
  // Open ground (DECK-0009 §3.10a rule 5): never a block of a generated ground, only one placed. The ground under your
  // blocks is not what you see there, so a cell you never changed gives nothing; one you set explicitly is yours.
  if (base === OPEN_GROUND) return explicitCells(slot.key).has(cell) ? yours : EMPTY
  // A base at your own revision gives your own block.
  if (base === (slot.revision ?? 2)) return yours
  return shownFromBase(slot.key, cell) && !explicitCells(slot.key).has(cell) ? shown : yours
}

/** Whether this device changed a cell and stands by it: not where a newer word of another device of yours is about to replace it (terrainShare.ts letGo). */
const keepsCell = (slot: ChunkSlot & { own: Uint8Array }, cell: number): boolean =>
  (slot.own[cell] !== slot.generated?.[cell] || explicitCells(slot.key).has(cell)) && !aboutToLetGo(slot.key, cell)

/** What is owed for blocks being taken, until their change is recorded (recordMany). */
const owing = new Map<string, Owed>()

/** What taking a block gives now: yieldOf, but nothing yet for one that may be yours from another device, settled once the relay has answered (terrainShare.ts owesShown). */
function takeYield(slot: ChunkSlot & { own: Uint8Array }, cell: number, shown: number): number {
  const yours = yieldOf(slot, cell, shown)
  owing.delete(`${slot.key}|${cell}`)
  if (!slot.generated || keepsCell(slot, cell) || !owesShown(slot.key, cell)) return yours
  owing.set(`${slot.key}|${cell}`, [cell, shown, Math.max(yours, 0)])
  return EMPTY
}

/** The revision a chunk's ground is generated at for a base (§3.10a): open ground generates nothing, so under a plot the ground a survey would reveal now is made, never drawn (composeView draws the plot empty). */
const generatorRevision = (r: BaseGround | null): GroundRevision => (isGroundRevision(r) ? r : groundWriteRevision())

/**
 * A chunk's ground at a base (§3.10a): the generator's at a revision, with
 * what it said of it (for the survey card); open ground is every cell
 * empty, made by nobody, with no facts.
 */
async function groundOfBase(base: ChunkBase, r: BaseGround): Promise<{ blocks: Uint8Array; facts: GroundFacts | null }> {
  if (r === OPEN_GROUND) return { blocks: new Uint8Array(CELLS), facts: null }
  const g = await generateChunk(base, r)
  return { blocks: g.blocks, facts: groundFacts(g, r) }
}

/**
 * What the generator said of a ground at a revision, for the survey card: its
 * family and terrain K, and for a revision that folds hardness (revisions 4
 * and 5, DECK-0009 §3.9) its hardness |K - 8| too, which the card shows in place of
 * K. Null when the answer carries no family.
 */
export function groundFacts(g: Pick<GroundAnswer, 'family' | 'maxK' | 'meanK' | 'top' | 'maxHardness' | 'meanHardness'>, revision: GroundRevision): GroundFacts | null {
  if (typeof g.family !== 'string') return null
  const facts: GroundFacts = { family: g.family, maxK: g.maxK, meanK: g.meanK, top: g.top }
  if (hardnessFolded(revision)) facts.folded = { maxHardness: g.maxHardness, meanHardness: g.meanHardness }
  return facts
}

/**
 * Whether you may not change a chunk in this release (DECK-0009 §3.10), and
 * so are told NEWER_NEEDED: your published plane there names a ground it
 * does not implement, or this device kept your claim there at a revision it
 * does not know (terrainDb.ts storedRevision: do not draw, do not write).
 */
export function lockedHere(s: TerrainSession, slot: ChunkSlot | null): boolean {
  if (!slot) return false
  return planeLocked(slot.key) || s.unknown.has(slot.key)
}

/** Whether a chunk is in your own home (§7.2): there only your claims count once you build, so nobody else's decides your first one (§3.10a rule 1). */
function inOwnHome(s: TerrainSession, key: string): boolean {
  const base = parseChunkKey(key)
  return !!base && inHome(s.owner, base)
}

/**
 * A chunk of your own home you have not claimed, though someone else did:
 * it waits for your SURVEY or DEVELOP (§3.10a rule 1; release 1's
 * follow-ups 5 and 8), never claimed for you by a placed block, so nothing
 * appears round you that you did not choose.
 */
function homeWaiting(s: TerrainSession, slot: ChunkSlot): boolean {
  return !slot.own && !s.surveyedKeys.has(slot.key) && inOwnHome(s, slot.key) && authorClaims(slot.key).length === 0
}

/**
 * Whether DEVELOP is offered on a chunk (DECK-0009 §3.10a rule 1): its
 * layers and your other keys' have been read; nothing you count claims it
 * (in your own home, nobody else's claim is taken into account); you claim
 * nothing there under any key, on this device or another, whatever its
 * ground; and it is not in someone else's home who has built there.
 */
/** Said when SURVEY waits for the relay's answer on a chunk drawn from the device's copy (surveyWaits). */
export const SURVEY_WAITS = 'Checking with the relays. SURVEY in a moment.'

/**
 * Whether SURVEY waits on a chunk: others' layers there are drawn from the device's copy alone (store/terrainShare.ts
 * shownFromCopy) and a first survey would take its base from them (outside your own home; in it, nobody else's claim
 * counts, §3.10a rule 1). It goes ahead once the relay has answered and its layers are stacked.
 */
export function surveyWaits(key: string | null, s: TerrainSession | null = terrainSession): boolean {
  return !!key && !!s && shownFromCopy(key) && !inOwnHome(s, key)
}

export function developOffered(key: string | null, s: TerrainSession | null = terrainSession): boolean {
  if (!s || !key) return false
  const slot = s.world.slotByKey(key)
  if (!slot || !slot.inSpace || slot.own || s.surveyedKeys.has(key) || s.unknown.has(key) || s.building.has(key)) return false
  if (!chunkRead(key) || homeOwnerHere(key)) return false
  return mayDevelop({ view: othersSurveys(key), authorClaims: authorClaims(key), inOwnHome: inOwnHome(s, key) })
}

/** Whether a chunk is yours already. */
const isYours = (slot: ChunkSlot | null): slot is ChunkSlot & { own: Uint8Array } => !!slot?.own

/** Whether you can build in a chunk: yours already, or shown to you as surveyed, so the first change makes it yours (surveyShown). Changes nothing. */
function mayBuild(s: TerrainSession, slot: ChunkSlot | null): boolean {
  if (!slot) return false
  if (slot.own) return true
  if (!slot.generated || !slot.inSpace || s.building.has(slot.key) || !surveyedForYou(slot.key)) return false
  // In your own home, a chunk only others claimed waits for your own SURVEY or DEVELOP (homeWaiting).
  return !homeWaiting(s, slot)
}

/**
 * A chunk someone else surveyed (drawn for you, DECK-0009 §7.5) becomes
 * yours to build in at once, with no SURVEY: your blocks start from the
 * ground, and your layer surveys it too (survey true, every change against
 * the ground), so your changes stand on ground even if you mute whoever
 * surveyed it first. Inside someone else's home only the owner's surveys
 * count, so yours is ignored there, and your changes still read against the
 * ground the owner revealed. True when the chunk is (now) yours to build in.
 */
function surveyShown(s: TerrainSession, slot: ChunkSlot | null): slot is ChunkSlot & { own: Uint8Array } {
  if (isYours(slot)) return true
  if (!slot?.generated || !mayBuild(s, slot)) return false
  // Your first claim takes the base you are shown (§3.10, §3.10a rule 2): a plot someone developed is developed in your layer too,
  // over open ground; ground someone surveyed is surveyed at its revision. Kept from now on.
  const open = othersRevision(slot.key) === OPEN_GROUND
  const revision: BaseGround = open ? OPEN_GROUND : slot.revision ?? 2
  const generated = open ? new Uint8Array(CELLS) : slot.generated
  s.surveyedKeys.add(slot.key)
  const at: ChunkSurvey = s.revisions.get(slot.key) ?? { revision, surveyed: nowSeconds() }
  s.revisions.set(slot.key, at)
  const own = builtBlocks(s, slot.key, generated, revision)
  applyCarried(slot.key, own, generated, revision)
  slot.generated = generated
  slot.revision = revision
  if (open) slot.ground = null
  slot.own = own
  if (s.db) keep(writeSurveyed(s.db, s.owner, slot.key, Date.now(), at))
  // The survey is shared like any change (DECK-0009 §3.1), with the change about to be made.
  noteChange(slot.key)
  s.world.setBlocks(slot.key, generated, viewOf(slot.key, generated, own, revision, at.surveyed))
  s.version++
  return true
}

/**
 * What may refuse a survey or develop of a chunk, by key, with the words why:
 * the tutorial keeps its course's chunks unsurveyed while it runs, and
 * asks for a survey, not a develop, on its blocks cards
 * (tutorial/terrainRoute.ts). A guard that throws refuses nothing.
 */
type ClaimGuard = (key: string, choice: 'survey' | 'develop') => string | null
let claimGuard: ClaimGuard = () => null

/** Set what may refuse a claim (tutorial/terrainRoute.ts). Returns what puts the one before back. */
export function guardClaims(guard: ClaimGuard): () => void {
  const before = claimGuard
  claimGuard = guard
  return () => { if (claimGuard === guard) claimGuard = before }
}

function claimRefused(key: string, choice: 'survey' | 'develop'): string | null {
  try { return claimGuard(key, choice) } catch { return null }
}

/**
 * Claim a chunk, by key: SURVEY it (its generated ground revealed) or
 * DEVELOP it (open ground, §3.10a), as `choice` says. Says why in plain
 * words when it cannot. A first survey outside your own home takes the base
 * others' claims give you (§3.10; a plot there is developed, rule 2); in
 * your own home, nobody else's claim is taken into account (§3.10a rule 1;
 * release 1's follow-up 8), so it is the newest revision. A develop only
 * where it is offered (developOffered), asked again once your published
 * layer here is read.
 */
async function claimChunk(key: string, choice: 'survey' | 'develop', taken?: () => void, anyReach = false): Promise<void> {
  const st = useTerrain.getState()
  const s = terrainSession
  if (!s || st.surveying.includes(key)) return
  // The tour builds nothing (store/tourBuilds.ts): a claim is shared like any change.
  if (tourBuildsNothing()) { st.say(TOUR_BUILDS_NOTHING); return }
  const refused = claimRefused(key, choice)
  if (refused) { st.say(refused); return }
  // A first claim's base comes from others' layers: never from the device's copy before the relay has answered.
  if (choice === 'survey' && surveyWaits(key, s)) { st.say(SURVEY_WAITS); return }
  const slot = s.world.slotByKey(key)
  if (!slot) return
  if (!slot.inSpace) { st.say('That chunk is past the edge of cyberspace.'); return }
  if (slot.own || s.building.has(key)) return
  // ULTRASURVEY skips the reach rule (owner, 2026-12-29: "we honestly can't enforce that; it's just a recommendation, and I
  // think it's ok to break that in this case"): the Brawler surveys all 27 chunks round it, not only the 8 in reach.
  if (!anyReach && !slotInReach(s, key)) { st.say(OUT_OF_REACH); return }
  // A plane this release cannot write is never claimed (§3.10): asked now, and again once what your published layer holds here is read.
  if (lockedHere(s, slot)) { st.say(NEWER_NEEDED); return }
  const develop = choice === 'develop'
  if (develop && !developOffered(key, s)) { st.say(DEVELOP_TAKEN); return }
  useTerrain.setState({ surveying: [...st.surveying, key] })
  const had = s.revisions.get(key)
  const first = firstClaimGround({ view: othersSurveys(key), authorClaims: [], inOwnHome: inOwnHome(s, key), choice, newest: groundWriteRevision() })
  const at: ChunkSurvey = had ?? { revision: first ?? groundWriteRevision(), surveyed: nowSeconds() }
  try {
    await prepareChunk(key)
    if (terrainSession !== s) return
    if (lockedHere(s, slot)) { useTerrain.getState().say(NEWER_NEEDED); return }
    if (develop && !developOffered(key, s)) { useTerrain.getState().say(DEVELOP_TAKEN); return }
    taken?.()
    s.surveyedKeys.add(key)
    s.revisions.set(key, at)
    await build(s, slot)
    if (terrainSession !== s) return
    // Kept on the device: a develop where no earlier build looks (terrainDb.ts writeSurveyed).
    if (s.db) keep(writeSurveyed(s.db, s.owner, key, Date.now(), s.revisions.get(key) ?? at))
    else sayUnsaved(s)
    // A claim is shared like any change (DECK-0009 §3.1, §3.10a).
    noteChange(key)
    clearWalker(s, key)
    // A develop is its own count: never a survey in the MINING numbers, nor the tour's "surveyed".
    if (at.revision === OPEN_GROUND) noteMining({ type: 'develop', chunk: key }, s.owner)
    else { count('surveyed'); noteMining({ type: 'survey', chunk: key, rare: rareKindsIn(slot.generated) }, s.owner) }
    useTerrain.getState().say(at.revision === OPEN_GROUND ? DEVELOPED_WORDS : 'Terrain revealed from cyberspace\'s structure.')
  } catch {
    s.surveyedKeys.delete(key)
    if (!had) s.revisions.delete(key)
    useTerrain.getState().say(develop ? 'That chunk could not be developed. Try again.' : 'That chunk could not be surveyed. Try again.')
  } finally {
    useTerrain.setState({ surveying: useTerrain.getState().surveying.filter((k) => k !== key) })
  }
}

/** Said once a chunk is developed: the plot is yours to build on. */
export const DEVELOPED_WORDS = 'Developed.'
/** Said when DEVELOP is asked where it is not offered (§3.10a rule 1). */
export const DEVELOP_TAKEN = 'Only an unclaimed chunk can be developed.'

export const useTerrain = create<TerrainState>((set, get) => ({
  from: 'hop',
  active: false,
  loading: false,
  inventory: emptyInventory(),
  message: null,
  sheet: false,
  surveying: [],
  waiting: 0,
  tally: { surveyed: 0, mined: 0, placed: 0, picked: 0 },

  enter: async (opts) => {
    if (get().active) return
    const cs = useCyberspace.getState()
    if (cs.spectate !== null || cs.exploreIndex !== null || rideUnderWay(cs)) return
    // Blocks are gibsons: TERRAIN walks at a gibson's zoom, given back when it closes.
    zoomBefore = cs.scaleExp
    if (cs.scaleExp !== 0) useCyberspace.setState({ scaleExp: 0 })
    if (!cs.walking) useWalk.getState().enter(opts)
    if (!useCyberspace.getState().walking) { restoreZoom(); return }
    set({ active: true, loading: true, sheet: false, message: null, surveying: [] })
    // The mine and place sounds and the rare tiers' (lib/sfxFiles.ts), fetched now, so the first block mined is heard;
    // while sound is off, later, when it comes back on (store/footsteps.ts asks every frame in WALK; mine below).
    preloadSfx(true)
    // WALK's pad stays out in TERRAIN: a tap mines there, and never folds it (takeSceneTaps below).
    usePad.getState().setOpen(true)
    await syncTerrain()
    if (get().active) set({ loading: false })
    // This device's builder key is made on TERRAIN's first use; the layers round you are read again (store/terrainShare.ts).
    if (get().active) void terrainOpened()
  },

  exit: async (opts) => {
    if (!get().active) return
    const s = terrainSession
    // All at once, before anything waits: the pad is out of TERRAIN and WALK the moment this is called (store/padMode.ts toHop).
    set({ active: false, loading: false, sheet: false, message: null, surveying: [] })
    // The well's card and its ghost go with TERRAIN (the subscription below says the same for every change of hand).
    cancelWellPlacing()
    // Left by any way but BACK (the mode button, the ring), a blueprint recording ends too: the next visit is an
    // ordinary one, with no RECORD strip, and T and Esc leave as ever (terrain/TerrainView.tsx leaveOrBack).
    if (useBlueprintTool.getState().capturing) useBlueprintTool.getState().set({ capturing: false })
    clearTimeout(messageTimer)
    if (opts?.keepWalking) zoomBefore = null
    else {
      // Out of TERRAIN is a mode switch: what the walk owes lands behind it (useWalk THE DRAIN).
      if (useCyberspace.getState().walking) useWalk.getState().exit({ land: true })
      if (opts?.keepZoom) zoomBefore = null
      else restoreZoom()
    }
    if (s) {
      // A barrage's last spends, held back for their batch, written now: the row below, and the synced record.
      flushSpends()
      // This field's inventory, taken now: an identity switched while the layers fold must not write its own here.
      const inv = get().inventory
      // What waits is folded into its layers (the log keeps it either way).
      for (const key of [...s.pending.keys()]) await foldKey(s, key)
      saveBag(s, inv)
      // Closing TERRAIN shares what waits (while LIVE).
      if (terrainSession === s) void terrainClosed()
    }
    void syncTerrain()
  },

  survey: (key, opts) => claimChunk(key, 'survey', undefined, opts?.anyReach === true),

  develop: (key, taken) => claimChunk(key, 'develop', taken),

  mine: (hit) => {
    const s = terrainSession
    if (!s || !hit) return false
    // The tour builds nothing (store/tourBuilds.ts): a scene tap or Q mines nothing, and nothing waits to be sent.
    if (tourBuildsNothing()) { get().say(TOUR_BUILDS_NOTHING); return false }
    if (!cellInReach(s, hit.cell)) { get().say(OUT_OF_REACH); return false }
    const [dx, dy, dz] = hit.cell
    // A block a ship's WORK PAD holds (store/workPadStore.ts): out of the pad, into the bag. Never the chunks', never published.
    if (padMine(s, hit.cell)) return true
    const id = s.world.blockCs(dx, dy, dz)
    if (id <= EMPTY) return false
    // A chunk someone else surveyed is yours to build in at once (surveyShown); one nobody surveyed is never drawn.
    const at = s.world.locate(dx, dy, dz)
    if (lockedHere(s, at.slot)) { get().say(NEWER_NEEDED); return false }
    if (!surveyShown(s, at.slot)) { get().say('Survey this chunk first.'); return false }
    // The preview grant's aiming wall: it goes, recorded like any edit, and yields nothing (review of #1301, H2).
    if (sandboxed(s, hit.cell)) {
      const gone = s.world.setCs(dx, dy, dz, EMPTY)
      if (gone) record(s, gone)
      return !!gone
    }
    // A placed block or material (owner, 2026-12-26): stuck without the Hammer or the Compiler in hand, struck loose with one.
    // Struck, it is taken now, as a touch takes natural ground (the same rules, record and bag); what shows waits for
    // the blow: the quick hit swings, and at its impact the clang and the take's sound, and the block pops free.
    const rule = takeRule(s.world.naturalCs(dx, dy, dz), strikerInHand(get().inventory))
    if (rule === 'stuck') {
      noteStuck(s, hit.cell, id)
      get().say(loosenLine(strikerName(get().inventory)))
      return false
    }
    const struck = rule === 'loosen' ? strikerInHand(get().inventory) : null
    if (struck) {
      // Struck loose (owner, 2026-12-26: "the block is supposed to go away and produce a floating block or material just
      // like the quarry charge produces"): the quick hit swings, and at its blow the clang, and the block goes from its
      // cell and floats there as a Quarry Charge's drop does (store/useQuarry.ts looseAt): the same look, float and pull
      // to you, carried when picked up, with the pickup's sound. Taken as the charge takes a block, from where you stood
      // at the touch; a field gone from the screen by the blow takes nothing.
      const now = performance.now()
      startToolHit(now, calmNow(), struck)
      preloadToolSfx()
      preloadSfx(true)
      const from = headNow()
      setTimeout(() => {
        if (terrainSession !== s) return
        sfx.play(struck === 'compiler' ? COMPILER_CLANG : HAMMER_CLANG)
        if (!quarryHooks.loose?.(s, hit.cell, from)) return
        count('mined')
        noteMining({ type: 'mine', kind: kindId(id) }, s.owner)
        // Every block taken counts toward the Hammer falling out (store/hammerFind.ts).
        noteTake(s, hit.cell)
      }, HIT_IMPACT_MS)
      return true
    }
    // What is yours in that cell: someone else's block mined is gone for you (and for whoever ranks you first), never carried; the base you were shown is.
    const yours = takeYield(at.slot, at.cell, id)
    const change = s.world.setCs(dx, dy, dz, EMPTY)
    if (!change) return false
    // What it carries as: its own id, a later revision's too (blocks.ts kindId). Only the extension marker is carried as nothing.
    const was = yours > EMPTY ? kindId(yours) : EMPTY
    const tied = record(s, change, was > EMPTY && was !== 255 ? [was, 1] : null)
    noteDug(s.owner, change.chunk)
    noteSweeps(s, [change])
    count('mined')
    noteMining({ type: 'mine', kind: kindId(id) }, s.owner)
    // Your own block taken out: its sound (lib/sfx.ts gates it), a rare tier's in place of the clink when the block
    // that comes into your bag is one (lib/sfxFiles.ts RARE_TIERS; someone else's rare block, never carried, clinks).
    // Nobody else's mining sounds. The rare files are asked for again here (a no-op once they have come), for sound
    // switched on after TERRAIN opened.
    preloadSfx(true)
    sfx.play(rareSoundOf(was) ?? (isMade(was) ? 'madeMine' : 'mine'))
    // Every block taken counts toward the Hammer falling out (store/hammerFind.ts).
    noteTake(s, hit.cell)
    if (was <= EMPTY || was === 255) return true
    const inv = get().inventory, next = carriedInto(inv, was, 1)
    if (next !== inv) saveInventory(next, false, true, tied)
    return true
  },

  carry: (id, n = 1) => {
    const inv = get().inventory
    // Everything else the inventory holds (the Compiler and how it came, the charges) stays (terrainDb.ts carriedInto):
    // dropping it here hid the held Compiler until a reload (owner, 2026-11-27), and a reload then lost a made one.
    const next = carriedInto(inv, id, n)
    if (next !== inv) saveInventory(next, false, true)
  },

  place: (hit, air) => {
    const s = terrainSession
    if (!s) return false
    // The tour builds nothing (store/tourBuilds.ts): E places nothing, not even a charge.
    if (tourBuildsNothing()) { get().say(TOUR_BUILDS_NOTHING); return false }
    // A hit always comes first; with none, the ghost's cell in open air.
    const target = placeTarget(hit, hit ? null : air?.cell ?? null)
    let inv = get().inventory
    let id = inv.hotbar[inv.slot]
    // The Voidsiren is played, never placed (store/useVoidsiren.ts).
    if (isVoidsiren(id)) return false
    if (!target) {
      // Nothing at the cross with air placing switched off (store/airSwitch.ts): nothing happens, and the first time a
      // page, one quiet word on turning it back on, never a message at every press.
      if (!hit && !airPlacing() && placeable(inv) !== null) hintAirOff(get().say)
      return false
    }
    // Your own beacon flare where PLACE aims: in reach, with a flare or nothing in hand, picked up, so it goes out
    // (store/useFlares.ts). With a block or a tool in hand, or out of reach, nothing at all: picking it up by a slip
    // ended it and its ten minutes kept the next from being lit, and a block is never put into a burning flare
    // (review of #1250). Asked before the Compiler's turn, so an empty hand picks it up rather than hearing there is
    // nothing to place.
    {
      const o = s.world.origin
      const at = { x: o.x + BigInt(target.cell[0]), y: o.y + BigInt(target.cell[1]), z: o.z + BigInt(target.cell[2]) }
      if (ownFlareAt(at, s.plane as Plane, useCyberspace.getState().identity.pubkey)) {
        if (pickUpHand(inv, id) && cellInReach(s, target.cell)) { putOutFlare(); return true }
        return false
      }
      // Your own Aurora where PLACE aims, the same way: picked up, back in the bag (DECK-0010 §8.8.6).
      const auroraRoom = ownAuroraStandingAt(at, s.plane as Plane)
      if (auroraRoom) {
        if (pickUpHand(inv, id) && cellInReach(s, target.cell)) { void pickUpAurora(auroraRoom); return true }
        return false
      }
      // Your own Region Marker where PLACE aims, the same way: picked up, back in the bag (DECK-0010 §8.19.6).
      const markerRoom = ownMarkerStandingAt(at, s.plane as Plane)
      if (markerRoom) {
        if (pickUpHand(inv, id) && cellInReach(s, target.cell)) { void pickUpMarker(markerRoom); return true }
        return false
      }
      // Your own gravity well's centre where PLACE aims, the same way: picked up, its Well back (its cores, for one placed with cores before the Wells; DECK-0010 §8.12.9).
      const well = ownWellStandingAt(at, s.plane as Plane)
      if (well) {
        if (pickUpHand(inv, id) && cellInReach(s, target.cell)) { void pickUpWell(well.lookupId, well.id); return true }
        return false
      }
    }
    // PLACE with the Compiler in hand places the first block you carry, its slot chosen, rather than a word about
    // choosing one (owner, 2026-12-05: no line explaining a dead end a button can fix).
    // A ship in hand places nothing, and never changes the slot under you (store/useShip.ts: another slot is the way out).
    if (isShip(id)) return false
    if (isCompiler(id) || isHammer(id) || isPod(id)) {
      // Never a Well: it opens the well's card, which only a Well chosen in the hand does.
      const at = inv.hotbar.findIndex((h, i) => i !== inv.slot && !!h && !isCompiler(h) && !isQuarry(h) && !isPod(h) && !isShip(h) && !isWellItem(h) && (inv.counts[h] ?? 0) > 0)
      if (at < 0) { get().say('Nothing to place: mine a block.'); return false }
      inv = { ...inv, slot: at }
      id = inv.hotbar[at]
    }
    if (isQuarry(id) && chargesOf(inv, id) <= 0) { get().say(id === QUARRY_PLUS_ID ? NO_CHARGES_PLUS : NO_CHARGES); return false }
    if (isFlareSlot(id) && flaresHeld(inv, flareBlockOfSlot(id)) <= 0) return false
    if (isAurora(id) && aurorasHeld(inv) <= 0) return false
    if (isMarker(id) && markersHeld(inv) <= 0) return false
    if (!isQuarry(id) && !isFlareSlot(id) && !isAurora(id) && !isMarker(id) && (!id || !(inv.counts[id] > 0))) { get().say(id ? `No ${blockName(id)} left.` : 'Nothing to place: mine a block.'); return false }
    const cell = target.cell
    const [dx, dy, dz] = cell
    // PLACE's one rule, the cursor's ghost's too (placeRule): refused with its word, or a block of the pad's own.
    const rule = placeRule(s, cell, id, target.kind === 'air' ? air?.eye ?? null : undefined)
    if (rule.why !== null) { if (rule.why) get().say(rule.why); return false }
    // In a ship's WORK PAD (store/workPadStore.ts): a block placed there is the pad's own, kept with the ship in your bag,
    // never the chunks', never published (owner, RULED 2026-12-29). Flares, Auroras, Region Markers and charges stand as anywhere.
    {
      const pad = rule.pad
      if (pad) {
        const left = inv.counts[id] - 1
        const counts = { ...inv.counts }
        if (left > 0) counts[id] = left
        else delete counts[id]
        saveInventory({ ...inv, counts, pads: { ...inv.pads, [pad.kind]: layoutWith(inv.pads?.[pad.kind], pad.u, pad.h, pad.v, id, padStamp(inv.pads?.[pad.kind])) } })
        count('placed')
        noteMining({ type: 'place', air: target.kind === 'air' }, s.owner)
        sfx.play(isMade(id) ? 'madePlace' : 'place')
        return true
      }
    }
    const slot = s.world.slotAtCs(dx, dy, dz)
    if (isFlareSlot(id)) {
      // A beacon flare stands in the cell like a charge, writes nothing in the layer, and is lit there: its work begins
      // (store/useFlares.ts). It is never spent; it is back in the bag when it goes out. Anywhere in reach, surveyed or
      // not, developed or not, a newer build's plane or not (owner, 2026-12-11: "why can I only place flares in
      // surveyed or developed chunks? I should be able to place them anywhere"): it writes no block, so no chunk's
      // ground or claim has a say.
      const o = s.world.origin
      const at = { x: o.x + BigInt(dx), y: o.y + BigInt(dy), z: o.z + BigInt(dz) }
      const why = lightFlare(flareBlockOfSlot(id), at, s.plane as Plane)
      if (why) { get().say(why); return false }
      return true
    }
    if (isWellItem(id)) {
      // A Well is never set as a block: it is placed as a gravity well of its size, from the card that opens here
      // (hud/WellPlaceCard.tsx), an entry in your bag of the room (store/useGravityWells.ts; DECK-0010 §8.12.3). Where
      // the Wells are not open it places nothing.
      const w = wellItemsOpen() ? wellItemById(id) : null
      if (!w) return false
      const o = s.world.origin
      const at = { x: o.x + BigInt(dx), y: o.y + BigInt(dy), z: o.z + BigInt(dz) }
      const why = beginWellPlacing(at, s.plane as Plane, headNow(), w.x)
      if (why) { get().say(why); return false }
      return true
    }
    if (isAurora(id)) {
      // An Aurora stands in the cell like a flare and writes no block: it goes into your bag of the room as an entry
      // (store/useAuroras.ts placeAurora). Only near where you stand (DECK-0010 §8.8.3: 16 gibsons on each axis).
      const o = s.world.origin
      const at = { x: o.x + BigInt(dx), y: o.y + BigInt(dy), z: o.z + BigInt(dz) }
      const why = placeAurora(at, s.plane as Plane, headNow(), aurorasHeld(inv))
      if (why) { get().say(why); return false }
      return true
    }
    if (isMarker(id)) {
      // A Region Marker stands in the cell as an Aurora does and writes no block: PLACE opens its card for the name
      // (hud/MarkerPlaceCard.tsx), then it goes into your bag of the room as an entry (store/useMarkers.ts placeMarker).
      // Only near where you stand (DECK-0010 §8.19.3: 16 gibsons on each axis).
      const o = s.world.origin
      const at = { x: o.x + BigInt(dx), y: o.y + BigInt(dy), z: o.z + BigInt(dz) }
      const why = beginMarkerPlacing(at, s.plane as Plane, headNow(), inv)
      if (why) { get().say(why); return false }
      return true
    }
    if (lockedHere(s, slot)) { get().say(NEWER_NEEDED); return false }
    if (!surveyShown(s, slot)) { get().say('Survey this chunk first.'); return false }
    if (isQuarry(id)) {
      // A charge is placed like a block but is not one: it arms where it stands and writes nothing until its blast (store/useQuarry.ts).
      if (quarryHooks.chargeAt?.(cell)) { get().say('A charge is already there.'); return false }
      const plus = id === QUARRY_PLUS_ID
      const left = plus ? withChargesPlus(inv, chargesOf(inv, id) - 1) : withCharges(inv, chargesOf(inv, id) - 1), price = { delta: deltaOf(inv, left), stored: false }
      if (!quarryHooks.arm?.(cell, price, plus ? 'plus' : 'charge')) return false
      saveInventory(left, false, false, s.db ? { waits: () => !price.stored } : undefined)
      return true
    }
    // Stored and shared as every placed block is: one change in your layer, whether or not it touches another block.
    // Singularity cores too, one to a cell (owner, 2026-12-30: "just make singularity cores place like normal blocks"):
    // PLACE never makes a gravity well; wells already standing are read, drawn, pull and are picked up as before.
    const change = s.world.setCs(dx, dy, dz, id)
    if (!change) return false
    const tied = record(s, change, [id, -1])
    const left = inv.counts[id] - 1
    const counts = { ...inv.counts }
    if (left > 0) counts[id] = left
    else delete counts[id]
    saveInventory({ ...inv, counts }, false, true, tied)
    count('placed')
    noteMining({ type: 'place', air: target.kind === 'air' }, s.owner)
    // Your own block set in: its sound (lib/sfx.ts gates it). A charge armed has its fuse instead (store/useQuarry.ts).
    sfx.play(isMade(id) ? 'madePlace' : 'place')
    return true
  },

  spend: (id) => {
    const inv = get().inventory
    const left = (inv.counts[id] ?? 0) - 1
    if (!(id > 0) || left < 0) return false
    const counts = { ...inv.counts }
    if (left > 0) counts[id] = left
    else delete counts[id]
    saveInventory({ ...inv, counts }, false, true)
    return true
  },

  selectSlot: (slot) => {
    if (slot < 0 || slot >= HOTBAR_SLOTS) return
    saveInventory({ ...get().inventory, slot })
    count('picked')
  },

  assignSlot: (id, slot) => {
    const inv = get().inventory
    const at = slot ?? inv.slot
    if (at < 0 || at >= HOTBAR_SLOTS) return
    // The same guards as TO SLOT (toSlot below): not before the saved hotbar is read (the read would put it back as it
    // was), and not over typed slots a later build kept (a block in one would push its typed thing off the bar).
    if (!fieldLoaded(terrainSession)) { get().say(HOTBAR_LOADING); return }
    if (terrainSession && slotsFromNewer(terrainSession.owner)) { get().say(HOTBAR_NEWER); return }
    // Any slot takes anything (owner, 2026-12-05): a block, or a tool you own (the Compiler, the charges), goes in; what
    // the slot held leaves the bar and stays where it is kept (lib/terrain/hotbarSlots.ts withSlotId).
    const next = withSlotId(inv, id, at)
    if (next === inv) return
    saveInventory(next)
    count('picked')
    // The slot's outline closes in on it (terrain/slotPulseState.ts): where it went, in place of words saying so.
    pulseSlot(at)
  },

  toSlot: (entry, slot) => {
    const inv = get().inventory
    const at = slot ?? inv.slot
    if (at < 0 || at >= HOTBAR_SLOTS) return false
    // Not before the saved hotbar is read: the read would put it back as it was (TO SLOT, a key, a drag alike).
    if (!fieldLoaded(terrainSession)) { get().say(HOTBAR_LOADING); return false }
    // A later build kept the typed slots: they are left as it kept them (terrainDb slotsFromNewer).
    if (terrainSession && slotsFromNewer(terrainSession.owner)) { get().say(HOTBAR_NEWER); return false }
    const next = withHeld(inv, entry, at)
    if (next === inv) return false
    saveInventory(next)
    count('picked')
    pulseSlot(at)
    return true
  },

  emptySlot: (i) => {
    if (!fieldLoaded(terrainSession)) return
    const inv = get().inventory
    const next = emptiedSlot(inv, i)
    if (next !== inv) saveInventory(next)
  },

  forgetHeld: (entry, owner) => {
    const s = terrainSession
    if (!s || s.owner !== owner) return -1
    const key = forgetKey(entry, owner)
    if (!fieldLoaded(s)) {
      // Emptied once the saved hotbar is read, unless UNDO calls it off first (putBackHeld).
      forgetting.add(key)
      void s.ready.then(() => { if (forgetting.delete(key) && terrainSession === s && fieldLoaded(s)) emptyWhere(entry) })
      return -1
    }
    forgetting.delete(key)
    return emptyWhere(entry)
  },

  putBackHeld: (entry, at, owner) => {
    forgetting.delete(forgetKey(entry, owner))
    const s = terrainSession
    if (at < 0 || !s || s.owner !== owner || !fieldLoaded(s) || slotsFromNewer(owner)) return false
    const inv = get().inventory
    const under = withCovered(inv, entry, at)
    if (under !== inv) { saveInventory(under); return true }
    if (!slotEmpty(inv, at) || slotOf(inv, entry) >= 0) return false
    const next = withHeld(inv, entry, at)
    if (next === inv) return false
    saveInventory({ ...next, slot: inv.slot })
    return true
  },

  moveSlot: (from, to) => {
    if (!fieldLoaded(terrainSession)) return
    const inv = get().inventory
    const next = movedSlot(inv, from, to)
    if (next !== inv) saveInventory(next)
  },

  gainCompiler: () => {
    const inv = get().inventory
    // Made again while yours but off the bar (taken off by hand): back on, in the first empty slot, as a block newly
    // carried comes back (terrainDb.ts carriedInto). Never over anything: with every slot full it stays off.
    const had = inv.compiler === 'made' || inv.compiler === 'granted'
    let next = withCompiler(inv, 'made')
    if (had && !next.hotbar.some(isCompiler)) next = backOnBar(next, COMPILER_ID)
    if (next !== inv) saveInventory(next)
  },

  gainFlare: (block) => {
    const inv = get().inventory
    if (!Number.isInteger(block) || block < 1 || block > 254) return
    let next: Inventory = { ...inv, flares: { ...inv.flares, [block]: (inv.flares?.[block] ?? 0) + 1 } }
    const id = flareSlotOf(block)
    if (!next.hotbar.includes(id)) next = backOnBar(next, id)
    saveInventory(next)
  },

  gainCharges: (n) => {
    const inv = get().inventory
    const had = inv.charges !== undefined
    let next = withCharges(inv, (inv.charges ?? 0) + Math.max(0, Math.floor(n)))
    // Compiled again while off the bar: back on, in the first empty slot (as the Compiler, above).
    if (had && n > 0 && !next.hotbar.includes(QUARRY_ID)) next = backOnBar(next, QUARRY_ID)
    if (next !== inv) saveInventory(next)
  },

  gainChargesPlus: (n) => {
    const inv = get().inventory
    const had = inv.chargesPlus !== undefined
    let next = withChargesPlus(inv, (inv.chargesPlus ?? 0) + Math.max(0, Math.floor(n)))
    if (had && n > 0 && !next.hotbar.includes(QUARRY_PLUS_ID)) next = chargesPlusOnBar(next)
    if (next !== inv) saveInventory(next)
  },

  gainPod: () => {
    const inv = get().inventory
    const had = inv.pod === 'made' || inv.pod === 'granted'
    let next = withPod(inv, 'made')
    if (had && !next.hotbar.some(isPod)) next = backOnBar(next, POD_ID)
    if (next !== inv) saveInventory(next)
  },

  gainShip: (kind, build) => {
    const inv = get().inventory
    const had = ownsShip(inv, kind.id)
    // A kind not out yet, built where only the grant opens it: the grant's ship, as it already is. Nothing for the record.
    let next = shipReleased(kind.id) ? withBuiltShip(inv, kind, build, Math.floor(Date.now() / 1000)) : withShip(inv, kind, 'granted')
    // Made again while off the bar: back on, in the first empty slot (as the pod, above).
    if (had && !next.hotbar.includes(kind.itemId)) {
      const at = slotForShip(next)
      if (at >= 0) { const hotbar = [...next.hotbar]; hotbar[at] = kind.itemId; next = { ...next, hotbar, slot: slotEmpty(next, next.slot) ? at : next.slot } }
    }
    if (next !== inv) saveInventory(next)
  },

  gainVoidsiren: (build) => {
    const inv = get().inventory
    const had = inv.voidsiren === 'made'
    let next = withBuiltVoidsiren(inv, build, Math.floor(Date.now() / 1000))
    if (had && !next.hotbar.includes(VOIDSIREN_ID)) {
      const at = slotForShip(next)
      if (at >= 0) { const hotbar = [...next.hotbar]; hotbar[at] = VOIDSIREN_ID; next = { ...next, hotbar, slot: slotEmpty(next, next.slot) ? at : next.slot } }
    }
    if (next !== inv) saveInventory(next)
  },

  gainHammer: () => {
    const inv = get().inventory
    const next = withHammer(inv)
    if (next === inv) return
    saveInventory(next)
    // Found here, not yours before: its slot glows until it is first picked (store/hammerGlow.ts; this device only).
    if (inv.hammer !== 'found' && next.hammer === 'found') armHammerGlow(useCyberspace.getState().identity.pubkey || 'local')
    // With the bar full it is in the bag (terrainDb.ts withHammer): said once, as it arrives.
    if (next.hammer === 'found' && next.compiler !== 'made' && next.compiler !== 'granted' && !next.hotbar.includes(HAMMER_ID)) get().say(HAMMER_IN_BAG)
  },

  gainAurora: () => {
    const inv = get().inventory
    let next: Inventory = { ...inv, auroras: (inv.auroras ?? 0) + 1 }
    if (!next.hotbar.includes(AURORA_ID)) next = backOnBar(next, AURORA_ID)
    saveInventory(next)
  },

  gainMarker: (tier = 12) => {
    const inv = get().inventory
    let next: Inventory = tier === 12 ? { ...inv, markers: (inv.markers ?? 0) + 1 } : { ...inv, markerTiers: { ...inv.markerTiers, [String(tier)]: (inv.markerTiers?.[String(tier)] ?? 0) + 1 } }
    if (!next.hotbar.includes(MARKER_ID)) next = backOnBar(next, MARKER_ID)
    saveInventory(next)
  },

  gainSalvage: (tier, prize) => {
    const inv = get().inventory
    const name = madeName(tier, prize)
    if (inv.salvage?.[name] === undefined) saveInventory({ ...inv, salvage: { ...inv.salvage, [name]: Math.floor(Date.now() / 1000) } })
  },

  fitSalvage: (tool) => {
    const inv = get().inventory
    const tier = nextFit(salvageState(inv.salvage), tool)
    if (!tier || !fitsOwned(inv, tool)) return null
    saveInventory({ ...inv, salvage: { ...inv.salvage, [fitName(tier, tool)]: Math.floor(Date.now() / 1000) } })
    return tier
  },

  gainMissiles: (n) => {
    const inv = get().inventory
    const next = withMissiles(inv, (inv.missiles ?? 0) + Math.max(0, Math.floor(n)))
    if (next !== inv) saveInventory(next)
  },

  spendMissile: () => {
    const inv = get().inventory
    if (missilesHeld(inv) <= 0) return false
    const next = spentMissile(inv)
    if (next === inv) return false
    // Twenty a second (owner, 2026-12-16): the count at once, its row written at most every INVENTORY_WRITE_MS.
    saveInventory(next, true)
    return true
  },

  spendRounds: (n) => {
    let inv = get().inventory
    if (!(n > 0)) return 0
    // The rounds run out with a can in the bag: it opens (one change, so the can and its rounds are synced together).
    if (roundsHeld(inv) < n && ammoCansHeld(inv) > 0) inv = openedCan(inv, AMMO_CAN_ROUNDS)
    const had = roundsHeld(inv)
    if (had <= 0) return 0
    const next = spentRounds(inv, n)
    if (next === inv) return 0
    // Many a second while FIRE is held: the count at once, its row written at most every INVENTORY_WRITE_MS (as missiles).
    saveInventory(next, true)
    return had - roundsHeld(next)
  },

  gainAmmoCans: (n) => {
    const inv = get().inventory
    const next = withAmmoCans(inv, ammoCansHeld(inv) + Math.max(0, Math.floor(n)))
    if (next !== inv) saveInventory(next)
  },

  testWall: (ahead = 24) => {
    const s = terrainSession
    const look = terrainCursor.look, eye = terrainCursor.eye
    if (!s || !look || !eye || !swarmGranted() || useCyberspace.getState().live || tourBuildsNothing()) return 0
    // Square to the look along the ground: 17 wide, 11 tall, the middle level with the eye, in common blocks only
    // (Gridstone, Basaltine, Umberslate, Rustband): no rare block, and no Prismite, so no column of it is a recipe.
    // Recorded on the device, never published (the preview's hold); never carried, never smashed into anything.
    const fl = Math.hypot(look[0], look[2]) || 1
    const fx = look[0] / fl, fz = look[2] / fl
    const rx = -fz, rz = fx
    const changes: Change[] = []
    const kinds = [1, 1, 1, 9, 9, 2, 5]
    for (let w = -8; w <= 8; w++) for (let h = -5; h <= 5; h++) {
      const x = Math.round(eye[0] + fx * ahead + rx * w), y = Math.round(eye[1] + h), z = Math.round(eye[2] + fz * ahead + rz * w)
      const at = s.world.locate(x, y, z)
      if (!at.slot || lockedHere(s, at.slot) || !surveyShown(s, at.slot)) continue
      const id = kinds[Math.abs((w * 7 + h * 13) % kinds.length)]
      const change = s.world.setCs(x, y, z, id)
      if (change) changes.push(change)
    }
    recordMany(s, changes)
    markWall(s, changes)
    return changes.length
  },

  strike: (cells, rows) => {
    const s = terrainSession
    const out: Array<{ at: [number, number, number]; id: number; carry: number; loose: boolean; natural: boolean; test?: boolean; grant?: boolean }> = []
    if (!s || tourBuildsNothing()) return out
    // Under the preview grant: a strike on the ground is a real one (owner, 2026-12-17: loosened blocks he picked up
    // never reached his inventory, and a Relic shard struck loose left the survey card), as mining and the Quarry
    // Charge are under the grant: a loose block carries its block, is never destroyed, and its drop is carried when
    // picked up. Recorded on the device, so a reload keeps the craters; never published (the preview's hold,
    // swarmGrant.ts swarmHeld); counted in no MINING stat (`grant`). Every chunk it touches gets a destroyed row
    // tagged `grant`, an empty one too, so the device stays held with localStorage cleared. Only the WALL's cells are
    // test cells: a loose one floats as a test drop that carries nothing (`test`, its kind for the look).
    const grant = swarmGranted()
    const changes: Change[] = []
    const gate = strikeGate(s)
    const gone = new Map<string, number[]>()
    // The cells the grant's strikes destroyed, kept apart: their rows are tagged, so the device stays held (review of 475faa81).
    const goneGrant = new Map<string, number[]>()
    const mined: Change[] = []
    for (const { at: c, loose } of cells) {
      const id = s.world.blockCs(c[0], c[1], c[2])
      if (id <= EMPTY) continue
      // Only the ring you publish from (DESIGN §1.4: the real range of a missile), in a chunk you can build in.
      if (gate(c)) continue
      const at = s.world.locate(c[0], c[1], c[2])
      // Written now: a chunk shown to you becomes yours with it.
      if (!surveyShown(s, at.slot)) continue
      const left = sandboxed(s, c)
      // One destroyed gives nothing, whoever's it was.
      const yours = loose && !left ? takeYield(at.slot, at.cell, id) : yieldOf(at.slot, at.cell, id)
      const natural = s.world.naturalCs(c[0], c[1], c[2])
      const change = s.world.setCs(c[0], c[1], c[2], EMPTY)
      if (!change) continue
      changes.push(change)
      noteDug(s.owner, change.chunk)
      // CLEAN SWEEP: a missile is your tool as the hammer and the charge are. Never the grant's strikes, which count in no stat.
      if (!left && !grant) mined.push(change)
      if (left) {
        const k = kindId(id)
        out.push({ at: [c[0], c[1], c[2]], id, carry: k === 255 ? 0 : k, loose, natural: false, test: true })
        // Carries nothing: destroyed, so it never reads as mined on the survey card.
        const l = goneGrant.get(change.chunk) ?? []; l.push(change.cell); goneGrant.set(change.chunk, l)
        continue
      }
      const k = yours > EMPTY ? kindId(yours) : 0
      const carry = k === 255 ? 0 : k
      out.push(grant ? { at: [c[0], c[1], c[2]], id, carry, loose, natural, grant: true } : { at: [c[0], c[1], c[2]], id, carry, loose, natural })
      // Destroyed: no drop comes back for it, so it never reads as mined. Under the grant, the chunk is tagged either way.
      const destroyed = !loose || carry <= 0
      const into = grant ? goneGrant : destroyed ? gone : null
      if (into) { const l = into.get(change.chunk) ?? []; if (destroyed) l.push(change.cell); into.set(change.chunk, l) }
    }
    const first = recordMany(s, changes, undefined, false, undefined, rows)
    if (first) takenFirst.set(out, first)
    noteSweeps(s, mined)
    for (const [chunk, list] of gone) noteDestroyed(s, chunk, list)
    for (const [chunk, list] of goneGrant) noteDestroyed(s, chunk, list, true)
    return out
  },

  blast: (cells, from, rows, spends) => {
    const s = terrainSession
    const out: Array<{ at: [number, number, number]; id: number; carry: number; natural: boolean }> = []
    // The tour builds nothing (store/tourBuilds.ts): a charge armed before it takes nothing while it runs.
    if (!s || tourBuildsNothing()) return out
    const changes: Change[] = []
    const head = from ?? headNow()
    for (const c of cells) {
      // What mining asks of each cell (mine above): in reach, a block there, a chunk you can build in.
      if (!cellInReach(s, c, head)) continue
      const id = s.world.blockCs(c[0], c[1], c[2])
      if (id <= EMPTY) continue
      const at = s.world.locate(c[0], c[1], c[2])
      if (lockedHere(s, at.slot) || !surveyShown(s, at.slot)) continue
      // The preview grant's aiming wall: gone, recorded with the rest, carrying nothing (review of #1301, H2).
      if (sandboxed(s, c)) {
        const gone = s.world.setCs(c[0], c[1], c[2], EMPTY)
        if (gone) { changes.push(gone); out.push({ at: [c[0], c[1], c[2]], id, carry: 0, natural: false }) }
        continue
      }
      // What is yours in that cell: someone else's block taken is gone for you, never carried; the base you were shown is.
      const yours = takeYield(at.slot, at.cell, id)
      // Natural ground (the block shown is the one generated), asked before it goes: it counts toward the next Salvage
      // recipe once picked up (owner, 2026-12-25; lib/salvage/salvage.ts).
      const natural = s.world.naturalCs(c[0], c[1], c[2])
      const change = s.world.setCs(c[0], c[1], c[2], EMPTY)
      if (!change) continue
      changes.push(change)
      noteDug(s.owner, change.chunk)
      const carry = yours > EMPTY ? kindId(yours) : 0
      out.push({ at: [c[0], c[1], c[2]], id, carry: carry === 255 ? 0 : carry, natural })
    }
    const first = recordMany(s, changes, undefined, false, undefined, rows, spends)
    if (first) takenFirst.set(out, first)
    noteSweeps(s, changes)
    return out
  },

  clear: (cells, before, also) => {
    const s = terrainSession
    if (!s) return 'Nothing to clear here.'
    // The tour builds nothing (store/tourBuilds.ts): a smash clears nothing.
    if (tourBuildsNothing()) return TOUR_BUILDS_NOTHING
    if (cells.some((c) => !cellInReach(s, c))) return OUT_OF_REACH
    // A ship's WORK PAD's own blocks go from its layout in your bag (store/workPadStore.ts): only the rest are the field's.
    const ofPad = padCells(s, cells)
    if (ofPad.length) {
      if (ofPad.length === cells.length) { before?.(); padTake(s, ofPad); return null }
      cells = cells.filter((c) => !ofPad.includes(c))
    }
    const slots = new Set<ChunkSlot | null>(cells.map((c) => s.world.slotAtCs(c[0], c[1], c[2])))
    for (const sl of slots) if (lockedHere(s, sl)) return NEWER_NEEDED
    for (const sl of slots) if (!mayBuild(s, sl)) return 'Survey this chunk first.'
    // The preview grant's sandbox (the aiming wall) is smashed into nothing (review of #1301, H2).
    if (cells.some((c) => sandboxed(s, c))) return 'Nothing to smash.'
    // Nothing refuses it any more: only now does a chunk shown to you become yours (review of #1413).
    for (const sl of slots) surveyShown(s, sl)
    before?.()
    if (ofPad.length) padTake(s, ofPad)
    const changes: Change[] = []
    for (const [dx, dy, dz] of cells) {
      const change = s.world.setCs(dx, dy, dz, EMPTY)
      if (change) { changes.push(change); noteDug(s.owner, change.chunk) }
    }
    // All of it or none: a group another tab took a block of meanwhile is no longer the group that was struck.
    const first = recordMany(s, changes, undefined, true, also)
    if (first) takenFirst.set(cells, first)
    // CLEAN SWEEP: a smash with the Compiler or the Hammer digs ground as a mine does.
    noteSweeps(s, changes)
    return null
  },

  setSheet: (open) => {
    useTerrain.setState({ sheet: open })
  },

  say: (message) => {
    clearTimeout(messageTimer)
    useTerrain.setState({ message })
    if (message) messageTimer = setTimeout(() => useTerrain.setState({ message: null }), MESSAGE_MS)
  },
}))

// A flare whose work or signing failed says so on TERRAIN's own line (store/useFlares.ts WENT_OUT).
setFlareSay((w) => useTerrain.getState().say(w))
// An Aurora's words on the same line (store/useAuroras.ts).
setAuroraSay((w) => useTerrain.getState().say(w))
setMarkerSay((w) => useTerrain.getState().say(w))
// A gravity well's too, and its cores: held, spent when one is placed, back when it is picked up (store/useGravityWells.ts).
setWellSay((w) => useTerrain.getState().say(w))
// A preview's test cores while you hold any (terrainDb.ts wellCoresOf): a well then takes those only and is a test well,
// kept on that preview only (store/wellTest.ts); its pick-up gives test cores back. A well of a bag gives your own.
setWellCores({
  held: () => wellCoresOf(useTerrain.getState().inventory),
  testing: () => testCoresOf(useTerrain.getState().inventory) > 0,
  spend: (n, test) => saveInventory(coresSpent(useTerrain.getState().inventory, n, test)),
  back: (n, test) => saveInventory(coresBack(useTerrain.getState().inventory, n, test)),
})
// The Wells you hold, one stack a size (lib/gravityWell/wellItem.ts): one taken when a well is placed from it, one back
// when a well placed from one is picked up.
setWellItems({
  held: (x) => { const w = wellItemOfCores(x); return w ? useTerrain.getState().inventory.counts[w.id] ?? 0 : 0 },
  spend: (x) => { const w = wellItemOfCores(x); if (w) saveInventory(wellSpent(useTerrain.getState().inventory, w.id)) },
  back: (x) => { const w = wellItemOfCores(x); if (w) saveInventory(carriedInto(useTerrain.getState().inventory, w.id, 1)) },
})
/** One of block `id` out of an inventory. */
function wellSpent(inv: Inventory, id: number): Inventory {
  const left = (inv.counts[id] ?? 0) - 1
  const counts = { ...inv.counts }
  if (left > 0) counts[id] = left
  else delete counts[id]
  return { ...inv, counts }
}
// The well's card shuts when TERRAIN does, by any way out (BACK, the mode button, VIEW), and when the hand changes: another
// hotbar slot, or the Well that opened it no longer in it. Nothing is placed (hud/WellPlaceCard.tsx).
useTerrain.subscribe((s, p) => {
  const placing = useGravityWells.getState().placing
  if (!placing) return
  const inv = s.inventory
  const hand = inv.hotbar[inv.slot]
  const holds = placing.item !== undefined ? hand === wellItemOfCores(placing.item)?.id && (inv.counts[hand] ?? 0) > 0 : hand === CORE_BLOCK
  if (!s.active || inv.slot !== p.inventory.slot || !holds) cancelWellPlacing()
})

/** The zoom back as it was before TERRAIN. */
function restoreZoom(): void {
  const z = zoomBefore
  zoomBefore = null
  if (z !== null && useCyberspace.getState().scaleExp !== z) useCyberspace.setState({ scaleExp: z })
}

/** A WORK PAD layout's next stamp: now, and always later than the one it replaces (two changes in one millisecond stay in order). */
const padStamp = (l: PadLayout | undefined): number => Math.max(Date.now(), (l?.t ?? 0) + 1)

/** The cells of `cells` that hold a block of a ship's WORK PAD (store/workPadStore.ts). */
function padCells(s: TerrainSession, cells: ReadonlyArray<readonly [number, number, number]>): Array<readonly [number, number, number]> {
  if (!padWall.items.length) return []
  const inv = useTerrain.getState().inventory
  return cells.filter((c) => { const p = padAreaAt(s, c[0], c[1], c[2]); return !!p && layoutAt(inv.pads?.[p.kind], p.u, p.h, p.v) > 0 })
}

/** Take blocks out of a ship's WORK PAD (a smash spends them: nothing comes back to the bag). */
function padTake(s: TerrainSession, cells: ReadonlyArray<readonly [number, number, number]>): void {
  const inv = useTerrain.getState().inventory
  let pads = inv.pads ?? {}
  for (const c of cells) {
    const p = padAreaAt(s, c[0], c[1], c[2])
    if (p) pads = { ...pads, [p.kind]: layoutWith(pads[p.kind], p.u, p.h, p.v, 0, padStamp(pads[p.kind])) }
  }
  if (pads !== inv.pads) saveInventory({ ...inv, pads })
}

/** MINE on a block of a ship's WORK PAD: out of its layout and into the bag, in one change. False when the cell holds none. */
function padMine(s: TerrainSession, cell: readonly [number, number, number]): boolean {
  const p = padAreaAt(s, cell[0], cell[1], cell[2])
  const inv = useTerrain.getState().inventory
  const id = p ? layoutAt(inv.pads?.[p.kind], p.u, p.h, p.v) : 0
  if (!p || id <= EMPTY) return false
  const carried = carriedInto(inv, id, 1)
  saveInventory({ ...carried, pads: { ...inv.pads, [p.kind]: layoutWith(inv.pads?.[p.kind], p.u, p.h, p.v, 0, padStamp(inv.pads?.[p.kind])) } })
  count('mined')
  noteMining({ type: 'mine', kind: kindId(id) }, s.owner)
  preloadSfx(true)
  sfx.play(rareSoundOf(id) ?? (isMade(id) ? 'madeMine' : 'mine'))
  return true
}

/** What PLACE says when the cell is the walk's own gibson. */
export const STEP_BACK = 'Step back to place it.'
/** What the ghost's answer is when PLACE would refuse without a word (a block already there). */
const TAKEN = 'Something is already there.'

/**
 * PLACE's one rule for a cell, shared by PLACE (place, above) and the cursor's ghost (airRefusal), so the two can never
 * disagree (owner, 2026-12-29: "the placement cursor is red but i get no error when building with air place"). For a
 * block of `id` at `cell`, from the air ghost when `eye` is given (its eye, or null), else from a block's face:
 *
 * | Asked | Refused with (`why`) |
 * |---|---|
 * | in open air: into a block, or into your own body | lib/terrain/airPlace.ts airProblem's word |
 * | out of reach | OUT_OF_REACH |
 * | a block of the field already there | nothing said ('') |
 * | in the room of a ship left standing by its WORK PAD | SHIP_IN_WAY |
 * | the walk's own gibson | STEP_BACK |
 * | in a WORK PAD's area (a block, not a flare, core, Aurora, Region Marker or charge): a block of the pad's there, or the pad full | nothing said (''), or PAD_FULL |
 *
 * Otherwise `why` is null, and `pad` is the pad's cell when the block would be the pad's own (nothing of the chunk's has
 * a say there); else what the chunk says (a survey, a newer build) is each caller's to ask, as before.
 */
export function placeRule(s: TerrainSession, cell: readonly [number, number, number], id: number, eye?: readonly [number, number, number] | null): { why: string | null; pad: PadSpot | null } {
  const [x, y, z] = cell
  if (eye !== undefined) {
    const problem = airProblem(cell, (c) => isSolid(s.world.blockCs(c[0], c[1], c[2])), bodyCells(offsetOf(s, headNow()), eye))
    if (problem) return { why: problem, pad: null }
  }
  if (!cellInReach(s, cell)) return { why: OUT_OF_REACH, pad: null }
  // Open space, or a liquid, which a placed block takes the place of.
  if (isSolid(s.world.blockCs(x, y, z))) return { why: '', pad: null }
  if (shipTakes(s, x, y, z)) return { why: SHIP_IN_WAY, pad: null }
  // Never where you stand: the walk's own gibson. Asked before the chunk's say, so a refused place never surveys it for you.
  if (walkerAt(s, cell)) return { why: STEP_BACK, pad: null }
  const pad = padAreaAt(s, x, y, z)
  if (!pad || isFlareSlot(id) || isAurora(id) || isMarker(id) || isQuarry(id) || isWellItem(id)) return { why: null, pad: null }
  const inv = useTerrain.getState().inventory
  if (layoutAt(inv.pads?.[pad.kind], pad.u, pad.h, pad.v)) return { why: '', pad: null }
  if (layoutCount(inv.pads?.[pad.kind]) >= PAD_MAX_BLOCKS) return { why: PAD_FULL, pad: null }
  return { why: null, pad }
}

/** Whether a cell (cs offsets) is the walk's own gibson: where you stand. */
export function walkerAt(s: TerrainSession, cell: readonly [number, number, number]): boolean {
  const w = offsetOf(s, headNow())
  return w[0] === cell[0] && w[1] === cell[1] && w[2] === cell[2]
}

/** The ghost at arm's length, for PLACE (lib/terrain/airPlace.ts): its cell, and where the eye is (the raycast's frame), so your body's cells are kept clear. */
export interface AirAim { cell: Cell; eye: readonly [number, number, number] | null }

/**
 * Why a block will not go in the ghost's cell now, in plain words, or null:
 * a block already there, your own body, out of reach, a chunk you cannot
 * build in yet. The scene draws the ghost dim red for any of them. Asks only:
 * nothing is surveyed or changed.
 */
export function airRefusal(s: TerrainSession, air: AirAim): string | null {
  const inv = useTerrain.getState().inventory
  // PLACE's own rule (placeRule), for what PLACE would put down from this hand.
  const rule = placeRule(s, air.cell, placeable(inv) ?? inv.hotbar[inv.slot], air.eye ?? null)
  if (rule.why !== null) return rule.why || TAKEN
  // A block of a WORK PAD's own: nothing of the chunk's has a say (owner, 2026-12-29: "the placement cursor is red but
  // i get no error when building with air place").
  if (rule.pad) return null
  // A beacon flare in hand stands anywhere in reach: it writes no block (place).
  if (isFlareSlot(inv.hotbar[inv.slot])) return null
  // An Aurora in hand too, within its 16 gibsons (store/useAuroras.ts), and a Well (store/useGravityWells.ts).
  if (isAurora(inv.hotbar[inv.slot])) return null
  // A Region Marker in hand the same (store/useMarkers.ts).
  if (isMarker(inv.hotbar[inv.slot])) return null
  if (isWellItem(inv.hotbar[inv.slot])) return null
  const slot = s.world.slotAtCs(air.cell[0], air.cell[1], air.cell[2])
  if (!slot) return 'Survey this chunk first.'
  if (lockedHere(s, slot)) return NEWER_NEEDED
  if (slot.own) return null
  if (!slot.generated || !slot.inSpace || s.building.has(slot.key) || !surveyedForYou(slot.key)) return 'Survey this chunk first.'
  return null
}

/**
 * After a survey: never left inside rock. The walk's gibson, if the new
 * ground filled it, is opened (a change of yours, carried as nothing), so
 * WALK stands where it stood and can walk out; its gravity puts you on the
 * ground from there, as it always does.
 */
function clearWalker(s: TerrainSession, surveyed: string): void {
  const w = offsetOf(s, headNow())
  // Only in the chunk just surveyed: a survey never touches another chunk's blocks.
  if (s.world.slotAtCs(w[0], w[1], w[2])?.key !== surveyed) return
  if (!isSolid(s.world.blockCs(w[0], w[1], w[2]))) return
  const change = s.world.setCs(w[0], w[1], w[2], EMPTY)
  if (change) record(s, change)
}

const countWaiting = (s: TerrainSession): number => {
  let n = 0
  for (const l of s.pending.values()) n += l.length
  return n
}

/**
 * Fold one chunk's log into its layer, on the device: the log and the layer as stored, whichever tab of this device wrote
 * them (lib/terrain/chunkStore.ts), never this tab's own copy. What another tab changed is then drawn here too. Resolves
 * to the chunk's count of changes as folded, for a publish to tell what came after it.
 */
async function foldKey(s: TerrainSession, key: string, always = false): Promise<number | undefined> {
  const slot = s.world.slotByKey(key)
  if (!slot?.generated || !slot.own || s.unreadable.has(key)) return undefined
  if (!s.pending.get(key)?.length && !(always && s.db)) return undefined
  // Not stored yet: the changes wait as they were made, to be checked one by one once storage opens.
  if (s.kept === 'memory') return undefined
  if (!s.db) {
    // Your own blocks alone, never what others shared: your layer says only what you changed, against the chunk's own revision.
    s.layers.set(key, encodeLayer(slot.generated, slot.own, s.plane === 1 ? 1 : 0, slot.revision ?? 2))
    s.pending.delete(key)
    useTerrain.setState({ waiting: countWaiting(s) })
    return undefined
  }
  const lost = (s.pending.get(key) ?? []).filter((p) => p.state === 'lost')
  if (lost.length) await store(s, new Map([[key, lost]]), true)
  // Storage still takes nothing: they wait in memory.
  if (s.pending.get(key)?.some((p) => p.state === 'lost')) return undefined
  return foldWith(s, slot, {})
}

async function foldFull(s: TerrainSession, key: string): Promise<void> {
  const now = (s.folding ??= new Set())
  if (now.has(key)) return
  now.add(key)
  try { while (await foldKey(s, key) !== undefined && (s.pending.get(key)?.length ?? 0) >= FOLD_AT); } finally { now.delete(key) }
}

/** The fold itself, with the grounds it asks for brought. A failure leaves the log as it is. */
async function foldWith(s: TerrainSession, slot: ChunkSlot, more: Pick<FoldAsk, 'set' | 'onto'>, extra: ReadonlyArray<[BaseGround, Uint8Array]> = []): Promise<number | undefined> {
  const key = slot.key
  const grounds = new Map<BaseGround, Uint8Array>([[slot.revision ?? 2, slot.generated!], ...extra])
  for (let tries = 0; tries < 4; tries++) {
    if (!s.db) return undefined
    const got = await foldStored(s.db, s.owner, key, { plane: s.plane === 1 ? 1 : 0, grounds, revision: slot.revision ?? 2, ...more }, Date.now()).catch(() => null)
    if (!got || got === 'unreadable') return undefined
    if ('need' in got) { grounds.set(got.need, (await groundOfBase(slot.base, got.need)).blocks); continue }
    const theirs = othersIn(s, key, got.ops, got.over)
    const done = new Set(got.ops.map((o) => o.seq))
    if (got.layer) s.layers.set(key, got.layer)
    stampsOf(s).set(key, got.stamp)
    const left = (s.pending.get(key) ?? []).filter((p) => p.state || !done.has(p.seq))
    if (left.length) s.pending.set(key, left)
    else s.pending.delete(key)
    useTerrain.setState({ waiting: countWaiting(s) })
    if (theirs) await reread(s, key)
    return got.share.n
  }
  return undefined
}

const stampsOf = (s: TerrainSession): Map<string, string> => (s.stamps ??= new Map())

/** Whether another tab changed what is stored of a chunk since this one read it: its log holds a change not read here, or its layer another mark. */
function othersIn(s: TerrainSession, key: string, ops: readonly OpRow[], stamp: string): boolean {
  if (stamp !== (stampsOf(s).get(key) ?? '')) return true
  const known = new Set((s.pending.get(key) ?? []).filter((p) => !p.state).map((p) => p.seq))
  return ops.some((o) => !known.has(o.seq))
}

/** The chunk as stored now drawn here: another tab changed it, or a change of this one was refused. */
async function reread(s: TerrainSession, key: string): Promise<void> {
  await builds.get(key)
  const slot = s.world.slotByKey(key)
  if (terrainSession !== s || !s.db || !slot?.blocks) return
  await build(s, slot, lookBuilt.has(key))
}
onChunkNote((owner, chunk) => {
  const s = terrainSession
  if (s?.owner === owner && s.db && s.world.slotByKey(chunk)?.blocks) void reread(s, chunk)
})

/**
 * What refused changes did to the bag, undone: a block mined that another tab had mined first goes out again, one
 * placed where another had placed comes back. One gone already (placed at once) is owed, and the next placed pays.
 */
export function putBagRight(s: TerrainSession, by: ReadonlyMap<number, number>): void {
  const undo = [...by].filter(([, n]) => n !== 0)
  if (!undo.length) return
  const here = terrainSession?.owner === s.owner && fieldLoaded(terrainSession)
  let inv = here ? useTerrain.getState().inventory : s.bag ?? s.unsaved?.left ?? { ...emptyInventory(), counts: Object.fromEntries(undo.map(([id, n]) => [id, Math.max(n, 0)])) }
  const from = inv
  for (const [id, n] of undo) {
    if (n < 0) { inv = carriedInto(inv, id, -n); continue }
    const have = inv.counts[id] ?? 0
    if (have < n) { const debt = (s.debt ??= new Map()); debt.set(id, (debt.get(id) ?? 0) + n - have) }
    const counts = { ...inv.counts }
    if (have > n) counts[id] = have - n
    else delete counts[id]
    inv = { ...inv, counts }
  }
  if (here) { saveInventory(inv, false, true); return }
  const kept = noteBag(s, from, inv, true)
  if (s.unsaved?.left) s.unsaved.left = inv
  if (s.bag) { s.bag = kept; saveBag(s) }
}

/** Each group of changes that goes in whole or not at all has a number of its own. */
let groups = 0
/** So many writes failed in a row: storage takes nothing for now, and changes wait in memory for the next try (tryAgain). */
const STORE_FAILS = 3
/** From a failed write to the next try (ms), twice as long after each more. */
const STORE_AGAIN_MS = 250, STORE_AGAIN_MOST_MS = 15_000

/** Everything a write failed to store, in every chunk, tried again until it is stored, whether anything else changes or not. `soon`: more was just changed. */
function tryAgain(s: TerrainSession, soon = false): void {
  const at = performance.now() + (soon ? STORE_AGAIN_MS : Math.min(STORE_AGAIN_MOST_MS, STORE_AGAIN_MS * 2 ** Math.max(0, (s.storeFails ?? 1) - 1)))
  if (s.storeTimer) {
    if (s.storeTimer.at <= at) return
    clearTimeout(s.storeTimer.id)
  }
  s.storeTimer = { at, id: setTimeout(() => { void storeLost(s) }, at - performance.now()) }
}
async function storeLost(s: TerrainSession): Promise<void> {
  if (s.storeTimer) clearTimeout(s.storeTimer.id)
  s.storeTimer = undefined
  const grounds = s.unsaved?.grounds
  if (!s.db && !grounds) return
  // Before the field has its storage, only where the ground to check against is at hand.
  const lost = new Map([...s.pending].filter(([chunk]) => s.db || grounds?.has(chunk)).map(([chunk, l]) => [chunk, l.filter((p) => p.state === 'lost')] as const).filter(([, l]) => l.length))
  if (lost.size) await store(s, lost, true)
}
// The page is hidden or going: what is not stored yet is tried at once.
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('pagehide', () => { if (terrainSession) void storeLost(terrainSession) })
  if (typeof document !== 'undefined') document.addEventListener?.('visibilitychange', () => { if (document.visibilityState === 'hidden' && terrainSession) void storeLost(terrainSession) })
}

/**
 * Changes into storage, checked there against what other tabs of this device wrote meanwhile. Resolves to those
 * refused, already drawn back and the bag put right. What an earlier write failed to store goes in with them, in the
 * order it was made: the check is only against what other tabs did, never against what is missing of this one's.
 */
const store = (s: TerrainSession, fresh: ReadonlyMap<string, PendingChange[]>, force = false): Promise<ReadonlySet<PendingChange>> => underWay(s, storing(s, fresh, force))
async function storing(s: TerrainSession, fresh: ReadonlyMap<string, PendingChange[]>, force: boolean): Promise<ReadonlySet<PendingChange>> {
  const refused = new Set<PendingChange>()
  let by = fresh as Map<string, PendingChange[]>
  const lost = (): ReadonlySet<PendingChange> => { for (const l of by.values()) for (const p of l) p.state = 'lost'; return refused }
  const db = s.db ?? (force ? s.unsaved?.db : undefined)
  if (!db) { sayUnsaved(s); return lost() }
  if (!force && (s.storeFails ?? 0) >= STORE_FAILS) { tryAgain(s, true); return lost() }
  for (const l of fresh.values()) for (const p of l) p.state = 'flight'
  const changes = (): ChunkEdits[] => {
    by = new Map([...fresh].map(([chunk, l]) => {
      const now = new Set(l), all = s.pending.get(chunk) ?? [], end = all.lastIndexOf(l[l.length - 1])
      return [chunk, end < 0 ? l : all.slice(0, end + 1).filter((p) => p.state === 'lost' || now.has(p))]
    }))
    return [...by].map(([chunk, l]) => {
      const slot = s.world.slotByKey(chunk)
      for (const p of l) p.state = 'flight'
      const known = s.unsaved?.grounds?.get(chunk)
      return { chunk, ground: known ? known.blocks : slot?.own ? slot.generated ?? null : null, revision: known?.revision ?? slot?.revision ?? 2, edits: l.map((p) => p.edit!) }
    })
  }
  let got: EditsKept
  // What these did to the bag goes in with them.
  const bagToo = (meta: IDBObjectStore, stored: ReadonlySet<CellEdit>): void => {
    if (bagOf(s) && [...by.values()].some((l) => l.some((p) => p.bag))) putInventory(meta, s.owner, () => { const bag = bagOf(s); return bag && bagFor(s, bag, stored) })
  }
  try { got = await writeEdits(db, s.owner, [...fresh.keys()], changes, Date.now(), bagToo) } catch {
    // Kept in memory for this session, and tried again (tryAgain): with the next change too, unless it keeps failing.
    s.storeFails = (s.storeFails ?? 0) + 1
    lost()
    tryAgain(s)
    return refused
  }
  s.storeFails = 0
  const bag = new Map<number, number>()
  const again: string[] = []
  for (const [chunk, l] of by) {
    const no = got.refused.get(chunk)!, kept = got.chunks.get(chunk)!
    const gone = new Set(l.filter((_, i) => no.has(i)))
    for (const p of gone) { refused.add(p); p.out = true; if (p.bag) bag.set(p.bag[0], (bag.get(p.bag[0]) ?? 0) + p.bag[1]) }
    // The changes stored are this batch's last ones in the log, in order.
    const rows = kept.ops.slice(kept.ops.length - (l.length - gone.size))
    let i = 0
    for (const p of l) if (!gone.has(p)) { p.seq = rows[i++].seq; delete p.state; delete p.edit }
    const have = (s.pending.get(chunk) ?? []).filter((p) => !gone.has(p))
    s.pending.set(chunk, have)
    if (kept.ops.length) s.nextSeq = Math.max(s.nextSeq, kept.ops[kept.ops.length - 1].seq + 1)
    if (gone.size || othersIn(s, chunk, kept.ops, kept.stamp)) again.push(chunk)
    if (!have.length) s.pending.delete(chunk)
  }
  // One refused never lands: nobody waits for it any more.
  if (s.landing) s.landing = s.landing.filter(([all, done]) => { if (all.some((p) => refused.has(p))) return false; if (all.some((p) => p.state)) return true; done(); return false })
  putBagRight(s, bag)
  untied(s.owner)
  tellOut(s, refused)
  useTerrain.setState({ waiting: countWaiting(s) })
  for (const chunk of again) await reread(s, chunk).catch(() => undefined)
  return refused
}

/**
 * CLEAN SWEEP (lib/feats/ground.ts sweptBy): after your own digging is recorded (a mine, a smash with the Compiler or
 * the Hammer, a Quarry Charge's blast, a missile's strike), each chunk it left mined out is told once to MINING's
 * listeners (store/useFeats.ts counts a chunk once). One scan a chunk at most, and only when a block of the ground
 * itself was dug. Holes you did not dig yourself (someone else's, another device's of yours) count as dug: what stands
 * is read as drawn.
 */
function noteSweeps(s: TerrainSession, changes: readonly Change[]): void {
  const done = new Set<string>()
  for (const change of changes) {
    if (change.id !== EMPTY || done.has(change.chunk)) continue
    const slot = s.world.slotByKey(change.chunk)
    if (!slot?.generated || slot.generated[change.cell] !== change.was) continue
    done.add(change.chunk)
    if (sweptBy(slot, change.cell, change.was, baseShown(change.chunk))) sweep(s, change.chunk)
  }
}

/** The chunks this field has told as swept: each is told once a visit (store/useFeats.ts counts it once for good). */
const sweptHere = new WeakMap<TerrainSession, Set<string>>()

function sweep(s: TerrainSession, chunk: string): void {
  let told = sweptHere.get(s)
  if (!told) sweptHere.set(s, (told = new Set()))
  if (told.has(chunk)) return
  told.add(chunk)
  noteMining({ type: 'sweep', chunk }, s.owner)
}

/**
 * A chunk of yours drawn with no ground left in it, which you dug in (lib/feats/ground.ts sweptAlready): a chunk mined
 * out before CLEAN SWEEP counted it, its last block taken by a smash, or its last holes dug by someone else. Told as
 * swept, once. Never where another device of yours dug too (terrainShare.ts yourOthersHere): whichever device took the
 * last block counted it, and each device's count is added to the others', so this one would count it twice.
 */
function noteSweptAlready(s: TerrainSession, slot: ChunkSlot): void {
  if (sweptHere.get(s)?.has(slot.key) || yourOthersHere(slot.key)) return
  if (sweptAlready(slot, baseShown(slot.key))) sweep(s, slot.key)
}

/** Whoever listens to a batch (whenTaken) hears which of it is never stored. */
function tellOut(s: TerrainSession, refused: ReadonlySet<PendingChange>): void {
  if (s.watching) s.watching = s.watching.filter(([all, tell]) => {
    const no = new Set(all.flatMap((p, i) => (refused.has(p) ? [i] : [])))
    if (no.size) tell(no)
    return all.some((p) => p.state && !refused.has(p))
  })
}

/** Record a change: the log in memory and on the device, the layer folded when the log is long. Returns what a count of it waits for: until it is stored, or refused. */
function record(s: TerrainSession, change: Change, bag?: PendingChange['bag']): Tied | undefined {
  const stored = recordMany(s, [change], bag ? () => bag : undefined)
  const p = stored && batches.get(stored)?.[0]
  return p ? (p.tied = { waits: () => !!p.state && !p.out }) : undefined
}

/**
 * `inv` as storage may hold it now: what leaves the world and what comes into the bag, or the other way round, are one
 * save, so whatever went in or out with a block, a drop or a charge not stored yet is left out of it. `stored`: the
 * changes going in with this very step; `but`: the drops or the charge that are.
 */
export function bagFor(s: TerrainSession, inv: Inventory, stored?: ReadonlySet<CellEdit>, but?: InventoryDelta): Inventory {
  // Summed first and taken out at once: a smash can leave thousands of them.
  const add: Record<string, number> = {}, spend: Record<string, number> = {}
  let any = false
  const sum = (into: Record<string, number>, item: string | number, n: number): void => { into[item] = (into[item] ?? 0) + n; any = true }
  for (const list of s.pending.values()) for (const p of list) {
    if (!p.state || !p.bag || (p.edit && stored?.has(p.edit))) continue
    const [id, n] = p.bag
    if (n) sum(n > 0 ? add : spend, id, Math.abs(n))
  }
  for (const d of s.apart ?? []) if (d !== but) {
    for (const [item, n] of Object.entries(d.add)) sum(add, item, n)
    for (const [item, n] of Object.entries(d.spend)) sum(spend, item, n)
  }
  return any ? withoutDelta(inv, { add, spend, compiler: false }) : inv
}
/** Whether the bag on screen is this field's, read from storage, and so may be written there. */
const bagReady = (s: TerrainSession): boolean => terrainSession === s && s.kept === 'ready' && fieldLoaded(s)
/** The bag this field's writes go in with: the one on screen, or the one it closed with; null where it is not to be written. */
export const bagOf = (s: TerrainSession): Inventory | null => (bagReady(s) ? useTerrain.getState().inventory : s.bag ?? null)

/** A write under way that something in the bag waits for: a field closing waits for it too. */
export function underWay<T>(s: TerrainSession, p: Promise<T>): Promise<T> {
  const all = (s.flying ??= new Set()), done = (): void => { all.delete(p) }
  all.add(p)
  p.then(done, done)
  return p
}

/**
 * Changes kept as one batch: one database write and one state update for
 * all of them, however many (a smash can clear thousands of cells: review of
 * #943), and each chunk past FOLD_AT folded once. `bag`: what each did to the
 * bag. Resolves to the places of those another tab had been before (`whole`:
 * all of them, when one was); null where nothing is stored, and none can be.
 * `also` is written in the same step, and `rows` for what of each chunk was stored; `spends` is the row they all go
 * in with, or not at all (chunkStore.ts CellEdit).
 */
function recordMany(s: TerrainSession, changes: readonly Change[], bag?: (i: number) => PendingChange['bag'], whole = false, also?: CellEdit['also'], rows?: NonNullable<CellEdit['rows']>['put'], spends?: StepRow): Promise<ReadonlySet<number>> | null {
  if (!changes.length) return null
  unsandbox(s, changes)
  const made = new Map<string, PendingChange[]>()
  const all: PendingChange[] = []
  const full = new Set<string>()
  const noted = new Map<string, Array<Parameters<typeof noteChange>[1]>>()
  const knew = new Map<string, Set<number> | null>()
  const said = new Map<string, (cell: number) => number | null>()
  const owes: Array<[string, PendingChange]> = []
  const when = new Map<string, (cell: number) => number>()
  const saidWhen = (chunk: string): ((cell: number) => number) => { const w = when.get(chunk) ?? saidAtByYourOthers(chunk); when.set(chunk, w); return w }
  const group = groups++
  changes.forEach((change, i) => {
    const slot = s.world.slotByKey(change.chunk)
    const ownBefore = slot?.own ? slot.own[change.cell] : change.was
    const relayed = !whole && ownFromRelay(s, slot, change.cell, change.was)
    if (slot?.own) slot.own[change.cell] = change.id
    // What it was, for the layer: setting a cell to its ground over someone else's block is written as a change (DECK-0009 §5.4).
    const notes = noted.get(change.chunk) ?? []
    if (!said.has(change.chunk)) said.set(change.chunk, saidByYourOthers(change.chunk))
    const note: Parameters<typeof noteChange>[1] = slot?.generated ? { cell: change.cell, ownBefore, ownAfter: change.id, shownBefore: change.was, ground: slot.generated[change.cell], theirs: said.get(change.chunk)!(change.cell) } : undefined
    if (note) note.taken = takenBy(relayed ? { ...note, ownBefore: change.was } : note)
    notes.push(note)
    noted.set(change.chunk, notes)
    if (!knew.has(change.chunk)) knew.set(change.chunk, explicitKnown(change.chunk))
    const explicit = knew.get(change.chunk)
    const id = change.id
    const owe = owing.get(`${change.chunk}|${change.cell}`)
    const p: PendingChange = {
      seq: s.nextSeq++, change, state: s.db ? 'flight' : 'lost', bag: bag?.(i),
      edit: {
        // With what is kept not read, nobody knows whether it was explicit.
        cell: change.cell, id, before: relayed ? change.was : ownBefore, ...(s.kept === 'memory' && !relayed ? { shown: change.was } : {}), explicit: s.kept === 'memory' ? undefined : explicit?.has(change.cell),
        ...(owe ? { owe } : {}),
        ...(note && explicit ? { explicitAfter: (was: boolean) => explicitAfter(was, note), noted: { theirs: note.theirs ?? null, taken: note.taken ?? null, ...(note.taken && note.taken[1] === note.theirs ? { at: saidWhen(change.chunk)(change.cell) } : {}) } } : {}),
        // A block owed (putBagRight): the one placed next pays, and is not placed.
        ...(whole ? { group } : {}),
        ...(also && i === 0 ? { also } : {}),
        ...(rows ? { rows: { put: rows, place: i } } : {}),
        ...(spends ? { spends } : {}),
        allowed: () => {
          if (p.paid) return false
          const owed = p.bag && p.bag[1] < 0 ? s.debt?.get(id) ?? 0 : 0
          if (owed <= 0) return true
          s.debt!.set(id, owed - 1)
          p.bag = null
          return !(p.paid = true)
        },
      },
    }
    all.push(p)
    if (owe) owes.push([change.chunk, p])
    const list = s.pending.get(change.chunk) ?? []
    list.push(p)
    s.pending.set(change.chunk, list)
    const mine = made.get(change.chunk) ?? []
    mine.push(p)
    made.set(change.chunk, mine)
    s.version++
    if (list.length >= FOLD_AT) full.add(change.chunk)
    // What the next change in this batch finds in the same cell.
    if (note && explicit) { if (explicitAfter(explicit.has(change.cell), note)) explicit.add(change.cell); else explicit.delete(change.cell) }
  })
  owing.clear()
  const stored = s.db || s.kept === 'memory' ? store(s, made) : null
  if (owes.length) void stored?.then(() => {
    // Settled once stored: those storage did not take yet, when it does.
    for (const [chunk, p] of owes) if (p.state === 'lost') (s.landing ??= []).push([[p], () => { void oweStored([chunk]) }])
    return oweStored([...new Set(owes.filter(([, p]) => !p.state).map(([chunk]) => chunk))])
  })
  for (const [chunk, notes] of noted) noteChanges(chunk, notes, !!s.db)
  useTerrain.setState({ waiting: countWaiting(s) })
  if ((s.storeFails ?? 0) < STORE_FAILS) for (const chunk of full) void foldFull(s, chunk)
  if (!stored) return null
  const first = stored.then((no) => new Set(all.flatMap((p, i) => (no.has(p) ? [i] : []))))
  batches.set(first, all)
  landed.set(first, stored.then(() => (all.some((p) => p.state) ? new Promise<void>((done) => { (s.landing ??= []).push([all, done]) }) : undefined)))
  return first
}

/** For a batch taken from the field (a blast, a strike, a smash's blocks): which of it another tab had taken first. */
const takenFirst = new WeakMap<object, Promise<ReadonlySet<number>>>()
const landed = new WeakMap<object, Promise<void>>()
const batches = new WeakMap<object, PendingChange[]>()
/** `tell` hears which places of a batch (as blast and strike returned it) were taken first, by another tab or on an earlier visit not read yet, whenever that is known: already put back. */
export function whenTaken(s: TerrainSession, taken: object, tell: (no: ReadonlySet<number>) => void): void {
  const all = batches.get(takenFirst.get(taken) ?? taken)
  if (all) (s.watching ??= []).push([all, tell])
}
/** Resolves once a batch's changes are stored: at once as a rule, later where storage did not take them, never where they were refused. Null for a batch the field did not take. */
export const blocksStored = (taken: object): Promise<void> | null => { const first = takenFirst.get(taken); return (first && landed.get(first)) ?? null }
/** The places in `taken` (as blast and strike returned it) another tab of this device had taken first, already put back; null for a batch the field did not take. */
export const alreadyTaken = (taken: object): Promise<ReadonlySet<number>> | null => takenFirst.get(taken) ?? null

/**
 * The preview grant's aiming wall (lib/swarm/swarmGrant.ts; review of #1301, H2): its blocks are recorded in your
 * layer on this device like any edit (owner, 2026-12-17: craters and the wall must survive a reload), and nothing of a
 * preview that held the grant is ever published (swarmGrant.ts swarmHeld: the hold is for good on that origin). The
 * cells it filled are kept too, per identity, next to it on the device: while a cell still shows the block the wall
 * left there it yields nothing (mined, blasted, struck) and nothing is smashed from it, so the wall mints nothing,
 * after a reload as well. Only ever on a preview host.
 */
const WALL_KEY = 'onosendai:swarm-wall:'
const walls = new Map<string, Map<string, Map<number, number>>>()

/** The wall's cells for `owner` (chunk, then cell, then the block it left), read from the device the first time. */
function wallOf(owner: string): Map<string, Map<number, number>> | null {
  if (!previewHost()) return null
  const had = walls.get(owner)
  if (had) return had
  const w = new Map<string, Map<number, number>>()
  try {
    const raw = localStorage.getItem(WALL_KEY + owner)
    if (raw) for (const [chunk, cells] of Object.entries(JSON.parse(raw) as Record<string, Array<[number, number]>>)) w.set(chunk, new Map(cells))
  } catch { /* none kept: none to hold back */ }
  walls.set(owner, w)
  return w
}

/**
 * The wall's cells kept: in localStorage (read at once) and in IndexedDB (terrainDb.ts writeSwarmWall), so a refused or
 * cleared localStorage never lets a reload mint wall blocks, and the IndexedDB row holds the device (review of
 * 475faa81).
 */
function keepWall(s: TerrainSession, w: Map<string, Map<number, number>>): void {
  const out: Record<string, Array<[number, number]>> = {}
  for (const [chunk, m] of w) if (m.size) out[chunk] = [...m]
  try {
    if (Object.keys(out).length) localStorage.setItem(WALL_KEY + s.owner, JSON.stringify(out))
    else localStorage.removeItem(WALL_KEY + s.owner)
  } catch { /* the IndexedDB copy below */ }
  if (s.db) keep(writeSwarmWall(s.db, s.owner, out))
}

/** At load: the wall's cells kept in IndexedDB joined to what localStorage held (either may have been lost). */
async function loadWall(s: TerrainSession, db: IDBDatabase): Promise<void> {
  const w = wallOf(s.owner)
  if (!w) return
  const kept = await readSwarmWall(db, s.owner).catch(() => ({} as Record<string, Array<[number, number]>>))
  let added = false
  for (const [chunk, cells] of Object.entries(kept)) {
    const m = w.get(chunk) ?? new Map<number, number>()
    for (const [cell, id] of cells) if (!m.has(cell)) { m.set(cell, id); added = true }
    w.set(chunk, m)
  }
  if (added) keepWall(s, w)
}

/** The wall's blocks, just recorded, kept as the wall's. */
function markWall(s: TerrainSession, changes: readonly Change[]): void {
  const w = wallOf(s.owner)
  if (!w || !changes.length) return
  for (const c of changes) {
    const m = w.get(c.chunk) ?? new Map<number, number>()
    m.set(c.cell, c.id)
    w.set(c.chunk, m)
  }
  keepWall(s, w)
}

/** Whether a cell (cs offsets) still shows the block the aiming wall left there. */
export function sandboxed(s: TerrainSession, cell: readonly [number, number, number] | readonly number[]): boolean {
  const w = wallOf(s.owner)
  if (!w || !w.size) return false
  const at = s.world.locate(cell[0], cell[1], cell[2])
  if (!at.slot) return false
  const left = w.get(at.slot.key)?.get(at.cell)
  return left !== undefined && s.world.blockCs(cell[0], cell[1], cell[2]) === left
}

/** A change recorded over a wall cell: the cell is no longer the wall's. */
function unsandbox(s: TerrainSession, changes: readonly Change[]): void {
  const w = wallOf(s.owner)
  if (!w || !w.size) return
  let any = false
  for (const c of changes) if (w.get(c.chunk)?.delete(c.cell)) any = true
  if (any) keepWall(s, w)
}

/** For tests: the walls read again from the device, as a reload would. */
export function forgetWallsForTest(): void { walls.clear() }

/** The destroyed cells per chunk this field has read or made (DESIGN §1.5), by field. */
const destroyedOf = new WeakMap<TerrainSession, Map<string, Set<number>>>()

/** The chunks whose destroyed cells a strike under the preview grant made some of, by field: their rows stay tagged. */
const grantDestroyedOf = new WeakMap<TerrainSession, Set<string>>()
/** A chunk's kept row being read (destroyedIn, noteDestroyed's first), by field: a write waits for it, so its tag is known. */
const destroyedReads = new WeakMap<TerrainSession, Map<string, Promise<void>>>()

function grantedOf(s: TerrainSession): Set<string> {
  const g = grantDestroyedOf.get(s) ?? new Set<string>()
  grantDestroyedOf.set(s, g)
  return g
}

/** Read a chunk's kept row into `set` once, its grant tag with it (review of 6ff6703e: never rewritten untagged). */
function readKeptDestroyed(s: TerrainSession, db: IDBDatabase, chunk: string, set: Set<number>): Promise<void> {
  const reads = destroyedReads.get(s) ?? new Map<string, Promise<void>>()
  destroyedReads.set(s, reads)
  const had = reads.get(chunk)
  if (had) return had
  // One that fails is read again the next time it is asked for.
  const p = readDestroyedRow(db, s.owner, chunk).then((k) => { for (const c of k.cells) set.add(c); if (k.grant) grantedOf(s).add(chunk) }, () => { reads.delete(chunk) })
  reads.set(chunk, p)
  return p
}

/** Cells destroyed in a chunk: kept in memory and on the device, never published; `grant` for a strike under the preview grant. */
function noteDestroyed(s: TerrainSession, chunk: string, cells: readonly number[], grant = false): void {
  const all = destroyedOf.get(s) ?? new Map<string, Set<number>>()
  destroyedOf.set(s, all)
  const granted = grantedOf(s)
  if (grant) granted.add(chunk)
  const set = all.get(chunk) ?? new Set<number>()
  for (const c of cells) set.add(c)
  all.set(chunk, set)
  // Read what was kept too, for the card; the write itself keeps it (writeDestroyed), its grant tag included.
  const db = s.db
  if (!db) return
  void readKeptDestroyed(s, db, chunk, set)
    .then(() => writeDestroyed(db, s.owner, chunk, set, granted.has(chunk))).catch(() => { /* kept in memory for this visit */ })
}

/** The cells a swarm pod's strikes destroyed in a chunk, as this device kept them (the survey card reads them). */
export async function destroyedIn(key: string, s: TerrainSession | null = terrainSession): Promise<ReadonlySet<number>> {
  if (!s) return new Set()
  const all = destroyedOf.get(s) ?? new Map<string, Set<number>>()
  destroyedOf.set(s, all)
  const had = all.get(key)
  const set = had ?? new Set<number>()
  if (!had) all.set(key, set)
  // Read with its grant tag: a later strike in the chunk keeps the row tagged (review of 6ff6703e).
  if (s.db) await readKeptDestroyed(s, s.db, key, set)
  return set
}

/** Whether a chunk is someone else's home, asked at most once a second per chunk (a strike asks for up to 31 cells). */
const homeAsked = new Map<string, { at: number; home: boolean }>()
function homeHereCached(key: string, me: string, owner: string): boolean {
  const now = Date.now()
  // Asked for whom it is asked: another identity's answer (whose home is left out) is never reused.
  const k = `${me}|${owner}|${key}`
  const had = homeAsked.get(k)
  if (had && now - had.at < 1000) return had.home
  const home = othersHomeHere(key, [me, owner])
  if (homeAsked.size > 256) homeAsked.clear()
  homeAsked.set(k, { at: now, home })
  return home
}

/**
 * Why a missile may not write a cell holding a block (store/useSwarm.ts plans with it, and strike above skips by it),
 * or null when it may: `range`, its chunk past the ring you publish from (DRAW_RING round you, DESIGN §1.4); `locked`,
 * a chunk this release cannot write or one not surveyed; `other`, no field, or the tour (which writes nothing). Where
 * you stand is read once, when the gate is made. Only asks: a chunk shown to you becomes yours when a strike is written
 * in it (surveyShown), never while one is planned.
 */
export function strikeGate(s: TerrainSession | null = terrainSession): (c: readonly [number, number, number]) => 'range' | 'locked' | 'other' | null {
  if (!s || tourBuildsNothing()) return () => 'other'
  const head = offsetOf(s, headNow())
  const [hx, hy, hz] = TerrainWorld.chunkOf(head[0], head[1], head[2])
  return (c) => {
    const [cx, cy, cz] = TerrainWorld.chunkOf(c[0], c[1], c[2])
    if (Math.max(Math.abs(cx - hx), Math.abs(cy - hy), Math.abs(cz - hz)) > DRAW_RING) return 'range'
    const at = s.world.locate(c[0], c[1], c[2])
    if (lockedHere(s, at.slot) || !mayBuild(s, at.slot)) return 'locked'
    return null
  }
}

/**
 * Whether a cell resists a missile (decision 1, lib/swarm/swarmRules.ts GRIEF_RULE): under B and C, a block someone
 * else's layer shows there (their placed block); under C, anything in someone else's home too. Your own blocks and
 * ground in the commons never resist.
 */
export function strikeResists(cell: readonly [number, number, number], s: TerrainSession | null = terrainSession, rule: 'A' | 'B' | 'C' = GRIEF_RULE): boolean {
  if (!s || rule === 'A') return false
  const slot = s.world.slotAtCs(cell[0], cell[1], cell[2])
  if (!slot) return false
  const me = useCyberspace.getState().identity.pubkey
  if (rule === 'C' && homeHereCached(slot.key, me, s.owner)) return true
  const at = s.world.locate(cell[0], cell[1], cell[2])
  const author = cellAuthor(slot.key, at.cell)
  return author !== null && author !== me && author !== s.owner
}

/** One more of something done, for the tutorial's TERRAIN route (TerrainState `tally`). */
function count(what: keyof TerrainState['tally']): void {
  const t = useTerrain.getState().tally
  useTerrain.setState({ tally: { ...t, [what]: t[what] + 1 } })
}

/** Emptyings waiting for a loading field's saved hotbar (forgetHeld), by owner and entry: UNDO deletes its own. */
const forgetting = new Set<string>()
const forgetKey = (e: Pick<HeldEntry, 'kind' | 'id'>, owner: string): string => `${owner}|${e.kind}:${e.id}`

/** The slot pointing at `entry` emptied (nothing else changes): the slot it was in, or -1. */
function emptyWhere(entry: Pick<HeldEntry, 'kind' | 'id'>): number {
  const inv = useTerrain.getState().inventory
  const at = slotOf(inv, entry)
  if (at < 0) {
    // Under a lent Voidsiren (lib/voidsiren/item.ts): gone from there too.
    const under = withoutCovered(inv, entry)
    if (under === inv) return -1
    saveInventory(under)
    return inv.hotbar.indexOf(VOIDSIREN_ID)
  }
  const next = emptiedSlot(inv, at)
  if (next !== inv) saveInventory(next)
  return at
}

/** The least time between two writes of the inventory's row for a run of missile spends, ms. */
const INVENTORY_WRITE_MS = 250
let inventoryWrite: ReturnType<typeof setTimeout> | null = null
/** When the last batched row was written (performance.now): a change soon after still joins the next batch. */
let inventoryWroteAt = -Infinity

/**
 * A barrage's spends held back now written: the inventory's row (saveInventory's `soon`) and the synced record's
 * batch (inventorySync changeSoon). TERRAIN closing, the page hidden or going away: the last spends are never lost.
 */
export function flushSpends(): void {
  flushInventorySoon()
  if (inventoryWrite === null) return
  clearTimeout(inventoryWrite)
  inventoryWrite = null
  const s = terrainSession
  if (s) saveBag(s)
}

/**
 * On a preview, a device that holds a material (or was given blocks to make them, or the Wells' kit) publishes nothing of its own from then
 * on (lib/swarm/swarmGrant.ts swarmHeld): no made block, and no block a preview gave, reaches the relays the live app
 * reads. Nothing on production, which makes none, nor once they are released.
 */
function holdMade(inv: Inventory, s: TerrainSession | null): void {
  if (!previewHost() || !(materialsSwitched() || wellsGranted() || (!MATERIALS_RELEASED && Object.keys(inv.counts).some((id) => inMadeRange(Number(id)))))) return
  if (s && madeHeld.has(s)) return
  if (s?.db) { madeHeld.add(s); keep(writeMadeHeld(s.db, s.owner)) }
  markSwarmHeld()
}
const madeHeld = new WeakSet<TerrainSession>()

/** `a` with `b` after it. */
function deltaAfter(a: InventoryDelta, b: InventoryDelta): InventoryDelta {
  const sum = (x: Record<string, number>, y: Record<string, number>): Record<string, number> => { const o = { ...x }; for (const [k, n] of Object.entries(y)) o[k] = (o[k] ?? 0) + n; return o }
  return { ...a, ...b, add: sum(a.add, b.add), spend: sum(a.spend, b.spend), compiler: a.compiler || b.compiler, ...(a.salvage || b.salvage ? { salvage: { ...b.salvage, ...a.salvage } } : {}),
    ...(a.tools || b.tools ? { tools: [...new Set([...(a.tools ?? []), ...(b.tools ?? [])])] } : {}), ...(a.shipNames || b.shipNames ? { shipNames: { ...b.shipNames, ...a.shipNames } } : {}) }
}

const nothingYet = (): Pick<Unsaved, 'bag' | 'salvaged' | 'prizes'> => ({ bag: { add: {}, spend: {}, compiler: false }, salvaged: [], prizes: [] })
/** All a visit did to the bag that is not recorded. */
const unsavedBag = (u: Unsaved): InventoryDelta => u.prizes.reduce((d, p) => deltaAfter(d, p.gave), u.bag)
/** Its blocks are stored: the bag's record says so too, at once. */
function recordUnsaved(owner: string, u: Unsaved): void {
  const { bag, salvaged, prizes } = u
  Object.assign(u, nothingYet())
  noteDelta(owner, bag, salvaged)
  for (const p of prizes) recordHeldPrize(owner, p.key, p.gave)
}

/** The bag with what is not stored yet in it: the record's totals do not know of it. */
function withUnsaved(s: TerrainSession | null, inv: Inventory): Inventory {
  const did = s?.unsaved && unsavedBag(s.unsaved)
  return did && !emptyDelta(did) && recordDrives(s.owner) ? inventoryFrom(inv, withDelta(inventoryRecordFor(s.owner), 'unsaved', did, nowSeconds())) : inv
}

/**
 * A change of the bag, recorded (store/inventorySync.ts noteInventory). `blocks`: it is what a change of blocks gave or
 * took, so with those not stored it waits for them. `tied`: what its count waits for once storage is open; until then it is
 * in none (Unsaved), and recorded when they are (saveLate).
 */
export function noteBag(s: TerrainSession, prev: Inventory, next: Inventory, blocks: boolean, salvaged: readonly SalvagedAt[] = [], tied?: Tied): Inventory {
  const u = s.unsaved
  if (!u) return noteInventory(s.owner, prev, next, salvaged, tied)
  if (!blocks) return withUnsaved(s, noteInventory(s.owner, prev, next, salvaged))
  const did = deltaOf(prev, next), key = prizeGiven()
  if (emptyDelta(did)) return next
  if (key) {
    const had = u.prizes.find((p) => p.key === key)
    if (had) had.gave = deltaAfter(had.gave, did)
    else u.prizes.push({ key, gave: did })
    holdPrize(key)
  } else {
    u.bag = deltaAfter(u.bag, did)
    u.salvaged.push(...salvaged)
  }
  sayUnsaved(s)
  return next
}

function saveInventory(given: Inventory, soon = false, blocks = false, tied?: Tied): void {
  holdMade(given, terrainSession)
  // The typed slots only where the old list has nothing (lib/terrain/hotbarSlots.ts): a block put in a typed slot wins it.
  // A preview's test cores never more than the cores held (terrainDb.ts withTestCoresClamped): none of yours read as one.
  const inv = withTestCoresClamped(given.held ? attachHeld(given, given.held) : given)
  const s = terrainSession
  // Recorded for sync once the field's saved inventory is read (store/inventorySync.ts): the counts come back as the
  // totals across your devices. Before that, the read overwrites whatever this was (#960).
  const was = useTerrain.getState().inventory
  // A prize waits with the blocks it was made of, and so does all after it: it may spend what the prize gave.
  const kept = s && fieldLoaded(s) ? noteBag(s, was, inv, blocks || prizeGiven() !== null || !!s.unsaved?.prizes.length, [], tied) : inv
  noteVoidsirenBar(was, kept)
  useTerrain.setState({ inventory: kept })
  if (!s?.db) return
  // A barrage's spends (`soon`): one write of the latest inventory after INVENTORY_WRITE_MS, never one per missile; any
  // change while that write waits (a strike's drops picked up) joins it. TERRAIN closing and the page going write at
  // once (flushSpends).
  if (soon || inventoryWrite !== null || performance.now() - inventoryWroteAt < INVENTORY_WRITE_MS) {
    if (inventoryWrite !== null) return
    inventoryWrite = setTimeout(() => {
      inventoryWrite = null
      inventoryWroteAt = performance.now()
      if (terrainSession === s) saveBag(s)
    }, INVENTORY_WRITE_MS)
    return
  }
  if (inventoryWrite !== null) { clearTimeout(inventoryWrite); inventoryWrite = null }
  saveBag(s, kept)
}

/** The bag as it is when storage's turn comes, or `inv` where another field is on screen by then (bagFor). */
function saveBag(s: TerrainSession, inv = useTerrain.getState().inventory): void {
  if (s.db) keep(writeBag(s.db, s.owner, () => bagFor(s, terrainSession === s ? useTerrain.getState().inventory : s.bag ?? inv)))
}

/**
 * Another device's numbers merged in (store/inventorySync.ts): the new totals
 * in the bag, the hotbar and the chosen slot as they are. Only into a field
 * whose saved inventory is read: one still loading reads the record when it is.
 */
function syncedIn(owner: string): void {
  const s = terrainSession
  if (!s || s.owner !== owner || !fieldLoaded(s)) return
  const inv = useTerrain.getState().inventory
  const next = withTestCoresClamped(withUnsaved(s, syncedInventory(owner, inv)))
  if (next === inv) return
  useTerrain.setState({ inventory: next })
  saveBag(s, next)
}
onInventoryMerged(syncedIn)

/**
 * The ground a chunk is built at here (DECK-0009 §3.10, §7.5, §3.10a).
 * Where you claimed it: what your published layer names (carried forward),
 * else what this device kept from your first claim, else your layer's, else
 * 2 (every chunk surveyed before revision 3); but a develop this device made
 * stays a develop where your published layer is an earlier build's survey
 * of the same date (cyberspace #130's Note), and it is published again
 * (build, rewrittenDevelop). Where you did not: the base others' surveys
 * give you, else the revision a fresh survey writes.
 */
function chunkRevision(s: TerrainSession, key: string): BaseGround {
  if (!s.surveyedKeys.has(key) || s.unknown.has(key)) return generatorRevision(othersRevision(key))
  const kept = s.revisions.get(key)
  const layer = s.layers.get(key)
  const pub = publishedPlane(key)
  const restoring = kept?.revision === OPEN_GROUND && !!pub && pub.revision !== OPEN_GROUND && pub.surveyed === kept.surveyed
  const revision = restoring ? OPEN_GROUND : pub?.revision ?? kept?.revision ?? (layer ? layerRevision(layer) : null) ?? 2
  if (!kept || kept.revision !== revision) {
    const at: ChunkSurvey = { revision, surveyed: pub?.surveyed ?? kept?.surveyed ?? nowSeconds() }
    s.revisions.set(key, at)
    if (kept && s.db) keep(writeSurveyed(s.db, s.owner, key, Date.now(), at))
  }
  return revision
}

/** Read a surveyed chunk's layer and log, generate its ground at its revision, and put its blocks in the world. */
function build(s: TerrainSession, slot: ChunkSlot, forLook = false): Promise<void> {
  if (!slot.inSpace || s.building.has(slot.key)) return Promise.resolve()
  const run = buildNow(s, slot, forLook).finally(() => { if (builds.get(slot.key) === run) builds.delete(slot.key) })
  builds.set(slot.key, run)
  return run
}
/** The chunks being built now, for one that has to be read again after (reread). */
const builds = new Map<string, Promise<void>>()

async function buildNow(s: TerrainSession, slot: ChunkSlot, forLook: boolean): Promise<void> {
  s.building.add(slot.key)
  // Built for the look centre only (terrain/lookCentre.ts): drawn, never a publish scheduled from it (its changes kept
  // from before wait for the chunks round you to reach it, when it is built again as theirs).
  if (forLook) lookBuilt.add(slot.key)
  else lookBuilt.delete(slot.key)
  try {
    if (s.db) {
      // As stored now, whichever tab of this device wrote it; what this one has not stored yet goes over it.
      const kept = await readChunk(s.db, s.owner, slot.key).catch(() => null)
      if (terrainSession !== s) return
      if (!kept) (s.unread ??= new Set()).add(slot.key)
      else {
        s.unread?.delete(slot.key)
        if (kept.layer) s.layers.set(slot.key, kept.layer)
        else s.layers.delete(slot.key)
        s.unreadable.delete(slot.key)
        stampsOf(s).set(slot.key, kept.stamp)
        const log: PendingChange[] = kept.ops.map((op) => ({ seq: op.seq, change: { chunk: op.chunk, cell: op.cell, id: op.id, was: EMPTY } }))
        const list = [...log, ...(s.pending.get(slot.key) ?? []).filter((p) => p.state)]
        if (list.length) s.pending.set(slot.key, list)
        else s.pending.delete(slot.key)
        // Claimed in another tab meanwhile.
        if (kept.claim && !s.surveyedKeys.has(slot.key)) { s.surveyedKeys.add(slot.key); s.revisions.set(slot.key, kept.claim) }
      }
      await rereadRow(slot.key)
    }
    // What your published layer names here is read first: the revision it names is the chunk's (§3.10). Changes kept
    // from before wait to be published again only where you are, never round the look centre.
    await prepareChunk(slot.key, !forLook)
    if (terrainSession !== s) return
    const revision = chunkRevision(s, slot.key)
    // Open ground (§3.10a) is every cell empty, generated by nobody.
    const g = slot.generated && slot.revision === revision && slot.ground !== undefined ? { blocks: slot.generated, facts: slot.ground } : await groundOfBase(slot.base, revision)
    // Yours to draw where you claimed it at a ground this build knows (a claim kept at an unknown revision is not drawn as yours).
    const mine = s.surveyedKeys.has(slot.key) && !s.unknown.has(slot.key)
    // A layer kept against another ground is read over that one (a develop's over a survey an earlier build folded, and back).
    const layer = mine ? s.layers.get(slot.key) : undefined
    const lr = layer ? layerRevision(layer) : null
    const lg = lr !== null && lr !== revision ? (await groundOfBase(slot.base, lr)).blocks : null
    if (terrainSession !== s || s.world.slotByKey(slot.key) !== slot) return
    // Your own blocks where you claimed it, and everyone else's shared layers under them (store/terrainShare.ts).
    const own = mine ? builtBlocks(s, slot.key, g.blocks, revision, lg) : null
    // Blocks a new key carried in from your other keys' layers (store/terrainShare.ts, DECK-0009 §5.6) are yours here.
    if (own) applyCarried(slot.key, own, g.blocks, revision)
    slot.own = own
    slot.generated = g.blocks
    // What the generator said of this ground (its type and hardness), for the survey card (lib/terrain/assay.ts); a plot has none.
    slot.ground = g.facts
    s.world.setBlocks(slot.key, g.blocks, viewOf(slot.key, g.blocks, own, revision, s.revisions.get(slot.key)?.surveyed))
    slot.revision = revision
    s.version++
    if (own) noteSweptAlready(s, slot)
    useTerrain.setState({ waiting: countWaiting(s) })
    // A develop of yours an earlier build published again as a survey of the same date goes out again as the develop (§3.10a).
    const kept = s.revisions.get(slot.key)
    if (!forLook && own && revision === OPEN_GROUND && kept?.revision === OPEN_GROUND && rewrittenDevelop(slot.key, kept.surveyed)) noteChange(slot.key)
  } finally {
    s.building.delete(slot.key)
  }
}

/** Make a field for the identity and plane on screen, round `at`; what it kept is read in the background (`ready`), once the one `before` it has settled. */
function makeField(owner: string, plane: number, at: Position, before: Promise<void> | null = null): TerrainSession {
  const world = new TerrainWorld(chunkOf(at.x, at.y, at.z, plane), CS_AXES)
  const s: TerrainSession = {
    owner, plane, world, pending: new Map(), layers: new Map(), surveyedKeys: new Set(), revisions: new Map(), unreadable: new Set(), unknown: new Set(), building: new Set(),
    nextSeq: 1, db: null, version: 0, ready: Promise.resolve(), kept: 'loading',
  }
  // Another identity's field (or the first): the inventory in memory starts empty before the read, so the identity
  // before's counts never show for this one, in the bag or in ITEMS' MINING, even when the read fails ('memory').
  // The same identity's new field (another plane, far away) keeps it: with no storage it is this visit's only copy.
  const was = terrainSession
  if (was?.unsaved) was.unsaved.left = useTerrain.getState().inventory
  if (was?.owner !== owner) useTerrain.setState({ inventory: emptyInventory() })
  s.ready = (async () => {
    if (before) await before.catch(() => undefined)
    let db: IDBDatabase | null = null
    // This identity's changes going into storage just now: read once they are there. With none, nothing waits: a bag put
    // right without storage must be there before anything done next (its slots, a ship's seat).
    const going = savingLate.get(owner)
    if (going) { await going; if (terrainSession !== s) return }
    // Those storage has not opened for yet: this field goes on with them, and storage opens for both at once.
    const waiting = unsavedFields.get(owner)
    if (waiting?.unsaved) { takeOver(s, waiting, waiting.unsaved); return }
    try {
      db = await openTerrainDb()
      const kept = await readOwner(db, owner)
      // The database joins the field only once what it kept is read: a change in between never overwrites the saved inventory.
      if (terrainSession !== s) { db.close(); return }
      for (const k of kept.surveyed) s.surveyedKeys.add(k)
      for (const [k, at] of kept.revisions) s.revisions.set(k, at)
      for (const k of kept.unknown) s.unknown.add(k)
      s.nextSeq = Math.max(s.nextSeq, kept.nextSeq)
      s.db = db
      // One that cannot be read is read again when TERRAIN opens (terrainShare.ts ownKey).
      await loadBuilder(db, owner).catch(() => undefined)
      // The preview grant's wall as kept in IndexedDB too, before anything can be mined (review of 475faa81).
      await loadWall(s, db).catch(() => undefined)
      // The record across your devices (store/inventorySync.ts): what this device held counted once, the totals shown.
      showBag(s, kept.inventory, loadedInventory(owner, kept.inventory) ?? kept.inventory)
      s.kept = 'ready'
      nudgeInventory('read')
      for (const f of quarryHooks.fieldReady) { try { f(s) } catch { /* one listener failing never stops the field */ } }
    } catch {
      db?.close()
      if (terrainSession === s) {
        if (db) releaseBuilderDb(owner, db)
        s.db = null
        // No storage here (a private window, a refusal, one slow to answer): the inventory in memory is this visit's own.
        // Only when this device's record already holds what it kept (store/inventorySync.ts loadedInventory).
        const synced = loadedInventory(owner, null)
        const inv = useTerrain.getState().inventory
        const now = withVoidsiren(synced ?? inv, inv.hotbar.indexOf(VOIDSIREN_ID))
        if (now !== inv) useTerrain.setState({ inventory: now })
        s.kept = 'memory'
        s.unsaved = { ...nothingYet(), from: useTerrain.getState().inventory }
        s.debt ??= new Map()
        unsavedFields.set(owner, s)
        keepOpening()
      }
    }
  })()
  return s
}

/** A field's bag as read (`row`) and as the record says (`inventory`), on screen, with what a preview build grants. */
function showBag(s: TerrainSession, row: Inventory, inventory: Inventory): void {
  const owner = s.owner
  // A preview build's Compiler to test with (lib/blueprint/devGrant.ts): on when the preview grants it, off again when not. Production never grants.
  if (compilerGranted() && !inventory.compiler) inventory = withCompiler(inventory, 'granted')
  else if (!compilerGranted() && inventory.compiler === 'granted') inventory = withoutCompiler(inventory)
  // A preview build's swarm pod and test missiles (lib/swarm/swarmGrant.ts), the same way: never on production.
  inventory = grantedSwarm(inventory, owner)
  // A preview build's ships to fly (lib/ships/shipGrant.ts), the same way: never on production.
  inventory = grantedShips(inventory)
  // A preview build's Singularity cores to test gravity wells with (terrainDb.ts withCoreGrant): topped up to 32 on each
  // load, never synced. Production never grants, and takes any away.
  inventory = withCoreGrant(inventory)
  // A preview build's Auroras to test with (lib/aurora/auroraGrant.ts): on the bar once, never synced.
  if (aurorasHeld(inventory) > 0 && inventory.auroras === undefined && !inventory.hotbar.includes(AURORA_ID)) inventory = backOnBar(inventory, AURORA_ID)
  // A preview build's Region Markers to test with (lib/marker/markerFlag.ts), the same way.
  if (markersHeld(inventory) > 0 && inventory.markers === undefined && !inventory.hotbar.includes(MARKER_ID)) inventory = backOnBar(inventory, MARKER_ID)
  // A preview build's ingredients for the materials (lib/materials/materialGrant.ts), recorded as gains so a merge keeps
  // them: the device is held first, so the record never leaves it.
  holdMade(inventory, s)
  const kit = withMaterialKit(inventory)
  if (kit !== inventory) inventory = noteInventory(owner, inventory, kit)
  // A preview build's Wells to try (lib/gravityWell/wellKit.ts, `?wells=1`), the same way: the device is held already.
  const wells = withWellKit(inventory)
  if (wells !== inventory) inventory = noteInventory(owner, inventory, wells)
  // A lent Voidsiren (lib/voidsiren/item.ts), in the slot it was in when the field is only made again: in memory, never kept.
  useTerrain.setState({ inventory: withVoidsiren(inventory, useTerrain.getState().inventory.hotbar.indexOf(VOIDSIREN_ID)) })
  // What the load changed (this device's entry beside the counts, the totals across your devices) is kept in the row at
  // once, not only at the next change: the entry is what stops a lost sync record from counting the bag twice (review of #972).
  if (inventory !== row) saveBag(s, inventory)
}

/* ---- STORAGE THAT OPENS LATE ----
 *
 * IndexedDB can take longer to open than a visit can wait (openTerrainDb): a page kept busy as it starts, a browser that
 * answers late. The field then goes on in memory, and storage is asked for again until it opens. What was changed
 * meanwhile goes in as any other change does, each cell checked against what is stored (chunkStore.ts writeEdits): the
 * visit never saw what was kept, so a block mined, placed or spent there before is refused here and the bag put right.
 * Nothing kept is ever written over: the bag's row is read again and what the visit gained and spent is done to that,
 * and only once the blocks are stored. Until then nothing of it leaves the page: not the bag's record, not a layer.
 */

/** Fields with changes storage has not opened for, by identity: the one on screen, and any left meanwhile. */
const unsavedFields = new Map<string, TerrainSession>()
/** The identities whose changes are going into storage now. */
const savingLate = new Map<string, Promise<void>>()
/** From one try to the next (ms), twice as long after each more; and how long a try waits for its answer. */
const OPEN_AGAIN_MS = 250, OPEN_AGAIN_MOST_MS = 15_000, OPEN_AGAIN_WAIT_MS = 60_000
let openingAgain = false
let openNow: (() => void) | null = null
/** Storage answered someone else (store/useQuarry.ts withDb): asked at once, not at the next try. */
export function storageAnswers(): void { openNow?.() }

function keepOpening(): void {
  if (openingAgain) return
  openingAgain = true
  void (async () => {
    for (let wait = OPEN_AGAIN_MS; unsavedFields.size; wait = Math.min(OPEN_AGAIN_MOST_MS, wait * 2)) {
      await new Promise<void>((r) => { const t = setTimeout(r, wait); openNow = () => { clearTimeout(t); r() } })
      openNow = null
      if (!unsavedFields.size) break
      const db = await openTerrainDb(OPEN_AGAIN_WAIT_MS).catch(() => null)
      if (!db) continue
      let own: IDBDatabase | null = db
      for (const s of [...unsavedFields.values()]) {
        // Each field has a connection of its own: it closes it when it goes.
        own ??= await openTerrainDb().catch(() => null)
        if (!own) break
        const saving = saveLate(s, own).catch(() => false)
        savingLate.set(s.owner, saving.then(() => undefined))
        const taken = await saving
        savingLate.delete(s.owner)
        if (taken) own = null
      }
      own?.close()
    }
  })().finally(() => { openingAgain = false; if (unsavedFields.size) keepOpening() })
}

/** A new field of an identity whose last one still waits for storage: it goes on with what that one changed. */
function takeOver(s: TerrainSession, from: TerrainSession, u: Unsaved): void {
  // The one before tries nothing more by itself: what it waited with, this one stores.
  if (from.storeTimer) clearTimeout(from.storeTimer.id)
  from.storeTimer = undefined
  Object.assign(s, { pending: from.pending, surveyedKeys: from.surveyedKeys, revisions: from.revisions, debt: from.debt, landing: from.landing, watching: from.watching, unsaved: u, nextSeq: from.nextSeq })
  const destroyed = destroyedOf.get(from), granted = grantDestroyedOf.get(from)
  if (destroyed) destroyedOf.set(s, destroyed)
  if (granted) grantDestroyedOf.set(s, granted)
  s.kept = 'memory'
  useTerrain.setState({ inventory: u.left ?? useTerrain.getState().inventory, waiting: countWaiting(s) })
  unsavedFields.set(s.owner, s)
  keepOpening()
}

/** Whether a field changed anything that is not stored. */
function anyUnsaved(s: TerrainSession): boolean {
  if (s.pending.size > 0 || s.surveyedKeys.size > 0 || !!destroyedOf.get(s)?.size) return true
  const u = s.unsaved
  if (!u) return false
  const bag = terrainSession === s ? useTerrain.getState().inventory : u.left ?? u.from
  return !emptyDelta(unsavedBag(u)) || (!recordDrives(s.owner) && !emptyDelta(deltaOf(u.from, bag)))
}

/** A field's changes into the storage that opened, then the field onto it. True when the field took the connection. */
async function saveLate(s: TerrainSession, db: IDBDatabase): Promise<boolean> {
  const u = s.unsaved
  const waits = (): boolean => unsavedFields.get(s.owner) === s
  if (!u || !waits()) return false
  try {
    const kept = await readOwner(db, s.owner)
    if (!waits()) return false
    // A claim kept stands; one made meanwhile is kept now.
    const had = new Set(kept.surveyed)
    const claimed = [...s.surveyedKeys].filter((k) => !had.has(k))
    for (const k of kept.surveyed) s.surveyedKeys.add(k)
    for (const [k, at] of kept.revisions) s.revisions.set(k, at)
    for (const k of kept.unknown) s.unknown.add(k)
    s.nextSeq = Math.max(s.nextSeq, kept.nextSeq)
    for (const k of claimed) { const at = s.revisions.get(k); if (at) await writeSurveyed(db, s.owner, k, Date.now(), at) }
    // What this device held is in the record from here on, so what the visit did can be recorded as soon as its blocks are in.
    loadedInventory(s.owner, kept.inventory)
    u.db = db
    u.grounds = new Map()
    const live = (): boolean => terrainSession === s
    let row = kept.inventory, loaded = false
    // More may be changed while these go in.
    for (let more = true; more;) {
      for (const [chunk, l] of [...s.pending]) {
        if (u.grounds.has(chunk) || !l.some((p) => p.state)) continue
        const base = parseChunkKey(chunk)
        const revision = s.revisions.get(chunk)?.revision ?? 2
        // Claimed at a ground this build does not know: nothing is written there.
        if (s.unknown.has(chunk) || !base) for (const p of l) { if (p.edit) p.edit.allowed = () => false }
        u.grounds.set(chunk, { blocks: base ? (await groundOfBase(base, revision)).blocks : new Uint8Array(CELLS), revision })
      }
      const asked = [...s.pending.values()].flat().filter((p) => p.state)
      await storeLost(s)
      if (asked.length && asked.every((p) => p.state)) throw new Error('storage takes nothing')
      if (countUnstored(s)) continue
      // The page may close at any moment: nothing is waited for between the blocks and the bag's record.
      if (recordDrives(s.owner)) recordUnsaved(s.owner, u)
      if (live() && !loaded) {
        loaded = true
        await loadBuilder(db, s.owner).catch(() => undefined)
        await loadWall(s, db).catch(() => undefined)
      }
      row = (await readOwner(db, s.owner)).inventory
      more = countUnstored(s) > 0
    }
    // The bag as kept now, and in one step what this visit did to it.
    const now = live() ? useTerrain.getState().inventory : u.left ?? u.from
    const inventory = bagAfter(s.owner, u, row, now)
    const grounds = u.grounds
    unsavedFields.delete(s.owner)
    s.unsaved = undefined
    s.kept = 'ready'
    // What floats for it goes in with the bag, in one step: a page closed right after has both.
    if (!live()) { const left = quarryHooks.leftDrops?.(s.owner); await writeBag(db, s.owner, () => inventory, left?.drops); left?.stored(); return false }
    s.db = db
    // Drawn without what is kept, until each is read again (afterLate).
    for (const sl of s.world.slots) if (sl.blocks || s.building.has(sl.key)) (s.unread ??= new Set()).add(sl.key)
    showBag(s, row, inventory)
    // Changed since the last of them went in.
    void storeLost(s)
    void afterLate(s, new Set(grounds.keys()))
    return true
  } finally {
    if (s.db !== db) releaseBuilderDb(s.owner, db)
    if (s.unsaved) { s.unsaved.db = undefined; s.unsaved.grounds = undefined }
  }
}

const countUnstored = (s: TerrainSession): number => {
  let n = 0
  for (const l of s.pending.values()) for (const p of l) if (p.state) n++
  return n
}

/** The bag as kept, with what a visit without storage gained and spent, and recorded. */
function bagAfter(owner: string, u: Unsaved, row: Inventory, now: Inventory): Inventory {
  let inv = loadedInventory(owner, row) ?? row
  // Where the record says what the bag holds, all else the visit did is in it already.
  if (!recordDrives(owner)) {
    const did = deltaOf(u.from, now)
    if (!emptyDelta(did)) inv = inventoryFrom(inv, withDelta(withDelta(emptyRecord(), 'kept', deltaFromInventory(inv), 0), 'unsaved', did, 0))
  }
  recordUnsaved(owner, u)
  inv = syncedInventory(owner, inv)
  // What was in the hand stays there, where it is on the bar as kept.
  const hand = now.hotbar[now.slot], at = hand ? inv.hotbar.indexOf(hand) : -1
  return at >= 0 && at !== inv.slot ? { ...inv, slot: at } : inv
}

/** The field on its storage: every chunk on screen as it is kept, and all that waited for storage. */
async function afterLate(s: TerrainSession, changed: ReadonlySet<string>): Promise<void> {
  saidUnsaved(s)
  fieldKept((key) => !!s.world.slotByKey(key)?.blocks)
  nudgeInventory('read')
  for (const f of quarryHooks.fieldReady) { try { f(s) } catch { /* one listener failing never stops the field */ } }
  for (const [chunk, cells] of destroyedOf.get(s) ?? []) if (cells.size) noteDestroyed(s, chunk, [])
  const slots = [...s.world.slots].filter((sl) => s.unread?.has(sl.key)).sort((a, b) => Number(changed.has(b.key)) - Number(changed.has(a.key)))
  for (const sl of slots) { if (terrainSession !== s) return; await reread(s, sl.key).catch(() => undefined) }
  void syncTerrain()
}

/** How long a change waits for storage before it is said (ms): storage that opens in a moment is never mentioned. */
const SAY_UNSAVED_MS = 3000
/** Said on the chip, where a chain that cannot be saved is said too (store/useCyberspace.ts). */
export const UNSAVED_LABEL = 'BLOCKS NOT SAVED'
export const UNSAVED_META = "What you mine and build isn't saved yet. Keep this tab open."
let unsavedSoon: ReturnType<typeof setTimeout> | null = null
/** Tapped away, it comes back only for something new that is not saved, and never sooner than this (ms). */
const UNSAVED_QUIET_MS = 5 * 60_000
/** The chip as this said it, and until when it stays away once tapped away. */
let unsavedSaid: string | null = null
let unsavedQuiet = 0
const unsavedNow = (): boolean => !!terrainSession?.unsaved && anyUnsaved(terrainSession)
/** Something was changed that storage has not opened for: said if it stays that way. */
function sayUnsaved(s: TerrainSession): void {
  if (unsavedSaid !== null || unsavedSoon || s.kept !== 'memory' || Date.now() < unsavedQuiet) return
  unsavedSoon = setTimeout(() => {
    unsavedSoon = null
    if (!unsavedNow()) return
    // One word at a time there: a chain that is not saved comes first.
    if (useToast.getState().toast) { sayUnsaved(terrainSession!); return }
    useToast.getState().show({ label: UNSAVED_LABEL, meta: UNSAVED_META, mark: 'device', sticky: true })
    unsavedSaid = useToast.getState().toast?.id ?? null
  }, SAY_UNSAVED_MS)
}
useToast.subscribe(({ toast }, was) => {
  if (unsavedSaid === null || was.toast?.id !== unsavedSaid || toast?.id === unsavedSaid) return
  unsavedSaid = null
  if (!toast) unsavedQuiet = Date.now() + UNSAVED_QUIET_MS
  // Another word took its place: said again once that is gone.
  else if (unsavedNow()) sayUnsaved(terrainSession!)
})
/** It is stored: the chip goes. */
function saidUnsaved(s: TerrainSession): void {
  if (terrainSession !== s) return
  if (unsavedSoon) { clearTimeout(unsavedSoon); unsavedSoon = null }
  const up = unsavedSaid !== null && useToast.getState().toast?.id === unsavedSaid
  unsavedSaid = null
  unsavedQuiet = 0
  if (up) useToast.getState().dismiss()
}

/**
 * A field about to close: what storage did not take yet is tried once more, and then it is stored or it never was, in
 * the world and in the bag alike. The next field reads the bag only after that, so nothing waits past its own field and
 * is counted again in the next. Called while the field is still on screen.
 */
async function settleField(s: TerrainSession): Promise<void> {
  if (!s.db) return
  s.bag = bagOf(s) ?? undefined
  const landed = async (): Promise<void> => { while (s.flying?.size) await Promise.allSettled([...s.flying]) }
  await landed()
  await storeLost(s)
  for (const o of [...s.open ?? []]) await underWay(s, o.last()).catch(() => undefined)
  await landed()
  if (s.storeTimer) clearTimeout(s.storeTimer.id)
  s.storeTimer = undefined
  const never = [...s.pending.values()].flat().filter((p) => p.state)
  if (never.length || s.open?.size) {
    // The bag on screen is still this field's until the next one has read its own.
    if (terrainSession?.owner === s.owner && !fieldLoaded(terrainSession)) useTerrain.setState({ inventory: bagFor(s, useTerrain.getState().inventory) })
    for (const o of [...s.open ?? []]) o.never()
    for (const p of never) { p.out = true; if (p.tied) p.tied.never = true }
    for (const [chunk, l] of [...s.pending]) { const have = l.filter((p) => !p.state); if (have.length) s.pending.set(chunk, have); else s.pending.delete(chunk) }
    untied(s.owner)
    tellOut(s, new Set(never))
  }
  s.bag = undefined
}

/** Close a field that has settled: everything waiting folded, the database let go. */
async function closeField(s: TerrainSession): Promise<void> {
  // Not stored yet: it waits for storage, whichever field is on screen by then (STORAGE THAT OPENS LATE above).
  if (s.kept === 'memory') { if (unsavedFields.get(s.owner) === s && !anyUnsaved(s)) unsavedFields.delete(s.owner); return }
  for (const key of [...s.pending.keys()]) await foldKey(s, key)
  if (s.db) releaseBuilderDb(s.owner, s.db)
  s.db?.close()
  s.db = null
}

let syncing: Promise<TerrainSession | null> | null = null
let again = false

/**
 * Bring the field up to date with where you are: made (or made again) for
 * the identity and plane on screen; the surveyed chunks within the device's
 * ring of you (terrain/fieldRing.ts) loaded (found by their coordinate in the surveyed list, wherever you
 * first surveyed), and in TERRAIN the 3 by 3 by 3 round you held even where
 * nothing is surveyed, so SURVEY can name them; chunks far away folded and
 * let go. Follows you as you walk, in any direction, for good. Runs one at a
 * time; a call while one runs runs again after it.
 */
export function syncTerrain(): Promise<TerrainSession | null> {
  if (syncing) { again = true; return syncing }
  syncing = (async () => {
    let out: TerrainSession | null = null
    do {
      again = false
      out = await syncOnce()
    } while (again)
    return out
  })().finally(() => { syncing = null })
  return syncing
}

/**
 * The chunks held for the look centre (terrain/lookCentre.ts), by key: when each was last wanted (ms). One held there
 * goes once the centre has been elsewhere LOOK_LINGER_MS and it lies more than LOOK_KEEP_CHUNKS past the ring round
 * it, so a glance away and back loads nothing again; never more than LOOK_KEPT_MAX of them.
 */
const lookHeld = new Map<string, LookHeld>()

/** How often at most the field follows the look centre (ms), out of the frame that noticed it moved. */
export const LOOK_FOLLOW_MS = 250
let lookFollow: ReturnType<typeof setTimeout> | null = null
/** One sync after the chunks kept for the look centre may go (LOOK_LINGER_MS): they go even if you stand still. */
let lookLinger: ReturnType<typeof setTimeout> | null = null
/**
 * The field gone from the scene (scene/TerrainLayer.tsx unmounts): no follow or linger sync waits on a look centre
 * that is gone. `had` (there was one), or chunks still held for one: one sync, so they go.
 */
export function lookGone(had: boolean): void {
  // None kept for it either: a sync under way works out what it keeps (and its linger) from this, all at once.
  const kept = lookHeld.size > 0
  lookHeld.clear()
  if (lookFollow) { clearTimeout(lookFollow); lookFollow = null }
  if (lookLinger) { clearTimeout(lookLinger); lookLinger = null }
  if (had || kept) void syncTerrain()
}

/** Chunks built for the look centre alone (build forLook): built again once the chunks round you reach them, as yours. */
const lookBuilt = new Set<string>()

/**
 * The look centre moved to another chunk, came or went (scene/TerrainLayer.tsx): the field follows it, LOOK_FOLLOW_MS
 * apart at most, from this device alone: others' layers kept on the device drawn round it (terrainShare.ts drawLook),
 * the relay never asked for them.
 */
export function lookMoved(): void {
  lookFollow ??= setTimeout(() => {
    lookFollow = null
    void drawLook()
    void syncTerrain()
  }, LOOK_FOLLOW_MS)
}

/**
 * The way ahead turned, started or ended, or you went on some way (scene/TerrainLayer.tsx, terrain/ahead.ts): the field
 * holds what is wanted now, the first wanted first; what others built there and this device kept is drawn, the relay
 * never asked for it.
 */
export function aheadTurned(turned: boolean): void {
  if (turned && ahead.on) void drawAhead()
  if (terrainSession) void syncTerrain()
}

/** For tests: the chunks held for the look centre. */
export function lookHeldKeys(): string[] {
  return [...lookHeld.keys()]
}

async function syncOnce(): Promise<TerrainSession | null> {
  const cs = useCyberspace.getState()
  const owner = cs.identity.pubkey || 'local'
  const plane = cs.plane
  const at = headNow()
  let s = terrainSession
  let made = false
  const far = s ? offsetOf(s, at).some((v) => Math.abs(v) > FAR) : false
  if (!s || s.owner !== owner || s.plane !== plane || far) {
    const old = s
    // Another identity: what the one left changed goes out first while its field is still here, if it is LIVE (its own setting; DECK-0009 §5.7).
    // LIVE as it was in memory while that identity was on screen, never read back from storage (a save that failed would read LIVE); unknown is LOCAL.
    if (old && old.owner !== owner && old.owner !== 'local') await identityLeaving(old.owner, liveSeen.get(old.owner) ?? false).catch(() => undefined)
    if (old) fieldClosing()
    // One without storage has nothing to settle, and the next goes on with it at once (takeOver).
    const settled = old?.db ? settleField(old) : null
    s = makeField(owner, plane, at, settled)
    terrainSession = s
    lookHeld.clear()
    if (old) { await settled?.catch(() => undefined); await closeField(old) }
    publishWalls()
    made = true
  }
  await s.ready
  if (terrainSession !== s) return null
  // A new field (load, another identity or plane, far away): others' layers round you are read at once, in any mode (store/terrainShare.ts).
  if (made) void readNear(true)
  const world = s.world
  const centre = TerrainWorld.chunkOf(...offsetOf(s, headNow()))
  const want = new Set<ChunkSlot>()
  const ring = useTerrain.getState().active ? RING : -1
  for (let cy = -ring; cy <= ring; cy++) for (let cz = -ring; cz <= ring; cz++) for (let cx = -ring; cx <= ring; cx++) {
    want.add(world.slotAt(centre[0] + cx, centre[1] + cy, centre[2] + cz, true)!)
  }
  const shared = sharedKeys()
  // The chunks a Quarry Charge burning will blast stay loaded however far you go, so it blasts where it stands at the
  // fuse's end (store/useQuarry.ts; owner, 2026-12-03: "It would simply disappear without blowing up").
  for (const c of quarryHooks.burning?.() ?? []) {
    if (c.plane !== plane) continue
    for (const b of blastChunkBases(c, c.box)) {
      const k = chunkKey(b)
      if (!s.surveyedKeys.has(k) && !shared.has(k)) continue
      // Too far from this field to be a number exactly (a jump of trillions of gibsons): never kept; it fizzles instead.
      if (exactOffset(b.x, world.origin.x) === null || exactOffset(b.y, world.origin.y) === null || exactOffset(b.z, world.origin.z) === null) continue
      const off = [b.x - world.origin.x, b.y - world.origin.y, b.z - world.origin.z].map((v) => Number(v / 32n))
      want.add(world.slotAt(off[0], off[1], off[2], true)!)
    }
  }
  // The device's ring (terrain/fieldRing.ts): the chunks past DRAW_RING, the relay's, come from the device alone.
  const drawRing = fieldRing()
  // While you walk or fly in first person: every chunk with blocks within the radius, whichever way you look, as many
  // as the budget allows, the first ranked first (terrain/ahead.ts).
  const leaning = ahead.on && useCyberspace.getState().walking
  if (leaning) {
    const most = fullMax()
    // The nearest first, every way round: if not all fit, the radius drawn in full stops short of the first left out,
    // so no chunk inside it is ever coarse for where it lies on the screen (terrain/ahead.ts A BUDGET).
    const near: Array<{ off: [number, number, number]; d: number }> = []
    for (const off of fullOffsets()) {
      const k = offsetKey(world, off, plane)
      if (!s.surveyedKeys.has(k) && !shared.has(k)) continue
      if (beside(off)) want.add(world.slotAt(off[0], off[1], off[2], true)!)
      else near.push({ off, d: chunkDist(off) })
    }
    near.sort((a, b) => a.d - b.d)
    let fit = Infinity
    for (let i = 0; i < near.length; i++) {
      if (want.size >= most) {
        // Those as far as the first left out go too: the radius ends just short of them.
        const out = near[i].d
        for (let j = i - 1; j >= 0 && near[j].d >= out - 1e-6; j--) want.delete(world.slotAt(near[j].off[0], near[j].off[1], near[j].off[2], true)!)
        fit = Math.max(0, out - 1e-3)
        break
      }
      want.add(world.slotAt(near[i].off[0], near[i].off[1], near[i].off[2], true)!)
    }
    setFullFit(fit)
  }
  else for (let cy = -drawRing; cy <= drawRing; cy++) for (let cz = -drawRing; cz <= drawRing; cz++) for (let cx = -drawRing; cx <= drawRing; cx++) {
    const o = world.origin
    const base: ChunkBase = { x: o.x + BigInt(32 * (centre[0] + cx)), y: o.y + BigInt(32 * (centre[1] + cy)), z: o.z + BigInt(32 * (centre[2] + cz)), plane }
    const k = chunkKey(base)
    if (!s.surveyedKeys.has(k) && !shared.has(k)) continue
    want.add(world.slotAt(centre[0] + cx, centre[1] + cy, centre[2] + cz, true)!)
  }
  // A ground vehicle: the chunks along the way it rides, its speed's `seconds` ahead (store/groundAhead.ts), built in the
  // same order as the rest (by rank), drawn in full only where the egg reaches; past it built, and hidden, for the walls.
  const path = leaning ? groundPath() : null
  const onPath = new Set<string>()
  if (path) for (const off of pathOffsets(path.at, path.dir, path.down, path.reach)) {
    const o = world.origin
    const k = chunkKey({ x: o.x + BigInt(32 * off[0]), y: o.y + BigInt(32 * off[1]), z: o.z + BigInt(32 * off[2]), plane })
    if (!s.surveyedKeys.has(k) && !shared.has(k)) continue
    const slot = world.slotAt(off[0], off[1], off[2], true)!
    want.add(slot)
    onPath.add(slot.key)
  }
  groundPathKeys = onPath
  // Where a third-person camera looks, when far from you (terrain/lookCentre.ts): the surveyed and others' chunks round
  // it too, nearest it first, LOOK_MAX_CHUNKS at most beyond those round you. Never in first-person WALK.
  const now = Date.now()
  const walking = useCyberspace.getState().walking
  const look = walking ? null : lookCentre(plane)
  const lookOff = look ? offsetOf(s, look) : null
  const lc = lookOff && lookOff.every((v) => Math.abs(v) <= FAR) ? TerrainWorld.chunkOf(...lookOff) : null
  const wantedLook = new Set<string>()
  if (lc) {
    const o = world.origin
    const has = (off: readonly number[]): boolean => {
      const k = chunkKey({ x: o.x + BigInt(32 * off[0]), y: o.y + BigInt(32 * off[1]), z: o.z + BigInt(32 * off[2]), plane })
      return s!.surveyedKeys.has(k) || shared.has(k)
    }
    for (const off of lookRing(lc, centre, drawRing, has, drawRing)) {
      const slot = world.slotAt(off[0], off[1], off[2], true)!
      want.add(slot)
      wantedLook.add(slot.key)
      lookHeld.delete(slot.key)
      lookHeld.set(slot.key, { at: now, off })
    }
  }
  for (const key of [...lookHeld.keys()]) if (!world.slotByKey(key)) lookHeld.delete(key)
  // In first-person WALK, none kept: the camera is your eye.
  if (walking) lookHeld.clear()
  // Held for the look centre and not wanted now: kept a while (the give on the way out, terrain/lookCentre.ts).
  const keepLook = lookKeeps(lookHeld, wantedLook, lc, now, drawRing)
  if (keepLook.size && !lookLinger) lookLinger = setTimeout(() => { lookLinger = null; void syncTerrain() }, LOOK_LINGER_MS + 100)
  // Leaning ahead: what is made and no longer wanted stays made while it is still drawn in full (terrain/ahead.ts
  // keepRank), the last ranked let go first past the budget: the farthest, never the near ones.
  const kept = new Set<ChunkSlot>()
  if (leaning) {
    const spare = world.slots.filter((sl) => sl.blocks && !want.has(sl)).sort((a, b) => chunkRank(a.off) - chunkRank(b.off))
    for (const sl of spare.slice(0, Math.max(0, fullMax() - want.size))) if (meshWanted(sl.off)) kept.add(sl)
  }
  // Far chunks folded and let go; a chunk being built stays until it lands.
  for (const slot of world.slots) {
    if (want.has(slot) || kept.has(slot) || keepLook.has(slot.key) || s.building.has(slot.key)) continue
    lookHeld.delete(slot.key)
    await foldKey(s, slot.key)
    world.drop(slot)
    s.version++
  }
  // The chunk you stand in first, then the rest, so the ground under you comes first; the look centre's after yours.
  for (const key of [...lookBuilt]) if (!world.slotByKey(key)) lookBuilt.delete(key)
  // Yours to publish from: the relay's ring round you (DRAW_RING). Past it, out to the device's ring, built as the look
  // centre's are (forLook): drawn from the device, built again as yours once you come within DRAW_RING.
  const near = (sl: ChunkSlot): boolean => dist(sl.off, centre) <= DRAW_RING
  const round = (sl: ChunkSlot): boolean => dist(sl.off, centre) <= drawRing
  // Not built yet; or built for the look centre and round you now (its kept changes wait to be published, as on any arrival).
  const order = [...want].filter((sl) => (!sl.blocks || (lookBuilt.has(sl.key) && near(sl))) && (s!.surveyedKeys.has(sl.key) || shared.has(sl.key)))
  const rank = (sl: ChunkSlot): number => (round(sl) ? dist(sl.off, centre) : drawRing + 1 + (lc ? dist(sl.off, lc) : 0))
  if (leaning) {
    const by = new Map(order.map((sl) => [sl, chunkRank(sl.off) - (beside(sl.off) ? 100 : 0)] as const))
    order.sort((a, b) => by.get(a)! - by.get(b)!)
  } else order.sort((a, b) => rank(a) - rank(b))
  // Leaning ahead: as many at once as there are workers.
  if (leaning && workersNow() > 1) {
    let i = 0
    const one = async (): Promise<void> => {
      while (i < order.length && !again && terrainSession === s) { const slot = order[i++]; await build(s!, slot, !near(slot)).catch(() => { /* the next sync tries again */ }) }
    }
    await Promise.all(Array.from({ length: workersNow() }, one))
    return terrainSession === s ? s : null
  }
  for (const slot of order) {
    await build(s, slot, !near(slot)).catch(() => { /* drawn empty; the next sync tries again */ })
    if (terrainSession !== s) return null
    // Leaning ahead: the order is of now, never of when these were asked for.
    if (again && ahead.on) break
    // You, or the look centre, moved to another chunk meanwhile and a sync waits: it goes now, so the chunks round
    // where you are now (or look now) are not held behind the rest of these.
    if (again && (TerrainWorld.chunkOf(...offsetOf(s, headNow())).some((v, i) => v !== centre[i]) || lookChunkMoved(s, plane, lc))) break
  }
  return s
}

/**
 * How far ahead, in gibsons, the first ground still on its way lies along `dir` (a unit vector, cs axes) from where you
 * are, out to `reach`: a chunk surveyed or someone's that is not built yet, or whose walls are not made yet, at your
 * height or `down` (a unit vector) under it. Null when none is, or with no field. For a ground vehicle (store/groundAhead.ts).
 */
export function groundPending(dir: readonly number[], down: readonly number[], reach: number): number | null {
  const s = terrainSession
  if (!s) return null
  const world = s.world, o = world.origin, plane = s.plane
  const at = offsetOf(s, headNow())
  const shared = sharedKeys()
  const seen = new Set<string>()
  const pending = (p: readonly number[]): boolean => {
    const c = [Math.floor(p[0] / 32), Math.floor(p[1] / 32), Math.floor(p[2] / 32)]
    const id = c.join(',')
    if (seen.has(id)) return false
    seen.add(id)
    const sl = world.slotAt(c[0], c[1], c[2])
    if (sl?.blocks) return !wallsHeld(sl)
    const k = sl?.key ?? chunkKey({ x: o.x + BigInt(32 * c[0]), y: o.y + BigInt(32 * c[1]), z: o.z + BigInt(32 * c[2]), plane })
    return s.surveyedKeys.has(k) || shared.has(k)
  }
  for (let t = 0; t <= reach; t += 4) {
    const p = [at[0] + 0.5 + dir[0] * t, at[1] + 0.5 + dir[1] * t, at[2] + 0.5 + dir[2] * t]
    if (pending(p)) return t
    if (pending([p[0] + down[0] * 3, p[1] + down[1] * 3, p[2] + down[2] * 3])) return t
  }
  return null
}
// Held for ground on its way, the field is asked again (a held bike crosses no chunk, which is what asks it otherwise).
setGroundPending(groundPending, () => { void syncTerrain() })

/** Whether the look centre is in another chunk than `lc` now (or came or went): a build for the old one is out of date. */
function lookChunkMoved(s: TerrainSession, plane: number, lc: readonly number[] | null): boolean {
  const look = useCyberspace.getState().walking ? null : lookCentre(plane)
  const off = look ? offsetOf(s, look) : null
  const now = off && off.every((v) => Math.abs(v) <= FAR) ? TerrainWorld.chunkOf(...off) : null
  if (!now || !lc) return now !== lc
  return now.some((v, i) => v !== lc[i])
}

/**
 * The chunk key of a field offset, kept per field: the radius at the largest setting holds thousands of offsets, each
 * a key of three big numbers, worked out again at every half chunk you travel.
 */
const offsetKeys = new WeakMap<object, Map<string, string>>()
function offsetKey(world: TerrainWorld, off: readonly number[], plane: number): string {
  let m = offsetKeys.get(world)
  if (!m) { m = new Map(); offsetKeys.set(world, m) }
  const id = `${off[0]},${off[1]},${off[2]},${plane}`
  let k = m.get(id)
  if (k === undefined) {
    const o = world.origin
    k = chunkKey({ x: o.x + BigInt(32 * off[0]), y: o.y + BigInt(32 * off[1]), z: o.z + BigInt(32 * off[2]), plane })
    if (m.size > 20_000) m.clear()
    m.set(id, k)
  }
  return k
}

const dist = (a: readonly number[], b: readonly number[]): number => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]))

/** The walls last published, and what they were made from: the field, and each generated chunk's key and version, in the chunks map's order. */
let wallMemo: { world: TerrainWorld | null; keys: string[]; versions: number[]; items: ReturnType<typeof terrainWallItems> } = { world: null, keys: [], versions: [], items: [] }
/** Chunks far ahead whose walls are not made (wallsCanWait): the chunk you were in, and when the last was made (Infinity: none has a turn from there); null when every one is. */
let wallsOwed: { at: string; when: number } | null = null
/** One chunk's walls at most this often, ms: every other frame, as each list that comes is sorted into WALK's index again. */
const WALLS_EVERY_MS = 33

/** The chunks along a ground vehicle's way, as the last sync asked for them (store/groundAhead.ts): their walls never wait for the ring. */
let groundPathKeys = new Set<string>()

/** The walls given to WALK last (terrain/wallsHold.ts). */
let wallsGiven: WallsGiven | null = null
/** How fast you travel, blocks a second. */
const travelSpeed = (): number => 32 * Math.hypot(ahead.vel[0], ahead.vel[1], ahead.vel[2])

/**
 * Whether a chunk's walls can wait their turn: only while the field leans ahead (terrain/ahead.ts), and only for one you
 * could not be at within WALLS_NEAR_S (terrain/wallsHold.ts), so what you may touch holds you from the moment it is there, as ever. Its rank
 * then, the nearest first, or null for one that cannot wait. Past the ring the field had before (terrain/fieldRing.ts)
 * Infinity: none yet, as none were held there before, and each neighbour that came would have them made again. Once it
 * leans no more, every one still owed has its turn. `cell` is where you are, in blocks from the field's origin.
 */
function wallsCanWait(cell: readonly number[], leaning: boolean): (slot: ChunkSlot) => number | null {
  const ring = fieldRing(), at = cell.map((v) => Math.floor(v / 32))
  const near = wallsNear(travelSpeed())
  return (slot) => {
    let chunks = 0, blocks = 0
    for (let i = 0; i < 3; i++) {
      const low = 32 * slot.off[i]
      chunks = Math.max(chunks, Math.abs(slot.off[i] - at[i]))
      blocks = Math.max(blocks, low - cell[i] - 1, cell[i] - low - 32)
    }
    // Along a ground vehicle's way its walls have their turn however far ahead: the ground it rides onto (store/groundAhead.ts).
    return blocks <= near ? null : groundPathKeys.has(slot.key) ? blocks : leaning && chunks > ring ? Infinity : blocks
  }
}

/** Whether the field or any generated chunk's key or version changed since the walls were made: compared in place, so a frame makes no garbage. */
function wallsStale(world: TerrainWorld): boolean {
  if (wallMemo.world !== world) return true
  const { keys, versions } = wallMemo
  let i = 0
  for (const sl of world.chunks.values()) {
    if (!sl.blocks) continue
    if (i >= keys.length || keys[i] !== sl.key || versions[i] !== sl.version) return true
    i++
  }
  return i !== keys.length
}
/** The blocks' walls with STAY IN THIS CHUNK's wall after them (terrain/stayLock.ts), kept while neither changed. */
let stayMemo: { items: ReturnType<typeof terrainWallItems>; stay: ReturnType<typeof stayWallFor>; out: ReturnType<typeof terrainWallItems> } | null = null
const NO_WALLS: ReturnType<typeof terrainWallItems> = []

/**
 * WALK's walls hear of the field's chunks (lib/terrain/walls.ts), so WALK walks on blocks: the same list while nothing
 * changed. While STAY IN THIS CHUNK is on, the chunk's own faces join them (lib/terrain/chunkWall.ts stayHull), so
 * WALK is held at its edge by the walls' own rules, however it moves.
 */
function publishWalls(): void {
  setTerrainWalls((plane) => {
    const s = terrainSession
    if (!s || s.plane !== plane) return []
    // Keyed by the field too: another identity's field has its own blocks under the same keys and versions (review of #916).
    const cell = ahead.on || wallsOwed ? offsetOf(s, headNow()) : null, here = cell ? TerrainWorld.chunkOf(...cell).join(',') : ''
    if (wallsStale(s.world) || (wallsOwed && (here !== wallsOwed.at || (!ahead.on && wallsOwed.when === Infinity) || performance.now() - wallsOwed.when >= WALLS_EVERY_MS))) {
      const keys: string[] = [], versions: number[] = []
      for (const sl of s.world.chunks.values()) if (sl.blocks) { keys.push(sl.key); versions.push(sl.version) }
      const had = wallMemo.world === s.world ? wallMemo.items : null
      wallMemo = { world: s.world, keys, versions, items: [] }
      let must = !cell
      const can = cell ? wallsCanWait(cell, ahead.on) : undefined
      const wait = can && ((slot: ChunkSlot): number | null => { const r = can(slot); if (r === null) must = true; return r })
      wallsOwed = null
      wallMemo.items = terrainWallItems(s.world, wait, (more) => { wallsOwed = { at: here, when: more ? performance.now() : Infinity } })
      // The same walls, the same list: WALK sorts a new one into its index again.
      const made = wallMemo.items
      if (had && had.length === made.length && had.every((w, i) => w === made[i])) wallMemo.items = had
      else if (had && cell && ahead.on && !must && wallsStillHold(wallsGiven, cell, travelSpeed(), performance.now())) {
        wallMemo.items = had
        wallsOwed = { at: here, when: performance.now() }
      } else wallsGiven = cell && ahead.on ? { at: performance.now(), cell, near: wallsNear(travelSpeed()) } : null
    }
    const stay = useTerrain.getState().active ? stayWallFor(s.owner, plane) : null
    // THE WAY OUT (lib/ships/ultrasurvey.ts): a ship sealed in where its gatling cannot dig flies through the blocks.
    // (A ship's WORK PAD is WALK's extra solids, given by store/workPadStore.ts: walkWalls setExtraWalls.)
    const blocks = escapeState.on ? NO_WALLS : wallMemo.items
    if (!stay) return blocks
    if (stayMemo?.items !== blocks || stayMemo.stay !== stay) stayMemo = { items: blocks, stay, out: [...blocks, stay] }
    return stayMemo.out
  })
}

/** Whether SURVEY would fill a chunk: one nobody has surveyed for you, in reach (surveyTarget's rule). */
function surveyOpen(s: TerrainSession, sl: ChunkSlot, anyReach = false): boolean {
  return sl.inSpace && !sl.own && !s.unknown.has(sl.key) && (anyReach || slotInReach(s, sl.key)) && (!surveyedForYou(sl.key) || homeWaiting(s, sl))
}

/** Whether SURVEY would fill the chunk `key` (ULTRASURVEY's skip: store/useSeatUtility.ts), `anyReach` past the reach rule. Changes nothing. */
export function surveyOpenKey(key: string, s: TerrainSession | null = terrainSession, anyReach = false): boolean {
  const sl = s?.world.slotByKey(key)
  return !!s && !!sl && surveyOpen(s, sl, anyReach)
}

/**
 * The chunk SURVEY would fill: the one you stand in, else the first not yet
 * surveyed along the way you look (WALK's camera, store/walkFluid.ts
 * walkLookDirection) within reach; null when there is none.
 */
export function surveyTarget(s: TerrainSession | null = terrainSession): string | null {
  if (!s) return null
  const w = offsetOf(s, headNow())
  const here = s.world.slotAtCs(w[0], w[1], w[2])
  // Only chunks nobody has surveyed for you: one someone else surveyed is built in at once (surveyShown), except in your own
  // home, where a chunk only others claimed waits for your SURVEY or DEVELOP (homeWaiting).
  const open = (sl: ChunkSlot): boolean => surveyOpen(s, sl)
  if (here && open(here)) return here.key
  const look = walkLookDirection()
  if (!look.valid) return null
  const d = look.forward
  for (let t = 2; t < 48; t += 2) {
    const sl = s.world.slotAtCs(Math.round(w[0] + d.x * t), Math.round(w[1] + d.y * t), Math.round(w[2] + d.z * t))
    if (sl && open(sl)) return sl.key
  }
  return null
}

/**
 * Who surveyed the chunk you stand in, if anyone: 'you' (kept on this
 * device), 'someone' (drawn for you from another player's layer, so yours to
 * build in at once: surveyShown), or null while it is unsurveyed, or there is
 * no field or no chunk here.
 */
export function hereSurveyedBy(s: TerrainSession | null = terrainSession): 'you' | 'someone' | null {
  if (!s) return null
  const w = offsetOf(s, headNow())
  const here = s.world.slotAtCs(w[0], w[1], w[2])
  if (!here || !here.inSpace) return null
  if (s.surveyedKeys.has(here.key)) return 'you'
  // A chunk of your own home only others claimed waits for your own SURVEY (homeWaiting): unsurveyed for you, so the tour asks for one.
  if (homeWaiting(s, here)) return null
  return surveyedForYou(here.key) ? 'someone' : null
}

/**
 * The chunk you stand in when it is surveyed for you (by you, or counted as
 * surveyed from someone else's layer) and its blocks are in: the one SURVEY's
 * button offers the survey card for (terrain/SurveyCard.tsx). Null otherwise.
 */
export function cardChunkHere(s: TerrainSession | null = terrainSession): string | null {
  if (!s) return null
  const w = offsetOf(s, headNow())
  const here = s.world.slotAtCs(w[0], w[1], w[2])
  // Its blocks stay drawn while it is built again (a reground at another revision): CARD stays with them (review of #956).
  if (!here?.blocks) return null
  return slotSurveyed(s, here) ? here.key : null
}

/**
 * Whether a chunk is surveyed for you (by you, or counted as surveyed from someone else's layer), so it has a survey
 * card: CARD's rule (cardChunkHere), and what the ULTRASURVEY report lights (terrain/surveyCardState.ts reportCells).
 * A chunk of your own home only others claimed is SURVEY's (homeWaiting), not a card.
 */
export function slotSurveyed(s: TerrainSession, slot: ChunkSlot): boolean {
  if (!slot.inSpace || homeWaiting(s, slot)) return false
  return s.surveyedKeys.has(slot.key) || surveyedForYou(slot.key)
}

/** The key of the chunk you stand in, surveyed or not; null with no field or no chunk loaded there. */
export function chunkKeyHere(s: TerrainSession | null = terrainSession): string | null {
  if (!s) return null
  const w = offsetOf(s, headNow())
  return s.world.slotAtCs(w[0], w[1], w[2])?.key ?? null
}

/**
 * Whether TERRAIN can open now, and if not, why in plain words: at your own
 * head, nothing lined up to place (but what the placing cards' GO/VIEW toggle
 * is taking into GO: store/placeToggle.ts).
 */
export function terrainRefusal(): string | null {
  const cs = useCyberspace.getState()
  return cs.spectate !== null ? 'Stop watching first: TERRAIN builds near your own avatar.'
    : cs.exploreIndex !== null ? 'Back to your live head first: TERRAIN builds near your own avatar.'
      : rideUnderWay(cs) ? 'Wait until the ride lands.'
        : useShards.getState().pending && !crossingIntoGo() ? 'Place or cancel what is lined up first.'
          : null
}

/** Say why TERRAIN will not open, in a short toast. */
export function refuseTerrain(why: string): void {
  useToast.getState().show({ label: 'TERRAIN', meta: why, mark: 'build', ms: BRIEF_TOAST_MS })
}

// The field follows you, in every mode: your place (the walk's gibson while walking), plane and identity.
let lastKey = ''
function follow(): void {
  const c = useCyberspace.getState()
  const at = headNow()
  const k = `${c.identity.pubkey}|${c.plane}|${at.x >> 5n}|${at.y >> 5n}|${at.z >> 5n}|${useTerrain.getState().active}`
  if (k === lastKey) return
  lastKey = k
  void syncTerrain()
}
// A tap on the scene mines in TERRAIN: it never folds the controls or the chat (owner, 2026-11-24).
takeSceneTaps(() => useTerrain.getState().active)

/**
 * Looking back along your own chain: the CHAIN chip's history ([ ], the scrubber, the Chain panel), and nothing else
 * taking you off your head (no spectation, no view, no ride in transit). MAIN stays open through it (store/mainHistory.ts).
 */
export function lookingBack(s: Pick<CyberspaceState, 'exploreIndex' | 'spectate' | 'focus' | 'transit'>): boolean {
  return s.exploreIndex !== null && s.spectate === null && s.focus === null && s.transit === null
}

/**
 * Back at the latest from history in MAIN: the walk takes up again at your head, with nothing queued, no fall asked
 * for (GRAVITY waits for the first press, so coming back publishes nothing) and its way back kept. True when it walks.
 */
function resumeWalk(): boolean {
  const cs = useCyberspace.getState()
  if (!cs.atHead()) return false
  const from = useWalk.getState().from
  useWalk.getState().enter({ noFall: true })
  if (!useCyberspace.getState().walking) return false
  useWalk.setState({ from })
  return true
}

/** Each identity's LIVE or LOCAL as last seen on screen (in memory): what decides whether its waiting changes go out when it is switched away from. */
const liveSeen = new Map<string, boolean>()
{
  const c0 = useCyberspace.getState()
  if (c0.identity.pubkey) liveSeen.set(c0.identity.pubkey, c0.live)
}

useCyberspace.subscribe((c, prev) => {
  // The identity on screen's own setting (a switch sets identity and LIVE together).
  if (c.identity.pubkey) liveSeen.set(c.identity.pubkey, c.live)
  if (c.identity.pubkey !== prev.identity.pubkey && useTerrain.getState().active) void useTerrain.getState().exit()
  // LOCAL shares nothing; back to LIVE, what waited goes out (store/terrainShare.ts).
  if (c.live !== prev.live && c.identity.pubkey === prev.identity.pubkey) liveChanged(c.live)
  // Every step, in any mode: a chunk left by more than 4 blocks shares what waits, and the layers round you are read (store/terrainShare.ts).
  if (c.cursor !== prev.cursor || c.position !== prev.position || c.walking !== prev.walking) noteMove()
  // WALK ending under TERRAIN (its button, X, a respawn, a spectation) ends TERRAIN: TERRAIN is WALK. Your own history
  // is the one exception (owner, 2026-12-05: "Everything should stay the same as it was ... where I'm not running back
  // my chain"): the walk stops, as leaving your head stops it (store/useWalk.ts), and the scene goes to the action you
  // stepped back to, but MAIN stays open, its controls where they were (store/mainHistory.ts). Back at the latest, the
  // walk takes up again at your head; out of history any other way (VIEW HERE, a spectation), MAIN closes as before.
  // A view that took the scene with a zoom of its own (the compass's EARTH at 2^52: a focus that moved the zoom off
  // TERRAIN's 2^0) keeps it; the zoom from before TERRAIN coming back over it left EARTH at 2^0 (owner phone test of
  // #1230, 2026-12-11: "3D compass > Earth brings me to Earth but leaves the zoom at 2^0; it must bring me to 2^52").
  // A view that names no zoom (VIEW AT, a target, a /C/ link, a scanned place, a globe tap) gets the remembered zoom
  // back, as before. Ending the view goes back to the zoom it began at (useCyberspace focusOn's focusReturnScale).
  if (!c.walking && useTerrain.getState().active && !lookingBack(c) && (prev.walking || lookingBack(prev))) {
    if (!(lookingBack(prev) && resumeWalk())) void useTerrain.getState().exit({ keepZoom: c.focus !== null && c.scaleExp !== 0 })
  }
  follow()
})
// The preview's look for swarm leftovers held publishing until done (lib/swarm/swarmGrant.ts): LIVE goes on from there.
whenSwarmScanned(() => { if (useCyberspace.getState().live) liveChanged(true) })
useTerrain.subscribe((t, prev) => { if (t.active !== prev.active) follow() })
publishWalls()

/**
 * Draw a chunk again with what is shared there now (store/terrainShare.ts),
 * or load it when it is not held. A chunk you never surveyed is drawn over
 * the base others' surveys give you, so when that base moves to another
 * revision (a survey that ranks higher for you came in), its ground is made
 * again at it.
 */
function redisplay(key: string): void {
  const s = terrainSession
  if (!s) return
  const slot = s.world.slotByKey(key)
  if (!slot?.generated) { void syncTerrain(); return }
  if (!slot.own && !s.building.has(key)) {
    // Open ground makes no ground: a plot is drawn empty over whatever ground the chunk holds (composeView).
    const want = othersRevision(key)
    if (want !== null && want !== OPEN_GROUND && want !== (slot.revision ?? 2)) { void reground(s, slot, want); return }
  }
  s.world.setBlocks(key, slot.generated, viewOf(key, slot.generated, slot.own ?? null, slot.revision ?? 2, s.revisions.get(key)?.surveyed))
  s.version++
  if (slot.own) noteSweptAlready(s, slot)
}

/** A chunk you never surveyed, drawn again over its ground at another revision (redisplay). */
async function reground(s: TerrainSession, slot: ChunkSlot, revision: GroundRevision): Promise<void> {
  if (s.building.has(slot.key)) return
  s.building.add(slot.key)
  try {
    const g = await generateChunk(slot.base, revision)
    if (terrainSession !== s || s.world.slotByKey(slot.key) !== slot || slot.own) return
    s.world.setBlocks(slot.key, g.blocks, viewOf(slot.key, g.blocks, null, revision))
    slot.revision = revision
    // Its facts at the new revision: revisions 4 and 5 show hardness folded (|K - 8|), revisions 2 and 3 K.
    slot.ground = groundFacts(g, revision)
    s.version++
  } catch { /* drawn as it was; the next read tries again */ } finally {
    s.building.delete(slot.key)
  }
}

/** A chunk key, from a key or a chunk base. */
const keyOf = (chunk: string | ChunkBase): string => (typeof chunk === 'string' ? chunk : chunkKey(chunk))

/**
 * The ground revision you see a chunk at (DECK-0009 §3.10, §7.5): the base
 * it is drawn over; where you surveyed it, the revision it keeps; where
 * someone else did, the base their surveys give you; and where nobody did,
 * the revision a survey of yours would reveal now. Open ground (0) where a
 * develop comes first for you (§3.10a).
 */
export function groundRevisionFor(chunk: string | ChunkBase, s: TerrainSession | null = terrainSession): BaseGround {
  const key = keyOf(chunk)
  const shown = shownRevision(key)
  if (shown !== null) return shown
  if (s?.surveyedKeys.has(key)) return s.revisions.get(key)?.revision ?? 2
  return othersRevision(key) ?? groundWriteRevision()
}

/**
 * A chunk's generated ground, block id per cell (coords.ts idx order), at the
 * revision you see it at (groundRevisionFor): the one API for the ground of
 * a chunk, so nothing counts or draws a revision the chunk is not. A copy:
 * the caller may keep or change it. With it, what the generator said of that
 * ground (its type and terrain K, lib/terrain/assay.ts GroundFacts), for the
 * survey card. Open ground (§3.10a) is every cell empty, with no facts: a
 * plot has no ground type and no hardness.
 */
export async function groundFor(chunk: string | ChunkBase): Promise<{ revision: BaseGround; blocks: Uint8Array; base: ChunkBase; facts: GroundFacts | null }> {
  const key = keyOf(chunk)
  const base = typeof chunk === 'string' ? parseChunkKey(chunk) : chunk
  if (!base) throw new Error(`not a chunk: ${key}`)
  const s = terrainSession
  const revision = groundRevisionFor(key, s)
  if (revision === OPEN_GROUND) return { revision, blocks: new Uint8Array(CELLS), base, facts: null }
  const slot = s?.world.slotByKey(key)
  if (slot?.generated && (slot.revision ?? 2) === revision && slot.ground !== undefined) return { revision, blocks: slot.generated.slice(), base, facts: slot.ground }
  const g = await generateChunk(base, revision)
  return { revision, blocks: g.blocks, base, facts: groundFacts(g, revision) }
}

/** What the field hands store/terrainShare.ts (exported for tests: a rebase or adopt for another identity does nothing). */
export const terrainShareHost: Parameters<typeof connectShareHost>[0] & object = {
  field: () => {
    const s = terrainSession
    return s ? {
      owner: s.owner, plane: s.plane, db: s.db, ready: s.ready, slot: (key) => s.world.slotByKey(key), surveyed: (key) => s.surveyedKeys.has(key),
      surveyedAt: (key) => (s.surveyedKeys.has(key) ? s.revisions.get(key)?.surveyed : undefined),
      developedAt: (key) => { const r = s.revisions.get(key); return s.surveyedKeys.has(key) && r?.revision === OPEN_GROUND ? r.surveyed : undefined },
    } : null
  },
  head: headNow,
  look: () => (useCyberspace.getState().walking ? null : lookCentre(useCyberspace.getState().plane)),
  active: () => useTerrain.getState().active,
  fold: async (key) => { const s = terrainSession; return s ? foldKey(s, key, true) : undefined },
  redisplay,
  read: async (key) => {
    const s = terrainSession
    if (!s) return 'no'
    if (s.unread?.has(key)) await reread(s, key)
    // With no storage, nobody knows what it keeps of any chunk.
    if (terrainSession !== s || s.kept === 'loading' || s.kept === 'memory' || s.unread?.has(key)) return 'no'
    return s.unreadable.has(key) ? 'newer' : 'yes'
  },
  unstored: (key) => (terrainSession?.pending.get(key) ?? []).flatMap((p) => (p.state && p.edit ? [p.edit] : [])),
  give: (owner, blocks) => {
    if (terrainSession?.owner !== owner) return
    // As mining carries them (mine): the extension marker is carried as nothing.
    for (const [id, n] of blocks) if (kindId(id) !== 255) useTerrain.getState().carry(kindId(id), n)
  },
  adopt: async (owner, key, cells) => {
    const s = terrainSession
    const slot = s?.world.slotByKey(key)
    // Only the identity whose publish asked: a switch of identity mid-publish never touches another identity's blocks.
    if (!s || s.owner !== owner || !slot?.generated || !slot.own) return
    // Another key's blocks a new key started from (store/terrainShare.ts, DECK-0009 §5.6): yours on this device now.
    for (const [c, v] of cells) slot.own[c] = Math.min(v, 255)
    for (const { change } of s.pending.get(key) ?? []) slot.own[change.cell] = change.id
    if (s.db) await foldWith(s, slot, { set: cells })
    else s.layers.set(key, encodeLayer(slot.generated, slot.own, s.plane === 1 ? 1 : 0, slot.revision ?? 2))
    redisplay(key)
  },
  rebase: async (owner, key, revision, surveyed, changed) => {
    const s = terrainSession
    const slot = s?.world.slotByKey(key)
    // Only the identity whose publish asked: a switch of identity mid-publish never touches another identity's blocks.
    if (!s || s.owner !== owner || !slot?.generated || !slot.own || (slot.revision ?? 2) === revision) return
    const g = (await groundOfBase(slot.base, revision)).blocks
    if (terrainSession !== s || s.owner !== owner || s.world.slotByKey(key) !== slot || !slot.own || !slot.generated) return
    slot.ground = revision === OPEN_GROUND ? null : undefined
    // Every cell you changed keeps its value (the ones named, and any other your blocks hold); the rest take the new ground.
    const was = slot.generated, from = slot.revision ?? 2
    const explicit = explicitCells(key)
    const kept = new Set(changed)
    for (let c = 0; c < CELLS; c++) if (slot.own[c] !== was[c] || explicit.has(c)) kept.add(c)
    const own = new Uint8Array(CELLS)
    for (let c = 0; c < CELLS; c++) own[c] = kept.has(c) ? slot.own[c] : g[c]
    // A change of yours that is now the ground's value stays a change (§5.4).
    addExplicit(key, [...kept].filter((c) => own[c] === g[c]))
    slot.own = own
    slot.generated = g
    slot.revision = revision
    const at: ChunkSurvey = { revision, surveyed }
    s.revisions.set(key, at)
    if (s.db) keep(writeSurveyed(s.db, s.owner, key, Date.now(), at))
    s.unreadable.delete(key)
    if (s.db) await foldWith(s, slot, { onto: { revision, changed: kept } }, [[from, was]])
    else s.layers.set(key, encodeLayer(g, own, s.plane === 1 ? 1 : 0, revision))
    redisplay(key)
  },
}
connectShareHost(terrainShareHost)

// A blueprint deleted from ARCHIVED leaves the bar (store/useBlueprints.ts remove); its UNDO puts it back in the
// same slot while that slot still holds nothing. Only the identity's own bar, on this device.
setCardSlots({
  forget: (id, owner) => useTerrain.getState().forgetHeld({ kind: 'blueprint', id }, owner),
  putBack: (id, name, at, owner) => useTerrain.getState().putBackHeld(name ? { kind: 'blueprint', id, name } : { kind: 'blueprint', id }, at, owner),
})

// The page hidden or going away: a barrage's spends held back are written first (flushSpends).
// Only where there are listeners to add: a test's stubbed window or document may have none.
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') window.addEventListener('pagehide', () => flushSpends())
if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushSpends() })

// Development only: the field, for browser probes (never in a production build).
if (import.meta.env.DEV && typeof window !== 'undefined') {
  (window as unknown as { __terrainBlocks?: unknown }).__terrainBlocks = { session: () => terrainSession, state: () => useTerrain.getState() }
}
