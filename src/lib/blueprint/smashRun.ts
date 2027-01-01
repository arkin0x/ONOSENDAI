/**
 * smashRun.ts - the smash wired to the app: TERRAIN's hold, the field's
 * blocks, your layer, the shatter on screen, the blueprints you hold and the
 * prizes that appear (lib/blueprint/smash.ts has the rules, without the app).
 *
 * The hold (terrain/smashHold.ts) fixes the block hit; when it completes the
 * held Compiler swings (SWING_MS), unless the smash would waste recipe
 * materials without compiling, when it asks first (smashConfirm.ts) and
 * swings only on SMASH. At the impact the group is cleared in
 * your layer and the shatter starts. The key is made during the shatter, and
 * the outcome shows no sooner than RESOLVE_AFTER_MS after the impact: toys
 * where the build stood (store/useBlueprints.ts, scene/PrizeToys.tsx), or
 * grey dust and one line.
 */

import { withPadBlocks } from '../ships/workPad'
import { useSmashPreview } from './smashPreview'
import { AMMO_CAN_NAME } from '../ships/ammoCan'
import { knownNow } from '../../store/knownBuildsNow'
import { knownName } from './knownBuilds'
import { sha256 } from '@noble/hashes/sha2.js'
import { useTerrain, terrainSession, alreadyTaken, blocksStored, cellInReach, fieldLoaded, podInHand, strikerInHand, salvageTierNow, whenTaken, yieldsAt } from '../../store/useTerrain'
import { floatReturns, forgetReturns, holdBack, takeBack, writeHeld, type HeldReturns } from '../../store/useQuarry'
import { inventoryRecordFor } from '../../store/inventorySync'
import { roomForTools } from '../inventoryRecord'
import { SALVAGE_SHARES, salvageCounting, salvageName } from '../salvage/salvage'
import { salvageGranted } from '../salvage/salvageGrant'
import { packDrops, type Drop } from '../terrain/quarry'
import { holdLaunch, releaseLaunch, useSwarm } from '../../store/useSwarm'
import { useShip } from '../../store/useShip'
import { seatPodReady } from '../../store/useSeatWeapon'
import { useSmashFx } from '../../store/useSmashFx'
import { setVerifyBusy, useBlueprints } from '../../store/useBlueprints'
import { useCyberspace } from '../../store/useCyberspace'
import { useInventory } from '../../store/useInventory'
import { givingPrize, prizeKept } from '../../store/inventorySync'
import { useMutes } from '../../store/useMutes'
import { followsKnown } from '../../store/terrainShare'
import { toolsRest } from '../../store/followView'
import { cancelSmashHold as cancelHold, heldToEnd, startSmashHold, startSwing, useSmashHold } from '../../terrain/smashHold'
import { humStart, humStop, impact, whoosh } from './smashSound'
import { striking } from './hammerAnim'
import { terrainCursor } from '../../scene/TerrainLayer'
import { crossToy } from '../../scene/toySpots'
import { usePrizePick } from '../../store/usePrizePick'
import { query } from '../relay'
import { regionKeyAt } from '../shardCrypto'
import { bytesToHex, type NostrEvent } from '../events'
import { readItem, SHARD_KIND } from '../hidden'
import { heldFromEntry } from '../inventory'
import { BARE_HOLD_MS, COMPILER_HOLD_MS, RESOLVE_AFTER_MS, SWING_MS, compile, compiles, dropStep, missLine, relayAsker, smashGroup, type Found, type SmashDeps } from './smash'
import { isPrize, readRecord, toolCount, type Arrangement, type Prize, type RecordEvent } from './format'
import { QUARRY_ID, QUARRY_PLUS_ID, isAurora, isMarker, isCompiler, isPod, putSmash, shipsHeld, voidsirensHeld, type SmashNote } from '../terrain/terrainDb'
import { shipOpen, shipReleased } from '../ships/released'
import { shipKind } from '../ships/shipDef'
import { blockName } from '../terrain/blocks'
import { flareRecipeOf } from '../flare/flareRecipe'
import { sameArrangement } from './recipes'
import { MATERIAL_RECIPES, materialRecipeOf } from '../materials/materialRecipes'
import { materialsOn } from '../materials/released'
import { flareSlotOf } from '../flare/flareItem'
import { prizesWon, smashAnswered, smashBegun, startSmashesLeft } from './smashLeft'
import { noteMining } from '../../store/miningStats'
import { MISSILE_BATTERY_MARK, noteCraft } from '../../store/craftMarks'
import { QUARRY_PLUS_NAME, isBatteryPrize, isVoidsirenPrize } from './gameCard'
import { VOIDSIREN_ID, VOIDSIREN_NAME } from '../voidsiren/item'
import { TOUR_BUILDS_NOTHING, tourBuildsNothing } from '../../store/tourBuilds'
import { TOO_BIG_LINE, nearMiss, nearMissLine, naturalOf, tooBigBare } from './nearMiss'
import { askBeforeSmash, askDue, dropSmashAsk, smashAsk, smashAsking } from './smashConfirm'
import { markerItemName } from '../marker/markerRecipe'

// Whether the Compiler is the chosen slot: with the terrain store, where the preview asks it too.
export { compilerInHand } from '../../store/useTerrain'

/** ": slot n" for a tool on the bar at index `at`, nothing for one off it. */
const slotWord = (at: number): string => (at >= 0 ? `: slot ${at + 1}` : '')

/**
 * Start the smash hold at the block under the cross: COMPILER_HOLD_MS with the Compiler, BARE_HOLD_MS with the Hammer
 * (lib/blueprint/smash.ts; the Hammer smashes what a bare hand did, 3x3x3 at most). With neither in hand (nor the pod)
 * F does nothing at all, not even over a prize toy (owner, 2026-12-26: SMASH shows only with the Hammer, the Compiler or
 * the pod in hand; no line; a tap still opens a toy's card).
 */
export function holdSmash(now: number = performance.now()): void {
  // The camera is not at your eye (VIEW behind you, or on its way back): what the cross would hit is not what you see.
  if (toolsRest()) return
  // The swarm pod in hand: SMASH is LAUNCH (store/useSwarm.ts). In a tour its missiles fly and burst, writing nothing.
  if (podInHand()) { holdLaunch(); return }
  // In a ship's seat nothing is smashed (owner, 2026-12-21): a seat whose WEAPON launches fires the pod from its own
  // launchers instead (store/useSeatWeapon.ts), whatever is in hand.
  if (useShip.getState().seated) { if (seatPodReady()) holdLaunch(); return }
  // Neither the Hammer nor the Compiler in hand: nothing, and nothing said (SMASH is not even shown then).
  const tool = strikerInHand()
  if (!tool) return
  // The tour builds nothing (store/tourBuilds.ts): R starts no hold and no swing.
  if (tourBuildsNothing()) { useTerrain.getState().say(TOUR_BUILDS_NOTHING); return }
  const s = terrainSession
  // A prize toy under the cross is what you see there (drawn in front of blocks: scene/toyOverlay.ts): SMASH opens its
  // card, as a tap does, and never breaks the block behind it (review of #1327).
  const toy = useSmashHold.getState().since === null ? crossToy() : null
  if (toy) { usePrizePick.getState().select(toy); return }
  const hit = terrainCursor.hit
  // Nothing to hit, or out of reach: a brief downswing at nothing, no words (owner, 2026-12-03, decision 3 (b): SMASH is
  // always there and always active, "swinging at nothing plays a brief downswing only, no ceremony").
  if (!s || !hit || !cellInReach(s, hit.cell)) { swingAtNothing(); return }
  if (useSmashHold.getState().since !== null) return
  // The last smash still striking (its swing, the impact, the way back to the corner): a press now starts no hold, so the
  // strike plays out whole and is never taken back to the corner first (hammerAnim.ts striking).
  if (striking(now, useSmashHold.getState().swingAt, SWING_MS)) return
  // A confirm is up: it is answered first.
  if (smashAsking()) return
  const bare = tool === 'hammer'
  const ms = bare ? BARE_HOLD_MS : COMPILER_HOLD_MS
  // The field and the identity as the hold starts: the impact clears blocks in this field, for this identity, or none
  // (a switch of identity mid-swing would otherwise clear the new identity's layer: review of #943).
  const field = s
  const me = useCyberspace.getState().identity.pubkey
  humStart(ms, bare)
  startSmashHold(hit.cell, ms, bare, (target, b) => {
    humStop()
    const go = (): void => {
      whoosh()
      setTimeout(() => { void strike(target, b, { field, me }) }, SWING_MS)
    }
    // A recipe built wrong, or a smash that will not compile and would destroy placed rare materials, asks first (smashConfirm.ts).
    const ask = terrainSession === field ? askDue(me, smashAsk(withPadBlocks(field), target, b, naturalOf(field.world), knownNow(), shipsOwnedBy(me), () => hasVoidsirens(me))) : null
    if (!ask) { go(); return true }
    askBeforeSmash(ask, () => { startSwing(); go() })
    return false
  }, now)
}

/**
 * SMASH with nothing in reach under the cross: the hand swings down once, and that is all (no hold, no sound, no
 * message, nothing spent). A press while that swing is still going does not start it again, so a thumb drumming on
 * SMASH reads as one swing at a time. True when it swung.
 */
export function swingAtNothing(now: number = performance.now()): boolean {
  const h = useSmashHold.getState()
  if (h.since !== null) return false
  if (h.swingAt !== null && now >= h.swingAt && now - h.swingAt < SWING_MS) return false
  startSwing(now)
  return true
}

/**
 * Let go before the end: nothing is spent. `at`, the let-go's own time (a key-up's or a lift's): one that came once the
 * hold was complete, heard before the hold's timer on a busy page, smashes as the end of the hold would have
 * (terrain/smashHold.ts heldToEnd).
 */
export function cancelSmashHold(at?: number): void {
  // LAUNCH let go: the spin-up empties or the barrage ends.
  if (useSwarm.getState().phase !== 'idle') { releaseLaunch(); return }
  if (useSmashHold.getState().since === null) return
  if (heldToEnd(at)) { cancelHold(at); return }
  humStop(true)
  cancelHold()
}

/** The app's side of a smash (lib/blueprint/smash.ts SmashDeps), for the box at `lo` (cyberspace coordinates) of size `size`. */
function depsFor(lo: { x: bigint; y: bigint; z: bigint }, size: readonly [number, number, number], relay: SmashDeps['relay'] = relayAsker((f) => query(f), () => useCyberspace.getState().live)): SmashDeps {
  const cs = useCyberspace.getState()
  const me = cs.identity.pubkey
  return {
    known: (lookup) => useBlueprints.getState().recordsFor(lookup),
    relay,
    remember: (records) => useBlueprints.getState().remember(records as NostrEvent[]),
    me: () => me,
    follows: () => followsKnown(me),
    muted: () => useMutes.getState().muted.pubkeys,
    // The heights of location-locked blueprints you hold (DECK-0010 §3.5).
    lockHeights: () => {
      const out: number[] = []
      for (const c of useBlueprints.getState().cards) {
        const v = readRecord(c.record)
        if (v?.sheet.lock === 'location' && v.sheet.height) out.push(v.sheet.height)
      }
      return out
    },
    regionKey: (h) => {
      const hi = { x: lo.x + BigInt(size[0] - 1), y: lo.y + BigInt(size[1] - 1), z: lo.z + BigInt(size[2] - 1) }
      const H = BigInt(h)
      const same = (a: bigint, b: bigint): boolean => a >> H === b >> H
      if (!same(lo.x, hi.x) || !same(lo.y, hi.y) || !same(lo.z, hi.z)) return null
      // Heights a device can compute in a moment only: a location lock is for small regions (lib/blueprint/smash.ts tries at most four).
      if (h > LOCK_HEIGHT_MAX) return null
      try { return regionKeyAt({ x: lo.x, y: lo.y, z: lo.z }, h, LOCK_HEIGHT_MAX).key } catch { return null }
    },
  }
}

/** The highest location lock this client makes or tries: its region key costs about 2^h steps. */
export const LOCK_HEIGHT_MAX = 12

let toyCount = 0

/** Smashes a page before this one left without an answer (smashLeft.ts). */
export function startSmashes(): void { startSmashesLeft(depsFor) }

/** A material's recipe, or the flare of one, struck while materials are off: it stays standing. */
const closedRecipe = (a: Arrangement): boolean => !!materialRecipeOf(a) || MATERIAL_RECIPES.some((m) => sameArrangement(a, flareRecipeOf(m.id)))
export const MATERIALS_CLOSED_LINE = 'Materials are closed for now. Nothing was spent.'

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, Math.max(0, ms)))

/** The impact: clear the group, start the shatter, compile, then show what it made. */
export async function strike(target: readonly [number, number, number], bare: boolean, from?: { field: typeof terrainSession; me: string }): Promise<void> {
  const s = terrainSession
  if (!s) return
  // Started in another field or as another identity: nothing is spent.
  if (from && (from.field !== s || from.me !== useCyberspace.getState().identity.pubkey)) { useTerrain.getState().say('Smash stopped: identity or place changed.'); return }
  // A ship's WORK PAD's own blocks too (lib/ships/workPad.ts): a build on the pad smashes as one on the ground.
  const read = withPadBlocks(s)
  // Who struck, as the impact lands.
  const owner0 = useCyberspace.getState().identity.pubkey
  const natural = naturalOf(s.world)
  const g = smashGroup(read, target, bare, natural)
  if (!g.smash.length) { useTerrain.getState().say('Nothing to smash.'); return }
  // Materials switched off again (lib/materials/released.ts): their recipes make nothing then, so nothing is spent on one.
  if (!materialsOn() && g.arrangement && closedRecipe(g.arrangement)) { useTerrain.getState().say(MATERIALS_CLOSED_LINE); return }
  // A game recipe built wrong, read before its blocks go, so the line after says why when nothing came of it (nearMiss.ts).
  // A known build is never also a game recipe built wrong (smashPreview.ts).
  const miss = knownName(g.arrangement, knownNow()) ? null : nearMiss(read, target, natural, knownNow())
  // Bare-handed, an isolated build too long for the bare reach: said after (nearMiss.ts tooBigBare).
  const tooBig = !miss && !compiles(g.arrangement) && !g.naturalOnly && tooBigBare(read, target, bare, g)
  // What Salvage on the Compiler brings back (smash.ts dropStep): a bare hand has none. Worked out once nothing refuses
  // the smash, just before its blocks go, so one that is refused changes nothing (review of #1413).
  const share = bare ? 0 : SALVAGE_SHARES[salvageTierNow('compiler')]
  let back: Drop[] = []
  // Written in the same step as its blocks go, until it is answered (smashLeft.ts), and with it what it would bring back.
  let note: SmashNote | null = null
  let held: HeldReturns | null = null
  const o = s.world.origin
  const before = (): void => {
    if (!share) return
    // Natural ground counts toward the next Salvage recipe, while there is one to come (lib/salvage/salvage.ts).
    const counts = !salvageGranted() && salvageCounting(inventoryRecordFor(s.owner))
    back = packDrops(dropStep(yieldsAt(g.smash), share).map((b) => ({ at: b.at, carry: b.carry, salvaged: counts && b.natural })), o, s.plane, Date.now())
  }
  // What goes is the smash set (a construction whole, else the reach's box round the hit), spent whether or not it
  // compiles (DECK-0010 §4.3); what compiles is the gather's arrangement.
  const refused = useTerrain.getState().clear(g.smash, before, (meta) => { if (note) putSmash(meta, note); if (held) writeHeld(meta, held) })
  if (refused) { useTerrain.getState().say(refused); return }
  noteMining({ type: 'smash', bare, blocks: g.smash.length }, s.owner)
  const centre: [number, number, number] = [0, 0, 0]
  for (const c of g.smash) for (let a = 0; a < 3; a++) centre[a] += c[a] + 0.5
  for (let a = 0; a < 3; a++) centre[a] /= g.smash.length
  const waits = g.isolated && !!g.arrangement
  if (waits && back.length) held = holdBack(s.owner, back, blocksStored(g.smash))
  const struck = performance.now()
  const id = useSmashFx.getState().start({ blocks: g.blocks, centre, struck })
  impact(g.blocks.length)
  try { navigator.vibrate?.([24, 30, 40]) } catch { /* no buzz here */ }
  const striker = from?.me ?? owner0
  const at = { x: o.x + BigInt(Math.floor(centre[0])), y: o.y + BigInt(Math.floor(centre[1])), z: o.z + BigInt(Math.floor(centre[2])) }
  // Loose ground, or a build that touches something: it can compile nothing, so what Salvage saves floats at once, as a
  // Quarry Charge's drops do. A construction waits for its answer, since a smash that compiles returns nothing: until
  // then its returns are written down, so a page closed or an identity changed meanwhile loses none.
  if (waits && g.arrangement) {
    note = {
      id: `${Date.now()}-${toyCount++}-${Math.random().toString(36).slice(2, 8)}`, owner: striker, size: [...g.arrangement.size], cells: g.arrangement.cells,
      lo: { x: (o.x + BigInt(g.lo[0])).toString(), y: (o.y + BigInt(g.lo[1])).toString(), z: (o.z + BigInt(g.lo[2])).toString() },
      at: { x: at.x.toString(), y: at.y.toString(), z: at.z.toString(), plane: s.plane }, made: Math.floor(Date.now() / 1000), live: useCyberspace.getState().live, returns: held?.key,
    }
    smashBegun(note)
  }
  if (!waits) floatReturns(s.owner, back, { ...at, plane: s.plane })
  // Another tab of this device took a block of it, or struck it, first: its blocks are as that tab left them, and nothing
  // comes of them here, neither a prize nor a return (useTerrain.ts whenTaken).
  const theirs = alreadyTaken(g.smash)
  let floats = !waits, lost = false
  whenTaken(s, g.smash, (no) => { lost = no.size > 0; if (lost && floats) takeBack(s, back) })
  let found: Found[] = []
  let offline = false
  let unknown = 0
  let more = false
  if (waits && g.arrangement) {
    const lo = { x: o.x + BigInt(g.lo[0]), y: o.y + BigInt(g.lo[1]), z: o.z + BigInt(g.lo[2]) }
    try { ({ found, offline, unknown, more } = await compile(g.arrangement, depsFor(lo, g.size))) } catch { found = [] }
  }
  // Only once it is known whose its blocks were: another tab's, and nothing is won here, nor comes back.
  if (found.length) await theirs
  const asked = note as SmashNote | null
  if (!found.length || lost) { note = null; if (asked) smashAnswered(asked, unknown > 0 && !lost, blocksStored(g.smash)) }
  const notOurs = (): void => {
    if (held) forgetReturns(held)
    useSmashFx.getState().resolve(id, 'miss')
    useTerrain.getState().say(OTHER_TAB_LINE)
  }
  if (lost) { await wait(struck + RESOLVE_AFTER_MS - performance.now()); notOurs(); return }
  // A prize is stored the moment it is won, and never before its blocks' own change is: its row is on the device as soon
  // as the compile answers, the striker's own, and is shown (and can be taken) only once the effect has ended, below.
  // Stored once: showing it writes nothing again.
  const toys = asked ? prizesWon(asked, found) : []
  if (asked && toys.length) void useBlueprints.getState().keepToys(toys, blocksStored(g.smash) ?? undefined).then(async (ok) => {
    // One taken already is in the bag as stored first: until then the note is what brings it back.
    if (ok && (await Promise.all(toys.map((t) => prizeKept(t.owner, t.rowKey)))).every(Boolean)) smashAnswered(asked, true, blocksStored(g.smash))
  })
  // Compiled into something, one this client cannot open included: nothing comes back. Let go of with the prize's own
  // write, not after the effect, so the two are never both there after a reload.
  const compiled = found.length > 0 || unknown > 0
  if (held && compiled) forgetReturns(held)
  await wait(struck + RESOLVE_AFTER_MS - performance.now())
  // Known only by now (nothing was won, so nothing waited for it).
  if (lost) { notOurs(); return }
  if (held && !compiled) { floats = true; floatReturns(s.owner, back, { ...at, plane: s.plane }, held) }
  // The prizes are the identity's that struck (review of #952): switched away from while it compiled, the new identity
  // gets none of them and sees none. The striker's own wait on the device for when they are back. Prizes are kept per
  // identity, not per field, so a change of place alone keeps them (#960).
  if (useCyberspace.getState().identity.pubkey !== striker) {
    useBlueprints.getState().addToys(toys, false)
    useSmashFx.getState().resolve(id, 'miss')
    useTerrain.getState().say(SWITCHED_LINE)
    return
  }
  if (!found.length) {
    useSmashFx.getState().resolve(id, 'miss')
    // Only what this code does: no recheck happens later, and a prize of an unknown type is not opened (review of #943).
    useTerrain.getState().say(miss ? nearMissLine(miss) : tooBig ? TOO_BIG_LINE : missLine(compiles(g.arrangement), offline, unknown > 0))
    return
  }
  useSmashFx.getState().resolve(id, 'match')
  noteMining({ type: 'compile' }, s.owner)
  useBlueprints.getState().addToys(toys)
  for (const l of new Set(found.map((f) => f.lookup))) useBlueprints.getState().noteBuilt(l)
  // More matched than were opened (PRIZES_MAX, or more location-lock heights than are tried): said, never hidden.
  if (more) useTerrain.getState().say(MORE_LINE)
}

// The lines a smash with no prize leaves live with the rules (smash.ts missLine).
export { OFFLINE_LINE, UNKNOWN_LINE } from './smash'
/** When the identity changed while a smash compiled: its prizes are not given to another (a change of place alone keeps them). */
export const SWITCHED_LINE = 'Smash stopped: identity changed.'
/** When a waiting prize is not the identity's on screen, or its blocks have not loaded yet. */
export const NOT_YOURS_LINE = 'Found by another of your identities. Switch back to take it.'
/** When another tab of this device had taken a block of what was struck first. */
export const OTHER_TAB_LINE = 'Another tab changed this.'

/** When a waiting prize is the identity's on screen but TERRAIN still holds another's blocks. */
export const NOT_LOADED_LINE = 'Your blocks are still loading.'

/** A waiting prize this version cannot give: it is not taken. */
export const PRIZE_LATER_LINE = 'This version cannot open it yet. It waits here.'

/** When the synced record can hold no more ships. */
export const NO_ROOM_LINE = 'No room for this ship. It waits here.'

/** When a tool was taken with no storage on this device: it lasts this visit only. */
export const MEMORY_ONLY_LINE = 'Taken. No storage in this browser: gone when you close the page.'

/** When more matched than one smash opens. */
export const MORE_LINE = 'One smash opens only so many. More may be waiting.'

/** The ITEMS row of a SNO prize: the shard as its creator made it, from this blueprint (DECK-0010 §6.3). */
function prizeEvent(prize: Extract<Prize, { type: 'sno' }>, record: RecordEvent | undefined, maker: string): NostrEvent {
  const content = JSON.stringify(prize.payload)
  const id = bytesToHex(sha256(new TextEncoder().encode(`${record?.id ?? maker}:${content}`)))
  return { id, pubkey: record?.pubkey ?? maker, created_at: record?.created_at ?? Math.floor(Date.now() / 1000), kind: SHARD_KIND, tags: [], content, sig: '' }
}

/**
 * How many ships `id` are `me`'s, for the question before another build is smashed (smashConfirm.ts): those made, and
 * those smashed and still waiting to be taken (review of 2dcb51a72: a waiting ship is a prize row, not yet in the bag).
 */
export const shipsOwnedBy = (me: string) => (id: string): number =>
  shipsHeld(useTerrain.getState().inventory, id) + useBlueprints.getState().toys.filter((t) => t.owner === me && t.prize.type === 'tool' && t.prize.tool === 'ship' && t.prize.ship === id).length

/** How many Voidsirens are `me`'s, those smashed and still waiting to be taken included: for the question before another build. */
export const hasVoidsirens = (me: string): number =>
  voidsirensHeld(useTerrain.getState().inventory) + useBlueprints.getState().toys.filter((t) => t.owner === me && isVoidsirenPrize(t.prize)).length

/** Take a waiting prize: the Compiler joins the bar, Quarry Charges are added to theirs, a shard joins ITEMS › OTHER LOOT. True when taken; a second tap while it is being taken gets the same answer. */
export function takeToy(rowKey: string): Promise<boolean> {
  let p = taking.get(rowKey)
  if (!p) { p = takeNow(rowKey).finally(() => { taking.delete(rowKey) }); taking.set(rowKey, p) }
  return p
}
const taking = new Map<string, Promise<boolean>>()

/**
 * Whether this version can give `prize`: one it can read (format.ts isPrize), a ship of a kind it knows. One it cannot
 * is never claimed: claimed, it would give nothing and its row would be gone.
 */
export function canGive(prize: Prize): boolean {
  return isPrize(prize) && (prize.type !== 'tool' || prize.tool !== 'ship' || !!shipKind(prize.ship))
}

async function takeNow(rowKey: string): Promise<boolean> {
  const bp = useBlueprints.getState()
  const toy = bp.toys.find((t) => t.rowKey === rowKey)
  if (!toy) return false
  // Credited to the identity on screen, and only when the prize is its own and TERRAIN's inventory is that identity's
  // (review of #952): a tool goes into that inventory, a shard into that identity's ITEMS.
  const me = useCyberspace.getState().identity.pubkey
  if (toy.owner !== me) { useTerrain.getState().say(NOT_YOURS_LINE); return false }
  // A tool, or a material's blocks, goes into TERRAIN's inventory: only once it is this identity's, read from the device (fieldLoaded), or the read
  // landing after would overwrite it (review of #960).
  const field = terrainSession
  const forBag = toy.prize.type !== 'sno'
  if (forBag && (!field || field.owner !== (me || 'local') || !fieldLoaded(field))) { useTerrain.getState().say(NOT_LOADED_LINE); return false }
  // Read before it is claimed: one that cannot be stays where it is.
  const event = toy.prize.type === 'sno' ? prizeEvent(toy.prize, toy.record, toy.maker) : null
  const body = event && readItem(event, event.pubkey)
  if (event && !body) { useTerrain.getState().say('This prize could not be read.'); return false }
  // A prize this version cannot give waits where it is and is never spent: a tool it has no name for (an older tab, a
  // deploy rolled back), a ship of a kind it does not know, or one whose kind is not open on this page.
  const ship = toy.prize.type === 'tool' && toy.prize.tool === 'ship' ? shipKind(toy.prize.ship) : null
  if (!canGive(toy.prize) || (ship && !shipOpen(ship.id))) { useTerrain.getState().say(PRIZE_LATER_LINE); return false }
  // Every ship has a name in the synced record, which holds only so many (lib/ships/count.ts).
  if (ship && shipReleased(ship.id) && !roomForTools(inventoryRecordFor(me))) { useTerrain.getState().say(NO_ROOM_LINE); return false }
  // Its row is this tab's before anything is given: another tab may show it too.
  if (!await bp.claimToy(rowKey)) return false
  // The identity or its field changed while the claim was made: it waits for its owner again.
  if (useCyberspace.getState().identity.pubkey !== me || (forBag && terrainSession !== field)) { bp.returnToy(toy); return false }
  // With no storage here the inventory is this visit's alone: said once the tool is in it.
  const memoryOnly = forBag && field?.kept === 'memory'
  let item = ''
  const give = (): void => {
    if (toy.prize.type === 'block') {
      const { block } = toy.prize
      const n = toolCount(toy.prize)
      useTerrain.getState().carry(block, n)
      noteMining({ type: 'craft', kind: block }, me)
      useTerrain.getState().say(`+${n} ${blockName(block)}${slotWord(useTerrain.getState().inventory.hotbar.indexOf(block))}.`)
    } else if (toy.prize.type === 'tool' && toy.prize.tool === 'beacon-flare') {
      // One flare in the colour it was built with, kept for good (lib/flare/flareItem.ts).
      useTerrain.getState().gainFlare(toy.prize.block)
      useTerrain.getState().say(`${blockName(toy.prize.block)} Beacon Flare${slotWord(useTerrain.getState().inventory.hotbar.indexOf(flareSlotOf(toy.prize.block)))}.`)
    } else if (toy.prize.type === 'tool' && toy.prize.tool === 'swarm-pod') {
      // Built once, like the Compiler (DESIGN §1.1): made again while off the bar, it comes back to the bar.
      const had = useTerrain.getState().inventory.pod === 'made'
      useTerrain.getState().gainPod()
      const at = useTerrain.getState().inventory.hotbar.findIndex(isPod)
      useTerrain.getState().say(had ? `You already have the Swarm Pod${slotWord(at)}.` : `The Swarm Pod${slotWord(at)}.`)
    } else if (toy.prize.type === 'tool' && toy.prize.tool === 'ship') {
      // Each one built is one more of them (owner, 2026-12-22), with the tank its Glowcore is; this prize taken twice is one
      // (lib/ships/count.ts). Where only the grant opens the kind it is the grant's own ship, and nothing is recorded.
      const kind = ship
      if (!kind) return
      const had = useTerrain.getState().inventory.ships?.[kind.id] === 'made'
      useTerrain.getState().gainShip(kind, toy.rowKey)
      const now = useTerrain.getState().inventory, at = now.hotbar.indexOf(kind.itemId), n = shipsHeld(now, kind.id)
      // No slot empty and none whose block has run out: it waits in the bag, and the line says so.
      useTerrain.getState().say(n > 1 && shipReleased(kind.id) ? `${kind.name.replace(/^The /, '')}: you have ${n} now.` : had ? `You already have ${kind.name}${slotWord(at)}.` : at < 0 ? `${kind.name} is in your bag.` : `${kind.name}${slotWord(at)}.`)
    } else if (toy.prize.type === 'tool' && toy.prize.tool === 'voidsiren') {
      // Each one built is one more of them, as a ship is (owner, 2026-12-25); this prize taken twice is one. Made again
      // while off the bar, it comes back to the bar.
      useTerrain.getState().gainVoidsiren(toy.rowKey)
      const now = useTerrain.getState().inventory, at = now.hotbar.indexOf(VOIDSIREN_ID), n = voidsirensHeld(now)
      useTerrain.getState().say(n > 1 ? `${VOIDSIREN_NAME.replace(/^The /, '')}: you have ${n} now.` : at < 0 ? `${VOIDSIREN_NAME} is in your bag.` : `${VOIDSIREN_NAME}${slotWord(at)}.`)
    } else if (toy.prize.type === 'tool' && toy.prize.tool === 'aurora') {
      // One more each compile (DECK-0010 §8.8): never spent by placing, so the slot shows those not standing in a room.
      useTerrain.getState().gainAurora()
      useTerrain.getState().say(`The Aurora${slotWord(useTerrain.getState().inventory.hotbar.findIndex(isAurora))}.`)
    } else if (toy.prize.type === 'tool' && toy.prize.tool === 'region-marker') {
      // One more each compile (DECK-0010 §8.19), as the Aurora: never spent by placing.
      // One build per size (lib/marker/markerRecipe.ts): the prize names its tier, the Grid's none.
      const tier = toy.prize.tier ?? 12
      useTerrain.getState().gainMarker(tier)
      useTerrain.getState().say(`${markerItemName(tier)}${slotWord(useTerrain.getState().inventory.hotbar.findIndex(isMarker))}.`)
    } else if (toy.prize.type === 'tool' && toy.prize.tool === 'salvage') {
      // Into the bag, on no tool until you fit it there (terrain/SalvageCard.tsx); one prize makes one, however often it is taken.
      useTerrain.getState().gainSalvage(toy.prize.tier, toy.rowKey)
      useTerrain.getState().say(`${salvageName(toy.prize.tier)}: in your bag.`)
    } else if (toy.prize.type === 'tool' && toy.prize.tool === 'missile') {
      // A count like the charges, shown on the pod's slot (DESIGN §1.1): no slot of its own.
      const n = toolCount(toy.prize)
      useTerrain.getState().gainMissiles(n)
      // The Missile Battery's 400 are missiles like any others: the battery itself is marked for the milestone ladder.
      if (isBatteryPrize(toy.prize)) noteCraft(me, MISSILE_BATTERY_MARK)
      useTerrain.getState().say(`+${n} missiles${slotWord(useTerrain.getState().inventory.hotbar.findIndex(isPod))}.`)
    } else if (toy.prize.type === 'tool' && toy.prize.tool === 'ammo-can') {
      // A count in the bag, no slot of its own: one opens by itself in a seat with FIRE as the rounds run out.
      const n = toolCount(toy.prize)
      useTerrain.getState().gainAmmoCans(n)
      useTerrain.getState().say(n === 1 ? `${AMMO_CAN_NAME}: in your bag.` : `+${n} ${AMMO_CAN_NAME}s: in your bag.`)
    } else if (toy.prize.type === 'tool' && toy.prize.tool === 'quarry-charge') {
      // No cap: each compile adds its count (DECK-0010 §8.6). The line names the slot they are in, wherever it is (any
      // slot takes anything: owner, 2026-12-05), or none when every slot is full and they are off the bar.
      const n = toolCount(toy.prize)
      useTerrain.getState().gainCharges(n)
      useTerrain.getState().say(`+${n} Quarry Charges${slotWord(useTerrain.getState().inventory.hotbar.indexOf(QUARRY_ID))}.`)
    } else if (toy.prize.type === 'tool' && toy.prize.tool === 'quarry-charge-plus') {
      const n = toolCount(toy.prize)
      useTerrain.getState().gainChargesPlus(n)
      useTerrain.getState().say(`+${n} ${QUARRY_PLUS_NAME}${slotWord(useTerrain.getState().inventory.hotbar.indexOf(QUARRY_PLUS_ID))}.`)
    } else if (toy.prize.type === 'tool' && toy.prize.tool === 'compiler') {
      const had = useTerrain.getState().inventory.compiler === 'made'
      useTerrain.getState().gainCompiler()
      const at = useTerrain.getState().inventory.hotbar.findIndex(isCompiler)
      useTerrain.getState().say(had ? `You already have the Compiler${slotWord(at)}.` : `The Compiler${slotWord(at)}.`)
      if (!had) noteMining({ type: 'compiler' })
    } else if (event && body) {
      // The identity checked above: ITEMS follows the identity on screen (useInventory ownerNow).
      const owner = me
      // The record's signature covers the sealed prize, so who made it is a fact once the record was checked.
      const row = heldFromEntry(owner, { id: event.id, event, verified: true, body }, { chestId: `blueprint:${toy.lookup}`, chestName: toy.name }, null, Math.floor(Date.now() / 1000))
      item = row.rowKey
      useInventory.getState().add([row])
    }
  }
  // Its row goes once what it gave is stored, so a page that dies between the two neither loses it nor gives it twice.
  // Not stored, the row stays: a reload brings back neither what it gave nor any word of it, and the prize is offered again.
  if (forBag) givingPrize(rowKey, give); else give()
  void (forBag ? prizeKept(me, rowKey) : useInventory.getState().onDisk(item)).then((kept) => { if (kept) bp.toyGiven(rowKey) })
  if (memoryOnly) useTerrain.getState().say(MEMORY_ONLY_LINE)
  noteMining({ type: 'prize' })
  return true
}

// Background checks of held cards (store/useBlueprints.ts scheduleVerify) wait while a smash is aimed, held or swung, so
// a smash's own key never waits behind one in the worker (review of #984).
setVerifyBusy(() => {
  const h = useSmashHold.getState()
  return h.since !== null || (h.swingAt !== null && performance.now() - h.swingAt < SWING_MS + RESOLVE_AFTER_MS + 2000) || useSmashPreview.getState().state !== null
})
// A hold is for the hand it started with: choosing another slot lets go (a Compiler hold never finishes bare, or the other way round).
// A confirm waiting for its answer goes the same way, with nothing spent.
useTerrain.subscribe((t, prev) => { if (t.inventory.slot !== prev.inventory.slot || t.active !== prev.active) { cancelSmashHold(); dropSmashAsk() } })
// A change of identity ends a hold too: the smash belongs to the identity that began it.
useCyberspace.subscribe((c, prev) => { if (c.identity.pubkey !== prev.identity.pubkey) { cancelSmashHold(); dropSmashAsk() } })

/** Whether a smash hold is under way. */
export const smashHolding = (): boolean => useSmashHold.getState().since !== null
