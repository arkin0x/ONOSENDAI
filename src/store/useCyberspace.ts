import { signerWaiting } from '../lib/authOpen'
import { wellNudgeHook } from './wellNudgeHook'
import { frameBudget, hopLanding, yieldTask } from '../lib/hopStage'
import { statusMap, statusReader, withStatus, withStatuses } from '../lib/publishMap'
import { countingLanes, laneNow, laneProofDone, laneRecord, laneSidestepDone, laneSince } from '../lib/walkLaneStats'
import { flyLanding } from '../lib/viewFly'
import { chainHolders } from '../lib/chainHolders'
import { bigintBitLimit, movementCapabilityIssue, rideCapabilityIssue } from '../lib/proofCapability'
/**
 * useCyberspace.ts - the single source of truth for who you are, where you
 * are, where your uncommitted cursor is, and what the movement chain has cost.
 *
 * Movement is two-phase: WASD noodles a free cursor, Space commits the hop.
 * Only a commit computes a proof, and position advances only when that proof
 * lands, so the chain stays contiguous: every position the avatar has ever
 * occupied is covered by a completed proof.
 *
 * The chain is real. Every committed action is signed into a kind:3333 event
 * (spec §8) the moment its proof lands, and the NEXT proof's temporal work is
 * bound to that event's id, exactly as a verifier will recompute it. Local or
 * Live only decides whether those events leave the device; the chain itself
 * is identical either way, so switching to Live later publishes the same
 * history you would have had from the start.
 */

import { create } from 'zustand'
import { rideUnderWay } from './rideRun'
import { destinationHeights, holdCloudDestinationKeys, holdDestinationCubes } from '../lib/destinationKeys'
import { localKeyCeiling, regionKeyQuote } from '../lib/deployPlan'
import { checkBoughtKey, wrongKeyMessage } from '../lib/regionKeyCheck'
import { setAsideRefused } from '../lib/secrets/backstop'
import { experienceRatio, recordJobExperience } from '../lib/experience'
import { lineStateOf, rideStatsOf, zeroLengthRideRefusal } from '../lib/hyperspace/ride'
import { checkCloudRide, type CloudRideCheck } from '../lib/cloudRide'
import { Quaternion } from 'three'
import { generateSecretKey, getEventHash, getPublicKey, verifiedSymbol, verifyEvent, type VerifiedEvent } from 'nostr-tools/pure'
import { withNoBroadcast } from '../lib/noBroadcast'
import { fixTags, noteActionSigned, tagsFixed, withBuilderTags } from '../lib/terrain/builderTags'
import { attributed } from '../lib/client'
import { nip19 } from 'nostr-tools'
import { exportNcryptsec, exportNsec } from '../lib/keyExport'
import { lockedSigner, ncryptsecLogN, openKey, paintFirst, sealKey, type KeyLockHandle } from '../lib/keyAtRest'
import { forgetHeldSession, generatedKeyOf, heldFromPref, heldSettled, heldWay, listHeld, readHeld, readHeldWithin, recordHeld, seedHeld } from '../lib/identitiesDb'
import { forgetActivity, noteBigSilent, noteSignerStuck } from '../lib/signerActivity'
import { LOG_N } from '../lib/keyExport'
import * as nip49 from 'nostr-tools/nip49'
import {
  deferredReconnect,
  loginCredentialKind,
  localSigner,
  randomSigner,
  signerFromNcryptsec,
  signerFromNsec,
  signerFromPref,
  nip07Signer,
  nip46Signer,
  NIP44_UNAVAILABLE,
  NIP04_UNAVAILABLE,
  NIP44_ENCRYPT_UNAVAILABLE,
  SignerAccountMismatch,
  SignerUnconfirmed,
  prefOf,
  loadSignerPref,
  saveSignerPref,
  type Signer,
  type SignerKind,
  type NostrConnectSession,
  signWithin,
  lateSignsPending,
  SignerTimeout,
  bunkerRelaysOf,
  dropSignerSockets,
} from '../lib/signers'
import { IN_TRANSIT_WORDS, SIGN_PATIENCE_MS, bigSilence, onAskAgain, onSignerAnswered, signingFailed } from '../lib/signWithin'
import {
  coordToXyz,
  estimateHopCost,
  findLcaHeight,
  hexToCoord,
  sectorTag,
  sidestepLanding,
  xyzToSectorId,
  type Plane,
  verifyHopLevel1,
} from 'cyberspace-core'
import {
  GRID_RADIUS,
  MAX_SCALE_EXP,
  OCCUPANCY_SCALE_MAX,
  alignTo,
  anchorCentre,
  canonicalQuaternion,
  cellDelta,
  clampAxis,
  itemCentre,
  cellCentre,
  placeCentre,
  rotateView,
  stepFor,
  topDownQuaternion,
  viewAxes,
  type AxisDirection,
  type Position,
  type RotateDirection,
  type ViewAxes,
} from '../lib/space'
import { confirmChainEvents } from '../lib/chains'
import { chainDbAvailable, chainWritePause, readStoredChain, setAsideChains, setAsideStoredChain, writeStoredChain, type StoredChain } from '../lib/chainDb'
import { CHAIN_RULES_EPOCH } from '../lib/chainRulesEpoch'
import { boughtAt, headLost } from '../lib/paidHead'
import { askingRelays, chainHeld, chainLost, clearSentNotes, checkRowsInTime, clearMarker, clearTail, committedHead, anyUnvouched, chainStuck, deployAllowsMove, holdChain, holdUntilVouched, inRows, keepInHand, lineChosen, markAside, markVerdicts, markerValue, migrateToRows, noteCommitted, noteWentOut, onChainLost, onChainRefused, onChainResave, onChainStuck, onRival, wentOut, probePassedBefore, readRows, readTail, rowsHead, rowsLength, rowsMarked, rowsWanted, saveRefused, saveRows, setAskingRelays, setAsideByChoice, setAsideRows, slimRows, compactionAllowed, compactionKnownAllowed, rehydrate, relayHas, takeNeedsWhole, setMarker, storeTrial, storeWorksHere, tailOnSave, takenBackAsAside, takingBack, tookBack, tookTail, turnRowsOff, vouch, whatWentOut, winsOverRows, writeTail } from '../lib/chainStore'
import { eventDbAvailable } from '../lib/eventDb/client'
import type { ChainRead, ChainSource } from '../lib/eventDb/chainRows'
import { checkSignatures } from '../lib/sigCheck'
import { checkedElsewhere, signedHere } from '../lib/verifiedSigs'
import { isSlim, settleIfShort, settledLead, slimOf, slimSettled, slimmedChain, wantedWhole } from '../lib/slimEvent'
import type { RelayAnswer } from '../lib/relayOutcome'
import { auditCanonical, canonicalHolds, noteCanonicalHolds, setCanonicalWritable } from '../lib/canonicalHeld'
import {
  firstMove,
  foldHeldConflict,
  localSupersedes,
  type CheckVerdict,
  type HeldConflict,
  type SelfCheck,
} from '../lib/chainHold'
import { handedHere, asideOf, asideWaiting } from '../lib/spareKey'
import { chooseLine, type LineChoice, type MoveState } from '../lib/spareLines'
import { findDivergence, foldBranchConflict, relayVersion, type BranchConflict } from '../lib/branchConflict'
import { idsOf, sortIncoming, withoutLosingSpawns } from '../lib/chainOrphans'
import {
  ACTION_KIND,
  actionLink,
  buildChain,
  chainHead,
  extendChain,
  namedIds,
  firstBreak,
  openBracket,
  hopTemplate,
  parseAction,
  positionHex,
  sidestepTemplate,
  spawnTemplate,
  type ActionEvent,
  type EventTemplate,
  type NostrEvent,
  enterHyperspaceTemplate,
  hyperjumpTemplate,
  newestSpawn,
} from '../lib/events'
import { lookBeforeMove, lookBeforeSave, movementBlocked, useVersionGate, SAVE_BLOCKED_MESSAGE, VERSION_BLOCKED_MESSAGE } from '../lib/versionGate'
import { enterVirtualTemplate, exitVirtualTemplate, type Links } from '../lib/games/bracket'
import type { GameDef } from '../lib/games/types'
import { canLeave, gameFor } from '../lib/games/registry'
import { cancelProof, postProof, PROOF_WORKER_FAILED_MESSAGE, type ProofMode, type ProofResponse } from '../lib/workers'
import { staleFormatCut } from '../lib/staleFormat'
import { offloadFrom, cloudSeconds } from '../lib/crossover'
import { recommendedHopHeight, recommendedSidestepHeight, useCalibration } from '../lib/calibration'
import {
  createHosaka,
  createWaker,
  type CloudHopResult,
  type HosakaAction,
  type HosakaRegionKeyResult,
  type CloudRideResult,
  type HosakaClient,
  type HosakaDeposit,
  type HosakaJob,
  type HosakaLimits,
  type Waker, type HosakaProvider, type HopWants, keysPending,
  HosakaError,
  cloudHopPause,
  cloudHopsSold } from '../lib/hosaka'
import { cloudVerifyIssue } from '../lib/cloudVerify'
import { localSidestepFailures } from '../lib/sidestepCheck'
import {
  CloudFlowError,
  clearCloudJob,
  clearKeysTicket,
  loadKeysTicket,
  saveKeysTicket,
  cloudProofResponse,
  describeCloudError,
  hopPausedWords,
  straddlingV1Hop,
  driveCloudJob,
  hosakaCoord,
  invoiceOf,
  requireCloudInvoice,
  providerOf,
  loadCloudJob,
  loadCloudPrefs,
  needsApproval,
  balanceLabel,
  satsOf,
  positionFromWire,
  retainsRecord,
  saveCloudJob,
  saveCloudPrefs,
  saveCloudRegionKey,
  verifyCloudResult,
  wirePosition,
  type CloudInvoice,
  type CloudMode,
  type CloudPrefs,
  type PendingCloudJob,
  loadSpent,
  addSpent,
  carryDepositsOver,
  depositDone,
  invoiceOverWords,
  openCloudDeposits,
  type PendingCloudDeposit,
  saveCloudDeposit,
  endCloudDeposit,
  loadBalance,
  saveBalance,
  type KnownBalance,
  formatWait,
  approvedCap,
  overApproved,
  priceRefusalOf,
  PriceAboveApproved,
} from '../lib/cloud'
import { nextStep, planSummary, type Ceilings, type PlanStep, type PlanSummary } from '../lib/movePlan'
import { stepHeight, walkCeilings, walkHopCeiling, walkStepKind } from '../lib/walkSidestep'
import { computeEnterProof } from '../lib/hyperspace/enter'
import { addRecentView } from '../lib/viewAt'
import { personalList } from './personalLists'
import { noteAdded, noteRemoved } from './listLedger'
import { endOfChainLabel } from '../lib/chainBreak'
import { chainStopOf, onV1HopList, relayFreezeOf, respawnPointOf } from '../lib/chainStop'
import { moveStepOf } from '../lib/buildCursor'
import { targetColor, type CyberTarget } from '../lib/targets'
import { useSecrets } from './useSecrets'
import { BRIEF_TOAST_MS, CHECK_BALANCE, KEY_FAILED, MOVE_FAILED, NOT_SIGNED, PAID_KEPT, QUIET_MS, RIDE_FAILED, UNUSED_SATS, useToast } from './useToast'
import { useChainUi } from './useChainUi'
import type { SelfCrypto } from '../lib/muteList'
import { forgetUnsent, grownFrom, unsentOf } from '../lib/unsent'
import { newestEventOnRelays as newestOnRelaysOf } from '../lib/newestOnRelays'
import { forgetOwnWatchMoves, freshenOwnWatch, ownWatchState, unexplainedMoves } from '../lib/ownWatch'
import { kvGet, kvSet } from '../lib/kvStore'
import { appendOne, knownPrefix } from '../lib/appendLineage'

/**
 * The explored chain, parsed once per events change rather than on every
 * read. Every explorer selector goes through this.
 */
let actionsFor: { events: NostrEvent[]; actions: ActionEvent[]; named: Set<string> | null } | null = null
function parsedChain(events: NostrEvent[]): ActionEvent[] {
  if (!actionsFor || actionsFor.events !== events) {
    const grown = appendedTo(actionsFor, events)
    actionsFor = grown ?? { events, actions: builtAlready.get(events) ?? buildChain(events), named: namedCarried.get(events) ?? null }
    if (!actionsFor.named) gatherNamedSoon(actionsFor)
    // Noted by its array too (builtAlready), so another chain asked for in
    // between (a take-back's, a game's) does not cost this one a whole build
    // again when it is asked next: on the owner's 20,000-move chain one build is
    // about 0.25 s on a server and a second or more on his phone, inside
    // whatever asked (perf findings of 2026-12-06, the self-check's relay frame).
    builtAlready.set(events, actionsFor.actions)
  }
  return actionsFor.actions
}

/**
 * Chains authenticStretch has just built, by the very array it hands on: a
 * load reads a chain from storage, keeps it whole, and the store then parses
 * that same array (derive, parsedChain). On a long chain the second build was
 * as long as the first, all before the first draw (arkinox, 2026-11-22). Only
 * an array kept whole, all of one author, is noted: its chain is exactly what
 * parsedChain would build. A chain is never changed in place (extendChain
 * concatenates), so the same array always has the same chain.
 */
const builtAlready = new WeakMap<NostrEvent[], ActionEvent[]>()

/** A chain the store has held, parsed: as it parsed it when it did (a chain just retired, store/codexFinds.ts), else built. Leaves the current chain's memo as it is. */
export function parsedActions(events: NostrEvent[]): ActionEvent[] {
  return builtAlready.get(events) ?? buildChain(events)
}

/**
 * The parse of `from`, when the store holds one (parsedChain, builtAlready),
 * noted for `to`: the same chain with the actions `ids` slimmed (lib/slimEvent.ts
 * slimmedChain), their openings let go. The rules read every slim action as they
 * read it whole, so only those actions' `mp` changes.
 */
/** Under test only: two parses of one chain are the same, row for row (adoptChain's fold memo). */
function assertSameChain(a: ActionEvent[], b: ActionEvent[]): void {
  if (JSON.stringify(a, (_k, v: unknown) => (typeof v === 'bigint' ? v.toString() : v)) !== JSON.stringify(b, (_k, v: unknown) => (typeof v === 'bigint' ? v.toString() : v))) {
    throw new Error('adoptChain: the chain noted for the fold differs from the one its events build')
  }
}

function carryParse(from: NostrEvent[], to: NostrEvent[], ids: readonly string[]): void {
  const actions = actionsFor?.events === from ? actionsFor.actions : builtAlready.get(from)
  if (!actions) return
  const fresh = new Set(ids)
  const slimMp = new Map<string, string | undefined>()
  for (const e of to) if (fresh.has(e.id)) slimMp.set(e.id, e.tags.find((t) => t[0] === 'mp')?.[1])
  builtAlready.set(to, actions.map((a) => ('mp' in a && slimMp.has(a.id) ? { ...a, mp: slimMp.get(a.id) } : a)))
  // The ids the chain names, handed on too: slimming changes no e tag, and gathered again from every tag of the
  // chain they were the next step's one pass over all of it after each diet (2026-12-14).
  if (actionsFor?.events === from && actionsFor.named) { namedCarried.set(to, actionsFor.named); actionsFor.named = null }
}

/**
 * The ids a parse's chain names, gathered a slice at a time between tasks once
 * the chain is parsed whole (a load, an adoption), so the first WALK step after
 * it does not gather them all inside its own landing (appendedTo). A step that
 * comes first gathers them itself, as before; a parse replaced meanwhile is let go.
 */
const NAMED_SLICE = 2_000
function gatherNamedSoon(memo: { events: NostrEvent[]; named: Set<string> | null }): void {
  const into = new Set<string>()
  let at = 0
  const next = (): void => {
    if (actionsFor !== memo || memo.named) return
    const end = Math.min(memo.events.length, at + NAMED_SLICE)
    for (let i = at; i < end; i++) namedIds([memo.events[i]], into)
    at = end
    if (at < memo.events.length) void yieldTask('named').then(next)
    else memo.named = into
  }
  void yieldTask('named').then(next)
}

/** The named ids of a parse, handed on to the slimmed chain that replaces it (carryParse), for parsedChain to take. */
const namedCarried = new WeakMap<NostrEvent[], Set<string>>()

/**
 * The chain of `events` from the one memoized, when `events` are its events
 * and one more (an action signed here, an event the feed brought): only the
 * new one is read (lib/events.ts extendChain). Null otherwise.
 */
function appendedTo(memo: { events: NostrEvent[]; actions: ActionEvent[]; named: Set<string> | null } | null, events: NostrEvent[]): { events: NostrEvent[]; actions: ActionEvent[]; named: Set<string> } | null {
  if (!memo || events.length !== memo.events.length + 1) return null
  // Made by appending to the memo's events (lib/appendLineage.ts): known at once, not by a pass over the chain.
  if (!knownPrefix(memo.events, events)) for (let i = 0; i < memo.events.length; i++) if (events[i] !== memo.events[i]) return null
  // The ids the chain's e tags name, gathered once after a full parse and then
  // grown by each event added: whether the new one is already named is one
  // lookup (extendChain), not a pass over every tag of the chain.
  // Gathered only if extendChain gets past the refusals that need no tags.
  const named = (): Set<string> => (memo.named ??= namedIds(memo.events))
  const ev = events[events.length - 1]
  const actions = extendChain(memo.actions, memo.events, ev, named)
  if (!actions) return null
  // Handed on to the memo that replaces this one; nothing else holds it.
  const set = named()
  memo.named = null
  return { events, actions, named: namedIds([ev], set) }
}

/**
 * Whether a fold of nothing new into `events` would leave them as they are
 * (adoptChain): the chain they build is all of them, ending at `prevEventId`,
 * or it is forked, which keeps every event. Exactly the two ways adoptChain
 * returns without a change once the merge adds nothing.
 */
function settledChain(events: NostrEvent[], prevEventId: string, pubkey: string): boolean {
  // parsedChain reads every author's spawns, adoptChain only `pubkey`'s: the same chain when all of them are its.
  if (!allBy(events, pubkey)) return false
  const order = parsedChain(events)
  if (order.length === 0) return true
  if (order[0].fork !== undefined) return true
  return order[order.length - 1].id === prevEventId && order.length === events.length
}

/**
 * Whether every event of `events` is by `pubkey`. Kept for the chain asked last, so a chain that is that one plus
 * events at its end reads only those (lib/unsent.ts grownFrom): every head look the relays answer asks it, and on a
 * long chain a pass over every event at every WALK step was most of what such an answer cost.
 */
let allByKept: { events: readonly NostrEvent[]; pubkey: string; all: boolean } | null = null
function allBy(events: readonly NostrEvent[], pubkey: string): boolean {
  const k = allByKept
  if (k && k.pubkey === pubkey && k.events === events) return k.all
  let all: boolean
  if (k && k.pubkey === pubkey && k.all && grownFrom(k.events, events)) {
    all = true
    for (let i = k.events.length; i < events.length; i++) if (events[i].pubkey !== pubkey) { all = false; break }
  } else {
    all = events.every((e) => e.pubkey === pubkey)
  }
  allByKept = { events, pubkey, all }
  return all
}

/** What signing a game's event came to (enterGame, signGameAction, exitGame): the event, or why not. */
export type GameSigned = { event: NostrEvent } | { refused: string }

/** What TEST SIGNER found, in the words the Identity panel shows. */
export interface SignerTestResult {
  ok: boolean
  words: string
}
/** TEST SIGNER's words. */
export const SIGNER_ANSWERED = 'Your signer answered.'
export const SIGNER_SILENT = `Your signer did not answer in ${Math.round(SIGN_PATIENCE_MS / 1000)} s.`
export const SIGNER_ANSWERED_OTHER = 'Your signer answered, but it is on a different account. Switch it back, or LOG OUT and pair again.'
/** LOG OUT refused: the key in use is not kept on this device, and leaving it would lose it. */
export const LOGOUT_UNKEPT = 'This key is not kept on this device, so LOG OUT would lose it. Open CHANGE to back it up, or log in with it again with a password, first.'
/** PAIR AGAIN, answered by a signer that holds another account than the one being paired. */
export const PAIR_OTHER_ACCOUNT = 'That signer holds a different account. Pair the signer that holds this one, or use the login for the other.'

/** Refusals of a game's events, in words (DECK-0002 §2, §7). */
export const GAME_NEEDS_CHAIN_MESSAGE = 'Move once first. A game holds your place in cyberspace, and you have no place on your chain yet.'
export const GAME_AT_HEAD_MESSAGE = 'Go back to your avatar first. A game is entered from where you stand.'
export const GAME_BUSY_MESSAGE = 'Wait for your move to land first.'
export const GAME_IN_TRANSIT_MESSAGE = 'Leave hyperspace first.'
export const GAME_NOT_OPEN_MESSAGE = 'You are not in this game.'
export const GAME_MOVED_MESSAGE = 'Your chain moved while that was being signed, so nothing was sent. Try again.'
export const GAME_STALE_MESSAGE = 'Your identity changed, so nothing was signed.'
export const GAME_CHOOSE_FIRST_MESSAGE = 'Another version of your chain is waiting for your choice. Choose which to keep first.'
export const GAME_OTHER_BRACKET_MESSAGE = 'Your chain is in a different game now, so nothing was signed.'

/**
 * Why nothing moves while a game holds the avatar. This client never
 * publishes inside a virtual bracket: every event there belongs to the game,
 * a hop, sidestep or ride there is invalid and ends the chain for every
 * verifier (spec §8.11.4 rule 3), and an exit is the game client's to make,
 * since only the game knows what leaving means to it (§8.11.7). So a chain
 * with a bracket open at its head refuses every move here, says why, and
 * shows the game in the Proof chain panel.
 */
export const GAME_HOLDS_MESSAGE =
  'A game holds your avatar. This identity entered a game from another client, and until that client publishes an exit, every action on your chain belongs to the game. A hop, sidestep or ride signed now would make your whole chain invalid from that point, so ONOSENDAI will not sign one. Leave the game in the client you entered it with, and you can move again from the place you entered it. If that client is gone, a respawn also leaves the game (spec §8.11.4): it starts a new chain at your spawn point, and what leaving without an exit means is up to the game. The Proof chain panel shows the game.'

/**
 * Why nothing moves in cyberspace while you are in a game ONOSENDAI plays
 * (DECK-0002 §2.3): every move inside the bracket is the game's, and EXIT
 * GAME, here, brings you back to where you entered.
 */
export const IN_GAME_HERE_MESSAGE = 'You are in a game. Leave it to move in cyberspace again: EXIT GAME in the game (the IN A GAME chip takes you back in), or LEAVE THE GAME in the Proof chain panel. You come back where you entered.'

/**
 * THE SWITCH for refusing moves on a broken chain (review of #224, S2), on
 * since arkinox's ruling of 2026-10-07 (Q3): an invalid chain stands at its
 * last valid position, frozen until a respawn.
 *
 * A chain with a broken event (events.ts firstBreak) is one every verifier
 * treats as invalid from that event, so a move signed onto it is a move no
 * verifier counts. Every move (commit, route step, BOARD, RIDE, signing a
 * finished proof) refuses with BROKEN_CHAIN_MESSAGE; whyNoMove is the one
 * place that reads this.
 */
export const REFUSE_MOVES_ON_BROKEN_CHAIN = true

export const BROKEN_CHAIN_MESSAGE =
  'Your chain is broken, so you are frozen where it was last valid. One of its actions breaks a chain rule, and every verifier treats your chain as invalid from that action on: you stand at the last valid position before it, and any move added now is a move nobody would count, so ONOSENDAI will not sign one. To move again, respawn: you start a new, valid chain at your spawn point. The red CHAIN BROKEN notice names the action, says why it broke the chain, and has the RESPAWN button.'

/**
 * Why this client will not sign a base action onto `chain` now, in words, or
 * null when it may. Every way to move asks this one question. A deploy that
 * requires newer chain rules than this build's comes first
 * (lib/versionGate.ts): nothing this tab signs would be in the format the
 * rules now ask for, a respawn included, so a RELOAD is the way on from
 * anything. Then a broken chain: nothing on it counts, a game included, and
 * a respawn is the only way on from either.
 */
/**
 * A forked chain refuses every move too, but it stands at the spawn
 * coordinate, not at a last valid position (spec §3.2, §8.7.3 rule 4).
 */
export const FORKED_CHAIN_MESSAGE =
  'Your chain forked, so it is dead and you stand at your spawn coordinate. Two actions name the same action as the one before them, and every verifier treats a forked chain as invalid from its spawn, so any move added now is a move nobody would count, and ONOSENDAI will not sign one. To move again, respawn. The red CHAIN FORKED notice names both actions and has the RESPAWN button.'

/** The refusal for a chain with a break: the fork's words for a fork, the broken chain's otherwise. */
export function brokenChainMessage(broken: NonNullable<ReturnType<typeof firstBreak>>): string {
  return broken.action.fork ? FORKED_CHAIN_MESSAGE : BROKEN_CHAIN_MESSAGE
}

/**
 * A chain that stops at a proof in a form the rules reject (lib/chainStop.ts:
 * a version 1 hop off the 5.13 list, a hop with one of mn and mp, a sidestep
 * or a ride with no mn off its list) refuses every move too, since the
 * owner's ruling of 2026-11-12: nothing added after the stop counts. Only
 * once known: while the 5.13 list loads, a chain only it can judge is not
 * refused on a guess. A hop above the relay's verify ceiling refuses nothing.
 */
export const RELAY_STOPPED_MESSAGE =
  'Your chain stops at a move the rules reject, so nothing added after it counts. ONOSENDAI will not sign a move onto it. Respawn to move again: tap the red CHAIN STOPS chip.'

/** The refusal for a chain that needs a respawn (lib/chainStop.ts), or null: a break's words, or a rejected proof's. */
function stoppedChainMessage(chain: ActionEvent[]): string | null {
  const stop = chainStopOf(chain)
  if (stop?.source === 'relay') return stop.stop.kind === 'broken' ? RELAY_STOPPED_MESSAGE : null
  if (stop) return brokenChainMessage(stop.broken)
  // Not known yet (the 5.13 list loading): a structural break is certain whatever the list says.
  const broken = stop === undefined ? firstBreak(chain) : null
  return broken ? brokenChainMessage(broken) : null
}

/** What catching up with your other device is, as the HUD and a store action read it (lib/selfSync.ts). */
/** `eta`: seconds left at the moves per second measured, rounded (lib/selfSync.ts catchUpEta), or null before there is a rate or a total. */
export interface ChainLoad { pubkey: string; phase: 'reading' | 'checking'; total: number | null }
export interface ChainCatchUp { pubkey: string; got: number; total: number | null; stuck: boolean; headId: string | null; eta?: number | null }

/** Why a move waits while the stretch your other device published is fetched (chainCatchUp). */
export const CATCHING_UP_MESSAGE = 'Catching up with another device…'
/** The same, once retries have brought nothing for a while (chainCatchUp `stuck`). */
export const CATCH_UP_STUCK_MESSAGE = "Another device's newest moves could not all be fetched yet, so nothing is signed until they are. It tries again when you come back to this tab, when the network returns, or when you tap CHECK AGAIN."

/** Why no move is signed now because the catch-up is out for the identity in use, or null. */
function catchUpMessage(): string | null {
  const s = useCyberspace.getState()
  const c = s.chainCatchUp
  if (!c || c.pubkey !== s.identity.pubkey) return null
  return c.stuck ? CATCH_UP_STUCK_MESSAGE : CATCHING_UP_MESSAGE
}

/** Why a game or a respawn did not go: the player chose the ride already paid for. */
export const RIDE_FIRST_MESSAGE = 'Your paid ride goes first.'
export const HOP_FIRST_MESSAGE = 'Your paid hop goes first.'

export function whyNoMove(chain: ActionEvent[]): string | null {
  if (movementBlocked()) return VERSION_BLOCKED_MESSAGE
  const catching = catchUpMessage()
  if (catching) return catching
  const stopped = REFUSE_MOVES_ON_BROKEN_CHAIN ? stoppedChainMessage(chain) : null
  if (stopped) return stopped
  const open = openBracket(chain)
  if (open) return gameFor(open.game?.pubkey) || canLeave(open.game?.pubkey) ? IN_GAME_HERE_MESSAGE : GAME_HOLDS_MESSAGE
  return null
}

/** Why a finished proof is not signed while a choice between two chains is waiting. */
const CHOOSE_FIRST_MESSAGE = 'Another version of your chain arrived while this proof was computing. Choose which to keep first; the proof is kept, and RESUME signs it if your chain is still where it was.'
/** A commit whose wait ended with you no longer at your head (BUILD mode, a VIEW): nothing was sent. */
export const LEFT_HEAD_MESSAGE = 'This move was not sent: you left your avatar (BUILD mode or a VIEW) while it was being checked, and a move is only ever taken from where you stand to where you aimed it. Return to your avatar and commit again.'
/** A commit whose cursor or plane changed while it waited: nothing was sent. */
/** Why a WALK step stopped short: it needs HOSAKA, and a walk never pays on its own. */
export const WALK_NEEDS_HOSAKA_MESSAGE = 'WALK stopped: this step crosses a boundary only HOSAKA computes. Switch to HOP to see the offer.'
export const AIM_CHANGED_MESSAGE = 'This move was not sent: the cursor or the plane changed while it was being checked. Commit again to go where the cursor is now.'

/** A HOSAKA whose /limits does not say hop_proof_version 2 makes the old hop proof, which this client cannot sign: no hop is bought from it. */
const NO_V2_CLOUD_HOPS_MESSAGE = 'This HOSAKA still makes hops in the old proof format, which the chain rules no longer accept, so no cloud hop is bought from it. Nothing was charged.'
/** A finished proof with no move waiting for it (a cut or a cancel cleared the target): never signed. */
const NO_TARGET_MESSAGE = 'This proof was not signed: the move it was computed for is no longer lined up. Commit again.'
/** A signed cloud move whose c or C is not the move its job was bought for: never recorded or sent. */
const CLOUD_MOVE_MISMATCH_MESSAGE = 'This cloud move was not recorded or sent: the signed event does not name the move HOSAKA computed it for. The paid result is kept: RESUME signs it for its own move, from where the job started; moving first makes it worthless.'
/** A local hop whose proof failed Level 1 under its own signed id: never recorded or sent. */
const LOCAL_CHECK_FAILED_MESSAGE = 'This hop was not recorded or sent: its proof did not pass the check every reader will make of it'
/** The same for a sidestep this machine computed (lib/sidestepCheck.ts). */
const LOCAL_SIDESTEP_CHECK_FAILED_MESSAGE = 'This sidestep was not recorded or sent: its proof did not pass the check every reader will make of it'
/** A finished proof in the old hop format (no mn, no mp): never signed (hop proof version 2, spec 5.9 to 5.13). */
const OLD_FORMAT_PROOF_MESSAGE = 'This proof is in the old hop format, which the chain rules no longer accept, so it was not signed. Commit again to make the move with the new proof.'
/**
 * The message for a proof whose head moved before it was signed: the work is
 * seeded by the head it started from (spec §5.3), so signed onto any other
 * head every check of it fails.
 */
const HEAD_MOVED_MESSAGE = 'Your chain moved while this proof waited to be signed: another device or client of yours published from your head. A proof is bound to the head it was computed from, so this one cannot be signed onto the new head.'
/** Said when a route step planned before the chain moved is planned again: no proof was computed for it yet, and the move may be this device's own (a kept job signed from the Cloud panel), so it names no other device. */
const ROUTE_MOVED_MESSAGE = 'Your chain moved on while this route waited.'
/** A HOSAKA proof the head moved under before it was signed: worthless, so its record goes. */
const CLOUD_HEAD_MOVED_AT_SIGNING_MESSAGE = 'The chain head moved before this cloud move was signed; the cloud proof was discarded.'


/** Matches cyberspace-core's DEFAULT_MAX_COMPUTE_HEIGHT. */
export const MAX_COMPUTE_HEIGHT = 20

/**
 * Another avatar, followed. Their chain is the focus chain while this is set:
 * the scene anchors on it, the explorer walks it, and the controls stand down
 * because nothing here is yours to move.
 */
/** A place on Earth left marked in the scene. See `pin` on the store. */
export interface EarthPin {
  position: Position
  plane: Plane
  /** The zoom it was dropped at, which clicking it returns you to. */
  scaleExp: number
  /** What to call it: the same "EARTH · 37.8°N 122.4°W" the focus was given. */
  label: string
  /** The label is the place's name (one found by name, a star's), so viewing the pin says it; a clicked or typed point's is not. */
  named?: boolean
}

export interface SpectateState {
  pubkey: string
  npub: string
  /** Raw, so new events from the relay can be merged and the chain rebuilt. */
  events: NostrEvent[]
  actions: ActionEvent[]
  /** created_at of their newest action; null when the relay has none. */
  lastActive: number | null
  /**
   * `partial`: the relays hold this chain with a stretch missing (chains.ts
   * ChainGapError), so it is shown up to the hole, and its head may be later
   * than what is drawn.
   */
  status: 'loading' | 'live' | 'empty' | 'error' | 'partial'
  /** The view you had before spectating, put back when it ends. */
  returnView: Quaternion
  /**
   * Where they were last known to stand when the spectation began (presence,
   * a target, the AVATARS list: lib/spectator.ts knownStand), or null when
   * nowhere was. The scene stands there until their chain says otherwise, and
   * stays there if the chain never comes, instead of their spawn (owner,
   * 2026-11-14: "i saw this avatar moving at block 101 yes when i hit
   * spectate it puts me all the way at his spawn"). Where nothing was, or
   * only something older, their newest action asked alone replaces it as
   * soon as it is heard (setSpectateKnown; owner, 2026-12-12: "I should be
   * able to show his current position immediately from the most recent
   * event in the chain").
   */
  known?: KnownStand | null
  /**
   * `actions` is not the whole chain yet: its newest stretch, growing back from their head as it is read (events.ts
   * newestStretch, lib/spectator.ts), or all of it before the last look at the relays is done. To show, never to rely
   * on: its first row is not their spawn, its length is not their chain's, and a break or a fork further back is not
   * known yet. Unset once the chain is read.
   */
  stretch?: boolean
}

/** Where someone was last seen standing, before their chain is in hand. */
export interface KnownStand {
  position: Position
  plane: Plane
  /** created_at of the action that put them there, when known. */
  lastActive: number | null
}

export type ProofStatus = 'idle' | 'computing' | 'done' | 'infeasible'

export interface ProofState {
  status: ProofStatus
  /** Which primitive the last/current commit used. */
  mode: ProofMode
  /** 0..1 while computing. */
  progress: number
  elapsedMs: number
  proofHash: string | null
  terrainK: number | null
  lca: { x: number; y: number; z: number } | null
  /** Cantor pairings for hops; SHA-256 evaluations for sidesteps. */
  totalOps: number | null
  message: string | null
  /** Where the proof was computed: this machine, or HOSAKA. */
  source: 'local' | 'cloud'
  /** What a cloud proof cost, in msats; null for a local one. */
  costMsats: number | null
  /** A cloud hop's region lookup id (spec 7.2). The region key itself is stored, not shown. */
  lookupId: string | null
}

const IDLE_PROOF: ProofState = {
  status: 'idle',
  mode: 'hop',
  progress: 0,
  elapsedMs: 0,
  proofHash: null,
  terrainK: null,
  lca: null,
  totalOps: null,
  message: null,
  source: 'local',
  costMsats: null,
  lookupId: null,
}

export type PlanStatus = 'funding' | 'running' | 'paused' | 'failed'

/**
 * A commit beyond the ceiling is a route, not one event: hops to the leaf
 * touching the wall, a sidestep of exactly 1 gibson across it, hops on, for
 * every wall between here and the cursor (spec 6.3, lib/movePlan.ts). The
 * route runs one step at a time, each step its own proof and its own
 * signature, and the next step is computed from wherever the last one
 * landed. A declined signature pauses it with the finished proof kept, so
 * RESUME asks for the signature again instead of recomputing.
 */
export interface MovePlan {
  /** Where the route ends: the cursor at commit time. */
  target: Position
  /** What each primitive can reach here and in the cloud; every step was sized to these. */
  ceilings: Ceilings
  /** Counts for the whole route, taken at commit time. */
  summary: PlanSummary
  /** Steps already signed and appended. */
  done: number
  /** The step in progress, or the one the route is paused on. */
  step: PlanStep
  status: PlanStatus
  /** Why the route paused or failed; null while it runs. */
  message: string | null
  /** A finished proof waiting for its signature across a pause. */
  awaiting: ProofResponse | null
  /**
   * Paused before it was paid for, because HOSAKA's cloud hops were paused
   * (hosaka-api hop_pause): RESUME asks for a quote again rather than
   * starting a step nobody has approved a price for.
   */
  requote?: boolean
  startedAt: number
  /** A WALK step's route (commitToward): a head that moves under it stops the walk instead of computing the step again (headMovedUnder). */
  walk?: true
  /**
   * The plane the route lands in, taken at commit time (hopPlane): from your own VIEW, the plane the view showed, which
   * may be the other one. Every step's proof, HOSAKA's quote and submit, and the signing read it, never the lined-up
   * `plane`, which changes only when a step lands (review of #1163). Absent on a route from before it: `plane`.
   */
  plane?: Plane
  /** Started from your own VIEW (HOP HERE): P in that VIEW waits for it, as at your head (togglePlane). */
  view?: true
  /**
   * Each cloud step's price as approved (approvalKey), in msats: its submit carries it as max_cost_msats and its job may
   * ask no more (startCloudStep). A step without one asks for a yes on a fresh quote first.
   */
  approved?: Record<string, number>
}

export interface ChainStats {
  /** Completed hops. The chain is contiguous by construction. */
  hops: number
  /** Completed Merkle sidesteps. */
  sidesteps: number
  /** Cumulative Cantor pairings across all completed hops. */
  totalOps: number
  /** Cumulative SHA-256 evaluations across all completed sidesteps. */
  totalHashes: number
  /** Cumulative proof compute time. */
  totalMs: number
  /** Completed hyperjumps (DECK-0001 rides), from the chain's own events. */
  hyperjumps: number
  /** Blocks those rides passed, summed; the ride proof's unit of work. */
  blocksRidden: number
}

const EMPTY_STATS: ChainStats = { hops: 0, sidesteps: 0, totalOps: 0, totalHashes: 0, totalMs: 0, hyperjumps: 0, blocksRidden: 0 }

/**
 * Respawns are a fact about the identity, not the chain: each one starts a
 * new chain and the old events leave the store, so the count lives beside
 * the identity in storage rather than in the chain's stats.
 */
const RESPAWNS_KEY = 'onosendai:respawns'

function respawnTable(): Record<string, number> {
  try {
    const raw = localStorage.getItem(RESPAWNS_KEY)
    const parsed = raw ? (JSON.parse(raw) as unknown) : null
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, number>) : {}
  } catch {
    return {}
  }
}

export function loadRespawns(pubkey: string): number {
  const v = respawnTable()[pubkey]
  return typeof v === 'number' && Number.isFinite(v) ? v : 0
}

/** Set `pubkey`'s respawn count (the player record: this device's own and the others' added up). */
export function setRespawns(pubkey: string, n: number): void {
  const table = respawnTable()
  if (table[pubkey] === n) return
  table[pubkey] = n
  try { localStorage.setItem(RESPAWNS_KEY, JSON.stringify(table)) } catch { /* storage unavailable */ }
  if (useCyberspace.getState().identity.pubkey === pubkey) useCyberspace.setState({ respawns: n })
}

export function addRespawn(pubkey: string): number {
  const table = respawnTable()
  const next = loadRespawns(pubkey) + 1
  table[pubkey] = next
  try { localStorage.setItem(RESPAWNS_KEY, JSON.stringify(table)) } catch { /* storage unavailable: the number is still in memory */ }
  return next
}

/**
 * The cloud flow's stations. `quoting` covers every exchange before there is
 * a job (the public quote, then the signed submit); `confirm` waits for PAY;
 * the payment stages mirror the persisted job's stage; `verifying` is this
 * client checking the result before it signs. `error` keeps its message until
 * X or the next commit.
 */
export type CloudStatus = 'idle' | 'checking' | 'quoting' | 'confirm' | 'funding' | 'awaiting_payment' | 'paid' | 'computing' | 'verifying' | 'error'

/** HOSAKA's price for the lined-up move, waiting for PAY or already approved. */
export interface CloudQuote {
  action: HosakaAction
  /** Where the paid move lands: the cursor for a hop, past the wall for a sidestep. */
  to: Position
  costMsats: number
  tier: string | null
  /** The whole route's wait: the steps' seconds added up when the server gives them. */
  estTime: string | null
  estSeconds: number | null
  maxHeight: number
  K: number
  /** A whole route's quote: the sum over its cloud steps, paid with one deposit. */
  route?: { steps: number; cloudSteps: number }
  /**
   * Work HOSAKA already holds, summed over the route's cloud steps: how many
   * axis trees it does not have to build, and what that takes off this price
   * and this wait. Absent when there is none, or when HOSAKA does not say.
   */
  reuse?: { axes: number; savedMsats: number; savedSeconds: number }
  /** Asked again because HOSAKA's price went above the one approved: a yes is always asked for, whatever the budget. */
  repriced?: true
}

export interface CloudState {
  status: CloudStatus
  quote: CloudQuote | null
  invoice: CloudInvoice | null
  /** The invoice modal is up. A tap outside folds it; the Cloud panel reopens it. */
  invoiceOpen: boolean
  /** The pending job record, as persisted; kept after a cancel once it is paid. */
  job: PendingCloudJob | null
  /** HOSAKA's own progress estimate while computing, 0..1; null when it has none. */
  progress: number | null
  message: string | null
  /** GET /limits, fetched once per API URL; null until it answers, which means no cloud route. */
  limits: HosakaLimits | null
  /** GET /provider, fetched with the limits; null on a provider that does not serve it, when the built-in HOSAKA presentation stands in. */
  provider: HosakaProvider | null
  /** Date.now() when this flow began, for the elapsed line. */
  startedAt: number | null
  /** The last cloud proof that landed, for the panel. */
  last: { jobId: string; action: HosakaAction; costMsats: number; lookupId: string | null; at: number } | null
  /** CHECK PAYMENT was pressed and the node has not answered yet. */
  /** HOSAKA's prepaid balance for this identity as last reported, from a
   * balance check or from any response that carried one; null until known. */
  balance: KnownBalance | null
  balanceChecking: boolean
  balanceError: string | null
  checking: boolean
  /** The node's last word on the invoice, so a check shows something even when nothing changed. */
  lastCheck: { at: number; status: string } | null
  /** A route deposit paid while the tab was away and claimed at startup:
   * the sats now on the balance, announced once, then dismissed. */
  credited: { msats: number; at: number } | null
  /**
   * Why the last ride bought from HOSAKA did not land, for the Hyperspace
   * panel, where the ride was asked for (arkinox, 2026-10-11). Cleared when
   * the next one starts or lands.
   */
  rideError: string | null
}

const IDLE_CLOUD: CloudState = {
  status: 'idle',
  quote: null,
  invoice: null,
  invoiceOpen: false,
  job: null,
  progress: null,
  message: null,
  limits: null,
  provider: null,
  startedAt: null,
  last: null,
  checking: false,
  lastCheck: null,
  balance: null,
  balanceChecking: false,
  balanceError: null,
  credited: null,
  rideError: null,
}

/**
 * Where an event is on its way to the relay. `queued` is the resting state in
 * Local mode: nothing is wrong, nothing has been sent.
 */
export type PublishStatus = 'queued' | 'sending' | 'ok' | 'failed'

/**
 * A pubkey you are pointing at. Its position is its chain head on the relay,
 * or its spawn coordinate until the chain arrives or when there is none.
 */
export interface TrackedTarget {
  pubkey: string
  npub: string
  /** A petname, when it came from a contact list. */
  name: string | null
  position: Position
  plane: Plane
  lastActive: number | null
  /** `partial`: placed from their chain up to a stretch the relays are missing, which may not be their head. */
  status: 'resolving' | 'live' | 'spawn' | 'error' | 'partial'
}

/** Hyperspace transit (DECK-0001 v3): the identity has boarded and not yet arrived. */
export interface TransitState {
  stage: 'boarded'
  enterEventId: string
  enterCoordHex: string
}

/** A finished ride, as the worker pool hands it back (§5.4 and §5.5). */
export interface CompletedRide {
  /** The chain head the ride was computed against: the seed of every leaf,
   * so it must be the `previous` the event is published under. */
  previousId: string
  toCoordHex: string
  fromHeight: number
  toHeight: number
  /** The station set bound declared in the event (as_of tag). */
  asOf?: number
  rootHex: string
  mp: string
  /** The re-roll nonce (§5.5), the `mn` tag. */
  mnHex: string
}

/**
 * A ride to buy from HOSAKA (arkinox, 2026-10-11): everything the hyperjump
 * needs except the proof, planned exactly as a local ride is (the Hyperspace
 * panel's prepareRide), plus HOSAKA's own estimate of the wait.
 */
export interface CloudRideAsk {
  previousId: string
  fromHeight: number
  toHeight: number
  asOf?: number
  toCoordHex: string
  /** HOSAKA's quoted seconds; how patiently the job is polled. */
  estSeconds: number | null
  /** The price on the button that was pressed, in msats: the most HOSAKA may charge for this ride. */
  approvedMsats: number
  /** HOSAKA asked more than approvedMsats, and nothing was paid at it: its price now (null when it named none), for the button. */
  onRepriced?: (costMsats: number | null) => void
  /** CANCEL was pressed before anything was sent: nothing is bought. */
  cancelled?: () => boolean
}

/** What the camera is looking at, when it is not looking at your own head. */
export interface CyberFocus {
  position: Position
  plane: Plane
  label: string
  /** The cursor came along (VIEW): the pad drives it here. */
  drive?: boolean
  /**
   * The place the label names, when the label is a name (a starred place, a
   * person, a place on Earth found by name) and not words made from its
   * coordinate. A free view's VIEWING chip shows the name while the cursor
   * is on this place in this plane, and says A COORD otherwise (arkinox,
   * 2026-11-03; FocusBar.tsx). Set only by focusOn: `position` and `plane`
   * above move with the view (a re-anchor, a change of plane), this does not.
   */
  named?: NamedPlace
  /**
   * A hidden item (a shard, a message) is what is being looked at: the camera
   * frames it where it is drawn, its true place (itemCentre), rather than by
   * the stop markers' policy.
   */
  item?: boolean
  /**
   * This look is the standard VIEW (arkinox, 2026-11-11: one VIEW mode):
   * full VIEW controls, the Region button, RECALL home. Set by `viewAt` and
   * the pad's VIEW; never by BUILD. `viewing` reads this, not the label, so
   * a view keeps saying what it looks at (EARTH, a block, a place).
   */
  view?: boolean
  /**
   * Framed as a plain look frames the thing (a marker's true point; with
   * `item`, the item's) while the cursor is still on it (`named`), so the
   * thing sits at screen centre, not up to half a cell off at its cell's.
   */
  fit?: boolean
}

/** How `viewAt` frames and names a view. */
export interface ViewHow {
  /** The label names the place (CyberFocus.named); default true. A NamedPlace names it on other terms (a /C/ prefix: both planes). */
  named?: boolean | NamedPlace
  item?: boolean
  fit?: boolean
}

/**
 * Where a focus's name applies (CyberFocus.named). `plane` null: in both
 * planes, as a /C/ prefix's name is, since a prefix never reaches the plane
 * bit (CYBERSPACE_V2.md §2.5; store/useCoordRoute.ts).
 */
export interface NamedPlace { position: Position; plane: Plane | null }

export interface CyberspaceState {
  identity: { pubkey: string; npub: string }
  position: Position
  /** Where the next hop would land. Free to noodle; costs nothing until committed. */
  cursor: Position
  /** Destination of the in-flight proof; null when nothing is computing. */
  pendingTarget: Position | null
  /**
   * The plane of `pendingTarget`, set with it wherever it is set: the plane the proof is made for and the hop is
   * signed in. A hop aimed from a VIEW of the other plane carries that plane here, and the lined-up `plane` follows
   * only when it lands, so a refused, declined or set-aside move leaves `plane` as it was (review of #1163).
   */
  pendingPlane: Plane | null
  /** The route a commit beyond the ceiling is executing; null otherwise. */
  plan: MovePlan | null
  /**
   * What the last fold from elsewhere did to this chain.
   *
   * One identity has one chain, however many devices are signed in. When two
   * of them act from the same head the chain forks, and every reader, this
   * device included, resolves it the same way: follow the oldest child at the
   * branch, breaking a tie on the smaller event id (events.ts buildChain).
   * So one branch wins for everybody and the other one's actions are simply
   * not in the chain any more. That used to happen in silence, and a silent
   * loss of work you paid HOSAKA for is the worst way to learn about it.
   *
   * `adopted` is how many actions came from another device, which explains an
   * avatar that moved on its own. `dropped` is how many of this device's
   * actions the fold left out of the chain.
   *
   * `replaced` gets its own words, because the generic count hides what
   * happened (arkinox, 2026-10-01): the adopted chain begins with a newer
   * spawn, so this device's whole chain was superseded (§3.2: a respawn on
   * another device, or another device answering the held-chain prompt with
   * "Keep the local chain"). A fork is never reported here: a fork ends the
   * whole chain (spec §8.7.3 rule 4, arkinox 2026-10-08), so both branches
   * are kept and the broken-chain notice says so.
   */
  forkNotice: { adopted: number; dropped: number; replaced: boolean; at: number } | null
  /**
   * Whether this identity already has a chain on the relays, as last asked
   * (lib/chainHold.ts, lib/selfSync.ts): `checking`, `found`, `none`, or
   * `unknown` with the cause. Per identity: reset to `checking` on every
   * switch and asked again on every load and whenever the connection comes
   * back while the answer is `unknown`.
   */
  selfCheck: SelfCheck
  /**
   * The self-check of this page for `pubkey`, as the HUD shows it and a move
   * waits on it (lib/selfSync.ts): `checking` while it is out (CHECKING YOUR
   * CHAIN, and a move waits for it before its own look: confirmHead),
   * `done` once the relays answered, `unreachable` when they could not
   * (moves are still asked for at each signature, and refused while no
   * relay answers). Null before selfSync has asked anything.
   */
  chainSync: { pubkey: string; status: 'checking' | 'done' | 'unreachable' } | null
  /**
   * Catching up with your other device (lib/selfSync.ts): the relays hold a
   * stretch of your chain newer than the one here, and it is being fetched
   * a page at a time, kept as it comes (lib/ownBacklog.ts), and adopted in
   * one go once it is whole. `got` of `total` (null when the canonical
   * relay could not count them) is the chip's CATCHING UP; `stuck` is
   * retries that brought nothing (CHAIN NOT CHECKED); `headId` the newest
   * move from the other device, already shown (showCatchUpHead). No move is
   * signed while it is set (whyNoMove, confirmHead): the owner's ruling of
   * 2026-11-27, "show the position at once, keep signing until it's caught up".
   */
  chainCatchUp: ChainCatchUp | null
  /**
   * This device's saved chain on its way into the tab (owner, 2026-11-30: "when
   * I reload, there is no chain chip for almost a minute and it doesn't
   * indicate what is happening"). `reading` while its rows are read, with
   * `total` once the head record has said how many there are; `checking`
   * while they are checked (startRowsCheck), with the chain in hand. Null once
   * the check is done, and for an identity whose chain is not in rows.
   */
  chainLoad: ChainLoad | null
  /**
   * The chain is HELD: it was started by a first move the relays could not
   * vouch for, so it stays on this device whatever LIVE says (arkinox,
   * 2026-10-01). Lifted silently when the relays answer that there is no
   * other chain; turned into `chainConflict` when they answer with one.
   * Persisted with the chain. Bags and messages are not affected.
   */
  held: boolean
  /**
   * A choice between two versions of this identity's chain, waiting for the
   * person. `held`: a held chain met a chain on the relays
   * (resolveHeldConflict). `branch`: this device's unpublished moves fork
   * against moves another device already published (resolveBranchConflict,
   * lib/branchConflict.ts). Nothing is chosen automatically; while either is
   * pending no move is taken, nothing is published and nothing is adopted.
   */
  chainConflict: HeldConflict | BranchConflict | null
  /** Bumped by a deliberate "publish now" that is not an action (lib/release.ts `release`). */
  publishRequest: number
  /** The self-check's answer for `pubkey`; ignored when the identity has moved on. */
  applySelfCheck: (pubkey: string, verdict: CheckVerdict | { status: 'checking' }) => void
  /**
   * Answer the held-chain prompt. `relay` deletes the local held chain and
   * places you at the relay chain's head; `local` lifts the hold so the local
   * chain publishes (now, while LIVE) and, its spawn being newer, supersedes
   * the relay chain for every reader. Region keys stay held either way.
   */
  resolveHeldConflict: (choice: 'relay' | 'local') => void
  /**
   * Answer the diverged-branch prompt. `relay` discards this device's
   * unpublished moves after the fork and takes the relays' version. `mine`
   * is refused: publishing them would fork the chain on the relays, and a
   * fork ends the whole chain (spec §8.7.3 rule 4, arkinox 2026-10-08).
   */
  resolveBranchConflict: (choice: 'relay' | 'mine') => void
  /** Sats spent on HOSAKA for the current chain, in msats. Kept on this device only, never published. */
  spentMsats: number
  /** How many times this identity has respawned; each one began a new chain. */
  respawns: number
  /**
   * The plane the next commit lands in. Part of the lined-up action, like the
   * cursor: toggling it costs nothing until committed, and a commit with the
   * cursor parked but the plane flipped is a valid hop in its own right.
   */
  plane: Plane
  /** The plane the chain head is actually in. */
  headPlane: Plane
  scaleExp: number
  /**
   * The build STEP: how far each move steps the build cursor while a deploy is
   * lined up, and the cell the placement snaps to, as an exponent finer than
   * the zoom (arkinox, 2026-10-08). Null is the zoom itself, which is where
   * every deploy starts, so nothing changes until STEP is touched. Read it
   * through moveStepOf (lib/buildCursor.ts), which keeps it at or under the
   * zoom, so zoomed in past it a move steps the zoom, and zoomed back out the
   * STEP again (no zoom moves the placement: `buildExact`). Cleared when the
   * deploy ends (useShards) and when BUILD mode does (useBuilder).
   */
  buildStep: number | null
  /**
   * Where lowering STEP last re-centered the build cursor (`at`), and where
   * you had put it before that (`from`): store/buildStep.ts. While the cursor
   * still sits at `at`, nothing but STEP has moved it, so it counts as being
   * at `from` (lib/buildCursor.ts placedCursor), and it goes back there when
   * STEP returns to following the zoom. Null while STEP has not re-centered.
   */
  buildSettle: { at: Position; from: Position } | null
  /**
   * A zoom never moves a lined-up placement (arkinox, 2026-11-11). The first
   * zoom while one is lined up in BUILD mode puts the build cursor on the
   * placement itself (useBuilder), and from then on the placement is the
   * cursor's own gibson (lib/buildCursor.ts buildStepOf), so each move steps
   * it exactly one cell of the zoom, or one STEP, and no zoom changes it.
   * Cleared with the deploy and with BUILD mode, as the STEP is.
   */
  buildExact: boolean
  /**
   * Placing in MAIN (store/mainPlace.ts; owner, 2026-12-05: "view mode is for VIEWING"): the gibson MAIN's crosshair
   * points at, standing in for the build cursor while the cards are up there. In MAIN the cursor is the walker, which
   * the camera follows, so a placement cannot move it: everything that reads the build cursor reads this first
   * (lib/buildCursor.ts buildAt). Null whenever nothing is being placed from MAIN.
   */
  placeAim: Position | null
  /** Current view quaternion (camera snaps instantly to this). */
  view: Quaternion
  viewHistory: Quaternion[]
  proof: ProofState
  /**
   * The chain, as signed events, spawn first. This is what gets published and
   * what everything else here is derived from.
   */
  events: NostrEvent[]
  /** Id of the spawn event: the `genesis` every hop names. */
  genesisId: string
  /** Id of the chain head: what the next proof's temporal work binds to. */
  prevEventId: string
  /** Per event id. Only `ok` survives a reload; the rest is in flight. */
  published: Record<string, PublishStatus>
  /** The relay's last refusal, for the panel. */
  publishError: string | null
  /**
   * How many published actions the canonical relay has not taken after
   * CANONICAL_LATE_MS, while another relay has (lib/publisher.ts keeps
   * asking it). Zero almost always; the status strip says so when it is not.
   */
  canonicalLate: number
  /** Live publishes the chain as it grows; Local keeps it here. */
  live: boolean
  chain: ChainStats
  /** History of all committed positions for rendering the path trail. */
  positionHistory: Position[]
  /**
   * Which action of the chain the scene is anchored on, or null for the head.
   * Exploring history moves the anchor, not the avatar: nothing about the
   * chain changes, only where you are looking from.
   */
  exploreIndex: number | null
  spectate: SpectateState | null
  /**
   * A fixed coordinate the scene is looking at, with nothing to walk: used to
   * fly to a deployed shard. Like spectating, it is read-only, since the point
   * is somewhere you are not. Exclusive with spectating in practice, because
   * the panel it is reached from is hidden while spectating.
   */
  focus: CyberFocus | null
  /**
   * The pin: the place on Earth you asked to look at, left standing in the
   * scene so the focal point is visible rather than implied.
   *
   * Deliberately NOT derived from `focus`, because it has to outlive a focus
   * change: clicking a landfall moves the focus to that block and the pin
   * stays where it was, which is what makes it possible to look around and
   * come back. Dropped by a click on the globe and by a View panel VIEW
   * that resolves to a point on Earth; cleared by RETURN (clearFocus) and by
   * REMOVE PIN. One at a time, so a second drop replaces the first.
   */
  pin: EarthPin | null
  /** Drop the pin at a place on Earth. `scaleExp` defaults to the zoom you are at. */
  dropPin: (position: Position, label: string, scaleExp?: number, named?: boolean) => void
  /** Take the pin away. */
  clearPin: () => void
  /** Look at the pin again, at the zoom it was dropped at. */
  viewPin: () => void
  /** The zoom before the standing focus began, restored by clearFocus. */
  focusReturnScale: number | null
  /**
   * The zoom you were at when a far look began, or null when none is up (owner, 2026-12-11: "recall from a far look
   * like earth brings you home at the zoom you had before the look, the way X does"). A far look is a look that changed
   * the zoom itself: focusOn given a `scaleExp` other than the zoom you were at (EARTH, CYBERSPACE, a block or a station
   * from a list or a number, a starred place, VIEW AT or a /C/ link that names a zoom, an item framed at another zoom).
   * A look that keeps the zoom starts none and ends none: one naming no zoom (a SCANNED PLACE, a globe tap, a target's
   * VIEW) or naming the zoom you are at (a block tapped in the scene, selectStopInScene; an item at 2^0 when you are at
   * 2^0). Nor does a zoom by hand. RECALL then comes home at this zoom (store/padMode.ts viewToAvatar), which is
   * focusReturnScale, the one X goes back to, unless you zoomed by hand in VIEW before the far look: then the hand zoom.
   * Else RECALL keeps the zoom you are at. Cleared when the focus ends (clearFocus) and when RECALL comes home.
   */
  farLook: number | null
  /** Pubkeys being pointed at, keyed by pubkey. Persisted. */
  targets: Record<string, TrackedTarget>
  /**
   * The scene's render origin, materialised: the position of the action being
   * looked at. Equal to `position` at the head. Every origin-relative thing in
   * the scene reads this rather than `position`, which is what lets the same
   * scene show you your own past and, later, someone else's present.
   */
  anchor: Position
  anchorPlane: Plane

  moveCursor: (dir: AxisDirection) => void
  /**
   * Set the build STEP; at or above the zoom it goes back to following the
   * zoom (null), which also undoes STEP's re-centering if nothing has moved
   * the cursor since.
   */
  setBuildStep: (step: number | null) => void
  setCursorAtCell: (row: number, col: number) => void
  commit: () => Promise<void>
  /**
   * The /demo tour's SPAWN (arkinox, 2026-10-15): sign this identity's spawn
   * where it stands, before any move, through the same self-check a first
   * move waits on. Only for an identity with no chain; true when the spawn
   * was signed. The tour offers it only for a key it generated itself, and
   * nothing else calls it: no login, switch or page load signs a spawn.
   */
  signSpawn: () => Promise<boolean>
  /**
   * WALK's commit (store/useWalk.ts): one step to `target` from where you
   * stand, aimed at `target` rather than at the cursor, which in WALK is
   * already out ahead at the last queued step. `stillAimed` replaces the
   * cursor check: the walk is still on and this is still its next step. A
   * step that needs HOSAKA is refused rather than quoted, since nothing in a
   * walk ever pays on its own, and a step past the ceiling runs as a route
   * to `target` whatever the move mode is.
   */
  walkTo: (target: Position, stillAimed: () => boolean) => Promise<void>
  /**
   * A PORTAL's hop (store/usePortals.ts; DECK-0003 §3.6): the cursor to
   * `target` in `plane`, and COMMIT, the whole route whatever the move mode,
   * as AUTOMATIC runs it. Every check, proof, signature and HOSAKA quote is
   * COMMIT's own: a portal saves the aiming, never the work. Only at your
   * head, outside WALK (usePortals leaves WALK first).
   */
  hopTo: (target: Position, plane: Plane) => Promise<void>
  /**
   * WALK's next queued step down the lanes (see `lanes`): proved ahead,
   * signed alongside the steps before it, landed in order. 'taken', 'full'
   * (ask again when one lands) or 'serial' (it goes by walkTo once the lanes
   * are empty).
   */
  walkLane: (target: Position) => 'taken' | 'full' | 'serial'
  /**
   * Whether WALK makes the one-gibson step from `from` to `to` itself: false at a grid line this machine cannot cross
   * (above its sidestep ceiling, or one only HOSAKA computes), where a WALK step stops the walk (commit, below). Asked
   * before the step is taken by a ship (store/useShip.ts), which holds there as at a wall instead.
   */
  walkCrosses: (from: Position, to: Position) => boolean
  /**
   * WALK is on (store/useWalk.ts owns the queue). The cursor is the walk's
   * predicted head then, so nothing else may move it: the pad and the keys
   * go through the walk, and a tap on a cell does nothing.
   */
  walking: boolean
  /**
   * Where you stood when you left WALK, while what the walk owed still lands
   * behind the switch (store/useWalk.ts THE DRAIN), else null. Your own
   * screen goes on showing you there, as a walk in progress does (ownStand):
   * the avatar, the scene's anchor at your head, the cursor left on you, and
   * what follows where you walk. Your chain head, `position`, catches up when
   * the drain lands, onto this very place, so nothing visibly moves.
   */
  standing: Position | null
  /**
   * While a move of THE DRAIN (store/useWalk.ts) is proved, signed and landed
   * behind a mode switch: the proof the HUD and the pad show meanwhile (the
   * one from before it), else null. The drain's own proof, its words and its
   * STOP never reach the screen (shownProof): a mode switch leaves nothing
   * under way to look at, dim or cancel.
   */
  quietProof: ProofState | null
  /** The route the HUD and the pad show while a move of THE DRAIN runs (quietProof set): the one from before it (shownPlan). */
  quietPlan: MovePlan | null
  /** Whether COMMIT runs one step of the route or all of them in order. */
  moveMode: MoveMode
  setMoveMode: (mode: MoveMode) => void
  /** Whether the regions you hold keys to are drawn in the scene. */
  showSecrets: boolean
  setShowSecrets: (show: boolean) => void
  cancel: () => void
  /** Continue a paused route: ask for the pending signature again, or restart the step. */
  resumePlan: () => void
  /** Abandon a route. Steps already signed stay on the chain; the avatar stays where they left it. */
  cancelPlan: () => void
  /** Sign and append a finished proof (the second half of applyProofMessage). */
  finishProof: (msg: ProofResponse) => Promise<void>
  adjustScale: (delta: number) => void
  rotate: (dir: RotateDirection) => void
  popView: () => void
  resetView: () => void
  canonicalView: () => void
  /** `quiet`: a held switch says nothing (a key's repeat). */
  togglePlane: (opts?: { quiet?: boolean }) => void
  /** Line up a plane for the next commit; the scene switches to it at once. */
  setPlane: (plane: Plane) => void
  applyProofMessage: (msg: ProofResponse) => void
  /** `forNow`: the tour or the swarm test switches to LOCAL, and will switch back; no other window follows. */
  setLive: (live: boolean, forNow?: boolean) => void
  /**
   * A deliberate request to publish the waiting chain now, while LIVE: the
   * same release the held-chain answer gives (release.ts `release`,
   * `publishRequest`), so the publisher drains as for a new action, with its
   * relay look first. A held chain or a pending choice still stops it
   * (maySend), and shows as it always does. Nothing while LOCAL. Used by the
   * /demo tour's GO LIVE (arkinox, 2026-10-15).
   */
  publishNow: () => void
  /** Put the fork notice away once it has been read. */
  clearForkNotice: () => void
  setPublishStatus: (id: string, status: PublishStatus, reason?: string) => void
  /** Several at once, in one store update and one save. */
  setPublishStatuses: (updates: ReadonlyArray<readonly [string, PublishStatus]>) => void
  /**
   * §3.2: a new spawn event, which by being newer retires every prior action.
   * The avatar is back at its pubkey with nothing behind it. Cannot be undone,
   * because the old chain's events still exist on relays but no longer lead
   * anywhere.
   */
  /**
   * Rejects when the signature is refused, or when the identity changed
   * while it was asked for. `forPubkey`: the identity it was asked for, when
   * the asking began before this call (respawnFromBrokenChain); else the one
   * signed in now.
   */
  respawn: (forPubkey?: string) => Promise<void>
  /**
   * Respawn from a broken chain (arkinox, 2026-10-07, Q3): first the last
   * valid position goes into the View panel's RECENT as "End of Chain"
   * and the first eight hex of the last valid event's id (the invalid
   * spawn's, when no event is valid, Q7), so the place the old chain froze
   * at is one tap away; then an ordinary respawn.
   */
  respawnFromBrokenChain: (forPubkey?: string) => Promise<void>
  /** Anchor the scene on action `index` of the chain; null or past the end is the head. */
  explore: (index: number | null) => void
  /** Step the explored index; clamps at both ends. */
  exploreStep: (delta: number) => void
  /**
   * Start following a pubkey: anchors where they were last `known` to stand,
   * else on their spawn coordinate, until their chain arrives. With
   * `keepView` and a driven view standing (BUILD mode, store/useBuilder.ts),
   * the view stays and is aimed at them instead: the build cursor goes
   * there, then to their head when the chain arrives, and the pad keeps
   * driving it.
   */
  beginSpectate: (pubkey: string, keepView?: boolean, known?: KnownStand | null) => void
  /**
   * The spectated chain, fetched or updated. Keeps the explored index when
   * it still fits. `loading`: a chain already in hand while the relays are
   * still being asked (lib/spectator.ts), so FETCHING CHAIN stays up.
   */
  setSpectateChain: (pubkey: string, events: NostrEvent[], status?: 'loading' | 'live' | 'empty' | 'error' | 'partial') => void
  /** The newest stretch of their chain, `actions`, while the rest is read (SpectateState `stretch`); none takes away what is on show. */
  setSpectateStretch: (pubkey: string, events: NostrEvent[], actions: ActionEvent[]) => void
  /**
   * Where the spectated avatar stands by their newest action, heard before
   * their chain (lib/spectator.ts): the scene goes there at once, unless
   * their chain is already in hand, what was known is as new, or you moved
   * the view off where the spectation began.
   */
  setSpectateKnown: (pubkey: string, known: KnownStand) => void
  /** Back to your own head; with a driven view standing (BUILD mode), the view stays where it is. */
  endSpectate: () => void
  /**
   * Aim the driven view (the free view, and BUILD mode's build cursor) at a
   * place, in its plane, keeping a spectation: the cursor goes there and the
   * view follows it as it follows the pad, re-anchoring only when the place
   * is out of the field's reach. Nothing else changes: not your head, your
   * chain, or the plane lined up at it. Does nothing without a driven view.
   */
  aimView: (position: Position, plane: Plane) => void
  /**
   * Re-anchor a driven view on `position` when it has left the field's reach,
   * as a cursor move there would (rideView), with the cursor staying where it
   * is: VIEW's fly carries the camera on ahead of the cursor (scene/ViewFly.ts).
   */
  reanchorView: (position: Position) => void
  /**
   * Turn what is on screen into a driven view: a spectated avatar or an
   * action of history becomes a free view at that place, the spectation kept
   * and history left. BUILD mode entered from there starts its build cursor
   * on what you were looking at.
   */
  driveHere: (label: string, view?: boolean) => void
  /**
   * VIEW from the pad (arkinox, 2026-10-10): a free view from your own head,
   * so the pad moves the cursor to look around without planning a hop. The
   * commit row keeps RECALL, which ends it; VIEW again ends it too. From a
   * spectation or your history it is VIEW HERE: that spot becomes the view,
   * the spectation ends and RECALL goes home (arkinox, 2026-11-11).
   */
  viewHere: () => void
  /** Whether the standard VIEW is up (CyberFocus.view), whatever began it. BUILD's view is not one. */
  viewing: () => boolean
  /**
   * The one way to VIEW a thing (arkinox, 2026-11-11): the standard VIEW, the
   * cursor on `position`, every VIEW control, RECALL home. `scaleExp` is the
   * zoom that fits the thing; left out, the zoom stays.
   */
  viewAt: (position: Position, plane: Plane, label: string, scaleExp?: number, how?: ViewHow) => void
  /** Look at a fixed coordinate (a deployed shard), optionally jumping the scale. */
  /**
   * Look at a place. With `drive` the cursor comes along: the free view,
   * driven from the pad. `named`: the label is the place's name, true for
   * this place, or the place a name was given for (CyberFocus.named, as a
   * hyperspace view hands a focus back).
   */
  focusOn: (position: Position, plane: Plane, label: string, scaleExp?: number, drive?: boolean, named?: boolean | NamedPlace, extra?: Pick<CyberFocus, 'view' | 'item' | 'fit'>) => void
  /** Look at a hidden item: focusOn, framed on the item where it is drawn. */
  focusItem: (position: Position, plane: Plane, label: string, scaleExp?: number) => void
  /**
   * Stop looking; the scene returns to your avatar. With `keepScale` the zoom
   * stays where it is instead of going back to the one the look began at:
   * leaving build mode on your avatar ends its view this way, so nothing
   * changes on screen (useBuilder `exit`). With `keepCursor` a cursor that
   * went out with the view stays where it is, at your own head, as a switch
   * of mode into HOP leaves it (store/padMode.ts toHop; owner, 2026-11-24:
   * "when I switch to hop mode, the cursor is recalled, but that isn't
   * helpful"). RETURN, RECALL and X still bring it home.
   */
  clearFocus: (keepScale?: boolean, keepCursor?: boolean) => void
  /** Hyperspace transit: non-null from boarding until arrival (DECK-0001 v3). */
  transit: TransitState | null
  /**
   * §3: sign and queue an enter-hyperspace event from the current position.
   * An identity never placed signs its spawn first: BOARD is a deliberate
   * first act, as a first move is. Resolves null when it boarded (or the
   * press belongs to a chain that is gone), and otherwise the words saying
   * why it did not, so the press that asked is never left without an answer.
   */
  boardHyperspace: () => Promise<string | null>
  /**
   * DECK-0002 §2: enter `game` from where you stand. The head is confirmed,
   * then enter-virtual (spec §8.11.1) is signed and queued: `c` and `C` the
   * chain head's own `C`, the game's region and its pubkey. Never inside a
   * bracket (brackets do not nest), never on a broken chain, never before the
   * first move. Resolves to the entry, or to the words it was refused with.
   */
  enterGame: (game: GameDef) => Promise<GameSigned>
  /**
   * DECK-0002 §4: sign a game action inside the bracket `entryId` of `game`,
   * which must be the one open at the head, built from the chain's links by
   * `build`. Never on a broken chain.
   */
  signGameAction: (game: Pick<GameDef, 'pubkey'>, entryId: string, build: (links: Links) => EventTemplate) => Promise<GameSigned>
  /**
   * DECK-0002 §7: sign exit-virtual closing the bracket open at the head:
   * its entry named, `C` the entry's `c` (spec §8.11.3). With `entryId`, only
   * that bracket. `gameHex`, where you were inside the game, goes in the
   * exit's free `c`.
   */
  exitGame: (entryId?: string, gameHex?: string) => Promise<GameSigned>
  /**
   * §5: sign and queue the hyperjump for a computed ride, arriving at the stop. True once it is on your chain. `still`
   * false (the ride was cancelled, or given up) signs and lands nothing.
   */
  completeRide: (ride: CompletedRide, still?: () => boolean) => Promise<boolean>
  /**
   * Confirm this device holds the live head now (confirmHead), for an action
   * that will take long to prepare before it is signed, such as a ride's
   * proof: refused before the work, not after it. Resolves to the words to
   * refuse with, null when confirmed, or STALE_CONFIRMATION when a respawn or
   * an identity switch landed meanwhile (nothing to say then).
   */
  confirmHeadNow: () => Promise<string | null | typeof STALE_CONFIRMATION>
  /** Forget the boarding locally; the next hop cancels it on the wire (§3.3). */
  cancelTransit: () => void
  addTarget: (pubkey: string, name?: string | null) => void
  removeTarget: (pubkey: string) => void
  toggleTarget: (pubkey: string, name?: string | null) => void
  /** A target's chain, fetched or updated: its head becomes the position. */
  setTargetChain: (pubkey: string, events: NostrEvent[], status?: 'error' | 'partial') => void
  /** Fold relay events for THIS identity into the live chain, adopting a newer
   * one from another machine. The self-sync loop and login both feed this. */
  adoptChain: (events: NostrEvent[]) => void
  /**
   * Show you at once where another device of yours has got to: `ev`, its
   * newest move, of this chain (the same spawn), signature checked, newer
   * than the head here. Only the view moves (position, and the eye if you
   * were at your head); the chain in hand, its head and every move signed
   * from it stay as they are until the stretch before `ev` is adopted.
   * Nothing saved takes it: the chain's save is its events, and the screens
   * that read the position (the build bar, a chest's key note, the region
   * picker, the presence sector) sign nothing from it. False when it was
   * not shown.
   */
  showCatchUpHead: (ev: NostrEvent) => boolean
  /** Set or end the catch-up the HUD shows (chainCatchUp). Ending it puts the view back on the chain in hand if a head shown early never arrived in it. */
  setChainCatchUp: (next: ChainCatchUp | null) => void
  /** The tracked targets as things the HUD can point at. */
  targetList: () => CyberTarget[]
  /** Sign a template with this identity's active signer. Async because an
   * extension or a bunker is genuinely remote. The only door to it outside this module. */
  /** Sign as the current identity. `patienceMs` is how long to wait for a remote signer before asking again over fresh sockets; a human-in-the-loop signature (an avatar) deserves more than a hop's. */
  /** `late`: handed a remote signature that comes after its time ran out, checked like any other (signWithin). */
  signEvent: (template: EventTemplate, patienceMs?: number, late?: (signed: NostrEvent) => void) => Promise<NostrEvent>

  /** How the current identity signs: a local key, an extension, or a bunker. */
  signerKind: SignerKind
  /** For a bunker: its session's client pubkey, what its activity is kept under (lib/signerActivity.ts). */
  signerSession: string | null
  /**
   * Whether the identity in use is a key this app generated on this device:
   * the device's own identity, where LOG OUT returns to, so it offers none.
   */
  generatedKey: boolean
  /**
   * LOG OUT of the signer in use, on this device (arkinox, 2026-11-21). A
   * bunker's session is closed and forgotten (its saved URI and client key,
   * its sockets); whatever waited to sign as it ends, as on any switch; and
   * this device's own generated identity takes over. Nothing else goes: the
   * identity's data stays here under its npub, a key brought here stays
   * sealed under it, and it stays in the login's list (a bunker as PAIR
   * AGAIN). Nothing is signed. A key brought here that this device does not
   * keep (used for this visit only, or saved plain before keys were sealed)
   * would be lost, so LOG OUT refuses it: resolves to the words why, or null
   * once logged out.
   */
  logOut: () => Promise<string | null>
  /**
   * Ask the remote signer something harmless (which account it holds) and
   * say within SIGN_PATIENCE_MS whether it answered. Its sockets are dropped
   * first unless a move waits on them, so a dead socket is not mistaken for a
   * dead signer.
   */
  testSigner: () => Promise<SignerTestResult>
  /** The last login attempt's failure, shown in the identity panel; null when clear. */
  loginError: string | null
  /** Reconnect a stored extension/bunker signer on startup, if there is one. */
  initSigner: () => Promise<void>
  /** Replace the identity with a fresh random key, spawning anew. */
  useNewKey: () => Promise<void>
  /**
   * Replace the identity from a pasted nsec. With a password (typed twice),
   * it is kept on this device sealed with it; without one, it is used for
   * this visit only and nothing of it is stored. Never stored plain.
   */
  useNsec: (nsec: string, password?: string, again?: string) => Promise<void>
  /** Replace the identity from an ncryptsec and its password; the ncryptsec is what is kept. */
  useNcryptsec: (ncryptsec: string, password: string) => Promise<void>
  /**
   * Switch to an identity this device holds (lib/identitiesDb.ts), as the
   * list in the login offers it: a key this app generated at once, a brought
   * key with its `password` (a wrong one switches nothing), an extension or a
   * bunker by reconnecting to it. Nothing is signed to switch.
   */
  useHeld: (pubkey: string, password?: string) => Promise<void>
  /**
   * Use the single login field's nsec, ncryptsec, or bunker URI. An nsec
   * needs a new password, typed twice (`password`, `again`), to be kept
   * encrypted on this device; an ncryptsec needs its own password.
   */
  useLogin: (credential: string, password?: string, again?: string) => Promise<void>
  /**
   * A brought key on this device that needs the person: its password to
   * unlock it ('unlock'), a password chosen for a key saved plain before
   * keys were encrypted ('set'), or a key that was not kept at all ('gone').
   * null when nothing is asked. While 'unlock' or 'gone', nothing signs.
   */
  keyLock: KeyLock | null
  /** The last unlock or set-password attempt's failure; null when clear. */
  keyLockError: string | null
  /** Open the stored key with its password. True when it opened. */
  unlockKey: (password: string) => Promise<boolean>
  /** Keep the key in hand sealed with a new password, typed twice ('set'). True when kept. */
  setKeyPassword: (password: string, again: string) => Promise<boolean>
  /** Answer 'set' with no password: the plain key leaves storage, and this visit goes on from memory. */
  skipKeyPassword: () => void
  /** While 'unlock': the encrypted key kept here, to copy as a backup. Never the key itself. */
  lockedNcryptsec: () => string | null
  /** Switch to the browser extension (NIP-07). */
  useExtension: () => Promise<void>
  /** Switch to a remote bunker (NIP-46) from its bunker:// URI. */
  useBunker: (uri: string) => Promise<void>
  /**
   * Wait for and activate a client-initiated Nostr Connect QR session.
   * `expect`: PAIR AGAIN for this pubkey; a signer holding another account is
   * refused and closed, and nothing switches.
   */
  useNostrConnect: (session: NostrConnectSession, signal?: AbortSignal, onConnected?: () => void, expect?: string) => Promise<void>
  /** Clear a shown login error. */
  clearLoginError: () => void
  /**
   * This device's own key as an encrypted `ncryptsec1…`, or a thrown error.
   *
   * Only a local signer has a key to give: an extension and a bunker hold
   * theirs. The password rule lives in lib/keyExport, not here and not in the
   * markup, so no caller can offer an unprotected export by forgetting a check.
   */
  exportKey: (password: string, again: string) => string
  /**
   * This device's own key as a bare `nsec1…`, or a thrown error when the
   * signer is not local. Only for the Straylight route's explicit SHOW MY KEY
   * (hud/StraylightIdentity.tsx); nothing calls it untapped, and the result is
   * never stored, sent or logged (lib/keyExport exportNsec).
   */
  revealKey: () => string
  /**
   * Open a NIP-44 payload sealed to this identity by `senderPubkey`: a chest
   * sealed to a person (lib/chests.ts), a private message (lib/dm.ts).
   * Rejects, in words, when the signer truly offers no NIP-44 decrypt
   * (lib/signers.ts), or when a remote signer failed it and holds another
   * account (SignerAccountMismatch) or would not say (SignerUnconfirmed):
   * those two are about the signer, not the payload (signerCannotJudge).
   */
  decryptSealed: (senderPubkey: string, payload: string) => Promise<string>
  /**
   * NIP-44 encrypt `plaintext` from this identity to `recipientPubkey`: what
   * seals a private message to an agent (lib/dm.ts; arkinox, 2026-10-10).
   * Rejects, in words, only when the signer truly offers no NIP-44 encrypt.
   */
  encryptSealed: (recipientPubkey: string, plaintext: string) => Promise<string>
  /**
   * Encryption to and from this identity's own key, as the current signer
   * offers it: what seals the private half of the NIP-51 mute list
   * (lib/muteList.ts, store/useMutes.ts). A method is absent when the signer
   * lacks it. A failed decrypt through a remote signer is checked as
   * decryptSealed's is (SignerAccountMismatch, SignerUnconfirmed).
   */
  selfCrypto: () => SelfCrypto

  /** HOSAKA cloud compute: the flow in progress and its pending job. */
  cloud: CloudState
  /** Persisted: the mode, the budget below which AUTO does not ask, and the API. */
  cloudPrefs: CloudPrefs
  /** PAY on the quote: submit the cloud move. */
  approveCloud: () => void
  /** CANCEL on the quote: nothing is submitted; the cursor stays lined up. */
  declineCloud: () => void
  /**
   * Stop the cloud flow. Unpaid, the job is abandoned and expires server-side.
   * Paid or computing, the watch stops but the record stays for RESUME: the
   * money is spent and the result can still be claimed while the head holds.
   */
  cancelCloud: () => void
  /** Remember a balance HOSAKA just reported for this identity. */
  /**
   * Keep a balance HOSAKA reported, for `forPubkey`, the identity that asked
   * for it, and show it only while that is the identity signed in: an answer
   * for one identity is never shown or kept as another's.
   */
  noteBalance: (msats: number, forPubkey: string) => void
  /** Load the remembered balance for this identity, if the slice has none yet. */
  ensureBalance: () => void
  /** Ask HOSAKA for the balance (a signed request) and remember the answer. */
  refreshBalance: () => Promise<void>
  /** Buy compute credit with no movement waiting on it; sats, not millisats. */
  topUp: (sats: number) => Promise<void>
  /**
   * Buy the key to the cube of side 2^height around `at` from HOSAKA, through
   * the same job driver a route uses: a short balance gets the job's own
   * invoice in the invoice modal, CHECK PAYMENT and CANCEL JOB work on it,
   * and the job starts when the invoice settles. Resolves to the key, or to
   * the reason it did not.
   */
  /**
   * `approvedSats`: the price the person said yes to (or the budget did), the most HOSAKA may charge. Refused, never
   * bought, without one. When HOSAKA asks more, nothing more is shown or paid and `repricedSats` is its price now, for
   * a fresh yes (null when it named none).
   */
  buyRegionKey: (at: Position, plane: Plane, height: number, expect?: { lookupId?: string }, approvedSats?: number | null) => Promise<{ ok: true; result: HosakaRegionKeyResult; job?: { id: string; pollToken: string; apiUrl: string } } | { ok: false; error: string; repricedSats?: number | null }>
  /**
   * Buy a ride's proof from HOSAKA and sign the hyperjump (onosendai-launch
   * #35 P5; arkinox, 2026-10-11): submit with the ride's idempotency key,
   * pay through the invoice modal or the balance, poll, check the proof here
   * at Level 1, then sign it as a local ride is signed. The head is held for
   * the whole wait, as a computing move holds it. Resolves true when the
   * hyperjump was signed; every other ending says why in `cloud.rideError`.
   */
  rideViaHosaka: (ask: CloudRideAsk) => Promise<boolean>
  /**
   * Pick up the persisted job (on load, after an identity switch, or from the
   * panel) when its chain head is still ours; drop it when the head moved or
   * its invoice expired. Also fetches the caps when cloud mode is on.
   */
  resumeCloudJob: (pressed?: boolean) => Promise<void>
  /** HOSAKA's caps and provider (its price ladders), fetched if not known, and nothing else: no kept job resumed, no deposit claimed. SCAN's stepper asks this. */
  fetchCloudLimits: () => Promise<void>
  /**
   * HOSAKA's price list (GET /provider), asked for again when it is older than PROVIDER_FRESH_MS, or at once when
   * `force` (HOSAKA asked more than a price from it). AUTO region keys and SCAN are priced from it. A failed ask keeps
   * the list there was.
   */
  refreshCloudPrices: (force?: boolean) => Promise<void>
  /** Collect the destination cubes of a staged hop whose move has already landed. */
  collectCloudKeys: () => Promise<void>
  /** Forget a kept job without finishing it. */
  discardCloudJob: () => void
  /** Ask HOSAKA about the invoice now rather than at the next poll. */
  checkCloudPayment: () => void
  /** Back from another app: drop a remote signer's sockets before the next request. */
  wakeSigner: () => void
  /** The credited-while-away notice was read. */
  dismissCredited: () => void
  setCloudMode: (mode: CloudMode) => void
  setCloudPrefs: (patch: Partial<CloudPrefs>) => void
  setInvoiceOpen: (open: boolean) => void

  axes: () => ViewAxes
  /** Axes as they appear on screen right now, including free orbit. */
  screenAxes: ViewAxes | null
  setScreenAxes: (a: ViewAxes) => void
  /** Where the chain head puts you: the coordinate of the last recognized action, or the one a game holds (events.ts buildChain). */
  coordHex: () => string
  sector: () => string
  /** The chain, parsed. */
  actions: () => ActionEvent[]
  /** True when the scene is anchored on YOUR live head, where the controls apply. */
  atHead: () => boolean
  /** The cursor can be driven: at your head, or in a free view that brought it along. Never while spectating or exploring history. */
  canDrive: () => boolean
  /** The chain the scene is anchored on: the spectated avatar's, else yours. */
  focusChain: () => ActionEvent[]
  /**
   * Where the chain on show stands at row `index`: the row's own place, or,
   * from where a proof the relay's rules reject stops it on, the last action
   * that counts (yours: relayFreezeOf, as positionHistory draws you; a
   * spectated one: spectateFreeze, where their avatar is drawn among the
   * others; owner, 2026-11-13). Null when there is no such row.
   */
  focusStand: (index: number) => { position: Position; plane: Plane } | null
  /** Whose chain that is. */
  focusPubkey: () => string
  /**
   * The two positions the XOR readout compares: at the head, and in VIEW (a
   * free view that brought the cursor along, `focus.drive`), where you stand
   * and where the cursor is; in history, the action before the one shown and
   * the one shown, so the readout explains what that hop cost. VIEW reads the
   * cursor as the coordinate readout does (hud/Hud.tsx), so moving VIEW's
   * cursor moves the bits (owner item 66, 2026-12-11).
   */
  readoutPair: () => [Position, Position]
  /** Which position the view centers on: cursor when active, avatar otherwise. */
  viewCenter: () => Position
  /**
   * Cursor's render-space position relative to the avatar's aligned cell.
   * Used as the camera pan offset so the cursor stays at screen centre.
   */
  cursorOffset: () => [number, number, number]
}

/**
 * Spawn identity: persist a keypair in localStorage so refreshing the page
 * keeps the same location and identity. The 256-bit pubkey decodes directly
 * to x/y/z/plane, so identity IS position (spec section 8.3).
 */
const STORAGE_KEY = 'onosendai:nsec'
const CHAIN_KEY = 'onosendai:chain'

/** Chains are stored per identity, so switching keys and back keeps each one's
 * local history. The bare CHAIN_KEY is the pre-multi-identity slot, migrated in
 * on first load for whichever identity it belonged to. */
function chainKeyFor(pubkey: string): string {
  return `${CHAIN_KEY}:${pubkey}`
}
/** The focus label of the pad's VIEW and of VIEW HERE. */
export const VIEW_FOCUS_LABEL = 'VIEW'

const LIVE_KEY = 'onosendai:live'
/** Set once the device's old LIVE setting has been made the identity in use's own (loadLive). */
const LIVE_MOVED_KEY = 'onosendai:live-moved'
const MOVE_MODE_KEY = 'onosendai:moveMode'
const SHOW_SECRETS_KEY = 'onosendai:showSecrets'

// The Chain trail switches are kept per identity in store/trailSwitch.ts (owner, 2026-12-14), which reads the old
// device-wide onosendai:showTrail as the choice of an identity with none of its own.

/**
 * Region keys' cages (scene/SecretRegions.tsx) are off unless turned on
 * (arkinox, 2026-11-12: "those are confusing people and cluttering the view,
 * especially during the tutorial"). Only a saved '1', an explicit ON in
 * SETTINGS, draws them; a device that never touched the switch saved nothing
 * and now starts off. Nothing saved is rewritten.
 */
function loadShowSecrets(): boolean {
  try { return localStorage.getItem(SHOW_SECRETS_KEY) === '1' } catch { return false }
}

/** One action per commit, or the whole route in order. */
export type MoveMode = 'single' | 'auto'

function loadMoveMode(): MoveMode {
  try {
    return localStorage.getItem(MOVE_MODE_KEY) === 'auto' ? 'auto' : 'single'
  } catch {
    return 'single'
  }
}

function saveMoveMode(mode: MoveMode): void {
  try { localStorage.setItem(MOVE_MODE_KEY, mode) } catch { /* private mode */ }
}
/** Where builds before 2026-11-19 kept TARGET, once per device; now only read, to adopt (targetsList). */
const TARGETS_KEY = 'onosendai:targets'

/**
 * The chain on disk is the events themselves. Position, history, plane and the
 * previous-event link are all read back out of them, so there is exactly one
 * thing that can be wrong and it is the thing that gets published.
 *
 * Version 1 stored positions with proof hashes standing in for event ids and
 * no events at all, which nothing could verify or publish. It is not migrated:
 * a chain that never existed on the wire restarts at spawn.
 */
interface PersistedChain {
  version: 2
  events: NostrEvent[]
  /** Ids the relay has acknowledged. */
  published: string[]
  stats: ChainStats
  /**
   * Held: started before the relays could say whether this identity already
   * had a chain, so it stays on this device whatever LIVE says until they
   * answer (lib/chainHold.ts). Stored with the chain so a reload keeps
   * holding. Absent on every chain saved before holding existed, which were
   * all ordinary chains.
   */
  held?: boolean
  /**
   * When the chain's actions last changed (ms), in both stores: of two copies
   * that have parted ways, the later one is the chain (furtherCopy). Absent
   * on everything saved before IndexedDB kept the chain too: read as 0.
   */
  savedAt?: number
}

/** What a brought key on this device needs from the person (CyberspaceState.keyLock). */
export interface KeyLock {
  mode: 'unlock' | 'set' | 'gone'
  pubkey: string
}

/**
 * A locked identity in use: its stand-in (lockedSigner) is currentSigner,
 * and `ncryptsec` is what unlocks it ('unlock'; absent for 'gone'). Never
 * the key itself. Cleared when it opens or another identity is chosen.
 */
let keyLocked: { handle: KeyLockHandle; mode: 'unlock' | 'gone'; ncryptsec?: string } | null = null
/** What the person is asked about the key in use at load, if anything (CyberspaceState.keyLock). */
let keyLockAtLoad: KeyLock | null = null

/**
 * Whether `pubkey` is a key this app generated here: the first key of this
 * device, or the last NEW RANDOM KEY (MINTED_KEY). A saved plain key that is
 * neither was brought, and is asked for a password. One generated by NEW
 * RANDOM KEY before MINTED_KEY existed (2026-10-15) cannot be told apart and
 * is asked too: the safe side of a key someone may have pasted.
 */
function generatedHere(pubkey: string): boolean {
  try {
    if (localStorage.getItem(MINTED_KEY) === pubkey) return true
    const first = localStorage.getItem(STORAGE_KEY)
    if (!first) return false
    const { type, data } = nip19.decode(first)
    return type === 'nsec' && getPublicKey(data as Uint8Array) === pubkey
  } catch {
    return false
  }
}

/**
 * A brought local key, to be kept sealed with `password` (typed twice): the
 * same signer, carrying the ncryptsec that prefOf writes instead of the key.
 * Throws on a password that will not do, so nothing unsealed goes on.
 */
function sealedSigner(signer: Signer, password: string, again: string): Signer {
  if (!signer.secretKey) throw new Error('Only a key held on this device can be kept with a password.')
  return { ...signer, ncryptsec: sealKey(signer.secretKey, password, again) }
}

/**
 * A pasted ncryptsec, as it will be kept: as given, unless it was made with a
 * weaker work factor than this app's (LOG_N), when it is sealed again with
 * the same password at LOG_N. A stronger one is kept: it opened here already.
 */
function keptNcryptsec(signer: Signer, password: string): Signer {
  if (!signer.ncryptsec || !signer.secretKey || ncryptsecLogN(signer.ncryptsec) >= LOG_N) return signer
  return { ...signer, ncryptsec: nip49.encrypt(signer.secretKey, password, LOG_N) }
}

function loadOrGenerateKey(): Uint8Array {
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    if (stored) {
      const { data } = nip19.decode(stored)
      if (data instanceof Uint8Array && data.length === 32) return data
    }
  } catch { /* corrupt or missing; fall through to generate */ }
  const fresh = generateSecretKey()
  const nsec = nip19.nsecEncode(fresh)
  try { localStorage.setItem(STORAGE_KEY, nsec) } catch { /* private mode */ }
  mintedOnLoad = true
  return fresh
}

/** Whether this page load generated the local key (no key was stored). */
let mintedOnLoad = false

/**
 * The pubkey of the last key this app generated on this device (a new
 * visitor's key, or USE NEW KEY), never an imported nsec, ncryptsec,
 * extension or bunker. The /demo tour reads it: a key the app made, with no
 * chain yet, is the tour's to SPAWN and to leave LOCAL (store/useDemo.ts).
 * Keys generated before this marker existed have none.
 */
export const MINTED_KEY = 'onosendai:mintedKey'

function markMinted(pubkey: string): void {
  try { localStorage.setItem(MINTED_KEY, pubkey) } catch { /* private mode */ }
}

/**
 * The key a player made on purpose with USE NEW KEY (Identity panel), as
 * opposed to the one the app made on a first visit. Such a key is never a
 * "new arrival" for the tutorial (store/useTutorial.ts isNewArrival): it is
 * a returning player trying a fresh identity, and auto-starting the tutorial
 * would also switch their device's publishing off (review of #716, 2026-11-13).
 * Kept in storage and, when storage refuses, for this visit.
 */
export const CHOSEN_KEY = 'onosendai:keyByChoice'
const chosenThisVisit = new Set<string>()

function markChosen(pubkey: string): void {
  chosenThisVisit.add(pubkey)
  try { localStorage.setItem(CHOSEN_KEY, pubkey) } catch { /* private mode: this visit only */ }
}

/** Whether `pubkey` was made with USE NEW KEY on this device. */
export function chosenNewKey(pubkey: string): boolean {
  if (chosenThisVisit.has(pubkey)) return true
  try { return localStorage.getItem(CHOSEN_KEY) === pubkey } catch { return false }
}

/** Whether `pubkey` is the key this app last generated on this device; null when no marker exists. */
export function appMinted(pubkey: string): boolean | null {
  try {
    const m = localStorage.getItem(MINTED_KEY)
    return m === null ? null : m === pubkey
  } catch { return null }
}

/**
 * Signatures already checked this session, as `id:sig`. A Schnorr check
 * costs about 2 ms on the main thread, and the same chain is read from
 * storage more than once in a session (at boot by the signer pick and again
 * by the store, and again on every switch back to an identity), so each
 * signature is checked once. On the old stores this is memory only: their
 * copies carry no verdict. A chain's rows do (the owner's ruling, 2026-10-30:
 * a stored NIP-01 flag), and what that flag lets a load skip, and what it still
 * recomputes, is said at lib/eventDb/chainRows.ts checkChainRows.
 */
const verifiedSigs = new Set<string>()

/**
 * Whether an event is authentic (spec §8.2, §8.7.3, Q4): its id is the hash
 * of its contents and its sig a valid signature of that id. The hash is
 * recomputed every time, which is cheap, so an event whose contents changed
 * under a remembered id and sig is still caught; only the Schnorr check is
 * skipped for an id and sig already checked.
 */
function authentic(e: NostrEvent): boolean {
  const key = `${e.id}:${e.sig}`
  if (verifiedSigs.has(key)) return getEventHash(e) === e.id
  if (!verifyEvent(e as unknown as VerifiedEvent)) return false
  verifiedSigs.add(key)
  return true
}

/**
 * authentic, for an action read back from this device's own stores. A compact
 * action (lib/slimEvent.ts) cannot hash to its id; one is only ever made here
 * after its signature was checked and the canonical relay was known to hold it,
 * so from this device's own store it is trusted as a flagged row is
 * (lib/eventDb/chainRows.ts checkChainRows). A damaged one is not compact, and
 * is checked in full and fails. Never for anything a relay sent: anyone can
 * make a compact-shaped event.
 */
function authenticStored(e: NostrEvent): boolean {
  return isSlim(e) || authentic(e)
}

/** The memo key of an event's signature check. */
const sigKey = (e: NostrEvent): string => `${e.id}:${e.sig}`

/**
 * The stretch of `events` that still reassembles once every event
 * `isAuthentic` refuses is discarded (spec §8.2, §8.7.3, Q4): one whose id or
 * signature does not verify never existed, a branch through it is cut off,
 * and the chain continues from the event before it. A forked chain is kept
 * whole: it is dead at the spawn coordinate, and both branches stay so the
 * notice can name them (2026-10-08 ruling). Null when nothing reassembles
 * exactly, from this key: a chain that cannot be continued, and pretending
 * otherwise would sign hops onto a history the relay will reject.
 */
function authenticStretch(pubkey: string, events: NostrEvent[], isAuthentic: (e: NostrEvent) => boolean): NostrEvent[] | null {
  const kept = events.filter((e) => e && e.pubkey === pubkey && isAuthentic(e))
  const resolved = buildChain(kept, pubkey)
  const onChain = new Set(resolved.map((a) => a.id))
  const forked = resolved[0]?.fork !== undefined
  const out = forked || kept.length === events.length ? kept : kept.filter((e) => onChain.has(e.id))
  if (resolved.length === 0 || (!forked && resolved.length !== out.length) || resolved[0].pubkey !== pubkey) return null
  // Built from `out` itself, every event of `pubkey`: what parsedChain would build for it (builtAlready).
  if (out === kept) builtAlready.set(out, resolved)
  return out
}

/**
 * This identity's saved chain. With `later`, its signatures are not checked
 * here: the chain is returned as stored, so it can be drawn at once, with
 * the events whose signatures this session has not checked yet in
 * `unchecked`, for startSignatureCheck to check off the main thread.
 */
function loadChain(pubkey: string, later = false): LoadedChain | null {
  // What is read now is what this tab knows (foldOtherTabs compares the mark).
  knownMarks.set(pubkey, storedMark(pubkey))
  try {
    let raw = kvGet(chainKeyFor(pubkey))
    if (!raw) {
      // Migrate the single legacy chain, but only for the identity that wrote it.
      const legacy = kvGet(CHAIN_KEY)
      if (legacy) {
        const d = JSON.parse(legacy) as Partial<PersistedChain>
        if (Array.isArray(d.events) && d.events[0]?.pubkey === pubkey) raw = legacy
      }
    }
    if (!raw) return null
    const data = JSON.parse(raw) as Partial<PersistedChain>
    if (data.version !== 2) return null
    return chainFrom(pubkey, data, later)
  } catch { /* corrupt or missing */ }
  return null
}

/** A chain read back from storage, with the events this session has not checked yet when it was read with `later`. */
type LoadedChain = PersistedChain & { unchecked: NostrEvent[] }

/**
 * A chain read back from either store (localStorage or lib/chainDb.ts), as
 * the store holds it. Only authentic events, even from our own storage
 * (authenticStretch); with `later`, as stored, and checked off the main
 * thread. Null when nothing of it reassembles.
 */
function chainFrom(pubkey: string, data: Partial<PersistedChain> | StoredChain, later: boolean): LoadedChain | null {
  if (!Array.isArray(data.events) || data.events.length === 0) return null
  const events = authenticStretch(pubkey, data.events, later ? () => true : authenticStored)
  if (!events) return null
  return {
    version: 2,
    events,
    unchecked: later ? events.filter((e) => !verifiedSigs.has(sigKey(e))) : [],
    published: Array.isArray(data.published) ? data.published : [],
    stats: { ...EMPTY_STATS, ...(data.stats ?? {}) },
    held: data.held === true,
    savedAt: typeof data.savedAt === 'number' && Number.isFinite(data.savedAt) ? data.savedAt : 0,
  }
}

/**
 * Of two stored copies of one identity's chain, the one that is further on:
 * the one holding every event of the other and more (a later save of the
 * same chain); else, when they have parted ways (a respawn, a branch kept
 * from the relays, a stretch one store missed), the one whose actions
 * changed last (`savedAt`), and on a tie the one with the newer spawn.
 * Otherwise `a`, the copy the caller already trusts. localStorage stops
 * taking a chain that outgrew its few megabytes, so its copy can be an old
 * stretch of the one IndexedDB holds (lib/chainDb.ts), stamped with the
 * time it stopped.
 */
function furtherCopy(a: LoadedChain | null, b: LoadedChain | null): LoadedChain | null {
  if (!a || !b) return a ?? b
  if (b.events.length > a.events.length && holdsAll(b, a)) return b
  if (a.events.length >= b.events.length && holdsAll(a, b)) return a
  const aAt = a.savedAt ?? 0
  const bAt = b.savedAt ?? 0
  if (aAt !== bAt) return bAt > aAt ? b : a
  return b.events[0].created_at > a.events[0].created_at ? b : a
}

/** Whether `outer` holds every event of `inner`. */
function holdsAll(outer: { events: NostrEvent[] }, inner: { events: NostrEvent[] }): boolean {
  const ids = new Set(outer.events.map((e) => e.id))
  return inner.events.every((e) => ids.has(e.id))
}

/** This identity's saved chain, from whichever store holds it furthest on (furtherCopy). */
async function loadNewestChain(pubkey: string): Promise<LoadedChain | null> {
  const local = loadChain(pubkey)
  const kept = await readStoredChain(pubkey)
  return furtherCopy(local, kept && kept !== 'unreadable' && kept !== 'timeout' ? chainFrom(pubkey, kept, false) : null)
}

/**
 * The hold goes to disk with the chain. Every save is of the current
 * identity's chain, so by default it is the store's own `held` at the moment
 * of the save; the few saves that change it pass it explicitly. A default
 * rather than a required argument, so that no existing save can quietly
 * write `false` over a held chain by forgetting it.
 */
function heldNow(pubkey: string): boolean {
  try {
    const s = useCyberspace.getState()
    return s.identity.pubkey === pubkey && s.held
  } catch {
    // Called before the store exists (it never is today): nothing is held yet.
    return false
  }
}

/**
 * Writes the publish marks the publisher keeps for its window (lib/publisher.ts
 * flushMarks), registered by it. Called before anything that reads which
 * actions went out decides with them (another tab's commit taken in, a fold
 * from the relays) and before a switch of identity, so none of them reads a
 * sent action as unsent, and no ack is dropped for an identity left.
 */
let markFlusher: (() => void) | null = null

/** Whether adoptChain may read the publish marks for `incoming`: a choice pending, or an event of this identity's not in hand (looked for from the newest end, where an echo is). */
export function adoptMayReadMarks(s: { chainConflict: unknown; held: boolean; events: NostrEvent[]; identity: { pubkey: string } }, incoming: readonly NostrEvent[]): boolean {
  if (s.chainConflict || s.held) return true
  for (const e of incoming) {
    if (e.pubkey !== s.identity.pubkey) continue
    let found = false
    for (let i = s.events.length - 1; i >= 0; i--) if (s.events[i].id === e.id) { found = true; break }
    if (!found) return true
  }
  return false
}
/** The spawn of the chain in hand, its first event, when it is there (adoptChain's old-spawn filter). */
function spawnInHand(s: { genesisId: string; events: NostrEvent[] }): NostrEvent | undefined {
  return s.genesisId && s.events[0]?.id === s.genesisId ? s.events[0] : undefined
}
export function setMarkFlusher(fn: (() => void) | null): void { markFlusher = fn }
function flushPublishMarksNow(): void { markFlusher?.() }
/**
 * The same with no save, for when the rows were just read and may be another tab's: noted as read and then saved over,
 * the chain in hand would replace that tab's moves in them, with nothing set aside. The save after the fold has these too.
 */
function flushMarksUnsaved(pubkey: string): void {
  const outer = foldingStored.has(pubkey)
  foldingStored.add(pubkey)
  try { flushPublishMarksNow() } finally { if (!outer) foldingStored.delete(pubkey) }
}

function saveChain(events: NostrEvent[], published: Record<string, PublishStatus>, stats: ChainStats, held?: boolean): void {
  const pubkey = events[0]?.pubkey
  if (!pubkey) return
  const savedAt = changedAt(pubkey, events)
  // While the load is still reading IndexedDB, what is in hand may be the
  // old stretch localStorage kept, and saving it would put that over the
  // whole chain: the save waits for the read (hydrateChain), which then
  // saves whatever the chain is by then. When the actions changed is noted
  // now, so a respawn made meanwhile is still the newer chain.
  if (hydration?.pubkey === pubkey) { hydration.dirty = true; return }
  if (foldingStored.has(pubkey)) return
  // The rows hold this chain and cannot be read. Nothing goes over the frozen
  // copy or the rows; what no relay holds is kept until they can.
  // Read without the shared map's trap on each id (lib/publishMap.ts): this may pass over the whole chain.
  const status = statusReader(published)
  if (rowsDown.has(pubkey)) {
    writeTail(pubkey, events.filter((e) => status(e.id) !== 'ok'), events)
    return
  }
  // One row per new action, off the main thread, and no copy of the chain
  // anywhere else (lib/chainStore.ts): the old stores stay as they are.
  if (rowsWanted() && inRows(pubkey)) {
    // The marker says a chain is in rows, so it goes up once the first commit
    // has landed, not before: a marker over rows that never landed reads on the
    // next load as a database cleared under it (SAVED CHAIN CLEARED). A whole
    // chain adopted after a catch-up is one long commit, and a reload during it
    // used to leave exactly that (2026-11-30). Unmarked, that load reads the
    // rows anyway, and the relays bring back what did not land.
    const marked = rowsMarked(pubkey)
    tailOnSave(pubkey, () => unsentOf(events, published).slice())
    saveRows(pubkey, { events, isPublished: (id) => status(id) === 'ok', nip01Of: (e) => (verifiedSigs.has(sigKey(e)) ? 1 : 0), canonicalHeld: canonicalHolds, held: held ?? heldNow(pubkey), stats: { ...stats }, savedAt, ...(marked ? {} : { onCommitted: () => { if (!rowsMarked(pubkey)) setMarker(pubkey, storedMark(pubkey)); if (events.length >= PERSIST_FROM) askToKeepStorage() } }) })
    markForOldTabs(pubkey, events)
    return
  }
  const data: PersistedChain = {
    version: 2,
    events,
    published: events.map((e) => e.id).filter((id) => status(id) === 'ok'),
    stats,
    ...((held ?? heldNow(pubkey)) ? { held: true } : {}),
    savedAt,
  }
  // The whole chain, whatever its size (lib/chainDb.ts), but only once this
  // session has read what IndexedDB keeps for the identity and taken it in:
  // after a read that timed out or failed, what is in hand may be the old
  // stretch, and the record may hold actions nothing else does.
  if (dbRead.has(pubkey)) storeWhole(pubkey, data)
  // A chain at least as long as one localStorage already refused is not
  // offered again this session: the refusal costs a full serialization of
  // the chain on every save, and the answer would be the same. A shorter one
  // (a respawn) is.
  const refused = tooBigForLocal.get(pubkey)
  if (refused === undefined || events.length < refused) {
    try {
      kvSet(chainKeyFor(pubkey), JSON.stringify(data))
      tooBigForLocal.delete(pubkey)
    } catch {
      // Quota exceeded or private mode. The copy there stays at the last
      // chain that fit, with that chain's time; IndexedDB has this one.
      tooBigForLocal.set(pubkey, events.length)
    }
  }
  // A fresh mark beside it, so another tab can tell the chain changed
  // without reading it (foldOtherTabs), and this tab knows the mark is its own.
  // Written even when the chain did not fit: the other tab then reads IndexedDB.
  try {
    const mark = `${events.length}:${events[events.length - 1].id.slice(0, 16)}:${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
    localStorage.setItem(chainMarkKeyFor(pubkey), mark)
    knownMarks.set(pubkey, mark)
  } catch { /* storage full: the other tab learns from the relays instead */ }
}

/**
 * Identities whose chain is in rows that cannot be read now: a read answered
 * `unreadable` or `timeout`. That is never "no chain". There is no second move
 * into rows, no new spawn, and nothing is written over the rows or the frozen
 * copy. The chain drawn is the frozen copy, the tail and what the relays bring,
 * and the frozen copy can be far behind, so signing from it would fork the
 * chain, and a fork ends it. Nothing is signed until the relays have confirmed
 * the head on this page (relaysConfirmed), and a spawn not at all.
 */
const rowsDown = new Set<string>()
/** Identities whose head the relays confirmed on this page (confirmHead). */
const relaysConfirmed = new Set<string>()
/**
 * Of those, identities whose rows are gone: this device moved the chain to
 * rows (the marker says so), and the database answers that it holds none. The
 * database was cleared under the marker. Every move made since the switch
 * that no relay took is gone with it, so neither the frozen copy nor the tail
 * is the chain: the relays are asked first, and only then is the chain in
 * hand moved into rows again (recoverWiped).
 */
const rowsWiped = new Set<string>()

/** Said when a move is refused because the saved chain cannot be read. */
export const ROWS_DOWN_MESSAGE = 'Your saved chain cannot be read right now. Your move waits until the relays confirm your head.'
/** Said when a move is refused because the saved chain was cleared from this device. */
export const ROWS_WIPED_MESSAGE = 'Your saved chain was cleared from this device. Your move waits until the relays confirm your head.'

/** The words a kind 3333 is refused with while the rows are down, or null. */
function rowsDownRefusal(pubkey: string, events: NostrEvent[]): string | null {
  if (!rowsDown.has(pubkey)) return null
  // Gone is not unreadable: once the relays have answered, what they hold is all there is, a spawn included.
  if (rowsWiped.has(pubkey)) return relaysConfirmed.has(pubkey) ? null : ROWS_WIPED_MESSAGE
  return events.length === 0 || !relaysConfirmed.has(pubkey) ? ROWS_DOWN_MESSAGE : null
}

/** Said while a move that lost to another tab's is being taken back. */
export const TAKING_BACK_MESSAGE = 'Another tab of yours moved first. The chain is being read again before you can move.'
/** Said when a move that lost to another tab's may already be on the relays. */
export const CHAIN_HELD_MESSAGE = 'Another tab of yours moved first while this tab was sending. Your chain may have forked. Nothing more goes out from this tab. Reload to see what the relays hold.'

/** Said while the relays are asked which of two tabs' moves went out. */
export const ASKING_RELAYS_MESSAGE = 'Two tabs moved from the same place. Moves wait until the relays say which one they have.'

/** Whether a relay has this move: what this tab heard, and what any tab noted. */
function movesARelayHas(pubkey: string): (id: string) => boolean {
  const { published } = useCyberspace.getState()
  const noted = whatWentOut(pubkey)
  return (id) => published[id] === 'ok' || noted(id) === 'confirmed'
}

/**
 * Whether the head something was paid for from is proven gone, by what is known here. That another one is in hand proves
 * nothing: another tab may hold it, the relays' answer may be still to come (askWhichWentOut, a load, a chain held as
 * forked). Then what was paid for is kept, and nothing is signed.
 */
function paidHeadGone(pubkey: string, head: string): boolean {
  const s = useCyberspace.getState()
  if (s.identity.pubkey !== pubkey || s.prevEventId === head || askingRelays(pubkey)) return false
  const record = [loadCloudJob(pubkey), s.cloud.job].find((r) => r?.pubkey === pubkey && r.prevEventId === head)
  if (!record) return true
  const onRelay = movesARelayHas(pubkey)
  // A record of an older build is placed by the chain in hand, while that has the move.
  return headLost(pubkey, head, record.boughtAt ?? boughtAt(s.events, head, onRelay), s.events, onRelay)
}
/** Whether what `record` paid for is signed: the move after its head lands where the job goes. Its record was only left behind. */
function resultSigned(record: PendingCloudJob): boolean {
  const lands = positionHex(positionFromWire(record.to), record.plane)
  return useCyberspace.getState().events.some((e) => actionLink(e)?.previousId === record.prevEventId && e.tags.some((t) => t[0] === 'C' && t[1] === lands))
}

/** Where the move a job is bought from stands, for its record. */
function placeOf(head: string): Pick<PendingCloudJob, 'boughtAt'> {
  const { events, identity } = useCyberspace.getState()
  const at = boughtAt(events, head, movesARelayHas(identity.pubkey))
  return at ? { boughtAt: at } : {}
}

/** The record kept while you stand somewhere else: once its move is proven lost it goes, and it is said. Until then nothing is said, and it waits. */
function lookAtPaid(pubkey: string): void {
  const s = useCyberspace.getState()
  const kept = loadCloudJob(pubkey)
  if (!kept || s.identity.pubkey !== pubkey || s.prevEventId === kept.prevEventId || cloudBusy(s) || s.proof.status === 'computing' || askingRelays(pubkey)) return
  // Not paid yet: as ever, it goes, and an invoice that was paid reaches the balance.
  if (kept.stage === 'awaiting_payment' || resultSigned(kept) || paidHeadGone(pubkey, kept.prevEventId)) void s.resumeCloudJob(true)
}
let paidLook: ReturnType<typeof setTimeout> | null = null

/** The words a kind 3333 is refused with after a commit lost, or null. */
function lostRefusal(pubkey: string): string | null {
  if (askingRelays(pubkey)) return ASKING_RELAYS_MESSAGE
  if (chainHeld(pubkey)) return CHAIN_HELD_MESSAGE
  return takingBack(pubkey) ? TAKING_BACK_MESSAGE : null
}

/** A read of a chain in rows failed. */
function rowsAreDown(pubkey: string, why: string): void {
  if (!rowsDown.has(pubkey)) console.warn(`[chain] the event database ${why}: using the frozen copy and the relays, writing nothing over either, and signing nothing until the relays confirm the head`)
  rowsDown.add(pubkey)
  relaysConfirmed.delete(pubkey)
  frozenCopyInHand(pubkey)
  tailInHand(pubkey)
}

/** Per identity, the head the old stores' mark last named here. */
const markedHead = new Map<string, string>()

/**
 * A tab of an older build, still open through a deploy, knows only the old
 * stores. It is told the chain moved the way it understands: its mark. It then
 * waits for a chain that will not land and goes to the relays, as it does for
 * any mark whose chain never comes (OTHER_TAB_MARK_PATIENCE_MS). The `:r` says
 * this came from the rows: a mark without it is that older tab moving
 * (foldStaleBuild). Only when the head changes.
 */
function markForOldTabs(pubkey: string, events: NostrEvent[]): void {
  const head = events[events.length - 1].id
  if (markedHead.get(pubkey) === head) return
  markedHead.set(pubkey, head)
  try {
    const mark = `${events.length}:${head.slice(0, 16)}:${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}:r`
    localStorage.setItem(chainMarkKeyFor(pubkey), mark)
    knownMarks.set(pubkey, mark)
  } catch { /* storage full: that tab learns from the relays instead */ }
}

/**
 * Per identity, the chain in hand as last saved or loaded: its head, its
 * length, and when its actions last changed. A save that changes neither
 * (a relay acknowledgement) keeps the time, so it never makes an old
 * stretch look newer than the chain it is a stretch of.
 */
const chainAt = new Map<string, { head: string; length: number; at: number }>()

/** When `events` last changed, as saveChain stamps it: now, unless they are the chain already noted. */
function changedAt(pubkey: string, events: NostrEvent[]): number {
  const head = events[events.length - 1].id
  const prev = chainAt.get(pubkey)
  if (prev && prev.head === head && prev.length === events.length) return prev.at
  const at = Math.max(Date.now(), (prev?.at ?? 0) + 1)
  chainAt.set(pubkey, { head, length: events.length, at })
  return at
}

/** Note the chain a load or a switch put in hand, with the time its store gave it. */
function noteInHand(pubkey: string, chain: LoadedChain | null): void {
  if (!chain) { chainAt.delete(pubkey); return }
  chainAt.set(pubkey, { head: chain.events[chain.events.length - 1].id, length: chain.events.length, at: chain.savedAt ?? 0 })
}

/**
 * Identities whose IndexedDB record this session has read and taken in
 * (hydrateChain). Only theirs are written there (saveChain).
 */
const dbRead = new Set<string>()

/** Per identity, the length of a chain localStorage refused this session (saveChain). */
const tooBigForLocal = new Map<string, number>()

/** Keep `data` as `pubkey`'s whole chain in IndexedDB (lib/chainDb.ts). */
function storeWhole(pubkey: string, data: PersistedChain): void {
  writeStoredChain(pubkey, { events: data.events, published: data.published, stats: { ...data.stats }, held: data.held === true, savedAt: data.savedAt })
}

/**
 * The read of the identity's chain from IndexedDB that follows every load
 * (hydrateChain), while it is out. Until it lands, the chain in hand may be
 * the old stretch of it that localStorage kept, so: relay events for this
 * identity wait for it (adoptChain), or the relays' copy of the actions this
 * device already signed would be counted as another device's; chain actions
 * wait for it (signaturesChecked), or a move would be signed from an old
 * head; and saves wait (`dirty`, saveChain).
 */
let hydration: { pubkey: string; done: Promise<void>; dirty: boolean } | null = null
/** Relay events for the hydrating identity, folded once the read lands. */
let awaitingHydration: NostrEvent[] = []
/** Bumped by every hydrateChain: a late answer to an older read is not taken. */
let hydrateTicket = 0

/** Identities whose saved chain's read has ended on this page, taken in or not; the read starting over takes one off. */
const readEnded = new Set<string>()
/** Identities the relays have answered for since that read began, a chain or none: kept through every recheck (applySelfCheck). */
const relaysTold = new Set<string>()

/** This identity's saved chain was read and taken in: said to whoever asks where you stand (chainStand). */
function noteRead(pubkey: string): void {
  dbRead.add(pubkey)
  noteChainRead()
}

/** Moves as what chainStand answers may have changed with no change in the store. */
let chainReads = 0
const chainReadWatchers = new Set<() => void>()
function noteChainRead(): void {
  chainReads++
  for (const w of [...chainReadWatchers]) w()
}
export const chainRead = (): number => chainReads
export function onChainRead(listener: () => void): () => void {
  chainReadWatchers.add(listener)
  return () => { chainReadWatchers.delete(listener) }
}

/** The small key every save of a chain writes beside it: what foldOtherTabs compares before reading the chain. */
function chainMarkKeyFor(pubkey: string): string {
  return `${CHAIN_KEY}-mark:${pubkey}`
}

/** The mark of each identity's stored chain as this tab last wrote or read it. */
const knownMarks = new Map<string, string | null>()

/** The stored chain's mark now, or null when there is none (nothing saved, or saved by an older build). */
function storedMark(pubkey: string): string | null {
  try { return localStorage.getItem(chainMarkKeyFor(pubkey)) } catch { return null }
}

/** Who is tracked and what they are called, as kept: positions are refetched. */
type KeptTarget = { pubkey: string; name: string | null }

/** A kept list as this app can use it, from whatever was stored. */
function cleanTargets(raw: unknown): KeptTarget[] {
  if (!Array.isArray(raw)) return []
  const out: KeptTarget[] = []
  for (const t of raw as Array<{ pubkey?: unknown; name?: unknown }>) {
    if (typeof t?.pubkey !== 'string' || !/^[0-9a-f]{64}$/.test(t.pubkey) || out.some((o) => o.pubkey === t.pubkey)) continue
    out.push({ pubkey: t.pubkey, name: typeof t.name === 'string' ? t.name : null })
  }
  return out
}

/**
 * TARGET, the people this identity tracks, is its own (store/personalLists.ts;
 * owner ruling, 2026-11-19): a new identity tracks nobody, and each finds its
 * own again when it logs back in on this device. The list builds before kept
 * once per device (TARGETS_KEY) goes to the identity signed in when it is
 * first read. A target already resolved keeps its position when the list is
 * shown again; the tracker (lib/tracker.ts) resolves the rest.
 */
/** The targets' ledger name, for the player record (store/listLedger.ts, store/playerLists.ts). */
export const TARGETS_LEDGER = 'targets'

const targetsList = personalList<KeptTarget[]>({
  name: 'targets',
  legacy: () => {
    try {
      const raw = localStorage.getItem(TARGETS_KEY)
      return raw === null ? undefined : JSON.parse(raw) as unknown
    } catch { return undefined }
  },
  clean: cleanTargets,
  empty: [],
  // The early list is the newer whole list; a name it lacks is kept from what was stored.
  merge: (stored, early) => cleanTargets([...early.map((t) => ({ ...t, name: t.name ?? stored.find((o) => o.pubkey === t.pubkey)?.name ?? null })), ...stored]),
  show: (list) => {
    const was = useCyberspace.getState().targets
    const targets: Record<string, TrackedTarget> = {}
    for (const t of list) targets[t.pubkey] = was[t.pubkey] ? { ...was[t.pubkey], name: t.name ?? was[t.pubkey].name } : unresolvedTarget(t.pubkey, t.name)
    useCyberspace.setState({ targets })
  },
})

/** The people `me` tracks, as kept, once their list has been read for `me`; null before (the player record, store/playerLists.ts). */
export function targetsKept(me: string): KeptTarget[] | null {
  if (!me || targetsList.ready() !== me) return null
  return Object.values(useCyberspace.getState().targets).map((t) => ({ pubkey: t.pubkey, name: t.name }))
}

/** The list another device of `me`'s keeps (the player record): shown, and kept here. */
export function adoptTargets(me: string, list: KeptTarget[]): void {
  if (!me || targetsList.ready() !== me) return
  const was = useCyberspace.getState().targets
  const targets: Record<string, TrackedTarget> = {}
  for (const t of cleanTargets(list)) targets[t.pubkey] = was[t.pubkey] ? { ...was[t.pubkey], name: t.name ?? was[t.pubkey].name } : unresolvedTarget(t.pubkey, t.name)
  useCyberspace.setState({ targets })
  saveTargets(targets)
}

function saveTargets(targets: Record<string, TrackedTarget>): void {
  targetsList.save(Object.values(targets).map((t) => ({ pubkey: t.pubkey, name: t.name })))
}

function unresolvedTarget(pubkey: string, name: string | null): TrackedTarget {
  const spawn = spawnOf(pubkey)
  return { pubkey, npub: nip19.npubEncode(pubkey), name, position: spawn.position, plane: spawn.plane, lastActive: null, status: 'resolving' }
}

/**
 * LIVE or LOCAL, per identity (owner, 2026-11-21: after LOG OUT and PAIR
 * AGAIN his phone was LOCAL without his knowing, and kept about 460 moves to
 * itself). The switch used to be one setting for the device, so a new key
 * inherited LOCAL from the previous identity's tutorial, and a return to
 * an identity inherited whatever the last one had chosen. Now each identity
 * keeps its own (LIVE_KEY + ':' + pubkey). An identity with none of its own
 * is LIVE, except the one that is in use when this build first loads, which
 * keeps the device's old setting (`legacy`): the switch does not change under
 * the person's hand on an upgrade.
 */
export function loadLive(pubkey: string, legacy = false): boolean {
  try {
    // Once, on the first load of a build that keeps it per identity: the
    // device's old setting becomes the identity in use's own, and the old
    // record is never read again. Read on every load instead, it handed a
    // new key LOCAL again after a reload, and an identity left before its
    // setting was saved came back LIVE and published what it kept (review,
    // 2026-11-21).
    if (legacy && localStorage.getItem(LIVE_MOVED_KEY) === null) {
      const raw = localStorage.getItem(LIVE_KEY)
      if (raw !== null && localStorage.getItem(`${LIVE_KEY}:${pubkey}`) === null) localStorage.setItem(`${LIVE_KEY}:${pubkey}`, raw)
      localStorage.setItem(LIVE_MOVED_KEY, '1')
    }
    const own = localStorage.getItem(`${LIVE_KEY}:${pubkey}`)
    // Live is the default: the chain is meant to be seen.
    return own === null ? true : own === '1'
  } catch { return true }
}

/** LOCAL for as long as the tour or the swarm test lasts: a reload stays LOCAL, and it is nobody's choice. */
const LOCAL_FOR_NOW = '-'

/** Whether `pubkey` is LOCAL by the choice saved on this device, whichever window it was made in. The tour's LOCAL is no choice. */
export function savedLocal(pubkey: string): boolean {
  try { return localStorage.getItem(`${LIVE_KEY}:${pubkey}`) === '0' } catch { return false }
}

function saveLive(pubkey: string, live: boolean, forNow: boolean): void {
  const v = live ? '1' : forNow ? LOCAL_FOR_NOW : '0'
  // The device-wide record too, which an older build in another tab reads.
  try { localStorage.setItem(`${LIVE_KEY}:${pubkey}`, v); localStorage.setItem(LIVE_KEY, v) } catch { /* private mode */ }
}

/** Seconds now, never earlier than the chain head, so the chain reads forward. */
function nextCreatedAt(head: NostrEvent | undefined): number {
  const now = Math.floor(Date.now() / 1000)
  return head ? Math.max(now, head.created_at) : now
}

/** Where any pubkey spawns: its own bits, read as a coordinate (spec §3.1). */
function spawnOf(pubkey: string): { position: Position; plane: Plane } {
  const { x, y, z, plane } = coordToXyz(hexToCoord(pubkey))
  return { position: { x, y, z }, plane }
}

/**
 * The signer in use. Mutable, because you can switch from the default random
 * key to an nsec, an extension, or a bunker. Everything signs through it and
 * awaits it: local keys resolve at once, the others are genuinely remote.
 */
let currentSigner: Signer = pickInitialSigner()

/**
 * Every identity this device holds goes into its own store (lib/identitiesDb.ts),
 * keyed by pubkey, so a switch never loses one. This load copies in what
 * localStorage kept before the store existed: this device's first generated
 * key, the signer pref, and the identity now in use. It runs on every load
 * and only ever adds: a copy a closed page cut short is done again next time,
 * and localStorage is never written or cleared by it. Read after the pick,
 * which may have tidied the pref (a plain copy beside an encrypted one goes).
 */
function seedHeldIdentities(): Promise<boolean> {
  let first: string | null = null
  try { first = localStorage.getItem(STORAGE_KEY) } catch { /* private mode */ }
  const pref = loadSignerPref()
  const now = Date.now()
  return seedHeld(first, [
    // A plain key in the pref goes in only when this app generated it.
    { pref, generated: !!pref && generatedHere(pref.pubkey), lastUsed: pref?.pubkey === currentSigner.pubkey ? now : undefined },
    // prefOf writes a plain key only for a key this app generated.
    { pref: currentSigner.kind === 'local' ? prefOf(currentSigner) : null, generated: true, lastUsed: now },
  ])
}
/** The load's copy into the identities store; true once it is written and confirmed. */
export const heldIdentitiesSeeded: Promise<boolean> = seedHeldIdentities()

/**
 * Keep the identity `signer` holds in the identities store, merged into what
 * is there. `inUse` marks it as the identity in use now. `newest`: its key
 * copy is the newest there is (in use, or just sealed) and replaces the row's;
 * otherwise it only fills what the row lacks (lib/identitiesDb.ts mergeHeld).
 * Never waited on.
 */
function holdIdentity(signer: Signer, inUse: boolean, newest: boolean): void {
  // prefOf writes a plain key only for a key this app generated (Signer.minted).
  void recordHeld(heldFromPref(prefOf(signer), true, inUse ? Date.now() : undefined), newest)
}

/** How long a paste waits on the identities store to learn whether this app made the key. */
const HELD_LOOKUP_MS = 1500

/**
 * Whether a pasted nsec is a key this app generated on this device: its first
 * key, the last NEW RANDOM KEY, or an older one the identities store holds as
 * generated. The login asks for no password for such a key. A store that does
 * not answer in time counts as no: the paste then asks for a password, the
 * safe side.
 */
export async function pastedKeyGeneratedHere(nsec: string): Promise<boolean> {
  let pubkey: string
  try {
    const { type, data } = nip19.decode(nsec.trim())
    if (type !== 'nsec') return false
    pubkey = getPublicKey(data as Uint8Array)
  } catch {
    return false
  }
  return generatedHere(pubkey) || !!generatedKeyOf(await readHeldWithin(pubkey, HELD_LOOKUP_MS))
}

/**
 * A key this app generated, come back by the list or pasted back: marked as
 * the generated key in use (MINTED_KEY), so a reload keeps it as one rather
 * than asking for a password, and as chosen (CHOSEN_KEY), so it is never
 * taken for a first arrival.
 */
function markGeneratedBack(pubkey: string): void {
  if (currentSigner.pubkey !== pubkey || !currentSigner.minted) return
  markMinted(pubkey)
  markChosen(pubkey)
}

/**
 * Where LOG OUT goes: this device's own generated identity. The generated key
 * used last here (the identities store keeps each one, lib/identitiesDb.ts),
 * else the device's first key, else a fresh one. Never `leaving` itself.
 * Signs nothing.
 */
async function deviceIdentity(leaving: string): Promise<Signer> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const list = await Promise.race([
    listHeld(),
    new Promise<never[]>((resolve) => { timer = setTimeout(() => resolve([]), HELD_LOOKUP_MS) }),
  ]).finally(() => clearTimeout(timer))
  for (const entry of list) {
    if (entry.way !== 'generated' || entry.pubkey === leaving) continue
    const sk = generatedKeyOf(await readHeldWithin(entry.pubkey, HELD_LOOKUP_MS))
    if (sk) return { ...localSigner(sk), minted: true }
  }
  const first = loadOrGenerateKey()
  if (getPublicKey(first) !== leaving) return { ...localSigner(first), minted: true }
  const fresh = randomSigner()
  markMinted(fresh.pubkey)
  return fresh
}

/** A promise, or `fallback` once `ms` has passed. */
function within<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  return Promise.race([p, new Promise<T>((resolve) => { timer = setTimeout(() => resolve(fallback), ms) })]).finally(() => clearTimeout(timer))
}

function pickInitialSigner(): Signer {
  const pref = loadSignerPref()
  // A stored extension/bunker identity: reconnect lazily, keeping its pubkey
  // so its chain (or its spawn, with no moves yet) loads now. Not only when
  // a chain is held here: an identity with no moves yet came back as a
  // throwaway local key, which signed the canonical relay's AUTH while the
  // screen showed the bunker's identity (the real-bunker run, 2026-11-04).
  if (pref && (pref.kind === 'nip07' || (pref.kind === 'nip46' && pref.bunkerUri))) {
    // The live signer replaces this stand-in only while the stand-in is still
    // the one in use. A bunker can answer minutes after the first signature
    // asked for it, and by then the identity may have been switched: its late
    // answer must not put the old identity back behind a screen that shows
    // the new one (found in review of snocrash #35, 2026-10-15). A late
    // answer nobody wants is closed rather than left holding sockets.
    const standIn: Signer = deferredReconnect(pref, (s) => {
      if (currentSigner === standIn) currentSigner = s
      else void s.close?.()
    })
    return standIn
  }
  if (pref?.kind === 'local' && /^[0-9a-f]{64}$/.test(pref.pubkey ?? '')) {
    // A brought key, kept encrypted: its own identity on screen, locked
    // until its password opens it. Never the generated key in its place.
    if (pref.ncryptsec) {
      // Never a plain copy beside it, however one got there.
      if (pref.nsec) saveSignerPref({ kind: 'local', pubkey: pref.pubkey, ncryptsec: pref.ncryptsec })
      const handle = lockedSigner(pref.pubkey)
      keyLocked = { handle, mode: 'unlock', ncryptsec: pref.ncryptsec }
      keyLockAtLoad = { mode: 'unlock', pubkey: pref.pubkey }
      return handle.signer
    }
    // Remembered without its key (a password was declined): asked to log in again.
    if (!pref.nsec) {
      const handle = lockedSigner(pref.pubkey)
      keyLocked = { handle, mode: 'gone' }
      keyLockAtLoad = { mode: 'gone', pubkey: pref.pubkey }
      return handle.signer
    }
  }
  if (pref?.nsec) {
    try {
      const signer = signerFromNsec(pref.nsec)
      // A key this app generated stays as it was.
      if (generatedHere(signer.pubkey)) return { ...signer, minted: true }
      // A brought key saved plain before keys were encrypted: it works now,
      // from memory, and the person is asked for a password to keep it. The
      // plain copy stays in storage only until they answer.
      keyLockAtLoad = { mode: 'set', pubkey: signer.pubkey }
      return signer
    } catch { /* corrupt */ }
  }
  return { ...localSigner(loadOrGenerateKey()), minted: true }
}

/**
 * A local key signs at once. A remote signer gets SIGN_PATIENCE_MS; if it does
 * not answer, its channel is presumed dead (the phone was in a wallet app)
 * and it is rebuilt once and asked again. A payment poll used to await this
 * forever, which left a paid invoice unrecognised until a reload.
 */
/** Remote signatures in flight: while one waits, a wake must not drop the sockets its answer arrives on. */
let pendingSigns = 0
/** Of those, a relay's AUTHs (signed with a `late`). */
let pendingAuthSigns = 0
/**
 * A wake left the signer's sockets alone for an AUTH's answer only (one in
 * flight, or given up on and still wanted late): if they are dead, the next
 * signature that is not an AUTH (a move, a HOSAKA request) drops them first,
 * so it never waits out SIGN_PATIENCE_MS on them (review of #600, round 2).
 * Any answer from the signer since says they are alive, and clears it.
 */
let wakeOwed = false
onSignerAnswered(() => { wakeOwed = false })

/**
 * The kinds whose content is a shard's payload: a shard in a bag (3330,
 * lib/hidden.ts SHARD_KIND), an object (33331, lib/hidden.ts OBJECT_KIND), an
 * avatar (11333, lib/avatar.ts AVATAR_KIND). Numbers, not imports: those
 * modules pull in half the app (store/__tests__/saveGate.test.ts checks they agree).
 */
export const SHARD_PAYLOAD_KINDS: ReadonlySet<number> = new Set([3330, 33331, 11333])

/**
 * Whether a template carries a shard's payload: one of SHARD_PAYLOAD_KINDS,
 * or any event with a `look` tag (a chest or a door, DECK-0004 §3.6). Every
 * look is a shard payload, a built-in or a sealed look's wrapper as much as a
 * workshop model, so while saving is refused every chest and door hide or
 * move waits for the reload. Deliberately broad: it lasts only until then.
 */
export function carriesShard(template: Pick<EventTemplate, 'kind' | 'tags'>): boolean {
  if (SHARD_PAYLOAD_KINDS.has(template.kind)) return true
  return template.tags.some((t) => t[0] === 'look')
}

/**
 * The identity whose signer was last found on another account, so that is
 * said once (otherAccount) and not on every refused signature, of which a
 * relay's AUTH alone brings one per socket. Cleared when the signer signs as
 * that identity again, so a later switch away is said again.
 */
let otherAccountNoticed: string | null = null

/**
 * Say, once, that the signer is on another account than `pubkey`, the
 * identity that asked it: each refusal also says so where it happened, but
 * a relay's AUTH or a background read has nowhere to say it. Not for an
 * identity no longer on screen: its late answer is nobody's business now.
 */
function otherAccount(pubkey: string): void {
  if (otherAccountNoticed === pubkey) return
  if (useCyberspace.getState().identity.pubkey !== pubkey) return
  otherAccountNoticed = pubkey
  useToast.getState().show({ label: 'SIGNER ON ANOTHER ACCOUNT', meta: 'Switch your signer back, or log in again.', mark: 'signer', sticky: true })
}

async function signEvent(template: EventTemplate, patienceMs?: number, signer: Signer = currentSigner, late?: (signed: NostrEvent) => void): Promise<NostrEvent> {
  // While the tutorial runs, a public Cyberspace event asks not to be
  // broadcast (spec §8.13, lib/noBroadcast.ts): every path signs through
  // here, so none can forget it. Never on a sealed entry, an item, a list,
  // a DM, an auth, or a template already mined.
  template = withNoBroadcast(template, signer.pubkey)
  // The last look before a movement event exists, whatever path asked for
  // it (a hop, a sidestep, BOARD, a ride, a spawn, a respawn): a deploy
  // requiring newer chain rules than this build's gets none from this tab
  // (lib/versionGate.ts). A recent answer is reused, and no answer lets it go.
  if (template.kind === ACTION_KIND) {
    const look = lookBeforeMove()
    if (!(look instanceof Promise ? await look : look)) throw new Error(VERSION_BLOCKED_MESSAGE)
    const s = useCyberspace.getState()
    const down = rowsDownRefusal(s.identity.pubkey, s.events) ?? lostRefusal(s.identity.pubkey)
    if (down) throw new Error(down)
  }
  // Likewise for an event that carries a shard (a hidden shard, an object, an
  // avatar, a chest or door wearing a look): a deploy requiring a newer
  // workshop schema gets none from this tab, which may have read the shard
  // wrongly (lib/workshopSchema.ts).
  if (carriesShard(template)) {
    const look = lookBeforeSave()
    if (!(look instanceof Promise ? await look : look)) throw new Error(SAVE_BLOCKED_MESSAGE)
  }
  // The builder tags (DECK-0009 §4, lib/terrain/builderTags.ts): the
  // player's movement action names this device's builder key, or retires
  // one, with no signature of its own. Never on a step whose id is already
  // relied on (a WALK lane fixes its tags when it is proved).
  if (!tagsFixed(template)) template = withBuilderTags(template, signer.pubkey)
  if (signer.kind === 'local') {
    // The local key computes the id and the signature itself, so its events
    // are authentic by construction, and are remembered as checked.
    const own = await signer.signEvent(template)
    verifiedSigs.add(`${own.id}:${own.sig}`)
    signedHere(own)
    if (own.kind === ACTION_KIND) { noteSigned(own); noteActionSigned(own) }
    return own
  }
  // A wake skipped for an AUTH's answer, and this is not an AUTH: drop the
  // signer's sockets now, unless another signature's answer is due on them.
  const refresh = wakeOwed && !late && pendingSigns === pendingAuthSigns && !!signer.reconnect
  if (refresh) wakeOwed = false
  pendingSigns++
  if (late) pendingAuthSigns++
  let signed: NostrEvent
  // A late answer is checked as an answer in time is, by the signer that gave it.
  const lateFrom = (by: Signer) => late && ((ev: NostrEvent): void => {
    let ok: NostrEvent
    try { ok = checkedAnswer(ev, by) } catch { return }
    late(ok)
  })
  try {
    if (refresh && signer.reconnect) {
      try {
        const fresh = await signer.reconnect()
        if (currentSigner === signer) currentSigner = fresh
        signer = fresh
      } catch { /* the signature below says why, or reconnects on its own timeout */ }
    }
    try {
      if (!late) countAsk(template)
      signed = await signWithin(signer, template, patienceMs, lateFrom(signer))
    } catch (err) {
      // A timeout, or a publish that gave up ("All promises were rejected"):
      // either way the signer's sockets are presumed dead. Drop them and ask
      // once more over fresh ones. Only then: a signer's own answer (DENY, a
      // refusal, another account) came over sockets that work, and asking
      // again was a second prompt for the one the person just turned down.
      if (!lostInTransit(err) || !signer.reconnect) throw err
      const fresh = await signer.reconnect()
      if (currentSigner === signer) currentSigner = fresh
      if (!late) countAsk(template)
      signed = await signWithin(fresh, template, patienceMs, lateFrom(fresh))
    }
  } catch (err) {
    if (err instanceof SignerAccountMismatch) otherAccount(signer.pubkey)
    // A signature this device needed (not a relay's AUTH, which is asked
    // again by itself) ran out of time with a remote signer, over fresh
    // sockets too: the chip offering LOG OUT and PAIR AGAIN comes up. Unless
    // it was waiting on a request past 65,535 bytes (signerRequestSize.ts): the
    // signer may only not handle messages that big, and its chip says so.
    else if (!late && signer.kind === 'nip46' && lostInTransit(err)) {
      if (bigSilence(err) !== null) noteBigSilent(signer.session)
      else noteSignerStuck(signer.session)
    }
    throw err
  } finally {
    pendingSigns--
    if (late) pendingAuthSigns--
  }
  const answer = checkedAnswer(signed, signer)
  if (answer.kind === ACTION_KIND) { noteSigned(answer); noteActionSigned(answer) }
  return answer
}

/**
 * Chain actions this page signed. Anything else waiting to go out came from
 * storage (a reload, an identity switched back to, another tab's save), was
 * signed before this page could look at the relays, and gets the
 * publisher's look first however few there are (publisher.ts preflight;
 * review of the per-identity LIVE switch, 2026-11-21).
 */
const signedThisPage = new Set<string>()

/** Whether this page signed the chain action `id` (signedThisPage). */
export function signedOnThisPage(id: string): boolean {
  return signedThisPage.has(id)
}

/**
 * Chain actions this page signed that have not yet become the head. What
 * opens the release gate is the action being taken, once: the same move read
 * back from storage later (a switch away and back, LIVE flipped on after it
 * was made LOCAL) is not taken again (lib/release.ts; review, 2026-11-21).
 */
const freshSigned = new Set<string>()

/**
 * Whether `id`, just become the head, is an action this page signed and has
 * not counted before; counted now, so a second time says no. The publisher
 * asks on every change of head, LIVE or LOCAL (publisher.ts).
 */
export function takeFreshHead(id: string): boolean {
  return freshSigned.delete(id)
}

/**
 * Record `id` as a chain action this page just signed, as signEvent does.
 * For a test whose fixture event stands for a move taken here: only that
 * opens the release gate (lib/release.ts).
 */
export function noteSignedOnThisPage(id: string): void {
  signedThisPage.add(id)
  freshSigned.add(id)
}

/**
 * A chain action this page just signed: recorded as signed here, as an action
 * not yet counted, and, while LIVE, as meant to go out. LIVE as it is when the
 * signature comes back, not when the move was pressed: a flip during a slow
 * remote signer's wait labels it by the newer setting, and a flip to LOCAL
 * clears the label anyway (setLive).
 */
function noteSigned(ev: NostrEvent): void {
  noteSignedOnThisPage(ev.id)
  if (useCyberspace.getState().live) noteOutbound(ev.pubkey, ev.id)
}

/**
 * Chain actions signed while LIVE, per identity, kept across reloads
 * (localStorage OUTBOUND_KEY + ':' + pubkey; a few ids, read before anything
 * else): moves meant to go out. One whose send never landed (a network blip,
 * then a reload) goes out again once the publisher has looked at the relays,
 * with no new action. Only a move made LOCAL waits for an action or PUBLISH
 * (owner, 2026-11-22: the worry was LOCAL moves sneaking out, not losing LIVE
 * moves to a blip). Pruned of what the relays already hold whenever one is
 * added; capped.
 */
const OUTBOUND_KEY = 'onosendai:outbound'
const OUTBOUND_MAX = 2000
const outbound = new Map<string, Set<string>>()

/**
 * This tab's view of `pubkey`'s outbound moves: what the record held when
 * this tab first read it (on load, or on the switch to the identity), plus
 * what this tab signed since. Another tab's later LIVE moves are its own to
 * finish, not this tab's to release (the gate's "another tab's save" row).
 */
function outboundOf(pubkey: string): Set<string> {
  let set = outbound.get(pubkey)
  if (set) return set
  set = new Set()
  try {
    const raw = localStorage.getItem(`${OUTBOUND_KEY}:${pubkey}`)
    const ids: unknown = raw ? JSON.parse(raw) : []
    if (Array.isArray(ids)) for (const id of ids) if (typeof id === 'string') set.add(id)
  } catch { /* unreadable: nothing known to be meant to go out */ }
  outbound.set(pubkey, set)
  return set
}

function noteOutbound(pubkey: string, id: string): void {
  const set = outboundOf(pubkey)
  set.add(id)
  // The record is shared with other tabs: what they added stays in it.
  let stored = new Set<string>()
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(`${OUTBOUND_KEY}:${pubkey}`) ?? '[]')
    if (Array.isArray(ids)) stored = new Set(ids.filter((x): x is string => typeof x === 'string'))
  } catch { /* unreadable: started again */ }
  stored.add(id)
  const s = useCyberspace.getState()
  if (s.identity.pubkey === pubkey) for (const known of stored) if (s.published[known] === 'ok') { stored.delete(known); set.delete(known) }
  while (stored.size > OUTBOUND_MAX) stored.delete(stored.values().next().value as string)
  try { localStorage.setItem(`${OUTBOUND_KEY}:${pubkey}`, JSON.stringify([...stored])) } catch { /* private mode: this page still knows */ }
}

/**
 * LIVE switched off for `pubkey`: nothing it signed is meant to go out any
 * more. A move whose send failed, then kept on purpose by the flip to LOCAL,
 * waits for an action or PUBLISH like any LOCAL move, after a reload too.
 * The record is the identity's, so another tab's labels go with it: its
 * blip-retried move then waits for an action after a reload, the safe way.
 */
function forgetOutbound(pubkey: string): void {
  outbound.set(pubkey, new Set())
  try { localStorage.removeItem(`${OUTBOUND_KEY}:${pubkey}`) } catch { /* private mode */ }
}

/** Whether `id` is a chain action `pubkey` signed while LIVE, on this page or before a reload (outbound). */
export function meantToGoOut(pubkey: string, id: string): boolean {
  return outboundOf(pubkey).has(id)
}

/**
 * Whether a signature failed on the way, not at the signer: it ran out of
 * time (SignerTimeout), or nostr-tools could not publish the request to any
 * of the signer's relays (Promise.any's "All promises were rejected"). Only
 * that is asked again over fresh sockets. A DENY, a refusal or a signer on
 * another account is the signer's answer: one DENY, one prompt.
 */
function lostInTransit(err: unknown): boolean {
  if (err instanceof SignerTimeout || (err instanceof Error && err.name === 'SignerTimeout')) return true
  if (typeof AggregateError !== 'undefined' && err instanceof AggregateError) return true
  return IN_TRANSIT_WORDS.test(err instanceof Error ? err.message : String(err))
}

/**
 * A remote signer's answer is checked before anything holds it (spec §8.2,
 * §8.7.3, Q4): an event whose id or signature does not verify is not
 * authentic, so it never goes onto a chain, here or on a relay. The local
 * signer computes both itself; an extension or bunker is trusted to.
 *
 * And it must be signed by the identity that asked. A remote signer signs as
 * whichever account it holds now: an extension or a bunker can be switched
 * mid-visit, and a Nostr Connect session restored on reload is never asked
 * which account it holds. Its signature checks out against its own pubkey,
 * so without this a hop, a relay's AUTH, a HOSAKA request or a profile went
 * out as somebody else, under this identity's name on screen (found porting
 * this to snocrash, review of snocrash #37).
 */
function checkedAnswer(signed: NostrEvent, signer: Signer): NostrEvent {
  if (!authentic(signed)) throw new Error('the signer returned an event whose signature does not verify, so it was not used')
  if (signed.pubkey !== signer.pubkey) {
    otherAccount(signer.pubkey)
    throw new SignerAccountMismatch()
  }
  signerHome(signer)
  signedHere(signed)
  return signed
}

/**
 * `signer` just answered as its own identity (a signature by it, or a payload
 * sealed to it that opened): it holds this account now. The notice is done
 * with, and a "not this identity" answer kept by heldBy no longer stands,
 * or a payload that truly does not open, failing within its window, would
 * be called the signer's fault and raise the notice again.
 */
function signerHome(signer: Signer): void {
  if (heldAsked?.signer === signer) heldAsked = null
  if (otherAccountNoticed === signer.pubkey) {
    otherAccountNoticed = null
    if (useToast.getState().toast?.mark === 'signer') useToast.getState().dismiss()
  }
}

/** How long a decrypt that failed waits for the signer to say which account it holds. */
const HELD_PATIENCE_MS = 10_000
/**
 * How long a "not this identity" answer stands, so a page of wraps that will
 * not open asks once, not once each. Only that answer is kept: "this
 * identity" is asked afresh each time, since a signer switched away within
 * the window would otherwise have its failures kept as unopenable.
 */
const HELD_ANSWER_MS = 30_000

/** The last answer to "which account do you hold", per signer object. */
let heldAsked: { signer: Signer; at: number; answer: Promise<string | null> } | null = null

/** The account `signer` holds now, or null when it could not say in time. */
function heldBy(signer: Signer): Promise<string | null> {
  if (heldAsked && heldAsked.signer === signer && Date.now() - heldAsked.at < HELD_ANSWER_MS) return heldAsked.answer
  const ask = signer.heldPubkey
  let timer: ReturnType<typeof setTimeout> | undefined
  const answer = ask
    ? Promise.race([
      ask().then((pk) => (typeof pk === 'string' ? pk : null), () => null),
      new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), HELD_PATIENCE_MS) }),
    ]).finally(() => clearTimeout(timer))
    : Promise.resolve(null)
  const asked = { signer, at: Date.now(), answer }
  heldAsked = asked
  void answer.then((pk) => { if (pk === signer.pubkey && heldAsked === asked) heldAsked = null })
  return answer
}

/**
 * Why a decrypt through `signer` failed, as the error to reject with. A
 * remote signer on another account cannot open what is sealed to this
 * identity, and the failure looks exactly like a payload that does not open,
 * which is kept as such (a private message is never decrypted again). So the
 * signer is asked which account it holds: this identity's, and the payload
 * truly does not open; another, and that is said (SignerAccountMismatch);
 * no answer, and it is left undecided (SignerUnconfirmed).
 */
async function decryptRefusal(signer: Signer, err: unknown): Promise<unknown> {
  if (signer.kind === 'local') return err
  if (err instanceof SignerAccountMismatch) { otherAccount(signer.pubkey); return err }
  if (err instanceof Error && err.message === NIP44_UNAVAILABLE) return err
  if (err instanceof Error && err.message === NIP04_UNAVAILABLE) return err
  const held = await heldBy(signer)
  if (held === signer.pubkey) return err
  if (held === null) return new SignerUnconfirmed()
  otherAccount(signer.pubkey)
  return new SignerAccountMismatch()
}

/**
 * The tab is back from another app. A remote signer's sockets are presumed
 * half-open and dropped now, before the first request, so the payment check
 * that follows goes out over live connections.
 */
function wakeSigner(): void {
  if (currentSigner.kind === 'local') return
  // Back from the signer's own app with a signature still pending: the answer
  // is on its way over these sockets. Dropping them now would lose it and ask
  // again, which is the second prompt for the same event. If they really are
  // dead, the pending request's timeout reconnects and asks again itself.
  if (pendingSigns > pendingAuthSigns) return
  // The same for a relay's AUTH, in flight or given up on but still wanted
  // (signWithin `late`). Only for the AUTH: if these sockets are dead, the
  // next signature that is not one drops them first (wakeOwed).
  if (pendingAuthSigns > 0 || lateSignsPending() > 0) { wakeOwed = true; return }
  wakeOwed = false
  // The fresh signer is taken only if the one that reconnected is still in
  // use: a switch of identity while it reconnected wins.
  const asked = currentSigner
  void asked.reconnect?.().then((fresh) => { if (currentSigner === asked && fresh !== asked) currentSigner = fresh }).catch(() => { /* the next signature reconnects and says why */ })
}

/**
 * RETRY, or CHECK AGAIN: a person asks the signer again on purpose. A
 * handshake that failed or never answered is given up (a stand-in's retry),
 * and the signer's sockets are dropped even while an AUTH waits on them, so
 * the request that follows goes out fresh instead of joining one lost in
 * transit. Its own late answer is still taken (relay.ts signInLate). Not
 * while a move waits on those sockets: its own timeout reconnects.
 */
onAskAgain(() => {
  if (currentSigner.kind === 'local') return
  currentSigner.retry?.()
  if (pendingSigns > pendingAuthSigns) return
  wakeOwed = false
  const asked = currentSigner
  void asked.reconnect?.().then((fresh) => { if (currentSigner === asked && fresh !== asked) currentSigner = fresh }).catch(() => { /* the request that follows says why */ })
})

/** Said while a move asks the relays again for your latest move. */
export const HEAD_RETRYING_MESSAGE = "Can't confirm your latest move; retrying."

/** BOARD while a move or a HOSAKA job holds the head. */
export const BOARD_MOVE_COMPUTING_MESSAGE = 'A move is computing. Let it finish or cancel it, then BOARD.'
/** BOARD from history or a spectation. */
export const BOARD_OWN_CHAIN_MESSAGE = 'BOARD starts from your own chain. Stop spectating or leave history first.'
/** BOARD while a choice between two chains is waiting. */
export const BOARD_CHOOSE_FIRST_MESSAGE = 'Two versions of your chain are waiting. Choose which to keep, then BOARD.'
/** BOARD on a new identity whose spawn was not signed, with no other reason given. */
export const BOARD_NO_SPAWN_MESSAGE = 'BOARD could not place you. Press BOARD again.'
/** BOARD on a new identity while its first move is signing the spawn. */
export const BOARD_FIRST_MOVE_PLACING_MESSAGE = 'Your first move is placing you. BOARD again in a moment.'
/** BOARD on a new identity the relays turned out to hold a chain for. */
export const BOARD_PLACED_BY_RELAYS_MESSAGE = 'This identity already has a chain on the relays, and you are at its head now. BOARD again from here.'
/** Said once a proof is done and before it is signed: the look at the relays. */
export const CHECKING_RELAYS_MESSAGE = 'Checking the relays.'
/** Said while a remote signer has a finished proof's event. */
export const WAITING_SIGNER_MESSAGE = 'Waiting for your signer.'
/**
 * What the move button reads while a move is in hand: what it waits on, once
 * the proof is done, or how far the proof has got.
 */
export function busyLabel(proof: { progress: number; message: string | null }): string {
  if (proof.message === WAITING_SIGNER_MESSAGE) return 'SIGNER'
  if (proof.message === CHECKING_RELAYS_MESSAGE || proof.message === HEAD_RETRYING_MESSAGE) return 'RELAYS'
  return `${Math.round(proof.progress * 100)}%`
}
/**
 * A WALK step's proof running this long shows how far it has got, on the
 * WALK button (hud/TouchControls.tsx walkBusyLabel). Most steps prove in 10
 * to 30 ms and say nothing, or the button would flicker at every step. A step
 * across a tall grid line is a tall hop: on the owner's phone at block 101
 * one crossed a 2^17 line and took 16 s, with nothing on screen to say why
 * the walk had stopped (?diag=1, 2026-12-06).
 */
export const WALK_LONG_STEP_MS = 1000
/** The WALK button's words while a long step proves, as HOP's button says them while a hop proves; null otherwise. */
export function walkBusyLabel(proof: { status: ProofStatus; progress: number; elapsedMs: number; message: string | null }): string | null {
  return proof.status === 'computing' && proof.elapsedMs >= WALK_LONG_STEP_MS ? busyLabel(proof) : null
}
/** A worker could not run on a tab an update has left behind: its file may be gone from the server. */
export const NEW_VERSION_RELOAD_MESSAGE = 'A new version of ONOSENDAI is out. RELOAD to move again.'
/** Said when the relays still could not confirm it, and the move is refused. */
export const HEAD_UNCONFIRMED_MESSAGE = "Can't confirm your latest move. Try again."
/** The same, when the signer is holding up a relay's AUTH: trying again would not help until it answers. */
export const HEAD_UNCONFIRMED_SIGNER_MESSAGE = "Can't confirm your latest move. Check your signer."
/** How many times a move asks before it refuses. */
const HEAD_CONFIRM_TRIES = 2

/**
 * Another tab of this browser moved you: its saves land in the same storage.
 * What it signed is folded in, and whatever of it is not yet published stays
 * queued (adoptChain counts what it folds as already on the relays).
 */
/** Said when another tab's move is still on its way into storage, and this tab's move waits for it. */
export const OTHER_TAB_SAVING_MESSAGE = "Another tab of yours just moved, and that move is not in this tab's saved chain yet. Try again in a few seconds."

/**
 * How long past the write pause another tab's mark may run ahead of the
 * chain before it is taken as seen anyway. A mark whose chain never lands
 * (the tab was closed or crashed inside its pause, its write failed, or its
 * IndexedDB read timed out and it writes marks only) must not refuse every
 * move until a reload (review of #536, R1): once it is this old, the move
 * goes on to the relays' confirmation, as it did before marks were checked.
 */
export const OTHER_TAB_MARK_PATIENCE_MS = 5_000

/** When a mark was written (ms), from its third field, which starts with Date.now() in base 36 (saveChain); null when it does not say. */
function markWrittenAt(mark: string): number | null {
  const third = mark.split(':')[2]
  if (!third || third.length < 8) return null
  const at = Number.parseInt(third.slice(0, 8), 36)
  return Number.isFinite(at) ? at : null
}

/** Whether a mark is still young enough that its chain may yet land: written within the pause and OTHER_TAB_MARK_PATIENCE_MS. */
function markStillLanding(mark: string | null): boolean {
  if (mark === null) return false
  const at = markWrittenAt(mark)
  if (at === null) return false
  const age = Date.now() - at
  return age >= 0 && age < chainWritePause() + OTHER_TAB_MARK_PATIENCE_MS
}

/**
 * Whether `stored` (or the chain in hand) reaches the head a mark names. A
 * mark is `length:head-id-prefix:nonce` (saveChain); one this build cannot
 * read names nothing to wait for.
 */
function reachesMark(mark: string | null, stored: { events: NostrEvent[] } | null, inHand: NostrEvent[]): boolean {
  const m = mark === null ? null : /^\d+:([0-9a-f]{16}):/.exec(mark)
  if (!m) return true
  const head = m[1]
  return inHand.some((e) => e.id.startsWith(head)) || (stored?.events.some((e) => e.id.startsWith(head)) ?? false)
}

/**
 * Read the stored chain for another tab's mark. The mark is written at once
 * and the chain behind it a moment later (lib/chainDb.ts pauses a write to
 * merge the two saves of an action), so a copy that does not yet reach the
 * mark's head is read again once that pause is over; and while it still does
 * not, the mark is not taken as seen, and the caller is told: signing now
 * would sign from the head before that tab's move, a fork (review of #536, F1).
 * Only while the mark is young (markStillLanding): an older one whose chain
 * never came is taken as seen, and the relays decide, as before (R1).
 */
async function readForMark(pubkey: string, before: string | null | undefined): Promise<{ stored: LoadedChain | null; behind: boolean }> {
  for (let attempt = 0; ; attempt++) {
    const mark = storedMark(pubkey)
    // loadChain notes the mark it read as this tab's own, before its await.
    const stored = await loadNewestChain(pubkey)
    if (reachesMark(mark, stored, useCyberspace.getState().events)) return { stored, behind: false }
    // Its chain is not coming: the mark stays seen (loadChain noted it), and the relays are asked.
    if (!markStillLanding(mark)) return { stored, behind: false }
    // Not seen after all: unless this tab saved meanwhile (its own mark then stands).
    if (knownMarks.get(pubkey) === mark) {
      if (before === undefined) knownMarks.delete(pubkey)
      else knownMarks.set(pubkey, before)
    }
    if (attempt > 0) return { stored, behind: true }
    await new Promise((r) => setTimeout(r, chainWritePause() + 300))
    if (useCyberspace.getState().identity.pubkey !== pubkey) return { stored: null, behind: false }
  }
}

/**
 * What a tab of an older build saved to the old stores since this device last
 * looked, folded in: the moves of a tab still open through a deploy, or of a
 * build taken back to the old stores for a while (lib/chainStoreVersion.ts).
 * Told by its mark, which costs nothing to compare.
 */
async function foldStaleBuild(pubkey: string): Promise<void> {
  const running = staleFolds.get(pubkey)
  if (running) return running
  if (!staleMarkUnfolded(pubkey)) return
  const fold = foldStaleBuildNow(pubkey).finally(() => { if (staleFolds.get(pubkey) === fold) staleFolds.delete(pubkey) })
  staleFolds.set(pubkey, fold)
  return fold
}

/** Per identity, the fold of what an older build saved, while it runs: every asker waits for the one fold (chainHydrated, a press). */
const staleFolds = new Map<string, Promise<void>>()

/**
 * Whether the old stores hold a save by an older build that this device has
 * not folded in yet: their mark says so, or an earlier read of them failed
 * (unreadSaveKey), which this tab's own marks since do not undo.
 */
function staleMarkUnfolded(pubkey: string): boolean {
  if (unreadSave(pubkey) !== null) return true
  const mark = storedMark(pubkey)
  return mark !== null && !mark.endsWith(':r') && markerValue(pubkey) !== mark
}

/**
 * A save of an older build the old stores could not be read for. Kept in its
 * own key, apart from the mark, because moves go on meanwhile (they sign from
 * the chain in hand, the owner's call) and their marks replace the older
 * build's: once the old stores can be read, that save is folded in, or set
 * aside as a branch when the chain has moved on past it.
 */
const unreadSaveKey = (pubkey: string): string => `onosendai:chain-unread-save:${pubkey}`
function unreadSave(pubkey: string): string | null {
  try { return localStorage.getItem(unreadSaveKey(pubkey)) } catch { return null }
}
/**
 * Whether the one thing keeping the head in hand from being vouched for is an
 * older build's save the old stores could not be read for: the chain itself
 * was read, nothing is being taken back.
 */
function onlyOlderSaveUnread(pubkey: string): boolean {
  return unreadSave(pubkey) !== null && !rowsDown.has(pubkey) && !takingBack(pubkey) && (!chainDbAvailable() || dbRead.has(pubkey))
}

/** Identities told on this page that an older save could not be read. */
const unreadSaid = new Set<string>()

/**
 * The fold itself. The mark is taken as seen only once the old stores have
 * answered: a read that failed or ran out folds nothing for sure, so the next
 * load or press reads them again instead of signing from a head they are past.
 */
async function foldStaleBuildNow(pubkey: string): Promise<void> {
  const mark = storedMark(pubkey)
  const local = loadChain(pubkey, true)
  const kept = await readStoredChain(pubkey)
  const answered = kept !== 'unreadable' && kept !== 'timeout'
  const stored = furtherCopy(local, answered && kept ? chainFrom(pubkey, kept, true) : null)
  // Nothing of this identity's in hand to fold into (switched away and back,
  // its rows not read yet): nothing is folded, so nothing is taken as seen,
  // and the read that brings the chain back folds it in (hydrateChain).
  const s = useCyberspace.getState()
  if (s.identity.pubkey !== pubkey || s.events.length === 0 || s.events[0].pubkey !== pubkey) return
  if (!answered) {
    try { if (unreadSave(pubkey) === null) localStorage.setItem(unreadSaveKey(pubkey), mark ?? '') } catch { /* tried again next read anyway */ }
    if (!unreadSaid.has(pubkey)) {
      unreadSaid.add(pubkey)
      console.warn('[chain] the old stores could not be read for a save of an older build: moves go on from the chain in hand, and the read is tried again')
      useToast.getState().show({ label: 'OLDER SAVE COULD NOT BE READ', meta: 'Moves go on from here. It keeps trying.', mark: 'block' })
    }
    if (stored) takeInStored(pubkey, stored)
    return
  }
  const took = stored ? takeInStored(pubkey, stored) : true
  // The chain moved on past a save that could not be read before: kept as a branch set aside, not lost.
  if (!took && stored && unreadSave(pubkey) !== null) {
    console.warn('[chain] a save of an older build, unreadable until now, parted ways with the chain since: it is set aside as a branch')
    void setAsideRows(pubkey, { events: stored.events, published: stored.published, stats: { ...stored.stats }, held: stored.held === true, savedAt: stored.savedAt ?? 0 })
  }
  try { localStorage.removeItem(unreadSaveKey(pubkey)) } catch { /* private mode */ }
  setMarker(pubkey, mark)
}

/**
 * Another tab's moves this one took from the store before any relay had them. That tab sends them, and this one hears no
 * answer: a relay bringing one is how it learns that it went out (adoptChain).
 */
const otherTabUnsent = new Set<string>()

/** Take in what storage holds beyond the chain in hand. True when it was something another tab can have done. */
function takeInStored(pubkey: string, stored: { events: NostrEvent[]; published: string[] }): boolean {
  const s = useCyberspace.getState()
  if (s.identity.pubkey !== pubkey || s.events.length === 0) return true
  const have = new Set(s.events.map((e) => e.id))
  const extra = stored.events.filter((e) => !have.has(e.id))
  if (extra.length === 0) return true
  // Only what another tab can have done: moved on from this tab's head (the
  // stored chain holds every event this tab holds), or respawned (a newer
  // spawn). Storage that disagrees in any other way is not taken on trust
  // here; what was published is on the relays, and confirmHead asks them.
  const storedIds = new Set(stored.events.map((e) => e.id))
  const movedOn = s.events.every((e) => storedIds.has(e.id))
  const respawned = stored.events[0].id !== s.genesisId && stored.events[0].created_at > s.events[0].created_at
  if (!movedOn && !respawned) return false
  // A fold takes what it folds as on the relays, and saves at once. Here that
  // is not so: what storage holds and no relay has took no relay's word, and
  // in rows an acknowledgement once written is never taken back. So the fold
  // saves nothing, and the one save below says what is really on the relays.
  const onRelays = new Set(stored.published)
  foldingStored.add(pubkey)
  try { foldNow(extra) } finally { foldingStored.delete(pubkey) }
  const now = useCyberspace.getState()
  const queued = extra.filter((e) => !onRelays.has(e.id) && now.published[e.id] === 'ok')
  const published = queued.length === 0 ? now.published : withStatuses(now.published, queued.map((e) => [e.id, 'queued'] as const))
  // What no relay has goes back to 'queued' here: the kept unsent list must be read again (lib/unsent.ts).
  forgetUnsent()
  if (queued.length > 0) useCyberspace.setState({ published })
  for (const e of queued) otherTabUnsent.add(e.id)
  if (now.events[0]?.pubkey === pubkey) saveChain(now.events, published, now.chain)
  return true
}

/** Identities whose fold of another copy is under way: the fold's own save waits for the one that knows what is on the relays (takeInStored). */
const foldingStored = new Set<string>()

/** Said when another tab's move committed first, and this tab's move was taken back before anything was sent. */
export const OTHER_TAB_FIRST_MESSAGE = 'Another tab of yours moved first. This move was not sent. Re-aim from where you are now.'

/**
 * A relay brought another tab's move before the store had said that it goes on, and the player was asked to choose. With
 * that tab's moves in hand there is nothing left to choose, unless the relays have others too (lib/branchConflict.ts).
 */
function endChoice(pubkey: string): void {
  const { chainConflict: asked, events, published } = useCyberspace.getState()
  if (asked?.kind !== 'branch') return
  // This tab's own move that lost is no part of it: folded in, its mark would keep the take-back from ending, and what
  // it means that a relay has it too is said there (endTakeBack).
  const brought = asked.relayEvents.filter((e) => !chainLost(pubkey, e.id))
  if (findDivergence(events, published, brought)) return
  useCyberspace.setState({ chainConflict: null })
  useCyberspace.getState().adoptChain(brought)
}

/**
 * The rows and the chain in hand disagree, and the rows are the order things
 * committed in: another tab won. The rows go in hand. What this tab holds
 * beyond them that a relay already has is folded back in as from the relays.
 * What no relay has was signed from a head that is gone, and sending it would
 * fork the chain, so it is set aside, signed, unsent, and said so. Null when
 * nothing of this tab's was taken back.
 */
function reconcileWithRows(pubkey: string, read: ChainRead): { taken: boolean; message: string | null } {
  flushMarksUnsaved(pubkey)
  noteCommitted(pubkey, read.events.map((e) => e.id), read.published)
  const s = useCyberspace.getState()
  if (s.identity.pubkey !== pubkey) return { taken: false, message: null }
  const fromDb = chainFrom(pubkey, read, true)
  if (!fromDb) return { taken: false, message: null }
  // The rows still end in moves that were set aside: the tab that set them aside has not saved the line that goes on
  // yet. In hand here, that is this tab, and it is saved now. Otherwise the rows are read again until it is.
  const gone = asideOf(pubkey, read.events.filter((e) => s.published[e.id] !== 'ok'))
  if (gone.length > 0) {
    const mine = new Set(s.events.map((e) => e.id))
    const rows = new Set(read.events.map((e) => e.id))
    const onIt = gone.some((e) => mine.has(e.id)) || asideOf(pubkey, s.events.filter((e) => s.published[e.id] !== 'ok')).length > 0
    if (onIt || s.events.every((e) => rows.has(e.id))) {
      // What this tab made on such a line goes aside with it now: it may be gone before the rows are as they will be.
      const after = s.events.filter((e) => !rows.has(e.id) && s.published[e.id] !== 'ok')
      if (onIt && asideOf(pubkey, after).length < after.length) void setAsideRows(pubkey, { events: after, published: [], stats: {}, held: false, savedAt: Date.now() })
      return { taken: false, message: TAKING_BACK_MESSAGE }
    }
    // Not that alone says that this tab's line is the one that goes on: the rows may have more that was not set aside,
    // or that a relay has. Then it is chosen as at a load. Not when this tab respawned since, which ends that chain.
    const state = whatWentOut(pubkey)
    const from = read.events.findIndex((e) => e.id === gone[0].id)
    const respawned = s.events[0].id !== read.events[0].id && newestSpawn([read.events[0], s.events[0]], pubkey)?.id === s.events[0].id
    if (!respawned && read.events.some((e, i) => !mine.has(e.id) && (i < from || state(e.id) === 'confirmed'))) return chooseHere(pubkey, read)
    // What the rows hold beyond the line in hand, a move made in another tab since too, is set aside before they are written over.
    const over = read.events.filter((e) => !mine.has(e.id))
    markAside(pubkey, over, true)
    void setAsideRows(pubkey, { events: over, published: read.published.filter((id) => !mine.has(id)), stats: {}, held: false, savedAt: Date.now() }, true)
    winsOverRows(pubkey)
    lostOut.delete(pubkey)
    saveChain(s.events, s.published, s.chain, s.held)
    return { taken: true, message: null }
  }
  const recorded = new Set(read.events.map((e) => e.id))
  const ours = s.events.filter((e) => !recorded.has(e.id))
  const unsent = ours.filter((e) => s.published[e.id] !== 'ok')
  // What of this tab's may be on the relays already: sent, on its way, or let go before it landed.
  const mayBeOut = ours.filter((e) => s.published[e.id] === 'ok' || s.published[e.id] === 'sending' || wentOut(pubkey, e.id))
  // With no room for this tab's move, another tab's from the same place was saved first. Not known to be out too, it is no
  // fork: which line goes on is chosen as at a load, and the relays are asked when this device cannot tell.
  if (mayBeOut.some((e) => s.published[e.id] === 'ok' || handedHere(e.id)) && saveRefused(pubkey) && s.events[0].id === read.events[0].id && !oneLine(pubkey, read.events.concat(ours))) {
    const mine = new Set(s.events.map((e) => e.id))
    const state = whatWentOut(pubkey)
    // A relay is known to have both sides only when each has a confirmed move.
    const oursOut = ours.some((e) => state(e.id) === 'confirmed' || s.published[e.id] === 'ok')
    const theirsOut = read.events.some((e) => !mine.has(e.id) && state(e.id) === 'confirmed')
    if (!oursOut || !theirsOut) return chooseHere(pubkey, read)
  }
  const have = new Set(s.events.map((e) => e.id))
  // What a relay has and follows the rows' last move stays on the chain, though the commit it was in lost.
  const goOn: NostrEvent[] = []
  for (const e of ours) if (s.published[e.id] === 'ok' && actionLink(e)?.previousId === (goOn.at(-1) ?? read.events.at(-1))?.id) goOn.push(e)
  if (unsent.length > 0) void setAsideRows(pubkey, { events: s.events, published: s.events.filter((e) => s.published[e.id] === 'ok').map((e) => e.id), stats: { ...s.chain }, held: s.held, savedAt: chainAt.get(pubkey)?.at ?? 0 }, false, new Set(goOn.map((e) => e.id)))
  putInHand(pubkey, fromDb, have)
  for (const e of fromDb.events) if (!have.has(e.id) && useCyberspace.getState().published[e.id] !== 'ok') otherTabUnsent.add(e.id)
  chainAt.delete(pubkey)
  endChoice(pubkey)
  // A lost action is not folded back before the take-back is over: its mark would keep that from ending.
  foldNow(ours.filter((e) => s.published[e.id] === 'ok' && !chainLost(pubkey, e.id)))
  if (endTakeBack(pubkey, read, mayBeOut)) return { taken: true, message: CHAIN_HELD_MESSAGE }
  // Nothing of this tab's that may be out leaves the rows' line: what a relay has of it goes on from there.
  if (goOn.length > 0 && !takingBack(pubkey)) { relayHas(pubkey, goOn); foldNow(goOn) }
  if (unsent.length === 0) return { taken: true, message: null }
  console.warn(`[chain] another tab moved first: ${unsent.length} action(s) of this tab were set aside, unsent`)
  useCyberspace.setState({ proof: { ...IDLE_PROOF, status: 'infeasible', message: OTHER_TAB_FIRST_MESSAGE } })
  return { taken: true, message: OTHER_TAB_FIRST_MESSAGE }
}

/**
 * Which line goes on, the rows' or the one in hand, is chosen as at a load, at once: no save of this tab's comes between
 * the read and the choice. What is in hand is kept in the spare key first, should the relays have to be asked.
 */
function chooseHere(pubkey: string, read: ChainRead): { taken: boolean; message: string | null } {
  const s = useCyberspace.getState()
  const rows = new Set(read.events.map((e) => e.id))
  // Nothing in hand has lost before the choice.
  winsOverRows(pubkey)
  lostOut.delete(pubkey)
  writeTail(pubkey, s.events.filter((e) => !rows.has(e.id)), s.events, (id) => s.published[id] === 'ok')
  takeRows(pubkey, read, null, s.events)
  if (askingRelays(pubkey)) return { taken: true, message: ASKING_RELAYS_MESSAGE }
  const now = useCyberspace.getState()
  if (now.events[0]?.pubkey === pubkey) saveChain(now.events, now.published, now.chain, now.held)
  return { taken: true, message: now.prevEventId === s.prevEventId ? null : OTHER_TAB_FIRST_MESSAGE }
}

/**
 * Per identity, the lost actions that may already be on the relays
 * (lib/chainStore.ts onChainLost), until the rows are in hand to compare.
 */
const lostOut = new Map<string, Set<string>>()

/**
 * The rows are in hand after another tab moved first, and nothing that lost
 * is: a take-back is done. An action of this tab that may be on the relays,
 * is not in the rows and does not carry them on in one line is the other side
 * of a fork the relays may already hold: then nothing more goes out from this
 * tab, and the person is told. `candidates` are this tab's actions the rows
 * lack that may be out; lostOut adds those a lost commit named. True when it held.
 */
function endTakeBack(pubkey: string, read: ChainRead, candidates: NostrEvent[] = []): boolean {
  if (useCyberspace.getState().events.some((e) => chainLost(pubkey, e.id))) return false
  if (takingBack(pubkey)) tookBack(pubkey)
  const named = lostOut.get(pubkey) ?? new Set<string>()
  lostOut.delete(pubkey)
  const recorded = new Set(read.events.map((e) => e.id))
  const known = new Set(candidates.map((e) => e.id))
  const out = candidates.filter((e) => !recorded.has(e.id))
  // A named action this tab no longer holds cannot be compared, and may be anywhere.
  const unseen = [...named].filter((id) => !recorded.has(id) && !known.has(id))
  const outside = unseen.length > 0 || (out.length > 0 && !oneLine(pubkey, read.events.concat(out)))
  if (!outside) return false
  holdChain(pubkey)
  console.warn('[chain] another tab moved first while this tab\'s actions were on their way to the relays: the chain may have forked, and this tab sends nothing more')
  useCyberspace.setState({ proof: { ...IDLE_PROOF, status: 'infeasible', message: CHAIN_HELD_MESSAGE } })
  useToast.getState().show({ label: 'CHAIN MAY HAVE FORKED', meta: 'Another tab moved first while this one was sending. Nothing more goes out from here. Reload.', mark: 'block', sticky: true, reload: true })
  return true
}

/**
 * Before a move, in rows: the record says at once whether another tab
 * committed since this tab last looked. Nothing here waits for a chain to
 * land, because the record only ever names what has landed, whole. A record
 * that cannot be read proves nothing, and the relays are asked, as ever; the
 * commit itself still refuses a head that is gone.
 */
async function foldRowsOfOtherTabs(pubkey: string): Promise<string | null> {
  await foldStaleBuild(pubkey)
  // Another tab set the head aside: nothing is signed onto it.
  const at = useCyberspace.getState()
  if (at.identity.pubkey === pubkey && at.published[at.prevEventId] !== 'ok' && takenBackAsAside(pubkey, at.prevEventId)) return TAKING_BACK_MESSAGE
  const record = await rowsHead(pubkey)
  if (record === null || record === 'unreadable') return null
  const known = committedHead(pubkey)
  if (record.headId === known.headId && record.length === known.length) return null
  const read = await readRows(pubkey)
  if (read === null || read === 'unreadable' || read === 'timeout') return null
  if (useCyberspace.getState().identity.pubkey !== pubkey) return null
  flushMarksUnsaved(pubkey)
  noteCommitted(pubkey, read.events.map((e) => e.id), read.published)
  markedHead.set(pubkey, read.headId)
  // Moves another tab set aside and has not written over yet are not taken in (reconcileWithRows).
  const relayed = new Set(read.published)
  if (asideOf(pubkey, read.events.filter((e) => !relayed.has(e.id))).length > 0) return reconcileWithRows(pubkey, read).message
  if (takeInStored(pubkey, read)) return endTakeBack(pubkey, read) ? CHAIN_HELD_MESSAGE : null
  return reconcileWithRows(pubkey, read).message
}

/** How long the first take-back retry waits; it doubles to TAKE_BACK_MAX_MS. */
const TAKE_BACK_RETRY_MS = 1_000
const TAKE_BACK_MAX_MS = 30_000

/**
 * A commit lost: another tab's landed first. The lost actions were refused
 * the moment the answer came (lib/chainStore.ts), so this only puts the rows in
 * hand. A read that fails is tried again until one lands; meanwhile no move is
 * signed, nothing is sent, and the person is told. A switch to another
 * identity ends the tries: the load of this one reads its rows afresh.
 */
function takeBackLost(pubkey: string, attempt: number): void {
  void readRows(pubkey).then((read) => {
    if (!takingBack(pubkey) || useCyberspace.getState().identity.pubkey !== pubkey) return
    if (read !== null && read !== 'unreadable' && read !== 'timeout' && reconcileWithRows(pubkey, read).taken && !takingBack(pubkey)) return
    if (attempt === 0) {
      console.warn('[chain] another tab moved first, and the chain could not be read back yet: nothing is signed or sent until it is')
      useCyberspace.setState({ proof: { ...IDLE_PROOF, status: 'infeasible', message: TAKING_BACK_MESSAGE } })
      useToast.getState().show({ label: 'CHAIN HELD', meta: 'Another tab moved first. Reading the chain again. Reload if this stays.', mark: 'block', sticky: true, reload: true })
    }
    setTimeout(() => takeBackLost(pubkey, attempt + 1), Math.min(TAKE_BACK_RETRY_MS * 2 ** attempt, TAKE_BACK_MAX_MS))
  })
}

/**
 * Said, quietly, when this device's store stopped answering a commit (lib/chainStore.ts onChainStuck): moves go to
 * the relays without it until it answers again, and the chip goes then. Until 2026-12-20 it held every move, unsent,
 * behind a sticky CHAIN HELD with RELOAD (a player's report: "randomly stops publishing moves"). Nothing waits on it
 * now, so it is a passing chip: no RELOAD, no instruction.
 */
const STORE_STUCK_LABEL = 'SAVING LOCALLY PAUSED'
const STORE_STUCK_META = 'Moves still go to the relays.'
function sayStoreStuck(): void {
  useToast.getState().show({ label: STORE_STUCK_LABEL, meta: STORE_STUCK_META, mark: 'device' })
}
onChainStuck((pubkey, stuck) => {
  if (useCyberspace.getState().identity.pubkey !== pubkey) return
  if (stuck) { sayStoreStuck(); return }
  if (useToast.getState().toast?.meta === STORE_STUCK_META) useToast.getState().dismiss()
})

onChainResave((pubkey) => {
  const s = useCyberspace.getState()
  if (s.identity.pubkey !== pubkey || s.events[0]?.pubkey !== pubkey) return false
  saveChain(s.events, s.published, s.chain, s.held)
  return true
})

onChainLost((pubkey, out) => {
  if (out.length > 0) lostOut.set(pubkey, new Set([...(lostOut.get(pubkey) ?? []), ...out]))
  takeBackLost(pubkey, 0)
})

onRival((pubkey) => { void chooseAgain(pubkey, 0) })

onChainRefused((pubkey, quota) => {
  if (useCyberspace.getState().identity.pubkey !== pubkey) return
  useToast.getState().show(quota
    ? { label: 'STORAGE FULL', meta: 'Your moves stay in this tab. Free up space, or stay LIVE.', mark: 'block', sticky: true }
    : { label: 'CHAIN NOT SAVED', meta: 'Your moves stay in this tab. It keeps trying.', mark: 'block', sticky: true })
})

async function foldOtherTabs(pubkey: string): Promise<string | null> {
  if (useCyberspace.getState().events.length === 0) return null
  if (rowsWanted() && inRows(pubkey)) return foldRowsOfOtherTabs(pubkey)
  // Only when another tab has saved since this one last wrote or read the
  // chain: comparing the mark costs nothing, and reading, hashing and
  // rebuilding a long saved chain before every move cost about 190 ms on a
  // 2,000-event chain (review of #236). With no mark (an older build saved
  // it), the chain is read as before.
  const mark = storedMark(pubkey)
  const before = knownMarks.get(pubkey)
  if (mark !== null && before === mark) return null
  // Both stores: the other tab's chain may have outgrown localStorage, and
  // then only IndexedDB has its save (lib/chainDb.ts).
  // loadChain notes the mark it read, before the await; set again after it,
  // it could overwrite the newer mark of a save this tab made meanwhile.
  const { stored, behind } = await readForMark(pubkey, before)
  if (behind) return OTHER_TAB_SAVING_MESSAGE
  if (stored) takeInStored(pubkey, stored)
  return null
}

/**
 * Confirm this device holds the identity's live head before a chain action
 * is signed (arkinox's ruling of 2026-10-08, normative in the spec): a
 * client that signs from a stale head forks the chain, and a fork ends it.
 * Another tab's saves and the relays' answers are folded in first; the
 * caller then compares the head with the one it meant to extend. Null when
 * confirmed: the canonical relay answered, and every relay that holds this
 * chain answered or 2.5 s passed since the requests went out; or, the
 * canonical relay silent, another configured relay answered holding the
 * newest event already on the relays (chains.ts confirmChainEvents, option
 * B and the ruling on the slow-relay grace). The refusal's words when
 * nothing counted after HEAD_CONFIRM_TRIES asks (`retrying` runs before each
 * ask after the first), and the move is then refused rather than signed
 * blind: offline, slow relays, or a chain returned with a hole.
 * STALE_CONFIRMATION when a respawn or an identity switch landed meanwhile.
 * A spawn needs none of this, since nothing can follow a spawn signed a
 * moment ago.
 */
/**
 * What confirmHead returns when a respawn or an identity switch landed while
 * it waited: the action it was confirming belongs to a chain that is gone,
 * and its caller ends without a word. It writes nothing to the panel, which
 * belongs to whatever the new chain is doing now, and it never lifts the one
 * proof at a time guard of a proof that started since (verification of
 * #236, finding 5).
 */
export const STALE_CONFIRMATION: unique symbol = Symbol('stale confirmation')

/** Bumped by a respawn and an identity switch: an older value marks a waiter from a chain that is gone. */
let chainEpoch = 0

/**
 * What the standing subscription on each relay (lib/ownWatch.ts) says of the
 * head in hand, read with no question to any relay (owner's ruling of
 * 2026-11-22):
 *
 * | Answer | When |
 * |---|---|
 * | 'holds' | a pinned relay (on every device's list, the canonical relay first) is current: its subscription open, caught up to its EOSE since it last opened, its socket heard from lately; and every move any relay delivered, current or not, is in the chain in hand |
 * | 'quiet' | all else holds, but no pinned relay is current: after a pause, one round trip for a frame may make one so (freshenOwnWatch) |
 * | 'ask' | anything else: a move delivered that is not in hand (another device's, to catch up first), the page's first look not answered, a held chain or a conflict, no watch |
 *
 * A relay only this device lists vouches for nothing: other devices may never
 * publish there. Anything but 'holds' sends the move to the relays as before,
 * which holds it without an answer.
 */
export function standingHead(pubkey: string): 'holds' | 'quiet' | 'ask' {
  return standingHeadWhy(pubkey).answer
}

/**
 * standingHead's answer, and which of its conditions decided it: the diagnostics count the reasons
 * (lib/walkLaneStats.ts `look:why`), since every 'ask' is a question to the relays on that step (diag of
 * 2026-12-06: one per step at block 101, and nothing said why).
 */
function standingHeadWhy(pubkey: string): { answer: 'holds' | 'quiet' | 'ask'; why: string } {
  const relays = ownWatchState(pubkey)
  if (!relays) return { answer: 'ask', why: 'no-watch' }
  const s = useCyberspace.getState()
  if (s.identity.pubkey !== pubkey) return { answer: 'ask', why: 'other-identity' }
  if (s.held) return { answer: 'ask', why: 'held' }
  if (s.chainConflict) return { answer: 'ask', why: 'conflict' }
  // The page's first look at the chain (COMPARING WITH RELAYS) has answered:
  // until then, or while it could not, the move asks the relays itself.
  if (s.chainSync?.pubkey !== pubkey || s.chainSync.status !== 'done') return { answer: 'ask', why: 'first-look' }
  const events = s.events
  const inHand = (id: string): boolean => {
    for (let i = events.length - 1; i >= 0; i--) if (events[i].id === id) return true
    return false
  }
  if (unexplainedMoves(pubkey, inHand) !== 0) return { answer: 'ask', why: 'moves-not-in-hand' }
  if (relays.some((r) => r.current && r.pinned)) return { answer: 'holds', why: 'holds' }
  return { answer: 'quiet', why: relays.some((r) => r.pinned) ? 'pinned-not-current' : 'no-pinned' }
}

async function confirmHead(retrying: () => void): Promise<string | null | typeof STALE_CONFIRMATION> {
  const pubkey = useCyberspace.getState().identity.pubkey
  const epoch = chainEpoch
  // A stretch of the chain another device published is still being fetched:
  // nothing is signed until it is whole and adopted (chainCatchUp). Said at
  // once, before any wait, and again after one.
  const catching = catchUpMessage()
  if (catching) return catching
  // The page's own look at the relays is still out (COMPARING WITH RELAYS):
  // this move waits for it, so it starts from what it brings rather than
  // racing it, and then checks here and asks the relays as always below.
  // First, so another tab's move made during the wait is still read.
  // Only when it is out: an await with nothing to wait for would put the
  // saved-chain check's own word on the panel a tick late.
  if (chainSyncOut(pubkey)) {
    await chainSyncSettled(pubkey)
    if (chainEpoch !== epoch) return STALE_CONFIRMATION
    const caught = catchUpMessage()
    if (caught) return caught
  }
  const here = await headCheckedHere()
  if (here) return here
  // The standing subscriptions first (owner's ruling of 2026-11-22): every
  // relay that is current has already delivered every move it holds, so when
  // none of them delivered one this chain does not hold, there is nothing
  // newer, without asking again. Otherwise (no relay current, a move not in
  // hand, a catch-up out) the relays are asked as below.
  // After a pause the pinned relays may only be quiet: one round trip for a frame from each (no events), then read.
  const first = standingHeadWhy(pubkey)
  let standing = first.answer
  if (standing === 'quiet') {
    await freshenOwnWatch(pubkey)
    if (chainEpoch !== epoch) return STALE_CONFIRMATION
    standing = standingHead(pubkey)
  }
  // For the diagnostics: why this look asked the relays, or did not (first answer, then after a freshen).
  if (countingLanes()) laneRecord(`look:${first.why}${first.answer === 'quiet' ? `>${standing}` : ''}`, 0)
  if (standing === 'holds') {
    relaysConfirmed.add(pubkey)
    vouch(pubkey)
    if (rowsWiped.has(pubkey)) void recoverWiped(pubkey)
    return null
  }
  // No confirmation is reused, however recent (arkinox, 2026-10-08): another
  // device can move in the second between two looks, and only a fresh answer
  // makes the relay's silence mean "nothing newer".
  for (let i = 0; i < HEAD_CONFIRM_TRIES; i++) {
    if (chainEpoch !== epoch) return STALE_CONFIRMATION
    if (i > 0) retrying()
    const now = useCyberspace.getState()
    if (now.identity.pubkey !== pubkey) return HEAD_UNCONFIRMED_MESSAGE
    // Only what is new since the newest event the relays already hold, and
    // on the second ask over a fresh socket: a silent or unauthenticated one
    // is replaced, not asked again (review of #236).
    const anchor = newestEventOnRelays(now.events, now.published)
    const got = await confirmChainEvents(pubkey, now.genesisId || undefined, now.events, { since: anchor?.created_at, anchorId: anchor?.id, reconnect: i > 0 }).catch(() => null)
    if (chainEpoch !== epoch) return STALE_CONFIRMATION
    if (useCyberspace.getState().identity.pubkey !== pubkey) return HEAD_UNCONFIRMED_MESSAGE
    if (got) {
      relaysConfirmed.add(pubkey)
      // The relays answered: CHAIN NOT CHECKED no longer says what is so.
      const sync = useCyberspace.getState().chainSync
      if (sync?.pubkey === pubkey && sync.status === 'unreachable') useCyberspace.setState({ chainSync: { pubkey, status: 'done' } })
      foldNow(got)
      // The relays answered for the head: what the spare key brought back may go (a fork against them stops the drain itself).
      vouch(pubkey)
      if (rowsWiped.has(pubkey)) void recoverWiped(pubkey)
      return null
    }
  }
  // Only the relays this chain lives on: another relay's refusal is not this move's (review of #570).
  return signerWaiting(chainHolders(pubkey)) ? HEAD_UNCONFIRMED_SIGNER_MESSAGE : HEAD_UNCONFIRMED_MESSAGE
}

/** Said while a move waits for the page's first look at the relays (chainSyncSettled). */
export const CHAIN_SYNC_MESSAGE = 'Comparing the chain with the relays.'
/**
 * The longest a move waits for the page's own look at the relays. That look
 * pages through as much of the chain as is new, and a relay that hangs costs
 * it seconds per question; after this the move asks for itself
 * (confirmHead), which refuses rather than signs when no relay answers.
 */
export const CHAIN_SYNC_WAIT_MS = 15_000

/**
 * Resolves once the self-check of this page for `pubkey` is no longer out
 * (store chainSync, lib/selfSync.ts), or CHAIN_SYNC_WAIT_MS passed, or the
 * identity changed. While it waits, a panel with nothing else to say, or
 * only CHECKING_RELAYS_MESSAGE, says CHAIN_SYNC_MESSAGE.
 */
/** Whether the page's own look at the relays for `pubkey` is out now (store chainSync). */
function chainSyncOut(pubkey: string): boolean {
  const s = useCyberspace.getState()
  return s.identity.pubkey === pubkey && s.chainSync?.pubkey === pubkey && s.chainSync.status === 'checking'
}

async function chainSyncSettled(pubkey: string): Promise<void> {
  // A catch-up opening ends the wait too: it says why the move waits (confirmHead).
  const out = (): boolean => chainSyncOut(pubkey) && catchUpMessage() === null
  if (!out()) return
  const said = useCyberspace.getState().proof
  const speak = said.message === null || said.message === CHECKING_RELAYS_MESSAGE
  if (speak) useCyberspace.setState({ proof: { ...said, message: CHAIN_SYNC_MESSAGE } })
  await new Promise<void>((resolve) => {
    let stop = (): void => {}
    const timer = setTimeout(() => { stop(); resolve() }, CHAIN_SYNC_WAIT_MS)
    stop = useCyberspace.subscribe(() => { if (!out()) { clearTimeout(timer); stop(); resolve() } })
  })
  const now = useCyberspace.getState().proof
  if (speak && now.message === CHAIN_SYNC_MESSAGE) useCyberspace.setState({ proof: { ...now, message: said.message } })
}

/**
 * The part of confirmHead that asks no relay: the whole saved chain read in
 * (the hydration hold), its signatures checked, so nothing is signed onto a
 * chain until every event of it is known to be authentic, and another tab's
 * move taken in (foldOtherTabs). Null when none of them refuses. Every
 * confirmHead runs it first; a WALK step runs only this before its proof
 * (arkinox, 2026-10-31), and the whole confirmHead before it is signed.
 */
async function headCheckedHere(): Promise<string | null | typeof STALE_CONFIRMATION> {
  const pubkey = useCyberspace.getState().identity.pubkey
  const epoch = chainEpoch
  const cut = await signaturesChecked(pubkey)
  if (chainEpoch !== epoch) return STALE_CONFIRMATION
  if (cut) return cut
  const otherTab = await foldOtherTabs(pubkey)
  if (chainEpoch !== epoch) return STALE_CONFIRMATION
  return otherTab
}

/**
 * The created_at of the newest event of `events` the relays already hold
 * (published, or adopted from them), or undefined when none is: the second
 * a confirmation asks from. In the usual case that is the head's. When the
 * head is not published yet (LOCAL, offline, queued) it is earlier, so a move
 * another device published meanwhile, from the last shared event on, is
 * still found.
 */
export function newestOnRelays(events: NostrEvent[], published: Record<string, PublishStatus>): number | undefined {
  return newestEventOnRelays(events, published)?.created_at
}

/**
 * The newest event of `events` the relays already hold, itself: what a
 * confirmation asks from (its created_at) and what an answer must hold to
 * show the relay really holds this chain (its id; chains.ts
 * confirmChainEvents `anchorId`).
 */
export function newestEventOnRelays(events: NostrEvent[], published: Record<string, PublishStatus>): NostrEvent | undefined {
  // From the head back, as far as an earlier event could be as new (lib/newestOnRelays.ts).
  return newestOnRelaysOf(events, published)
}

/** Said while a chain action waits for the saved chain's signatures to be checked. */
export const SIG_CHECK_MESSAGE = 'Checking the signatures of your saved chain.'

/** A performance mark, for measuring boot; nothing where there is no performance API. */
function mark(name: string): void {
  try { performance.mark(name) } catch { /* no performance API */ }
}

/**
 * The background signature check of a saved chain, while it runs: whose
 * chain, and the words to refuse a waiting action with if it cut the chain
 * (null when every signature verified).
 */
let sigCheck: { pubkey: string; done: Promise<string | null> } | null = null

/**
 * Check a saved chain's signatures off the main thread (lib/sigCheck.ts),
 * after it has been drawn unchecked (loadChain with `later`). Every
 * signature that verifies joins the memo; at the first one that does not,
 * the chain is cut there as loadChain would have cut it (cutInauthentic).
 * Chain actions wait for it (signaturesChecked).
 */
function startSignatureCheck(pubkey: string, unchecked: NostrEvent[]): void {
  // Compact actions come only from this device's own stores, here as in
  // authentic: trusted, never handed to the signature check, which would call
  // them forged and cut the chain there with every move after it, unsent ones
  // too (review of #1033, M2: the rows switched off, or a build on version 1).
  if (unchecked.some((e) => isSlim(e))) {
    for (const e of unchecked) if (isSlim(e)) verifiedSigs.add(sigKey(e))
    unchecked = unchecked.filter((e) => !isSlim(e))
  }
  // A check of this identity's chain already running (the load's, when
  // IndexedDB then brings more of the chain) goes on, and chain actions wait
  // for both.
  const running = sigCheck?.pubkey === pubkey ? sigCheck.done : null
  if (unchecked.length === 0) {
    if (running) return
    sigCheck = null
    mark('onosendai:chain-verified')
    return
  }
  const entry: { pubkey: string; done: Promise<string | null> } = { pubkey, done: Promise.resolve(null) }
  const own = checkSignatures(unchecked).then((bad) => {
    const badKeys = new Set(unchecked.filter((e) => bad.has(e.id)).map(sigKey))
    for (const e of unchecked) if (!badKeys.has(sigKey(e))) verifiedSigs.add(sigKey(e))
    return badKeys.size === 0 ? null : cutInauthentic(pubkey, badKeys)
  })
  entry.done = (running ? Promise.all([running, own]).then(([a, b]) => a ?? b) : own).then((cut) => {
    if (sigCheck === entry) sigCheck = null
    mark('onosendai:chain-verified')
    return cut
  })
  sigCheck = entry
}

/**
 * The rows a check of the chain's rows covers, by id, as the check read them:
 * nothing else needs to check them (putInHand), and what the check finds comes
 * from the rows themselves. Only those exact bytes: a copy under the same id
 * that differs in any field (another signature of it, a row rewritten since) is
 * not what was checked, and is checked like any other.
 */
const coveredByRows = new Map<string, NostrEvent>()
/** The identity whose rows coveredByRows holds: a switch clears it, so it never grows across identities. */
let coveredFor: string | null = null

/** For tests: how many rows a check of the rows covers now. */
export function rowsCoverage(): number {
  return coveredByRows.size
}

/** Whether two copies of an event are the same, field for field: an id does not commit to the signature. */
function sameBytes(a: NostrEvent | undefined, b: NostrEvent): boolean {
  return a !== undefined && (a === b || (a.sig === b.sig && a.pubkey === b.pubkey && a.created_at === b.created_at && a.kind === b.kind && a.content === b.content && JSON.stringify(a.tags) === JSON.stringify(b.tags)))
}

/** Whether a copy is, field for field, the one a check of the rows covered. */
function coveredAsIs(e: NostrEvent): boolean {
  return sameBytes(coveredByRows.get(e.id), e)
}

/**
 * Check a chain just read from its rows, in the worker, instead of every
 * signature on every load: flagged rows have only their id recomputed, and a
 * row not flagged yet has its signature checked, once, and is flagged. Chain
 * actions wait for it as they wait for startSignatureCheck, and the chain is
 * cut the same way. A database that will not do it hands the job to the check
 * that needs no database.
 */
function startRowsCheck(pubkey: string, read: ChainRead): void {
  const events = read.events
  // Covered for this identity only: another identity's rows say nothing here.
  if (coveredFor !== pubkey) { coveredByRows.clear(); coveredFor = pubkey }
  // Covered, not trusted: a row's flag is trusted once the check has recomputed its id.
  for (const e of events) coveredByRows.set(e.id, e)
  const running = sigCheck?.pubkey === pubkey ? sigCheck.done : null
  const entry: { pubkey: string; done: Promise<string | null> } = { pubkey, done: Promise.resolve(null) }
  // The check that needs no database, on the deadline: a row already flagged has only its id recomputed there.
  const flagged = new Set(read.checked)
  const known = events.filter((e) => flagged.has(e.id)).map((e) => `${e.id}:${e.sig}`)
  noteLoad(pubkey, 'checking', events.length)
  const own = checkRowsInTime(pubkey, events.length).then((bad) => new Set(bad), () => checkRowsHere(pubkey, events, flagged, known)).then((bad) => {
    const badKeys = new Set(events.filter((e) => bad.has(e.id)).map(sigKey))
    for (const e of events) {
      if (bad.has(e.id)) continue
      verifiedSigs.add(sigKey(e))
      checkedElsewhere(e)
    }
    return badKeys.size === 0 ? null : cutInauthentic(pubkey, badKeys)
  })
  entry.done = (running ? Promise.all([running, own]).then(([a, b]) => a ?? b) : own).then((cut) => {
    if (sigCheck === entry) sigCheck = null
    endLoad(pubkey)
    mark('onosendai:chain-verified')
    // Compact rows the check found missing a mark: put back whole, never cut (review of #1033, N1).
    void repairCompact(pubkey, takeNeedsWhole(pubkey))
    // Only over signatures that held: a verdict is about authentic events (a cut has already changed the chain).
    void markVerdicts(pubkey, CHAIN_RULES_EPOCH)
    return cut
  })
  sigCheck = entry
}

/**
 * The check of a chain's rows that needs no database (startRowsCheck, when the
 * worker's check fails or runs out of time). A compact row (lib/slimEvent.ts)
 * can never hash to its id, so it is not handed to the signature check, which
 * would call it forged: it holds when its row is flagged checked and it is
 * sound as slimmed, the same trust a flagged row's recomputed id gets
 * (lib/eventDb/chainRows.ts checkChainRows). These events came from this
 * device's own rows; nothing a relay sent is ever read this way.
 */
async function checkRowsHere(pubkey: string, events: NostrEvent[], flagged: ReadonlySet<string>, known: readonly string[]): Promise<Set<string>> {
  const slim = events.filter((e) => isSlim(e))
  const bad = await checkSignatures(slim.length === 0 ? events : events.filter((e) => !isSlim(e)), undefined, known)
  // An unflagged compact row is a bookkeeping miss, never a cut: asked for whole (repairCompact; review of #1033, N1).
  const unflagged = slim.filter((e) => !flagged.has(e.id)).map((e) => e.id)
  if (unflagged.length > 0) void repairCompact(pubkey, unflagged)
  return bad
}

/** A repair of compact actions under way, per identity: one at a time. */
const repairing = new Set<string>()

/**
 * Put compact actions of `pubkey`'s chain back whole, from the relays: ones
 * whose row lacked a mark a compact row should carry (a bookkeeping miss,
 * never damage: review of #1033, N1), or every compact one while compaction is
 * off (F-c). Whole copies come checked from the relays, by id; the rows and
 * the chain in hand take them in place. One not found stays compact, read as
 * before, and is asked for again on a later load. Never cuts anything.
 */
async function repairCompact(pubkey: string, ids: string[]): Promise<number> {
  if (ids.length === 0 || repairing.has(pubkey)) return 0
  repairing.add(pubkey)
  try {
    const { queryEach } = await import('../lib/relay')
    const whole: NostrEvent[] = []
    /** The ids some relay answered for: only those can be said to be lacking. */
    const asked = new Set<string>()
    for (let i = 0; i < ids.length; i += 250) {
      const part = ids.slice(i, i + 250)
      const answers = await queryEach({ ids: part, authors: [pubkey], kinds: [ACTION_KIND] }).catch(() => [] as RelayAnswer[])
      // No relay answered (offline, every socket down): nothing learned, nothing marked lacking.
      if (!answers.some((a) => a.outcome === 'answered')) continue
      for (const id of part) asked.add(id)
      for (const a of answers) for (const e of a.events) if (!isSlim(e) && e.pubkey === pubkey) whole.push(e)
    }
    const got = new Set(whole.map((e) => e.id))
    for (const id of asked) {
      if (got.has(id)) { unfound.delete(id); continue }
      const wait = Math.min((unfound.get(id)?.wait ?? UNFOUND_FIRST_MS / 2) * 2, UNFOUND_MAX_MS)
      unfound.set(id, { at: Date.now() + wait, wait })
    }
    if (whole.length === 0) return 0
    const done = new Set(await rehydrate(pubkey, whole))
    const byId = new Map(whole.filter((e) => done.has(e.id)).map((e) => [e.id, e]))
    const s = useCyberspace.getState()
    if (s.identity.pubkey === pubkey && byId.size > 0) {
      for (const e of byId.values()) verifiedSigs.add(sigKey(e))
      const events = s.events.map((e) => (isSlim(e) ? byId.get(e.id) ?? e : e))
      if (events.some((e, i) => e !== s.events[i])) useCyberspace.setState({ events })
    }
    return byId.size
  } finally { repairing.delete(pubkey) }
}

/** The chip's word for a chain on its way in (CyberspaceState chainLoad), for the identity in hand only. */
function noteLoad(pubkey: string, phase: ChainLoad['phase'], total: number | null): void {
  const s = useCyberspace.getState()
  if (s.identity.pubkey !== pubkey) return
  const was = s.chainLoad?.pubkey === pubkey ? s.chainLoad : null
  if (was && was.phase === phase && was.total === (total ?? was.total)) return
  useCyberspace.setState({ chainLoad: { pubkey, phase, total: total ?? was?.total ?? null } })
}

function endLoad(pubkey: string): void {
  if (useCyberspace.getState().chainLoad?.pubkey === pubkey) useCyberspace.setState({ chainLoad: null })
}

/**
 * After a load has drawn the chain localStorage kept, read the one IndexedDB
 * keeps (lib/chainDb.ts) and take it when it is further on (furtherCopy):
 * localStorage stops taking a chain that outgrew its few megabytes, and its
 * copy is then an old stretch of the chain. Taken in silence, because every
 * action in it was saved here; the relays are compared with it afterwards,
 * so what they hold that it lacks is all that is reported as another
 * device's. The read itself writes nothing: a save made while it was out
 * waits, and is made once it lands.
 *
 * A read that runs out of time (lib/chainDb.ts READ_PATIENCE_MS) or fails
 * stops holding anything up: the chain in hand is used as it is, as before
 * IndexedDB kept the chain. But nothing is written to IndexedDB for this
 * identity until a read has been taken in (dbRead), because the record may
 * hold actions nothing else does, such as LOCAL ones never published. The
 * read that ran out keeps going, and is taken in when it lands: in silence
 * when one copy holds the other, and through the diverged-branch prompt when
 * they parted ways meanwhile (takeStoredChain).
 */
function hydrateChain(pubkey: string): void {
  awaitingHydration = []
  dbRead.delete(pubkey)
  readEnded.delete(pubkey)
  relaysTold.delete(pubkey)
  const ticket = ++hydrateTicket
  if (!chainDbAvailable()) { hydration = null; return }
  const epoch = chainEpoch
  const entry: { pubkey: string; done: Promise<void>; dirty: boolean } = { pubkey, done: Promise.resolve(), dirty: false }
  // When the chain in hand last changed as the read went out: a late answer
  // that disagrees with moves made after that is not taken over them.
  const startedAt = chainAt.get(pubkey)?.at ?? 0
  const read = rowsWanted() ? hydrateFromRows(pubkey, entry, ticket, epoch, startedAt) : hydrateFromOldStores(pubkey, entry, ticket, epoch, startedAt).then(() => takeRowsBack(pubkey, entry, ticket, startedAt))
  entry.done = read.catch(() => { /* the chain in hand stands */ }).finally(() => {
    if (hydration !== entry) return
    hydration = null
    readEnded.add(pubkey)
    mark('onosendai:chain-read')
    const s = useCyberspace.getState()
    if (s.identity.pubkey !== pubkey) { awaitingHydration = []; return }
    // The save that waited. To localStorage either way; to IndexedDB only
    // when the read was taken in (saveChain, dbRead).
    if (entry.dirty && s.events[0]?.pubkey === pubkey) saveChain(s.events, s.published, s.chain, s.held)
    const waiting = awaitingHydration
    awaitingHydration = []
    if (waiting.length > 0) s.adoptChain(waiting)
    noteChainRead()
    if (rowsWanted() && inRows(pubkey)) void foldStaleBuild(pubkey)
    if (storeTrial()) sayTrial(pubkey)
    confirmHeldOnLoad(pubkey)
  })
  hydration = entry
  noteChainRead()
}

/** Identities whose held moves were confirmed with the relays on this page (confirmHeldOnLoad). */
const heldConfirmedOnLoad = new Set<string>()

/**
 * Once per page, LIVE, after the chain is read and with no proof running: when
 * moves the spare key brought back are held for want of an answer (the rows
 * could not be read), the relays are asked for the head now, as a press would,
 * so those moves are free before the next press. Its refusal is nobody's
 * business here: a move asks again. Never confirmHeadNow, which would put its
 * words over a proof the person just started. The release gate still decides
 * when they go (lib/release.ts): the next action, or PUBLISH NOW.
 */
function confirmHeldOnLoad(pubkey: string): void {
  if (heldConfirmedOnLoad.has(pubkey)) return
  const s = useCyberspace.getState()
  if (!s.live || s.identity.pubkey !== pubkey || s.proof.status === 'computing' || !anyUnvouched(pubkey)) return
  heldConfirmedOnLoad.add(pubkey)
  void confirmHead(() => {}).catch(() => { /* a move asks again */ })
}

/** What a device on the trial sees after each load (?chainstore=trial): what the store did, and the head to compare by hand. */
function sayTrial(pubkey: string): void {
  const s = useCyberspace.getState()
  const head = s.prevEventId ? s.prevEventId.slice(0, 8) : 'none'
  const state = rowsDown.has(pubkey) ? 'UNREADABLE' : !rowsWanted() ? 'OFF' : inRows(pubkey) ? 'ROWS' : 'OLD STORES'
  useToast.getState().show({ label: `STORE ${state}`, meta: `probe ${probePassedBefore() ? 'pass' : 'FAIL'}, ${s.events.length} actions, head ${head}`, mark: 'build', sticky: true })
}

/** The read of the old stores. True when it was taken in. */
async function hydrateFromOldStores(pubkey: string, entry: { pubkey: string }, ticket: number, epoch: number, startedAt: number): Promise<boolean> {
  const kept = await readStoredChain(pubkey, (late) => {
    if (ticket !== hydrateTicket || late === 'unreadable') return
    if (useCyberspace.getState().identity.pubkey !== pubkey) return
    if (!takeStoredChain(pubkey, late, startedAt)) return
    // Taken in: IndexedDB now gets whatever the chain is.
    const s = useCyberspace.getState()
    if (s.events[0]?.pubkey === pubkey) saveChain(s.events, s.published, s.chain, s.held)
  })
  if (hydration !== entry || ticket !== hydrateTicket) return false
  if (kept === 'timeout' || kept === 'unreadable') {
    console.warn(`[chain] IndexedDB ${kept === 'timeout' ? 'did not answer in time' : 'could not be read'}: using the chain localStorage kept, and writing nothing to IndexedDB until it answers`)
    return false
  }
  if (useCyberspace.getState().identity.pubkey !== pubkey) return false
  // A respawn while the read was out is a new chain, never one to replace.
  if (chainEpoch !== epoch) { noteRead(pubkey); return true }
  return takeStoredChain(pubkey, kept, null)
}

/** How long moves wait for a chain's first move into rows. Past this they go on, to the old stores, and the rows catch up on the next save. */
const MIGRATE_HOLD_MS = 15_000

/** The frozen copy in hand, when the rows did not bring the chain and nothing is in hand yet. */
function frozenCopyInHand(pubkey: string): void {
  const s = useCyberspace.getState()
  if (s.events.length > 0 || s.identity.pubkey !== pubkey) return
  const local = loadChain(pubkey, true)
  if (local) putInHand(pubkey, local, new Set())
  tailInHand(pubkey)
}

/**
 * Whether these actions read as one chain with no fork: a sibling of the head
 * joining them would show a fork that never happened, and a fork ends a chain.
 * A tail can hold one: a tab closed with a commit on its way that then lost.
 */
function oneLine(pubkey: string, events: NostrEvent[]): boolean {
  const order = buildChain(events, pubkey)
  return order.length === events.length && order[0]?.fork === undefined
}

/**
 * What goes on of `chain` and the moves the spare key kept beside it: all of it when it reads as one line. When it does
 * not, two tabs moved from one place, and lib/spareLines.ts says which goes on. With no chain, from the newest spawn kept.
 *
 * A respawn the database refused ends the chain in the rows, as the newest spawn does for every reader (§8.7.3): once a
 * relay has it, and otherwise unless that chain has moved on since, which another tab did not knowing of it.
 */
function lineOf(pubkey: string, chain: NostrEvent[], tail: NostrEvent[], state: (id: string) => MoveState = whatWentOut(pubkey)): LineChoice {
  const whole = chain.concat(tail)
  if (!whole.some((e) => state(e.id) === 'aside') && oneLine(pubkey, whole)) return { kind: 'line', events: whole, aside: [] }
  let spawn = newestSpawn(tail, pubkey)
  if (spawn && chain.length > 0) {
    const genesis = spawn.id
    const known = tail.filter((e) => e.id === genesis || actionLink(e)?.genesisId === genesis).map((e) => state(e.id))
    if (newestSpawn([chain[0], spawn], pubkey) !== spawn || state(genesis) === 'aside') spawn = null
    else if (!known.includes('confirmed') && chain[chain.length - 1].created_at > spawn.created_at) {
      const at = spawn.created_at
      if (known.includes('unknown') || known.includes('handed')) return { kind: 'ask', shared: chain.filter((e) => e.created_at <= at), moves: tail.filter((e) => state(e.id) === 'unknown' || state(e.id) === 'handed') }
      spawn = null
    }
  }
  const from = spawn ? [spawn] : chain
  // A chain that is no line itself (a fork the relays brought): nothing goes on from it.
  if (from.length === 0 || !oneLine(pubkey, from)) return { kind: 'line', events: chain, aside: tail }
  const choice = chooseLine(from, spawn ? tail.filter((e) => e !== spawn) : tail, state)
  // A line that does not reassemble after all is no line: the chain as it was, and the rest apart.
  if (choice.kind === 'line' && !oneLine(pubkey, choice.events)) return { kind: 'line', events: chain, aside: tail }
  return choice
}

/** Actions no store has yet, joined to the chain in hand when they carry it on. When they do not, they stay where they are. */
function tailInHand(pubkey: string): void {
  const s = useCyberspace.getState()
  if (s.identity.pubkey !== pubkey) return
  const have = new Set(s.events.map((e) => e.id))
  const kept = readTail(pubkey).filter((e) => !have.has(e.id))
  if (kept.length === 0) return
  // Nothing is decided here: only what goes on from the chain in hand, and only when that is clear.
  const choice = lineOf(pubkey, s.events, kept)
  if (choice.kind !== 'line' || choice.events.length <= s.events.length || !s.events.every((e, i) => choice.events[i].id === e.id)) return
  const events = choice.events
  const tail = events.slice(s.events.length)
  const merged = chainFrom(pubkey, { events, published: s.events.filter((e) => s.published[e.id] === 'ok').map((e) => e.id), stats: s.chain, held: s.held, savedAt: chainAt.get(pubkey)?.at ?? 0 }, true)
  if (!merged) return
  // Rows that cannot be read: nobody compared these with another tab's commit.
  // None goes out until a commit or the relays have answered for the head.
  if (rowsDown.has(pubkey)) holdUntilVouched(pubkey, tail.map((e) => e.id))
  putInHand(pubkey, merged, have)
}

/**
 * The rows, when this device has them; and when it does not, the old stores
 * as ever, and then the chain moves over: copied, read back, compared and
 * switched (lib/eventDb/chainRows.ts), with the hold on moves still up. The
 * old stores are never written again for an identity once it is in rows.
 */
async function hydrateFromRows(pubkey: string, entry: { pubkey: string; dirty: boolean }, ticket: number, epoch: number, startedAt: number): Promise<void> {
  // Before anything is written or moved. A browser that fails stays on the old
  // stores, as a build of version 1 does: no marker, no record, the old stores
  // written whole. Asked afresh unless this identity's rows are already there.
  if (!await storeWorksHere(!rowsMarked(pubkey))) {
    turnRowsOff()
    if (hydration !== entry || ticket !== hydrateTicket || useCyberspace.getState().identity.pubkey !== pubkey) return
    await hydrateFromOldStores(pubkey, entry, ticket, epoch, startedAt)
    await takeRowsBack(pubkey, entry, ticket, startedAt)
    return
  }
  // The chip says the chain is coming from the first moment (owner, 2026-11-30),
  // with how long it is once the head record answers, which costs a millisecond.
  if (rowsMarked(pubkey)) {
    noteLoad(pubkey, 'reading', null)
    void rowsLength(pubkey).then((n) => { if (n !== null && useCyberspace.getState().chainLoad?.phase === 'reading') noteLoad(pubkey, 'reading', n) })
  }
  const read = await readRows(pubkey, (late) => {
    if (late === 'unreadable' || late === null) endLoad(pubkey)
    // A late answer for a load given up (another identity, or a load begun again
    // since): this one says nothing more, so its LOADING SAVED CHAIN goes with it,
    // unless a load of the same identity is under way and says its own.
    if (ticket !== hydrateTicket && hydration?.pubkey !== pubkey) endLoad(pubkey)
    if (ticket !== hydrateTicket || late === 'unreadable' || late === null) return
    if (useCyberspace.getState().identity.pubkey !== pubkey) return
    takeRows(pubkey, late, startedAt)
    const s = useCyberspace.getState()
    if (s.events[0]?.pubkey === pubkey) saveChain(s.events, s.published, s.chain, s.held)
  })
  if (read !== 'timeout' && (read === null || read === 'unreadable')) endLoad(pubkey)
  if (hydration !== entry || ticket !== hydrateTicket) return
  if (useCyberspace.getState().identity.pubkey !== pubkey) return
  if (read === 'timeout' || read === 'unreadable') {
    if (rowsMarked(pubkey)) rowsAreDown(pubkey, read === 'timeout' ? 'did not answer in time' : 'could not be read')
    else await hydrateFromOldStores(pubkey, entry, ticket, epoch, startedAt)
    return
  }
  if (read !== null) {
    if (chainEpoch !== epoch) { noteCommitted(pubkey, read.events.map((e) => e.id), read.published); noteRead(pubkey); return }
    if (takeRows(pubkey, read, null)) entry.dirty = true
    return
  }
  // No rows under a marker: this device moved the chain here, and the database
  // was cleared since. The old copies are from before the switch, so neither
  // they nor the tail are the chain: the relays are, and nothing is signed or
  // moved until they have answered (recoverWiped).
  if (rowsMarked(pubkey)) {
    await wipedUnderMarker(pubkey, entry, ticket, epoch, startedAt)
    return
  }
  // No rows, never moved here: the old copies say.
  if (!await hydrateFromOldStores(pubkey, entry, ticket, epoch, startedAt)) return
  tailInHand(pubkey)
  // Only on the deploy's yes, asked now, so a bad move can be stopped from the version file.
  if (!await deployAllowsMove()) return
  if (hydration !== entry || ticket !== hydrateTicket) return
  const moving = moveToRows(pubkey, startedAt)
  await Promise.race([moving, new Promise((resolve) => setTimeout(resolve, MIGRATE_HOLD_MS))])
}

/**
 * The rows are gone under the marker (rowsWiped). The furthest of the frozen
 * copies and the tail are drawn, nothing is written over either, and nothing
 * is signed until the relays have answered for the head.
 */
async function wipedUnderMarker(pubkey: string, entry: { pubkey: string; dirty: boolean }, ticket: number, epoch: number, startedAt: number): Promise<void> {
  sayWiped(pubkey)
  await hydrateFromOldStores(pubkey, entry, ticket, epoch, startedAt)
  if (hydration !== entry || ticket !== hydrateTicket || useCyberspace.getState().identity.pubkey !== pubkey) return
  tailInHand(pubkey)
}

/** The rows are gone under the marker: said once per page, and every move waits for the relays. */
function sayWiped(pubkey: string): void {
  if (!rowsWiped.has(pubkey)) {
    useToast.getState().show({ label: 'SAVED CHAIN CLEARED', meta: 'This device lost its copy of your chain. Moves wait for the relays. Unsent moves may be gone.', mark: 'block', sticky: true, reload: true })
  }
  rowsWiped.add(pubkey)
  rowsAreDown(pubkey, 'holds no chain under its marker (it was cleared)')
}

/**
 * The relays have answered for a chain whose rows were gone: what is in hand
 * now is all there is. It goes into rows again (or, with the rows off, whole
 * into the old stores, and the marker goes), and moves are free again.
 */
async function recoverWiped(pubkey: string): Promise<void> {
  if (!rowsWiped.has(pubkey) || useCyberspace.getState().identity.pubkey !== pubkey) return
  await chainHydrated(pubkey)
  if (!rowsWiped.has(pubkey) || useCyberspace.getState().identity.pubkey !== pubkey) return
  if (!rowsWanted()) {
    rowsWiped.delete(pubkey)
    rowsDown.delete(pubkey)
    clearMarker(pubkey)
    const s = useCyberspace.getState()
    if (s.events[0]?.pubkey === pubkey) saveChain(s.events, s.published, s.chain, s.held)
    return
  }
  if (!await deployAllowsMove()) return
  await moveToRows(pubkey, chainAt.get(pubkey)?.at ?? 0)
}

/** Copies that hold actions the chain moved to rows does not. They stay where they are too; a branch set aside can be found from the rows. */
async function otherCopies(pubkey: string, source: ChainSource): Promise<ChainSource[]> {
  const ids = new Set(source.events.map((e) => e.id))
  const beyond = (c: { events: NostrEvent[] }): boolean => c.events.some((e) => !ids.has(e?.id))
  const local = loadChain(pubkey, true)
  const kept = await readStoredChain(pubkey)
  const asSource = (c: { events: NostrEvent[]; published?: string[]; stats?: unknown; held?: boolean; savedAt?: number }): ChainSource => ({ events: c.events, published: c.published ?? [], stats: { ...(c.stats as Record<string, unknown> | undefined) }, held: c.held === true, savedAt: c.savedAt ?? 0 })
  const out: ChainSource[] = []
  if (local && beyond(local)) out.push(asSource(local))
  if (kept && kept !== 'unreadable' && kept !== 'timeout' && beyond(kept)) out.push(asSource(kept))
  for (const branch of await setAsideChains(pubkey).catch(() => [])) out.push(asSource(branch))
  return out
}

/** Move the chain in hand to rows. What fails here leaves the identity on the old stores, and the next load tries again. */
async function moveToRows(pubkey: string, startedAt: number): Promise<void> {
  const s = useCyberspace.getState()
  if (s.identity.pubkey !== pubkey) return
  const legacyMark = storedMark(pubkey)
  // Nothing to move: an identity with no chain is in rows from its first action.
  if (s.events.length === 0 || s.events[0].pubkey !== pubkey) { noteCommitted(pubkey, [], []); rowsWiped.delete(pubkey); rowsDown.delete(pubkey); return }
  const events = s.events
  const published = events.filter((e) => s.published[e.id] === 'ok').map((e) => e.id)
  const source: ChainSource = { events, published, stats: { ...s.chain }, held: s.held, savedAt: chainAt.get(pubkey)?.at ?? 0 }
  const parted = await otherCopies(pubkey, source).catch(() => [])
  const result = await migrateToRows(pubkey, source, parted, ['onosendai:chain', 'onosendai:chains'])
  if (result.status === 'exists') {
    const read = await readRows(pubkey)
    if (read !== null && read !== 'unreadable' && read !== 'timeout' && useCyberspace.getState().identity.pubkey === pubkey) {
      takeRows(pubkey, read, startedAt)
      setMarker(pubkey, legacyMark)
    }
    return
  }
  if (result.status !== 'switched') {
    console.warn(`[chain] the chain could not be moved to the event database (${result.status === 'failed' ? result.reason : `a row read back differently: ${result.id}`}): it stays in the old stores, and the next load tries again`)
    return
  }
  noteCommitted(pubkey, events.map((e) => e.id), published)
  setMarker(pubkey, legacyMark)
  clearTail(pubkey)
  // A chain whose rows were gone is in rows again (recoverWiped).
  rowsWiped.delete(pubkey)
  rowsDown.delete(pubkey)
  mark('onosendai:chain-moved')
  // Moves made after the hold gave out go in now, as the next save would take them.
  const now = useCyberspace.getState()
  if (now.identity.pubkey === pubkey && now.events !== events && now.events[0]?.pubkey === pubkey) saveChain(now.events, now.published, now.chain, now.held)
}

/**
 * Take in what the rows answered. Actions that had no store when they were
 * made (a full disk, a page closed mid-write) join them when they still
 * reassemble, and are set aside when they do not. True when such actions were
 * added, so they are written now.
 *
 * `inHand`, for a choice made again after the load, is the chain in hand: its moves are compared like the ones the
 * spare key kept, and what goes on takes its place.
 */
function takeRows(pubkey: string, read: ChainRead, blindSince: number | null, inHand: readonly NostrEvent[] = []): boolean {
  const take = (chain: ChainRead): void => { if (inHand.length > 0) putLineInHand(pubkey, chain); else takeStoredChain(pubkey, chain, blindSince) }
  rowsDown.delete(pubkey)
  // The rows answer again: what the spare key brought back is now compared and committed like any save.
  vouch(pubkey)
  rowsWiped.delete(pubkey)
  noteCommitted(pubkey, read.events.map((e) => e.id), read.published)
  // What the rows say the canonical relay holds (lib/canonicalHeld.ts): already written there.
  if (read.canonical?.length) { const ids = new Set(read.canonical); noteCanonicalHolds(read.events.filter((e) => ids.has(e.id)), false) }
  startRowsCheck(pubkey, read)
  markedHead.set(pubkey, read.headId)
  if (!rowsMarked(pubkey)) setMarker(pubkey, storedMark(pubkey))
  const held = new Set(read.events.map((e) => e.id))
  // Decided again below, from what is known now.
  if (askingRelays(pubkey)) setAskingRelays(pubkey, false)
  const kept = readTail(pubkey).filter((e) => !held.has(e.id))
  const known = new Set(kept.map((e) => e.id))
  // What was set aside since is out of it already.
  const here = inHand.filter((e) => !held.has(e.id) && !known.has(e.id))
  if (here.length > 0) flushMarksUnsaved(pubkey)
  const status = useCyberspace.getState().published
  const mine = new Set(here.map((e) => e.id))
  const tail = kept.concat(here)
  clearSentNotes(pubkey)
  const noted = whatWentOut(pubkey)
  // Of a move of this tab that has no record, this tab knows more: it has its OK, or signed it and never sent it.
  const state = (id: string): MoveState => {
    const s = noted(id)
    if (!mine.has(id) || s === 'confirmed') return s
    return status[id] === 'ok' ? 'confirmed' : s === 'unknown' && signedOnThisPage(id) ? 'unsent' : s
  }
  // What a relay is known to have though the rows do not say so yet (their save was refused).
  const inRowsAcked = new Set(read.published)
  read = { ...read, published: read.published.concat(read.events.filter((e) => !inRowsAcked.has(e.id) && state(e.id) === 'confirmed').map((e) => e.id)) }
  // Set aside before, and the database could not take them then: said already.
  const waiting = asideWaiting(pubkey)
  if (waiting.length > 0) void setAsideRows(pubkey, { events: waiting, published: [], stats: {}, held: false, savedAt: Date.now() })
  const acked = new Set(read.published)
  const replaced = asideOf(pubkey, read.events.filter((e) => !acked.has(e.id))).length > 0
  if (tail.length === 0 && !replaced) {
    clearTail(pubkey)
    take(read)
    endTakeBack(pubkey, read)
    return false
  }
  const choice = lineOf(pubkey, read.events, tail, state)
  if (choice.kind === 'ask') {
    // Nothing signed, sent or set aside until the relays have answered, and the rows as they are in hand meanwhile. But
    // a move of this tab that no store had room for is nowhere else: then the line in hand stays there.
    if (here.length === 0 || writeTail(pubkey, here, inHand, (id) => status[id] === 'ok')) {
      takeStoredChain(pubkey, read, blindSince)
      endTakeBack(pubkey, read)
    } else keepInHand(pubkey)
    void askWhichWentOut(pubkey, choice.shared, choice.moves, 0)
    return false
  }
  lineChosen()
  const confirmed = tail.filter((e) => state(e.id) === 'confirmed').map((e) => e.id)
  const merged: ChainRead = { ...read, events: choice.events, published: read.published.concat(confirmed) }
  const goesOn = chainFrom(pubkey, merged, true) !== null
  const aside = goesOn ? choice.aside : tail
  if (aside.length > 0) {
    // What the rows hold of it is set aside before they are written over.
    markAside(pubkey, aside.filter((e) => state(e.id) !== 'confirmed'), true)
    // They leave the spare key as they land there (setAsideRows), not before: a full disk may refuse this too.
    void setAsideRows(pubkey, { events: aside, published: aside.filter((e) => state(e.id) === 'confirmed').map((e) => e.id), stats: {}, held: false, savedAt: Date.now() }, true)
  }
  if (!goesOn || (choice.kind === 'line' && choice.events.length === read.events.length && choice.events.every((e) => held.has(e.id)))) {
    take(read)
    endTakeBack(pubkey, read)
    saySetAside(aside.length)
    return false
  }
  // Moves of a chain the player ended with a respawn are kept with the rest, and nothing to tell of.
  const ended = choice.events[0].id !== read.events[0]?.id ? read.events[0]?.id : undefined
  const told = ended === undefined ? aside.length : aside.filter((e) => actionLink(e)?.genesisId !== ended).length
  tookTail(pubkey)
  const goes = new Set(choice.events.map((e) => e.id))
  if (choice.kind === 'fork') {
    // A relay has both sides, so this is a fork, and it is shown as one the relays bring is (adoptChain): both kept, the
    // chain dead where it forked, and no move until a respawn. Nothing of it is sent again (lib/publisher.ts).
    console.warn('[chain] the relays have two moves from the same place: the chain has forked')
    putLineInHand(pubkey, merged)
  } else if (read.events.every((e) => goes.has(e.id))) take(merged)
  else putLineInHand(pubkey, merged)
  endTakeBack(pubkey, read)
  saySetAside(told)
  return true
}

/** This chain in hand though the one there may be longer: what the relays hold decided it. What they brought meanwhile is folded in again. */
function putLineInHand(pubkey: string, chain: ChainRead): void {
  const s = useCyberspace.getState()
  const line = chainFrom(pubkey, chain, true)
  if (!line) return
  const goes = new Set(chain.events.map((e) => e.id))
  const brought = s.events.filter((e) => !goes.has(e.id) && s.published[e.id] === 'ok')
  // A choice between these very lines, asked of the person meanwhile, is answered.
  if (s.chainConflict?.kind === 'branch') useCyberspace.setState({ chainConflict: null })
  const had = new Set(s.events.map((e) => e.id))
  putInHand(pubkey, line, had)
  const { published } = useCyberspace.getState()
  for (const e of line.events) if (!had.has(e.id) && published[e.id] !== 'ok') otherTabUnsent.add(e.id)
  foldNow(brought)
}

/** Which question to the relays about two lines is the newest, per identity: a load begun again asks its own. */
const askTicket = new Map<string, number>()

/**
 * Two lines from the end of `shared`, and nothing on this device says whether a relay has `moves` (handed over with no
 * OK, a build that did not note it, or rows no relay's OK reached): the relays are asked for the moves after `shared`, as before any move
 * (lib/chains.ts confirmChainEvents says what counts as an answer). No answer decides nothing: asked again until one
 * does, with nothing signed or sent meanwhile.
 */
async function askWhichWentOut(pubkey: string, shared: NostrEvent[], moves: NostrEvent[], attempt: number, ticket = (askTicket.get(pubkey) ?? 0) + 1): Promise<void> {
  askTicket.set(pubkey, ticket)
  setAskingRelays(pubkey, true)
  if (attempt === 0) {
    console.warn(`[chain] two tabs moved from the same place, and this device cannot tell whether ${moves.length} of the moves went out: the relays are asked, and nothing is signed or sent until they answer`)
    useToast.getState().show({ label: 'CHAIN HELD', meta: ASKING_RELAYS_MESSAGE, mark: 'block', sticky: true })
  }
  const current = (): boolean => askTicket.get(pubkey) === ticket && useCyberspace.getState().identity.pubkey === pubkey
  const again = (): void => { setTimeout(() => { if (current()) void askWhichWentOut(pubkey, shared, moves, attempt + 1, ticket) }, Math.min(TAKE_BACK_RETRY_MS * 2 ** attempt, TAKE_BACK_MAX_MS)) }
  const s = useCyberspace.getState()
  const anchor = newestEventOnRelays(shared, s.published)
  // Counted: that a move is missing from an answer says something only when the relay that answered has this chain.
  const got = await confirmChainEvents(pubkey, shared[0]?.id, shared, { since: anchor?.created_at, anchorId: anchor?.id, reconnect: attempt > 0, counted: true }).catch(() => null)
  if (!current()) return
  if (got === null) { again(); return }
  const held = new Set(got.map((e) => e.id))
  noteWentOut(pubkey, moves, (id) => held.has(id))
  const read = await readRows(pubkey)
  if (!current()) return
  if (read === null || read === 'unreadable' || read === 'timeout') { again(); return }
  if (useToast.getState().toast?.meta === ASKING_RELAYS_MESSAGE) useToast.getState().dismiss()
  setAskingRelays(pubkey, false)
  takeRows(pubkey, read, null, useCyberspace.getState().events)
  if (!current()) return
  const now = useCyberspace.getState()
  if (now.events[0]?.pubkey === pubkey) saveChain(now.events, now.published, now.chain, now.held)
  foldNow(got)
  paidAfterAnswer(pubkey)
}

/** Nothing says any more that moves wait for the relays, or for the chain to be read again: what was said with it (that it is kept) stays. */
function asksNoMore(pubkey: string): void {
  const { proof, plan, cloud } = useCyberspace.getState()
  const gone = takingBack(pubkey) ? [ASKING_RELAYS_MESSAGE] : [ASKING_RELAYS_MESSAGE, TAKING_BACK_MESSAGE]
  const over = (said: string | null): string | null => {
    const words = gone.flatMap((w) => [`Signing failed: ${w}`, w]).find((w) => said?.includes(w))
    return said !== null && words !== undefined ? said.replace(words, '').trim() || null : said
  }
  useCyberspace.setState({
    ...(proof.message !== over(proof.message) ? { proof: proof.status === 'infeasible' ? IDLE_PROOF : { ...proof, message: over(proof.message) } } : {}),
    ...(plan && plan.message !== over(plan.message) ? { plan: { ...plan, message: over(plan.message) } } : {}),
    ...(cloud.message !== over(cloud.message) || cloud.rideError !== over(cloud.rideError) ? { cloud: { ...cloud, message: over(cloud.message), rideError: over(cloud.rideError) } } : {}),
  })
}

/** The relays have answered: what was paid for from a line that does not go on is let go of, and said. From the one that does, it waits for RESUME. */
function paidAfterAnswer(pubkey: string): void {
  // Asked again at once: nothing is decided yet.
  if (useCyberspace.getState().identity.pubkey !== pubkey || askingRelays(pubkey)) return
  asksNoMore(pubkey)
  lookAtPaid(pubkey)
}

/**
 * Another tab handed a relay a move from the same place as the one this tab was about to send (lib/chainStore.ts
 * goingOut). Sent too, it would be a fork, so it was not, and which line goes on is chosen again as at a load, from the
 * rows, the spare key and what is in hand. Nothing is signed or sent until then; rows that cannot be read are read again.
 */
async function chooseAgain(pubkey: string, attempt: number): Promise<void> {
  const read = await readRows(pubkey)
  // Another identity since: the load of this one chooses.
  if (useCyberspace.getState().identity.pubkey !== pubkey || !askingRelays(pubkey)) return
  if (read === null || read === 'unreadable' || read === 'timeout') {
    setTimeout(() => { void chooseAgain(pubkey, attempt + 1) }, Math.min(TAKE_BACK_RETRY_MS * 2 ** attempt, TAKE_BACK_MAX_MS))
    return
  }
  takeRows(pubkey, read, null, useCyberspace.getState().events)
  const now = useCyberspace.getState()
  if (now.identity.pubkey === pubkey && now.events[0]?.pubkey === pubkey && !askingRelays(pubkey)) saveChain(now.events, now.published, now.chain, now.held)
  paidAfterAnswer(pubkey)
}

/** Moves the player made are not in the chain that goes on: said, and it stays until tapped. */
function saySetAside(moves: number): void {
  if (moves === 0) return
  useToast.getState().show(moves === 1
    ? { label: '1 MOVE SET ASIDE', meta: 'Your chain went on without it. It is kept on this device.', mark: 'block', sticky: true, keep: true }
    : { label: `${moves} MOVES SET ASIDE`, meta: 'Your chain went on without them. They are kept on this device.', mark: 'block', sticky: true, keep: true })
}

/**
 * The rows are off (lib/chainStoreVersion.ts: a build on version 1, or the
 * deploy's kill switch, or a browser that no longer passes the probe), after
 * they were in use on this device: they may be further on than the old stores,
 * by every move made since. Taken like any other copy, and the old stores are
 * written from it at once.
 */
async function takeRowsBack(pubkey: string, entry: { dirty: boolean }, ticket: number, startedAt: number): Promise<void> {
  // Only a device that has used the rows opens them: everywhere else this is the old build, to the letter.
  if (rowsWanted() || !eventDbAvailable() || !rowsMarked(pubkey)) return
  const read = await readRows(pubkey, (late) => {
    if (ticket !== hydrateTicket || late === 'unreadable' || late === null) return
    if (useCyberspace.getState().identity.pubkey !== pubkey) return
    rowsDown.delete(pubkey)
    takeStoredChain(pubkey, late, startedAt)
    const s = useCyberspace.getState()
    if (s.events[0]?.pubkey === pubkey) saveChain(s.events, s.published, s.chain, s.held)
  })
  if (ticket !== hydrateTicket || useCyberspace.getState().identity.pubkey !== pubkey) return
  // Gone under the marker: the old stores were frozen at the switch, so what they hold is not the chain either.
  if (read === null) { sayWiped(pubkey); return }
  // Unreadable is never "no chain": moves only in the rows would be lost if the old stores went on without them.
  if (read === 'unreadable' || read === 'timeout') { rowsAreDown(pubkey, read === 'timeout' ? 'did not answer in time' : 'could not be read'); return }
  takeStoredChain(pubkey, read, null)
  entry.dirty = true
}

/**
 * Take in what IndexedDB answered for `pubkey`: the chain in hand becomes
 * the record's when the record is further on, in silence. True when it was
 * taken in, and IndexedDB may be written for this identity from now on.
 *
 * `blindSince`, for an answer that came after its read ran out: when the
 * chain in hand last changed as that read went out. If the chain in hand
 * changed since and the two parted ways, neither is picked by save time,
 * because the later save is only the one made without seeing the other
 * (review of #528, P3): that would settle the parting in silence, on this
 * load or the next, and lose this device's unpublished actions on the
 * losing side (takeParted).
 */
function takeStoredChain(pubkey: string, kept: StoredChain | null, blindSince: number | null): boolean {
  const s = useCyberspace.getState()
  if (kept === null) { noteRead(pubkey); return true }
  // The usual case, a chain that fits localStorage: nothing kept that is
  // not in hand, and the chain is not rebuilt a second time.
  const have = new Set(s.events.map((e) => e.id))
  if (kept.events.every((e) => have.has(e?.id))) { noteRead(pubkey); return true }
  const fromDb = chainFrom(pubkey, kept, true)
  if (!fromDb) { noteRead(pubkey); return true }
  const inHand: LoadedChain | null = s.events.length === 0
    ? null
    : { version: 2, events: s.events, published: s.events.filter((e) => s.published[e.id] === 'ok').map((e) => e.id), stats: s.chain, held: s.held, savedAt: chainAt.get(pubkey)?.at ?? 0, unchecked: [] }
  const movedSince = blindSince !== null && (chainAt.get(pubkey)?.at ?? 0) > blindSince
  if (inHand && movedSince && !holdsAll(inHand, fromDb) && !holdsAll(fromDb, inHand)) return takeParted(pubkey, kept, fromDb, have)
  if (furtherCopy(inHand, fromDb) !== fromDb) { noteRead(pubkey); return true }
  putInHand(pubkey, fromDb, have)
  return true
}

/**
 * A late answer that parted ways with what the chain in hand took on while
 * the read was out. When everything the chain in hand has and the record
 * lacks is on the relays (another device's move the relays brought, or a
 * move of this tab already published), the record is this device's side:
 * it goes back in hand, and what the relays hold is folded in as from the
 * relays. adoptChain then raises the diverged-branch prompt when the
 * record's side is unpublished (lib/branchConflict.ts), or shows the chain
 * forked when both sides are already on the relays, and nothing is decided
 * without the person. When both sides hold unpublished actions of this
 * device (moves made LOCAL during the wait), the prompt has no words for
 * that: the chain in hand stays, and the record is kept in IndexedDB beside
 * it, set aside under its own key, so neither side is ever written over.
 */
function takeParted(pubkey: string, kept: StoredChain, fromDb: LoadedChain, have: Set<string>): boolean {
  const s = useCyberspace.getState()
  const recorded = new Set(fromDb.events.map((e) => e.id))
  const ours = s.events.filter((e) => !recorded.has(e.id))
  if (ours.every((e) => s.published[e.id] === 'ok')) {
    putInHand(pubkey, fromDb, have)
    // Taken back on purpose, now: stamped as changed now, so the old stretch
    // localStorage took meanwhile is never the later copy on the next load.
    chainAt.delete(pubkey)
    useCyberspace.getState().adoptChain(ours)
    return true
  }
  if (rowsWanted() && inRows(pubkey)) {
    // Though they are in the rows: no tab sends them.
    const out = new Set(kept.published)
    markAside(pubkey, kept.events.filter((e) => !have.has(e.id) && !out.has(e.id)))
    void setAsideRows(pubkey, { events: kept.events, published: kept.published, stats: kept.stats, held: kept.held, savedAt: kept.savedAt ?? 0 })
  } else setAsideStoredChain(pubkey, kept)
  console.warn('[chain] IndexedDB answered late with a branch that parted ways with unpublished moves made meanwhile; the chain in hand stays, and that branch is kept aside in IndexedDB')
  noteRead(pubkey)
  return true
}

/** The record's chain in hand, in silence: what a load does when IndexedDB holds the chain further on. */
function putInHand(pubkey: string, fromDb: LoadedChain, have: Set<string>): void {
  const s = useCyberspace.getState()
  // What was in hand, as it was: a copy here that differs from it under the same id is checked anew.
  const inHand = new Map(s.events.map((e) => [e.id, e]))
  const d = derive(fromDb)
  // Acknowledged here since the load stays acknowledged.
  const okHere = statusReader(s.published)
  const published = withStatuses(d.published, Object.keys(d.published).filter((id) => okHere(id) === 'ok').map((id) => [id, 'ok'] as const))
  // A hold is only ever lifted on a chain, never put back, so on the same
  // chain the one in hand decides; a hold the self-check already lifted
  // (the relays answered "none" after the record was written) stays lifted.
  // A different chain (a held respawn only the record has) keeps its own.
  const sameChain = s.events.length > 0 && s.genesisId === d.genesisId
  const lifted = s.selfCheck.pubkey === pubkey && s.selfCheck.status === 'none'
  const held = d.held && (sameChain ? s.held : !lifted)
  const following = s.atHead()
  useCyberspace.setState({
    events: d.events,
    genesisId: d.genesisId,
    prevEventId: d.prevEventId,
    published,
    held,
    chain: d.chain,
    position: d.position,
    plane: d.plane,
    headPlane: d.headPlane,
    positionHistory: d.positionHistory,
    ...(d.genesisId !== s.genesisId ? { spentMsats: loadSpent(d.genesisId) } : {}),
    ...(following ? { anchor: d.position, anchorPlane: d.headPlane, ...(s.walking ? {} : { cursor: d.position }), exploreIndex: null } : {}),
  })
  noteInHand(pubkey, fromDb)
  noteRead(pubkey)
  // What localStorage did not have is checked like the rest, off the main thread.
  startSignatureCheck(pubkey, fromDb.unchecked.filter((e) => !(have.has(e.id) && sameBytes(inHand.get(e.id), e)) && !coveredAsIs(e)))
}

/** Resolves once the read of `pubkey`'s chain from IndexedDB has landed (hydrateChain). */
async function chainHydrated(pubkey: string): Promise<void> {
  const h = hydration
  if (h && h.pubkey === pubkey) await h.done
  // And the fold of an older build's save that the read hands on to (hydrateChain).
  const fold = staleFolds.get(pubkey)
  if (fold) await fold
}

/**
 * Whether a load reads this identity's chain from its rows alone: it has moved
 * there, so the old copy is an old stretch not worth parsing and drawing.
 */
function rowsFirst(pubkey: string): boolean {
  return rowsWanted() && rowsMarked(pubkey) && probePassedBefore()
}

/**
 * What the first draw waits for: nothing when the chain is already in hand,
 * and otherwise the read of its rows, so nothing is drawn as the chain until
 * the chain is here (onosendai/event-db-design.md, 3.7). main.tsx bounds it.
 */
export function chainReadyToDraw(): Promise<void> {
  const s = useCyberspace.getState()
  return s.events.length > 0 || !rowsFirst(s.identity.pubkey) ? Promise.resolve() : chainHydrated(s.identity.pubkey)
}

/**
 * Waits for the read of `pubkey`'s saved chain (chainHydrated), then says
 * whether the chain in hand is the whole of what this device keeps. False
 * when IndexedDB holds a copy that was not taken in (it did not answer in
 * time, or could not be read): the chain in hand may then be the old
 * stretch localStorage kept, and its head proves nothing about where the
 * chain is.
 */
async function wholeChainInHand(pubkey: string): Promise<boolean> {
  await chainHydrated(pubkey)
  // In rows, a head nobody can vouch for: rows that cannot be read or were
  // cleared (the chain in hand is then a frozen copy from before the rows), or
  // a move that lost to another tab's, still in hand.
  if (rowsDown.has(pubkey) || takingBack(pubkey)) return false
  // An older build's save not folded in yet (its read failed): the head in hand may be behind it.
  if (rowsWanted() && inRows(pubkey) && staleMarkUnfolded(pubkey)) return false
  return !chainDbAvailable() || dbRead.has(pubkey)
}

/** After a paid step that never got as far as a charge. */
const NOTHING_CHARGED = 'Nothing was charged.'
/** While an invoice made here may have been paid. */
const PAYMENT_SAFE = 'If you paid, your payment is safe: it will be credited.'
/** The job was charged, and what it gave could not be used. */
const PAID_JOB = 'Your sats were spent on it.'
/** Why nothing came of a job HOSAKA finished: its proof did not pass this device's check. */
const BAD_PROOF = 'HOSAKA sent a proof that does not fit.'
const HEAD_MOVED = 'Your chain moved first.'
const HOPS_PAUSED = 'HOSAKA takes no hops right now.'
/** The job failed, and HOSAKA gave back what it took. */
const SATS_BACK = 'Your sats are back on your HOSAKA balance.'
/** The signer did not sign. */
export class UnsignedError extends Error {}
/** Why nothing came of it: you, or your signer, did not sign. */
const UNSIGNED = 'unsigned'
/** HOSAKA will not run the job, and gave back what it had taken. */
const ON_BALANCE = 'Your sats are on your HOSAKA balance.'
/** What a new paid cloud job is refused with while a kept one would be written over. */
const KEPT_JOB_MESSAGE = 'A HOSAKA job is kept in the Cloud compute panel. RESUME or DISCARD it first.'
/** A job kept by a build that did not note its HOSAKA, with another HOSAKA set now (lib/cloud.ts providerOf). */
const KEPT_FOR_DEFAULT_MESSAGE = 'A pending cloud job was kept: it was bought from the default HOSAKA. Set that HOSAKA again to RESUME.'

/**
 * This identity's job record on disk while it may still be paid work: bound
 * to the head in hand, or to a head not in hand (the saved chain may not be
 * read yet). A record whose result is signed is spent, and bars nothing: a
 * route's step that just landed leaves its record a moment after the next
 * step starts (runCloud). Nor does one whose head is proven gone, or one not
 * paid yet that the chain in hand has moved past.
 */
function liveKeptJob(): PendingCloudJob | null {
  const { identity, prevEventId } = useCyberspace.getState()
  const r = loadCloudJob(identity.pubkey)
  if (!r) return null
  if (r.prevEventId === prevEventId) return r
  if (r.stage === 'awaiting_payment' || resultSigned(r)) return null
  return paidHeadGone(identity.pubkey, r.prevEventId) ? null : r
}

/**
 * Whether a new paid job must be refused over a kept one (KEPT_JOB_MESSAGE). The
 * refusal says RESUME or DISCARD it, and the panel shows those only for a job it
 * holds: a record that is only on disk is put in the panel, so both are there.
 */
function refusesOverKeptJob(): boolean {
  const s = useCyberspace.getState()
  const held = s.cloud.job
  if (held !== null && (cloudBusy(s) || held.stage !== 'awaiting_payment' || held.prevEventId === s.prevEventId)) return true
  const kept = liveKeptJob()
  if (!kept) return false
  if (s.cloud.status === 'idle' || s.cloud.status === 'error') useCyberspace.setState({ cloud: { ...s.cloud, job: kept } })
  return true
}

/** Resolves once the current identity's whole saved chain is in hand: the IndexedDB read after a load or a switch has landed. */
export function savedChainLoaded(): Promise<void> {
  return chainHydrated(useCyberspace.getState().identity.pubkey)
}

/**
 * Wait for the background check of `pubkey`'s saved chain, saying so while
 * it runs. Resolves to the words a chain action is refused with when the
 * check cut the chain under it, and null otherwise.
 */
async function signaturesChecked(pubkey: string): Promise<string | null> {
  // What was being said goes back when this is done: a finished proof's look at the relays is still to come.
  const before = useCyberspace.getState().proof.message
  const say = (): void => useCyberspace.setState({ proof: { ...useCyberspace.getState().proof, message: SIG_CHECK_MESSAGE } })
  const first = sigCheck?.pubkey === pubkey ? sigCheck : null
  if (first) say()
  // The whole saved chain first: IndexedDB may hold more of it than was
  // drawn, and what it adds joins the check (hydrateChain).
  const h = hydration
  if (h && h.pubkey === pubkey) await h.done
  const check = (sigCheck?.pubkey === pubkey ? sigCheck : null) ?? first
  if (!check) return null
  if (!first) say()
  const cut = await check.done
  if (useCyberspace.getState().proof.message === SIG_CHECK_MESSAGE) useCyberspace.setState({ proof: { ...useCyberspace.getState().proof, message: before === SIG_CHECK_MESSAGE ? null : before } })
  return cut
}

/**
 * The ids of the actions a cut set aside (cutInauthentic). When the relays
 * still hold them, correctly signed, the next confirmation restores them,
 * and the move that finds that says so, not that another device moved you.
 */
const setAside = new Set<string>()

/** The words for a head that moved under a move: a restore after a cut, or another device's move. */
function headMovedWords(events: NostrEvent[], again: string): string {
  const restored = events.some((e) => setAside.has(e.id))
  setAside.clear()
  return restored
    ? `The relays still hold the actions set aside here, correctly signed, so your chain was restored from them. ${again}`
    : `Another device moved you. ${again}`
}

/**
 * Cut the chain in hand at the events whose signatures failed (`badKeys`),
 * as loadChain cuts a stored chain (authenticStretch): they never existed,
 * and the chain continues from the event before the first of them. Redraws,
 * saves, and says so in the proof notice. Returns those words, or null when
 * nothing in hand was affected (another identity by now, or already gone).
 */
function cutInauthentic(pubkey: string, badKeys: Set<string>): string | null {
  const s = useCyberspace.getState()
  if (s.identity.pubkey !== pubkey) return null
  const n = s.events.filter((e) => badKeys.has(sigKey(e))).length
  if (n === 0) return null
  const events = authenticStretch(pubkey, s.events, (e) => !badKeys.has(sigKey(e)))
  if (!events) {
    // The spawn itself failed: nothing of the chain stands, and the identity
    // is back at its spawn coordinate, unsigned, as with nothing saved.
    const words = 'The spawn of your saved chain failed its signature check, so the chain was set aside. You stand at your spawn coordinate.'
    const base = provisionalChain(pubkey)
    useCyberspace.setState({ ...base, cursor: base.position, pendingTarget: null, proof: { ...IDLE_PROOF, status: 'infeasible', message: words } })
    return words
  }
  // Every action set aside counts: the ones that failed, and the ones after
  // them that the cut takes off with them (review of #242).
  const removed = s.events.length - events.length
  const kept = new Set(events)
  for (const e of s.events) if (!kept.has(e)) setAside.add(e.id)
  const words = removed === 1
    ? 'One saved action failed the signature check and was set aside. Your chain continues from the action before it.'
    : `${removed} saved actions were set aside, from the first one that failed the signature check on. Your chain continues from the action before them.`
  const d = derive({ version: 2, events, published: events.filter((e) => s.published[e.id] === 'ok').map((e) => e.id), stats: s.chain, held: s.held })
  useCyberspace.setState({ ...d, cursor: d.position, pendingTarget: null, proof: { ...IDLE_PROOF, status: 'infeasible', message: words } })
  saveChain(d.events, d.published, d.chain, s.held)
  return words
}

/**
 * Whether this proof is on the chain: an event whose proof tag is the
 * proof's own and whose previous is the head it was computed from. The one
 * sound answer to "was it signed", since the chain can also grow under a
 * signature by what the relays brought (foldDeferred) while the proof itself
 * is refused (review of #589).
 */
function proofOnChain(events: NostrEvent[], msg: ProofResponse): boolean {
  if (msg.type !== 'done' || msg.prevEventId === undefined) return false
  for (let i = events.length - 1; i >= 0; i--) {
    const tags = events[i].tags
    if (tags.some((t) => t[0] === 'proof' && t[1] === msg.proofHash) && tags.some((t) => t[0] === 'e' && t[3] === 'previous' && t[1] === msg.prevEventId)) return true
  }
  return false
}

/** Whether a signed cloud move names the job's move: c at its start (x, y, z), C exactly its destination hex. */
function cloudMoveMatches(event: NostrEvent, move: { fromHex: string; toHex: string } | undefined): boolean {
  if (!move) return false
  const c = event.tags.find((t) => t[0] === 'c')?.[1]
  const C = event.tags.find((t) => t[0] === 'C')?.[1]
  if (!c || !C || !/^[0-9a-f]{64}$/.test(c) || C !== move.toHex) return false
  const a = coordToXyz(hexToCoord(c))
  const b = coordToXyz(hexToCoord(move.fromHex))
  return a.x === b.x && a.y === b.y && a.z === b.z
}

/**
 * Level 1 of a hop just signed here (spec 5.11), under its own event id,
 * with everything but its three tags taken from this client: the standing
 * coordinate it moved from, the destination it was proved for, the previous
 * event. Empty when it holds.
 */
function localHopFailures(event: NostrEvent, fromHex: string, to: Position, plane: Plane, prevEventId: string): string[] {
  if (!/^[0-9a-f]{64}$/.test(fromHex)) return ['c']
  const tagOf = (name: string): string | undefined => event.tags.find((t) => t[0] === name)?.[1]
  try {
    return verifyHopLevel1({
      from: coordToXyz(hexToCoord(fromHex)),
      to: { x: to.x, y: to.y, z: to.z, plane },
      previousEventIdHex: prevEventId,
      proof: tagOf('proof'),
      nonce: tagOf('mn'),
      openings: tagOf('mp'),
      eventId: event.id,
      // A hop this client just signed is a new id, so it is on no list (lib/v1HopListGuard).
      grandfathered: new Set(),
    })
  } catch (err) {
    return [`check: ${err instanceof Error ? err.message : String(err)}`]
  }
}

/** The unsent old-format hops already reported as stuck, so each is said once. */
const staleStuck = new Set<string>()

/**
 * The publisher met an unsent hop in the old format that retireStaleFormat
 * will not cut, because an event after it is already on the relays (a cut
 * never takes back a published event). It is never sent, and nothing after
 * it on this chain is sent either, since the publisher sends in order. Said
 * once to the player, and warned in the console. Nothing else is held: only
 * this chain's queue waits; bags, messages and every other publish go out
 * by their own paths.
 */
export function noteStaleFormatStuck(event: NostrEvent): void {
  if (staleStuck.has(event.id)) return
  staleStuck.add(event.id)
  console.warn(`[onosendai] unsent hop ${event.id} is in the old proof format and an action after it is already on the relays: it is never sent, and this chain's unsent actions after it wait behind it`)
  if (useCyberspace.getState().proof.status === 'computing') return
  useCyberspace.setState({ proof: { ...IDLE_PROOF, status: 'infeasible', message: STALE_STUCK_MESSAGE } })
}

const STALE_STUCK_MESSAGE = 'One of your unsent actions is a hop in the old proof format, and an action after it is already on the relays, so it cannot be taken back. It will never be sent, and your unsent actions after it wait behind it. Respawning starts a new chain.'

/**
 * Cut the chain in hand at its first unsent hop in the old proof format
 * (lib/staleFormat.ts; cutover checklist item 1 in lib/chainRulesEpoch.ts):
 * that hop and everything after it, all unsent, are set aside unpublished
 * and the chain continues from the event before. One such hop alone, whose
 * previous is still the head and which this machine proves within its
 * ceiling, goes back on the cursor so one COMMIT makes it again with the new
 * proof; it is never re-proved without the player, because a commit opens
 * the publisher's release gate. Redraws, saves, and says so in the proof
 * notice. Returns those words, or null when nothing was cut.
 */
export function retireStaleFormat(): string | null {
  const before = useCyberspace.getState()
  const cut = staleFormatCut(before.events, (id) => before.published[id] === 'ok', unsentOf(before.events, before.published))
  if (!cut) return null
  // Whatever was computing or being bought was for the chain as it stood,
  // and the head is about to change under it: stopped as a respawn stops it
  // (review of #539, F1), so no proof lands on the cut chain with a
  // destination it was not made for. A paid cloud job is kept for RESUME
  // (cancelCloud), which drops it if its head is gone.
  if (before.proof.status === 'computing') {
    cancelProof()
    requestId++
  }
  if (before.cloud.status !== 'idle') before.cancelCloud()
  if (before.plan) useCyberspace.setState({ plan: null })
  const s = useCyberspace.getState()
  const events = s.events.slice(0, cut.at)
  for (const e of cut.removed) setAside.add(e.id)
  const d = derive({ version: 2, events, published: events.filter((e) => s.published[e.id] === 'ok').map((e) => e.id), stats: s.chain, held: s.held })
  const again = cut.reprove ? parseAction(cut.reprove) : null
  const ceiling = Math.min(MAX_COMPUTE_HEIGHT, recommendedHopHeight())
  const reprove = again !== null && again.type === 'hop' && again.previousId === d.prevEventId && again.prevCoordHex === positionHex(d.position, d.headPlane)
    && !estimateHopCost(d.position.x, d.position.y, d.position.z, again.position.x, again.position.y, again.position.z, again.plane, ceiling).exceedsLimit
  const words = reprove
    ? 'A hop signed by the previous version of ONOSENDAI was never sent, and its proof is in the old format the chain rules no longer accept. It was taken back and your cursor is on where it went: COMMIT makes the same hop with the new proof.'
    : cut.removed.length === 1
      ? 'An action signed by the previous version of ONOSENDAI was never sent, and its proof is in the old format the chain rules no longer accept, so it was set aside. Your chain continues from the action before it.'
      : `${cut.removed.length} actions signed by the previous version of ONOSENDAI were never sent, from a hop whose proof is in the old format the chain rules no longer accept, so they were set aside. Your chain continues from the action before them.`
  useCyberspace.setState({
    ...d,
    cursor: reprove ? again.position : d.position,
    ...(reprove ? { plane: again.plane } : {}),
    pendingTarget: null,
    proof: { ...IDLE_PROOF, status: 'infeasible', message: words },
  })
  saveChain(d.events, d.published, d.chain, s.held)
  return words
}

const pubkeyHex = currentSigner.pubkey
if (mintedOnLoad) markMinted(pubkeyHex)

/**
 * The pubkey this page load generated, or null when the key was already on
 * the device (or came from a login). The /demo tour reads it to tell a key
 * it generated from one the visitor brought (store/useDemo.ts).
 */
export function keyMintedOnLoad(): string | null {
  return mintedOnLoad ? pubkeyHex : null
}
const SPAWN_XYZ = coordToXyz(hexToCoord(pubkeyHex))
const SPAWN: Position = { x: SPAWN_XYZ.x, y: SPAWN_XYZ.y, z: SPAWN_XYZ.z }

/**
 * A fresh spawn signed through whatever signer is active (may be remote),
 * by way of signEvent, so a remote signer's answer is checked like every
 * other: a spawn whose signature does not verify is refused here, never
 * shown or saved, and never silently dropped by loadChain on the next load.
 */
async function freshSpawnAsync(signer: Signer, retiring?: NostrEvent): Promise<PersistedChain> {
  const now = Math.floor(Date.now() / 1000)
  const createdAt = retiring ? Math.max(now, retiring.created_at + 1) : now
  const spawn = await signEvent(spawnTemplate(signer.pubkey, createdAt), undefined, signer)
  return { version: 2, events: [spawn], published: [], stats: EMPTY_STATS }
}

/**
 * A fresh chain: one spawn, signed now, unpublished.
 *
 * A respawn passes the chain it retires. §3.2 makes the new spawn win by being
 * newer, and "newer" has to be strictly so: a spawn signed in the same second
 * as the one before it is the same bytes, the same id, and so not a new spawn
 * at all. The timestamp therefore steps past the old head, not merely to now.
 */
/**
 * The chain state for an identity that has not been placed yet: it sits at its
 * own spawn coordinate (spec §3.1) with nothing signed. Switching to a bunker
 * or extension lands here, so login never signs a spawn; the self-sync loop
 * fills in the real chain from the relay if there is one, and otherwise the
 * first move signs the spawn (see commit).
 */
function provisionalChain(pubkey: string): ReturnType<typeof derive> {
  const { position, plane } = spawnOf(pubkey)
  return {
    events: [],
    genesisId: '',
    prevEventId: '',
    published: {},
    held: false,
    chain: EMPTY_STATS,
    position,
    positionHistory: [position],
    plane,
    headPlane: plane,
    exploreIndex: null,
    anchor: position,
    anchorPlane: plane,
  }
}

/** Hop and sidestep counts of an adopted chain; compute totals are this
 * device's own effort, so they carry over rather than reset to another
 * machine's unknown work. */
function statsFromChain(events: NostrEvent[], prev: ChainStats): ChainStats {
  let hops = 0
  let sidesteps = 0
  // Counted on the resolved chain, so a hop a game client signed inside a
  // bracket, which moves nobody (spec §8.11.4 rule 3), is not one of yours.
  // The chain parsedChain holds for this very array when there is one (adoptChain notes the one it built): never a second build.
  for (const a of builtAlready.get(events) ?? buildChain(events)) {
    if (a.type === 'hop') hops++
    else if (a.type === 'sidestep') sidesteps++
  }
  return { ...prev, hops, sidesteps }
}

/** Everything the store derives from a chain, so spawn and respawn agree. */
function derive(saved: PersistedChain): {
  events: NostrEvent[]
  genesisId: string
  prevEventId: string
  published: Record<string, PublishStatus>
  held: boolean
  chain: ChainStats
  position: Position
  positionHistory: Position[]
  plane: Plane
  headPlane: Plane
  exploreIndex: null
  anchor: Position
  anchorPlane: Plane
} {
  // The store's own memo (parsedChain): the chain actions() hands out, so
  // lib/chainStop.ts keeps one answer for it and reads only what it grows by.
  const actions = parsedChain(saved.events)
  const head = actions[actions.length - 1]
  const { position, plane, positionHistory } = standingOf(actions)
  // A Set: an array's includes for each event was a pass over the list per
  // event, 400 million comparisons on a 20,000-move chain, 4.3 s of every load
  // and every catch-up's adoption with nothing drawn (2026-11-30, profiled).
  // A shared map (lib/publishMap.ts), so each move after this changes one entry, not a copy of all.
  const ok = new Set(saved.published)
  const published: Record<string, PublishStatus> = statusMap(saved.events.map((e) => [e.id, ok.has(e.id) ? 'ok' : 'queued'] as const))
  return {
    events: saved.events,
    genesisId: actions[0].id,
    prevEventId: head.id,
    published,
    held: saved.held === true,
    // Rides are counted from the events, so an adopted chain reads the same
    // as one ridden here; the local measurements stay what was saved.
    chain: { ...saved.stats, ...rideStatsOf(actions) },
    position,
    positionHistory,
    plane,
    headPlane: plane,
    exploreIndex: null,
    anchor: position,
    anchorPlane: plane,
  }
}

/**
 * Where your chain stands: its head, or, when a proof the relay's rules
 * reject stops it (lib/chainStop.ts relayFreezeOf), the last action that
 * counts before it, every position from the stop on drawn there, as
 * buildChain freezes a structural break's (owner, 2026-11-13: the avatar
 * stands where the chain stops, not at its head). Nothing signed changes:
 * the rows keep where each action went. While the 5.13 list loads the head
 * stands, and the list's arrival stands you again (the onV1HopList listener below the store).
 */
function standingOf(actions: ActionEvent[]): { position: Position; plane: Plane; positionHistory: Position[] } {
  const head = actions[actions.length - 1]
  const freeze = relayFreezeOf(actions)
  if (!freeze) return { position: head.position, plane: head.plane, positionHistory: actions.map((a) => a.position) }
  const { position, plane } = freeze.at
  return { position, plane, positionHistory: actions.map((a, i) => (i < freeze.index ? a.position : position)) }
}

/**
 * Where a spectated chain stands when a proof the relay's rules reject stops
 * it: the stop's index and the last action that counts before it, or null
 * (lib/chainStop.ts relayFreezeOf, in the slot SpectateBar's chip reads). The
 * same place their avatar is drawn at among the others (lib/neighborChains.ts
 * readChain, by the same rules), so spectating them puts the camera where
 * that avatar stood, not on an empty newest move (owner, 2026-11-13). Null
 * for a chain nothing stops, and while the 5.13 list loads, whose arrival
 * stands them again (the onV1HopList listener below the store).
 */
function spectateFreeze(actions: ActionEvent[]): { index: number; at: ActionEvent } | null {
  return relayFreezeOf(actions, 'spectate')
}

/**
 * The page never signs a spawn on load (arkinox, 2026-10-01). A saved chain is
 * picked up as it was; with none, the identity sits unsigned at its spawn
 * coordinate exactly as a switch leaves it, and the self-check (selfSync.ts)
 * asks the relays whether it already has a chain before its first move signs
 * anything. This used to sign a fresh spawn here, and because an identity
 * switched in is not saved until it moves, switch-then-reload signed a new
 * spawn for it: newer than its real chain on the relays, so it replaced that
 * chain and was published on the next move.
 */
// Drawn at once, unchecked: the signatures are checked in the background
// (startSignatureCheck, below the store), and every chain action waits.
const saved = rowsFirst(pubkeyHex) ? null : loadChain(pubkeyHex, true)
const initial = saved ? derive(saved) : provisionalChain(pubkeyHex)
noteInHand(pubkeyHex, saved)
// And the rest of it, if localStorage could only keep an old stretch:
// started now, ahead of any save, so none of them writes the old stretch
// over the whole chain IndexedDB keeps.
hydrateChain(pubkeyHex)
// This tab's view of what was meant to go out, read now (outboundOf).
outboundOf(pubkeyHex)
mark('onosendai:chain-loaded')

let requestId = 0

/** For tests: the current request id, read only, so a test that waits on a cloud step can say whether something else took it over. */
export function requestIdForTests(): number { return requestId }

/** The request id of the one hop a WALK step asked for, when it was not a route (a route says so on its plan, MovePlan.walk). */
let walkHopId: number | null = null

/** The tallest hop a WALK step signs: h12, or this machine's ceiling when lower (lib/walkSidestep.ts). HOP keeps the machine's own. */
function walkCeiling(): number {
  return walkHopCeiling(Math.min(MAX_COMPUTE_HEIGHT, recommendedHopHeight()))
}

/**
 * WALK's lanes (arkinox, 2026-11-18: "When roaming in walk mode with fluid
 * on, I can't explore for more than a few seconds until I have to wait for my
 * chain to catch up ... I'm using bunker").
 *
 * A WALK step used to be proved, confirmed with the relays, signed and put on
 * the chain before the next one was even proved. A local key signs at once,
 * but a bunker (NIP-46) answers each signature over a relay, 0.3 to 2 s later,
 * so every turn of a walk waited a whole round trip in line behind the one
 * before it, and a turning walk ran 20 events ahead of the chain within 10 to
 * 15 s. The steps now go down lanes:
 *
 * | Stage | How many at once | Waits for |
 * |---|---|---|
 * | proof | one (one worker) | the step before it to be proved: its event, and so its id, is known then, before it is signed (an id is the hash of the unsigned event, NIP-01) |
 * | head confirmation | one at a time, in chain order | its own proof; each signature still has its own fresh look at the relays first (confirmHead, arkinox 2026-10-08), and one look at a time keeps a slow relay's reconnect from knocking down the others |
 * | signature | up to WALK_SIGNS_OUT | its head confirmation, asked the moment it answers |
 * | onto the chain, then the relays | one, in chain order | its signature, and the step before it on the chain |
 *
 * So a step is proved from where the one before it will land and names that
 * one's id as its previous, exactly as it would have; only the waiting
 * overlaps. A signature that comes back before an earlier one waits for it.
 * A signed event whose id is not the one its successor was proved from (a
 * signer that changed it) is never kept, and the walk stops. Any step that
 * does not land stops the walk: the steps before it that are already signed
 * land, in order (they are real moves); steps still waiting on the signer are
 * dropped with it, and nothing after it is kept or sent. The chain rules, the
 * events and what is published are unchanged.
 *
 * Hops within WALK's hop ceiling go down lanes, and so does a step that is
 * one sidestep (arkinox, RULED 2026-12-06: a WALK step that would need a hop
 * above h12 sidesteps instead; lib/walkSidestep.ts). A route (several events),
 * a first move, a game or a chain choice waits for the lanes to empty and
 * goes the old way, one at a time (commitToward).
 */
interface WalkLane {
  /** Where it moves from: where the lane before it lands, or your head. */
  from: Position
  to: Position
  /** What it signs (lib/walkSidestep.ts walkStepKind). */
  kind: 'hop' | 'sidestep'
  /** It ends where it starts (a step that undid the one before): nothing to prove or sign. */
  still: boolean
  state: 'waiting' | 'proving' | 'proved' | 'signing' | 'signed'
  /** Its proof request's id, while proving. */
  proofId: number | null
  /** What it names as the event before it, the `c` it moves from, and that event's created_at: set when its proof is asked. */
  prevId: string | null
  prevCoordHex: string | null
  prevCreatedAt: number
  /** The event exactly as it is signed, once proved, and what it leaves the chain at: its id, its C and its created_at (a still lane's are the lane before it's). */
  template: EventTemplate | null
  /** The key it is signed by: the one signing when it was proved. */
  by: string
  id: string | null
  coordHex: string | null
  createdAt: number
  msg: Extract<ProofResponse, { type: 'done' }> | null
  event: NostrEvent | null
  /** Its head confirmation and signature, once asked: done when it is signed (and landed, if its turn) or the lanes stopped. */
  signing: Promise<void> | null
  /** When its proof was asked and when it came back proved (lib/walkLaneStats.ts laneNow: 0 unless a capture counts). */
  askedAt: number
  provedAt: number
}

/** The most steps down lanes at once; more wait in the walk's queue. */
export const WALK_LANES_MAX = 16
/** The most head confirmations and signatures out at once (NIP-46 requests carry ids, so a bunker answers each on its own). */
export const WALK_SIGNS_OUT = 8

const lanes = {
  list: [] as WalkLane[],
  /** Bumped whenever the lanes are dropped: an older value marks a wait whose lane is gone. */
  epoch: 0,
  /** The newest request id the lanes own: any other bump of requestId (a cancel, a respawn, a switch) ends them. */
  ownId: -1,
  chainEpoch: 0,
  pubkey: '',
  plane: 0 as Plane,
  proving: false,
  signsOut: 0,
  /** The head confirmation in hand, if any: the next lane's waits for it (one look at the relays at a time). */
  confirming: Promise.resolve() as Promise<void>,
  /** The head the front lane moves from: your head when the first lane was handed, then each landed lane's event. */
  baseHead: '',
  /** The last landed step's proof, for the panel once the lanes are empty. */
  lastDone: null as Extract<ProofResponse, { type: 'done' }> | null,
}

/** How the walk hears of its lanes (store/useWalk.ts): one landed, in order, or the walk has to stop with these words. */
export interface WalkLaneHooks { landed: () => void; failed: (message: string) => void; dropped: () => void }
let laneHooks: WalkLaneHooks | null = null
/**
 * Why WALK holds a plane switch at your head now, in the words the switch
 * shows, or null (store/useWalk.ts registers it): steps it planned in the
 * plane on screen are still on their way, or a fall is in the air.
 */
let planeGuard: (() => string | null) | null = null
export function setPlaneGuard(guard: (() => string | null) | null): void {
  planeGuard = guard
}

/** What a held plane switch says (owner's voice: short). A fall in the air. */
export const PLANE_WAITS_FALL = 'Lands first.'
/** Walk steps on their way. */
export const PLANE_WAITS_STEP = 'After this step.'
/** A move's proof computing. */
export const PLANE_WAITS_MOVE = 'After this move.'
/** A route paused on a declined signature, its proof kept for RESUME. */
export const PLANE_WAITS_SIGNATURE = 'Sign or cancel the waiting move first.'
/** A HOSAKA movement job under way (a quote or a job, not a balance top-up). */
export const PLANE_WAITS_HOSAKA = 'After the HOSAKA job.'

/**
 * Why the plane you have lined up at your head cannot switch now, or null.
 * A proof is made for one plane: one computing, or one kept for RESUME after
 * a declined signature, is signed in the plane it was made for, so the plane
 * waits for it (a kept proof signed after a switch named the wrong plane). A
 * HOSAKA job lands in its own plane, and a switch while it runs left the chip
 * reading one plane and the scene showing the other. WALK's steps and falls
 * land where they were planned (planeGuard).
 */
function planeSwitchHold(s: CyberspaceState): string | null {
  // THE DRAIN's step (quietProof) never holds a switch: setPlane makes it give way.
  if (s.proof.status === 'computing' && s.quietProof === null) return s.walking ? PLANE_WAITS_STEP : PLANE_WAITS_MOVE
  if (shownPlan(s)?.awaiting) return PLANE_WAITS_SIGNATURE
  // A movement job only (a quote or a job record): a balance top-up's invoice moves nothing.
  if (s.cloud.status !== 'idle' && s.cloud.status !== 'error' && (s.cloud.job !== null || s.cloud.quote !== null)) return PLANE_WAITS_HOSAKA
  return s.walking ? planeGuard?.() ?? null : null
}

/**
 * The question before a move that would waste a paid HOSAKA ride or hop (store/paidRide.ts registers it). `here`: one
 * is kept for where you stand. `ask`: put the question. Asked by everything that signs a move from your head: a step, a
 * hop, a portal, BOARD, a ride proved here, a game, a respawn.
 */
export interface RideGate { here: () => boolean; ask: () => Promise<RideAnswer> }
/** What the question came to for the move that asked: it goes on, it is let go for now, or it is let go for good (answered in another tab). */
export type RideAnswer = 'go' | 'stay' | 'drop'
let rideGate: RideGate | null = null
export function setRideGate(gate: RideGate | null): void {
  rideGate = gate
}

/** Whether a paid ride or hop is kept for where you stand, one a move would ask about. */
export const paidWaits = (): boolean => rideGate?.here() === true

/** Whether a move may go on with a paid ride or hop kept for where you stand: true at once when there is none (no wait), else the answer. */
export function mayLeaveRide(): true | Promise<RideAnswer> {
  return rideGate !== null && paidWaits() ? rideGate.ask() : true
}

/** Whether something of HOSAKA's is under way. A failure ('error') is over: its words stay in the panel, and moves go on. */
export function cloudBusy(s: Pick<CyberspaceState, 'cloud'>): boolean {
  return s.cloud.status !== 'idle' && s.cloud.status !== 'error'
}

/** Whether a paid HOSAKA hop or sidestep is kept for where you stand: SIGN AND CONTINUE or RESUME still finishes it. */
export function paidMoveKept(): boolean {
  const { identity, cloud, prevEventId } = useCyberspace.getState()
  const job = loadCloudJob(identity.pubkey) ?? cloud.job
  return job !== null && (job.action === 'hop' || job.action === 'sidestep') && job.pubkey === identity.pubkey && job.stage !== 'awaiting_payment' && job.prevEventId === prevEventId
}

/** Whether a paid hop or sidestep for where you stand is under way at HOSAKA. */
export const paidMoveBusy = (): boolean => cloudBusy(useCyberspace.getState()) && paidMoveKept()

/** The record on this device `msg`, a finished proof, came from: this identity's, bought from the same head for the same move. */
function jobOfProof(msg: ProofResponse): PendingCloudJob | null {
  const { pubkey } = useCyberspace.getState().identity
  const record = loadCloudJob(pubkey)
  if (msg.type !== 'done' || !msg.move || !record || record.pubkey !== pubkey || record.prevEventId !== msg.prevEventId) return null
  return positionHex(positionFromWire(record.to), record.plane) === msg.move.toHex ? record : null
}

/** Whether the signature your paused route waits for is the kept HOSAKA job's own. */
export function awaitsKeptJob(): boolean {
  const waiting = useCyberspace.getState().plan?.awaiting
  return waiting?.type === 'done' && waiting.source === 'cloud' && jobOfProof(waiting) !== null
}

/** Why a respawn or a game's action was not signed after the question (mayLeaveRide). */
function rideAskedWords(events: NostrEvent[], headBefore: string | null, headNow: string | null): string {
  if (headBefore !== headNow) return headMovedWords(events, 'Try again from where you are now.')
  return paidWaits() ? (paidMoveKept() ? HOP_FIRST_MESSAGE : RIDE_FIRST_MESSAGE) : 'Try again from where you are now.'
}

export function setWalkLaneHooks(hooks: WalkLaneHooks | null): void {
  laneHooks = hooks
}

/** Drop every lane: whatever they wait on is ignored when it comes back. */
function dropLanes(): void {
  lanes.list = []
  lanes.epoch++
  lanes.proving = false
  lanes.signsOut = 0
  lanes.confirming = Promise.resolve()
}

/**
 * The walk stops or starts afresh (store/useWalk.ts stop, enter): its lanes
 * go, a proof of theirs still computing is stopped, and any answer still on
 * its way for them is ignored. Nothing they signed and landed is touched.
 */
/** Installed by the store: the lanes look whether something else ended them (lanesAlive), and if so the walk hears of it. */
let walkLanesCheck: () => void = () => {}
/** Ask the lanes whether they are still the walk's (store/useWalk.ts pump, on every store change while walking). */
export function checkWalkLanes(): void {
  walkLanesCheck()
}

export function dropWalkLanes(): void {
  if (lanes.list.length > 0) {
    if (lanes.proving) cancelProof()
    requestId++
  }
  dropLanes()
}

/** Said when the lanes are ended by something other than the walk (an X, a HOSAKA flow, a retired old-format hop). */
export const WALK_LANES_ENDED_MESSAGE = 'WALK stopped: the steps on their way were canceled. Walk on from where you are.'
/** Said when a step would be signed differently from how the steps after it were proved (another signer, the tutorial's broadcast hold turned on). */
export const WALK_STEP_CHANGED_MESSAGE = 'WALK stopped: a step changed while it waited for your signer, so it was not signed. Walk on from where you are.'
/** Said when a signer returns a different event than the one asked for: the steps after it were proved from the one asked for. */
export const WALK_SIGNED_OTHER_MESSAGE = 'WALK stopped: your signer returned a different event than the step asked for, so it was not kept.'

/**
 * Relay events for your own chain that arrived while a proof was computing.
 * Folding them then would move the head under the proof, so they wait here
 * and are folded the moment the proof is about to be signed or ends
 * (foldDeferred). Dropping them, as this used to, lost a game's entry that
 * arrived during a long HOSAKA job: it is never delivered again, and the
 * finished hop forked against it.
 */
let deferred: NostrEvent[] = []
/** True while foldDeferred or a signing look folds: adoptChain then folds even mid-proof. */
let folding = false

/** Fold `events` into your chain now, even while a proof is computing. */
function foldNow(events: NostrEvent[]): void {
  if (events.length === 0) return
  folding = true
  try { useCyberspace.getState().adoptChain(events) } finally { folding = false }
}

/** Fold whatever arrived while a proof was computing. */
function foldDeferred(): void {
  const held = deferred
  deferred = []
  foldNow(held)
}

/** The cloud flow in progress: its fetches, and the claim-poll sleep a button can cut short. */
let cloudAbort: AbortController | null = null
/**
 * A ride's order that left for HOSAKA and is not answered yet: it may already be charged, so CANCEL lets the answer come
 * and keeps the ride if it was, for the identity that ordered it, whoever is signed in by then. `settled` once it is
 * answered or given up; `abort` gives it up (LEAVE). By identity: one order each.
 */
const rideOrders = new Map<string, { previousId: string; abort: AbortController; settled: Promise<void> }>()
/** The order out for the ride from `previousId` by `pubkey`, or null. */
export function rideOrderOut(pubkey: string, previousId: string): { abort: AbortController; settled: Promise<void> } | null {
  const order = rideOrders.get(pubkey)
  return order && !order.abort.signal.aborted && order.previousId === previousId ? order : null
}
// One collector at a time: the startup call and a just-landed hop can both ask.
/** The identities whose cubes ticket is being collected now: one wait per identity. */
const collectingKeys = new Set<string>()
let cloudWaker: Waker | null = null
let hosaka: { url: string; client: HosakaClient } | null = null
/** The caps request out right now, and the API URL it was sent to. */
let limitsInFlight: { url: string; promise: Promise<HosakaLimits | null> } | null = null
/** How long HOSAKA's price list (GET /provider) is used before it is asked for again. */
export const PROVIDER_FRESH_MS = 5 * 60_000
/** When the price list of an API URL was last asked for, and the ask still out. */
let providerAskedAt: { url: string; at: number } | null = null
let providerInFlight: { url: string; promise: Promise<void> } | null = null

/** One client per API URL. It signs through `signEvent`, so it follows identity switches. */
export function cloudClient(apiUrl: string): HosakaClient {
  if (!hosaka || hosaka.url !== apiUrl) hosaka = { url: apiUrl, client: createHosaka({ apiUrl, sign: signEvent }) }
  return hosaka.client
}

/** Claim polls are signed. A local key signs silently, so every 4 s (the
 * contract's 3 to 5); an extension or a bunker may prompt for each one, so
 * it is asked less often and the invoice modal offers CHECK PAYMENT. */
function claimIntervalFor(kind: SignerKind): number {
  return kind === 'local' ? 4_000 : 10_000
}

/** Installed by the store below: how a cloud step of a route is run (startCloudStep). */
let cloudStepStarter: ((step: PlanStep, id: number) => Promise<void>) | null = null
/** The store's headMovedUnder, for startPlanStep: a step whose position moved is planned again from where the chain stands. */
let stepReplanner: ((walk: boolean, lead?: string) => void) | null = null
/** Installed by the store below: how a HOSAKA ride record is run to a hyperjump (runCloudRide). */
let cloudRideRunner: ((record: PendingCloudJob, id: number) => Promise<boolean>) | null = null
/** How long a finished HOSAKA ride waits for the line to hold a sampled block before it is kept for RESUME. */
const LINE_WAIT_MS = 3 * 60_000
const LINE_POLL_MS = 1_000

/**
 * A job's action as a proof mode. A region-key purchase is a job too, but it
 * never becomes a proof: the driver hands its key to the deploy instead, so
 * only the two move actions reach here.
 */
function moveAction(action: HosakaAction): ProofMode {
  return action === 'sidestep' ? 'sidestep' : 'hop'
}

/**
 * What a hop unlocked, listed. A hop leaves the key to the region it crossed,
 * whether this machine or HOSAKA computed it, and the key is only worth
 * something if it opens what is there: ask the relay at once, so the finds
 * get their ceremony and the Nearby Loot list. Imported lazily: the shards
 * store imports this one.
 */
function scanHeldKey(lookupId: string, keyHex: string, byHop = false): void {
  // A hop's own region: asked again only once its last whole answer is a few minutes old (lib/regionAsks.ts
  // RESCAN_FRESH_MS); a key bought is always asked about.
  void import('./useShards').then((m) => m.useShards.getState().rescan(lookupId, keyHex, { reuseFresh: byHop })).catch(() => { /* the relay was asked; a miss is a miss */ })
}

/**
 * How long a provisional identity's first move waits for the self-check to
 * answer before deciding without it. Short, because someone pressed COMMIT;
 * a check that has not answered by then holds the new chain rather than
 * publishing a spawn that may rival a real one (lib/chainHold.ts firstMove).
 */
const FIRST_MOVE_WAIT_MS = 4000

/** A first move is waiting on the check or the signer: a second press must not sign a second spawn. */
let firstMoveInFlight = false


/**
 * Why no game event can be signed right now, whatever the game, or null:
 * away from your head, riding hyperspace, before the first move, while a move
 * lands, or while a choice between two chains waits. signGameEvent asks it
 * first; the GAMES panel asks it to grey ENTER out (hud/GamesPanel.tsx).
 */
export function gameEventRefusal(s: Pick<CyberspaceState, 'exploreIndex' | 'spectate' | 'transit' | 'events' | 'genesisId' | 'prevEventId' | 'proof' | 'plan' | 'cloud' | 'chainConflict'>): string | null {
  if (s.exploreIndex !== null || s.spectate !== null) return GAME_AT_HEAD_MESSAGE
  if (s.transit !== null) return GAME_IN_TRANSIT_MESSAGE
  if (s.events.length === 0 || !s.genesisId || !s.prevEventId) return GAME_NEEDS_CHAIN_MESSAGE
  if (s.proof.status === 'computing' || s.plan?.status === 'running' || s.cloud.status !== 'idle') return GAME_BUSY_MESSAGE
  // A choice between two versions of the chain comes first, as for a hop (finishProof).
  if (s.chainConflict) return GAME_CHOOSE_FIRST_MESSAGE
  return null
}

/**
 * Sign one of a game's events onto your own chain at its head (DECK-0002 §2,
 * §4, §7): from your head only, never mid-move, after the first move, and
 * only once the head is confirmed (confirmHead), as for any action. `check`
 * says why the chain refuses it, asked before the confirmation and again on
 * whatever the confirmation folded in; `build` makes it from the links. The
 * event is queued like a hop and drains while LIVE (lib/publisher.ts).
 */
async function signGameEvent(
  get: () => CyberspaceState,
  set: (partial: Partial<CyberspaceState>) => void,
  check: (chain: ActionEvent[]) => string | null,
  build: (links: Links, chain: ActionEvent[]) => EventTemplate,
): Promise<GameSigned> {
  const before = get()
  const now = gameEventRefusal(before)
  if (now) return { refused: now }
  const early = check(parsedChain(before.events))
  if (early) return { refused: early }
  const may = mayLeaveRide()
  if (may !== true && (await may) !== 'go') return { refused: rideAskedWords(get().events, before.prevEventId, get().prevEventId) }
  const refusal = await confirmHead(() => set({ proof: { ...IDLE_PROOF, message: HEAD_RETRYING_MESSAGE } }))
  if (get().proof.message === HEAD_RETRYING_MESSAGE) set({ proof: IDLE_PROOF })
  if (refusal === STALE_CONFIRMATION) return { refused: GAME_STALE_MESSAGE }
  if (refusal) return { refused: refusal }
  if (get().chainConflict) return { refused: GAME_CHOOSE_FIRST_MESSAGE }
  // The head the player chose from is the one signed onto: a move folded in
  // while the relays were asked (another device) is said, and nothing is signed.
  if (get().prevEventId !== before.prevEventId || get().identity.pubkey !== before.identity.pubkey) return { refused: headMovedWords(get().events, 'Try again from where you are now.') }
  const { events, genesisId, prevEventId } = get()
  if (events.length === 0 || !genesisId || !prevEventId) return { refused: GAME_NEEDS_CHAIN_MESSAGE }
  const chain = parsedChain(events)
  const late = check(chain)
  if (late) return { refused: late }
  let template: EventTemplate
  try {
    template = build({ createdAt: nextCreatedAt(events[events.length - 1]), genesisId, previousId: prevEventId }, chain)
  } catch (err) {
    return { refused: err instanceof Error ? err.message : String(err) }
  }
  let event: NostrEvent
  try {
    event = await get().signEvent(template)
  } catch (err) {
    return { refused: signingFailed(err, currentSigner.kind) }
  }
  // The chain may have moved on while a remote signer thought about it.
  if (get().prevEventId !== prevEventId || get().identity.pubkey !== before.identity.pubkey) return { refused: GAME_MOVED_MESSAGE }
  const published: Record<string, PublishStatus> = withStatus(get().published, event.id, 'queued')
  const nextEvents = appendOne(get().events, event)
  set({
    events: nextEvents,
    prevEventId: event.id,
    published,
    // None of a game's events moves you (spec §8.11.4 rules 1 and 2): the position stays.
    positionHistory: appendOne(get().positionHistory, { ...get().position }),
  })
  saveChain(nextEvents, published, get().chain)
  return { event }
}

export const useCyberspace = create<CyberspaceState>((set, get, api) => {
  /**
   * The self-check's status for `pubkey` once it is no longer `checking`, or
   * `checking` when `ms` ran out first. Resolves at once when it has already
   * answered.
   */
  const waitForCheck = (pubkey: string, ms: number): Promise<SelfCheck['status']> => new Promise((resolve) => {
    const answered = (): SelfCheck['status'] | null => {
      const c = get().selfCheck
      return c.pubkey === pubkey && c.status !== 'checking' ? c.status : null
    }
    const now = answered()
    if (now) { resolve(now); return }
    const timer = setTimeout(() => { unsub(); resolve('checking') }, ms)
    const unsub = api.subscribe(() => {
      const st = answered()
      if (st) { clearTimeout(timer); unsub(); resolve(st) }
    })
  })

  /**
   * Sign the spawn of an identity with no chain yet, after the self-check
   * has had its short say (lib/chainHold.ts firstMove). True when the spawn
   * was signed and the chain now holds it; false when nothing was signed
   * (the relays placed you, the signer refused, `lost` said the reason to
   * sign has gone, or another first move is already in flight). Only a
   * deliberate act reaches this: a first move (commit) or the /demo tour's
   * SPAWN (signSpawn), never a login, a switch or a page load.
   */
  const signFirstSpawn = async (lost: () => boolean): Promise<boolean> => {
    if (firstMoveInFlight) return false
    firstMoveInFlight = true
    try {
      const pubkey = get().identity.pubkey
      const adoptedMessage = 'This identity already has a chain on the relays, and you are at its head now. Re-aim from here.'
      // A chain IndexedDB still holds for it is no chain to spawn over.
      await chainHydrated(pubkey)
      if (get().identity.pubkey !== pubkey) return false
      if (get().selfCheck.status === 'checking') {
        set({ proof: { ...IDLE_PROOF, message: 'Asking the relays whether this identity already has a chain.' } })
      }
      const status = await waitForCheck(pubkey, FIRST_MOVE_WAIT_MS)
      if (get().identity.pubkey !== pubkey) return false
      if (firstMove(status, get().events.length > 0) === 'adopted') {
        set({ pendingTarget: null, proof: { ...IDLE_PROOF, status: 'infeasible', message: adoptedMessage } })
        return false
      }
      if (lost()) return false
      set({ proof: IDLE_PROOF })
      let spawn: NostrEvent
      try {
        spawn = await signEvent(spawnTemplate(pubkey, Math.floor(Date.now() / 1000)))
      } catch (err) {
        set({ proof: { ...IDLE_PROOF, status: 'infeasible', message: signingFailed(err, currentSigner.kind) } })
        return false
      }
      if (get().identity.pubkey !== pubkey) return false
      // The relay chain may have landed while the signer was thinking; if so
      // it already placed us and this spawn is never used.
      if (get().events.length > 0) {
        set({ pendingTarget: null, proof: { ...IDLE_PROOF, status: 'infeasible', message: adoptedMessage } })
        return false
      }
      // Left your head while the signer was thinking: the spawn is dropped
      // unused, never saved or sent, and nothing moves.
      if (lost()) return false
      // Decided on the check as it stands now, which the signer's wait may
      // have settled.
      const now = get().selfCheck
      const held = firstMove(now.pubkey === pubkey ? now.status : 'checking', false) === 'spawn-held'
      const d = derive({ version: 2, events: [spawn], published: [], stats: EMPTY_STATS, held })
      // A view standing (HOP HERE held in VIEW) keeps the scene where it looks: put back on the spawn, the first hop
      // landed with the scene still there, and nothing hidden where it landed was found (the tutorial's chest).
      const { focus, anchor, anchorPlane } = get()
      set({ ...d, ...(focus ? { anchor, anchorPlane } : {}) })
      saveChain(d.events, d.published, d.chain, held)
      return true
    } finally {
      firstMoveInFlight = false
    }
  }

  /**
   * Replace the active identity. A known pubkey keeps its stored chain; a new
   * one spawns where its own bits land (spec §3.1). Either way the scene lets
   * go of whatever it was spectating and returns to the new head.
   */
  /** Abort whatever cloud flow is running. The record's fate is the caller's call. */
  const stopCloud = (): void => {
    cloudAbort?.abort()
    cloudAbort = null
    cloudWaker = null
  }

  /**
   * A finished proof that will not be signed now. A route stops: it fails
   * outright when nothing can be signed (a game holds the avatar), and is
   * paused with the proof kept when a choice may yet make it signable
   * (`keep`). A single move just says why.
   */
  const refuseSigning = (msg: ProofResponse, message: string, keep: boolean): void => {
    const { plan } = get()
    set({
      pendingTarget: null,
      plan: plan ? { ...plan, status: keep ? 'paused' : 'failed', message, awaiting: keep ? msg : null } : null,
      proof: { ...IDLE_PROOF, status: 'infeasible', message },
    })
  }

  /**
   * The head moved under a finished proof (HEAD_MOVED_MESSAGE). A route
   * computes its step again from where the chain now stands, at once when
   * this machine computes it, and on RESUME when HOSAKA would, because that
   * costs sats again. A single move keeps its aim for the next commit.
   */
  /**
   * The live feed brought another device's move while a proof computed: the
   * proof is bound to a head that is no longer the head, so it stops now,
   * what arrived is folded, and the reason is said: a game that holds the
   * avatar, a choice between two chains, or the head that moved.
   */
  const stopForNewHead = (beforeHead: string): void => {
    // WALK's lanes stop whole: nothing signed of theirs lands on a head that
    // moved, and the walk hears why.
    if (lanes.list.length > 0) {
      dropLanes()
      cancelProof()
      requestId++
      set({ proof: { ...IDLE_PROOF } })
      foldDeferred()
      const message = whyNoMove(get().actions()) ?? (get().chainConflict ? CHOOSE_FIRST_MESSAGE : headMovedWords(get().events, 'Re-aim from where you are now.'))
      set({ pendingTarget: null, proof: { ...IDLE_PROOF, status: 'infeasible', message } })
      laneHooks?.failed(message)
      return
    }
    // The worker is stopped; a finish already on its way is refused by
    // finishProof itself, whose head no longer matches.
    cancelProof()
    set({ proof: { ...IDLE_PROOF } })
    foldDeferred()
    const reason = whyNoMove(get().actions()) ?? (get().chainConflict ? CHOOSE_FIRST_MESSAGE : null)
    if (reason) {
      const { plan } = get()
      set({ pendingTarget: null, plan: plan ? { ...plan, status: 'failed', message: reason, awaiting: null } : null, proof: { ...IDLE_PROOF, status: 'infeasible', message: reason } })
      return
    }
    if (get().prevEventId !== beforeHead) headMovedUnder(isWalkProof(requestId))
  }

  /**
   * Whether the proof with this request id is a WALK step's: its one hop, or
   * a step of its route. A HOSAKA result never is (a walk never pays), so a
   * cloud job resumed while walking is refused as HOP's.
   */
  const isWalkProof = (id: number, source?: 'local' | 'cloud'): boolean =>
    source !== 'cloud' && (id === walkHopId || get().plan?.walk === true)

  /**
   * A WALK step (`walk`) is not computed again: the walk stops, route and
   * all, as it does the moment any step does not land (store/useWalk.ts),
   * with the words the look before its proof gave when it still asked the
   * relays there (arkinox, 2026-10-31). Nothing starts again without a
   * press, and the next press walks on from the new head.
   */
  const headMovedUnder = (walk: boolean, lead: string = HEAD_MOVED_MESSAGE): void => {
    const { plan, position } = get()
    if (walk) {
      const message = headMovedWords(get().events, 'Re-aim from where you are now.')
      set({
        pendingTarget: null,
        plan: plan ? { ...plan, status: 'failed', message, awaiting: null } : null,
        proof: { ...IDLE_PROOF, status: 'infeasible', message },
      })
      return
    }
    if (!plan) {
      set({ pendingTarget: null, proof: { ...IDLE_PROOF, status: 'infeasible', message: `${lead} Your aim is kept: commit again to compute the move from where you stand now.` } })
      return
    }
    const next = nextStep(position, plan.target, plan.ceilings)
    if (!next) {
      // A funded route has nothing left to buy: its cloud flow ends with it, as
      // when its last step lands (finishProof), not at the next X.
      const cloud = get().cloud
      set({
        plan: null,
        pendingTarget: null,
        proof: { ...IDLE_PROOF, status: 'infeasible', message: `${lead} Where you stand now is already the end of the route.` },
        ...(cloud.status === 'paid' ? { cloud: { ...cloud, status: 'idle', message: null } } : {}),
      })
      return
    }
    if (next.source === 'cloud') {
      set({
        plan: { ...plan, status: 'paused', step: next, awaiting: null, message: `${lead} The next step is one HOSAKA computes, so RESUME buys it from where you stand now.` },
        pendingTarget: null,
        proof: IDLE_PROOF,
      })
      return
    }
    set({ plan: { ...plan, status: 'running', step: next, awaiting: null, message: `${lead} This step is being computed again from where you stand now.` } })
    startPlanStep()
  }

  /** The cube ticket of a hop names the HOSAKA its job is at, so the cubes are collected there and nowhere else. */
  const ticketAt = (record: PendingCloudJob): { apiUrl?: string } => {
    const at = providerOf(record, get().cloudPrefs.apiUrl)
    return at ? { apiUrl: at } : {}
  }

  /** The cloud flow ended without a proof. The move does not happen; the message stays until X or the next commit. */
  const cloudFail = (message: string, keepJob: boolean): void => {
    const cloud = get().cloud
    const plan = get().plan
    set({
      pendingTarget: null,
      plan: plan ? { ...plan, status: 'failed', message, awaiting: null } : null,
      proof: { ...IDLE_PROOF, status: 'infeasible', message },
      cloud: {
        ...cloud,
        status: 'error',
        message,
        quote: null,
        invoice: null,
        invoiceOpen: false,
        progress: null,
        job: keepJob ? cloud.job : null,
      },
    })
  }

  /**
   * GET /limits, once per API URL. null when HOSAKA cannot be reached, which
   * routes every move locally. Limits that said cloud hops were paused are
   * asked for again each time, so a reopened HOSAKA is seen at the next
   * commit or RESUME, not at the next reload.
   */
  const ensureCloudLimits = (): Promise<HosakaLimits | null> => {
    const cached = get().cloud.limits
    if (cached && !cached.hop_paused) { void refreshCloudPrices(); return Promise.resolve(cached) }
    const url = get().cloudPrefs.apiUrl
    // A request out for another URL is not this one: its answer would be
    // dropped as stale below, and the caller would plan without caps (#69).
    if (limitsInFlight && limitsInFlight.url === url) return limitsInFlight.promise
    const promise: Promise<HosakaLimits | null> = cloudClient(url)
      .limits()
      .then((limits) => {
        // The URL may have changed while this was out; a stale answer is dropped.
        if (get().cloudPrefs.apiUrl === url) set({ cloud: { ...get().cloud, limits } })
        // The provider's own presentation and price list ride along, and are never required.
        void refreshCloudPrices(true)
        return limits
      })
      .catch(() => null)
      .finally(() => { if (limitsInFlight?.promise === promise) limitsInFlight = null })
    limitsInFlight = { url, promise }
    return promise
  }

  /** See CyberspaceState.refreshCloudPrices. */
  const refreshCloudPrices = (force = false): Promise<void> => {
    const url = get().cloudPrefs.apiUrl
    if (providerInFlight && providerInFlight.url === url) return providerInFlight.promise
    if (!force && providerAskedAt && providerAskedAt.url === url && Date.now() - providerAskedAt.at < PROVIDER_FRESH_MS) return Promise.resolve()
    const client = cloudClient(url)
    if (!client.provider) return Promise.resolve()
    providerAskedAt = { url, at: Date.now() }
    const ask = client.provider.bind(client)
    // Never a throw into the caller: a reprice must still ask, whatever the price list does.
    const promise: Promise<void> = Promise.resolve()
      .then(() => ask())
      .then((provider) => { if (provider && get().cloudPrefs.apiUrl === url) set({ cloud: { ...get().cloud, provider } }) })
      .catch(() => {})
      .finally(() => { if (providerInFlight?.promise === promise) providerInFlight = null })
    providerInFlight = { url, promise }
    return promise
  }

  /** What each primitive can reach right now, here and (when on and known) in the cloud. */
  const cloudCeilings = (): Ceilings => {
    const { cloudPrefs, cloud } = get()
    const on = cloudPrefs.mode !== 'off' && cloud.limits !== null
    return {
      hop: Math.min(MAX_COMPUTE_HEIGHT, recommendedHopHeight()),
      sidestep: recommendedSidestepHeight(),
      cloudHop: on ? cloudHopsSold(cloud.limits) : 0,
      cloudSidestep: on && cloud.limits ? cloud.limits.max_sidestep_height : 0,
      offloadFrom: offloadFrom(cloudPrefs.profile, {
        hopCeiling: Math.min(MAX_COMPUTE_HEIGHT, recommendedHopHeight()),
        sidestepCeiling: recommendedSidestepHeight(),
        cloudHop: on ? cloudHopsSold(cloud.limits) : 0,
        provider: cloud.provider ?? null,
        signerKind: get().signerKind,
        cantorMsByHeight: useCalibration.getState().cantorMsByHeight,
        sha256PerSec: useCalibration.getState().sha256PerSec,
        experience: experienceRatio(),
      }),
    }
  }

  /** The route's cloud steps, in order, from where it stands now. */
  const cloudStepsOf = (from: Position, plan: MovePlan): PlanStep[] => {
    const out: PlanStep[] = []
    let cur = from
    for (let n = 0; n < 100_000; n++) {
      const step = nextStep(cur, plan.target, plan.ceilings)
      if (!step) break
      if (step.source === 'cloud') out.push(step)
      cur = step.to
    }
    return out
  }

  /** A cloud step's name in MovePlan.approved: the same kind of step, from the same place to the same place. */
  const approvalKey = (st: Pick<PlanStep, 'kind' | 'from' | 'to'>): string => `${st.kind}|${st.from.x},${st.from.y},${st.from.z}|${st.to.x},${st.to.y},${st.to.z}`

  /**
   * Quote every cloud step of the route (public, never a signer prompt), add
   * them up, and either ask for PAY or fund straight away within the budget.
   * `repriced`: HOSAKA asked more than was approved, so PAY is asked for on
   * the new price whatever the budget says.
   */
  const quoteRoute = async (id: number, repriced = false, floors?: Record<string, number>): Promise<void> => {
    const { position, cloudPrefs, plan } = get()
    if (!plan) return
    // The route's own plane (MovePlan.plane), not the lined-up one.
    const plane = plan.plane ?? get().plane
    set({
      cloud: { ...get().cloud, status: 'quoting', quote: null, invoice: null, invoiceOpen: false, job: null, progress: null, message: 'Asking HOSAKA for a quote.', startedAt: Date.now() },
    })
    const client = cloudClient(cloudPrefs.apiUrl)
    if (Number.isFinite(bigintBitLimit())) {
      let cur = position
      for (let n = 0; n < 100_000; n++) {
        const step = nextStep(cur, plan.target, plan.ceilings)
        if (!step) break
        const issue = movementCapabilityIssue(step.kind, step.from, step.to, plane, step.source === 'cloud' ? 'cloud' : 'local')
        if (issue) { routeFail(issue); return }
        cur = step.to
        if (n === 99_999) { routeFail('Too long a route to check for this browser: choose a closer destination.'); return }
      }
    }
    const steps = cloudStepsOf(position, plan)
    // Cloud hops, before any quote: only from a HOSAKA that makes hop proof
    // version 2, only as tall as this client can check before signing, and
    // never while HOSAKA has them paused (the route waits for RESUME).
    if (steps.some((st) => st.kind === 'hop')) {
      const limits = get().cloud.limits?.hop_paused ? (await ensureCloudLimits()) ?? get().cloud.limits : get().cloud.limits
      if (id !== requestId) return
      if (cloudHopsSold(limits) === 0) { routeFail(NO_V2_CLOUD_HOPS_MESSAGE); return }
      for (const st of steps) {
        const tooTall = st.kind === 'hop' ? cloudVerifyIssue({ from: st.from, to: st.to, plane }) : null
        if (tooTall) { routeFail(tooTall); return }
      }
      const paused = cloudHopPause(limits)
      if (paused) { routePause(hopPausedWords(paused), true, false); return }
    }
    let total = 0
    let tallest = 0
    let estTime: string | null = null
    // The steps run one after another, so their waits add, like their prices.
    let seconds = 0
    let secondsKnown = true
    // What HOSAKA already holds, across every step of the route.
    let reusedAxes = 0
    let savedMsats = 0
    let savedSeconds = 0
    const approved: Record<string, number> = {}
    try {
      for (const step of steps) {
        // Under LOOT a hop is quoted with the destination's cubes, since that
        // is what LOOT pays for; the other profiles quote the bare hop.
        const q = await client.quote(step.kind, hosakaCoord(step.from, plane), hosakaCoord(step.to, plane), undefined, hopWants(step.kind))
        if (id !== requestId) return
        if (q.paused) { routePause(hopPausedWords(q.hint), true, false); return }
        if (!q.within_cap || q.cost_msats === null) {
          routeFail(q.hint ?? `HOSAKA does not sell an h${q.max_height} ${step.kind}.`)
          return
        }
        const cost = Math.max(q.cost_msats, floors?.[approvalKey(step)] ?? 0)
        total += cost
        approved[approvalKey(step)] = cost
        if (typeof q.est_seconds === 'number') seconds += q.est_seconds
        else secondsKnown = false
        if (q.max_height > tallest) { tallest = q.max_height; estTime = q.est_time }
        reusedAxes += q.reused_axes?.length ?? 0
        savedMsats += q.reuse_saves_msats ?? 0
        savedSeconds += q.reuse_saves_seconds ?? 0
      }
    } catch (err) {
      if (id !== requestId) return
      routeFail(describeCloudError(err))
      sayUnfinished('MOVE', err, NOTHING_CHARGED, get().identity.pubkey)
      return
    }
    const first = steps[0]
    const quote: CloudQuote = {
      action: first ? first.kind : 'hop',
      to: plan.target,
      costMsats: total,
      tier: null,
      estTime: secondsKnown && steps.length > 0 ? formatWait(seconds) : estTime,
      estSeconds: secondsKnown && steps.length > 0 ? seconds : null,
      maxHeight: tallest,
      K: 0,
      route: { steps: plan.summary.steps, cloudSteps: steps.length },
      ...(reusedAxes > 0 ? { reuse: { axes: reusedAxes, savedMsats, savedSeconds } } : {}),
      ...(repriced ? { repriced: true as const } : {}),
    }
    // Each step's price, for its submit to carry and its job to be held to; worth nothing until PAY or the budget says yes.
    const live = get().plan
    if (live) set({ plan: { ...live, approved } })
    if (repriced || needsApproval(total, cloudPrefs)) {
      set({ cloud: { ...get().cloud, status: 'confirm', quote, message: null } })
      return
    }
    set({ cloud: { ...get().cloud, quote } })
    await fundRoute(total, id)
  }

  /**
   * HOSAKA has cloud hops paused (hosaka-api hop_pause, 503 hop_paused):
   * nothing was charged, and the same move can be bought once it reopens. The
   * route pauses with HOSAKA's reason; RESUME asks again, for a quote when
   * none was approved yet (`requote`), else for the same step, whose
   * idempotency key names the job any earlier submit made. `keepJob` keeps a
   * paid job's record, which RESUME in the cloud panel also finishes.
   */
  const routePause = (message: string, requote: boolean, keepJob: boolean): void => {
    const { plan, cloud } = get()
    set({
      pendingTarget: null,
      plan: plan ? { ...plan, status: 'paused', message, awaiting: null, requote } : null,
      proof: plan ? IDLE_PROOF : { ...IDLE_PROOF, status: 'infeasible', message },
      cloud: { ...cloud, status: keepJob ? 'error' : 'idle', message, quote: null, invoice: null, invoiceOpen: false, progress: null, job: keepJob ? cloud.job : null },
    })
  }

  /**
   * HOSAKA asks more for a step than was approved (lib/cloud.ts overApproved,
   * or its own 409 price_above_approved): nothing more is bought on that
   * price. The route asks for a fresh quote and for PAY on it, never an
   * automatic yes; whatever was paid is on the balance, and pays toward it.
   */
  const routeReprice = (repriced: boolean, asked?: { key: string; msats: number | null }): void => {
    const { plan } = get()
    if (!plan) return
    // HOSAKA asked more than its list said: the list is asked for again now, not in up to five minutes.
    if (repriced) void refreshCloudPrices(true)
    set({
      pendingTarget: null,
      proof: IDLE_PROOF,
      plan: { ...plan, status: 'funding', message: null, awaiting: null, approved: {} },
      cloud: { ...get().cloud, invoice: null, invoiceOpen: false, job: null, progress: null },
    })
    // The price HOSAKA asked for the step is the least the fresh quote is approved at, so that a quote a moment behind
    // HOSAKA's price does not ask for a second PAY.
    void quoteRoute(++requestId, repriced, asked && asked.msats !== null ? { [asked.key]: asked.msats } : undefined)
  }

  /** The most deposits asked about at a time: each is a signature, and a remote signer asks the person for every one. */
  const claimsAtOnce = (looking: boolean): number => (looking && currentSigner.kind === 'local' ? 10 : 3)

  /** One made here whose invoice can still be paid: it may be paid already, so no new invoice is shown until HOSAKA has said. */
  const stillPayable = (d: PendingCloudDeposit): boolean => !d.found && !d.unknown && d.expiresAt * 1000 > Date.now()

  interface OpenDepositsAsk {
    /** Asked before every request: false ends it (the flow is over, or another identity is signed in). */
    mayAsk: () => boolean
    /** Read HOSAKA's own list too, once per page: a payment whose record this device no longer has. */
    list?: boolean
    /** Enough has come in: nothing further is asked. */
    enough?: (balanceMsats: number | null, creditedMsats: number) => boolean
    /** Ask about those HOSAKA did not know last time as well. */
    unknown?: boolean
    /** Only those made on this device, and no more than this many. */
    own?: number
    /** Not this one: a flow is waiting on it. */
    except?: string | null
    /** Say what came in: the notice as well as the toast, when nothing else is going on. */
    notice: boolean
  }

  /** Whose list of deposits HOSAKA has given this page, by identity and URL. */
  const depositsListed = new Set<string>()

  /**
   * Every deposit still open is asked about, newest first, so that what was paid reaches the balance. One goes when
   * HOSAKA says settled or expired; pending, unknown to HOSAKA or unanswered, it stays for the next time. Throws when
   * HOSAKA cannot say how one stands that can still be paid (stillPayable), or cannot be reached: whoever was about to
   * show a new invoice must not. An old one HOSAKA has no answer for is passed by, and stops nothing.
   */
  const claimOpenDeposits = async (client: HosakaClient, owner: string, ask: OpenDepositsAsk): Promise<{ balance: number | null; credited: number; waiting: PendingCloudDeposit[] }> => {
    let balance: number | null = null
    let credited = 0
    const waiting: PendingCloudDeposit[] = []
    const asked = new Set<string>()
    let counted = 0
    const most = ask.own ?? claimsAtOnce(ask.unknown === true)
    const claimEach = async (): Promise<void> => {
      // Those HOSAKA had no answer for lately go last.
      for (const d of openCloudDeposits(owner).sort((a, b) => (a.triedAt ?? 0) - (b.triedAt ?? 0))) {
        if (asked.has(d.depositId) || d.depositId === ask.except) continue
        // Only at the HOSAKA it was made at; one kept by a build that named none, only at the default HOSAKA.
        if (providerOf(d, client.apiUrl) !== client.apiUrl) continue
        if ((d.unknown && !ask.unknown) || (d.found && ask.own !== undefined)) continue
        if (d.found && !ask.unknown && d.triedAt !== undefined && Date.now() - d.triedAt < 3_600_000) continue
        if (ask.enough?.(balance, credited)) return
        // A local key signs without asking anyone, so every one that can still be paid is asked about.
        if (counted >= most && !(currentSigner.kind === 'local' && stillPayable(d))) continue
        counted++
        asked.add(d.depositId)
        let dep: HosakaDeposit
        try {
          dep = await client.claimDeposit(d.depositId, undefined, ask.mayAsk)
        } catch (err) {
          if (!(err instanceof HosakaError) || err.status === 0) throw err
          if (err.status !== 404 && stillPayable(d)) throw err
          if (get().identity.pubkey === owner) saveCloudDeposit(err.status === 404 ? { ...d, unknown: true } : { ...d, triedAt: Date.now() })
          continue
        }
        if (typeof dep.balance_msats === 'number') { balance = dep.balance_msats; get().noteBalance(balance, owner) }
        if (dep.status === 'pending') { waiting.push(d); continue }
        if (endCloudDeposit(owner, dep)) credited += dep.settled_msats ?? d.amountMsats
      }
    }
    try {
      await claimEach()
      const listed = `${client.apiUrl} ${owner}`
      if (ask.list && client.listDeposits && !depositsListed.has(listed) && !ask.enough?.(balance, credited)) {
        const known = new Set(openCloudDeposits(owner).map((d) => d.depositId))
        try {
          const { deposits } = await client.listDeposits(ask.mayAsk)
          for (const row of deposits) {
            // An expired one may still have been paid: only a claim makes HOSAKA look its invoice up.
            if (row.status === 'settled' || known.has(row.deposit_id) || depositDone(row.deposit_id)) continue
            saveCloudDeposit({ depositId: row.deposit_id, pubkey: owner, amountMsats: row.amount_msats, expiresAt: row.expires_at, bolt11: row.bolt11, apiUrl: client.apiUrl, found: true })
          }
          depositsListed.add(listed)
        } catch (err) {
          // A HOSAKA without the list, or out of reach: read another time.
          if (err instanceof HosakaError && err.code === 'aborted') throw err
        }
        await claimEach()
      }
    } finally {
      if (credited > 0) sayCredited(credited, owner, ask.notice)
    }
    return { balance, credited, waiting }
  }

  /** An earlier payment reached the balance: said to the identity whose it was, and to no other signed in since. */
  const sayCredited = (msats: number, owner: string, notice: boolean): void => {
    if (get().identity.pubkey !== owner) return
    useToast.getState().show({ label: `${satsOf(msats)} SATS CREDITED`, meta: 'An earlier payment is on your HOSAKA balance.', mark: 'hosaka' })
    if (notice) set({ cloud: { ...get().cloud, message: `An earlier payment of ${satsOf(msats)} ${satsOf(msats) === 1 ? 'sat' : 'sats'} was credited to your HOSAKA balance.`, credited: { msats, at: Date.now() } } })
  }

  /**
   * An order HOSAKA wants paid: what was paid earlier and never reached the balance comes first, and with something in,
   * the same order is sent `again`, under the same key. HOSAKA then starts it from the balance, charged once, or asks for
   * what is missing. Nothing is on this device's record until HOSAKA has answered, so a job there is `paid` only when its
   * own invoice was. Let go meanwhile, nothing is sent again.
   */
  const creditThenOrder = async <T extends HosakaJob | null>(client: HosakaClient, job: T, owner: string, id: number, again: () => Promise<T>): Promise<T> => {
    const invoice = job?.payment_required === true ? job.deposit : undefined
    if (!invoice || id !== requestId) return job
    const got = await claimOpenDeposits(client, owner, {
      mayAsk: () => id === requestId && get().identity.pubkey === owner,
      list: true,
      enough: (_, credited) => credited >= invoice.amount_msats,
      except: invoice.deposit_id,
      notice: false,
    })
    return got.credited > 0 && id === requestId ? again() : job
  }

  /** A paid step that did not finish, said where it is seen with every panel shut (owner, 2026-12-23; hud/FailureLine.tsx). `money` says where the money is. */
  const sayUnfinished = (what: 'MOVE' | 'RIDE' | 'KEY', err: unknown, money: string, owner: string): void => {
    if (get().identity.pubkey !== owner) return
    const code = err instanceof HosakaError || err instanceof CloudFlowError ? err.code : null
    const unsigned = err === UNSIGNED || code === 'sign_failed'
    const why = typeof err === 'string' ? err : code === 'network' ? 'HOSAKA could not be reached.'
      : code === 'sign_timeout' ? 'Your signer did not answer.'
        : code === 'invoice_expired' ? 'The invoice ran out.'
          : code === 'invoice_refused' && err instanceof CloudFlowError ? err.message
            : code === 'head_moved' ? HEAD_MOVED : 'HOSAKA did not finish it.'
    useToast.getState().fail({
      about: what === 'RIDE' ? 'ride' : what === 'KEY' ? 'key' : 'move',
      label: unsigned ? NOT_SIGNED : what === 'KEY' ? KEY_FAILED : what === 'RIDE' ? RIDE_FAILED : MOVE_FAILED,
      meta: unsigned ? money : `${why} ${money}`,
      mark: 'hosaka',
      ...(unsigned ? { ms: QUIET_MS } : {}),
      // A ride's RESUME is on its bar (hud/HyperspaceBar.tsx).
      resume: what === 'MOVE' && money === PAID_KEPT,
    })
    if (money === CHECK_BALANCE) void sayBalance(why, owner)
  }

  /**
   * The balance itself in place of CHECK_BALANCE, on the card still up, once HOSAKA answers. The question is signed, so
   * only where this device holds the key: no signer is opened for it.
   */
  const sayBalance = async (why: string, owner: string): Promise<void> => {
    const card = useToast.getState().failure
    if (!card || get().signerKind !== 'local') return
    try {
      const { balance_msats: msats } = await cloudClient(get().cloudPrefs.apiUrl).balance()
      get().noteBalance(msats, owner)
      if (useToast.getState().failure?.id === card.id) useToast.setState({ failure: { ...card, meta: `${why} Your HOSAKA balance is ${balanceLabel(msats)}.` } })
    } catch { /* not reached: the card's own words stand */ }
  }

  /** A top-up that failed: said the same way, when an invoice may have been paid. */
  const sayTopUpUnfinished = (owner: string): void => {
    if (get().identity.pubkey !== owner || moneyBeforeInvoice(owner) !== PAYMENT_SAFE) return
    useToast.getState().fail({ about: 'balance', label: 'YOUR SATS ARE NOT ON YOUR BALANCE YET', meta: PAYMENT_SAFE, mark: 'hosaka' })
  }

  /** Where the money is while a route or a top-up is being paid for: nothing is charged yet, and an open payment made here is still to be credited. */
  const moneyBeforeInvoice = (owner: string): string =>
    openCloudDeposits(owner).some((d) => !d.unknown && !d.found) ? PAYMENT_SAFE : NOTHING_CHARGED

  /** Where the money is after a job stopped, from how far that job had come: no other payment of theirs is spoken of. */
  const moneyAfter = (err: unknown, at: PendingCloudJob, kept: boolean): string => {
    // An invoice asked more than was approved and was never shown: what this job's invoices brought in before is on the balance.
    if (err instanceof PriceAboveApproved) return (at.paidMsats ?? 0) > 0 ? ON_BALANCE : NOTHING_CHARGED
    // Its invoice came in after your chain had moved: it was not started.
    if (err instanceof CloudFlowError && err.code === 'head_moved') return ON_BALANCE
    if (err instanceof HosakaError && err.jobNotRunnable) return ON_BALANCE
    if (at.stage === 'awaiting_payment') return openCloudDeposits(at.pubkey).some((d) => d.depositId === at.deposit?.depositId) ? PAYMENT_SAFE : NOTHING_CHARGED
    if (kept) return PAID_KEPT
    // The order to start may have been taken although its answer was not a yes.
    return at.stage === 'paid' ? CHECK_BALANCE : PAID_JOB
  }

  /** Where the money is when an order failed: refused, nothing was taken; once it may be with HOSAKA, only what is sure is said. */
  const moneyAfterSubmit = (err: unknown): string => {
    // Your chain moved just after an earlier payment of yours came in: that is on the balance, and the ride was not started.
    if (err instanceof CloudFlowError && err.code === 'head_moved') return ON_BALANCE
    if (!(err instanceof HosakaError)) return NOTHING_CHARGED
    if (err.jobNotRunnable) return ON_BALANCE
    if (err.orderOut === 'repeat') return 'Do it again: you are not charged twice.'
    if (err.orderOut === 'unsure') return CHECK_BALANCE
    return NOTHING_CHARGED
  }

  /** What a refusal that returned money left in the balance (400 job_not_runnable), noted at once. */
  const noteRefusalBalance = (err: unknown, owner: string): void => {
    if (!(err instanceof HosakaError) || !err.jobNotRunnable) return
    const d = err.detail as { current_balance_msats?: unknown } | null
    if (d && typeof d.current_balance_msats === 'number') get().noteBalance(d.current_balance_msats, owner)
  }

  /** A ride refused for HOSAKA asking more than the price pressed: the new price, and what to do. */
  const repricedRideWords = (over: PriceAboveApproved): string => {
    void refreshCloudPrices(true)
    return `${over.message} Nothing was charged. Check the new price and ride again.`
  }

  /** The route cannot be bought: the plan ends with the reason, nothing is signed. */
  const routeFail = (message: string): void => {
    const { plan, cloud } = get()
    set({
      pendingTarget: null,
      plan: plan ? { ...plan, status: 'failed', message, awaiting: null } : null,
      proof: { ...IDLE_PROOF, status: 'infeasible', message },
      cloud: { ...cloud, status: 'error', message, quote: null, invoice: null, invoiceOpen: false, progress: null },
    })
  }

  /** An invoice still unpaid for exactly this much, with a minute or more left to pay it. */
  const invoiceStillGood = (waiting: PendingCloudDeposit[], msats: number): CloudInvoice | null => {
    const d = waiting.find((w) => w.amountMsats === msats && w.bolt11 !== '' && w.expiresAt * 1000 - Date.now() > 60_000)
    return d ? { depositId: d.depositId, bolt11: d.bolt11, amountMsats: d.amountMsats, expiresAt: d.expiresAt, paymentHash: '' } : null
  }

  /**
   * One deposit for the whole route: the balance covers what it can, an
   * invoice covers the rest, and the route starts once the node reports the
   * invoice settled. Nothing else asks for money while the route runs.
   */
  const fundRoute = async (totalMsats: number, id: number): Promise<void> => {
    const { cloudPrefs, plan } = get()
    // Whose balance the answers below are: the identity that started funding.
    const owner = get().identity.pubkey
    if (!plan) return
    const client = cloudClient(cloudPrefs.apiUrl)
    stopCloud()
    const abort = new AbortController()
    const waker = createWaker()
    cloudAbort = abort
    cloudWaker = waker
    try {
      set({ cloud: { ...get().cloud, status: 'funding', message: currentSigner.kind === 'local' ? 'Checking your HOSAKA balance.' : 'Waiting for your signer to approve the HOSAKA balance check.' } })
      const bal = await client.balance(abort.signal)
      get().noteBalance(bal.balance_msats, owner)
      if (id !== requestId) return
      // Whole sats: a node refuses an invoice for a fraction of one.
      const missing = (msats: number): number => Math.ceil(Math.max(0, totalMsats - msats) / 1000) * 1000
      let shortfall = missing(bal.balance_msats)
      let waiting: PendingCloudDeposit[] = []
      if (shortfall > 0) {
        // Before a new invoice: what was paid already comes onto the balance, and pays for this.
        const now = (balance: number | null, credited: number): number => balance ?? bal.balance_msats + credited
        const got = await claimOpenDeposits(client, owner, {
          mayAsk: () => id === requestId && get().identity.pubkey === owner,
          list: true,
          enough: (balance, credited) => missing(now(balance, credited)) === 0,
          notice: false,
        })
        if (id !== requestId) return
        shortfall = missing(now(got.balance, got.credited))
        waiting = got.waiting
      }
      if (shortfall > 0) {
        // The invoice of a try before this one, not paid as far as HOSAKA knows: shown again rather than a second one,
        // so a payment still on its way is the one payment.
        const again = invoiceStillGood(waiting, shortfall)
        // Read before it is shown: never one with no amount, for more than the shortfall, or expired.
        const invoice = requireCloudInvoice(again ?? invoiceOf(await client.deposit(shortfall, abort.signal)), shortfall)
        // On disk before the invoice is on screen: a reload after paying claims it. Under the identity that asked,
        // whoever is signed in by now, and before anything that could end this flow.
        saveCloudDeposit({ depositId: invoice.depositId, pubkey: owner, amountMsats: shortfall, expiresAt: invoice.expiresAt, bolt11: invoice.bolt11, apiUrl: client.apiUrl })
        if (id !== requestId) return
        set({ cloud: { ...get().cloud, status: 'awaiting_payment', invoice, invoiceOpen: true, message: null, checking: false, lastCheck: null } })
        const settled = await client.waitForDeposit(invoice.depositId, {
          signal: abort.signal,
          expiresAt: invoice.expiresAt,
          intervalMs: claimIntervalFor(currentSigner.kind),
          waker,
          onPoll: (d) => { if (id === requestId) set({ cloud: { ...get().cloud, checking: false, lastCheck: { at: Date.now(), status: d.status } } }) },
          onPollError: () => { if (id === requestId) set({ cloud: { ...get().cloud, checking: false } }) },
        })
        if (typeof settled.balance_msats === 'number') get().noteBalance(settled.balance_msats, owner)
        endCloudDeposit(owner, settled)
        if (id !== requestId) return
        if (settled.status !== 'settled') {
          routeFail(invoiceOverWords(settled))
          sayUnfinished('MOVE', new CloudFlowError('invoice_expired', ''), moneyBeforeInvoice(owner), owner)
          return
        }
      }
    } catch (err) {
      if (id !== requestId || abort.signal.aborted) return
      routeFail(describeCloudError(err))
      sayUnfinished('MOVE', err, moneyBeforeInvoice(owner), owner)
      return
    } finally {
      if (cloudAbort === abort) { cloudAbort = null; cloudWaker = null }
    }
    set({
      cloud: { ...get().cloud, status: 'paid', invoice: null, invoiceOpen: false, message: 'Route funded.' },
      plan: { ...get().plan!, status: 'running', message: null },
    })
    startPlanStep()
  }

  /**
   * One cloud step of the route: the signed submit (funded from the balance,
   * so it starts at once), the poll, the verification here, then the same
   * signature step a local proof gets. A short balance (the price moved) is
   * paid through the job's own invoice, as before.
   *
   * The submit's idempotency key is a function of the step and the chain head
   * (lib/hosaka.ts idempotencyKeyFor), so a submit whose answer was lost, and
   * the same step committed again after the route failed over it, name the
   * job the first attempt made rather than buying a second.
   */
  const startCloudStep = async (step: PlanStep, id: number): Promise<void> => {
    const { prevEventId, identity, cloudPrefs } = get()
    // Now, while that move is in hand: the answer may come after another tab moved.
    const placed = placeOf(prevEventId)
    // The route's own plane (MovePlan.plane), not the lined-up one.
    const plane = get().plan?.plane ?? get().plane
    const issue = movementCapabilityIssue(step.kind, step.from, step.to, plane, 'cloud')
    if (issue) { routeFail(issue); return }
    // The record this step writes would replace a kept one, which is paid
    // work. The same step bought again is no bar: its idempotency key names
    // the same job (a step whose signature was declined, run again).
    const kept = liveKeptJob()
    if (kept && !(kept.action === step.kind && kept.prevEventId === prevEventId && samePosition(positionFromWire(kept.to), step.to))) {
      routeFail(KEPT_JOB_MESSAGE)
      // Out of the route's flow now: the record goes in the panel, so RESUME and DISCARD show.
      if (get().cloud.job === null) set({ cloud: { ...get().cloud, job: kept } })
      return
    }
    // The same three checks quoteRoute made, again at the moment of buying:
    // the limits may have changed since (a HOSAKA rolled back, or paused).
    if (step.kind === 'hop') {
      const limits = get().cloud.limits
      if (cloudHopsSold(limits) === 0) { routeFail(NO_V2_CLOUD_HOPS_MESSAGE); return }
      const tooTall = cloudVerifyIssue({ from: step.from, to: step.to, plane })
      if (tooTall) { routeFail(tooTall); return }
    }
    // Only at a price the person said yes to: a step with none is quoted and asked about first.
    const approvedMsats = get().plan?.approved?.[approvalKey(step)]
    if (approvedMsats === undefined) { routeReprice(false); return }
    const client = cloudClient(cloudPrefs.apiUrl)
    set({
      pendingTarget: step.to,
      pendingPlane: plane,
      proof: { ...IDLE_PROOF, status: 'computing', mode: step.kind, source: 'cloud' },
      cloud: {
        ...get().cloud,
        status: 'quoting',
        invoice: null,
        invoiceOpen: false,
        job: null,
        progress: null,
        message: currentSigner.kind === 'local' ? 'Submitting to HOSAKA.' : 'Waiting for your signer to approve the HOSAKA request.',
        startedAt: Date.now(),
      },
    })
    let job: HosakaJob
    // The submit may ask again on its own after a lost answer (lib/hosaka.ts),
    // so it runs under the cloud flow's abort like every other cloud wait: X
    // (cancelCloud, cancelPlan) stops the retries, and a step cancelled during
    // one is never charged by a retry that lands after it.
    stopCloud()
    const abort = new AbortController()
    cloudAbort = abort
    try {
      const v1 = hosakaCoord(step.from, plane)
      const v2 = hosakaCoord(step.to, plane)
      const order = (): Promise<HosakaJob> => step.kind === 'hop'
        ? client.submitHop(v1, v2, prevEventId, abort.signal, hopWants('hop'), approvedCap(approvedMsats))
        : client.submitSidestep(v1, v2, prevEventId, abort.signal, approvedCap(approvedMsats))
      job = await creditThenOrder(client, await order(), identity.pubkey, id, () => {
        // Another tab moved you meanwhile: started, the move would be charged for a proof nobody can sign.
        if (get().prevEventId !== prevEventId) throw new CloudFlowError('head_moved', 'Your chain moved before the move began, so it was not started. What you paid is on your HOSAKA balance.')
        return order()
      })
      const after = job.new_balance_msats ?? job.current_balance_msats
      if (typeof after === 'number') get().noteBalance(after, identity.pubkey)
      if (job.followed_existing) {
        // The same move was already on HOSAKA with the other cube setting:
        // that job is followed rather than paid for twice (lib/hosaka.ts).
        useToast.getState().show({
          label: 'SAME MOVE ALREADY ON HOSAKA',
          meta: 'Following the job already running, so nothing is charged twice. Your new cube setting applies from your next move.',
          mark: 'hosaka',
        })
      }
    } catch (err) {
      if (id !== requestId || abort.signal.aborted) return
      // Paused: nothing was charged, and RESUME submits the same step again.
      if (err instanceof HosakaError && err.hopPaused) { routePause(describeCloudError(err), false, false); return }
      // Above the approved price, by HOSAKA's own word: nothing was charged, and the new price is asked about.
      const refused = priceRefusalOf(err, approvedMsats)
      if (refused) { routeReprice(true, { key: approvalKey(step), msats: refused.costMsats }); return }
      noteRefusalBalance(err, identity.pubkey)
      routeFail(describeCloudError(err))
      const money = moneyAfterSubmit(err)
      sayUnfinished('MOVE', err, money === NOTHING_CHARGED && get().plan ? UNUSED_SATS : money, identity.pubkey)
      return
    } finally {
      if (cloudAbort === abort) cloudAbort = null
    }
    if (id !== requestId || abort.signal.aborted) return
    const over = overApproved(job, approvedMsats)
    if (over && job.payment_required === true) {
      // Not paid for: its invoice is never shown, and the new price is asked about.
      routeReprice(true, { key: approvalKey(step), msats: over.costMsats })
      return
    }
    if (over) {
      // Taken from the balance already (a HOSAKA that does not read max_cost_msats): this step goes on, since it is
      // paid for, and no further step is bought before a yes on a fresh quote.
      const live = get().plan
      if (live) set({ plan: { ...live, approved: {} } })
      useToast.getState().show({ label: 'HOSAKA CHARGED MORE', meta: `${over.message} The rest of the route waits for your yes.`, mark: 'hosaka' })
    }
    const paying = job.payment_required === true && job.deposit !== undefined
    const record: PendingCloudJob = {
      version: 1,
      jobId: job.id,
      pollToken: job.poll_token ?? '',
      approvedMsats,
      action: step.kind,
      pubkey: identity.pubkey,
      from: wirePosition(step.from),
      to: wirePosition(step.to),
      plane,
      prevEventId,
      costMsats: typeof job.cost_msats === 'number' ? job.cost_msats : 0,
      createdAt: Date.now(),
      stage: paying ? 'awaiting_payment' : 'computing',
      ...placed,
      deposit: paying && job.deposit ? invoiceOf(job.deposit) : null,
      estSeconds: cloudSeconds(step.maxHeight, get().cloud.provider?.pricing?.hop ?? null) ?? undefined,
      apiUrl: client.apiUrl,
    }
    saveCloudJob(record)
    set({ cloud: { ...get().cloud, job: record, message: null } })
    await runCloud(record, id)
  }

  /**
   * From a persisted record to a signed event: pay if the job asks (a route is
   * funded up front, so normally it does not), poll (lib/cloud.ts
   * driveCloudJob), verify in a worker, refuse a moved head, then hand the
   * result to finishProof exactly as the worker would have. The route, if one
   * is running, continues from there.
   */
  const runCloud = async (record: PendingCloudJob, id: number): Promise<void> => {
    // The HOSAKA the job is at, whichever is set now: its token and claims go nowhere else.
    const jobAt = providerOf(record, get().cloudPrefs.apiUrl)
    if (jobAt === null) { cloudFail(KEPT_FOR_DEFAULT_MESSAGE, true); return }
    const client = cloudClient(jobAt)
    stopCloud()
    const abort = new AbortController()
    const waker = createWaker()
    cloudAbort = abort
    cloudWaker = waker
    let outcome: { job: HosakaJob; record: PendingCloudJob }
    let at = record
    try {
      outcome = await driveCloudJob(client, record, {
        claimIntervalMs: claimIntervalFor(currentSigner.kind),
        onRecord: (r) => {
          at = r
          saveCloudJob(r)
          if (id === requestId) set({ cloud: { ...get().cloud, job: r } })
        },
        onDepositPoll: (d) => {
          if (id === requestId) set({ cloud: { ...get().cloud, checking: false, lastCheck: { at: Date.now(), status: d.status } } })
        },
        // A failed poll must not leave CHECK PAYMENT spinning: the wait goes on and the button is live again.
        onDepositPollError: () => {
          if (id === requestId) set({ cloud: { ...get().cloud, checking: false } })
        },
        onStage: (stage, d) => {
          if (id !== requestId) return
          const cloud = get().cloud
          set({
            cloud: {
              ...cloud,
              status: stage,
              invoice: d.invoice === undefined ? cloud.invoice : d.invoice,
              invoiceOpen: stage === 'awaiting_payment' ? (d.invoice ? true : cloud.invoiceOpen) : false,
              progress: d.progress === undefined ? cloud.progress : d.progress,
              message: d.message === undefined ? cloud.message : d.message,
            },
            ...(d.progress !== undefined && d.progress !== null ? { proof: { ...get().proof, progress: d.progress } } : {}),
          })
        },
      }, abort.signal, waker)
    } catch (err) {
      if (id !== requestId || abort.signal.aborted) return
      // A paid job HOSAKA will not start while hops are paused: it stays
      // pending and uncharged, so its record is kept and RESUME starts it
      // once they reopen.
      if (err instanceof HosakaError && err.hopPaused) {
        routePause(describeCloudError(err), false, true)
        sayUnfinished('MOVE', HOPS_PAUSED, UNUSED_SATS, record.pubkey)
        return
      }
      // Its invoice asked more than was approved: never shown, the job is let go (it never started), and what its
      // invoices brought in is on the balance. Within a route, the new price is asked about.
      if (err instanceof PriceAboveApproved) {
        clearCloudJob(record.pubkey, record.jobId)
        if (get().plan) {
          if (record.action === 'hop' || record.action === 'sidestep') {
            routeReprice(true, { key: approvalKey({ kind: record.action, from: positionFromWire(record.from), to: positionFromWire(record.to) }), msats: err.costMsats })
          } else routeReprice(true)
          return
        }
        cloudFail(describeCloudError(err), false)
        sayUnfinished('MOVE', err, moneyAfter(err, at, false), record.pubkey)
        return
      }
      // job_not_runnable: failed, refunded to the balance, and the record
      // is worthless (retainsRecord drops it).
      noteRefusalBalance(err, record.pubkey)
      const keep = retainsRecord(err)
      if (!keep) clearCloudJob(record.pubkey, record.jobId)
      cloudFail(describeCloudError(err), keep)
      sayUnfinished('MOVE', err, moneyAfter(err, at, keep), record.pubkey)
      return
    } finally {
      if (cloudAbort === abort) { cloudAbort = null; cloudWaker = null }
    }
    if (id !== requestId) return

    const { job } = outcome
    const final = outcome.record
    // A staged hop is not a finished job and is not a failed one: its own
    // proof is whole and the destination cubes are still being computed, so
    // it is verified and signed exactly like a finished one and the cubes are
    // collected afterwards (collectCloudKeys).
    if (job.status !== 'completed' && !keysPending(job)) {
      clearCloudJob(final.pubkey, final.jobId)
      cloudFail(`HOSAKA job failed: ${job.error ?? 'no reason given'}. The charge was refunded to your HOSAKA balance.`, false)
      sayUnfinished('MOVE', null, SATS_BACK, final.pubkey)
      return
    }
    // What it actually took, against what was estimated: TIME learns from it.
    recordJobExperience(final, Math.max(findLcaHeight(BigInt(final.from.x), BigInt(final.to.x)), findLcaHeight(BigInt(final.from.y), BigInt(final.to.y)), findLcaHeight(BigInt(final.from.z), BigInt(final.to.z))))

    // A hop that finished in the old hop_n shape (a job that straddled
    // HOSAKA's switch to version 2): never signed (lib/cloud.ts
    // straddlingV1Hop, decision D-A), and the record goes with it.
    const straddled = straddlingV1Hop(final.action, job.result, final.jobId)
    if (straddled) {
      clearCloudJob(final.pubkey, final.jobId)
      cloudFail(straddled, false)
      sayUnfinished('MOVE', BAD_PROOF, PAID_JOB, final.pubkey)
      return
    }

    set({ cloud: { ...get().cloud, status: 'verifying', invoice: null, invoiceOpen: false, progress: null, message: null } })
    const move = { from: positionFromWire(final.from), to: positionFromWire(final.to), plane: final.plane, prevEventId: final.prevEventId }
    let failed: string[]
    try {
      failed = await verifyCloudResult(final.action, job.result, move)
    } catch (err) {
      failed = [`verifier: ${err instanceof Error ? err.message : String(err)}`]
    }
    if (id !== requestId) return
    if (failed.length > 0) {
      clearCloudJob(final.pubkey, final.jobId)
      cloudFail(`Cloud proof rejected: ${failed.join(', ')}. Nothing was signed.`, false)
      sayUnfinished('MOVE', BAD_PROOF, PAID_JOB, final.pubkey)
      return
    }
    // The proof binds to the head it was quoted against (spec 5.3). A head
    // that moved since makes it worthless, so it is refused, not appended.
    if (paidHeadGone(final.pubkey, final.prevEventId)) {
      clearCloudJob(final.pubkey, final.jobId)
      cloudFail('The chain head moved while HOSAKA was computing; the cloud proof was discarded.', false)
      sayUnfinished('MOVE', HEAD_MOVED, PAID_JOB, final.pubkey)
      return
    }

    // Set by the hop below when HOSAKA is still computing its cubes.
    let stagedCubes = false
    const msg = cloudProofResponse(id, final, job, Date.now() - (get().cloud.startedAt ?? final.createdAt))
    if (msg.type === 'done' && msg.mode === 'hop' && msg.lookupId) {
      // The region key of the region entered (spec 7.2), which this machine could not derive.
      const r = job.result as CloudHopResult
      // The region's height is the move's own tallest axis, never HOSAKA's word.
      const height = Math.max(msg.lca.x, msg.lca.y, msg.lca.z)
      saveCloudRegionKey({
        lookupId: msg.lookupId,
        keyHex: r.region_n.secret_key,
        height,
        coordHex: positionHex(move.to, move.plane),
        jobId: final.jobId,
        at: Math.floor(Date.now() / 1000),
      })
      // And into the Secrets list, where every region you can open is listed
      // together, whoever computed it.
      useSecrets.getState().hold([{
        lookupId: msg.lookupId,
        keyHex: r.region_n.secret_key,
        height,
        base: {
          x: String((move.to.x >> BigInt(height)) << BigInt(height)),
          y: String((move.to.y >> BigInt(height)) << BigInt(height)),
          z: String((move.to.z >> BigInt(height)) << BigInt(height)),
        },
        plane: move.plane,
        source: 'cloud',
        at: Math.floor(Date.now() / 1000),
      }])
      scanHeldKey(msg.lookupId, r.region_n.secret_key)
      // LOOT: the cubes around where it landed. HOSAKA's own list when it sent
      // one; this machine computes what it can either way, up to its ceiling.
      if (get().cloudPrefs.profile === 'loot') {
        const sent = r.destination_keys ? holdCloudDestinationKeys(r.destination_keys, move.to, move.plane) : 0
        const top = sent > 0 ? Math.min(...r.destination_keys!.map((k) => k.height)) - 1 : localKeyCeiling()
        void holdDestinationCubes(move.to, move.plane, destinationHeights(Math.min(height, top), localKeyCeiling()), MAX_COMPUTE_HEIGHT, 'cloud')
        // Staged delivery: this result is the hop alone and the cubes are
        // still being computed on the same job. Noted here, taken up once the
        // move itself has landed, since the cubes are the lesser half.
        stagedCubes = r.keys_pending === true
      }
    }
    // Noted on the record before the signer is asked: a declined signature
    // keeps the record, and SIGN AND CONTINUE signs it later, so the cubes are
    // taken up from there (keptCloudStepSigned). Only while it is still this job.
    if (stagedCubes) {
      const onDisk = loadCloudJob(final.pubkey)
      if (onDisk?.jobId === final.jobId) saveCloudJob({ ...onDisk, keysPending: true })
    }
    const declines = signFailures.seq
    await get().finishProof(msg)
    if (!proofOnChain(get().events, msg)) {
      // Another identity is in hand now (a switch while the signer was
      // asked): the job is the first one's, still signable when it comes
      // back, so its record stays, and nothing is said to this one.
      if (get().identity.pubkey !== final.pubkey) return
      // Refused because the head moved: the result is bound to a head that is
      // gone, so it is worthless and its record goes (the route, if any, was
      // planned again by finishProof).
      if (paidHeadGone(final.pubkey, final.prevEventId)) {
        cloudProofOrphaned(final.jobId, id === requestId)
        if (id === requestId && get().plan?.status !== 'running') sayUnfinished('MOVE', HEAD_MOVED, PAID_JOB, final.pubkey)
        return
      }
      if (id !== requestId) return
      // The signer refused. The verified result is still good, so the record stays for RESUME.
      set({ cloud: { ...get().cloud, status: 'error', message: `${get().plan?.message ?? get().proof.message ?? 'Signing failed.'} The verified cloud result is kept.` } })
      sayUnfinished('MOVE', signFailures.seq !== declines ? UNSIGNED : 'It could not be signed yet.', PAID_KEPT, final.pubkey)
      return
    }
    useToast.getState().show({ label: `CLOUD COMPUTE JOB COMPLETE - ${final.jobId.slice(0, 8)}`, meta: 'Thanks for using HOSAKA!', mark: 'hosaka' })
    // The move is signed and the toast for it has been shown; now the cubes,
    // which arrive on the same job minutes later. The ticket outlives this
    // tab, so a phone put away mid job collects them when it comes back.
    if (stagedCubes) {
      saveKeysTicket({ version: 1, pubkey: final.pubkey, jobId: final.jobId, pollToken: final.pollToken, to: wirePosition(move.to), plane: move.plane, at: Date.now(), ...ticketAt(final) })
      void get().collectCloudKeys()
    }
    // The event landed, and a route may already have moved on to its next
    // step (which bumps the request id): the bookkeeping below is about the
    // step that landed, so it runs regardless.
    clearCloudJob(final.pubkey, final.jobId)
    const cost = msg.type === 'done' ? msg.costMsats ?? final.costMsats : final.costMsats
    // Spent on this chain, on this device only.
    set({ spentMsats: addSpent(get().genesisId, cost) })
    set({
      cloud: {
        ...IDLE_CLOUD,
        balance: get().cloud.balance,
        limits: get().cloud.limits,
        // Per API URL like the limits: kept, or the ride offer and the
        // crossover lose it until a reload (arkinox, 2026-10-11).
        provider: get().cloud.provider,
        // A route in progress keeps its funded status visible.
        status: get().plan ? 'paid' : 'idle',
        message: get().plan ? 'Route funded.' : null,
        last: {
          jobId: final.jobId,
          action: final.action,
          costMsats: cost,
          lookupId: msg.type === 'done' ? msg.lookupId ?? null : null,
          at: Date.now(),
        },
      },
    })
  }

  /**
   * A HOSAKA proof of this identity's that the head moved under before it
   * was signed: its record is dropped. The caller makes sure the record is
   * this identity's; another identity's job is never touched. The Cloud
   * panel says so while this request still owns it (`say`); once the route
   * was planned again and went on (a newer request id), it is only settled,
   * so it neither flips to an error under a running local step nor stays on
   * VERIFYING. A newer cloud flow that owns the panel is left alone.
   */
  const cloudProofOrphaned = (jobId: string, say: boolean): void => {
    clearCloudJob(get().identity.pubkey, jobId)
    const cloud = get().cloud
    if (cloud.job !== null && cloud.job.jobId !== jobId) return
    const settled = cloud.status === 'idle' || cloud.status === 'error' || cloud.status === 'paid' || cloud.status === 'verifying'
    if (!settled) return
    set({
      cloud: say
        ? { ...cloud, status: 'error', job: null, message: CLOUD_HEAD_MOVED_AT_SIGNING_MESSAGE, progress: null }
        : { ...cloud, status: get().plan ? 'paid' : 'idle', job: null, message: get().plan ? 'Route funded.' : null, progress: null },
    })
  }

  /**
   * The kept job a declined cloud proof came from: the record on disk for
   * this identity, bound to the head the proof was, for the same move.
   */
  const keptJobFor = jobOfProof

  /**
   * A kept HOSAKA proof signed by SIGN AND CONTINUE: the same bookkeeping
   * runCloud does for one signed at once. The record goes, the cost joins
   * the spent tally, the job is the last one, and the words that said the
   * result was kept go with it. A next cloud step the route already started
   * keeps its own status and words.
   */
  const keptCloudStepSigned = (record: PendingCloudJob, msg: Extract<ProofResponse, { type: 'done' }>): void => {
    clearCloudJob(record.pubkey, record.jobId)
    // A staged hop whose cubes HOSAKA was still computing: the ticket runCloud
    // writes for one signed at once, so they are collected all the same.
    if (record.keysPending && record.action === 'hop') {
      saveKeysTicket({ version: 1, pubkey: record.pubkey, jobId: record.jobId, pollToken: record.pollToken, to: record.to, plane: record.plane, at: Date.now(), ...ticketAt(record) })
      void get().collectCloudKeys()
    }
    const cost = msg.costMsats ?? record.costMsats
    set({ spentMsats: addSpent(get().genesisId, cost) })
    useToast.getState().show({ label: `CLOUD COMPUTE JOB COMPLETE - ${record.jobId.slice(0, 8)}`, meta: 'Thanks for using HOSAKA!', mark: 'hosaka' })
    const cloud = get().cloud
    const last = { jobId: record.jobId, action: record.action, costMsats: cost, lookupId: msg.lookupId ?? null, at: Date.now() }
    const settled = cloud.status === 'idle' || cloud.status === 'error' || cloud.status === 'paid'
    set({
      cloud: settled
        ? {
          ...IDLE_CLOUD,
          balance: cloud.balance,
          limits: cloud.limits,
          provider: cloud.provider,
          status: get().plan ? 'paid' : 'idle',
          message: get().plan ? 'Route funded.' : null,
          last,
        }
        : { ...cloud, last },
    })
  }

  cloudStepStarter = startCloudStep
  stepReplanner = headMovedUnder

  /**
   * A HOSAKA ride that ended without a hyperjump. The head is let go (the
   * deferred relay events fold), the reason goes to the Hyperspace panel and
   * the Cloud panel, and the record stays for RESUME only when `keep`: a
   * paid job that can still be finished or signed.
   */
  const rideFail = (message: string, keep: boolean): void => {
    const cloud = get().cloud
    set({
      pendingTarget: null,
      proof: IDLE_PROOF,
      cloud: { ...cloud, status: 'error', message, rideError: message, quote: null, invoice: null, invoiceOpen: false, progress: null, job: keep ? cloud.job : null },
    })
  }

  /**
   * A sampled block's hash from the line this client synced. The stop index
   * fills while the line syncs, so right after a reload a finished job may
   * be checked before the block is there: wait for it a while, then give up
   * WITHOUT judging the proof (verifyCloudRide rejects), so the paid proof is
   * kept for RESUME. Lazy import: useHyperspace imports this store.
   */
  const rideBlockHash = (id: number) => async (height: number): Promise<string> => {
    const { getBlockHash } = await import('./useHyperspace')
    for (let waited = 0; ; waited += LINE_POLL_MS) {
      const hash = getBlockHash(height)
      if (hash) return hash
      if (id !== requestId) throw new Error('canceled')
      if (waited >= LINE_WAIT_MS) throw new Error(`block ${height} is not on this device's line yet`)
      await new Promise((resolve) => setTimeout(resolve, LINE_POLL_MS))
    }
  }

  /**
   * From a persisted ride record to a signed hyperjump: pay if the job asks,
   * poll (lib/cloud.ts driveCloudJob, as for hops), check the proof at Level
   * 1 (lib/cloudRide.ts), refuse a moved head, then sign through completeRide,
   * the one path a local ride takes. A proof that fails the check is never
   * signed. Resolves true when the hyperjump was signed.
   */
  const runCloudRide = async (record: PendingCloudJob, id: number): Promise<boolean> => {
    const ride = record.ride
    if (!ride) return false
    // The HOSAKA the ride's job is at, whichever is set now: its token and claims go nowhere else.
    const jobAt = providerOf(record, get().cloudPrefs.apiUrl)
    if (jobAt === null) { rideFail(KEPT_FOR_DEFAULT_MESSAGE, true); return false }
    const client = cloudClient(jobAt)
    stopCloud()
    const abort = new AbortController()
    const waker = createWaker()
    cloudAbort = abort
    cloudWaker = waker
    let outcome: { job: HosakaJob; record: PendingCloudJob }
    let at = record
    try {
      outcome = await driveCloudJob(client, record, {
        claimIntervalMs: claimIntervalFor(currentSigner.kind),
        onRecord: (r) => {
          at = r
          saveCloudJob(r)
          if (id === requestId) set({ cloud: { ...get().cloud, job: r } })
        },
        onDepositPoll: (d) => {
          if (id === requestId) set({ cloud: { ...get().cloud, checking: false, lastCheck: { at: Date.now(), status: d.status } } })
        },
        onDepositPollError: () => {
          if (id === requestId) set({ cloud: { ...get().cloud, checking: false } })
        },
        onStage: (stage, d) => {
          if (id !== requestId) return
          // The invoice settled after another tab moved you: started, the job would be charged for a proof nobody can sign.
          if (stage === 'paid' && get().prevEventId !== record.prevEventId) throw new CloudFlowError('head_moved', 'Your chain moved before the ride began, so it was not started. What you paid is on your HOSAKA balance.')
          const cloud = get().cloud
          set({
            cloud: {
              ...cloud,
              status: stage,
              invoice: d.invoice === undefined ? cloud.invoice : d.invoice,
              invoiceOpen: stage === 'awaiting_payment' ? (d.invoice ? true : cloud.invoiceOpen) : false,
              progress: d.progress === undefined ? cloud.progress : d.progress,
              message: d.message === undefined ? cloud.message : d.message,
            },
            ...(d.progress !== undefined && d.progress !== null ? { proof: { ...get().proof, progress: d.progress } } : {}),
          })
        },
      }, abort.signal, waker)
    } catch (err) {
      if (id !== requestId || abort.signal.aborted) return false
      const keep = retainsRecord(err)
      if (!keep) clearCloudJob(record.pubkey, record.jobId)
      rideFail(describeCloudError(err), keep)
      sayUnfinished('RIDE', err, moneyAfter(err, at, keep), record.pubkey)
      return false
    } finally {
      if (cloudAbort === abort) { cloudAbort = null; cloudWaker = null }
    }
    if (id !== requestId) return false
    const { job } = outcome
    const final = outcome.record
    const after = job.new_balance_msats ?? job.current_balance_msats
    if (typeof after === 'number') get().noteBalance(after, final.pubkey)
    if (job.status !== 'completed') {
      // HOSAKA refunds a failed job to the balance; the same ride asked
      // again names a new job under the same key, paid from that refund.
      clearCloudJob(final.pubkey, final.jobId)
      rideFail(`HOSAKA could not finish the ride: ${job.error ?? 'no reason given'}. The charge was refunded to your HOSAKA balance.`, false)
      sayUnfinished('RIDE', null, SATS_BACK, record.pubkey)
      return false
    }

    set({ cloud: { ...get().cloud, status: 'verifying', invoice: null, invoiceOpen: false, progress: null, message: 'Checking HOSAKA\'s ride proof on this device.' } })
    let check: CloudRideCheck
    try {
      check = await checkCloudRide(job, { previousId: final.prevEventId, fromHeight: ride.fromHeight, toHeight: ride.toHeight }, rideBlockHash(id))
    } catch (err) {
      // Not judged (the line has not synced a sampled block, the verifier
      // broke): kept, never signed unchecked and never thrown away paid.
      if (id !== requestId) return false
      rideFail(`HOSAKA's ride proof could not be checked yet (${err instanceof Error ? err.message : String(err)}). It is kept: RESUME in the Cloud compute panel checks it and signs it once the line has synced.`, true)
      sayUnfinished('RIDE', 'It could not be checked yet.', PAID_KEPT, record.pubkey)
      return false
    }
    if (id !== requestId) return false
    const failed = check.failed
    if (check.disagreesAt !== null) {
      // The proof and this device's copy of a block disagree, and this device's
      // copy may be the stale one. A paid proof is never thrown away for that.
      // RESUME is no cure: stored line rows are append-only (the first row at a
      // height wins, and they persist across reloads), so it reads the same
      // copy and fails the same way until that copy is corrected.
      rideFail(`HOSAKA's ride proof disagrees with this device's copy of block ${check.disagreesAt}, so nothing was signed and you did not move, and the proof is kept. RESUME fails the same way until this device's copy of that block is corrected. Quote job ${final.jobId.slice(0, 8)} to HOSAKA for a refund.`, true)
      sayUnfinished('RIDE', 'This device could not check it.', PAID_KEPT, record.pubkey)
      return false
    }
    if (failed.length > 0) {
      clearCloudJob(final.pubkey, final.jobId)
      rideFail(`HOSAKA's ride proof failed this device's check (${failed.join('; ')}), so nothing was signed and you did not move. Quote job ${final.jobId.slice(0, 8)} to HOSAKA for a refund.`, false)
      sayUnfinished('RIDE', BAD_PROOF, PAID_JOB, record.pubkey)
      return false
    }
    // Bound to the head it was computed from (§5.3): a head that moved
    // makes it worthless, so it is refused, not signed.
    if (paidHeadGone(final.pubkey, final.prevEventId)) {
      clearCloudJob(final.pubkey, final.jobId)
      rideFail('Your chain moved while HOSAKA was computing the ride, and the proof is bound to where it started, so it was discarded.', false)
      sayUnfinished('RIDE', HEAD_MOVED, PAID_JOB, record.pubkey)
      return false
    }

    const r = job.result as CloudRideResult
    // The head is let go here: completeRide confirms it afresh with the
    // relays and refuses a moved one, as for a ride computed here.
    set({ proof: IDLE_PROOF, cloud: { ...get().cloud, message: 'Signing the hyperjump.' } })
    let landed = false
    let refusal: string | null = null
    let unsigned = false
    try {
      landed = await get().completeRide({
        previousId: final.prevEventId,
        toCoordHex: ride.toCoordHex,
        fromHeight: ride.fromHeight,
        toHeight: ride.toHeight,
        asOf: ride.asOf,
        rootHex: r.root,
        mp: r.mp,
        mnHex: r.mn,
      }, () => id === requestId)
    } catch (err) {
      unsigned = err instanceof UnsignedError
      refusal = err instanceof Error ? err.message : String(err)
    }
    if (!landed) {
      if (id !== requestId) return false
      // Not signed. A moved head makes the proof worthless; anything else
      // (the signer declined, the relays did not answer) keeps it for RESUME.
      const moved = paidHeadGone(final.pubkey, final.prevEventId)
      if (!moved && !unsigned && get().prevEventId !== final.prevEventId) refusal = lostRefusal(final.pubkey) ?? HEAD_UNCONFIRMED_MESSAGE
      if (moved) clearCloudJob(final.pubkey, final.jobId)
      rideFail(`${refusal ?? 'The hyperjump was not signed.'}${moved ? '' : ' The checked ride proof is kept: RESUME in the Cloud compute panel signs it.'}`, !moved)
      sayUnfinished('RIDE', moved ? HEAD_MOVED : unsigned ? UNSIGNED : 'It could not be signed yet.', moved ? PAID_JOB : PAID_KEPT, record.pubkey)
      return false
    }
    clearCloudJob(final.pubkey, final.jobId)
    const cost = typeof job.cost_msats === 'number' ? job.cost_msats : final.costMsats
    set({ spentMsats: addSpent(get().genesisId, cost) })
    set({
      cloud: {
        ...IDLE_CLOUD,
        balance: get().cloud.balance,
        limits: get().cloud.limits,
        provider: get().cloud.provider,
        last: { jobId: final.jobId, action: 'ride', costMsats: cost, lookupId: null, at: Date.now() },
      },
    })
    useToast.getState().show({ label: `HOSAKA RIDE COMPLETE - ${final.jobId.slice(0, 8)}`, meta: 'Checked on this device and signed. Thanks for using HOSAKA!', mark: 'hosaka' })
    return true
  }
  cloudRideRunner = runCloudRide

  /**
   * Every login and every reconnect that ends in a switch goes through here.
   * Each takes a ticket when it starts; a slow one (a bunker on a sleeping
   * phone, an extension prompt left open) that finishes after a newer one
   * started, or after the identity changed some other way, is closed instead
   * of switched to, and its error is dropped: a late answer never undoes a
   * newer choice (review of #353, 2026-10-15).
   */
  let loginTicket = 0
  let switchCount = 0
  const login = async (make: () => Signer | Promise<Signer>, errorPrefix = '', quiet: () => boolean = () => false): Promise<void> => {
    const ticket = ++loginTicket
    // Real switches of identity, counted by switchTo. Not the signer object:
    // the store replaces that in the background for the SAME identity (the
    // stand-in going live, a retry rebuilding a dead channel), and that must
    // not drop a login the user is making (review of #353).
    const switches = switchCount
    const current = (): boolean => ticket === loginTicket && switches === switchCount
    const fail = (err: unknown): void => {
      if (current() && !quiet()) set({ loginError: `${errorPrefix}${err instanceof Error ? err.message : String(err)}` })
    }
    let signer: Signer
    try {
      signer = await make()
    } catch (err) {
      fail(err)
      return
    }
    if (!current()) { void signer.close?.(); return }
    // A signer must name a real key before it becomes the identity.
    if (!/^[0-9a-f]{64}$/.test(signer.pubkey)) { void signer.close?.(); fail(new Error('The signer gave a key that is not a valid public key.')); return }
    // switchTo counts the switch before anything in it can throw, so its own
    // failure is this attempt's to report: judged by the ticket alone.
    try { await switchTo(signer) } catch (err) {
      if (ticket === loginTicket && !quiet()) set({ loginError: `${errorPrefix}${err instanceof Error ? err.message : String(err)}` })
    }
  }

  const switchTo = async (signer: Signer): Promise<void> => {
    // The old identity's acks kept for the window are written to its chain first.
    flushPublishMarksNow()
    switchCount++
    // The rows a check covered were the old identity's.
    if (coveredFor !== signer.pubkey) { coveredByRows.clear(); coveredFor = null }
    // Whatever was waiting to sign as the old identity ends without a word: moves of yours waiting on THE DRAIN too.
    cancelWaitingMoves()
    chainEpoch++
    // A cloud flow in progress was signing as the old identity; it ends here.
    stopCloud()
    requestId++
    const outgoing = currentSigner
    currentSigner = signer
    // A locked key ends here: what waited on it signs with the same key
    // logged in again, or ends, and nothing is asked about it any more.
    const lock = keyLocked
    keyLocked = null
    // No identity is lost to a switch (owner ruling, 2026-11-19): the one
    // left and the encrypted key behind a lock are kept in the identities
    // store under their pubkeys, and the one switched to is recorded as in
    // use. The signer pref below is one slot and is overwritten; the store is
    // what the login's list switches back from. Nothing here waits or signs.
    holdIdentity(outgoing, false, false)
    if (lock?.ncryptsec) void recordHeld({ pubkey: lock.handle.signer.pubkey, kind: 'local', ncryptsec: lock.ncryptsec })
    holdIdentity(signer, true, true)
    if (lock) {
      if (signer.pubkey === lock.handle.signer.pubkey && signer.kind === 'local' && signer.secretKey) lock.handle.release(signer)
      else lock.handle.abandon()
    }
    // A new signer: whether the old one was on another account is old news.
    otherAccountNoticed = null
    heldAsked = null
    if (useToast.getState().toast?.mark === 'signer') useToast.getState().dismiss()
    saveSignerPref(prefOf(signer))
    // No spawn is signed here. A returning identity loads from local storage now
    // and from the relay a moment later (self-sync), and a brand-new one sits at
    // its spawn coordinate until its first move. So switching to a bunker or an
    // extension never makes it sign anything just to log in.
    // Drawn at once, its signatures checked in the background (below).
    const local = rowsFirst(signer.pubkey) ? null : loadChain(signer.pubkey, true)
    const base = local ? derive(local) : provisionalChain(signer.pubkey)
    noteInHand(signer.pubkey, local)
    // A broken-chain notice or respawn confirm left open was about the old
    // identity's chain; it must never respawn the new one.
    useChainUi.getState().setBrokenView(null)
    set({
      identity: { pubkey: signer.pubkey, npub: nip19.npubEncode(signer.pubkey) },
      signerKind: signer.kind,
      signerSession: signer.session ?? null,
      generatedKey: signer.kind === 'local' && !!signer.minted,
      loginError: null,
      keyLock: null,
      keyLockError: null,
      ...base,
      cursor: base.position,
      pendingTarget: null,
      plan: null,
      spentMsats: loadSpent(base.genesisId),
      respawns: loadRespawns(signer.pubkey),
      proof: IDLE_PROOF,
      publishError: null,
      spectate: null,
      focus: null,
      transit: null,
      cloud: { ...IDLE_CLOUD, limits: get().cloud.limits, provider: get().cloud.provider, balance: loadBalance(signer.pubkey) },
      // A new identity, a new question: the old one's answer and its prompt
      // say nothing about this one (selfSync.ts asks again on the switch).
      selfCheck: { pubkey: signer.pubkey, status: 'checking' },
      chainSync: null,
      chainCatchUp: null,
      chainLoad: null,
      chainConflict: null,
      forkNotice: null,
      // LIVE or LOCAL is the identity's own: a new one is LIVE, never LOCAL
      // because the last one was (loadLive).
      live: loadLive(signer.pubkey),
    })
    // The word for a store that stopped answering (sayStoreStuck) is about the
    // identity it was said for: it goes with it, and comes back with it while still so.
    if (useToast.getState().toast?.meta === STORE_STUCK_META) useToast.getState().dismiss()
    if (chainStuck(signer.pubkey)) sayStoreStuck()
    // Before the save below: until IndexedDB has been read, that save must not
    // put this copy over the one kept there (hydrateChain).
    hydrateChain(signer.pubkey)
    outbound.delete(signer.pubkey)
    outboundOf(signer.pubkey)
    if (local) saveChain(base.events, base.published, base.chain, base.held)
    startSignatureCheck(signer.pubkey, local?.unchecked ?? [])
    // A pending cloud job of THIS identity, if there is one, picks up where it stopped,
    // and so do the cubes of its last paid hop.
    void get().resumeCloudJob()
    void get().collectCloudKeys()
  }

  /**
   * The spectated chain shown: whole (setSpectateChain), or its newest stretch while the rest is read (`stretch`,
   * setSpectateStretch).
   */
  const showSpectated = (pubkey: string, events: NostrEvent[], actions: ActionEvent[], status: SpectateState['status'] | undefined, stretch: boolean): void => {
    const prev = get().spectate
    if (!prev || prev.pubkey !== pubkey) return
    const head = actions[actions.length - 1]
    // A chain that grew under an explorer parked in its history leaves the
    // explorer where it was; one that was replaced (a respawn) snaps to head.
    // A stretch grows at its old end, so there the same action is found by
    // its id, at whatever index it has now.
    const was = get().exploreIndex
    const parked = was === null ? undefined : prev.actions[was]?.id
    const index = was === null ? -1 : prev.stretch ? (parked === undefined ? -1 : actions.findIndex((a) => a.id === parked)) : was
    const keep = index >= 0 && index < actions.length && actions[index]?.id === parked
    // Where they stand: a chain a rejected proof stops stands at the last
    // action that counts, from the stop on, where their avatar is drawn
    // among the others (spectateFreeze; owner, 2026-11-13), not at an empty
    // newest move.
    const freeze = spectateFreeze(actions)
    const placeOf = (i: number): ActionEvent => (freeze && i >= freeze.index ? freeze.at : actions[i])
    const at = keep ? placeOf(index) : head && placeOf(actions.length - 1)
    // Where the spectation began: where they were last seen, else their
    // spawn. With no chain (none on the relay, or the relay unreachable) the
    // scene stays there rather than going back to the spawn (owner, 2026-11-14).
    const start = prev.known ?? spawnOf(pubkey)
    const lastActive = head?.createdAt ?? prev.lastActive
    // Under a driven view (BUILD mode) the scene stays on the build cursor,
    // which the chain does not move, with one exception: while the chain is
    // still being fetched, each chain that arrives takes the cursor from
    // where it was last aimed (where they were seen, or the chain already in
    // hand) to their head, unless you already moved it. After that their new
    // actions move their avatar, not your cursor.
    if (get().focus?.drive) {
      const aimed = prev.actions.length === 0 ? start : (spectateFreeze(prev.actions)?.at ?? prev.actions[prev.actions.length - 1])
      set({
        spectate: { ...prev, events, actions, lastActive, status: status ?? (head ? 'live' : 'empty'), stretch: stretch || undefined },
        exploreIndex: null,
      })
      const s = get()
      // Where they stand, as their avatar is drawn (lib/buildCursor.ts avatarInBuild, focusStand).
      const stand = head && placeOf(actions.length - 1)
      if (prev.status === 'loading' && stand && samePosition(s.cursor, aimed.position) && s.anchorPlane === aimed.plane) s.aimView(stand.position, stand.plane)
      return
    }
    const to = at ?? start
    // The same place kept as the same object, so a chain that agrees with
    // where they were seen changes nothing on screen.
    const anchor = samePosition(get().anchor, to.position) ? get().anchor : { ...to.position }
    // A plane switched while watching (togglePlane) holds until they move: a
    // new head shows their plane; a fetch that only brings older events, or
    // the same ones again, keeps it (counts said a refetch was a move).
    const moved = (head?.id ?? null) !== (prev.actions[prev.actions.length - 1]?.id ?? null)
    set({
      spectate: {
        ...prev,
        events,
        actions,
        lastActive,
        status: status ?? (head ? 'live' : 'empty'),
        stretch: stretch || undefined,
      },
      exploreIndex: keep ? index : null,
      anchor,
      anchorPlane: moved ? to.plane : get().anchorPlane,
    })
  }

  /**
   * A free view keeps its anchor where VIEW put it and lets the cursor roam
   * the field, exactly as at your head: the camera follows the cursor, and
   * nothing re-anchors per press. Only when the cursor leaves the field's
   * reach does the view jump to it, the way a commit re-anchors on the avatar,
   * so a long walk costs one re-anchor every field width rather than one
   * per step.
   */
  const rideView = (next: Position): void => {
    const { anchor, scaleExp, focus } = get()
    if (!focus?.drive || get().atHead()) return
    const far = (['x', 'y', 'z'] as const).some((axis) => Math.abs(cellDelta(next[axis], anchor[axis], scaleExp)) > GRID_RADIUS)
    if (far) set({ anchor: { ...next }, focus: { ...focus, position: { ...next } } })
  }

  /**
   * COMMIT, toward the cursor (`walk` null) or toward one WALK step. Both
   * share every check below; WALK differs only in what it aims at, what
   * counts as still aimed, and that it never asks HOSAKA for a quote.
   */
  const commitToward = async (walk: { target: Position; stillAimed: () => boolean } | null, whole = false): Promise<void> => {
    // Is a newer deploy requiring newer chain rules (lib/versionGate.ts)?
    // Asked now, alongside the head checks below, and waited for
    // before any proof is computed or any HOSAKA sats are spent; whyNoMove
    // gives the answer. A recent answer is in hand at once, with no wait.
    const versionLook = lookBeforeMove()
    // One proof at a time. X cancels a commit you regret.
    if (get().proof.status === 'computing') return
    // Looking at history: nothing here is a place you can move from. Your own VIEW is (hopHome): a hop from it goes to
    // the view's cursor and VIEW stays (owner, 2026-12-03).
    if (!hopHome(get())) return
    // A ride under way, chained from a stop too (no boarding then): its proof is bound to this head, so nothing moves
    // you until it lands (store/rideScreen.ts). The ride screen shows no way to move; this is the backstop.
    if (rideUnderWay(get())) return

    // A held chain that met a chain on the relays waits for its answer: a
    // move now would only lengthen one side of a choice not yet made.
    if (get().chainConflict) {
      const message = get().chainConflict!.kind === 'held'
        ? 'This identity has a chain on the relays as well as this one. Choose which to keep first.'
        : 'Another device published moves from the same point as your unpublished ones. Choose which to keep first.'
      set({ proof: { ...IDLE_PROOF, status: 'infeasible', message } })
      // A prompt that was set aside comes back: the question is why nothing moved.
      useChainUi.getState().setPromptAside(false)
      return
    }

    // A game holds the avatar, or the chain is broken:
    // nothing here may be signed (whyNoMove).
    const noMove = whyNoMove(get().actions())
    if (noMove) {
      set({ pendingTarget: null, proof: { ...IDLE_PROOF, status: 'infeasible', message: noMove } })
      return
    }

    // What this commit was pressed for, held across every wait below. The
    // look at the relay, the first move's check and its signer, and HOSAKA's
    // caps can each take seconds, and the cursor is free to move meanwhile:
    // into BUILD mode or a VIEW, where it is a build cursor or a view's
    // cursor and never a destination, or simply re-aimed at your head. A move
    // reading the cursor after the wait flew to wherever it had gone (found
    // in review, 2026-10-07). So the move goes where it was aimed when it was
    // pressed, from your head, or not at all.
    // A WALK step is aimed at its own target, not at the cursor, which by
    // then is out at the last step queued; it stays aimed while the walk
    // still has it next.
    const aimedCursor = { ...(walk ? walk.target : get().cursor) }
    // The plane too: from your own VIEW, the plane the view shows, which may be the other one (hopPlane). A VIEW turned
    // back while the commit waits is an aim changed, as a moved cursor is.
    const aimedPlane = hopPlane(get())
    const lostAim = (): boolean => {
      const now = get()
      if (hopHome(now) && (walk ? walk.stillAimed() : samePosition(now.cursor, aimedCursor)) && hopPlane(now) === aimedPlane) return false
      set({ pendingTarget: null, proof: { ...IDLE_PROOF, status: 'infeasible', message: hopHome(now) ? AIM_CHANGED_MESSAGE : LEFT_HEAD_MESSAGE } })
      return true
    }

    // A paid ride or hop is kept for where you stand, and this move would waste it: asked once, before anything is proved.
    const may = mayLeaveRide()
    if (may !== true) {
      if ((await may) !== 'go') return
      if (get().proof.status === 'computing' || lostAim()) return
    }

    // The head is confirmed before anything is computed or signed.
    //
    // An action names the one before it, so an action signed from a head
    // another device or tab has already moved past forks the chain, and a
    // fork ends the whole chain for every reader (arkinox, 2026-10-08). The
    // live subscription usually has us up to date; this closes the gap
    // between an event reaching the relay and reaching us, and refuses to
    // sign when the relays cannot say (confirmHead). LOCAL changes nothing
    // here: it decides what this device publishes, not whether it can read.
    //
    // Only for a chain that exists. A provisional identity's question is a
    // different one (does it have a chain at all?) and is answered below.
    //
    // A WALK step does not ask the relays here, only before it is signed
    // (arkinox, 2026-10-31): the relays' look before the proof was most of
    // a step's wait, and a step's proof takes milliseconds, so a head that
    // moved meanwhile costs only that proof. The look before signing still
    // refuses it, and the walk stops there (headMovedUnder); the next press
    // walks on from the new head. What this device can check without a relay (the
    // saved chain read in, its signatures, another tab's move) is still
    // checked now, so the proof starts from the head this browser knows.
    if (get().events.length > 0) {
      const beforeHead = get().prevEventId
      const refusal = walk
        ? await headCheckedHere()
        : await confirmHead(() => set({ proof: { ...IDLE_PROOF, message: HEAD_RETRYING_MESSAGE } }))
      if (versionLook instanceof Promise) await versionLook
      if (refusal === STALE_CONFIRMATION) return
      if (refusal) {
        set({ pendingTarget: null, proof: { ...IDLE_PROOF, status: 'infeasible', message: refusal } })
        return
      }
      // On a held chain, a relay chain does not move you: it raises the prompt.
      if (get().chainConflict) return
      // The look may have brought a game's entry: a game holds the avatar now.
      const noMoveNow = whyNoMove(get().actions())
      if (noMoveNow) {
        set({ pendingTarget: null, proof: { ...IDLE_PROOF, status: 'infeasible', message: noMoveNow } })
        return
      }
      // Before the aim: adopting another device's move carries the cursor
      // with it, and that is the reason to give, not "the cursor changed".
      if (get().prevEventId !== beforeHead) {
        set({
          pendingTarget: null,
          proof: { ...IDLE_PROOF, status: 'infeasible', message: headMovedWords(get().events, 'Re-aim from where you are now.') },
        })
        return
      }
      if (lostAim()) return
    }

    // A provisional identity (logged in or loaded, never placed) has no
    // genesis yet. Its spawn is signed now, on this first deliberate move, and
    // never at login or on load: this is the only spawn a switched-in
    // identity ever signs. Before signing, the self-check gets a short wait
    // to say whether the identity already has a chain (lib/chainHold.ts
    // firstMove; arkinox, 2026-10-01):
    //
    // | Check | First move |
    // |---|---|
    // | found | the relay chain has placed you: nothing is signed, re-aim from its head |
    // | none | sign the spawn: a normal new chain, published per LIVE |
    // | unknown, or no answer in time | sign the spawn, and HOLD the chain on this device |
    if (get().events.length === 0) {
      // Nothing lined up is no reason to sign a spawn.
      if (samePosition(get().position, aimedCursor) && aimedPlane === get().headPlane) return
      if (!(await signFirstSpawn(lostAim))) return
    }

    // The hop lands in the plane it was aimed in. From a VIEW of the other plane that is the plane the view shows: it
    // goes with the request (pendingPlane, the route's plane), never into the lined-up `plane`, which follows only when
    // the hop lands, so a move refused, declined or set aside leaves MAIN as it was (review of #1163).
    const plane = aimedPlane
    const fromView = !get().atHead()
    const { position, headPlane, prevEventId, proof } = get()
    const cursor = aimedCursor
    if (proof.status === 'computing') return
    // Nothing lined up: same cell, same plane.
    if (samePosition(position, cursor) && plane === headPlane) return
    // A previous cloud failure has been read by now; a new commit starts
    // clean. A kept job stays kept.
    if (get().cloud.status === 'error') set({ cloud: { ...get().cloud, status: 'idle', message: null } })

    // Route by feasibility: a hop straight to the cursor when the Cantor tree
    // fits this machine; otherwise HOSAKA, when cloud mode is on and it sells
    // the height (a cloud hop lands at the cursor, a cloud sidestep past the
    // wall); otherwise a local Merkle sidestep across the blocking wall(s),
    // landing 1 gibson past the boundary, not at the cursor, so the cursor
    // keeps the rest of the journey for the next commit (lib/cloud.ts
    // lib/movePlan.ts). The ceiling this commit will actually attempt: the
    // protocol's hard cap, lowered to what calibration measured THIS machine
    // finishing in budget (lib/calibration.ts). Routing, the sidestep landing
    // and the worker all use the same number, so a hop the machine cannot
    // finish becomes a sidestep at the real ceiling instead of a stalled tab.
    // A WALK step's ceiling is h12 at most (lib/walkSidestep.ts; arkinox,
    // RULED 2026-12-06): above it the walk sidesteps, and HOP keeps the
    // machine's own ceiling.
    const ceiling = walk ? walkCeiling() : Math.min(MAX_COMPUTE_HEIGHT, recommendedHopHeight())
    const estimate = estimateHopCost(
      position.x, position.y, position.z,
      cursor.x, cursor.y, cursor.z,
      plane,
      ceiling,
    )
    if (!estimate.exceedsLimit) {
      const issue = movementCapabilityIssue('hop', position, cursor, plane)
      if (issue) {
        set({ proof: { ...IDLE_PROOF, status: 'infeasible', message: issue } })
        return
      }
      const to = { ...cursor }
      const id = ++requestId
      if (walk) walkHopId = id
      set({
        pendingTarget: to,
        pendingPlane: plane,
        plan: null,
        proof: { ...IDLE_PROOF, status: 'computing', mode: 'hop' },
      })
      postProof({ id, mode: 'hop', from: position, to, plane, prevEventId, maxComputeHeight: ceiling })
      return
    }

    // A wall is in the way. A sidestep buys exactly 1 gibson through a wall
    // (spec 6.3), so the route is hops to the leaf touching the wall, the
    // sidestep, hops on, for every wall and every block boundary above the
    // ceiling between here and the cursor. HOSAKA, when it is on, raises the
    // hop ceiling to its cap, so a paid hop replaces the walk wherever it
    // reaches; its steps are quoted together and paid with one deposit before
    // the route starts. Each step is its own event; the route runs them in
    // order and pauses when a signature is declined.
    if (get().cloudPrefs.mode !== 'off' && get().cloud.limits === null) {
      set({ proof: { ...IDLE_PROOF, status: 'computing', mode: 'hop', message: 'Asking HOSAKA for its caps.' } })
      await ensureCloudLimits()
      set({ proof: IDLE_PROOF })
      if (lostAim()) return
    }
    // Local first, per step, as the button promised (lib/movePlan.ts): the
    // step is this machine's whenever it has one; HOSAKA's caps enter only
    // at a boundary this machine cannot cross (nextActionFor makes the same
    // choice). Only a step nobody can take is refused here.
    // WALK plans with its own hop ceiling. The walls from h13 up to this
    // machine's own hop ceiling were WALK hops and sidestep now (the ruling);
    // a wall above that ceiling keeps its old stop: the profile's offload
    // height, never below one above the machine's ceiling, so under LOOT or
    // TIME the walk stops there (WALK_NEEDS_HOSAKA_MESSAGE) and HOP offers the
    // paid hop that leaves the key, exactly as before.
    const ceilings: Ceilings = walk ? walkCeilings(cloudCeilings(), ceiling) : cloudCeilings()
    const step = nextStep(position, cursor, ceilings)
    if (!step) return
    if (step.source === 'infeasible') {
      set({
        plan: null,
        proof: {
          ...IDLE_PROOF,
          status: 'infeasible',
          message: `The next step crosses a boundary (h${step.maxHeight}) higher than this machine${ceilings.cloudHop ? ' or HOSAKA' : ''} computes (sidestep cap h${Math.max(ceilings.sidestep, ceilings.cloudSidestep)}). Line up a nearer cursor${ceilings.cloudHop ? '' : ', or turn the cloud on'}.`,
        },
      })
      return
    }
    // SINGLE: one action per commit. The cursor may sit any distance away;
    // the commit executes only the first step of the way there, the one the
    // button named (a hop to the cursor, a hop to the boundary, a sidestep
    // through it, or HOSAKA's version of either), and lands where that step
    // lands. The cursor stays, so the next commit names the next step.
    //
    // AUTOMATIC: the whole route, its steps run in order, pausing only for a
    // declined signature or a step that fails. A long walk is dozens of
    // identical presses otherwise, which is what this is for.
    // A WALK step is one press, so its route is the whole of it.
    const target = walk || whole || get().moveMode === 'auto' ? { ...cursor } : { ...step.to }
    const one = planSummary(position, target, ceilings)
    const funded = one.cloudSteps === 0
    // WALK never pays on its own: a step HOSAKA would have to sell stops the
    // walk here, and HOP is where the offer is made.
    if (walk && !funded) {
      set({ plan: null, proof: { ...IDLE_PROOF, status: 'infeasible', message: WALK_NEEDS_HOSAKA_MESSAGE } })
      return
    }
    // A route HOSAKA sells steps of would write over a kept job: refused
    // before any quote or invoice, as rideViaHosaka refuses.
    if (!funded && refusesOverKeptJob()) {
      set({ plan: null, proof: { ...IDLE_PROOF, status: 'infeasible', message: KEPT_JOB_MESSAGE } })
      return
    }
    set({
      plan: {
        target,
        ceilings,
        summary: one,
        done: 0,
        step,
        status: funded ? 'running' : 'funding',
        message: null,
        awaiting: null,
        startedAt: Date.now(),
        ...(walk ? { walk: true as const } : {}),
        plane,
        ...(fromView ? { view: true as const } : {}),
      },
    })
    if (funded) startPlanStep()
    else await quoteRoute(++requestId)
  }

  // WALK's lanes (see `lanes` above): prove ahead, sign several at once, land in order.

  /**
   * The lanes are still the walk's: no cancel, respawn or switch since they
   * began (each bumps requestId), and WALK is on. Dropped when not.
   */
  const lanesAlive = (): boolean => {
    if (lanes.list.length === 0) return true
    const sameChain = chainEpoch === lanes.chainEpoch && get().identity.pubkey === lanes.pubkey
    if (requestId === lanes.ownId && sameChain && get().walking) return true
    // Ended by something else (an X, a HOSAKA flow, a retired old-format
    // hop, a respawn or a switch): the lanes go, a proof of theirs is
    // stopped, a 'computing' only they held is cleared, and the walk hears
    // of it, so it never waits on lanes that are gone.
    if (lanes.proving) cancelProof()
    dropLanes()
    const s = get()
    if (s.proof.status === 'computing' && s.plan === null && s.cloud.status === 'idle') set({ pendingTarget: null, proof: IDLE_PROOF })
    const message = sameChain && s.walking ? WALK_LANES_ENDED_MESSAGE : null
    queueMicrotask(() => { if (message) laneHooks?.failed(message); else laneHooks?.dropped() })
    return false
  }

  /** The panel's proof once a step has landed: done, as finishProof leaves it. */
  const doneProof = (msg: Extract<ProofResponse, { type: 'done' }>): ProofState => ({
    status: 'done', mode: msg.mode, progress: 1, elapsedMs: msg.elapsedMs, proofHash: msg.proofHash, terrainK: msg.terrainK,
    lca: msg.lca, totalOps: msg.totalOps, message: null, source: 'local', costMsats: null, lookupId: null,
  })

  /**
   * The walk cannot go on: what is signed, in order, from the front goes on
   * the chain first when `land` (it is real; never when the head moved under
   * the lanes, where it would fork), then every lane goes, and the walk hears
   * why. A proof still computing is stopped and its answer ignored.
   */
  const failLanes = (message: string, land = true): void => {
    if (land) landLanes(false)
    const had = lanes.list.length > 0 || lanes.proving
    if (lanes.proving) cancelProof()
    dropLanes()
    requestId++
    if (had || get().proof.status === 'computing') set({ pendingTarget: null, proof: { ...IDLE_PROOF, status: 'infeasible', message } })
    laneHooks?.failed(message)
  }

  /** Why nothing may be signed onto your chain now, or null (as finishProof refuses). */
  const laneRefusal = (): string | null => whyNoMove(get().actions()) ?? (get().chainConflict ? CHOOSE_FIRST_MESSAGE : null)

  /** One lane onto the chain: what finishProof does once a hop is signed and checked. */
  const landLane = (lane: WalkLane): void => {
    const msg = lane.msg!
    const event = lane.event!
    const plane = lanes.plane
    const now = get()
    const side = lane.kind === 'sidestep'
    const stats: ChainStats = {
      ...now.chain,
      hops: now.chain.hops + (side ? 0 : 1),
      sidesteps: now.chain.sidesteps + (side ? 1 : 0),
      totalOps: now.chain.totalOps + (side ? 0 : msg.totalOps),
      totalHashes: now.chain.totalHashes + (side ? msg.totalOps : 0),
      totalMs: now.chain.totalMs + msg.elapsedMs,
    }
    const nextEvents = appendOne(now.events, event)
    const nextPublished = withStatus(now.published, event.id, 'queued')
    set({
      position: lane.to,
      headPlane: plane,
      ...(now.atHead() ? { anchor: lane.to, anchorPlane: plane } : {}),
      events: nextEvents,
      prevEventId: event.id,
      published: nextPublished,
      chain: stats,
      positionHistory: appendOne(now.positionHistory, lane.to),
    })
    saveChain(nextEvents, nextPublished, stats)
    lanes.lastDone = msg
    lanes.baseHead = event.id
    if (msg.region) {
      useSecrets.getState().hold([{
        lookupId: msg.region.lookupId,
        keyHex: msg.region.keyHex,
        height: Math.max(...msg.region.heights),
        heights: { x: msg.region.heights[0], y: msg.region.heights[1], z: msg.region.heights[2] },
        base: { x: msg.region.base[0], y: msg.region.base[1], z: msg.region.base[2] },
        plane,
        source: 'hop',
        eventId: event.id,
        at: Math.floor(Date.now() / 1000),
      }])
      scanHeldKey(msg.region.lookupId, msg.region.keyHex, true)
      if (get().cloudPrefs.profile === 'loot') {
        const n = Math.max(...msg.region.heights)
        void holdDestinationCubes(lane.to, plane, destinationHeights(n, localKeyCeiling()), MAX_COMPUTE_HEIGHT, 'hop', event.id)
      }
    }
  }

  /**
   * Land every lane at the front that is signed, in order. Each is checked
   * against the chain as it stands now: what the live feed held back is
   * folded first, and a head that is not the one the lane was proved from, a
   * game, or a chain choice stops the walk (`fail`) with nothing landed.
   */
  const landLanes = (fail = true, spread = false): void => {
    let landed = false
    while (lanes.list.length > 0 && lanes.list[0].state === 'signed') {
      if (!lanesAlive()) return
      const lane = lanes.list[0]
      if (lane.event) {
        // One step per task when spread: signatures that come back together
        // (a remote signer answering several at once, or the front one
        // answering last) land one after another with the thread given back
        // between, so the chain counts up 1, 2, 3 across frames instead of
        // jumping by several inside one long frame (owner, 2026-12-03).
        if (spread && landed) { landSoon(); return }
        foldDeferred()
        const refusal = laneRefusal() ?? (get().prevEventId !== lane.prevId ? headMovedWords(get().events, 'Re-aim from where you are now.') : null)
        if (refusal) { if (fail) failLanes(refusal, false); return }
        const epoch = lanes.epoch
        laneSince('wait', lane.provedAt)
        landLane(lane)
        landed = true
        // The landing's own store change can stop the walk (its subscribers run inside set).
        if (epoch !== lanes.epoch) return
      }
      lanes.list.shift()
      if (lanes.list.length === 0 && get().proof.status === 'computing') set({ pendingTarget: null, proof: lanes.lastDone ? doneProof(lanes.lastDone) : IDLE_PROOF })
      laneHooks?.landed()
    }
  }

  /** The rest of the signed lanes at the front, in a task of their own (landLanes spread). */
  let landing: number | null = null
  const landSoon = (): void => {
    if (landing === lanes.epoch) return
    const epoch = lanes.epoch
    landing = epoch
    void yieldTask('land').then(() => {
      if (landing === epoch) landing = null
      if (epoch === lanes.epoch) landLanes(true, true)
    })
  }

  /** Ask the signer for the proved lanes, front first, up to WALK_SIGNS_OUT at once. */
  const signLanes = (): void => {
    for (const lane of lanes.list) {
      if (lanes.signsOut >= WALK_SIGNS_OUT) return
      if (lane.state !== 'proved') continue
      lane.state = 'signing'
      lane.signing = signLane(lane)
    }
  }

  const signLane = async (lane: WalkLane): Promise<void> => {
    const epoch = lanes.epoch
    const live = (): boolean => epoch === lanes.epoch && lanesAlive()
    lanes.signsOut++
    try {
      // The head is confirmed immediately before every signature (arkinox,
      // 2026-10-08), this lane's own look, while the lanes before it wait on
      // theirs: a move another device made from your head stops the walk.
      // One look at a time, in chain order: a look that has to reconnect
      // drops every relay socket, which would cut the others' looks short.
      const before = lanes.confirming
      let done = (): void => {}
      lanes.confirming = new Promise<void>((r) => { done = r })
      let unconfirmed: Awaited<ReturnType<typeof confirmHead>>
      try {
        const turnFrom = laneNow()
        await before
        laneSince('turn', turnFrom)
        if (!live()) return
        const lookFrom = laneNow()
        unconfirmed = await confirmHead(() => {})
        laneSince('look', lookFrom)
      } finally {
        done()
      }
      if (!live()) return
      if (unconfirmed === STALE_CONFIRMATION) { if (lanesAlive()) failLanes(HEAD_UNCONFIRMED_MESSAGE, false); return }
      if (unconfirmed) { failLanes(unconfirmed); return }
      foldDeferred()
      const refusal = laneRefusal() ?? (get().prevEventId !== lanes.list[0]?.prevId ? headMovedWords(get().events, 'Re-aim from where you are now.') : null)
      if (refusal) { failLanes(refusal, false); return }
      // Signed as it was proved, by the key it was proved for: else its id,
      // which the steps after it name, would not be this event's.
      if (currentSigner.pubkey !== lane.by || withNoBroadcast(lane.template!, currentSigner.pubkey) !== lane.template) { failLanes(WALK_STEP_CHANGED_MESSAGE); return }
      let event: NostrEvent
      const signFrom = laneNow()
      try {
        event = await get().signEvent(lane.template!)
      } catch (err) {
        if (live()) failLanes(signingFailed(err, currentSigner.kind))
        return
      }
      laneSince('sign', signFrom)
      // A remote signer's answer arrives in its relay's message (a kind 24133
      // reply): the hop's own check and the landing (a store update, its
      // renders and the save) go in a task of their own, not inside it
      // (owner, 2026-11-21: "smooth until I'm getting movements back from
      // the signer"). A local key signs at once, inside the task of the head
      // look's relay reply: its check and landing get a task of their own as
      // well, so one step is never the look, the signature, the check, the
      // landing and its renders all in one long task (owner's diag of
      // 2026-12-14: one task of 150 to 977 ms per step on a long chain).
      await yieldTask('land')
      if (!live()) return
      // The steps after it were proved from this very id.
      if (event.id !== lane.id) { failLanes(WALK_SIGNED_OTHER_MESSAGE); return }
      // Level 1 under its own signed id before it is kept (spec 5.11, 8.7.2), as every move computed here is.
      if (lane.kind === 'sidestep') {
        // Off the main thread, as a COMMIT's sidestep is checked (lib/sidestepCheck.ts).
        const failed = await localSidestepFailures(event, lane.prevCoordHex!, lane.to, lanes.plane, lane.prevId!)
        if (!live()) return
        if (failed.length > 0) { failLanes(`${LOCAL_SIDESTEP_CHECK_FAILED_MESSAGE} (${failed.join(', ')})`); return }
      } else {
        const failed = localHopFailures(event, lane.prevCoordHex!, lane.to, lanes.plane, lane.prevId!)
        if (failed.length > 0) { failLanes(`${LOCAL_CHECK_FAILED_MESSAGE} (${failed.join(', ')})`); return }
      }
      lane.event = event
      lane.state = 'signed'
      landLanes(true, true)
    } finally {
      if (epoch === lanes.epoch) {
        lanes.signsOut--
        signLanes()
      }
    }
  }

  /**
   * Prove the next waiting lane, from where the lane before it lands (or
   * your head) and naming that lane's event (or your head) as the one
   * before it. One proof at a time; the answer comes to walkLaneProof.
   */
  const proveNext = async (): Promise<void> => {
    if (lanes.proving || !lanesAlive()) return
    const i = lanes.list.findIndex((l) => l.state === 'waiting')
    if (i < 0) return
    const before = i > 0 ? lanes.list[i - 1] : null
    if (before && before.id === null) return
    const lane = lanes.list[i]
    const epoch = lanes.epoch
    lanes.proving = true
    // What this device can check without a relay, as before any WALK step's
    // proof (headCheckedHere): the saved chain's signatures, another tab's move.
    const checkedFrom = laneNow()
    const here = await headCheckedHere()
    laneSince('check', checkedFrom)
    if (epoch !== lanes.epoch || !lanesAlive()) return
    if (here === STALE_CONFIRMATION) { lanes.proving = false; if (lanesAlive()) failLanes(HEAD_UNCONFIRMED_MESSAGE, false); return }
    if (here) { lanes.proving = false; failLanes(here); return }
    const s = get()
    // Another tab's move just taken in, or anything else that moved your
    // head since the walk handed this step over: nothing is proved from it.
    if (!before && (s.prevEventId !== lanes.baseHead || !samePosition(s.position, lane.from))) {
      lanes.proving = false
      failLanes(headMovedWords(s.events, 'Re-aim from where you are now.'), false)
      return
    }
    if (before) {
      lane.prevId = before.id
      lane.prevCoordHex = before.coordHex
      lane.prevCreatedAt = before.createdAt
    } else {
      lane.prevId = s.prevEventId
      lane.prevCoordHex = chainHead(parsedChain(s.events))?.coordHex ?? ''
      lane.prevCreatedAt = s.events[s.events.length - 1]?.created_at ?? 0
    }
    if (lane.still) {
      lane.id = lane.prevId
      lane.coordHex = lane.prevCoordHex
      lane.createdAt = lane.prevCreatedAt
      lane.state = 'signed'
      lanes.proving = false
      landLanes(true, true)
      void proveNext()
      return
    }
    const id = ++requestId
    lanes.ownId = id
    lane.proofId = id
    lane.state = 'proving'
    lane.askedAt = laneNow()
    set({ pendingTarget: { ...lane.to }, pendingPlane: lanes.plane, ...(get().proof.mode !== lane.kind ? { proof: { ...get().proof, mode: lane.kind } } : {}) })
    postProof({ id, mode: lane.kind, from: lane.from, to: lane.to, plane: lanes.plane, prevEventId: lane.prevId!, maxComputeHeight: walkCeiling() })
  }

  /**
   * A proof answer for a lane: its event is made now, exactly as it will be
   * signed, so its id is known and the next lane is proved from it at once
   * while this one waits on the relays and the signer. Null when the answer
   * was not a lane's; else done once this lane is signed (and landed, if its
   * turn) or the lanes stopped, which only a caller that awaits it (a test)
   * waits for: the worker's handler does not.
   */
  const walkLaneProof = (msg: ProofResponse): Promise<void> | null => {
    if (msg.type === 'progress') return null
    const lane = lanes.list.find((l) => l.proofId === msg.id && l.state === 'proving')
    if (!lane) return null
    const settled = Promise.resolve()
    if (!lanesAlive()) return settled
    laneSince('proof', lane.askedAt)
    if (msg.type === 'done') laneProofDone(msg, lane.askedAt)
    lanes.proving = false
    // A long step's bar (applyProofMessage) is done with: the WALK button says WALK again, and the next step starts from nothing.
    if (get().proof.elapsedMs !== 0) set({ proof: { ...get().proof, progress: 0, elapsedMs: 0 } })
    // A walk never pays: a HOSAKA result is never a lane's to sign.
    if (msg.type === 'done' && msg.source === 'cloud') { failLanes(WALK_NEEDS_HOSAKA_MESSAGE, false); return settled }
    if (msg.type === 'error') {
      const noWorker = msg.message === PROOF_WORKER_FAILED_MESSAGE
      failLanes(noWorker && useVersionGate.getState().verdict === 'hint' ? NEW_VERSION_RELOAD_MESSAGE : msg.message)
      return settled
    }
    if (msg.prevEventId !== undefined && msg.prevEventId !== lane.prevId) { failLanes(headMovedWords(get().events, 'Re-aim from where you are now.'), false); return settled }
    let template: EventTemplate | null = null
    try {
      const link = {
        createdAt: Math.max(Math.floor(Date.now() / 1000), lane.prevCreatedAt),
        genesisId: get().genesisId,
        previousId: lane.prevId!,
        prevCoordHex: lane.prevCoordHex!,
        to: lane.to,
        plane: lanes.plane,
        proofHash: msg.proofHash,
      }
      // Signed as the action it was asked for, never the other.
      template = msg.mode !== lane.kind
        ? null
        : msg.mode === 'sidestep'
          ? (msg.sidestep ? sidestepTemplate({ ...link, ...msg.sidestep }) : null)
          : (msg.hop && msg.hop.sealHex === msg.proofHash ? hopTemplate({ ...link, mn: msg.hop.mnHex, mp: msg.hop.mpHex }) : null)
    } catch {
      template = null
    }
    if (!template) { failLanes(OLD_FORMAT_PROOF_MESSAGE); return settled }
    // The event exactly as the signer will be handed it, with the tags
    // signEvent and the signer would add (both leave a template that has them
    // alone), so its id now is its id once signed, under the key that signs.
    const by = currentSigner.pubkey
    const signed = attributed(withNoBroadcast(template, by))
    lane.by = by
    // With the builder tags owed now (DECK-0009 §4), fixed: signEvent adds none later, so the id the next step binds stays this one.
    lane.template = fixTags(withBuilderTags(signed, by))
    lane.id = getEventHash({ ...lane.template, pubkey: by })
    lane.coordHex = positionHex(lane.to, lanes.plane)
    lane.createdAt = signed.created_at
    lane.msg = msg
    lane.state = 'proved'
    lane.provedAt = laneNow()
    signLanes()
    void proveNext()
    return lane.signing ?? settled
  }

  /**
   * WALK hands its next queued step to the lanes (store/useWalk.ts pump).
   * 'taken': it is on its way, and the walk hears when it lands
   * (setWalkLaneHooks). 'full': ask again when one lands. 'serial': it
   * cannot go down a lane (a route, a first move, a game, a chain choice),
   * so once the lanes are empty it goes the old way (walkTo).
   */
  walkLanesCheck = () => { lanesAlive() }

  const walkLane = (to: Position): 'taken' | 'full' | 'serial' => {
    lanesAlive()
    const s = get()
    const empty = lanes.list.length === 0
    const asks = paidWaits()
    // A route that stopped with its paid hop kept is no step in hand: the question is what it waits for.
    const stopped = asks && (s.plan?.status === 'paused' || s.plan?.status === 'failed')
    // The old way has a step in hand: it finishes first.
    if (empty && (s.proof.status === 'computing' || (s.plan !== null && !stopped) || cloudBusy(s))) return 'full'
    // A paid ride or hop is kept for where you stand: the old way, whose commit asks first (rideGate).
    if (asks) return 'serial'
    if (lanes.list.length >= WALK_LANES_MAX) return 'full'
    if (!s.walking || !s.atHead() || s.events.length === 0 || !s.genesisId || laneRefusal() || s.plan !== null || s.cloud.status !== 'idle') return 'serial'
    if (!empty && s.plane !== lanes.plane) return 'serial'
    const from = empty ? s.position : lanes.list[lanes.list.length - 1].to
    // The same cell is no move only in the plane you are in: after a switch,
    // a step back onto your own cell is a move to it in the plane on screen.
    const still = samePosition(from, to) && (!empty || s.plane === s.headPlane)
    let kind: 'hop' | 'sidestep' = 'hop'
    if (!still) {
      // A hop above WALK's ceiling is a sidestep when one sidestep is the whole step, else a route (lib/walkSidestep.ts).
      const step = walkStepKind(from, to, s.plane, walkCeiling(), recommendedSidestepHeight())
      // Above this machine's own hop ceiling the commit's planner decides, as before (it may stop for HOSAKA).
      if (step === 'route' || stepHeight(from, to) > Math.min(MAX_COMPUTE_HEIGHT, recommendedHopHeight())) return 'serial'
      kind = step
      if (movementCapabilityIssue(kind, from, to, s.plane)) return 'serial'
    }
    if (empty) {
      lanes.ownId = requestId
      lanes.chainEpoch = chainEpoch
      lanes.pubkey = s.identity.pubkey
      lanes.plane = s.plane
      lanes.baseHead = s.prevEventId
      lanes.lastDone = null
      walkHopId = null
      set({ proof: { ...IDLE_PROOF, status: 'computing', mode: 'hop' } })
    }
    lanes.list.push({
      from: { ...from }, to: { ...to }, kind, still, state: 'waiting', proofId: null, prevId: null, prevCoordHex: null, prevCreatedAt: 0,
      template: null, by: '', id: null, coordHex: null, createdAt: 0, msg: null, event: null, signing: null, askedAt: 0, provedAt: 0,
    })
    // Never inside the hand-off itself: a still lane could land at once, and
    // the walk counts this one as handed only once this returns.
    queueMicrotask(() => { void proveNext() })
    return 'taken'
  }

  return {
  identity: { pubkey: pubkeyHex, npub: nip19.npubEncode(pubkeyHex) },
  ...initial,
  spectate: null,
  focus: null,
  focusReturnScale: null,
  farLook: null,
  transit: null,
  targets: {},
  cursor: initial.position,
  pendingTarget: null,
  pendingPlane: null,
  plan: null,
  spentMsats: loadSpent(initial.genesisId),
  respawns: loadRespawns(pubkeyHex),
  scaleExp: 0,
  buildStep: null,
  buildSettle: null,
  buildExact: false,
  placeAim: null,
  // Facing the black sun, the section 11.3 canonical orientation, the same
  // one the SUN button restores. The spec's left/right/above/below language
  // is defined against it, so it is what a first look should agree with; the
  // map view is one TOP away and does not need to be where everyone starts.
  view: canonicalQuaternion(),
  viewHistory: [],
  proof: IDLE_PROOF,
  publishError: null,
  canonicalLate: 0,
  live: loadLive(pubkeyHex, true),
  forkNotice: null,
  selfCheck: { pubkey: pubkeyHex, status: 'checking' },
  chainSync: null,
  chainCatchUp: null,
  chainLoad: null,
  chainConflict: null,
  publishRequest: 0,
  signerKind: currentSigner.kind,
  signerSession: currentSigner.session ?? null,
  generatedKey: currentSigner.kind === 'local' && !!currentSigner.minted,
  loginError: null,
  keyLock: keyLockAtLoad,
  keyLockError: null,

  signSpawn: async () => {
    if (get().events.length > 0 || get().chainConflict) return false
    if (whyNoMove(get().actions())) return false
    return signFirstSpawn(() => false)
  },

  moveCursor: (dir) => {
    const { scaleExp } = get()
    if (!get().canDrive()) return
    // Mid-ride, chained from a stop (your head, no boarding), nothing lines up a move of yours: only a view's cursor moves.
    if (get().atHead() && rideUnderWay(get())) return
    // VIEW's fly not yet landed (lib/viewFly.ts flyLanding): the press steps
    // from where the view has flown, not from where the cursor still waits.
    const cursor = flyLanding() ?? get().cursor
    // WALK's cursor is its predicted head, moved only by a step (useWalk).
    if (get().walking) return
    // A shard lined up on a gravity well (`?wellbuild=1`): the step is the well face's own (store/wellNudgeHook.ts).
    const well = wellNudgeHook.step?.(dir, cursor) ?? false
    if (well !== false) { if (well !== true) { set({ cursor: well }); rideView(well) } return }
    // One cell of the zoom, or one build STEP while a deploy is lined up in
    // BUILD mode. Never a STEP at your head, where the cursor is a move's.
    const step = stepFor(get().atHead() ? scaleExp : moveStepOf(get())) * BigInt(dir.dir)

    const next: Position = { ...cursor }
    next[dir.axis] = clampAxis(cursor[dir.axis] + step)

    // Clamped against the axis wall: nowhere to go (but to where a fly left the view).
    if (next[dir.axis] === cursor[dir.axis] && cursor === get().cursor) return
    set({ cursor: next })
    rideView(next)
  },

  setBuildStep: (step) => {
    const next = step === null || step >= get().scaleExp ? null : Math.max(0, Math.round(step))
    if (next !== null) { if (next !== get().buildStep) set({ buildStep: next }); return }
    const { buildStep, buildSettle, cursor } = get()
    if (buildStep === null && buildSettle === null) return
    // The placement is the cursor itself (`buildExact`): nothing to undo.
    if (get().buildExact) { if (buildStep !== null) set({ buildStep: null }); return }
    // Back on the zoom, the snap is the cube's center wherever the cursor is
    // in it, so STEP's re-centering is undone if nothing has moved it since.
    const back = buildSettle && samePosition(cursor, buildSettle.at) ? { cursor: { ...buildSettle.from } } : {}
    set({ buildStep: null, buildSettle: null, ...back })
  },

  setCursorAtCell: (row, col) => {
    if (get().walking) return
    const { scaleExp, view } = get()
    const focus = get().focus
    const viewing = !get().atHead() && focus?.drive === true
    if (!viewing && rideUnderWay(get())) return
    // Cells are counted from the field's origin: your head, or the view's anchor.
    const position = viewing ? get().anchor : get().position
    const axes = viewAxes(view)
    const origin = alignedOrigin(position, scaleExp)
    const step = stepFor(scaleExp)

    // Grid row/col are in screen space (row=0 is top, col=0 is left).
    // Convert to world position by applying offsets along the screen axes.
    const next: Position = { ...position }
    next[axes.right.axis] = clampAxis(
      origin[axes.right.axis] + BigInt(col) * step * BigInt(axes.right.dir)
    )
    next[axes.up.axis] = clampAxis(
      origin[axes.up.axis] + BigInt(row) * step * BigInt(axes.up.dir)
    )
    // Depth axis stays at avatar's position (clicking doesn't move into/out of screen).

    set({ cursor: next })
    if (viewing) rideView(next)
  },

  // A move of yours goes ahead of THE DRAIN (afterDrainStep): it never races the drain's next step, and is never
  // hidden under the drain's quiet proof.
  commit: () => {
    // Where it was pressed for: a COMMIT waiting its turn behind THE DRAIN (afterDrainStep) goes there, wherever the
    // cursor has been taken meanwhile (a portal's hop pressed after it, the drain's step landing).
    const aim = { ...get().cursor }
    return afterDrainStep(() => {
      const { cursor } = get()
      if (cursor.x !== aim.x || cursor.y !== aim.y || cursor.z !== aim.z) set({ cursor: aim })
      return commitToward(null)
    }, { plane: hopPlane(get()) }).then(() => {})
  },

  walkTo: (target, stillAimed) => commitToward({ target, stillAimed }),

  hopTo: async (target, plane) => {
    if (get().walking || !get().atHead() || get().spectate !== null) return
    if (get().plane !== plane) get().setPlane(plane)
    if (get().plane !== plane) return
    set({ cursor: { ...target } })
    // Aimed again when it goes: a hop waiting its turn behind THE DRAIN goes where it was pressed for.
    await afterDrainStep(() => { set({ cursor: { ...target } }); return commitToward(null, true) }, { plane })
  },

  walkLane: (target) => walkLane(target),
  walkCrosses: (from, to) => {
    // Within WALK's hop, the common case: no planning.
    if (stepHeight(from, to) <= walkCeiling()) return true
    // The planner's own answer, with the ceilings a WALK step is committed with.
    const ceilings = walkCeilings(cloudCeilings(), walkCeiling())
    const step = nextStep(from, to, ceilings)
    return step === null || (step.source !== 'infeasible' && planSummary(from, to, ceilings).cloudSteps === 0)
  },

  walking: false,
  standing: null,
  quietProof: null,
  quietPlan: null,

  setShowSecrets: (show) => {
    if (show === get().showSecrets) return
    try { localStorage.setItem(SHOW_SECRETS_KEY, show ? '1' : '0') } catch { /* private mode */ }
    set({ showSecrets: show })
  },

  setMoveMode: (mode) => {
    if (mode === get().moveMode) return
    saveMoveMode(mode)
    set({ moveMode: mode })
  },

  resumePlan: () => {
    const { plan } = get()
    if (!plan || plan.status !== 'paused') return
    if (plan.requote) {
      // Paused by HOSAKA before any price was approved: ask for a quote
      // again, which looks at the limits afresh (ensureCloudLimits).
      set({ plan: { ...plan, status: 'funding', message: null, requote: false } })
      void quoteRoute(++requestId)
      return
    }
    if (plan.awaiting) {
      // RESUME is a new press. Whatever bumped the request id while the route
      // was paused (a dismissed cloud error, cancelCloud, a top-up) would make
      // finishProof drop the kept proof without a word, and the route would
      // read running until STOP ROUTE: it is signed under a fresh id instead,
      // which also stops anything that started meanwhile. finishProof still
      // refuses it if the head has moved.
      const kept = plan.awaiting
      // Already signed: the Cloud panel's RESUME finished the same kept job on
      // this device. Nothing is signed twice and no other device is named;
      // the route goes on from where that step landed.
      if (proofOnChain(get().events, kept)) {
        const next = nextStep(get().position, plan.target, plan.ceilings)
        if (!next) {
          const cloud = get().cloud
          set({ plan: null, pendingTarget: null, ...(cloud.status === 'paid' ? { cloud: { ...cloud, status: 'idle', message: null } } : {}) })
          return
        }
        set({ plan: { ...plan, status: 'running', message: null, awaiting: null, done: plan.done + 1, step: next } })
        startPlanStep()
        return
      }
      const msg = kept.id === requestId ? kept : { ...kept, id: ++requestId }
      // A kept HOSAKA proof's job, for the bookkeeping once it is signed.
      const job = msg.type === 'done' && msg.source === 'cloud' ? keptJobFor(msg) : null
      // The kept proof is for the paused step: its destination is the step's.
      set({
        plan: { ...plan, status: 'running', message: null, awaiting: null },
        pendingTarget: plan.step.to,
        // A kept cloud proof goes in its job's plane (finishProof signs it there either way); a local one in the route's.
        pendingPlane: msg.type === 'done' && msg.move ? coordToXyz(hexToCoord(msg.move.toHex)).plane : plan.plane ?? get().plane,
        ...(msg.type === 'done' && msg.move ? { plane: coordToXyz(hexToCoord(msg.move.toHex)).plane } : {}),
      })
      void get().finishProof(msg).then(() => {
        if (!job || msg.type !== 'done') return
        // Another identity in hand (a switch while the signer was asked): its
        // job stays for when it comes back, and nothing is said to this one.
        if (get().identity.pubkey !== job.pubkey) return
        if (proofOnChain(get().events, msg)) keptCloudStepSigned(job, msg)
        else if (paidHeadGone(job.pubkey, job.prevEventId)) cloudProofOrphaned(job.jobId, msg.id === requestId)
      })
      return
    }
    // A step planned before another device moved the chain is planned again
    // from where it stands now (startPlanStep).
    set({ plan: { ...plan, status: 'running', message: null } })
    startPlanStep()
  },

  cancelPlan: () => {
    if (get().proof.status === 'computing') cancelProof()
    requestId++
    if (get().cloud.status !== 'idle') {
      // Ends the cloud flow the same way X does: a paid job is kept for RESUME.
      get().cancelCloud()
    }
    set({ plan: null, pendingTarget: null, proof: IDLE_PROOF })
  },

  cancel: () => {
    // Moves of yours waiting on THE DRAIN's signature (afterDrainStep): X and STOP call every one off, and with them
    // a move of yours already going after them.
    if (cancelWaitingMoves() && get().quietProof !== null) return
    const { proof, headPlane, plan, cloud } = get()
    // THE DRAIN's move (quietProof) is nothing of yours to stop: X and STOP pass it by, and recall to where you stand.
    const quiet = get().quietProof !== null
    const position = ownStand(get())
    if (plan && !quiet) { get().cancelPlan(); return }
    // A cloud flow owns the commit while it runs, and its failure notice
    // afterwards; X ends either the same way.
    if (cloud.status !== 'idle') { get().cancelCloud(); return }
    if (proof.status === 'computing' && !quiet) {
      // A Cantor proof is one synchronous computation, so cancelling means
      // killing the worker thread. Position never moved; the chain is intact.
      cancelProof()
      requestId++
      set({ pendingTarget: null, proof: IDLE_PROOF })
      return
    }
    // A view ends here too, VIEW or what BUILD leaves: the focus goes, and
    // with it the cursor comes home and the zoom returns (clearFocus). Only
    // the cursor coming home left the view standing on a cursor at your head.
    if (get().focus?.drive && get().exploreIndex === null) { get().clearFocus(); return }
    // Not computing: recall the cursor, plane included, to where you stand.
    // The view follows the lined-up plane, so at your own head it comes back too.
    const atHead = get().exploreIndex === null && get().focus === null && get().spectate === null
    set(atHead ? { cursor: { ...position }, plane: headPlane, anchorPlane: headPlane } : { cursor: { ...position }, plane: headPlane })
  },

  adjustScale: (delta) => {
    const next = Math.max(0, Math.min(MAX_SCALE_EXP, get().scaleExp + delta))
    if (next === get().scaleExp) return
    set({ scaleExp: next })
  },

  rotate: (dir) => {
    const { view, viewHistory } = get()
    set({
      view: rotateView(view, dir),
      viewHistory: [...viewHistory, view.clone()],
    })
  },

  popView: () => {
    const { viewHistory } = get()
    if (viewHistory.length === 0) return
    const previous = viewHistory[viewHistory.length - 1]
    set({ view: previous, viewHistory: viewHistory.slice(0, -1) })
  },

  resetView: () => {
    const { view, viewHistory } = get()
    set({ view: topDownQuaternion(), viewHistory: [...viewHistory, view.clone()] })
  },

  // Required preset per CYBERSPACE_V2.md section 11.3.
  canonicalView: () => {
    const { view, viewHistory } = get()
    set({ view: canonicalQuaternion(), viewHistory: [...viewHistory, view.clone()] })
  },

  setPlane: (plane) => {
    // A plane flip mid-proof would desync the in-flight terrain K. THE DRAIN's step (quietProof) is not a move of
    // yours: a switch is never refused or held for it (#1202). It is called off, and the drain takes it again once
    // you are back in the plane it was walked in (store/useWalk.ts runDrain).
    if (get().proof.status === 'computing' && get().quietProof === null) return
    const focus = get().focus
    // Someone else's plane is theirs; the terrain follows their chain. (The
    // switch a player presses while watching flips only the view: togglePlane.)
    // A driven view kept through a spectation (BUILD mode) is yours, and its
    // plane is the one you build in.
    if (get().spectate && !focus?.drive) return
    if (get().plane === plane && get().anchorPlane === plane) return
    // The view follows the lined-up plane the way it follows the cursor: at
    // your own head, or in a focus view such as EARTH, the scene switches
    // planes now, so the planet, the landfalls, other avatars and everything
    // else of the other plane disappear at once. Only history keeps its own
    // plane, because each action there records the plane it was in.
    // In a free view the flip is the view's alone: the plane you have lined
    // up at your head is untouched, and RETURN puts the scene back in it.
    if (focus?.drive && get().exploreIndex === null) { set({ anchorPlane: plane, focus: { ...focus, plane } }); return }
    // A switch is only ever for looking: nothing is signed or published, and
    // the next move lands in the plane on screen (owner, 2026-11-29). It
    // waits while a move made for the plane on screen is still on its way:
    // WALK's steps and falls, a proof kept for RESUME, a HOSAKA job
    // (planeSwitchHold). They land where they were made, and the plane on
    // screen then matches.
    if (get().atHead() && planeSwitchHold(get()) !== null) return
    // THE DRAIN's step, in the plane being left: called off here (taken again once back in its plane).
    if (get().quietProof !== null) abortQuietStep()
    const next: Partial<CyberspaceState> = { plane, proof: IDLE_PROOF }
    if (get().exploreIndex === null) next.anchorPlane = plane
    set(next)
  },

  // The plane on show flips: yours at your head, the view's in a view.
  togglePlane: (opts) => {
    const s = get()
    // Watching someone, or in a chain's history, the switch shows the other
    // plane at the same spot and nothing else (owner, 2026-11-29: "why cant
    // we switch while watching someone or in their chain history? that may be
    // useful"). Never your own lined-up plane, never a move. The view goes
    // back to the action's own plane when history is scrubbed (explore), to
    // the watched player's when they move (setSpectateChain), and to yours
    // when the view is left (endSpectate, explore(null)). In history it used
    // to set the plane RETURN comes back to, once, with the button reading the
    // same.
    if (!s.focus?.drive && (s.spectate !== null || s.exploreIndex !== null)) {
      set({ anchorPlane: s.anchorPlane === 0 ? 1 : 0 })
      return
    }
    // Held (a move on its way in the plane on screen): it says why, briefly, rather than doing nothing.
    // Your own VIEW: a proof computing holds it, as in any driven view, and so does a route HOP HERE started from this
    // VIEW (MovePlan.view) while its signature is asked or HOSAKA has its job, as your head's routes hold your head: the
    // plane on screen is the plane it lands in. A route from your head does not: it carries its own plane
    // (MovePlan.plane, pendingPlane), so turning the view changes nothing it signs.
    const held = s.atHead() ? planeSwitchHold(s)
      : s.focus?.drive ? (shownProof(s).status === 'computing' ? PLANE_WAITS_MOVE : hopHome(s) && shownPlan(s)?.view ? planeSwitchHold(s) : null)
      : null
    if (held) {
      // Never over a toast that waits for a tap, and once per press, not per key repeat.
      if (!opts?.quiet && !useToast.getState().toast?.sticky) useToast.getState().show({ label: 'PLANE', meta: held, mark: 'place', ms: BRIEF_TOAST_MS })
      return
    }
    const shown = s.atHead() ? s.plane : s.anchorPlane
    s.setPlane(shown === 0 ? 1 : 0)
  },

  applyProofMessage: async (msg) => {
    // Stale responses from a cancelled commit must not overwrite fresh state.
    if (msg.id !== requestId) return
    // A WALK lane's proof goes to its lane (walkLaneProof).
    const lane = walkLaneProof(msg)
    if (lane) { await lane; return }

    if (msg.type === 'progress') {
      // A WALK step's proof says nothing until it runs long (WALK_LONG_STEP_MS):
      // one store update per step, re-rendering the pad, for a bar nobody sees.
      if (msg.elapsedMs < WALK_LONG_STEP_MS && lanes.list.some((l) => l.proofId === msg.id && l.state === 'proving')) return
      set({
        proof: { ...get().proof, status: 'computing', progress: msg.fraction, elapsedMs: msg.elapsedMs },
      })
      return
    }

    if (msg.type === 'error') {
      const { plan } = get()
      // A worker that could not run says nothing about the move: a route is
      // paused for RESUME, not failed, which would quote it all over again.
      const noWorker = msg.message === PROOF_WORKER_FAILED_MESSAGE
      const message = noWorker && useVersionGate.getState().verdict === 'hint' ? NEW_VERSION_RELOAD_MESSAGE : msg.message
      set({
        pendingTarget: null,
        plan: plan ? { ...plan, status: noWorker ? 'paused' : 'failed', message, awaiting: null } : null,
        proof: {
          ...IDLE_PROOF,
          status: 'infeasible',
          elapsedMs: msg.elapsedMs,
          message,
        },
      })
      return
    }

    await get().finishProof(msg)
  },

  finishProof: async (msg) => {
    if (msg.type !== 'done' || msg.id !== requestId) return

    // The proof is done, whatever the bar last heard: a short one finishes
    // inside the worker's progress throttle, and the bar read 0% through every
    // wait below (arkinox, 2026-11-01). The words say what it waits on now. A
    // WALK step goes without them, or the panel would jump at every step.
    const walking = isWalkProof(msg.id, msg.source)
    /** Another head in hand than the proof's: it moved, or that is not proven yet, and then what was paid for is kept. */
    const headNotHere = (): void => {
      const { pubkey } = get().identity
      if (msg.source === 'cloud' && msg.prevEventId !== undefined && !paidHeadGone(pubkey, msg.prevEventId)) refuseSigning(msg, lostRefusal(pubkey) ?? HEAD_UNCONFIRMED_MESSAGE, true)
      else headMovedUnder(isWalkProof(msg.id, msg.source))
    }
    // RESUME comes here from a paused route, so the status is said too.
    set({ proof: { ...get().proof, status: 'computing', progress: 1, message: walking ? get().proof.message : CHECKING_RELAYS_MESSAGE } })

    // The chain as it stands now, not as it stood when the proof started:
    // relay events held back while it computed are folded first. What the
    // live feed brought already refuses, with no look at the relays needed.
    foldDeferred()
    const refusedBefore = whyNoMove(get().actions())
    if (refusedBefore) { refuseSigning(msg, refusedBefore, false); return }
    if (get().chainConflict) { refuseSigning(msg, CHOOSE_FIRST_MESSAGE, true); return }
    if (msg.prevEventId !== undefined && msg.prevEventId !== get().prevEventId) { headNotHere(); return }
    // Then the head is confirmed immediately before signing, every time
    // (arkinox, 2026-10-08): a silent feed is no proof that nothing moved,
    // since a half-open socket is silent too.
    const unconfirmed = await confirmHead(() => set({ proof: { ...get().proof, message: HEAD_RETRYING_MESSAGE } }))
    if (unconfirmed === STALE_CONFIRMATION || msg.id !== requestId) return
    if (unconfirmed) { refuseSigning(msg, unconfirmed, true); return }
    // The live feed kept delivering while the look was out.
    foldDeferred()
    // A game entered meanwhile (a hop now would be a base action inside it,
    // spec §8.11.4 rule 3), a choice between two chains waiting, or a head
    // that moved: none of them is signed onto.
    const refusal = whyNoMove(get().actions())
    if (refusal) { refuseSigning(msg, refusal, false); return }
    if (get().chainConflict) { refuseSigning(msg, CHOOSE_FIRST_MESSAGE, true); return }
    if (msg.prevEventId !== undefined && msg.prevEventId !== get().prevEventId) { headNotHere(); return }
    // Capture the chain we are extending. A cancel or a respawn bumps requestId,
    // so for this id events/head stay valid across the await; only `published`
    // moves under us as the publisher drains, so that is re-read after signing.
    const { pendingTarget, events, genesisId, prevEventId } = get()
    // A cloud proof is for its job's move, in the job's plane, whatever plane
    // is lined up now (a reload, or a flip between a declined signature and
    // RESUME, leaves the head's): it is signed there (review of #539).
    // A local proof is for its request's plane (pendingPlane, set with pendingTarget), which a hop aimed from a VIEW
    // of the other plane carries; `plane` only for a request from before it.
    const plane: Plane = msg.move ? coordToXyz(hexToCoord(msg.move.toHex)).plane : get().pendingPlane ?? get().plane
    // A proof is for one move, from here to its pending target. With none
    // (a cut or a cancel cleared it), nothing says where this proof goes, and
    // signing it at the current position would name a C its proof was never
    // made for (review of #539, F1).
    if (!pendingTarget) { refuseSigning(msg, NO_TARGET_MESSAGE, false); return }
    const newPosition = pendingTarget
    const head = events[events.length - 1]
    // `previous` is the chain's actual last event, whatever it is, and `c` is
    // where the identity stands, which after an action this client does not
    // recognize is the last recognized action's C, not that event's own
    // (spec §8.9 rule 2).
    const standing = chainHead(parsedChain(events))

    // The proof covers exactly position -> pendingTarget, and this event is
    // its receipt: the hop the next proof will bind to. Signed before the
    // position moves, so the chain and the avatar can never disagree.
    const link = {
      createdAt: nextCreatedAt(head),
      genesisId,
      previousId: prevEventId,
      prevCoordHex: standing?.coordHex ?? '',
      to: newPosition,
      plane,
      proofHash: msg.proofHash,
    }

    // A hop is signed as hop proof version 2 or not at all: a proof without
    // its mn and mp (an old worker's, or HOSAKA's old shape) is refused here,
    // before any signer is asked.
    let template: EventTemplate | null = null
    try {
      template = msg.mode === 'sidestep'
        ? (msg.sidestep ? sidestepTemplate({ ...link, ...msg.sidestep }) : null)
        : (msg.hop && msg.hop.sealHex === msg.proofHash ? hopTemplate({ ...link, mn: msg.hop.mnHex, mp: msg.hop.mpHex }) : null)
    } catch {
      // hopTemplate refuses a malformed tag rather than sign it.
      template = null
    }
    if (!template) { refuseSigning(msg, OLD_FORMAT_PROOF_MESSAGE, false); return }

    set({ proof: { ...get().proof, message: walking || get().signerKind === 'local' ? null : WAITING_SIGNER_MESSAGE } })
    let event: NostrEvent
    signingRequest = msg.id
    try {
      event = await get().signEvent(template)
    } catch (err) {
      if (signingRequest === msg.id) signingRequest = null
      // The signer refused, or a bunker dropped mid-handshake: the move does not
      // commit, and the avatar stays where the last committed hop left it.
      if (msg.id !== requestId) return
      const reason = err instanceof Error ? err.message : String(err)
      signFailures = { seq: signFailures.seq + 1, message: signingFailed(err, currentSigner.kind) }
      const { plan } = get()
      if (plan) {
        // The proof is done and kept; RESUME asks for the signature again.
        set({
          plan: { ...plan, status: 'paused', message: `Signature declined: ${reason}`, awaiting: msg },
          proof: { ...get().proof, status: 'idle', progress: 1, elapsedMs: msg.elapsedMs, message: null },
        })
        return
      }
      set({
        pendingTarget: null,
        proof: {
          ...IDLE_PROOF,
          status: 'infeasible',
          elapsedMs: msg.elapsedMs,
          message: signingFailed(err, currentSigner.kind),
        },
      })
      return
    }

    if (signingRequest === msg.id) signingRequest = null
    // A remote signer can take seconds; a cancel or respawn may have landed
    // while it was thinking. If so this receipt is for a chain that is gone.
    if (msg.id !== requestId) return
    // Every hop computed here is checked at Level 1 under its own signed id
    // before it is recorded or queued (spec 5.11; as cyberspace-mcp does), so
    // a hop whose proof does not hold for this very event is never kept or
    // sent. About 15 ms at h20. A cloud hop was checked before signing.
    if (msg.mode === 'hop' && msg.source !== 'cloud') {
      const failed = localHopFailures(event, standing?.coordHex ?? '', newPosition, plane, prevEventId)
      if (failed.length > 0) { refuseSigning(msg, `${LOCAL_CHECK_FAILED_MESSAGE} (${failed.join(', ')})`, false); return }
    }
    // A sidestep computed here is checked the same way (spec 8.7.2), off the
    // main thread, since its temporal root can take a second on a phone
    // (lib/sidestepCheck.ts). A cloud sidestep was checked before signing.
    if (msg.mode === 'sidestep' && msg.source !== 'cloud') {
      const failed = await localSidestepFailures(event, standing?.coordHex ?? '', newPosition, plane, prevEventId)
      if (msg.id !== requestId) return
      if (failed.length > 0) { refuseSigning(msg, `${LOCAL_SIDESTEP_CHECK_FAILED_MESSAGE} (${failed.join(', ')})`, false); return }
    }
    // A cloud move was verified for the move its job was bought for; the
    // event just signed must be that move: its c where the job started (x, y
    // and z; c's plane bit is the head's), its C exactly the job's
    // destination in the job's plane. A cheap equality, and a mismatch is
    // never kept or sent (review of #539).
    if (msg.source === 'cloud' && !cloudMoveMatches(event, msg.move)) { refuseSigning(msg, CLOUD_MOVE_MISMATCH_MESSAGE, false); return }
    // The live feed kept delivering while the signer thought. What arrived is
    // folded now, before the signed event joins the chain: if it moved the
    // head or entered a game, the signed event is discarded unpublished, as a
    // proof refused before signing would have been.
    foldDeferred()
    const refusedNow = whyNoMove(get().actions())
    if (refusedNow) { refuseSigning(msg, refusedNow, false); return }
    if (get().chainConflict) { refuseSigning(msg, CHOOSE_FIRST_MESSAGE, true); return }
    if (get().prevEventId !== prevEventId) { headNotHere(); return }

    // A WALK route's sidestep, for ?diag=1 (lib/walkLaneStats.ts proof:sidestep:hH).
    if (walking && msg.mode === 'sidestep' && msg.source !== 'cloud') laneSidestepDone(msg)
    const now = get()
    const stats: ChainStats = {
      // Rides are counted from the events (rideStatsOf), untouched here.
      ...now.chain,
      hops: now.chain.hops + (msg.mode === 'hop' ? 1 : 0),
      sidesteps: now.chain.sidesteps + (msg.mode === 'sidestep' ? 1 : 0),
      totalOps: now.chain.totalOps + (msg.mode === 'hop' ? msg.totalOps : 0),
      totalHashes: now.chain.totalHashes + (msg.mode === 'sidestep' ? msg.totalOps : 0),
      // Cloud wall time is HOSAKA's, not this machine's compute.
      totalMs: now.chain.totalMs + (msg.source === 'cloud' ? 0 : msg.elapsedMs),
    }
    const nextEvents = appendOne(now.events, event)
    const nextPublished = withStatus(now.published, event.id, 'queued')

    const following = now.atHead()
    // What can wait for the avatar's glide (discovery's scan, the tutorial's
    // next camera shot) waits from here (lib/hopStage.ts). The move is not
    // touched: only what is shown around it is ordered. A WALK step is not
    // a hop to watch: it scans as it always did.
    if (!walking) hopLanding()
    set({
      position: newPosition,
      headPlane: plane,
      // The plane lined up goes with the plane landed in: a HOSAKA proof lands
      // in its job's plane, which the chip (the plane lined up) has to read,
      // and a hop from your own VIEW in the plane the view showed, which MAIN
      // then opens in. Only a landing moves it (review of #1163).
      plane,
      ...(following ? { anchor: newPosition, anchorPlane: plane } : {}),
      pendingTarget: null,
      proof: {
        status: 'done',
        mode: msg.mode,
        progress: 1,
        elapsedMs: msg.elapsedMs,
        proofHash: msg.proofHash,
        terrainK: msg.terrainK,
        lca: msg.lca,
        totalOps: msg.totalOps,
        message: null,
        source: msg.source ?? 'local',
        costMsats: msg.costMsats ?? null,
        lookupId: msg.lookupId ?? null,
      },
      events: nextEvents,
      prevEventId: event.id,
      published: nextPublished,
      chain: stats,
      positionHistory: appendOne(now.positionHistory, newPosition),
    })

    saveChain(nextEvents, nextPublished, stats)

    // What the hop unlocked: the region it crossed, held with the action that
    // bought it, so the chain can say which hops left a key behind.
    if (msg.type === 'done' && msg.mode === 'hop' && msg.region) {
      useSecrets.getState().hold([{
        lookupId: msg.region.lookupId,
        keyHex: msg.region.keyHex,
        height: Math.max(...msg.region.heights),
        heights: { x: msg.region.heights[0], y: msg.region.heights[1], z: msg.region.heights[2] },
        base: { x: msg.region.base[0], y: msg.region.base[1], z: msg.region.base[2] },
        plane,
        source: 'hop',
        eventId: event.id,
        at: Math.floor(Date.now() / 1000),
      }])
      scanHeldKey(msg.region.lookupId, msg.region.keyHex, true)
      // LOOT: the cubes around where it landed, up to what this machine computes.
      if (get().cloudPrefs.profile === 'loot') {
        const n = Math.max(...msg.region.heights)
        void holdDestinationCubes(newPosition, plane, destinationHeights(n, localKeyCeiling()), MAX_COMPUTE_HEIGHT, 'hop', event.id)
      }
    }

    // A route continues from where this step landed, or ends here.
    const { plan } = get()
    if (plan && plan.status === 'running') {
      const next = nextStep(newPosition, plan.target, plan.ceilings)
      if (!next) {
        // The route is complete; a funded cloud flow has nothing left to do.
        const cloud = get().cloud
        set({ plan: null, ...(cloud.status === 'paid' ? { cloud: { ...cloud, status: 'idle', message: null } } : {}) })
      } else {
        set({ plan: { ...plan, done: plan.done + 1, step: next, awaiting: null } })
        startPlanStep()
      }
    }
  },

  clearForkNotice: () => set({ forkNotice: null }),

  setLive: (live, forNow = false) => {
    flushPublishMarksNow()
    if (live === get().live) return
    saveLive(get().identity.pubkey, live, forNow)
    if (!live) forgetOutbound(get().identity.pubkey)
    // Going Local stops the publisher, and with it every retry, so an event
    // left reading 'sending' or 'failed' would be describing something that
    // is no longer happening: the panel would say RETRYING at a publisher
    // that is not going to try. Both are demoted to what they actually are
    // now, signed and held here, which is the same reason the last refusal is
    // cleared off the panel on the line below.
    const published = live
      ? get().published
      : Object.fromEntries(Object.entries(get().published)
        .map(([id, st]) => [id, st === 'ok' ? st : 'queued' as const]))
    set({ live, published, publishError: null })
  },

  publishNow: () => {
    if (!get().live) return
    set({ publishRequest: get().publishRequest + 1 })
  },

  respawn: async (forPubkey) => {
    // The identity this respawn is for, fixed before anything is awaited. The
    // look below can wait on the network, and the identity read after it was
    // whoever was signed in by then: a switch meanwhile respawned the new
    // identity, which signed a spawn nobody asked it for, lost its chain to
    // it, and had its kept paid HOSAKA job forgotten (identity-switch audit,
    // 2026-11-19). A switch to another identity and back counts as a switch
    // too: the work it would cancel and clear may be a different job by now.
    const forKey = forPubkey ?? get().identity.pubkey
    const switches = switchCount
    const stillFor = (): void => {
      if (switchCount !== switches || get().identity.pubkey !== forKey) throw new Error('the identity changed before this respawn could start, so nothing was respawned')
    }
    stillFor()
    // A deploy requiring newer chain rules refuses the new spawn's signing,
    // so ask first: before it, nothing may be cancelled or cleared, a kept
    // HOSAKA job above all, which is paid work (lib/versionGate.ts).
    const versionLook = lookBeforeMove()
    const mayMove = versionLook instanceof Promise ? await versionLook : versionLook
    stillFor()
    if (!mayMove) {
      set({ proof: { ...IDLE_PROOF, status: 'infeasible', message: VERSION_BLOCKED_MESSAGE } })
      throw new Error(VERSION_BLOCKED_MESSAGE)
    }
    // Its spawn would be refused at the signer (lostRefusal): said before a paid job is let go of for nothing.
    // Not while a chain is only read again (takingBack): that is over before the signer is asked.
    const refused = askingRelays(forKey) || chainHeld(forKey) ? lostRefusal(forKey) : null
    if (refused) {
      set({ proof: { ...IDLE_PROOF, status: 'infeasible', message: refused } })
      throw new Error(refused)
    }
    const headAsked = get().prevEventId
    const may = mayLeaveRide()
    if (may !== true && (await may) !== 'go') throw new Error(rideAskedWords(get().events, headAsked, get().prevEventId))
    stillFor()
    // A proof in flight was for a chain that is about to stop existing.
    if (get().proof.status === 'computing') {
      cancelProof()
      requestId++
    }
    // So was any cloud job, paid or not: its temporal binding names a head
    // that is about to stop being one.
    if (get().cloud.status !== 'idle' || get().cloud.job !== null) {
      stopCloud()
      requestId++
      clearCloudJob(get().identity.pubkey)
    }
    if (get().plan) set({ plan: null })
    const { events, held, selfCheck, identity } = get()
    const signer = currentSigner
    // A respawn is deliberate, but it is not a decision about a chain on the
    // relays nobody has seen yet. A held chain stays held through it; so does
    // a respawn from the provisional state while the check has not said
    // "none", for the same reason the first move holds (lib/chainHold.ts).
    const keepHeld = held || (events.length === 0 && !(selfCheck.pubkey === identity.pubkey && selfCheck.status === 'none'))
    let signed: PersistedChain
    try {
      signed = await freshSpawnAsync(signer, events[events.length - 1])
    } catch (err) {
      // Refused, timed out, or answered with a signature that does not
      // verify: nothing is respawned, and it says so where a hop's refusal
      // is said, as well as to whoever asked for the respawn.
      const reason = err instanceof Error ? err.message : String(err)
      if (get().identity.pubkey === identity.pubkey) set({ proof: { ...IDLE_PROOF, status: 'infeasible', message: signingFailed(err, currentSigner.kind) } })
      throw new Error(`signing failed: ${reason}`)
    }
    // A remote signer can wait minutes for an approval on a phone. If the
    // identity changed meanwhile, this spawn is the old identity's: nothing
    // of it may land in the store, which now holds someone else (final
    // review of #227). Compared by key, because signEvent may have rebuilt a
    // dead remote signer's channel and swapped in the rebuilt one for the
    // same identity.
    // A switch away and back counts too, as before the signature: the cloud
    // flow below is reset, and it may be a newer job of the same identity by
    // now (review of the identity-switch audit, 2026-11-19).
    if (switchCount !== switches || get().identity.pubkey !== identity.pubkey || currentSigner.pubkey !== signer.pubkey) {
      throw new Error('the identity changed while the respawn waited for its signature, so nothing was respawned')
    }
    const fresh = derive({ ...signed, held: keepHeld })
    // The old chain's signature check is about a chain that is gone: nothing
    // waits on it any more (review of #242), and whatever was waiting on it,
    // or on a look at the relays, ends without a word (STALE_CONFIRMATION).
    sigCheck = null
    chainEpoch++
    // Moves the standing watch held were measured against the chain that is gone.
    forgetOwnWatchMoves()
    set({
      ...fresh,
      // A choice between two versions of the old chain is about a chain
      // that is gone too: left set, it refused every move until a reload
      // (review of #236, item 10).
      chainConflict: null,
      cursor: fresh.position,
      pendingTarget: null,
      proof: IDLE_PROOF,
      publishError: null,
      spentMsats: loadSpent(fresh.genesisId),
      respawns: addRespawn(get().identity.pubkey),
      cloud: { ...IDLE_CLOUD, limits: get().cloud.limits, provider: get().cloud.provider, balance: get().cloud.balance },
    })
    saveChain(fresh.events, fresh.published, fresh.chain, keepHeld)
  },

  respawnFromBrokenChain: async (forPubkey) => {
    // Confirmed for one identity: never carried out for another, neither now
    // nor after either wait below. Each wait can be long enough for a switch,
    // and the respawn at the end used to go ahead on whoever was signed in by
    // then (identity-switch audit, 2026-11-19).
    const forKey = forPubkey ?? get().identity.pubkey
    const switches = switchCount
    const stillFor = (): void => {
      if (switchCount !== switches || get().identity.pubkey !== forKey) throw new Error('the identity changed after this respawn was confirmed, so nothing was respawned')
    }
    stillFor()
    // A deploy requiring newer chain rules refuses the respawn (respawn
    // below): asked before the End of Chain entry is added for it.
    const versionLook = lookBeforeMove()
    const mayMove = versionLook instanceof Promise ? await versionLook : versionLook
    stillFor()
    if (!mayMove) throw new Error(VERSION_BLOCKED_MESSAGE)
    // The stop that asks for this respawn: a structural break, or a proof
    // in a form the rules reject (lib/chainStop.ts). With no valid event at
    // all (an invalid spawn, Q7), the spawn row names the entry, and it
    // stands where the identity is frozen: the spawn coordinate.
    const at = await respawnPointOf(get().actions())
    stillFor()
    if (at) addRecentView({ input: at.coordHex, label: endOfChainLabel(at.id), plane: at.plane, pinned: true })
    await get().respawn(forKey)
  },

  applySelfCheck: (pubkey, verdict) => {
    if (get().identity.pubkey !== pubkey) return
    const selfCheck: SelfCheck = verdict.status === 'unknown'
      ? { pubkey, status: 'unknown', cause: verdict.cause }
      : { pubkey, status: verdict.status }
    set({ selfCheck })
    if (verdict.status === 'found') {
      // A verified or provisional chain adopts it (§3.2, your other device);
      // a held one raises the prompt instead. adoptChain makes that call.
      get().adoptChain(verdict.events)
      relaysTold.add(pubkey)
      noteChainRead()
      return
    }
    if (verdict.status === 'none') {
      relaysTold.add(pubkey)
      noteChainRead()
    }
    if (verdict.status === 'none' && get().held && !get().chainConflict) {
      // The relays answered and there is no other chain: this one is the
      // identity's. Lifted silently, and from here it publishes as LIVE says.
      set({ held: false })
      const { events, published, chain } = get()
      saveChain(events, published, chain, false)
    }
  },

  resolveHeldConflict: (choice) => {
    flushPublishMarksNow()
    const { chainConflict: conflict, events: local } = get()
    if (!conflict || conflict.kind !== 'held') return
    if (choice === 'local') {
      // Only offered when it would actually place you (the prompt checks the
      // same thing); a relay chain respawned after this one would still win.
      if (!localSupersedes(local, conflict.relayEvents)) return
      // The hold lifts and the answer is the deliberate act that opens the
      // gate, so while LIVE the whole chain goes out now. While LOCAL it
      // stays here like any other chain until LIVE and an action.
      set({ held: false, chainConflict: null, publishRequest: get().publishRequest + 1 })
      const { events, published, chain } = get()
      saveChain(events, published, chain, false)
      return
    }
    // Keep the relay chain: the held chain is deleted, which is the stored
    // chain being overwritten by the relay's, and you stand at its head.
    // Region keys found by the local hops stay in Secrets: a key is
    // knowledge, not chain state.
    if (get().proof.status === 'computing') cancelProof()
    requestId++
    const order = buildChain(conflict.relayEvents)
    if (order.length === 0) return
    const byId = new Map(conflict.relayEvents.map((e) => [e.id, e]))
    const chainEvents = order.map((a) => byId.get(a.id)).filter((e): e is NostrEvent => !!e)
    const d = derive({
      version: 2,
      events: chainEvents,
      published: chainEvents.map((e) => e.id),
      stats: statsFromChain(chainEvents, EMPTY_STATS),
      held: false,
    })
    set({
      ...d,
      cursor: d.position,
      pendingTarget: null,
      plan: null,
      proof: IDLE_PROOF,
      transit: null,
      spectate: null,
      focus: null,
      chainConflict: null,
      forkNotice: null,
      spentMsats: loadSpent(d.genesisId),
    })
    if (rowsWanted() && inRows(get().identity.pubkey)) {
      const goes = new Set(d.events.map((e) => e.id))
      setAsideByChoice(get().identity.pubkey, local.filter((e) => !goes.has(e.id)), d.events)
    }
    saveChain(d.events, d.published, d.chain, false)
  },

  resolveBranchConflict: (choice) => {
    flushPublishMarksNow()
    const { chainConflict: conflict, events, published } = get()
    if (!conflict || conflict.kind !== 'branch') return
    const div = findDivergence(events, published, conflict.relayEvents)
    if (!div) { set({ chainConflict: null }); return }
    // Publishing this device's side would put a fork on the relays, and a
    // fork ends the whole chain for every reader (arkinox, 2026-10-08), so
    // "mine" is never carried out: the prompt stays until the relays'
    // version is kept.
    if (choice === 'mine') return
    // Keep the relays' version: the shared part, then the relays' branch.
    // This device's moves after the fork are dropped; region keys they found
    // stay in Secrets, as with any chain that leaves the store.
    if (get().proof.status === 'computing') cancelProof()
    requestId++
    const { events: next, onRelay } = relayVersion(events, conflict.relayEvents, div)
    if (next.length === 0) return
    const okIds = new Set([...onRelay, ...events.filter((e) => published[e.id] === 'ok').map((e) => e.id)])
    const d = derive({
      version: 2,
      events: next,
      published: next.filter((e) => okIds.has(e.id)).map((e) => e.id),
      stats: statsFromChain(next, get().chain),
      held: false,
    })
    set({
      ...d,
      cursor: d.position,
      pendingTarget: null,
      plan: null,
      proof: IDLE_PROOF,
      transit: null,
      chainConflict: null,
      forkNotice: null,
    })
    if (rowsWanted() && inRows(get().identity.pubkey)) {
      const goes = new Set(next.map((e) => e.id))
      setAsideByChoice(get().identity.pubkey, events.filter((e) => !goes.has(e.id) && published[e.id] !== 'ok'), next.filter((e) => okIds.has(e.id)))
    }
    saveChain(d.events, d.published, d.chain, false)
  },

  explore: (index) => {
    const chain = get().focusChain()
    const last = chain.length - 1
    // Nothing to walk: a spectated pubkey with no chain on the relay. The
    // anchor stays where the spectation began (where they were last seen,
    // else their spawn coordinate).
    if (last < 0) { set({ exploreIndex: null }); return }
    // A chain stands where a rejected proof stops it, from the stop on: your
    // own as positionHistory draws it (standingOf), a spectated one where its
    // avatar is drawn among the others (focusStand; owner, 2026-11-13).
    const placeOf = (i: number): { position: Position; plane: Plane } => get().focusStand(i) ?? chain[i]
    if (index === null || index >= last) {
      const a = placeOf(last)
      // Your own head shows the plane you have lined up there, as RETURN does,
      // whatever plane history was switched to; a watched chain's head, theirs.
      const own = get().spectate === null && get().focus === null
      set({ exploreIndex: null, anchor: a.position, anchorPlane: own ? get().plane : a.plane })
      return
    }
    const i = Math.max(0, Math.floor(index))
    const a = placeOf(i)
    set({ exploreIndex: i, anchor: a.position, anchorPlane: a.plane })
  },

  exploreStep: (delta) => {
    const { exploreIndex } = get()
    const last = get().focusChain().length - 1
    const from = exploreIndex ?? last
    get().explore(Math.min(last, Math.max(0, from + delta)))
  },

  beginSpectate: (pubkey, keepView = false, known = null) => {
    // Where they were last seen (presence, a target, the AVATARS list), else
    // their spawn: the spawn only when nothing newer is known (owner,
    // 2026-11-14). Their avatar is drawn at the anchor, so it shows there too.
    const start = known ?? spawnOf(pubkey)
    const { view, viewHistory, spectate } = get()
    const watching: SpectateState = { pubkey, npub: nip19.npubEncode(pubkey), events: [], actions: [], lastActive: known?.lastActive ?? null, status: 'loading', returnView: spectate?.returnView ?? view.clone(), known }
    // BUILD mode (arkinox, 2026-10-08): spectating does not end it. The
    // driven view is the build cursor, so it stays, and is aimed at them,
    // where they were last seen until the chain arrives (setSpectateChain).
    // The angle you were building from is kept, and nothing is put back at
    // the end.
    if (keepView && get().focus?.drive) {
      set({ spectate: watching, exploreIndex: null })
      get().aimView({ ...start.position }, start.plane)
      return
    }
    // The view you arrive with is the black sun orientation (section 11.3),
    // the same the C key gives, at the standard distance the rig frames from:
    // a stranger's neighborhood seen from whatever angle you had orbited to
    // was a view of nothing in particular. What you had is kept and put back
    // when spectation ends; switching from one avatar to another keeps the
    // first one's return view.
    set({
      spectate: watching,
      exploreIndex: null,
      // A standing focus (a shard, EARTH, a viewed stop) would hide the
      // avatar and keep the rig on the old point: spectating replaces it.
      focus: null,
      anchor: { ...start.position },
      anchorPlane: start.plane,
      view: canonicalQuaternion(),
      viewHistory: [...viewHistory, view.clone()],
    })
  },

  setSpectateChain: (pubkey, events, status) => {
    if (get().spectate?.pubkey === pubkey) showSpectated(pubkey, events, buildChain(events, pubkey), status, false)
  },

  setSpectateStretch: (pubkey, events, actions) => showSpectated(pubkey, events, actions, 'loading', actions.length > 0),

  setSpectateKnown: (pubkey, known) => {
    const prev = get().spectate
    if (!prev || prev.pubkey !== pubkey || prev.actions.length > 0) return
    if (prev.known?.lastActive != null && (known.lastActive == null || known.lastActive <= prev.known.lastActive)) return
    // Where the spectation began (beginSpectate): the view moves on only from there.
    const was = prev.known ?? spawnOf(pubkey)
    const next: KnownStand = { ...known, position: { ...known.position } }
    const lastActive = known.lastActive ?? prev.lastActive
    if (get().focus?.drive) {
      const s = get()
      set({ spectate: { ...prev, known: next, lastActive } })
      if (samePosition(s.cursor, was.position) && s.anchorPlane === was.plane) s.aimView(next.position, next.plane)
      return
    }
    const s = get()
    const stays = samePosition(s.anchor, was.position) && s.anchorPlane === was.plane
    set({
      spectate: { ...prev, known: next, lastActive },
      ...(stays ? { anchor: { ...next.position }, anchorPlane: next.plane } : {}),
    })
  },

  endSpectate: () => {
    // Back to your own head, in the plane you have lined up there, looking
    // the way you were looking before.
    const { position, plane, spectate } = get()
    // Under a driven view (BUILD mode) the view, its cursor and its angle
    // stay where they are: ending spectation is not leaving the build.
    if (get().focus?.drive) { set({ spectate: null, exploreIndex: null }); return }
    set({ spectate: null, exploreIndex: null, anchor: position, anchorPlane: plane, ...(spectate ? { view: spectate.returnView } : {}) })
  },

  aimView: (position, plane) => {
    const focus = get().focus
    if (!focus?.drive) return
    const next = { ...position }
    set({ cursor: next, ...(plane !== get().anchorPlane ? { anchorPlane: plane, focus: { ...focus, plane } } : {}) })
    rideView(next)
  },

  reanchorView: (position) => rideView({ ...position }),

  viewHere: () => {
    const s = get()
    if (!s.atHead() && s.spectate === null && s.exploreIndex === null) return
    s.driveHere(VIEW_FOCUS_LABEL, true)
    // Watching ends, the view, its cursor and its angle staying (endSpectate under a driven view).
    if (s.spectate) get().endSpectate()
  },

  viewing: () => get().focus?.view === true && get().exploreIndex === null,

  viewAt: (position, plane, label, scaleExp, how = {}) => {
    get().focusOn(position, plane, label, scaleExp, true, how.named ?? true, { view: true, ...(how.item ? { item: true } : {}), ...(how.fit ? { fit: true } : {}) })
  },

  driveHere: (label, view = false) => {
    const { anchor, anchorPlane, focus, scaleExp, focusReturnScale } = get()
    set({
      focus: { position: { ...anchor }, plane: anchorPlane, label, drive: true, ...(view ? { view } : {}) },
      cursor: { ...anchor },
      exploreIndex: null,
      focusReturnScale: focus === null ? scaleExp : focusReturnScale,
      // A new focus starts with no far look; one going on stays one.
      farLook: focus === null ? null : get().farLook,
    })
  },

  pin: null,

  dropPin: (position, label, scaleExp, named = false) => set({
    pin: { position: { ...position }, plane: 0, scaleExp: scaleExp ?? get().scaleExp, label, ...(named ? { named } : {}) },
  }),

  clearPin: () => set({ pin: null }),

  viewPin: () => {
    const { pin } = get()
    if (!pin) return
    // Driven, like a VIEW and unlike a block: the cursor comes with you, so a
    // deploy started from there lands at the pin rather than at your head:
    // BUILD mode starts its build cursor where you are looking (useBuilder,
    // ruling A, 2026-10-07). Standing at the venue is not required to hide
    // something in it.
    // A pin dropped for a place found by name carries the name; one dropped
    // by a click on the globe or for typed numbers reads as a coordinate.
    get().viewAt(pin.position, pin.plane, pin.label, pin.scaleExp, { named: pin.named === true })
  },

  focusOn: (position, plane, label, scaleExp, drive = false, named = false, extra = {}) => {
    const place: NamedPlace | null = named === true ? { position: { ...position }, plane } : named || null
    const next: Partial<CyberspaceState> = {
      focus: { position: { ...position }, plane, label, drive, ...(place ? { named: place } : {}), ...extra },
      // A free view brings the cursor along, so the pad moves it there and a
      // message or a shard placed from the view lands there, not at your head.
      ...(drive ? { cursor: { ...position } } : {}),
      // Remember the zoom once, at the first focus; later focus changes keep it.
      focusReturnScale: get().focus === null ? get().scaleExp : get().focusReturnScale,
      // A look that changes the zoom starts a far look, remembering the zoom you were at, until the focus ends
      // (farLook). One given the zoom you are at (a block tapped in the scene, an item at 2^0 when you are at 2^0)
      // changes nothing, so it starts none. One going on stays, with the zoom from before it.
      farLook: get().focus !== null && get().farLook !== null ? get().farLook
        : scaleExp !== undefined && Math.round(scaleExp) !== get().scaleExp ? get().scaleExp : null,
      spectate: null,
      exploreIndex: null,
      anchor: { ...position },
      anchorPlane: plane,
    }
    if (scaleExp !== undefined) next.scaleExp = Math.max(0, Math.min(MAX_SCALE_EXP, Math.round(scaleExp)))
    set(next)
  },

  focusItem: (position, plane, label, scaleExp) => get().focusOn(position, plane, label, scaleExp, false, false, { item: true }),

  clearFocus: (keepScale = false, keepCursor = false) => {
    // Home is your position in the plane you have lined up, which is what
    // the scene showed before the focus began.
    const { position, plane, focusReturnScale, scaleExp, focus, spectate } = get()
    // A driven view kept through a spectation (BUILD mode) that ends while
    // the spectation stands goes back to watching them, where they stand:
    // their head, or where a rejected proof stops their chain (spectateFreeze).
    const watched = spectate ? (spectateFreeze(spectate.actions)?.at ?? spectate.actions[spectate.actions.length - 1] ?? spectate.known ?? spawnOf(spectate.pubkey)) : null
    set({
      focus: null,
      // RETURN ends the look, and the pin was the look's subject.
      pin: null,
      // Back at a head, so out of history too. Every focus starts at the head (focusOn), and only the CHAIN chip
      // stepped under a standing one (explore) puts it in history; left set, the anchor below was home but the chain
      // was not, the pad stayed the old HOP's, and MAIN and VIEW would not open there (viewOrMain): no mode bar, no
      // way back but a reload (owner, 2026-12-14). A history to come back to after a look is put back by whoever
      // kept it (store/useTv.ts, lib/nearbyReturn.ts, useBuilder settleView).
      exploreIndex: null,
      anchor: watched ? { ...watched.position } : position,
      anchorPlane: watched ? watched.plane : plane,
      // A cursor that went out with the view comes home with it, unless a
      // switch into HOP keeps it (`keepCursor`): there it is HOP's cursor,
      // lined up as any cursor moved off your avatar is. Watching someone,
      // there is no HOP for it to stay in.
      ...(focus?.drive && !(keepCursor && !watched) ? { cursor: { ...position } } : {}),
      // Back at the zoom the user left, not whatever the viewed thing chose.
      scaleExp: keepScale ? scaleExp : focusReturnScale ?? scaleExp,
      focusReturnScale: null,
      farLook: null,
    })
  },

  boardHyperspace: async () => {
    // Already on the line: the panel draws no BOARD then, and nothing is owed.
    if (get().transit !== null) return null
    if (get().proof.status === 'computing') return BOARD_MOVE_COMPUTING_MESSAGE
    // Your own chain, at its head: never from history or a spectation. A view
    // (a block, EARTH, a /C/ link, VIEW) does not stand in the way: boarding
    // acts on the chain head, never on the place on screen, and its coordinate
    // below comes from the chain (arkinox, 2026-10-15: "the board button
    // should always be available if I have a destination set").
    if (get().exploreIndex !== null || get().spectate !== null) return BOARD_OWN_CHAIN_MESSAGE
    // A choice between two chains is waiting: a boarding signed now would extend one of them blind.
    if (get().chainConflict) return BOARD_CHOOSE_FIRST_MESSAGE
    // A game holds the avatar (GAME_HOLDS_MESSAGE): boarding is a base action.
    // The Hyperspace panel withholds BOARD and says why; this is the backstop.
    const blocked = whyNoMove(get().actions())
    if (blocked) return blocked
    const may = mayLeaveRide()
    if (may !== true && (await may) !== 'go') return null
    // An identity never placed (a new key in a private tab, or one logged in
    // and never moved) has no chain to board from. It used to end here without
    // a word, and BOARD looked dead (2026-11-16, the owner in a private tab).
    // BOARD is a deliberate first act, as a first move is, so it signs the
    // spawn the same way (signFirstSpawn: the self-check has its short say,
    // and a chain the relays already hold places you instead), then boards.
    const pubkey = get().identity.pubkey
    if (get().events.length === 0) {
      // A first move already placing you: its spawn is the one to board from.
      if (firstMoveInFlight) return BOARD_FIRST_MOVE_PLACING_MESSAGE
      const spawned = await signFirstSpawn(() => false)
      // An identity switch while it waited: this press belongs to a chain that is gone.
      if (get().identity.pubkey !== pubkey) return null
      if (!spawned) {
        if (get().events.length > 0) return BOARD_PLACED_BY_RELAYS_MESSAGE
        // signFirstSpawn writes its reason (the signer refused) as an infeasible proof; nothing else is this press's.
        return get().proof.status === 'infeasible' && get().proof.message ? get().proof.message! : BOARD_NO_SPAWN_MESSAGE
      }
    }
    const { events, genesisId, prevEventId, position } = get()
    if (events.length === 0 || !genesisId || !prevEventId) return BOARD_NO_SPAWN_MESSAGE
    // The head is confirmed before the boarding is signed (confirmHead).
    const refusal = await confirmHead(() => set({ proof: { ...IDLE_PROOF, message: HEAD_RETRYING_MESSAGE } }))
    if (refusal === STALE_CONFIRMATION || get().identity.pubkey !== pubkey) return null
    if (refusal) { set({ proof: { ...IDLE_PROOF, status: 'infeasible', message: refusal } }); return refusal }
    // What the relays' answer brought in may stand in the way now: a rival
    // chain to choose between (a held spawn is exactly when one turns up), a
    // game, a broken chain, or a move started during the wait. Checked again
    // here, as commit does, so a boarding never extends one side of a choice.
    if (get().chainConflict) return BOARD_CHOOSE_FIRST_MESSAGE
    const nowBlocked = whyNoMove(get().actions())
    if (nowBlocked) return nowBlocked
    if (get().proof.status === 'computing') return BOARD_MOVE_COMPUTING_MESSAGE
    if (get().prevEventId !== prevEventId) {
      const moved = headMovedWords(get().events, 'Board again from where you are now.')
      set({ proof: { ...IDLE_PROOF, status: 'infeasible', message: moved } })
      return moved
    }
    if (get().proof.message === HEAD_RETRYING_MESSAGE) set({ proof: IDLE_PROOF })
    const head = events[events.length - 1]
    // Where the chain says you stand, plane bit included: the last recognized
    // action's C. Not `position` with `plane`: `plane` is the plane lined up
    // for the next move (a plane switch at your head lines up the other), and a boarding
    // built from it at a port in ideaspace named the right x, y and z in the
    // wrong plane, so its c no longer matched the C before it and the chain
    // was invalid from there (2026-10-06, a published chain on the relay).
    const here = chainHead(parsedChain(events))?.coordHex
    if (!here) return BOARD_NO_SPAWN_MESSAGE
    const proofHash = computeEnterProof(hexToCoord(here), prevEventId)
    const template = enterHyperspaceTemplate({
      createdAt: nextCreatedAt(head),
      genesisId,
      previousId: prevEventId,
      coordHex: here,
      proofHash,
    })
    let event: NostrEvent
    try {
      event = await get().signEvent(template)
    } catch (err) {
      // The signer refused, or answered with a signature that does not
      // verify: no boarding, said where a hop's refusal is said. Unless the
      // chain moved on meanwhile, when this refusal is about nothing current.
      if (get().identity.pubkey !== pubkey) return null
      if (get().prevEventId !== prevEventId) return headMovedWords(get().events, 'Board again from where you are now.')
      const words = signingFailed(err, currentSigner.kind)
      set({ proof: { ...IDLE_PROOF, status: 'infeasible', message: words } })
      return words
    }
    // The chain may have advanced while a remote signer thought about it.
    if (get().identity.pubkey !== pubkey) return null
    if (get().prevEventId !== prevEventId) return headMovedWords(get().events, 'Board again from where you are now.')
    const published: Record<string, PublishStatus> = withStatus(get().published, event.id, 'queued')
    const nextEvents = appendOne(get().events, event)
    set({
      events: nextEvents,
      prevEventId: event.id,
      published,
      positionHistory: appendOne(get().positionHistory, { ...position }),
      transit: { stage: 'boarded', enterEventId: event.id, enterCoordHex: here },
    })
    saveChain(nextEvents, published, get().chain)
    return null
  },

  // Brackets never nest (spec §8.11.4 rule 3), and an entry on a broken
  // chain counts for nothing: whyNoMove says both, in their own words.
  enterGame: async (game) => signGameEvent(get, set, whyNoMove, (links, chain) => {
    const here = chainHead(chain)?.coordHex
    if (!here) throw new Error(GAME_NEEDS_CHAIN_MESSAGE)
    return enterVirtualTemplate({ ...links, coordHex: here, game })
  }),

  signGameAction: async (game, entryId, build) => signGameEvent(get, set, (chain) => {
    const open = openBracket(chain)
    if (!open || open.game?.pubkey !== game.pubkey) return GAME_NOT_OPEN_MESSAGE
    if (open.id !== entryId) return GAME_OTHER_BRACKET_MESSAGE
    return stoppedChainMessage(chain)
  }, (links) => build(links)),

  exitGame: async (entryId, gameHex) => signGameEvent(get, set, (chain) => {
    const open = openBracket(chain)
    if (!open) return GAME_NOT_OPEN_MESSAGE
    if (entryId && open.id !== entryId) return GAME_OTHER_BRACKET_MESSAGE
    return stoppedChainMessage(chain)
  }, (links, chain) => {
    const open = openBracket(chain)
    if (!open) throw new Error(GAME_NOT_OPEN_MESSAGE)
    // The base position held since the entry: its `c`, which an enter-virtual's coordHex is (events.ts).
    return exitVirtualTemplate({ ...links, entryId: open.id, coordHex: open.coordHex, ...(gameHex ? { gameHex } : {}) })
  }),

  confirmHeadNow: async () => {
    const refusal = await confirmHead(() => set({ proof: { ...IDLE_PROOF, message: HEAD_RETRYING_MESSAGE } }))
    if (refusal === STALE_CONFIRMATION) return refusal
    if (get().proof.message === HEAD_RETRYING_MESSAGE) set({ proof: IDLE_PROOF })
    return refusal
  },

  completeRide: async (ride, still = () => true) => {
    if (!get().genesisId || !get().prevEventId) return false
    // The head is confirmed before the ride is signed (confirmHead). The
    // ride's proof is bound to the head it started from, so a head that the
    // confirmation moved is refused below like any other.
    const refusal = await confirmHead(() => set({ proof: { ...IDLE_PROOF, message: HEAD_RETRYING_MESSAGE } }))
    if (refusal === STALE_CONFIRMATION) return false
    if (get().proof.message === HEAD_RETRYING_MESSAGE) set({ proof: IDLE_PROOF })
    if (!still()) return false
    if (refusal) throw new Error(refusal)
    const { events, genesisId, prevEventId, transit } = get()
    if (!genesisId || !prevEventId) return false
    const head = events[events.length - 1]
    if (!head) return false
    // A game holds the avatar, or the chain is broken (whyNoMove): a ride is a base action.
    const noRide = whyNoMove(parsedChain(events))
    if (noRide) throw new Error(noRide)
    // From a boarding, or chained from the stop the last ride reached (§4.3):
    // either way the head is on the line, and `c` is its coordinate.
    const line = lineStateOf(parsedChain(events))
    // Every leaf was seeded by the head the ride started from (§5.3). Signed
    // under any other `previous` it would be a ride whose every leaf is wrong,
    // so a head that moved while the proof ran (a fork adopted from another
    // device, or a respawn there that also ended the boarding) refuses the ride
    // instead of publishing it, and says so before the no-boarding return below.
    if (ride.previousId !== prevEventId) {
      throw new Error('Your chain moved while the ride was computing, and the proof is bound to where it started. Ride again from here.')
    }
    if (!transit && !line) return false
    // Never a zero-length ride (arkinox, 2026-10-07): the backstop behind
    // startRide, which refuses one before any work is done.
    const zero = zeroLengthRideRefusal(ride.fromHeight, ride.toHeight, line?.fromHeight != null)
    if (zero) throw new Error(zero)
    // Where the identity stands: the last recognized action's C, so a skipped
    // action between the boarding and the ride does not move `c` (spec §8.9).
    const prevCoordHex = chainHead(parsedChain(events))?.coordHex ?? transit?.enterCoordHex ?? line?.coordHex
    if (!prevCoordHex) return false
    const template = hyperjumpTemplate({
      createdAt: nextCreatedAt(head),
      genesisId,
      previousId: prevEventId,
      prevCoordHex,
      toCoordHex: ride.toCoordHex,
      fromHeight: ride.fromHeight,
      toHeight: ride.toHeight,
      asOf: ride.asOf,
      rootHex: ride.rootHex,
      mp: ride.mp,
      mnHex: ride.mnHex,
    })
    let event: NostrEvent
    try {
      event = await get().signEvent(template)
    } catch (err) {
      // The signer refused, or answered with a signature that does not
      // verify: no ride. Thrown with the words a hop's refusal uses, so the
      // Hyperspace panel shows it where the ride ran and keeps the
      // destination, instead of clearing it as if the ride had gone.
      throw new UnsignedError(signingFailed(err, currentSigner.kind))
    }
    // A signature that comes after CANCEL or LEAVE moves nobody: a paid ride is still kept for RESUME.
    if (get().prevEventId !== prevEventId || !still()) return false
    const dest = coordToXyz(hexToCoord(ride.toCoordHex))
    const newPosition: Position = { x: dest.x, y: dest.y, z: dest.z }
    const published: Record<string, PublishStatus> = withStatus(get().published, event.id, 'queued')
    const nextEvents = appendOne(get().events, event)
    const chain: ChainStats = { ...get().chain, ...rideStatsOf(buildChain(nextEvents)) }
    set({
      events: nextEvents,
      prevEventId: event.id,
      published,
      chain,
      position: newPosition,
      cursor: { ...newPosition },
      plane: dest.plane,
      headPlane: dest.plane,
      positionHistory: appendOne(get().positionHistory, newPosition),
      anchor: { ...newPosition },
      anchorPlane: dest.plane,
      transit: null,
    })
    saveChain(nextEvents, published, get().chain)
    return true
  },

  cancelTransit: () => set({ transit: null }),

  addTarget: (pubkey, name = null) => {
    const { targets } = get()
    if (targets[pubkey]) {
      // Already tracked: a name from a contact list is still worth keeping.
      if (name && !targets[pubkey].name) {
        const next = { ...targets, [pubkey]: { ...targets[pubkey], name } }
        set({ targets: next }); saveTargets(next)
      }
      return
    }
    const next = { ...targets, [pubkey]: unresolvedTarget(pubkey, name) }
    set({ targets: next })
    saveTargets(next)
    noteAdded(TARGETS_LEDGER, targetsList.owner(), pubkey, { pubkey, name })
  },

  removeTarget: (pubkey) => {
    const { targets } = get()
    if (!targets[pubkey]) return
    const next = { ...targets }
    delete next[pubkey]
    set({ targets: next })
    saveTargets(next)
    // Taken off for good, the moment it is (store/listLedger.ts): on every device, over any older copy.
    noteRemoved(TARGETS_LEDGER, targetsList.owner(), pubkey)
  },

  toggleTarget: (pubkey, name = null) => {
    if (get().targets[pubkey]) get().removeTarget(pubkey)
    else get().addTarget(pubkey, name)
  },

  adoptChain: (incoming) => {
    // The kept publish marks are written first when this may decide with them:
    // something new of this identity's, or a choice waiting. A relay pushing
    // back a move already in hand (every step's own echo) decides nothing with
    // them, and writing them there would put the publish window back inside
    // that relay's message.
    // Not the old spawns every relay-asked head look carries (withoutLosingSpawns
    // below): never in hand, each made this look through the whole chain and
    // write the marks inside that relay's message, for an answer that changes nothing.
    if (adoptMayReadMarks(get(), withoutLosingSpawns(incoming, spawnInHand(get())))) flushPublishMarksNow()
    const cur = get()
    const me = cur.identity.pubkey
    let mine = incoming.filter((e) => e.pubkey === me)
    if (mine.length === 0) return
    // The relay pool checked these signatures on receipt (relay.ts); remember
    // them, so the chain they are saved into is not checked again when it is
    // read back this session.
    for (const e of mine) if ((e as unknown as VerifiedEvent)[verifiedSymbol] === true) verifiedSigs.add(`${e.id}:${e.sig}`)
    // A relay has them, whatever comes of them below: none is set aside from here on. Not what storage held (takeInStored).
    if (!foldingStored.has(me)) relayHas(me, mine)
    // The load is still reading the rest of the saved chain from IndexedDB:
    // compared now, the relays' copy of actions this device signed and saved
    // would be counted as another device's (hydrateChain).
    if (hydration?.pubkey === me) {
      awaitingHydration = awaitingHydration.concat(mine)
      return
    }
    // A HELD chain never adopts. It was started before the relays could say
    // whether this identity had a chain, so a chain arriving now is exactly
    // the one it may rival, and "newest spawn wins" would pick the local one
    // (signed just now) without asking. The choice goes to the person
    // instead (arkinox, 2026-10-01). Ahead of the computing guard below,
    // because folding into the prompt never touches the head, and an event
    // the live subscription delivers during a proof is not delivered twice.
    if (cur.held) {
      const prev = cur.chainConflict?.kind === 'held' ? cur.chainConflict : null
      const conflict = foldHeldConflict(prev, mine, cur.events, Date.now())
      if (conflict !== prev) set({ chainConflict: conflict })
      return
    }
    // A diverged-branch choice is pending: what arrives now joins the relays'
    // side of it, and nothing is folded into the chain until it is answered.
    if (cur.chainConflict?.kind === 'branch') {
      const conflict = foldBranchConflict(cur.chainConflict, mine, cur.events, cur.published, Date.now())
      if (conflict && conflict !== cur.chainConflict) set({ chainConflict: conflict })
      return
    }
    // A spawn older than the chain in hand's own cannot change it (newest
    // spawn wins), and every head look asked of the relays brings back every
    // spawn this identity ever signed: taken out here, an answer of moves
    // already in hand ends at the early return below instead of building the
    // whole chain (lib/chainOrphans.ts withoutLosingSpawns).
    const spawn = spawnInHand(cur)
    if (spawn) {
      mine = withoutLosingSpawns(mine, spawn)
      if (mine.length === 0) return
    }
    // A local commit owns the head while it computes; a relay echo must not
    // race it. What arrives is held back, not dropped (foldDeferred). But a
    // move another device made from this head dooms the proof, which is bound
    // to the head it started from: it is stopped now, not finished and then
    // refused (arkinox, 2026-10-08: the live feed is the early warning).
    if (cur.proof.status === 'computing' && !folding) {
      deferred = deferred.concat(mine)
      const have = idsOf(cur.events)
      const fresh = mine.filter((e) => !have.has(e.id))
      // A HOSAKA job has its own flow and its own cancel (cancelCloud); its
      // result is refused at signing like any other (finishProof).
      if (fresh.length === 0 || cur.cloud.status !== 'idle') return
      // Events that link to nothing in hand cannot move its head: no build (lib/chainOrphans.ts).
      if (cur.genesisId && sortIncoming(fresh, have, cur.genesisId).linked.length === 0) return
      const order = buildChain(cur.events.concat(fresh), me)
      const head = order[order.length - 1]
      if (order.length > 0 && head.id === cur.prevEventId && order[0].fork === undefined) return
      stopForNewHead(cur.prevEventId)
      return
    }
    // Nothing new: the usual answer, since every move's confirmation asks the
    // relays for the chain from the newest event they hold, and gets back
    // events this device already has. Everything below would come to nothing
    // (findDivergence skips what is held, and the merge is the chain in hand),
    // after rebuilding the whole chain twice: about 0.35 s per fold on a
    // 1,300-action chain, twice per move (arkinox, 2026-10-30: a WALK step
    // took 2 to 6 seconds). Only when the chain in hand reads the way a fold
    // would leave it, which parsedChain answers from its memo.
    const inHand = idsOf(cur.events)
    // Events whose previous event is not here, or of no chain here, cannot
    // change the chain in hand, and are set aside after a lookup each,
    // before anything builds the chain (lib/chainOrphans.ts; the owner's
    // tablet, 2026-11-27: 500 of them took two whole builds of an
    // 11,000-event chain apiece). The stretch they hang from is fetched
    // whole and adopted in one go (lib/selfSync.ts catch-up).
    if (cur.genesisId) {
      const fresh = mine.filter((e) => !inHand.has(e.id))
      if (fresh.length > 0) {
        const sorted = sortIncoming(fresh, inHand, cur.genesisId)
        if (sorted.linked.length < fresh.length) mine = mine.filter((e) => inHand.has(e.id)).concat(sorted.linked)
        if (mine.length === 0) return
      }
    }
    if (mine.every((e) => inHand.has(e.id)) && settledChain(cur.events, cur.prevEventId, me)) {
      // But another tab's move, shown here as unsent, is sent after all.
      const sent = foldingStored.has(me) ? [] : mine.filter((e) => otherTabUnsent.delete(e.id))
      if (sent.length > 0) get().setPublishStatuses(sent.map((e) => [e.id, 'ok'] as const))
      return
    }
    // This device's unpublished moves fork against moves the relays already
    // hold (another device of yours moved on while this one was LOCAL or
    // offline). Folding now would decide in silence, and publishing this
    // device's side would fork the chain on the relays, which ends it for
    // every reader (arkinox, 2026-10-08); nothing happens until the person
    // keeps the relays' version (lib/branchConflict.ts; arkinox, 2026-10-01).
    const div = findDivergence(cur.events, cur.published, mine)
    if (div) {
      set({ chainConflict: { kind: 'branch', forkId: div.forkId, relayEvents: mine, at: Date.now() } })
      useChainUi.getState().setPromptAside(false)
      return
    }
    const seen = inHand
    const merged = cur.events.concat(mine.filter((e) => !seen.has(e.id)))
    // buildChain is §8.7.3: the newest spawn wins, then follow the links. So a
    // newer chain from another machine supersedes ours; our own echoed events
    // fold in as a no-op. It returns parsed actions in order; map back to the
    // raw events the store actually holds.
    const order = buildChain(merged, me)
    if (order.length === 0) return
    // A fork on the relays ends the whole chain (arkinox, 2026-10-08): both
    // branches are kept, so the chain shows dead at the spawn coordinate with
    // the branches named, nothing of either is dropped, and no move can be
    // signed onto it (whyNoMove) until a respawn.
    const forked = order[0].fork !== undefined
    if (forked && merged.length === cur.events.length) return
    const head = order[order.length - 1]
    if (!forked && head.id === cur.prevEventId && order.length === cur.events.length) return
    const byId = new Map(merged.map((e) => [e.id, e]))
    const chainEvents = forked ? merged : order.map((a) => byId.get(a.id)).filter((e): e is NostrEvent => !!e)
    // The chain just built is the one these events build (builtAlready): the
    // walk from the one spawn over exactly the events it visited, all of this
    // key, meets the same single child at every row. So statsFromChain and
    // derive below read it rather than building the whole chain twice more,
    // about 0.5 s on a server for the owner's 20,000 moves, inside the relay
    // frame that brought the stretch (perf findings of 2026-12-06). Not a
    // forked chain, which keeps every event.
    if (!forked && chainEvents.length === order.length) {
      // Under test, the claim is held to: the chain these events build is the one noted.
      if (import.meta.env.MODE === 'test') assertSameChain(buildChain(chainEvents), order)
      builtAlready.set(chainEvents, order)
    }
    // Relay events are on the wire; keep whatever of ours was already published.
    const okIds = new Set<string>([
      ...mine.map((e) => e.id),
      ...cur.events.filter((e) => cur.published[e.id] === 'ok').map((e) => e.id),
    ])
    const saved: PersistedChain = {
      version: 2,
      events: chainEvents,
      published: chainEvents.filter((e) => okIds.has(e.id)).map((e) => e.id),
      stats: statsFromChain(chainEvents, cur.chain),
    }
    const d = derive(saved)
    // A catch-up's stretch goes into the chain, and its rows, already compact
    // (runDiet): the relays sent it and the pool checked it, so it is never
    // held or written whole only to be slimmed a moment later.
    if (compactionKnownAllowed() && inRows(me)) {
      const slim = slimmedChain(d.events, (id) => d.published[id] === 'ok' && !wantedWhole(id) && canonicalHolds(id), (e) => verifiedSigs.has(sigKey(e)), FULL_TAIL)
      // Its parse goes with it, as the diet's does (carryParse): not a whole build at the next read.
      if (slim.events !== d.events) carryParse(d.events, slim.events, slim.ids)
      d.events = slim.events
    }
    // A different genesis is a newer spawn taking over.
    const replaced = cur.events.length > 0 && d.genesisId !== cur.genesisId
    // A respawn from another device ends the chain in hand, and with it a
    // place in its history (exploreIndex) and a boarding of it (transit):
    // both name the chain that is gone. Kept, the index pointed past the new
    // chain's end, so the CHAIN chip read full as at the head while CHAT
    // said "Come back to your head to talk" (owner, 2026-12-09: "i respawned
    // and caught up on another device. now i cant chat"). A view or a
    // spectation is about a place or a person, not the chain, and stays.
    const stale = replaced && !forked
    const following = cur.atHead() || (stale && cur.spectate === null && cur.focus === null)
    // What this fold cost and what it brought. Dropped actions are this
    // device's own work the fold left out of the chain (a newer spawn took
    // over); adopted ones are another device's, and are why the avatar just
    // moved on its own.
    const kept = new Set(chainEvents.map((e) => e.id))
    const lost = cur.events.filter((e) => !kept.has(e.id))
    const dropped = lost.length
    const adopted = chainEvents.filter((e) => !seen.has(e.id)).length
    // A loss stays reported until it is read. The other device's events
    // arrive one fold at a time, so the fold that replaced your chain is
    // usually followed at once by one that only brings the rest of it; that
    // one must add to the unread notice, not replace it. A notice that only
    // explained an adoption is replaced as before.
    const prior = cur.forkNotice
    const unreadLoss = prior !== null && (prior.dropped > 0 || prior.replaced)
    const notice = forked
      ? null
      : dropped > 0 || adopted > 0
      ? unreadLoss
        ? { adopted: prior.adopted + adopted, dropped: prior.dropped + dropped, replaced: prior.replaced || replaced, at: Date.now() }
        : { adopted, dropped, replaced, at: Date.now() }
      : null
    set({
      events: d.events,
      genesisId: d.genesisId,
      prevEventId: d.prevEventId,
      published: d.published,
      chain: saved.stats,
      position: d.position,
      plane: d.plane,
      headPlane: d.headPlane,
      positionHistory: d.positionHistory,
      // History and a boarding of a chain a respawn replaced (`stale` above).
      // Spectating, the history on show is theirs, and stays.
      ...(stale ? { transit: null, ...(cur.spectate === null ? { exploreIndex: null } : {}) } : {}),
      // Follow to the new head only if you were living at it; browsing history
      // or spectating keeps its view while the chain updates underneath.
      // In WALK the cursor is the walk's predicted head (store/useWalk.ts),
      // which a fold must not pull back to the proven one: the eye would
      // glide back a step. A fold that moves the head stops the walk itself.
      ...(following ? { anchor: d.position, anchorPlane: d.headPlane, ...(cur.walking ? {} : { cursor: d.position }), exploreIndex: null } : {}),
      // A drop is kept until it is read; an adoption is just an explanation
      // for the movement and fades on its own. A fold that changed nothing
      // says nothing.
      ...(notice ? { forkNotice: notice } : {}),
    })
    saveChain(d.events, d.published, saved.stats)
  },

  showCatchUpHead: (ev) => {
    const cur = get()
    if (ev.pubkey !== cur.identity.pubkey || cur.events.length === 0 || cur.held || cur.chainConflict || cur.proof.status === 'computing') return false
    const link = actionLink(ev)
    if (!link || link.genesisId !== cur.genesisId || idsOf(cur.events).has(ev.id)) return false
    const head = cur.events.find((e) => e.id === cur.prevEventId)
    if (head && ev.created_at < head.created_at) return false
    // Shown before anything else checks it: its own signature, once.
    if (!authentic(ev)) return false
    const a = parseAction(ev)
    if (!a) return false
    const following = cur.atHead()
    set({
      position: a.position,
      plane: a.plane,
      headPlane: a.plane,
      ...(following ? { anchor: a.position, anchorPlane: a.plane, ...(cur.walking ? {} : { cursor: a.position }), exploreIndex: null } : {}),
    })
    return true
  },

  setChainCatchUp: (next) => {
    const cur = get()
    const prev = cur.chainCatchUp
    if (next === null) {
      if (prev === null) return
      set({ chainCatchUp: null })
      // A head shown early that the chain in hand did not take (a break in
      // the stretch, a fork, another chain): the view goes back to where the
      // chain in hand stands.
      if (prev.headId && prev.pubkey === cur.identity.pubkey && cur.prevEventId !== prev.headId && cur.events.length > 0) {
        const actions = parsedChain(cur.events)
        if (actions.length === 0) return
        const { position, plane } = standingOf(actions)
        set({ position, plane, headPlane: plane, ...(cur.atHead() ? { anchor: position, anchorPlane: plane, ...(cur.walking ? {} : { cursor: position }), exploreIndex: null } : {}) })
      }
      return
    }
    if (prev && prev.pubkey === next.pubkey && prev.got === next.got && prev.total === next.total && prev.stuck === next.stuck && prev.headId === next.headId && (prev.eta ?? null) === (next.eta ?? null)) return
    set({ chainCatchUp: next })
  },

  setTargetChain: (pubkey, events, status) => {
    const { targets } = get()
    const t = targets[pubkey]
    if (!t) return
    const targetChain = buildChain(events, pubkey)
    const head = targetChain[targetChain.length - 1]
    const spawn = spawnOf(pubkey)
    set({
      targets: {
        ...targets,
        [pubkey]: {
          ...t,
          position: head?.position ?? spawn.position,
          plane: head?.plane ?? spawn.plane,
          lastActive: head?.createdAt ?? null,
          status: head ? (status === 'partial' ? 'partial' : 'live') : status ?? 'spawn',
        },
      },
    })
  },

  targetList: () =>
    Object.values(get().targets).map((t) => ({
      id: t.pubkey,
      label: (t.name ?? `${t.npub.slice(0, 12)}…${t.npub.slice(-4)}`).toUpperCase(),
      color: targetColor(t.pubkey),
      at: t.position,
    })),

  signEvent: (template, patienceMs, late) => signEvent(template, patienceMs, undefined, late),

  initSigner: async () => {
    // Local identities are live from module load; an extension or bunker was
    // only deferred. Force its reconnection now, so the first move never waits.
    const pref = loadSignerPref()
    if (!pref || pref.kind === 'local') return
    if (currentSigner.pubkey === pref.pubkey && currentSigner.reconnect) {
      // The stand-in: its own onReady decides whether it is still wanted. Its
      // failure is only news while it is still the identity in use.
      const switches = switchCount
      try { await currentSigner.reconnect() }
      catch (err) { if (switches === switchCount) set({ loginError: `Could not reconnect ${pref.kind}: ${err instanceof Error ? err.message : String(err)}` }) }
    } else {
      await login(() => signerFromPref(pref), `Could not reconnect ${pref.kind}: `)
    }
  },
  useNewKey: async () => {
    const signer = randomSigner()
    markMinted(signer.pubkey)
    markChosen(signer.pubkey)
    await switchTo(signer)
  },
  exportKey: (password, again) => exportNcryptsec(currentSigner.secretKey, password, again),
  revealKey: () => exportNsec(currentSigner.kind === 'local' ? currentSigner.secretKey : null),
  decryptSealed: async (senderPubkey, payload) => {
    const signer = currentSigner
    const open = signer.nip44Decrypt
    if (!open) throw new Error(NIP44_UNAVAILABLE)
    let plain: string
    try { plain = await open(senderPubkey, payload) }
    catch (err) { throw await decryptRefusal(signer, err) }
    if (signer.kind !== 'local') signerHome(signer)
    return plain
  },
  encryptSealed: (recipientPubkey, plaintext) => {
    const seal = currentSigner.nip44Encrypt
    return seal ? seal(recipientPubkey, plaintext) : Promise.reject(new Error(NIP44_ENCRYPT_UNAVAILABLE))
  },
  selfCrypto: () => {
    const signer = currentSigner
    const me = signer.pubkey
    const open = (f: Signer['nip44Decrypt']): ((payload: string) => Promise<string>) | undefined => f && (async (payload) => {
      let plain: string
      try { plain = await f(me, payload) }
      catch (err) { throw await decryptRefusal(signer, err) }
      if (signer.kind !== 'local') signerHome(signer)
      return plain
    })
    const seal = (f: Signer['nip44Encrypt']): ((plaintext: string) => Promise<string>) | undefined => f && ((plaintext) => f(me, plaintext))
    return {
      nip44Decrypt: open(signer.nip44Decrypt),
      nip44Encrypt: seal(signer.nip44Encrypt),
      nip04Decrypt: open(signer.nip04Decrypt),
      nip04Encrypt: seal(signer.nip04Encrypt),
    }
  },
  useNsec: async (nsec, password, again) => {
    await login(async () => {
      const signer = signerFromNsec(nsec)
      if (password === undefined) return signer
      return sealedSigner(signer, password, again ?? '')
    })
  },
  useNcryptsec: async (ncryptsec, password) => { await login(() => keptNcryptsec(signerFromNcryptsec(ncryptsec, password), password)) },
  useLogin: async (credential, password = '', again = '') => {
    const kind = loginCredentialKind(credential)
    let generatedBack: string | null = null
    await login(async () => {
      // A pasted nsec is kept only sealed with the password chosen for it.
      if (kind === 'nsec') {
        const signer = signerFromNsec(credential)
        // This device's own generated key, pasted back: still the full
        // identity it always was, kept as before and never asked for a password.
        if (generatedHere(signer.pubkey)) return { ...signer, minted: true }
        // An older key this app generated (an earlier NEW RANDOM KEY), kept
        // in the identities store: the same, never asked for a password.
        if (generatedKeyOf(await readHeldWithin(signer.pubkey, HELD_LOOKUP_MS))) { generatedBack = signer.pubkey; return { ...signer, minted: true } }
        await paintFirst()
        return sealedSigner(signer, password, again)
      }
      if (kind === 'ncryptsec') {
        if (!password) throw new Error('Enter the password for this ncryptsec.')
        await paintFirst()
        return keptNcryptsec(signerFromNcryptsec(credential, password), password)
      }
      if (kind === 'bunker') return nip46Signer(credential)
      throw new Error('Paste an nsec, ncryptsec, or bunker:// URI.')
    })
    if (generatedBack) markGeneratedBack(generatedBack)
  },
  useHeld: async (pubkey, password = '') => {
    let generated = false
    await login(async () => {
      const row = await readHeld(pubkey)
      const way = row ? heldWay(row) : null
      if (!row || !way) throw new Error('That identity is not on this device any more.')
      if (way === 'generated') {
        const sk = generatedKeyOf(row)
        if (!sk) throw new Error('That identity is not on this device any more.')
        generated = true
        return { ...localSigner(sk), minted: true }
      }
      if (way === 'password') {
        if (!password) throw new Error('Enter the password for this key.')
        await paintFirst()
        // openKey refuses a wrong password, and a copy that opens to another
        // key, with one message (WRONG_PASSWORD); the switch never happens.
        return { ...localSigner(openKey(row.ncryptsec as string, password, pubkey)), ncryptsec: row.ncryptsec }
      }
      // An extension or a bunker reconnects as the pref of that identity would,
      // and refuses one now on another account (SignerAccountMismatch).
      if (way === 'extension') return signerFromPref({ kind: 'nip07', pubkey })
      // Logged out of here: its pairing is gone, and only a new one brings it back.
      if (way === 'pair') throw new Error('Pair your signer again: tap PAIR AGAIN to show the QR code.')
      // The tapped pubkey last: a stored field never names another account.
      return signerFromPref({ ...row.bunker, kind: 'nip46', pubkey })
    })
    if (generated) markGeneratedBack(pubkey)
  },
  useExtension: async () => { await login(() => nip07Signer()) },
  useBunker: async (uri) => { await login(() => nip46Signer(uri)) },
  useNostrConnect: async (session, signal, onConnected, expect) => {
    // PAIR AGAIN while still on the pairing that stopped answering: once the
    // new one is in, the old one is closed, its sockets and activity let go.
    const before = currentSigner
    const beforeSession = get().signerSession
    // Left the QR screen while the signer was answering: no switch, and no
    // error for a screen that is no longer there.
    await login(async () => {
      const signer = await session.connect(signal, onConnected)
      if (signal?.aborted) { await signer.close?.(); throw new Error('left the QR screen') }
      // PAIR AGAIN is for one identity: a signer on another account pairs nothing.
      if (expect && signer.pubkey !== expect) { await signer.close?.(); throw new Error(PAIR_OTHER_ACCOUNT) }
      return signer
    }, '', () => signal?.aborted === true)
    if (expect && before.kind === 'nip46' && before.pubkey === expect && currentSigner !== before && get().signerSession !== beforeSession) {
      try { await before.close?.() } catch { /* closed already */ }
      forgetActivity(beforeSession)
    }
  },
  logOut: async () => {
    const outgoing = currentSigner
    // The device's own identity is where LOG OUT goes: from it, there is nowhere.
    if (outgoing.kind === 'local' && outgoing.minted) return null
    const leaving = outgoing.pubkey
    // A key in hand on this device is never lost to LOG OUT (owner ruling,
    // 2026-11-19): it goes only once the identities store holds it, sealed,
    // read back. The encrypted copy behind a lock is written there first, and
    // waited for, rather than left to the switch's write that nothing waits on.
    // A key not in hand at all ('gone') has nothing to lose.
    if (outgoing.kind === 'local' && keyLocked?.mode !== 'gone') {
      const lockCopy = keyLocked?.handle.signer === outgoing ? keyLocked.ncryptsec : undefined
      const sealed = outgoing.ncryptsec ?? lockCopy
      if (sealed) await recordHeld({ pubkey: leaving, kind: 'local', ncryptsec: sealed })
      await within(heldSettled(), HELD_LOOKUP_MS, undefined)
      const row = await readHeldWithin(leaving, HELD_LOOKUP_MS)
      if (!row?.ncryptsec?.startsWith('ncryptsec1') && !generatedKeyOf(row)) return LOGOUT_UNKEPT
    }
    const session = get().signerSession
    // Locked as 'gone', the identity is a local stand-in, yet its row may still hold
    // a bunker session, which the login list offers (identitiesDb heldWay): LOG OUT
    // takes it too, so an identity logged out of is not offered back.
    const wasGone = keyLocked?.mode === 'gone'
    // Read before the switch overwrites the one pref slot: the relays its sockets are to.
    const saved = loadSignerPref()
    const bunkerUri = outgoing.bunkerUri ?? (saved?.pubkey === leaving ? saved.bunkerUri : undefined)
    const switches = switchCount
    const target = await deviceIdentity(leaving)
    // Another switch landed while the list was read: that choice stands.
    if (switches !== switchCount) return null
    // A login still on its way (a QR waiting, a bunker handshake) lands nowhere now.
    loginTicket++
    // The switch is what every switch of identity is (#823 to #832): what
    // waited to sign as the identity left ends, a walk stops, a HOSAKA flow
    // stops, and the identity left is kept in the identities store.
    await switchTo(target)
    markGeneratedBack(target.pubkey)
    if (outgoing.kind === 'nip46') {
      // Queued after the switch's own record of the identity left, so the
      // session is gone from its row and the row stays (PAIR AGAIN).
      void forgetHeldSession(leaving)
      dropSignerSockets(bunkerRelaysOf({ kind: 'nip46', bunkerUri }))
      forgetActivity(session)
    } else if (wasGone) void forgetHeldSession(leaving)
    try { await outgoing.close?.() } catch { /* closed already */ }
    return null
  },
  testSigner: async () => {
    const signer = currentSigner
    if (signer.kind === 'local') return { ok: true, words: 'This key signs on this device.' }
    const deadline = Date.now() + SIGN_PATIENCE_MS
    let asking = signer
    // Fresh sockets first, as RETRY does, unless a move waits on these.
    if (pendingSigns === pendingAuthSigns) {
      if (signer.retry) signer.retry()
      else if (signer.reconnect) {
        const fresh = await within(signer.reconnect().catch(() => signer), SIGN_PATIENCE_MS, signer)
        if (currentSigner === signer && fresh !== signer) currentSigner = fresh
        asking = fresh
      }
    }
    const ask = asking.heldPubkey
    if (!ask) return { ok: false, words: 'This signer cannot be asked which account it holds.' }
    const silent = Symbol('silent')
    let answer: string | typeof silent
    try {
      answer = await within<string | typeof silent>(ask(), Math.max(0, deadline - Date.now()), silent)
    } catch (err) {
      // The signer said no, or no relay took the request: either way, said as it was.
      const words = err instanceof Error ? err.message : String(err)
      return { ok: false, words: `Your signer could not be asked: ${words}` }
    }
    if (answer === silent) return { ok: false, words: SIGNER_SILENT }
    if (answer !== signer.pubkey) return { ok: false, words: SIGNER_ANSWERED_OTHER }
    return { ok: true, words: SIGNER_ANSWERED }
  },
  clearLoginError: () => set({ loginError: null }),

  unlockKey: async (password) => {
    const lock = keyLocked
    if (!lock || lock.mode !== 'unlock' || !lock.ncryptsec) return false
    set({ keyLockError: null })
    await paintFirst()
    // Switched away while the spinner drew: nothing left to unlock.
    if (keyLocked !== lock) return false
    let signer: Signer
    try {
      signer = { ...localSigner(openKey(lock.ncryptsec, password, lock.handle.signer.pubkey)), ncryptsec: lock.ncryptsec }
    } catch (err) {
      set({ keyLockError: err instanceof Error ? err.message : String(err) })
      return false
    }
    if (keyLocked !== lock) return false
    keyLocked = null
    // A login still on its way (a bunker asked from the gate, then left)
    // must not switch away from the identity just unlocked.
    loginTicket++
    // The same identity, now able to sign: no switch, and nothing to save
    // (the pref already holds this ncryptsec).
    if (currentSigner === lock.handle.signer) currentSigner = signer
    lock.handle.release(signer)
    set({ keyLock: null, keyLockError: null })
    return true
  },
  setKeyPassword: async (password, again) => {
    const asked = get().keyLock
    const signer = currentSigner
    if (asked?.mode !== 'set' || signer.pubkey !== asked.pubkey || !signer.secretKey) return false
    set({ keyLockError: null })
    await paintFirst()
    let sealed: Signer
    try { sealed = sealedSigner(signer, password, again) } catch (err) {
      set({ keyLockError: err instanceof Error ? err.message : String(err) })
      return false
    }
    // Switched away while it sealed: the new identity's pref is not this one's to write.
    if (currentSigner !== signer) return false
    currentSigner = sealed
    // Kept under its pubkey too, so a later switch away does not lose it.
    holdIdentity(sealed, false, true)
    // Only over the plain copy this was asked about: another tab may have
    // logged in as someone else meanwhile, and that pref is not this one's
    // to replace. The sealed key then lasts for this visit, from memory.
    const stored = loadSignerPref()
    if (stored?.kind === 'local' && stored.pubkey === asked.pubkey && stored.nsec) saveSignerPref(prefOf(sealed))
    set({ keyLock: null, keyLockError: null })
    return true
  },
  skipKeyPassword: () => {
    const asked = get().keyLock
    if (asked?.mode !== 'set' || currentSigner.pubkey !== asked.pubkey) return
    // The identity is remembered, its key is not: the next visit asks to log
    // in again. Only over the plain copy this was asked about: another tab
    // may have sealed it meanwhile, and that copy is not this one's to drop.
    const stored = loadSignerPref()
    if (stored?.kind === 'local' && stored.pubkey === asked.pubkey && stored.nsec) saveSignerPref(prefOf(currentSigner))
    set({ keyLock: null, keyLockError: null })
  },
  lockedNcryptsec: () => (keyLocked?.mode === 'unlock' ? keyLocked.ncryptsec ?? null : null),

  cloud: IDLE_CLOUD,
  cloudPrefs: loadCloudPrefs(),
  moveMode: loadMoveMode(),
  showSecrets: loadShowSecrets(),

  approveCloud: () => {
    const { cloud } = get()
    if (cloud.status !== 'confirm' || !cloud.quote) return
    // The estimate modal stays up with PAY locked until the invoice (or the
    // funded route) takes over.
    set({ cloud: { ...cloud, status: 'funding', message: null } })
    void fundRoute(cloud.quote.costMsats, requestId)
  },

  noteBalance: (msats, forPubkey) => {
    // HOSAKA answers for the key that signed the question, and every caller
    // names the identity it asked as, with no wait between that and the
    // request. Kept under whoever was signed in when the answer came, a
    // switch while it was out wrote one identity's balance into another's, on
    // screen and on disk. Now kept for the identity that asked, and shown only
    // while it is the one signed in (identity-switch audit, 2026-11-19).
    const kept = saveBalance(forPubkey, msats)
    if (forPubkey !== get().identity.pubkey) return
    set({ cloud: { ...get().cloud, balance: kept, balanceError: null } })
  },

  ensureBalance: () => {
    const { cloud, identity } = get()
    if (cloud.balance !== null) return
    const known = loadBalance(identity.pubkey)
    if (known) set({ cloud: { ...cloud, balance: known } })
  },

  /**
   * Put sats on the HOSAKA balance, with no movement waiting on them.
   *
   * The route's own funding tops up as much as one route needs and no more,
   * which is the right shape when a hop is waiting but leaves no way to fill
   * the balance in advance. This is that way: a deposit for the amount asked,
   * the invoice on screen through the same modal a route uses, and the balance
   * refreshed the moment the node reports it settled. Nothing else waits on
   * it, so cancelling costs nothing but the invoice.
   */
  topUp: async (sats) => {
    const { cloud, cloudPrefs, plan, proof } = get()
    // A route in flight owns the cloud flow and its invoice; two invoices at
    // once would fight over the same modal and the same saved deposit. A hop
    // in hand has neither, but starting this flow would orphan its proof.
    if (plan !== null || proof.status === 'computing' || (cloud.status !== 'idle' && cloud.status !== 'error')) {
      set({ cloud: { ...cloud, balanceError: 'Finish or cancel the move in progress first.' } })
      return
    }
    const msats = Math.max(0, Math.round(sats)) * 1000
    const min = cloud.limits?.deposit_min_msats ?? 1000
    const max = cloud.limits?.deposit_max_msats ?? Number.MAX_SAFE_INTEGER
    if (msats < min || msats > max) {
      set({ cloud: { ...cloud, balanceError: `HOSAKA takes between ${satsOf(min)} and ${satsOf(max)} sats at a time.` } })
      return
    }

    const client = cloudClient(cloudPrefs.apiUrl)
    // Whose balance the settled deposit reports: the identity that asked for the invoice.
    const owner = get().identity.pubkey
    stopCloud()
    const id = ++requestId
    const abort = new AbortController()
    const waker = createWaker()
    cloudAbort = abort
    cloudWaker = waker
    try {
      set({ cloud: { ...get().cloud, status: 'funding', balanceError: null, message: currentSigner.kind === 'local' ? 'Asking HOSAKA for an invoice.' : 'Waiting for your signer to approve the request.' } })
      // Before a new invoice: a payment made already may be the very one asked for.
      const got = await claimOpenDeposits(client, owner, {
        mayAsk: () => id === requestId && get().identity.pubkey === owner,
        list: true,
        enough: (_, credited) => credited >= msats,
        notice: false,
      })
      if (id !== requestId) return
      if (got.credited >= msats) {
        set({ cloud: { ...get().cloud, status: 'idle', message: null, credited: { msats: got.credited, at: Date.now() } } })
        return
      }
      // Read before it is shown: never one with no amount, for more than was asked, or expired.
      const invoice = requireCloudInvoice(invoiceStillGood(got.waiting, msats) ?? invoiceOf(await client.deposit(msats, abort.signal)), msats)
      // On disk before the invoice is on screen: a reload after paying claims it. Under the identity that asked,
      // whoever is signed in by now, and before anything that could end this flow.
      saveCloudDeposit({ depositId: invoice.depositId, pubkey: owner, amountMsats: msats, expiresAt: invoice.expiresAt, bolt11: invoice.bolt11, apiUrl: client.apiUrl })
      if (id !== requestId) return
      set({ cloud: { ...get().cloud, status: 'awaiting_payment', invoice, invoiceOpen: true, message: null, checking: false, lastCheck: null } })

      const settled = await client.waitForDeposit(invoice.depositId, {
        signal: abort.signal,
        expiresAt: invoice.expiresAt,
        intervalMs: claimIntervalFor(currentSigner.kind),
        waker,
        onPoll: (d) => { if (id === requestId) set({ cloud: { ...get().cloud, checking: false, lastCheck: { at: Date.now(), status: d.status } } }) },
        onPollError: () => { if (id === requestId) set({ cloud: { ...get().cloud, checking: false } }) },
      })
      if (typeof settled.balance_msats === 'number') get().noteBalance(settled.balance_msats, owner)
      endCloudDeposit(owner, settled)
      if (id !== requestId) return
      if (settled.status !== 'settled') {
        set({ cloud: { ...get().cloud, status: 'idle', invoice: null, invoiceOpen: false, message: null, balanceError: settled.status === 'pending' ? 'HOSAKA has seen no payment yet. If you paid, it will be credited.' : 'The invoice expired unpaid. Nothing was charged.' } })
        return
      }
      set({ cloud: { ...get().cloud, status: 'idle', invoice: null, invoiceOpen: false, message: null, credited: { msats, at: Date.now() } } })
      // The node's own figure is authoritative, but ask anyway: it settles
      // what the panel shows without waiting for the next reason to look.
      void get().refreshBalance()
    } catch (err) {
      if (id !== requestId || abort.signal.aborted) return
      set({ cloud: { ...get().cloud, status: 'idle', invoice: null, invoiceOpen: false, message: null, balanceError: describeCloudError(err) } })
      sayTopUpUnfinished(owner)
    } finally {
      if (cloudAbort === abort) { cloudAbort = null; cloudWaker = null }
    }
  },

  buyRegionKey: async (at, plane, height, expect, approvedSats) => {
    const { cloud, cloudPrefs, plan, proof } = get()
    // Whose balance HOSAKA's answers below report.
    const owner = get().identity.pubkey
    if (cloudPrefs.mode === 'off') return { ok: false, error: 'Cloud compute is off in the Cloud compute panel.' }
    // A route in flight owns the cloud flow and its invoice, and a hop in hand would lose its proof.
    if (plan !== null || proof.status === 'computing' || (cloud.status !== 'idle' && cloud.status !== 'error')) {
      return { ok: false, error: 'Finish or cancel the move in progress first.' }
    }
    // Not persisted itself, but it takes the cloud flow over, and the kept job with it.
    if (refusesOverKeptJob()) return { ok: false, error: KEPT_JOB_MESSAGE }
    // Never a key bought at a price nobody said yes to.
    if (typeof approvedSats !== 'number' || !Number.isFinite(approvedSats) || approvedSats < 0) return { ok: false, error: 'No price from HOSAKA yet. Try again in a moment.' }
    const approvedMsats = Math.ceil(approvedSats) * 1000
    const repriced = (over: PriceAboveApproved): { ok: false; error: string; repricedSats: number | null } => {
      // The region key ladder said less than HOSAKA asks: asked for again now, so the next AUTO key is priced right.
      void refreshCloudPrices(true)
      return { ok: false, error: over.message, repricedSats: over.costMsats === null ? null : satsOf(over.costMsats) }
    }
    const client = cloudClient(cloudPrefs.apiUrl)
    stopCloud()
    const id = ++requestId
    const abort = new AbortController()
    const waker = createWaker()
    cloudAbort = abort
    cloudWaker = waker
    const idle = { status: 'idle' as const, invoice: null, invoiceOpen: false, job: null, progress: null, message: null }
    let bought: PendingCloudJob | null = null
    try {
      set({ cloud: { ...get().cloud, status: 'quoting', invoice: null, invoiceOpen: false, job: null, progress: null, message: currentSigner.kind === 'local' ? 'Asking HOSAKA for the key.' : 'Waiting for your signer to approve the HOSAKA request.' } })
      const order = (): Promise<HosakaJob> => client.submitRegionKey(at, height, abort.signal, approvedMsats)
      const job = await creditThenOrder(client, await order(), owner, id, order)
      if (id !== requestId) return { ok: false, error: 'Superseded by another cloud job.' }
      const over = overApproved(job, approvedMsats)
      if (over && job.payment_required === true) {
        // Not paid for: its invoice is never shown, and the price goes back to the person.
        set({ cloud: { ...get().cloud, ...idle } })
        return repriced(over)
      }
      // Taken from the balance already, by a HOSAKA that does not read max_cost_msats: the key is paid for, so it is
      // fetched, and said.
      if (over) useToast.getState().show({ label: 'HOSAKA CHARGED MORE', meta: over.message, mark: 'hosaka' })
      if (typeof job.new_balance_msats === 'number') get().noteBalance(job.new_balance_msats, owner)
      if (!job.poll_token) { set({ cloud: { ...get().cloud, ...idle } }); sayUnfinished('KEY', null, 'Buy it again: you are not charged twice.', owner); return { ok: false, error: 'HOSAKA took the job but gave no way to follow it.' } }
      const paying = job.payment_required === true && job.deposit !== undefined
      if (job.payment_required === true && !paying) {
        set({ cloud: { ...get().cloud, ...idle } })
        sayUnfinished('KEY', 'HOSAKA sent no invoice.', NOTHING_CHARGED, owner)
        return { ok: false, error: `HOSAKA wants ${Math.ceil((job.amount_due_msats ?? job.cost_msats) / 1000)} sats more than your balance holds and issued no invoice.` }
      }
      // Not persisted: a reload mid-purchase loses the job, not the money. A
      // paid invoice lands on the balance, and the next attempt for the same
      // cube and height carries the same idempotency key (lib/hosaka.ts), so a
      // provider that honors keys hands back this job instead of selling it twice.
      const record: PendingCloudJob = {
        version: 1, jobId: job.id, pollToken: job.poll_token, action: 'region_key', pubkey: get().identity.pubkey,
        from: wirePosition(at), to: wirePosition(at), plane, prevEventId: get().prevEventId ?? '',
        costMsats: typeof job.cost_msats === 'number' ? job.cost_msats : 0, createdAt: Date.now(),
        stage: paying ? 'awaiting_payment' : 'computing', deposit: paying && job.deposit ? invoiceOf(job.deposit) : null,
        estSeconds: regionKeyQuote(height, get().cloud.provider)?.seconds ?? undefined, apiUrl: client.apiUrl,
        approvedMsats,
      }
      set({ cloud: { ...get().cloud, job: record, message: null } })
      bought = record
      const outcome = await driveCloudJob(client, record, {
        onRecord: (r) => { bought = r; if (id === requestId) set({ cloud: { ...get().cloud, job: r } }) },
        onDepositPoll: (d) => { if (id === requestId) set({ cloud: { ...get().cloud, checking: false, lastCheck: { at: Date.now(), status: d.status } } }) },
        onDepositPollError: () => { if (id === requestId) set({ cloud: { ...get().cloud, checking: false } }) },
        onStage: (stage, d) => {
          if (id !== requestId) return
          const c = get().cloud
          set({ cloud: { ...c, status: stage, invoice: d.invoice === undefined ? c.invoice : d.invoice, invoiceOpen: stage === 'awaiting_payment' ? (d.invoice ? true : c.invoiceOpen) : false, progress: d.progress === undefined ? c.progress : d.progress, message: d.message === undefined ? c.message : d.message } })
        },
      }, abort.signal, waker)
      if (id !== requestId) return { ok: false, error: 'Superseded by another cloud job.' }
      const done = outcome.job
      if (typeof done.new_balance_msats === 'number') get().noteBalance(done.new_balance_msats, owner)
      set({ cloud: { ...get().cloud, ...idle } })
      const useless = (why: string | null, money: string): void => sayUnfinished('KEY', why, money, owner)
      if (done.status !== 'completed' || !done.result) {
        useless(null, done.status === 'failed' ? SATS_BACK : PAID_JOB)
        return { ok: false, error: done.error ? `HOSAKA could not compute it: ${done.error}` : 'HOSAKA could not compute it.' }
      }
      recordJobExperience(outcome.record, height)
      const r = done.result as HosakaRegionKeyResult
      if (!r.secret_key || !r.lookup_id) { useless('HOSAKA returned no key.', PAID_JOB); return { ok: false, error: 'HOSAKA returned no key.' } }
      // Checked before anything uses it: a wrong key seals a bag nobody can
      // find (lib/regionKeyCheck.ts). Refused, never held; set aside, since it
      // was paid for and a refusal could be wrong. What was paid stays as any
      // other finished job's.
      const wrong = await checkBoughtKey(r, { at, height, lookupId: expect?.lookupId })
      if (wrong) {
        const h = BigInt(height)
        const aside = setAsideRefused({
          lookupId: String(r.lookup_id), keyHex: String(r.secret_key), height, plane, why: wrong, jobId: done.id,
          base: { x: ((at.x >> h) << h).toString(), y: ((at.y >> h) << h).toString(), z: ((at.z >> h) << h).toString() },
          at: Math.floor(Date.now() / 1000),
        })
        useless('HOSAKA sent a key that does not fit.', PAID_JOB)
        return { ok: false, error: wrongKeyMessage(wrong, aside) }
      }
      // The job, so its answer can be read again later without signing (useSecrets HeldKey jobId).
      // With the HOSAKA it came from: a poll token is only ever sent back there (review of #637).
      return { ok: true, result: r, job: { id: done.id, pollToken: outcome.record.pollToken, apiUrl: client.apiUrl } }
    } catch (err) {
      if (abort.signal.aborted) { set({ cloud: { ...get().cloud, ...idle } }); return { ok: false, error: 'Canceled.' } }
      // Above the approved price, by HOSAKA's word or its invoice's: nothing more was paid, and the price goes back to
      // the person. What an invoice of this job brought in already is on the balance.
      const over = priceRefusalOf(err, approvedMsats)
      if (over) {
        if (id === requestId) set({ cloud: { ...get().cloud, ...idle } })
        return repriced(over)
      }
      if (id === requestId) {
        set({ cloud: { ...get().cloud, ...idle } })
        sayUnfinished('KEY', err, bought === null ? moneyAfterSubmit(err) : moneyAfter(err, bought, false), owner)
      }
      return { ok: false, error: describeCloudError(err) }
    } finally {
      if (cloudAbort === abort) { cloudAbort = null; cloudWaker = null }
    }
  },

  rideViaHosaka: async (ask) => {
    // Before anything is paid for: a deploy requiring newer chain rules
    // refuses the ride below (whyNoMove), as for a commit. No wait when the
    // answer is in hand.
    const versionLook = lookBeforeMove()
    if (versionLook instanceof Promise) await versionLook
    if (ask.cancelled?.()) return false
    const { cloud, cloudPrefs, plan, proof, prevEventId, identity } = get()
    const refuse = (message: string): false => {
      set({ cloud: { ...get().cloud, rideError: message } })
      return false
    }
    if (cloudPrefs.mode === 'off') return refuse('Cloud compute is off in the Cloud compute panel.')
    // Before anything is paid for: a proof this browser cannot check is never signed.
    const rideIssue = rideCapabilityIssue()
    if (rideIssue) return refuse(rideIssue)
    // One cloud flow and one computing move at a time: the invoice modal and
    // the persisted job are single, and the head is held by one move.
    if (plan !== null || proof.status === 'computing' || (cloud.status !== 'idle' && cloud.status !== 'error')) {
      return refuse('Finish or cancel the move in progress first.')
    }
    // A kept job is paid work; a new record would overwrite it.
    if (refusesOverKeptJob()) return refuse(KEPT_JOB_MESSAGE)
    if (ask.previousId !== prevEventId) return refuse('Your chain moved since this ride was planned. Ride again from here.')
    if (whyNoMove(get().actions())) return refuse(whyNoMove(get().actions())!)

    // A ride cancelled a moment ago whose order is still out may turn out paid: a second one is not bought over it.
    if (rideOrderOut(identity.pubkey, ask.previousId)) return refuse('HOSAKA is still answering for the ride before. Try again in a moment.')

    const client = cloudClient(cloudPrefs.apiUrl)
    stopCloud()
    const id = ++requestId
    const from = wirePosition(get().position)
    const dest = coordToXyz(hexToCoord(ask.toCoordHex))
    // Now, while that move is in hand: the answer may come after another tab moved.
    const placed = placeOf(ask.previousId)
    const recordOf = (job: HosakaJob, pollToken: string): PendingCloudJob => {
      const paying = job.payment_required === true && job.deposit !== undefined
      return {
        version: 1,
        jobId: job.id,
        pollToken,
        action: 'ride',
        pubkey: identity.pubkey,
        from,
        to: wirePosition({ x: dest.x, y: dest.y, z: dest.z }),
        plane: dest.plane,
        prevEventId: ask.previousId,
        costMsats: typeof job.cost_msats === 'number' ? job.cost_msats : 0,
        createdAt: Date.now(),
        stage: paying ? 'awaiting_payment' : 'computing',
        deposit: paying && job.deposit ? invoiceOf(job.deposit) : null,
        approvedMsats: ask.approvedMsats,
        ...(ask.estSeconds !== null ? { estSeconds: ask.estSeconds } : {}),
        ...placed,
        ride: { fromHeight: ask.fromHeight, toHeight: ask.toHeight, toCoordHex: ask.toCoordHex, ...(ask.asOf !== undefined ? { asOf: ask.asOf } : {}) },
        apiUrl: client.apiUrl,
      }
    }
    // The head is held from here until the hyperjump is signed or the ride
    // ends: a computing move blocks every commit, BOARD and local ride, and
    // the relays' copies of this chain fold only when it ends (foldDeferred).
    set({
      pendingTarget: null,
      proof: { ...IDLE_PROOF, status: 'computing', source: 'cloud', message: 'HOSAKA is computing your ride.' },
      cloud: {
        ...get().cloud,
        status: 'quoting',
        quote: null,
        invoice: null,
        invoiceOpen: false,
        job: null,
        progress: null,
        rideError: null,
        message: currentSigner.kind === 'local' ? 'Submitting the ride to HOSAKA.' : 'Waiting for your signer to approve the HOSAKA request.',
        startedAt: Date.now(),
      },
    })
    /** The order sent, and HOSAKA's answer; null when the ride was let go before it. */
    const order = async (): Promise<HosakaJob | null> => {
      const abort = new AbortController()
      cloudAbort = abort
      let answered = (): void => {}
      const settled = new Promise<void>((resolve) => { answered = resolve })
      let job: HosakaJob
      try {
        // Keyed by the ride itself (lib/hosaka.ts rideBody): a lost answer is
        // asked again with the same key, and so is a second tap on the same
        // ride from the same head, so HOSAKA hands back the job it already
        // made instead of charging twice.
        job = await client.submitRide(ask.previousId, ask.fromHeight, ask.toHeight, abort.signal, () => {
          // On its way: from here on it may be charged, so CANCEL no longer cuts it off (rideOrders).
          if (rideOrders.get(identity.pubkey)?.abort === abort) return
          if (cloudAbort === abort) cloudAbort = null
          rideOrders.set(identity.pubkey, { previousId: ask.previousId, abort, settled })
        }, () => get().identity.pubkey === identity.pubkey, approvedCap(ask.approvedMsats))
      } catch (err) {
        if (id !== requestId || abort.signal.aborted) return null
        throw err
      } finally {
        if (cloudAbort === abort) cloudAbort = null
        if (rideOrders.get(identity.pubkey)?.abort === abort) rideOrders.delete(identity.pubkey)
        // After what follows here has run: whoever waits on the answer finds the ride kept.
        queueMicrotask(answered)
      }
      if (abort.signal.aborted) return null
      if (id === requestId) return job
      // Cancelled, or another identity signed in, with the order already out. Charged, it is a paid ride like any other,
      // kept for RESUME by the one who paid; the screen hears of it only while that is who is signed in.
      if (job.poll_token && job.payment_required !== true && !loadCloudJob(identity.pubkey)) {
        const record = recordOf(job, job.poll_token)
        saveCloudJob(record)
        if (get().identity.pubkey === identity.pubkey && !cloudBusy(get()) && get().cloud.job === null) set({ cloud: { ...get().cloud, job: record } })
      }
      return null
    }
    let job: HosakaJob | null
    try {
      job = await creditThenOrder(client, await order(), identity.pubkey, id, () => {
        // Another tab moved you meanwhile: started, the ride would be charged for a proof nobody can sign.
        if (get().prevEventId !== ask.previousId) throw new CloudFlowError('head_moved', 'Your chain moved before the ride began, so it was not started. What you paid is on your HOSAKA balance.')
        return order()
      })
    } catch (err) {
      if (id !== requestId) return false
      // Above the price on the button, by HOSAKA's word: nothing was charged, and the button takes its price now.
      const over = priceRefusalOf(err, ask.approvedMsats)
      if (over) { rideFail(repricedRideWords(over), false); ask.onRepriced?.(over.costMsats); return false }
      rideFail(describeCloudError(err), false)
      sayUnfinished('RIDE', err, moneyAfterSubmit(err), identity.pubkey)
      return false
    }
    if (!job || id !== requestId) return false
    const over = overApproved(job, ask.approvedMsats)
    if (over && job.payment_required === true) {
      // Not paid for: its invoice is never shown.
      rideFail(repricedRideWords(over), false)
      ask.onRepriced?.(over.costMsats)
      return false
    }
    // Taken from the balance already, by a HOSAKA that does not read max_cost_msats: the ride is paid for, so it goes on, and that is said.
    if (over) useToast.getState().show({ label: 'HOSAKA CHARGED MORE', meta: over.message, mark: 'hosaka' })
    const balanceNow = job.new_balance_msats ?? job.current_balance_msats
    if (typeof balanceNow === 'number') get().noteBalance(balanceNow, identity.pubkey)
    if (!job.poll_token) {
      rideFail('HOSAKA took the ride but gave no way to follow it. Ride again: the same ride names the same job.', false)
      sayUnfinished('RIDE', null, 'Ride again: you are not charged twice.', identity.pubkey)
      return false
    }
    const paying = job.payment_required === true && job.deposit !== undefined
    if (job.payment_required === true && !paying) {
      rideFail(`HOSAKA wants ${satsOf(job.amount_due_msats ?? job.cost_msats)} sats more than your balance holds and issued no invoice.`, false)
      sayUnfinished('RIDE', 'HOSAKA sent no invoice.', NOTHING_CHARGED, identity.pubkey)
      return false
    }
    const record = recordOf(job, job.poll_token)
    // On disk before the invoice is on screen: a reload after paying, or
    // while HOSAKA computes, picks the same job up (resumeCloudJob).
    saveCloudJob(record)
    set({ cloud: { ...get().cloud, job: record, message: null } })
    return cloudRideRunner ? cloudRideRunner(record, id) : false
  },

  refreshBalance: async () => {
    const { cloud, cloudPrefs, identity } = get()
    if (cloud.balanceChecking) return
    set({ cloud: { ...cloud, balanceChecking: true, balanceError: null } })
    const client = cloudClient(cloudPrefs.apiUrl)
    let known: number | null = null
    try {
      // Payments that never reached the balance first: looked for wherever the person looks at it.
      known = (await claimOpenDeposits(client, identity.pubkey, {
        mayAsk: () => get().identity.pubkey === identity.pubkey,
        list: true,
        unknown: true,
        except: get().cloud.invoice?.depositId ?? null,
        notice: true,
      })).balance
    } catch { /* the balance below says why, or answers */ }
    try {
      // A claim's own answer names the balance: one signature less.
      if (known === null && get().identity.pubkey === identity.pubkey) get().noteBalance((await client.balance()).balance_msats, identity.pubkey)
    } catch (err) {
      // A failure of the identity that asked: not said on another's panel.
      if (get().identity.pubkey === identity.pubkey) set({ cloud: { ...get().cloud, balanceChecking: false, balanceError: describeCloudError(err) } })
    } finally {
      // Another identity's check may be out by now: its button is its own.
      if (get().identity.pubkey === identity.pubkey) set({ cloud: { ...get().cloud, balanceChecking: false } })
    }
  },

  declineCloud: () => {
    if (get().cloud.status !== 'confirm') return
    requestId++
    set({ plan: null, pendingTarget: null, proof: IDLE_PROOF, cloud: { ...get().cloud, status: 'idle', quote: null, message: null, startedAt: null } })
  },

  cancelCloud: () => {
    const { cloud } = get()
    if (cloud.status === 'idle') return
    requestId++
    stopCloud()
    // Unpaid, the job simply expires on the server. Paid or computing, the
    // record is kept: the money is spent and the result can still be claimed.
    // Dismissing an error keeps whatever the failure left behind. A record still
    // being checked (resumeCloudJob) was read from disk, never offered here: its
    // invoice may be paid already, so it is kept whatever its stage says.
    const keep = cloud.job !== null && (cloud.status === 'error' || cloud.status === 'checking' || cloud.job.stage !== 'awaiting_payment')
    // Only the job this flow holds. With none in hand (a quote, or a submit not
    // answered yet) nothing of this flow is on disk, and a record that is, such
    // as the paid job a declined step is bought again over, stays. Another
    // identity's kept job waits on disk for it (review of #589).
    if (!keep && cloud.job) clearCloudJob(cloud.job.pubkey, cloud.job.jobId)
    set({
      pendingTarget: null,
      proof: IDLE_PROOF,
      cloud: {
        ...IDLE_CLOUD,
        limits: cloud.limits,
        provider: cloud.provider,
        balance: cloud.balance,
        last: cloud.last,
        job: keep ? cloud.job : null,
        message: keep
          ? 'Cloud job kept. RESUME finishes it; moving first makes it worthless.'
          : cloud.status === 'awaiting_payment'
            ? 'Cloud job abandoned. If you already paid, the deposit stays claimable on your HOSAKA balance.'
            : null,
      },
    })
  },

  collectCloudKeys: async () => {
    // The signed-in identity's ticket: another identity's waits on disk for it (review of #597).
    const owner = get().identity.pubkey
    const ticket = loadKeysTicket(owner)
    if (!ticket || collectingKeys.has(owner)) return
    collectingKeys.add(owner)
    const done = (): void => clearKeysTicket(owner, ticket.jobId)
    // Said only to the identity whose hop it was; the keys are held on this device either way.
    const say = (toast: Parameters<ReturnType<typeof useToast.getState>['show']>[0]): void => { if (get().identity.pubkey === owner) useToast.getState().show(toast) }
    try {
      // At the HOSAKA the hop was bought from, whichever is set now; a ticket that names none waits for the default HOSAKA.
      const at = providerOf(ticket, get().cloudPrefs.apiUrl)
      if (at === null) return
      const job = await cloudClient(at).waitForJob(ticket.jobId, ticket.pollToken)
      const r = job.result as CloudHopResult | null
      if (job.status === 'completed' && r?.destination_keys && r.destination_keys.length > 0) {
        const n = holdCloudDestinationKeys(r.destination_keys, positionFromWire(ticket.to), ticket.plane)
        done()
        if (n > 0) say({ label: `${n} REGION KEYS FROM HOSAKA`, meta: 'The cubes around your paid hop are open. Anything hidden in them is yours to find.', mark: 'hosaka' })
      } else if (r?.keys_error) {
        // The hop stands and is already signed: only the extra work failed,
        // and HOSAKA credited its surcharge back.
        done()
        const back = Math.round((r.keys_credit_msats ?? 0) / 1000)
        say({
          label: 'CUBES NOT COMPUTED',
          meta: back > 0 ? `Your hop stands. ${back} sats came back to your HOSAKA balance.` : 'Your hop stands. Nothing extra was charged.',
          mark: 'hosaka',
        })
      } else if (job.status === 'completed' || job.status === 'failed') {
        // Nothing is coming on this job.
        done()
      }
    } catch {
      // A dropped socket or a tab put away: the ticket keeps, and the next
      // load picks it up again.
    } finally {
      collectingKeys.delete(owner)
    }
  },

  fetchCloudLimits: async () => {
    if (get().cloudPrefs.mode === 'off') return
    await ensureCloudLimits()
  },

  refreshCloudPrices: (force = false) => (get().cloudPrefs.mode === 'off' ? Promise.resolve() : refreshCloudPrices(force)),

  resumeCloudJob: async (pressed = false) => {
    const { cloudPrefs, identity } = get()
    if (cloudPrefs.mode !== 'off') void ensureCloudLimits()
    const client = cloudClient(cloudPrefs.apiUrl)
    // A kept job waiting on its invoice asks about that one itself; kept by an earlier build, it is not among the
    // deposits yet.
    const job = loadCloudJob(identity.pubkey)
    const jobInvoice = job?.stage === 'awaiting_payment' ? job.deposit : null
    // Under the HOSAKA the job is at, so it is claimed there and nowhere else.
    const jobAt = job ? providerOf(job, cloudPrefs.apiUrl) : null
    if (jobInvoice && !depositDone(jobInvoice.depositId)) saveCloudDeposit({ depositId: jobInvoice.depositId, pubkey: identity.pubkey, amountMsats: jobInvoice.amountMsats, expiresAt: jobInvoice.expiresAt, bolt11: jobInvoice.bolt11, ...(jobAt ? { apiUrl: jobAt } : {}) })
    /** Deposits paid while the tab was away reach the balance. Only this identity's: another's wait on disk for it (review of #597). */
    const claimOwn = async (except: string | null): Promise<void> => {
      try {
        await claimOpenDeposits(client, identity.pubkey, {
          mayAsk: () => get().identity.pubkey === identity.pubkey,
          // One signature at a start from a remote signer, and none for deposits that were only read from the list.
          own: currentSigner.kind === 'local' ? 10 : 1,
          except,
          notice: true,
        })
      } catch { /* unreachable now: they stay for the next time */ }
    }
    await claimOwn(jobInvoice?.depositId ?? get().cloud.invoice?.depositId ?? null)
    // Another identity's job stays on disk for when it is back.
    const kept = loadCloudJob(identity.pubkey)
    if (!kept || kept.pubkey !== identity.pubkey) return
    if (get().proof.status === 'computing') return
    const { status } = get().cloud
    if (status !== 'idle' && status !== 'error') return
    // In hand while the saved chain loads, so every flow that would start a
    // paid job and write over this record refuses (liveKeptJob, cloud.job).
    set({ cloud: { ...get().cloud, status: 'checking', job: kept, message: null, rideError: null } })
    // The head check needs the whole saved chain. At mount the chain in hand
    // may be the old stretch localStorage kept before the chain outgrew it,
    // whose head is not the one a paid job was bound to (hydrateChain).
    const whole = await wholeChainInHand(identity.pubkey)
    const c = get().cloud
    // CANCEL during the wait, or a switch's own resume, took the cloud flow over.
    if (c.status !== 'checking' || c.job?.jobId !== kept.jobId) return
    /** Out of the check: the record stays in hand as kept, or goes, with the words why. */
    const settle = (job: PendingCloudJob | null, message: string | null): void => {
      set({ cloud: { ...get().cloud, status: 'idle', job, message } })
    }
    /** RESUME pressed over the scene, where the panel's words are not seen: the card says why it went no further. */
    const say = (why: string, money: string): void => {
      if (pressed) sayUnfinished(kept.action === 'ride' ? 'RIDE' : 'MOVE', why, money, identity.pubkey)
    }
    // Switched meanwhile: the record waits on disk for that identity.
    if (get().identity.pubkey !== identity.pubkey) { settle(null, null); return }
    let record = loadCloudJob(identity.pubkey)
    if (!record || record.jobId !== kept.jobId) { settle(record, null); return }
    if (get().proof.status === 'computing') { settle(record, null); return }
    if (record.prevEventId !== get().prevEventId) {
      if (askingRelays(identity.pubkey)) {
        settle(record, ASKING_RELAYS_MESSAGE)
        say('It could not be signed yet.', moneyAfter(null, record, record.stage !== 'awaiting_payment'))
        return
      }
      if (!whole) {
        // Nothing proves the head moved: a paid record is never dropped on that.
        const why = onlyOlderSaveUnread(identity.pubkey) ? 'an older save of your chain could not be read' : 'your saved chain did not load'
        settle(record, `A pending cloud job was kept: ${why}, so its head could not be checked. RESUME or reload to try again.`)
        say('It could not be checked yet.', moneyAfter(null, record, record.stage !== 'awaiting_payment'))
        return
      }
      // Signed already, and only its record was left: it goes without a word.
      if (record.stage !== 'awaiting_payment' && resultSigned(record)) {
        clearCloudJob(record.pubkey, record.jobId)
        settle(null, null)
        return
      }
      if (record.stage !== 'awaiting_payment' && !paidHeadGone(identity.pubkey, record.prevEventId)) {
        settle(record, lostRefusal(identity.pubkey) ?? HEAD_UNCONFIRMED_MESSAGE)
        say('It could not be checked yet.', PAID_KEPT)
        return
      }
      clearCloudJob(record.pubkey, record.jobId)
      settle(null, 'A pending cloud job was dropped: the chain head moved since it was created.')
      say(HEAD_MOVED, moneyAfter(null, record, false))
      if (jobInvoice) await claimOwn(null)
      return
    }
    // Bought before records named their HOSAKA, with another HOSAKA set now: asked about nowhere until the default is set again.
    const recordAt = providerOf(record, get().cloudPrefs.apiUrl)
    if (recordAt === null) {
      settle(record, KEPT_FOR_DEFAULT_MESSAGE)
      say('It was bought from the default HOSAKA.', moneyAfter(null, record, record.stage !== 'awaiting_payment'))
      return
    }
    if (record.stage === 'awaiting_payment' && record.deposit && record.deposit.expiresAt * 1000 < Date.now()) {
      // Its invoice may have been paid all the same: HOSAKA is asked before the job goes.
      let dep: HosakaDeposit
      try {
        // At the HOSAKA the job is at, whichever is set now.
        dep = await cloudClient(recordAt).claimDeposit(record.deposit.depositId, undefined, () => get().identity.pubkey === identity.pubkey)
      } catch {
        if (get().cloud.status === 'checking' && get().cloud.job?.jobId === kept.jobId) {
          settle(get().identity.pubkey === identity.pubkey ? record : null, 'A pending cloud job was kept: HOSAKA could not be asked about its invoice. RESUME tries again.')
          say('HOSAKA could not be reached.', moneyAfter(null, record, false))
        }
        return
      }
      endCloudDeposit(record.pubkey, dep)
      if (typeof dep.balance_msats === 'number') get().noteBalance(dep.balance_msats, record.pubkey)
      if (dep.status === 'settled') { record = { ...record, stage: 'paid' }; saveCloudJob(record) }
      else if (dep.status === 'expired') clearCloudJob(record.pubkey, record.jobId)
      if (get().cloud.status !== 'checking' || get().cloud.job?.jobId !== kept.jobId) return
      if (get().identity.pubkey !== identity.pubkey) { settle(null, null); return }
      if (dep.status === 'expired') { settle(null, 'A pending cloud job was dropped: its invoice expired.'); say('The invoice ran out.', NOTHING_CHARGED); return }
      // Over by this device's clock only: HOSAKA still waits for the payment, so the job waits too.
      if (dep.status !== 'settled') { settle(record, 'A pending cloud job was kept: HOSAKA has seen no payment yet. RESUME asks again.'); say('HOSAKA has seen no payment yet.', PAYMENT_SAFE); return }
    }
    // A ride kept from before this browser's check existed: following it would
    // pay an open invoice or start the job from the balance for a proof that
    // can never be checked here. Kept, never dropped: it is paid work.
    if (record.action === 'ride' && rideCapabilityIssue() !== null) {
      settle(record, `A HOSAKA ride is kept but cannot be finished here. ${rideCapabilityIssue()}`)
      return
    }
    const id = ++requestId
    if (record.action === 'ride') {
      // A ride bought before a reload: the head is held again at once, and
      // the same job is followed to its end by its id and poll token.
      set({
        pendingTarget: null,
        proof: { ...IDLE_PROOF, status: 'computing', source: 'cloud', message: 'HOSAKA is computing your ride.' },
        cloud: {
          ...get().cloud,
          status: record.stage,
          quote: null,
          // Shown once driveCloudJob has read it (lib/cloud.ts checkCloudInvoice), never straight from disk.
          invoice: null,
          invoiceOpen: record.stage === 'awaiting_payment',
          job: record,
          progress: null,
          message: null,
          rideError: null,
          startedAt: record.createdAt,
        },
      })
      if (cloudRideRunner) await cloudRideRunner(record, id)
      return
    }
    set({
      pendingTarget: positionFromWire(record.to),
      // The job's plane, with its destination: a plane-change job resumed
      // after a reload must sign C in the plane it was bought for.
      plane: record.plane,
      pendingPlane: record.plane,
      proof: { ...IDLE_PROOF, status: 'computing', mode: moveAction(record.action), source: 'cloud' },
      cloud: {
        ...get().cloud,
        status: record.stage,
        quote: null,
        // Shown once driveCloudJob has read it (lib/cloud.ts checkCloudInvoice), never straight from disk.
        invoice: null,
        invoiceOpen: record.stage === 'awaiting_payment',
        job: record,
        progress: null,
        message: null,
        startedAt: record.createdAt,
      },
    })
    await runCloud(record, id)
  },

  discardCloudJob: () => {
    const { cloud, proof } = get()
    if (cloud.status !== 'idle' && cloud.status !== 'error') return
    clearCloudJob(cloud.job?.pubkey ?? get().identity.pubkey, cloud.job?.jobId)
    set({
      cloud: { ...cloud, status: 'idle', job: null, message: null, quote: null, invoice: null, invoiceOpen: false },
      ...(proof.status === 'infeasible' ? { proof: IDLE_PROOF } : {}),
    })
  },

  dismissCredited: () => { set({ cloud: { ...get().cloud, credited: null } }) },

  wakeSigner: () => wakeSigner(),

  checkCloudPayment: () => {
    if (get().cloud.status !== 'awaiting_payment') return
    set({ cloud: { ...get().cloud, checking: true } })
    cloudWaker?.wake()
  },

  setCloudMode: (mode) => { get().setCloudPrefs({ mode }) },

  setCloudPrefs: (patch) => {
    const prev = get().cloudPrefs
    const next: CloudPrefs = { ...prev, ...patch }
    if (!Number.isFinite(next.autoMaxSats) || next.autoMaxSats < 0) next.autoMaxSats = prev.autoMaxSats
    next.autoMaxSats = Math.floor(next.autoMaxSats)
    next.apiUrl = next.apiUrl.trim().replace(/\/+$/, '')
    saveCloudPrefs(next)
    const urlChanged = next.apiUrl !== prev.apiUrl
    if (urlChanged) limitsInFlight = null
    set({ cloudPrefs: next, ...(urlChanged ? { cloud: { ...get().cloud, limits: null, provider: null } } : {}) })
    if (next.mode !== 'off' && get().cloud.limits === null) void ensureCloudLimits()
  },

  setInvoiceOpen: (open) => set({ cloud: { ...get().cloud, invoiceOpen: open } }),

  setPublishStatus: (id, status, reason) => {
    const { published, events, chain } = get()
    if (!(id in published)) return
    // Never back from 'ok', as setPublishStatuses: a relay's echo or another send may have marked it first, and the backlog (lib/unsent.ts) counts on an 'ok' staying so.
    if (published[id] === 'ok' && status !== 'ok') return
    const next = withStatus(published, id, status)
    set({ published: next, publishError: status === 'failed' ? reason ?? 'relay refused' : null })
    if (status === 'ok') saveChain(events, next, chain)
  },

  setPublishStatuses: (updates) => {
    const { published } = get()
    // Never back from 'ok' (a relay's own echo may have marked it first), and only ids still in the chain.
    const known = updates.filter(([id, status]) => id in published && !(published[id] === 'ok' && status !== 'ok'))
    if (known.length === 0) return
    const next = withStatuses(published, known)
    // A send or a take clears an earlier failure's words, as one status at a time did.
    set({ published: next, ...(known.some(([, status]) => status !== 'failed') ? { publishError: null } : {}) })
    // Saved at once, as one status was: a commit that later loses must know these went out (lib/chainStore.ts run).
    if (known.some(([, status]) => status === 'ok')) saveChain(get().events, next, get().chain)
  },

  screenAxes: null,

  setScreenAxes: (a) => {
    const cur = get().screenAxes
    // All three compared. Comparing only right and up let a stale `out` survive
    // any orbit that left those two unchanged, so R and F kept pushing along
    // whichever axis they had been bound to when the camera last passed here.
    const same = (x: AxisDirection, y: AxisDirection): boolean =>
      x.axis === y.axis && x.dir === y.dir
    if (cur && same(cur.right, a.right) && same(cur.up, a.up) && same(cur.out, a.out)) return
    set({ screenAxes: a })
  },

  axes: () => viewAxes(get().view),

  coordHex: () => {
    const { events, position, plane } = get()
    // Where the chain puts you, which is not always the last event's own C:
    // after an action this client does not recognize, or inside a game, it
    // is the position carried or held (events.ts buildChain).
    // And where a proof the relay's rules reject stops it, the last action
    // that counts, as buildChain freezes a structural break's (standingOf),
    // so the panel, LINK and an agent's brief name where you stand.
    const actions = parsedChain(events)
    const head = relayFreezeOf(actions)?.at ?? chainHead(actions)
    // Provisional identity: no head event yet, so read the spawn coordinate.
    return head ? head.coordHex : positionHex(position, plane)
  },

  sector: () => {
    const { position } = get()
    return sectorTag(xyzToSectorId(position.x, position.y, position.z))
  },

  actions: () => parsedChain(get().events),

  // A driven view drives while spectating too: the two stand together only in
  // BUILD mode (beginSpectate `keepView`), where the pad moves the build
  // cursor near the avatar being watched. Never your head: that is atHead.
  canDrive: () => get().atHead() || (get().focus?.drive === true && get().exploreIndex === null),
  atHead: () =>
    get().exploreIndex === null &&
    get().spectate === null &&
    get().focus === null &&
    get().transit === null,

  focusChain: () => {
    const { spectate } = get()
    return spectate ? spectate.actions : parsedChain(get().events)
  },

  focusStand: (index) => {
    const chain = get().focusChain()
    if (!(index >= 0 && index < chain.length)) return null
    const freeze = get().spectate === null ? relayFreezeOf(chain) : spectateFreeze(chain)
    return (freeze && index >= freeze.index ? freeze.at : chain[index]) ?? null
  },

  focusPubkey: () => get().spectate?.pubkey ?? get().identity.pubkey,

  readoutPair: () => {
    const { exploreIndex, position, cursor, anchor, focus, spectate, transit } = get()
    const freeView = focus?.drive === true && exploreIndex === null && spectate === null && transit === null
    if (freeView || get().atHead()) return [position, cursor]
    const chain = get().focusChain()
    const i = exploreIndex ?? chain.length - 1
    const here = chain[i]?.position ?? anchor
    const before = chain[i - 1]?.position ?? here
    return [before, here]
  },

  /**
   * Which position the camera tracks: the cursor when it is away from the
   * avatar, the avatar's position otherwise. Centering on the cursor means
   * zooming keeps the cursor stable on screen, which is what you want when
   * inspecting terrain at a target.
   */
  viewCenter: () => {
    const { position, cursor } = get()
    return samePosition(position, cursor) ? position : cursor
  },

  /**
   * Cursor's render-space position relative to the avatar's aligned cell.
   * Negating this gives the world-group translation that puts the cursor at
   * screen centre, so zooming tracks the cursor instead of the avatar.
   */
  cursorOffset: (): [number, number, number] => {
    const { anchor, cursor, scaleExp, view, focus, anchorPlane } = get()
    const focusAxes = viewAxes(view)
    // A fitted view frames the thing as a plain look does while the cursor is on it (CyberFocus.fit).
    const fitted = focus !== null && focus.drive === true && (focus.fit === true || focus.item === true) && focus.named !== undefined &&
      samePosition(cursor, focus.named.position) && (focus.named.plane === null || anchorPlane === focus.named.plane)
    // A focus is a continuous point (a stop, Earth's centre), and everything
    // drawn at it uses pointCentre. Framing [0,0,0], the aligned CORNER of
    // its cell, put the viewed block up-and-right of screen centre by the
    // sub-cell fraction (always positive, so always the same corner). Frame
    // the point itself, with the same continuous math it is drawn with.
    // A driven focus (the free view) frames its cursor like your head does,
    // so the camera follows the pad; a plain focus frames the viewed point.
    if (focus !== null && (!focus.drive || fitted)) {
      const at = fitted ? cursor : anchor
      const focusOrigin = alignedOrigin(anchor, scaleExp)
      // A hidden item is drawn at its true place at every zoom, so that is
      // what is framed; on the stop markers' policy below, the camera framed
      // the item's cell centre at and below 2^33 while the item sat up to half
      // a cell away, wandering on screen as you zoomed (arkinox, 2026-10-01).
      if (focus.item) return itemCentre(at, focusOrigin, scaleExp, focusAxes)
      // Same policy as markerCentre: at occupancy zooms the marker snaps to
      // its cell, whose cube centre is the aligned origin itself.
      if (scaleExp <= OCCUPANCY_SCALE_MAX) return fitted ? cellCentre(at, focusOrigin, scaleExp, focusAxes) : [0, 0, 0]
      return [focusAxes.right, focusAxes.up, focusAxes.out].map(
        (a) => (cellDelta(at[a.axis], focusOrigin[a.axis], scaleExp) - 0.5) * a.dir,
      ) as [number, number, number]
    }
    const axes = viewAxes(view)
    // With no cursor to drive (spectating, history, a plain focus) the camera
    // sits on the anchor: its cell centre, [0, 0, 0], below the continuous
    // range, and its true position inside that cell in it, where the avatar
    // is drawn (anchorCentre).
    if (!get().canDrive()) return anchorCentre(anchor, scaleExp, axes)
    // placeCentre, the same placement the cursor cube, the avatar and the
    // path trail draw with: cell CENTRES below CONTINUOUS_SCALE_MIN, the true
    // point from there up. This used to mix cellOffset on two axes with
    // cellDelta on the third, so the point field's focus, the camera target
    // and the cursor cube could sit up to half a cell apart above scaleExp 0:
    // the terrain magnified around a spot the cursor was not quite on.
    return placeCentre(cursor, alignedOrigin(anchor, scaleExp), scaleExp, axes)
  },
  }
})

// The saved chain loaded at boot is drawn already; its signatures are
// checked now, off the main thread.
startSignatureCheck(pubkeyHex, saved?.unchecked ?? [])

// An older build open in another tab keeps one deposit at a time: each is given its own place as it is written.
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') window.addEventListener('storage', (e: StorageEvent) => carryDepositsOver(e.key))

// DEV is also true under vitest, which runs in node, and importing this module
// for alignedOrigin must not blow up on a missing window. Same reason the
// localStorage calls above are wrapped.
// A paid record kept while you stand somewhere else is looked at again when the chain, or what the relays have of it, changed.
useCyberspace.subscribe((s, prev) => {
  const job = s.cloud.job
  if (job === null || job.stage === 'awaiting_payment' || job.prevEventId === s.prevEventId || cloudBusy(s)) return
  if (paidLook !== null || (s.events === prev.events && s.published === prev.published && s.cloud.job === prev.cloud.job && s.cloud.status === prev.cloud.status)) return
  // Several changes come together (a fold, its marks): looked at once.
  paidLook = setTimeout(() => { paidLook = null; lookAtPaid(useCyberspace.getState().identity.pubkey) }, 500)
})

// A proof that ends any way but signing (cancelled, refused, failed) folds
// what arrived while it computed; signing folds it itself (finishProof).
useCyberspace.subscribe((s, prev) => {
  if (prev.proof.status === 'computing' && s.proof.status !== 'computing') foldDeferred()
})

// Nothing in the old hop format is ever published (retireStaleFormat): what
// a reload, another tab's save or a fold brings in is inspected as it lands,
// before a new action can be signed on top of it, and once for the chain
// this page loaded with.
useCyberspace.subscribe((s, prev) => {
  if (s.events !== prev.events || s.published !== prev.published) retireStaleFormat()
})
retireStaleFormat()

/**
 * The chain's diet (lib/slimEvent.ts; owner, 2026-11-30: "the tab literally
 * crashed trying to walk ... I think my 20k event chain is too heavy"). Every
 * action of the chain in hand that this page has checked and a relay holds,
 * all but the newest FULL_TAIL, is kept slim: in the tab, and then in its rows
 * (lib/chainStore.ts slimRows), so the next load reads the compact form. A
 * slim action is never sent (only an action a relay has is slimmed) and never
 * checked again from its bytes; it reads to every chain rule as it did whole.
 *
 * | When | What |
 * |---|---|
 * | the chain or its publish marks changed, and DIET_IDLE_MS passed | the actions now due are counted |
 * | the first time for an identity on this page, any are due | they are all slimmed: a load of a whole chain, or a catch-up |
 * | later, DIET_BATCH or more are due | they are slimmed, a few hundred steps at a time |
 * | the load is still reading or checking, a fold is waiting, or a choice is pending | it waits and asks again |
 */
const FULL_TAIL = 64
const DIET_BATCH = 256
const DIET_IDLE_MS = 2_000
/** The most actions one audit asks the canonical relay about (lib/canonicalHeld.ts auditCanonical). */
const AUDIT_MAX = 5_000
/** With compaction off, how many compact actions one pass puts back whole, and how often (dietOnce). */
const UNCOMPACT_BATCH = 500
const UNCOMPACT_EVERY_MS = 60_000
let unCompactAt = 0
/** The next pass of the rewrite while compaction is off (unCompactSoon). */
let unCompactTimer: ReturnType<typeof setTimeout> | null = null
let unCompactWakeups = false

/**
 * With compaction off, put compact actions back whole, a stretch at a time
 * (repairCompact), and plan the next pass for the earliest moment one is due:
 * the pass's own pace, or the first backoff of what the relays lacked, even
 * when nothing is due now. Waits while the tab is hidden or offline, and goes
 * on when it is shown or back online.
 */
function unCompactSoon(pubkey: string): void {
  if (unCompactTimer !== null) { clearTimeout(unCompactTimer); unCompactTimer = null }
  if (!unCompactWakeups && typeof window !== 'undefined' && typeof document !== 'undefined') {
    unCompactWakeups = true
    window.addEventListener('online', () => dietSoon())
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') dietSoon() })
  }
  const away = (typeof document !== 'undefined' && document.visibilityState === 'hidden') || (typeof navigator !== 'undefined' && navigator.onLine === false)
  if (away) return
  const now = Date.now()
  const compact = compactOf(useCyberspace.getState().events)
  if (compact.length === 0) return
  if (now >= unCompactAt) {
    const due = compact.filter((e) => !((unfound.get(e.id)?.at ?? 0) > now)).slice(0, UNCOMPACT_BATCH).map((e) => e.id)
    if (due.length > 0) {
      unCompactAt = now + UNCOMPACT_EVERY_MS
      void repairCompact(pubkey, due)
    }
  }
  // The earliest moment anything is due again: this pace, or a backoff ending.
  let soonest = Infinity
  for (const e of compact) { const at = unfound.get(e.id)?.at ?? now; if (at < soonest) soonest = at }
  const next = Math.max(unCompactAt, soonest)
  unCompactTimer = setTimeout(() => { unCompactTimer = null; dietSoon() }, Math.max(1_000, next - now))
}

/**
 * The compact actions of `events`, in order. Kept between passes: a chain that
 * only grew is looked at from where the last pass stopped, not every action
 * again every couple of seconds of a walk (owner's frame drops, 2026-12-03).
 * A changed action is a new object, so a chain that is not the last one plus
 * new actions at the end is looked at whole.
 */
let compactKept: { events: readonly NostrEvent[]; compact: NostrEvent[] } | null = null
function compactOf(events: readonly NostrEvent[]): NostrEvent[] {
  const k = compactKept
  if (k && k.events === events) return k.compact
  let grown = !!k && events.length >= k.events.length
  for (let i = 0; grown && i < k!.events.length; i++) if (events[i] !== k!.events[i]) grown = false
  const compact = grown ? k!.compact.slice() : []
  for (let i = grown ? k!.events.length : 0; i < events.length; i++) if (isSlim(events[i])) compact.push(events[i])
  compactKept = { events, compact }
  return compact
}

/** Compact actions the relays did not have when asked for whole, and when each is asked again (repairCompact). */
const unfound = new Map<string, { at: number; wait: number }>()
const UNFOUND_FIRST_MS = 5 * 60_000
const UNFOUND_MAX_MS = 6 * 60 * 60_000
let dietTimer: ReturnType<typeof setTimeout> | null = null
const dieted = new Set<string>()

/** From this many actions, the browser is asked to keep this site's storage (askToKeepStorage). */
const PERSIST_FROM = 1_000
let persistAsked = false

/**
 * Ask the browser not to clear this site's storage on its own when the disk
 * runs low (navigator.storage.persist): a long chain is then not lost to an
 * eviction (owner, 2026-11-30: "SAVED CHAIN CLEARED"). Once per page, only
 * for a chain this long; the answer is the browser's, and either way nothing
 * changes here. Chromium answers on its own, by how the site is used.
 */
function askToKeepStorage(): void {
  if (persistAsked) return
  persistAsked = true
  // Firefox asks the person with a prompt; Chromium and Safari answer on their own. No prompt for this.
  if (typeof navigator !== 'undefined' && /Firefox\//.test(navigator.userAgent ?? '')) return
  try {
    const storage = typeof navigator === 'undefined' ? undefined : navigator.storage
    if (!storage?.persist || !storage.persisted) return
    void storage.persisted().then((kept) => (kept ? true : storage.persist())).then((kept) => {
      if (!kept) console.warn('[chain] the browser did not promise to keep this site\'s storage: it may clear it when the disk runs low')
    }).catch(() => { /* not offered here */ })
  } catch { /* not offered here */ }
}

function dietSoon(): void {
  if (dietTimer === null) dietTimer = setTimeout(runDiet, DIET_IDLE_MS)
}

let dieting: Promise<void> | null = null

function runDiet(): Promise<void> {
  dietTimer = null
  if (dieting) { dietSoon(); return dieting }
  dieting = dietOnce().finally(() => { dieting = null })
  return dieting
}

/** Whether the diet may not touch `pubkey`'s chain now: a load, a check, a fold or a choice under way. */
function dietWaits(pubkey: string, s: CyberspaceState): boolean {
  return hydration?.pubkey === pubkey || sigCheck?.pubkey === pubkey || !!s.chainConflict || s.held || takingBack(pubkey) || chainHeld(pubkey) || askingRelays(pubkey) || rowsDown.has(pubkey)
}

async function dietOnce(): Promise<void> {
  let s = useCyberspace.getState()
  const pubkey = s.identity.pubkey
  // Only a chain kept in rows: the old stores (WebKit) hold every action whole and check them all again on a load.
  if (!rowsWanted() || !inRows(pubkey) || s.events[0]?.pubkey !== pubkey) return
  if (s.events.length >= PERSIST_FROM) askToKeepStorage()
  if (dietWaits(pubkey, s)) { dietSoon(); return }
  if (!await compactionAllowed()) {
    // Off: compact actions in the chain (an earlier test of it) go back whole from the relays,
    // a stretch at a time, so a later revert finds nothing it cannot read (review of #1033, F-c).
    // What the relays lacked last time waits its turn (unfound), so it never blocks the rest; and it comes round
    // again by itself, not only when the chain changes.
    unCompactSoon(pubkey)
    return
  }
  s = useCyberspace.getState()
  if (s.identity.pubkey !== pubkey || s.events[0]?.pubkey !== pubkey) return
  if (dietWaits(pubkey, s)) { dietSoon(); return }
  // What is settled already (compact, or never long), a slice at a time with
  // the thread given back between: after a load none of the chain is known
  // settled yet, and the first pass below read all of it in one task, inside
  // the first seconds of a walk (2026-12-14). Every pass after starts where
  // the settled actions end (slimEvent.ts settledLead).
  {
    const pause = frameBudget(8, () => yieldTask('diet'))
    const at = s.events
    for (let i = settledLead(at), end = at.length - FULL_TAIL, n = 0; i < end; i++) {
      settleIfShort(at[i])
      if (++n % 500 === 0) {
        await pause()
        if (useCyberspace.getState().events !== at) { dietSoon(); return }
      }
    }
    s = useCyberspace.getState()
    if (s.events !== at || s.identity.pubkey !== pubkey || dietWaits(pubkey, s)) { dietSoon(); return }
  }
  // Due: a relay took it, nothing here may still send it, this page checked
  // it, and the canonical relay is known to hold it (lib/canonicalHeld.ts).
  const status = statusReader(s.published)
  const sent = (id: string): boolean => status(id) === 'ok' && !wantedWhole(id)
  const checked = (e: NostrEvent): boolean => verifiedSigs.has(sigKey(e))
  const { events, ids } = slimmedChain(s.events, (id) => sent(id) && canonicalHolds(id), checked, FULL_TAIL)
  // Due but for the canonical relay's word: asked by COUNT, and the diet comes back for what it holds.
  const unproven: string[] = []
  // From the first action not settled (slimEvent.ts settledLead), not from the spawn at every pass.
  for (let i = settledLead(s.events); i < s.events.length - FULL_TAIL && unproven.length < AUDIT_MAX; i++) {
    const e = s.events[i]
    if (!slimSettled(e) && sent(e.id) && !canonicalHolds(e.id) && checked(e) && slimOf(e) !== e) unproven.push(e.id)
  }
  if (unproven.length >= (dieted.has(pubkey) ? DIET_BATCH : 1)) void auditCanonical(pubkey, unproven).then((n) => { if (n > 0) dietSoon() })
  if (ids.length === 0 || (ids.length < DIET_BATCH && dieted.has(pubkey))) return
  dieted.add(pubkey)
  // The chain's parse, as it was, with the openings it no longer holds let go:
  // the rules read every slim action as they read it whole (slimEvent.ts).
  // Only the actions this pass slimmed (`ids`): one already slim was parsed, and is covered, as it is. Asking isSlim of
  // every action instead hashed the whole chain on each pass that slimmed anything, about 31,000 hashes for the
  // owner's chain: the 1,023 ms diet task at load in his diag of 2026-12-04 (a session's newest moves still whole).
  const fresh = new Set(ids)
  const slimNow = events.filter((e) => fresh.has(e.id))
  carryParse(s.events, events, ids)
  if (coveredFor === pubkey) for (const e of slimNow) if (coveredByRows.has(e.id)) coveredByRows.set(e.id, e)
  useCyberspace.setState({ events })
  void slimRows(pubkey, ids)
}

useCyberspace.subscribe((s, prev) => {
  if (s.events !== prev.events || s.published !== prev.published) dietSoon()
})

// The canonical relay's marks go to rows only once the chain is in them, with a commit landed (lib/canonicalHeld.ts).
setCanonicalWritable((pubkey) => (!rowsWanted() ? 'drop' : inRows(pubkey) && committedHead(pubkey).length > 0 ? 'write' : 'wait'))

/** For tests: how many compact actions wait in the rewrite's backoff because the relays answered without them. */
export function unfoundCount(): number {
  return unfound.size
}

/** For tests: the diet now, as its timer would run it. */
export function dietNow(): Promise<void> {
  if (dietTimer !== null) { clearTimeout(dietTimer); dietTimer = null }
  return runDiet()
}

if (import.meta.env.DEV && typeof window !== 'undefined') {
  // Lets the browser harness read and drive real state instead of inferring it
  // from the HUD, the same way __terrain and __screenAxes work.
  ;(window as unknown as { __store?: unknown }).__store = useCyberspace
}

/**
 * The 5.13 list arrived (lib/chainStop.ts): a chain only it could judge may
 * stop now, and you stand where it stops (standingOf), the view with you
 * when it was on your head.
 */
onV1HopList(() => {
  const s = useCyberspace.getState()
  // A spectated chain the list now stops: the scene goes to where they stand
  // (spectateFreeze), unless a view or BUILD holds it.
  if (s.spectate && s.focus === null) {
    const chain = s.spectate.actions
    const freeze = spectateFreeze(chain)
    const i = s.exploreIndex ?? chain.length - 1
    const at = freeze && i >= freeze.index ? freeze.at : null
    if (at && !(samePosition(at.position, s.anchor) && at.plane === s.anchorPlane)) useCyberspace.setState({ anchor: at.position, anchorPlane: at.plane })
  }
  const actions = s.actions()
  if (actions.length === 0) return
  const at = standingOf(actions)
  if (samePosition(at.position, s.position) && at.plane === s.headPlane) return
  const following = s.atHead()
  useCyberspace.setState({
    position: at.position,
    plane: at.plane,
    headPlane: at.plane,
    positionHistory: at.positionHistory,
    ...(following ? { anchor: at.position, anchorPlane: at.plane, ...(s.walking ? {} : { cursor: at.position }) } : {}),
  })
})

/** The spawn coordinate of this identity: where every chain of its starts. */
export { SPAWN }

/**
 * Where a hop can be made from: your head, or your own VIEW (owner, 2026-12-03: "Hop mode shouldn't be a separate mode.
 * It should just be the current view mode, but there's a commit button to travel to where that view cursor is"). A VIEW
 * counts when it is a free view of your own chain's present (VIEW mode's focus, driven, not history, not someone
 * else's, not mid-ride). It counts in either plane: a VIEW turned to the other plane hops there (hopPlane), because
 * plane changes are valid hops (CYBERSPACE_V2 8.7.1 step 2; owner, 2026-12-06: "how would we ever switch planes if we
 * cant hop between them?").
 */
/**
 * Where you stand on your own screen: the walk's own place while WALK runs
 * (the cursor, ahead of the chain), where you stood while the walk you left
 * lands (standing), else your chain head.
 */
/**
 * The proof the HUD and the pad show: the store's, except while a move of
 * THE DRAIN runs (quietProof), which is never shown, dimmed for or stopped.
 */
export function shownProof(s: Pick<CyberspaceState, 'proof'> & { quietProof?: ProofState | null }): ProofState {
  return s.quietProof ?? s.proof
}

/** The route the HUD and the pad show: the store's, except while a move of THE DRAIN runs, whose own route is never shown. */
export function shownPlan(s: Pick<CyberspaceState, 'plan'> & { quietProof?: ProofState | null; quietPlan?: MovePlan | null }): MovePlan | null {
  return s.quietProof ? s.quietPlan ?? null : s.plan
}


/** Whether a route holds the screen: one that failed is over, and the next move may be made. */
export function routeStands(s: Parameters<typeof shownPlan>[0]): boolean {
  const plan = shownPlan(s)
  return plan !== null && plan.status !== 'failed'
}

export function ownStand(s: Pick<CyberspaceState, 'walking' | 'cursor' | 'position'> & { standing?: Position | null }): Position {
  return s.walking ? s.cursor : s.standing ?? s.position
}

/**
 * Where your chain stands (its head, or where a rejected proof stops it), whatever the screen shows: a WALK counts as
 * its moves land, and with no chain you stand at your spawn. `reading` until this device's saved chain has been read,
 * and with none saved while this page first asks the relays for one (selfSync.ts check). `unknown` only when either
 * failed or ran out of time, until the relays answer: what they said once holds through every recheck.
 */
export function chainStand(): { at: Position; plane: Plane } | 'reading' | 'unknown' {
  const s = useCyberspace.getState()
  const me = s.identity.pubkey
  const told = relaysTold.has(me) || relaysConfirmed.has(me)
  if (chainDbAvailable() && !(dbRead.has(me) && !rowsDown.has(me))) {
    if (!readEnded.has(me)) return 'reading'
    if (!told) return 'unknown'
  }
  if (s.events.length === 0 && !told && s.chainSync?.pubkey === me) {
    // Only this page's first look is `checking`: a recheck leaves `unreachable` up until one answers.
    if (s.chainSync.status === 'checking') return 'reading'
    if (s.chainSync.status === 'unreachable') return 'unknown'
  }
  return { at: s.position, plane: s.headPlane }
}

/**
 * Moves of yours waiting on, or going ahead of, THE DRAIN (afterDrainStep).
 * While any is, the drain takes no next step (drainShouldYield): it goes on
 * once they are over and nothing of theirs is under way, from the head they
 * left (store/useWalk.ts runDrain).
 */
let drainYields = 0
const yieldWatchers = new Set<() => void>()
export function drainShouldYield(): boolean {
  return drainYields > 0
}
/** Resolves once no move of yours is waiting on or going ahead of THE DRAIN. */
export function drainYieldOver(): Promise<void> {
  if (drainYields === 0) return Promise.resolve()
  return new Promise((resolve) => {
    const w = (): void => { yieldWatchers.delete(w); resolve() }
    yieldWatchers.add(w)
  })
}

/**
 * A move of yours (COMMIT, a portal's hop, RIDE) while THE DRAIN may be
 * landing what a walk you left owed. It never waits on a clock and is never
 * dropped. A drain step not yet asking for its signature is called off at
 * once (abortQuietStep) and your move goes. One whose signature is being
 * asked is let finish (a signer prompt already up is not pulled from under
 * you): meanwhile your move shows as under way on its own (the pad's proof
 * computing, STOP in VIEW's slot), and STOP or X call it off. Moves pressed
 * while one waits line up behind it and go in order, each after the one
 * before is over; STOP and X call every waiting one off. The drain waits for
 * them all (drainShouldYield) rather than racing them with its next step.
 * Undefined when called off while waiting.
 */
export async function afterDrainStep<T>(go: () => Promise<T>, opts: { plane?: Plane } = {}): Promise<T | undefined> {
  // Who pressed it, and where: a move that waited goes only as that identity (never as one switched to meanwhile),
  // and only into the plane it was pressed for (hopPlane: from your own VIEW, the plane the view showed). Otherwise it
  // is called off, as STOP calls it off.
  const pressedBy = useCyberspace.getState().identity.pubkey
  const stillSo = (): boolean => {
    const s = useCyberspace.getState()
    return s.identity.pubkey === pressedBy && (opts.plane === undefined || hopPlane(s) === opts.plane)
  }
  drainYields++
  let release: (() => void) | null = null
  try {
    if (waiting.size > 0 || useCyberspace.getState().quietProof !== null) {
      if (waiting.size === 0 && !quietSigning()) abortQuietStep()
      else {
        const ahead = moveLine
        moveLine = new Promise<void>((resolve) => { release = resolve })
        if (!(await waitTurn(ahead)) || !stillSo()) return undefined
      }
    }
    if (!stillSo()) return undefined
    return await go()
  } finally {
    // The next in line goes once this one is over: landed, refused or stopped, not merely started (one proof at a time).
    const next = release as (() => void) | null
    if (next) void yourMoveOver().then(next)
    drainYields--
    if (drainYields === 0) for (const w of [...yieldWatchers]) w()
  }
}

/** Moves of yours waiting their turn behind THE DRAIN's signature (afterDrainStep): each one's call-off. */
const waiting = new Set<() => void>()
/** The last move of yours in line: the next waits for it to be over. */
let moveLine: Promise<void> = Promise.resolve()
/** What THE DRAIN had on its quiet screen before a waiting move of yours was shown in its place, or null. */
let beforeWait: ProofState | null = null

/**
 * A move of yours waits its turn: the drain's signature under way resolved
 * (quietProof gone) and the move pressed before it over. Shown meanwhile as
 * your own move under way. True when it may go, false when called off.
 */
function waitTurn(ahead: Promise<void>): Promise<boolean> {
  const now = useCyberspace.getState().quietProof
  if (now !== null && beforeWait === null) {
    beforeWait = now
    useCyberspace.setState({ quietProof: { ...IDLE_PROOF, status: 'computing' } })
  }
  return new Promise((resolve) => {
    let quietDone = now === null
    let aheadDone = false
    let ended = false
    const finish = (go: boolean): void => {
      if (ended) return
      ended = true
      off()
      waiting.delete(callOff)
      // The last of yours called off while the drain's step is still under way: its own quiet screen is put back.
      if (waiting.size === 0 && beforeWait !== null) {
        if (useCyberspace.getState().quietProof !== null) useCyberspace.setState({ quietProof: beforeWait })
        beforeWait = null
      }
      resolve(go)
    }
    const check = (): void => { if (quietDone && aheadDone) finish(true) }
    const callOff = (): void => finish(false)
    waiting.add(callOff)
    // Into a VIEW while waiting: called off, as STOP calls it off (a HOP is never pulled from a VIEW it was not pressed
    // in). Out of the VIEW it was pressed in, it still goes: from your head, where it was aimed, in the plane it was
    // pressed for, or called off if that plane is no longer the one a hop goes in (afterDrainStep, stillSo).
    const viewingAt = useCyberspace.getState().viewing()
    const off = useCyberspace.subscribe((st) => {
      if (!viewingAt && st.viewing()) { finish(false); return }
      if (st.quietProof !== null || quietDone) return
      quietDone = true
      beforeWait = null
      check()
    })
    void ahead.then(() => { aheadDone = true; check() })
  })
}

/** Resolves once no move of yours is under way: no proof computing, no route running. */
function yourMoveOver(): Promise<void> {
  const over = (s: CyberspaceState): boolean => s.proof.status !== 'computing' && s.plan?.status !== 'running'
  if (over(useCyberspace.getState())) return Promise.resolve()
  return new Promise((resolve) => {
    const off = useCyberspace.subscribe((s) => { if (over(s)) { off(); resolve() } })
  })
}

/** Every move of yours waiting on THE DRAIN, called off (STOP, X, entering WALK). Whether there was any. */
export function cancelWaitingMoves(): boolean {
  if (waiting.size === 0) return false
  for (const w of [...waiting]) w()
  return true
}

/** The request whose signature finishProof is asking for now, or null. */
let signingRequest: number | null = null
/** Whether THE DRAIN's step under way is asking for its signature. */
function quietSigning(): boolean {
  return useCyberspace.getState().quietProof !== null && signingRequest !== null && signingRequest === requestId
}

/** How many drain steps were called off (abortQuietStep): THE DRAIN takes such a step again, without counting it a failure. */
let quietAborts = 0
export function quietStepAborts(): number {
  return quietAborts
}

/**
 * THE DRAIN's step under way, called off: its proof, and the route it ran
 * under. Nothing of yours is touched: what was on screen before the drain's
 * step is put back (never a waiting move's stand-in), and any move of yours
 * waiting on it goes.
 */
export function abortQuietStep(): void {
  const s = useCyberspace.getState()
  if (s.quietProof === null) return
  quietAborts++
  const shown = beforeWait ?? s.quietProof
  s.cancelPlan()
  useCyberspace.setState({ proof: shown, plan: s.quietPlan, quietProof: null, quietPlan: null })
}

/**
 * Asks of a remote signer (a NIP-46 signer, Amber or a bunker) made for THE
 * DRAIN's own step, while it has a limit set (capSignerAsks): nothing else
 * signed meanwhile (a note, a shard, a sync) counts.
 */
let drainAsked = 0
export function drainSignerAsks(): number {
  return drainAsked
}
/**
 * How many more remote signature requests THE DRAIN's step may make, or null
 * for no limit: the drain sets it around its own step only, so an Amber or
 * bunker user is never asked more than twice for one step, the signer's own
 * second try over fresh sockets included.
 */
let askCap: number | null = null
export function capSignerAsks(n: number | null): void {
  askCap = n
}
export const SIGNER_ASKS_SPENT_MESSAGE = 'Not asking your signer again for this move.'
function countAsk(template: EventTemplate): void {
  // Only the drain's own step: a movement action asked while its quiet step is under way.
  if (askCap === null || template.kind !== ACTION_KIND || useCyberspace.getState().quietProof === null) return
  if (askCap <= 0) throw new Error(SIGNER_ASKS_SPENT_MESSAGE)
  askCap--
  drainAsked++
}
/** The signing failures so far, and the words for the last (signingFailed): THE DRAIN reads its own step's. */
let signFailures = { seq: 0, message: '' }
export function lastSigningFailure(): { seq: number; message: string } {
  return signFailures
}

export function hopHome(s: Pick<CyberspaceState, 'atHead' | 'focus' | 'exploreIndex' | 'spectate' | 'transit'>): boolean {
  if (s.atHead()) return true
  return s.focus?.view === true && s.focus.drive === true && s.exploreIndex === null && s.spectate === null && s.transit === null
}

/**
 * The plane the next hop lands in. At your head, the plane lined up (`plane`, which the scene shows there). In your own
 * VIEW, the plane the view shows (`anchorPlane`): P there turns only the view, and HOP HERE goes to the view's cursor
 * in the plane on screen, so a view of the other plane lines up a cross-plane hop, priced and proved for that plane
 * (its K comes from the destination's plane bit, CYBERSPACE_V2 5.2). The commit lines it up as `plane` when it goes.
 */
export function hopPlane(s: Pick<CyberspaceState, 'atHead' | 'focus' | 'exploreIndex' | 'spectate' | 'transit' | 'anchorPlane' | 'plane'>): Plane {
  return !s.atHead() && hopHome(s) ? s.anchorPlane : s.plane
}

/**
 * A hop is lined up: the cursor is off your avatar, or on it in the other plane (the same X, Y and Z in the other plane
 * is a plane switch, a hop in its own right).
 */
export function hopLinedUp(s: Pick<CyberspaceState, 'atHead' | 'focus' | 'exploreIndex' | 'spectate' | 'transit' | 'anchorPlane' | 'plane' | 'headPlane' | 'cursor' | 'position'> & { standing?: Position | null }): boolean {
  // While a walk you left lands (standing), the cursor left where you stood is on you, not a hop lined up.
  return !samePosition(s.cursor, s.standing ?? s.position) || hopPlane(s) !== s.headPlane
}

/** Positions are equal when all three axes match. */
export function samePosition(a: Position, b: Position): boolean {
  return a.x === b.x && a.y === b.y && a.z === b.z
}

/**
 * Compute the route's current step: its proof request goes to the worker like
 * any single commit, and applyProofMessage carries it through signing.
 */
function startPlanStep(): void {
  const s = useCyberspace.getState()
  const plan = s.plan
  if (!plan || plan.status !== 'running') return
  // A game's entry arrived between steps: the route stops where it is.
  const noMove = whyNoMove(s.actions())
  if (noMove) {
    useCyberspace.setState({
      plan: { ...plan, status: 'failed', message: noMove, awaiting: null },
      pendingTarget: null,
      proof: { ...IDLE_PROOF, status: 'infeasible', message: noMove },
    })
    return
  }
  // The step was planned from where the chain stood then. Another device or
  // tab may have moved it while the route waited (a quote, PAY, a deposit, a
  // RESUME): computed here as planned, it would name the new head and the old
  // position, which no reader verifies (review of #581); bought from HOSAKA,
  // the job would be paid for and then refused at signing (cloud move
  // mismatch). It is planned again from where the chain stands now. Every way
  // a step starts comes here, and this is the only door to a cloud submit
  // (cloudStepStarter).
  if (!samePosition(plan.step.from, s.position)) {
    stepReplanner?.(plan.walk === true, ROUTE_MOVED_MESSAGE)
    return
  }
  // The route's own plane (MovePlan.plane), not the lined-up one.
  const plane = plan.plane ?? s.plane
  const issue = movementCapabilityIssue(plan.step.kind, plan.step.from, plan.step.to, plane, plan.step.source === 'cloud' ? 'cloud' : 'local')
  if (issue) {
    useCyberspace.setState({
      plan: { ...plan, status: 'failed', message: issue, awaiting: null },
      pendingTarget: null,
      proof: { ...IDLE_PROOF, status: 'infeasible', message: issue },
    })
    return
  }
  const id = ++requestId
  if (plan.step.source === 'cloud') {
    void cloudStepStarter?.(plan.step, id)
    return
  }
  useCyberspace.setState({
    pendingTarget: plan.step.to,
    pendingPlane: plane,
    proof: { ...IDLE_PROOF, status: 'computing', mode: plan.step.kind, source: 'local' },
  })
  postProof({
    id,
    mode: plan.step.kind,
    from: plan.step.from,
    to: plan.step.to,
    plane,
    prevEventId: s.prevEventId,
    maxComputeHeight: plan.ceilings.hop,
  })
}


/**
 * Where a sidestep commit toward `cursor` actually lands: each axis whose
 * crossing is beyond the Cantor ceiling steps 1 gibson past its wall; every
 * other axis stays put, because a spec-valid sidestep only crosses walls.
 * The ceiling defaults to the hard cap; commit passes the calibrated one so
 * the landing agrees with the routing decision that chose a sidestep.
 */
export function sidestepTarget(position: Position, cursor: Position, ceiling: number = MAX_COMPUTE_HEIGHT): Position {
  const land = (p: bigint, c: bigint): bigint =>
    findLcaHeight(p, c) > ceiling ? sidestepLanding(p, c) : p
  return {
    x: land(position.x, cursor.x),
    y: land(position.y, cursor.y),
    z: land(position.z, cursor.z),
  }
}

/**
 * The aligned origin of the cell the avatar occupies at the current scale.
 */
/** What to ask a HOSAKA hop for: the destination's cubes under LOOT, nothing extra otherwise. Sidesteps never carry them. */
function hopWants(kind: HosakaAction): HopWants | undefined {
  return kind === 'hop' && useCyberspace.getState().cloudPrefs.profile === 'loot' ? { destinationKeys: true } : undefined
}

export function alignedOrigin(position: Position, scaleExp: number): Position {
  return {
    x: alignTo(position.x, scaleExp),
    y: alignTo(position.y, scaleExp),
    z: alignTo(position.z, scaleExp),
  }
}

// LOCAL chosen in one window is LOCAL in every window of that identity, at once. LIVE is not: a window that was
// made LOCAL stays so until its own switch or a reload, so nothing starts to go out in a window nobody is looking at.
// Nor is the tour's LOCAL, which is only for the window it runs in (savedLocal).
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('storage', (e: StorageEvent) => {
    const { identity, live, setLive } = useCyberspace.getState()
    if (live && e.key === `${LIVE_KEY}:${identity.pubkey}` && savedLocal(identity.pubkey)) setLive(false)
  })
}
