/**
 * neighborChains.ts - other people's chains, read once and kept, so the
 * client knows where each one really stands.
 *
 * A newest action says where someone is only if their chain is valid up to
 * it. An invalid chain stands at its last valid position, frozen until a
 * respawn (arkinox, 2026-10-07, Q3), so presence (store/usePresence.ts) and
 * the recent-avatars list (hooks/useRecentAvatars.ts) read a person's chain
 * and keep what it said, the verdict, for the newest action it was read at.
 *
 * Three things the review of #227 asked of this, each here:
 *
 * - The chain's events are kept per person, and a later read asks only for
 *   what is newer than the newest one held (chains.ts fetchChainEvents with
 *   `knownSpawnId`, `have` and `since`). Only a new newest spawn reads a
 *   chain whole again, and then the old chain's events are let go.
 * - The verdict is cached by person and newest action id, so someone met
 *   again after crossing a sector is placed at once, frozen or not, without
 *   asking the relays again.
 * - A verdict is for one newest action: one read for an action the person
 *   has since moved past (or respawned past) is never applied (usePresence
 *   checks `actionId`), and a read whose chain does not hold the action at
 *   all says nothing.
 *
 * And from its final review:
 *
 * - Both caches hold the NEIGHBORS_KEPT people seen most recently; the
 *   least recently seen is let go first, and presence drops a person's
 *   chain when it forgets them.
 * - A later read asks from SINCE_MARGIN_S before the newest event held, so
 *   an event of an older second that arrives late (a fork, a relay that was
 *   behind) is still asked for, the overlap deduplicated by id; an event
 *   dated in the future (beyond FUTURE_SKEW_S) never sets that point, so
 *   one bad clock cannot stop every later read from seeing anything.
 * - One placement rule: a person stands where their chain puts the action
 *   they show, which is its own place on a valid stretch and the frozen
 *   place from where it stops on (`stand`): its first break, or since
 *   2026-11-13 a proof the relay's rules reject (lib/chainStop.ts
 *   countsThrough), and is off the neighborhood when that place is.
 *
 * And since 12-25 (trust then verify, design step 5): a reader that asks for it (`onProofBreak`) has the proofs of work
 * on the valid stretch checked in the background (lib/chainProofs.ts), biggest moves first. The relay's rules judge a
 * proof's form, not its work; a step whose work fails is a proven break too, found later than the read, so it is told
 * through `onProofBreak` and kept: the cached verdict turns frozen, and every later read under that spawn is frozen at
 * once. A proof not known yet is never a break.
 */

import { fetchChainEvents, mergeEvents } from './chains'
import { countsThrough, v1HopListNow, whenV1HopList } from './chainStop'
import { moveSize, onProofQueueIdle, proofFailureOf, proofsCoolUntil, proveChain, resetChainProofs, type ProofItem } from './chainProofs'
import { actionLink, buildChain, newestSpawn, type ActionEvent, type NostrEvent, type Placed } from './events'
import { headClaimOf } from './headCheck'
import { stopIsLaterRule } from './chainBreak'

export interface ChainVerdict {
  /** The newest action the chain was read at. */
  actionId: string
  /** The spawn the chain starts from. */
  spawnId: string
  /** Where the chain puts that action: its own place on a valid stretch, the chain's last valid position from the first break on. */
  stand: Placed
  /** The action is at or after where the chain stops (its first break, or a proof the relay's rules reject), and `stand` is where it froze. */
  frozen: boolean
  /** Why a frozen chain stopped, in a player's terms (lib/chainSkulls.ts skullWhyWords): moved from two places at once, a move whose proof does not hold, or a step that does not follow from the one before. */
  why?: BreakWhy
  /** Where it broke, when that is not `stand`: a fork's last step before it parts (`stand` is then its spawn). */
  brokeAt?: Placed
  /** It stopped only by a rule that took effect after the action was signed (lib/chainBreak.ts stopIsLaterRule): no skull. */
  laterRule?: boolean
}

/** Why a chain stopped: a fork, a proof that does not hold (its work, or a form the relay's rules reject), or a step that does not follow. */
export type BreakWhy = 'fork' | 'proof' | 'step'

/** How many people's chains and verdicts are kept: the most recently seen. */
export const NEIGHBORS_KEPT = 200
/** How far before the newest event held a later read asks from, so a late older-second event is still found. */
export const SINCE_MARGIN_S = 10 * 60
/** How far ahead of this clock an event may be dated and still set where a later read asks from. */
export const FUTURE_SKEW_S = 5 * 60

/** Each person's chain events, as far as they have been read, least recently seen first. */
const held = new Map<string, NostrEvent[]>()
/** Each person's last verdict, least recently seen first. */
const verdicts = new Map<string, ChainVerdict>()

/** Put `value` at the most recent end of `map` and let the least recently seen go past the cap. */
function keep<V>(map: Map<string, V>, pubkey: string, value: V): void {
  map.delete(pubkey)
  map.set(pubkey, value)
  while (map.size > NEIGHBORS_KEPT) map.delete(map.keys().next().value as string)
}

/** The verdict for `pubkey` at exactly this newest action, or null when the chain has not been read there. Seeing it counts as seeing them. */
export function cachedVerdict(pubkey: string, actionId: string): ChainVerdict | null {
  const v = verdicts.get(pubkey)
  if (!v || v.actionId !== actionId) return null
  keep(verdicts, pubkey, v)
  const events = held.get(pubkey)
  if (events) keep(held, pubkey, events)
  return v
}

/**
 * The second a later read of `events` asks from: SINCE_MARGIN_S before the
 * newest one dated no later than now plus FUTURE_SKEW_S, or undefined when
 * there is none. A loop rather than Math.max over a spread, which overflows
 * the stack on a long chain.
 */
export function sinceFor(events: NostrEvent[], now: number = Math.floor(Date.now() / 1000)): number | undefined {
  let newest: number | undefined
  for (const e of events) {
    if (e.created_at > now + FUTURE_SKEW_S) continue
    if (newest === undefined || e.created_at > newest) newest = e.created_at
  }
  return newest === undefined ? undefined : Math.max(0, newest - SINCE_MARGIN_S)
}

/** The events of `spawnId`'s chain in `events`: the spawn and everything naming it as genesis. */
function chainOf(events: NostrEvent[], spawnId: string): NostrEvent[] {
  return events.filter((e) => e.id === spawnId || actionLink(e)?.genesisId === spawnId)
}

/**
 * Read `pubkey`'s chain as of their newest action `actionId`: only what is
 * newer than what is held, unless the newest spawn changed. Resolves to the
 * verdict, also cached, or null when the chain the relays hold does not
 * contain that action (not arrived yet, or on a chain since replaced).
 */
export async function readChain(pubkey: string, actionId: string, onProofBreak?: (v: ChainVerdict) => void): Promise<ChainVerdict | null> {
  const have = held.get(pubkey) ?? []
  const spawnId = newestSpawn(have, pubkey)?.id
  const since = spawnId ? sinceFor(chainOf(have, spawnId)) : undefined
  const got = await fetchChainEvents(pubkey, spawnId, have, since)
  let events = mergeEvents(have, got)
  const now = newestSpawn(events, pubkey)
  // A new newest spawn: the old chain is history, and what is kept is the
  // new one's, read whole by the fetch above.
  if (now && now.id !== spawnId) events = [...chainOf(events, now.id), ...events.filter((e) => e.id !== now.id && actionLink(e) === null)]
  keep(held, pubkey, events)
  const chain = buildChain(events, pubkey)
  const at = chain.findIndex((a) => a.id === actionId)
  if (at < 0) {
    // A fork ends the whole chain from its spawn (2026-10-08), and the walk
    // stops where it parts, so an action on a branch is not in the rows: it
    // is under a dead spawn all the same, and stands at the spawn.
    const ev = events.find((e) => e.id === actionId)
    if (!chain[0]?.fork || !ev || actionLink(ev)?.genesisId !== chain[0].id) return null
    const home = chain[0]
    const v: ChainVerdict = { actionId, spawnId: home.id, stand: placeOf(home), frozen: true, ...forkBreak(chain) }
    keep(verdicts, pubkey, v)
    return v
  }
  // Where it stops by the relay's rules too (lib/chainStop.ts, owner
  // 2026-11-13), as your own chain does. A hop missing mn or mp is judged by
  // the 5.13 list, loaded for it; if it does not load, such a hop is taken
  // as it stands, never frozen on a guess.
  if (chain.some((a) => a.type === 'hop' && (a.mn === undefined || a.mp === undefined))) await whenV1HopList()
  const { end, stop } = countsThrough(chain, v1HopListNow())
  // buildChain already froze every row from a structural break on; a rejected proof freezes them here, at the last action that counts.
  const shown = stop && at >= stop.index ? (stop.lastValid ?? chain[0]) : chain[at]
  const v: ChainVerdict = {
    actionId,
    spawnId: chain[0].id,
    stand: placeOf(shown),
    frozen: at >= end,
  }
  if (v.frozen) {
    if (chain[0].fork) Object.assign(v, forkBreak(chain))
    else {
      const byRelay = stop !== null && at >= stop.index ? stop : null
      // A proof the relay's rules reject is a proof that does not hold; its chain rule and every structural break are a step that does not follow.
      v.why = byRelay && byRelay.rule !== 'chain-rule' ? 'proof' : 'step'
      const later = byRelay ? stopIsLaterRule({ source: 'relay', stop: byRelay }) : chain[end] !== undefined && stopIsLaterRule({ source: 'rules', action: chain[end] })
      if (later) v.laterRule = true
    }
  }
  if (!v.frozen) {
    // A step whose work was already found to fail, at or before this action: frozen at the step before it.
    const failed = proofFailureOf(pubkey, v.spawnId)
    const k = failed ? chain.findIndex((a) => a.id === failed) : -1
    if (k > 0 && k <= at) {
      const broken: ChainVerdict = { ...v, stand: placeOf(chain[k - 1]), frozen: true, why: 'proof' }
      keep(verdicts, pubkey, broken)
      return broken
    }
  }
  keep(verdicts, pubkey, v)
  if (!v.frozen && onProofBreak) void checkProofs(pubkey, v, chain, events, at, onProofBreak)
  return v
}

/**
 * A fork's reason and place: the walk stops where the chain parts, so its last row is the last step both branches
 * share. Every row of a dead chain is drawn at the spawn, so where that step claimed to be is its `declared` place. A
 * fork made before the fork rule took effect (its spawn row's breakSince) is a later rule's.
 */
function forkBreak(chain: ActionEvent[]): Pick<ChainVerdict, 'why' | 'brokeAt' | 'laterRule'> {
  const shared = chain[chain.length - 1]
  return { why: 'fork', brokeAt: shared.declared ?? placeOf(shared), ...(stopIsLaterRule({ source: 'rules', action: chain[0] }) ? { laterRule: true } : {}) }
}

function placeOf(a: ActionEvent): Placed {
  return { coordHex: a.coordHex, position: a.position, plane: a.plane, sector: a.sector }
}

/** The hops and sidesteps of `chain` from its first step through index `upTo`, in chain order, as steps to check. */
export function proofItemsOf(chain: ActionEvent[], events: NostrEvent[], upTo: number): ProofItem[] {
  const byId = new Map(events.map((e) => [e.id, e]))
  const items: ProofItem[] = []
  for (let i = 1; i <= upTo && i < chain.length; i++) {
    const a = chain[i]
    if (a.role !== 'base' || (a.type !== 'hop' && a.type !== 'sidestep')) continue
    const ev = byId.get(a.id)
    if (ev) items.push({ id: a.id, size: moveSize(a), claim: headClaimOf(ev, a) })
  }
  return items
}

/**
 * After a proof check that could not answer (not known yet), ms: how long until it is asked again, the first, then the
 * second, and so on; past the last it waits for the next read. Never before a slow slice's cooldown ends.
 */
export const PROOF_RETRY_MS: readonly number[] = [30_000, 2 * 60_000, 10 * 60_000]

/**
 * Per person, the proof check asked again on its own: for the action it was read at, waiting for the queue to drain
 * (let go while it was full, `busy`) or for a backoff (not known yet, `unknown`). A newer check of theirs takes its place.
 */
const proofRetries = new Map<string, { token: number; actionId: string; timer: ReturnType<typeof setTimeout> | null; idle: (() => void) | null }>()
let proofToken = 0

function dropProofRetry(pubkey: string): void {
  const r = proofRetries.get(pubkey)
  if (r?.timer) clearTimeout(r.timer)
  proofRetries.delete(pubkey)
}

/** Still worth asking: the verdict kept for this person is still this action's, under the same spawn, and not frozen. */
function stillOpen(pubkey: string, v: ChainVerdict): boolean {
  const now = verdicts.get(pubkey)
  return !!now && now.actionId === v.actionId && now.spawnId === v.spawnId && !now.frozen
}

// When the queue drains, the checks it let go while full are asked again.
onProofQueueIdle(() => {
  for (const r of [...proofRetries.values()]) if (r.idle) { const run = r.idle; r.idle = null; run() }
})

/**
 * The proofs of `chain` up to the action `v` was read at, checked in the background; a step that fails turns `v`, and
 * the cached verdict if it is under the same spawn, frozen at the step before it, and is told to `onProofBreak`. A check
 * let go from a full queue is asked again when it drains; one not known yet after a backoff (PROOF_RETRY_MS). Each only
 * while that action is still theirs and still open; a newer read takes over.
 */
async function checkProofs(pubkey: string, v: ChainVerdict, chain: ActionEvent[], events: NostrEvent[], at: number, onProofBreak: (v: ChainVerdict) => void, unknowns = 0, retry = false): Promise<void> {
  if (!retry) dropProofRetry(pubkey)
  const token = ++proofToken
  proofRetries.set(pubkey, { token, actionId: v.actionId, timer: null, idle: null })
  const outcome = await proveChain(pubkey, v.spawnId, proofItemsOf(chain, events, at)).catch(() => 'unknown' as const)
  const mine = proofRetries.get(pubkey)
  if (!mine || mine.token !== token) return
  if (typeof outcome === 'string') {
    if (outcome === 'held' || !stillOpen(pubkey, v)) { proofRetries.delete(pubkey); return }
    const again = (n: number) => (): void => { if (proofRetries.get(pubkey) === mine && stillOpen(pubkey, v)) void checkProofs(pubkey, v, chain, events, at, onProofBreak, n, true) }
    if (outcome === 'busy') {
      // Let go from a full queue, so the queue is still busy with others: asked again once it drains.
      mine.idle = again(unknowns)
      return
    }
    const wait = PROOF_RETRY_MS[unknowns]
    if (wait === undefined) { proofRetries.delete(pubkey); return }
    mine.timer = setTimeout(again(unknowns + 1), Math.max(wait, proofsCoolUntil(pubkey, v.spawnId) - Date.now()))
    return
  }
  proofRetries.delete(pubkey)
  const k = chain.findIndex((a) => a.id === outcome.broken)
  if (k < 1) return
  const stand = placeOf(chain[k - 1])
  const cached = verdicts.get(pubkey)
  if (cached && cached.spawnId === v.spawnId) verdicts.set(pubkey, { ...cached, stand, frozen: true, why: 'proof' })
  onProofBreak({ ...v, stand, frozen: true, why: 'proof' })
}

/**
 * Someone's newest action as the place they stand: where their chain froze
 * when the cached verdict for that action says it is broken, the action as
 * it is otherwise. Never asks the relays.
 */
export function standingOf(a: ActionEvent): ActionEvent {
  const v = cachedVerdict(a.pubkey, a.id)
  return v ? { ...a, ...v.stand } : a
}

/** Let one person's chain events go (presence forgot them); their verdict stays, so meeting them again is instant. */
export function forgetNeighborEvents(pubkey: string): void {
  held.delete(pubkey)
}

/** For tests: how many people's chains and verdicts are kept. */
export function neighborCacheSizes(): { held: number; verdicts: number } {
  return { held: held.size, verdicts: verdicts.size }
}

/** Forget every chain and verdict, and what their proofs showed (tests, and presence stopping). */
export function forgetNeighborChains(): void {
  held.clear()
  verdicts.clear()
  for (const pk of [...proofRetries.keys()]) dropProofRetry(pk)
  resetChainProofs()
}

/** Every person's chain events held, least recently seen first (sprites' trail followers read them: store/trailHops.ts). */
export function heldChains(): IterableIterator<[string, NostrEvent[]]> {
  return held.entries()
}

/** For tests: the events held for one person. */
export function heldChain(pubkey: string): NostrEvent[] {
  return held.get(pubkey) ?? []
}
