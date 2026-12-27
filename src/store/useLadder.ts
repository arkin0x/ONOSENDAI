/**
 * useLadder.ts - the milestone ladder on this device: what each identity has earned, the goal now (the NEXT chip,
 * hud/NextChip.tsx), the dot on the Bag's BADGES button (hud/BadgesPanel.tsx), and the rungs' rewards. The rungs are
 * lib/ladder/rungs.ts, the rules lib/ladder/ladder.ts.
 *
 * NOT PUBLIC. No NIP-58 award, no issuer (decisions 2 to 4 of MILESTONE-LADDER-2026-12-11 are still open). What was
 * earned, and when BADGES was last seen, go to your other devices in your private player record (store/playerSync.ts,
 * sealed to you), merged in by adoptLadder: a rung earned on one device is earned on all, at its first time. Most triggers read records that already follow an identity between
 * devices (MINING's totals, the TERRAIN inventory record), so on a new device the same rungs are found met again, at
 * that device's time.
 *
 * KEPT PER IDENTITY IN INDEXEDDB, as the other per-npub records (store/chipsFold.ts): one record per pubkey,
 * `onosendai:ladder:<pubkey>`, through lib/kvStore.ts (the prefix is in its MOVED_PREFIXES), read synchronously from
 * memory. Switching identity reads that identity's own record and deletes nothing. A record another tab wrote is merged
 * in, never written over (mergeProgress).
 *
 * WHEN IT CHECKS. On start, and whenever anything a trigger reads changes: MINING's totals, the inventory record, the
 * TERRAIN bag, BLUEPRINTS, your Auroras, gravity wells and flare, your deployments and held items, the craft marks
 * (a workshop shard grown into a real shape among them), and the identity on screen. Every rung is checked each time,
 * so an identity's first check counts every rung it already meets (decision 13), and a rung once earned stays earned.
 *
 * THE MOMENT. A rung earned while the page is open, by the identity it was open for, decodes the NEXT chip's name into
 * the next rung's (`decode`, read by hud/NextChip.tsx). An identity's first check this page (opening the app, switching
 * identity) counts quietly: the chip is drawn at rest on its goal. No toast, nothing near the reticle (decisions 9, 11).
 *
 * REWARDS. A rung's reward blueprint is granted once the rung is earned and BLUEPRINTS is loaded for the identity
 * (lib/blueprint/gameBlueprint.ts grantGiftReward), and marked so it is never asked again; a card already held (its own
 * rule came first) counts as given. The mark is written only once the card is on the device. Marks from before that,
 * with no card: the card is given back quietly, once (giveBackLost).
 */

import { create } from 'zustand'
import { kvGet, kvSet } from '../lib/kvStore'
import { LADDER_RUNGS, SINGULARITY_CORE, type LadderRung } from '../lib/ladder/rungs'
import { NO_PROGRESS, currentRung, evaluate, mergeProgress, readProgress, rewardsOwed, writeProgress, type LadderFacts, type LadderProgress } from '../lib/ladder/ladder'
import { totalsOf as miningTotals } from '../lib/miningRecord'
import { knowsItem, totalsOf as inventoryTotals } from '../lib/inventoryRecord'
import { realCoresOf } from '../lib/terrain/terrainDb'
import { isMade } from '../lib/terrain/blocks'
import { giftByCard, giveBackGift, grantGiftReward } from '../lib/blueprint/gameBlueprint'
import type { PrizeView } from '../lib/blueprint/format'
import { useCyberspace } from './useCyberspace'
import { miningRecordFor, useMiningStats } from './miningStats'
import { collectedFor, inventoryRecordFor, useInventorySync } from './inventorySync'
import { terrainSession, useTerrain } from './useTerrain'
import { useBlueprints } from './useBlueprints'
import { onOwnAuroras, ownAuroras } from './auroraOwn'
import { onOwnWells, ownWellRooms } from './wellOwn'
import { lastLit, useFlares } from './useFlares'
import { craftMarks, onCraftMarks } from './craftMarks'
import { useShards } from './useShards'
import { useInventory } from './useInventory'
import { watchShardMaking } from './shardMark'
import { SHARD_MARK, worldFacts, type DeployedRow, type HeldRow } from '../lib/ladder/worldFacts'
import type { LadderPlaced } from '../lib/ladder/rungs'

/** The record's prefix; the pubkey follows. */
export const LADDER_PREFIX = 'onosendai:ladder:'

/** A rung just earned on screen: the NEXT chip decodes from `from`'s name into `to`'s (null: the ladder is done). */
export interface LadderDecode {
  from: string
  to: string | null
  /** performance.now() when it was earned, so a chip mounted later knows how far the decode has gone. */
  at: number
}

interface LadderState {
  /** Whose progress this is: the identity on screen at the last check. */
  owner: string
  progress: LadderProgress
  decode: LadderDecode | null
}

export const useLadder = create<LadderState>(() => ({ owner: '', progress: NO_PROGRESS, decode: null }))

/** Each identity's record as this tab knows it. */
const memory = new Map<string, LadderProgress>()

const nowS = (): number => Math.floor(Date.now() / 1000)
const perf = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now())

/** `pubkey`'s record: as this tab knows it, else as stored. */
export function ladderFor(pubkey: string): LadderProgress {
  if (!pubkey) return NO_PROGRESS
  const had = memory.get(pubkey)
  if (had) return had
  const read = readProgress(kvGet(LADDER_PREFIX + pubkey))
  memory.set(pubkey, read)
  return read
}

/** Keep `pubkey`'s record, merged with what another tab stored since. */
function save(pubkey: string, p: LadderProgress): LadderProgress {
  const stored = readProgress(kvGet(LADDER_PREFIX + pubkey))
  const next = mergeProgress(p, stored)
  memory.set(pubkey, next)
  try { kvSet(LADDER_PREFIX + pubkey, writeProgress(next)) } catch { /* refused: kept in this tab's memory */ }
  return next
}

/** What the client holds now for `me`, as the triggers read it. Synchronous, from records already in memory. */
export function gatherFacts(me: string): LadderFacts {
  const { c } = miningTotals(miningRecordFor(me))
  // Every block ever collected on any device, with the bag as it is now when TERRAIN is this identity's (a preview's
  // test cores never count: realCoresOf).
  const held: Record<number, number> = { ...collectedFor(me) }
  const inv = terrainSession && terrainSession.owner === me ? useTerrain.getState().inventory : null
  if (inv) {
    for (const [k, n] of Object.entries(inv.counts)) {
      const id = Number(k)
      const mine = id === SINGULARITY_CORE ? realCoresOf(inv) : n
      if (mine > 0) held[id] = Math.max(held[id] ?? 0, mine)
    }
  }
  // Blocks the ground gave: a material crafted from some of them is not another one.
  const collected = Object.entries(held).reduce((a, [id, n]) => a + (n > 0 && !isMade(Number(id)) ? n : 0), 0)
  // Made from their recipes: a tool's date (never a preview's grant) and every named item ever added or spent.
  const rec = inventoryRecordFor(me)
  const crafted = new Set<string>(Object.keys(rec.tools ?? {}))
  for (const k of Object.keys(inventoryTotals(rec))) if (!/^\d+$/.test(k) && knowsItem(rec, k)) crafted.add(k)
  if (inv) {
    if (inv.compiler === 'made') crafted.add('compiler')
    if (inv.pod === 'made') crafted.add('swarm_pod')
    if ((inv.charges ?? 0) > 0) crafted.add('charge')
    if ((inv.missiles ?? 0) > 0) crafted.add('missile')
    if ((inv.auroras ?? 0) > 0) crafted.add('aurora')
    // A preview's granted flares are never in the bag's own count (lib/flare/flareGrant.ts).
    if (Object.values(inv.flares ?? {}).some((n) => n > 0)) crafted.add('flare')
  }
  // A Beacon Flare of any colour: one item per colour, `flare_<block>` (lib/flare/flareItem.ts).
  if ([...crafted].some((k) => k.startsWith('flare_'))) crafted.add('flare')
  // What leaves no other mark (store/craftMarks.ts): the Missile Battery, and a workshop shard grown into a real shape.
  for (const k of Object.keys(craftMarks(me))) crafted.add(k)
  // The builder's (lib/ladder/worldFacts.ts): your deployments (this identity's own list, the bag rows) and held items.
  const heldItems = Object.values(useInventory.getState().items) as readonly HeldRow[]
  const world = worldFacts(me, useShards.getState().mine as readonly DeployedRow[], heldItems)
  if (world.shardMade) crafted.add(SHARD_MARK)
  const placed = new Set<LadderPlaced>(world.placed)
  if (Object.keys(ownAuroras(me)).length > 0) placed.add('aurora')
  if (Object.values(ownWellRooms(me)).some((r) => r.entries.length > 0)) placed.add('well')
  // A Beacon Flare gone off: burning now (its work done; LIVE or LOCAL), or last lit and published here (kept per npub).
  const own = useFlares.getState().own
  if ((own && own.owner === me && own.phase === 'lit') || lastLit(me) !== null) placed.add('flare')
  const bp = useBlueprints.getState()
  const cards = new Set<string>()
  if (bp.loadedFor === me) for (const card of bp.cards) if (card.owner === me) cards.add(card.rowKey.slice(me.length + 1))
  return { stats: { ...c, collected }, held, crafted, placed, cards }
}

/** The identities checked at least once this page: a later earn is a moment, the first check is not. */
const checkedOnce = new Set<string>()
/** Rewards being granted now, by `${pubkey}|${rung}`. */
const rewarding = new Set<string>()
/** Rewards marked as given whose card was looked for this page, by `${pubkey}|${rung}`. */
const lookedFor = new Set<string>()

/** The rung table in use (tests hand their own). */
let rungs: readonly LadderRung[] = LADDER_RUNGS
/** How a reward's pictures are drawn: each gift's own model, unless a test hands its own. */
let rewardDraw: (() => Promise<Partial<Record<PrizeView, string>>>) | null = null

/** Check the identity on screen now: count every rung met, keep it, play the moment, and grant what is owed. */
export function checkLadder(): void {
  const me = useCyberspace.getState().identity.pubkey
  if (!me) { if (useLadder.getState().owner) useLadder.setState({ owner: '', progress: NO_PROGRESS, decode: null }); return }
  const before = ladderFor(me)
  const { progress, fresh } = evaluate(rungs, before, gatherFacts(me), nowS())
  const kept = fresh.length > 0 ? save(me, progress) : before
  const was = useLadder.getState()
  const live = checkedOnce.has(me) && was.owner === me
  checkedOnce.add(me)
  if (fresh.length > 0 && live) {
    const from = currentRung(rungs, before)
    const to = currentRung(rungs, kept)
    const decode = from && from.id !== to?.id ? { from: from.id, to: to?.id ?? null, at: perf() } : was.decode
    useLadder.setState({ owner: me, progress: kept, decode })
  } else if (was.owner !== me || was.progress !== kept) {
    useLadder.setState({ owner: me, progress: kept, decode: was.owner === me ? was.decode : null })
  }
  void payRewards(me)
}

/** Grant every reward owed to `me` that can be granted now. */
async function payRewards(me: string): Promise<void> {
  for (const rung of rewardsOwed(rungs, ladderFor(me))) {
    const gift = rung.reward ? giftByCard(rung.reward.card) : null
    const busy = `${me}|${rung.id}`
    if (!gift || rewarding.has(busy)) continue
    rewarding.add(busy)
    try {
      const r = await grantGiftReward(gift, me, rewardDraw ?? gift.draw)
      if (r === 'not-ready') continue
      const p = ladderFor(me)
      const next = save(me, { ...p, rewarded: { ...p.rewarded, [rung.id]: nowS() } })
      if (useLadder.getState().owner === me) useLadder.setState({ progress: next })
    } catch { /* tried again at the next check */ } finally {
      rewarding.delete(busy)
    }
  }
  await giveBackLost(me)
}

/** A reward marked as given whose card is not here: given back if it never arrived (giveBackGift), looked for once a page. */
async function giveBackLost(me: string): Promise<void> {
  if (useBlueprints.getState().loadedFor !== me) return
  for (const rung of rungs) {
    const key = `${me}|${rung.id}`
    const gift = rung.reward ? giftByCard(rung.reward.card) : null
    if (!gift || ladderFor(me).rewarded[rung.id] === undefined || lookedFor.has(key)) continue
    lookedFor.add(key)
    try { await giveBackGift(gift, me, rewardDraw ?? gift.draw) } catch { /* the next page looks again */ }
  }
}

/**
 * What another device of `pubkey`'s earned (the player record): each rung by its earliest time, BADGES' last look by the
 * latest. Kept quietly, as a first check is: no decode, no toast. Rewards stay this device's own (`rewarded` is written
 * only once the card is here), and a rung earned elsewhere is paid here as any rung is, once the card can be granted.
 */
export function adoptLadder(pubkey: string, other: Pick<LadderProgress, 'earned' | 'seen'>): void {
  if (!pubkey) return
  const before = ladderFor(pubkey)
  const next = save(pubkey, mergeProgress(before, { earned: other.earned, rewarded: {}, seen: other.seen }))
  if (useLadder.getState().owner === pubkey) useLadder.setState({ progress: next })
  void payRewards(pubkey)
}

/** BADGES was seen in the Bag: what was earned until now is no longer new (its dot goes). */
export function markBadgesSeen(): void {
  const me = useCyberspace.getState().identity.pubkey
  if (!me) return
  const p = ladderFor(me)
  const latest = Math.max(0, ...Object.values(p.earned))
  if (p.seen >= latest) return
  const next = save(me, { ...p, seen: nowS() })
  if (useLadder.getState().owner === me) useLadder.setState({ progress: next })
}

/** The decode has played: the chip rests on its goal. */
export function endLadderDecode(): void {
  if (useLadder.getState().decode) useLadder.setState({ decode: null })
}

let started = false
let queued = false

/** One check for every change in the same turn. */
function soon(): void {
  if (queued) return
  queued = true
  queueMicrotask(() => { queued = false; checkLadder() })
}

/** Watch everything a trigger reads. */
export function startLadder(): void {
  if (started) return
  started = true
  useCyberspace.subscribe((s, p) => { if (s.identity.pubkey !== p.identity.pubkey) soon() })
  useMiningStats.subscribe((s, p) => { if (s.flips !== p.flips) soon() })
  useInventorySync.subscribe((s, p) => { if (s.flips !== p.flips) soon() })
  useTerrain.subscribe((s, p) => { if (s.inventory !== p.inventory) soon() })
  useBlueprints.subscribe((s, p) => { if (s.loadedFor !== p.loadedFor || s.cards !== p.cards) soon() })
  onOwnAuroras(soon)
  onOwnWells(soon)
  onCraftMarks(soon)
  useShards.subscribe((s, p) => { if (s.mine !== p.mine) soon() })
  useInventory.subscribe((s, p) => { if (s.items !== p.items) soon() })
  // CREATE A SHARD: a workshop shard grown into a real shape marks the identity on screen (store/shardMark.ts).
  watchShardMaking()
  useFlares.subscribe((s, p) => { if (s.own !== p.own) soon() })
  // Another tab's record: read again, merged at the next save.
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('storage', (e: StorageEvent) => {
      if (!e.key?.startsWith(LADDER_PREFIX)) return
      const pk = e.key.slice(LADDER_PREFIX.length)
      const stored = readProgress(kvGet(e.key))
      memory.set(pk, mergeProgress(memory.get(pk) ?? NO_PROGRESS, stored))
      if (useLadder.getState().owner === pk) useLadder.setState({ progress: memory.get(pk) ?? NO_PROGRESS })
    })
  }
  checkLadder()
}

/** Tests: forget this page's memory, use `table` for the rungs (the real table when none) and `draw` for rewards' pictures. */
export function resetLadderForTest(table: readonly LadderRung[] = LADDER_RUNGS, draw: typeof rewardDraw = null): void {
  memory.clear()
  checkedOnce.clear()
  rewarding.clear()
  lookedFor.clear()
  rungs = table
  rewardDraw = draw
  useLadder.setState({ owner: '', progress: NO_PROGRESS, decode: null })
}

/** The rung table in use. */
export const ladderRungs = (): readonly LadderRung[] => rungs
