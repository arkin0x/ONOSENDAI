/**
 * useTv.ts: Cyberspace TV, the tape of everything that ever happened here,
 * played back from a random point in its history (arkinox, 2026-10-18).
 *
 * The store runs the tape: lib/tv/tape.ts reads the history forward in
 * windows, lib/tv/director.ts cuts it into shots, and the engine here plays
 * each shot against the clock: one beat (one action) at a time, at the
 * offsets the director chose. What the scene draws is `avatars`, where every
 * avatar the tape has shown was last seen, and the camera is the ordinary
 * view (useCyberspace focusOn) pointed at the shot's avatar at a zoom that
 * fits the whole shot, then orbited from above by scene/TvLayer.
 *
 * Watching only: nothing here signs or publishes, and leaving puts the view
 * back where it was (clearFocus).
 */

import { create } from 'zustand'
import { CYBERSPACE_RELAY, countMost, queryEach } from '../lib/relay'
import { normalizeURL } from 'nostr-tools/utils'
import { AD_IN_MS, adById, adEveryMs, adLength, nextAd } from '../lib/tv/hosakaAd'
import { EXPLAINER_AD_GAP_MS } from '../lib/tv/explainer'
import { explainerBusy, explainerDue, explainerEndedAt, explainerTick, startExplainers, stopExplainers } from './useTvExplainer'
import { listenForFlares, stopTvFlares } from './useTvFlares'
import { announceBusy, announceTick, listenForAnnouncements, startAnnouncements, stopAnnouncements, watchForSelfUpdate } from './useTvAnnounce'
import {
  BEATS, STATS_FORCED_MS, STATS_GAP_MS, STATS_LOAD_DELAY_MS, STATS_RETRY_MS, asOfHour, breakMayStart, countByTally, forcedBoard, isAgentProfile, keysToKnow,
  nextBoard, profilesSettled, statsEveryMs, statsFirstMs, statsLength, statsOn, type BoardId, type StatsBoard, type StatsFilter, type StatsSnapshot,
} from '../lib/tv/cyberspaceStats'
import { Reader, newTallyCache, type Count, type Meter, type TallyCache } from '../lib/tv/chainTally'
import { loadV1HopList } from '../lib/v1HopList'
import { useProfiles } from './useProfiles'
import { isBroadcast, reloadBroadcast } from '../lib/tv/broadcast'
import { Dwell, dwellLimits, onAir } from '../lib/tv/dwell'
import { Director, feedInOrder, pruneStays, shotOpensAt, JUMP_LINE_S, JUMP_S, JUMP_WARP_S, MAX_SHOT_S, isJump, shotFraming, type Beat, type Framing, type Shot, type TapeItem } from '../lib/tv/director'
import type { HintBox } from '../lib/hint'
import { TapeReader, V2_EPOCH, newestStart, parseStartFloor, randomStart, type Ask, TapeUnanswered } from '../lib/tv/tape'
import { makeLayerNear } from '../lib/tv/terrainShot'
import { loadCensus, type Census } from '../lib/tv/stats'
import { SITE_TICKER_BUDGET, SITE_TICKER_CHAINS_KEPT, TICKER_BUDGET, TICKER_CHAINS_KEPT, answeredAt, askedAt, countChainAt, countDue, type ChainCounts } from '../lib/tv/tickerChain'
import { MAX_SCALE_EXP, type Position } from '../lib/space'
import { coordToXyz } from 'cyberspace-core'
import { stopCoordExact } from '../lib/hyperspace/stops'
import { getStopByHeight } from './useHyperspace'
import { MAX_COMPUTE_HEIGHT, useCyberspace } from './useCyberspace'
import { spectate, stopSpectating } from '../lib/spectator'
import { useBuilder } from './useBuilder'
import { useWalk } from './useWalk'
import { moveInFlight, walkIdle } from './walkIdle'
import { findHidden, useShards } from './useShards'
import { useDemo } from './useDemo'
import { useCoordRoute } from './useCoordRoute'
import { usePersonCard } from './usePersonCard'
import { resumeMusic, startMusic, stopMusic } from './useTvMusic'
import { startWatching, stopWatching } from './useTvWatching'
import { SCAN_MAX_HEIGHT } from './useShards'
import { TvScanner, scanHeights, type OpenedBag, type ScanDeps, type ScanPlace } from '../lib/tv/scan'
import { regionKeyWorker, type RegionKeyWorker } from '../lib/regionKeyOffThread'
import { hiddenLabel, type Hidden } from '../lib/hidden'
import { rememberBag, unbagRecording } from '../lib/foundCache'
import { noBroadcast } from '../lib/noBroadcast'
import { resolveReference } from '../lib/references'
import { hexToBytes, type NostrEvent } from '../lib/events'
import { RESCAN_BATCH, askAll, askRelays, type Ask as RescanAsk } from '../lib/secrets/rescan'
import { cleanText } from '../lib/tv/text'
import { FIT_CELLS, fitScale, scaleAt, zoomPlan, type ZoomStep } from '../lib/tv/zoom'
import { useMutes } from './useMutes'
import { withoutMuted } from '../lib/muteList'
import { setTvOn } from './tvOn'
import { TERRAIN_SCALE_EXP, isTerrainShot, terrainFraming, type TerrainCamera } from '../lib/tv/terrainShot'
import { terrainCameraFor } from '../lib/tv/terrainCamera'
import { newTapeTvTerrain, setTvGhostRule, tvTerrainShotBegins, tvTerrainPrepare, tvTerrainShotReady, startTvTerrain, stopTvTerrain, terrainOn, tvTerrainOn, tvTerrainTick } from './useTvTerrain'

/** Where an avatar stands on the tape, and since when. */
export interface TvAvatar {
  position: Position
  plane: number
  /** Tape time it got there. */
  at: number
  /** Where it came from, on its last move: what it faces along (TvLayer). */
  from?: Position
  /**
   * When it spawned on screen (performance.now()), so it grows from a point
   * (TvLayer); Infinity while a shot opening with its spawn waits to play it.
   */
  born?: number
  /**
   * Where it has been on tape, oldest first, ending where it is: the trail
   * drawn behind it while the Chain trail switch is on (scene/TvTrail). Only
   * what TV played, in one plane: a cut starts a new one, so no line is drawn
   * across history the tape skipped.
   */
  path?: Position[]
}

export type TvStatus = 'tuning' | 'playing' | 'end' | 'no-signal'

/** Something TV's own scan opened and shows (lib/tv/scan.ts): the item, and when it was opened on screen, for its decode. */
export interface TvFound {
  item: Hidden
  /** performance.now() when TV showed it first, which runs the decode (ShardMesh birth). */
  birth: number
  /**
   * When its bag was signed: it is drawn only while the tape is at or past
   * that, so a MEANWHILE that goes back before it does not show it (TvFinds).
   */
  bagAt: number
}

/** What TV draws of its finds at `tapeTime`: only those whose bag was signed by then (found only grows; a MEANWHILE goes back). */
export function foundAsOf(found: Record<string, TvFound>, tapeTime: number | null): TvFound[] {
  return tapeTime === null ? [] : Object.values(found).filter((f) => f.bagAt <= tapeTime)
}

/** A FOUND line on the ticker: what, when on tape it was found, and when its bag was signed. */
export interface TvFindLine { label: string; at: number; bagAt: number }

/** How long a FOUND line stays on the ticker, seconds of tape time. */
export const FIND_LINE_S = 10 * 60

/** The FOUND lines to show at `tapeTime`: not before their bag, not long after they were found, none over a sealed bag. */
export function findLines(finds: TvFindLine[] | undefined, tapeTime: number, shot: Shot | null): TvFindLine[] {
  if (!finds || sealedSegment(shot)) return []
  return finds.filter((f) => f.bagAt <= tapeTime && tapeTime - f.at <= FIND_LINE_S)
}

/**
 * Whether a shot is a bag sealed with no place to show (the LOCATION UNKNOWN
 * segment, over static). Nothing is scanned under it and no FOUND line
 * shows: a find appearing then would tie that sealed bag to the place on
 * screen (review of #390). The segment itself is as it was.
 */
export function sealedSegment(shot: Shot | null): boolean {
  return shot?.item?.kind === 'bag' && !placeable(shot.item.hint)
}

/** One end of a hyperjump's ride: a block, and where it is. */
export interface RideEnd {
  position: Position
  plane: number
  height: number
  /** Whether `position` is the block's own: false for A before the stop index has it, which is where the rider stood instead. */
  exact: boolean
}

/**
 * A hyperjump's ride on screen, before its shot's first beat: the tunnel
 * (warp), then the line from block A to block B with only those two drawn
 * (line; scene/TvJump).
 */
export interface TvJump {
  phase: 'warp' | 'line'
  from: RideEnd
  to: RideEnd
}

interface TvState {
  on: boolean
  status: TvStatus
  /** The shot on screen. */
  shot: Shot | null
  /** How many of its beats have played. */
  played: number
  /** Tape time on screen: the last beat played, or the shot's start before its first. */
  tapeTime: number | null
  avatars: Record<string, TvAvatar>
  /** performance.now() of the last cut, for the static between shots. */
  cutAt: number
  /** Seconds of dead air skipped to reach this shot (zero for a shot that follows straight on). */
  skipped: number
  /** The zoom this shot is framed at. */
  scaleExp: number
  /** How close and how steep the camera is for this shot (shotFraming). */
  framing: Framing
  /** This shot starts before the last one ended: the tape went back a little to show it, and says MEANWHILE. */
  meanwhile: boolean
  /** The newest arrivals on tape (spawns that went nowhere), newest last, for the ticker. */
  arrivals: Array<{ pubkey: string; at: number }>
  /** The newest reactions on tape to shards and moves, newest last, for the ticker. */
  reactions: Array<{ pubkey: string; at: number; content: string; on: 'shard' | 'move' }>
  /**
   * What TV's scan has opened at the places its avatars stood, as of the
   * moment on tape, this tape only: everything TV draws of the bags, and
   * nothing you found anywhere else (arkinox, 2026-10-19). By item id.
   */
  found: Record<string, TvFound>
  /** The newest of those, newest last, for the ticker (FOUND: ..., findLines). */
  finds: TvFindLine[]
  /** The ticker's counts (lib/tv/stats.ts), once read. */
  census: Census | null
  /** Each on-screen avatar's chain length, counted as of the moments its shots opened (lib/tv/tickerChain). */
  chains: Record<string, ChainCounts>
  /** The hint boxes of the bags the tape has shown, whose outlines stay in the world (TvLayer). */
  boxes: Array<{ id: string; hint: HintBox }>
  /** The hyperjump being ridden on screen, or null. */
  jump: TvJump | null
  /**
   * The shot on screen plays as TERRAIN (lib/tv/terrainShot.ts): its camera,
   * for the shot named. Read through store/useTvTerrain.ts terrainOn, which
   * checks the shot is still the one on screen.
   */
  terrain: (TerrainCamera & { shot: string }) | null
  /**
   * The commercial on screen (lib/tv/hosakaAd): which spot, since `at`
   * (performance.now()), or null. Nothing from the tape plays under it.
   */
  ad: { at: number; id: string } | null
  /**
   * The CYBERSPACE STATS break on screen (lib/tv/cyberspaceStats): which
   * board, counted and frozen as it came on, since `at` (performance.now()),
   * or null. Like a spot, nothing from the tape plays under it.
   */
  stats: { at: number; board: StatsBoard } | null
  /** Turn the set on; false when something else owns the camera (tvBlocked). */
  start: () => boolean
  /** A new random start, the set staying on (RETRY). */
  retune: () => void
  stop: () => void
}

/** Shots kept ready ahead of the one playing; fewer and the reader reads on. */
const QUEUE_LOW = 6
/** How often the engine looks at the clock. A beat is never late by more than this. */
const TICK_MS = 100
/** How close the avatar may get to the edge of the frame's anchor before the view re-anchors on it. */
const REANCHOR_CELLS = 16
/** How many arrivals the ticker keeps. */
const ARRIVALS_KEPT = 4
/** After the tape catches up with now, how long END OF TAPE stays up before a new random start. */
const END_HOLD_MS = 6000
/** The focus label TV's views carry (what a stray FocusBar would say). */
export const TV_FOCUS_LABEL = 'CYBERSPACE TV'
/** Where TV lives, for a link or a screen left running. */
export const TV_PATH = '/tv'
const PUSHED = 'onosendaiTv'

// Where they live now (lib/tv/zoom.ts); the tests and callers still find them here.
export { FIT_CELLS, fitScale }

/** How many places an avatar's trail keeps; the oldest go first. */
const TRAIL_KEPT = 256

/** An avatar's path after it steps to `position`: on from where it was in the same plane, else starting there. */
/** Whether a BUILDING beat (lib/tv/director.ts Beat `stay`) plays: its layer accepted by the TV terrain reader, in a shot playing in the TERRAIN scene. */
export function stayPlays(b: Beat, terrainShot: boolean): boolean {
  return b.stay === true && b.accepted === true && terrainShot
}

/**
 * Where a beat leaves its avatar. A BUILDING beat moves it nowhere, and
 * keeps the move it last made (its `from`, so it faces the way it went;
 * a step of no length would turn it to its rest, facing the black sun),
 * its trail and its size.
 */
export function afterBeat(was: TvAvatar | undefined, b: Beat, now: number): TvAvatar {
  if (b.stay && was) return { ...was, at: b.at }
  const spawned = b.action.type === 'spawn'
  return { position: b.action.position, plane: b.action.plane, at: b.at, from: !spawned && was && was.plane === b.action.plane ? was.position : undefined, born: spawned ? now : was?.born, path: spawned ? [b.action.position] : pathAfter(was, b.action.position, b.action.plane) }
}

export function pathAfter(was: TvAvatar | undefined, position: Position, plane: number): Position[] {
  if (!was?.path?.length || was.plane !== plane) return [position]
  const last = was.path[was.path.length - 1]
  if (last.x === position.x && last.y === position.y && last.z === position.z) return was.path
  return [...was.path, position].slice(-TRAIL_KEPT)
}

function cells(a: Position, b: Position, scaleExp: number): number {
  const d = (u: bigint, v: bigint): bigint => (u > v ? u - v : v - u) >> BigInt(scaleExp)
  const m = [d(a.x, b.x), d(a.y, b.y), d(a.z, b.z)].reduce((p, q) => (q > p ? q : p))
  return m > 1_000_000n ? Infinity : Number(m)
}

// The engine: one tape at a time. `run` changes when TV is turned on or off,
// `tape` on every new random start within a run: a read or a timer from an
// old tape checks both, so nothing of it reaches the next (review of #370).
let run = 0
let tape = 0
let reader: TapeReader | null = null
let director: Director | null = null
// TERRAIN's ghosts follow the rules its BUILDING beats keep: the tape's director says whose work may show at a tape time (store/useTvTerrain.ts).
setTvGhostRule((author, t) => director?.mayShow(author, t) ?? false)
let queue: Shot[] = []
/** How long the pubkey on screen has held it, and who is resting (lib/tv/dwell). New each time TV comes on. */
let dwell = new Dwell()
/** The tape a read is under way for, or -1: a read stuck on an old tape never holds up a new one. */
let readingTape = -1
let shotBegan = 0
/** The trip on screen's zoom over its clock (lib/tv/zoom.ts); empty for a segment. */
let zoom: ZoomStep[] = []
/** When the next commercial is due (performance.now()): adEveryMs (5 min, 15 on the stream) after TV came on, and after each break. */
let adDue = Infinity
/** The spot played last, so the breaks take them in turn. */
let lastAd: string | null = null
/** When the last spot ended (performance.now()): an explainer keeps EXPLAINER_AD_GAP_MS from it (lib/tv/explainer). */
let adEndedAt = -Infinity
/** When the last spot ended: for tests. */
export function adEndedAtForTest(): number {
  return adEndedAt
}
/** When the next CYBERSPACE STATS break is due (performance.now()): statsFirstMs after TV came on, statsEveryMs after each break. */
let statsDue = Infinity
/** The board played last, so the breaks take them in turn. */
let lastBoard: BoardId | null = null
/** When the last break ended (performance.now()): spots and explainers keep STATS_GAP_MS from it. */
let statsEndedAt = -Infinity
/** The board the address asked to play first (/tv?stats=<id>), until it has. */
let forcedStats: BoardId | null = null
/** The counts the breaks show, as of an hour (lib/tv/cyberspaceStats), kept across runs; and whether they are being counted. */
let snapshot: StatsSnapshot | null = null
/** The run a count is under way for, or -1: one stuck in a run that has ended never holds up the next. */
let countingRun = -1
/** When counting last began, this run (performance.now()): a count no relay answered is tried again STATS_RETRY_MS on, not every tick. */
let countedAt = -Infinity
/** What the counts read so far that stays true (lib/tv/chainTally TallyCache: chains' heads, tails and counts, probes). Kept across runs. */
let tallies: TallyCache = newTallyCache()
/** What the last count asked: counts, reads and events received. */
let lastMeter: Meter | null = null
/**
 * The ticker's chain counts (lib/tv/tickerChain): its own reader, one an
 * hour; what it read (heads and tails); and the version 1 hop list the stats
 * loaded, when they count on this TV (null on the site, which does not load
 * it), with the list its cache was judged with.
 */
let tickerReader: { hour: number; site: boolean; reader: Reader } | null = null
let tickerTallies: TallyCache = newTallyCache()
let tickerList: ReadonlySet<string> | null = null
let tickerListUsed: ReadonlySet<string> | null = null
/** The ticker's asks, one after another. */
let tickerQueue: Promise<void> = Promise.resolve()
/** The ticker's census is owed, and waits for the scan to have nothing under way (censusWhenIdle). */
let censusWanted = false

/** Read the census owed once the scan of the shots on screen and queued has landed: their bags first, the census's megabytes after. */
function censusWhenIdle(): void {
  if (!censusWanted || tvScanBusy()) return
  censusWanted = false
  if (!useTv.getState().census) freshCensus(0).catch(() => {})
}

/** The census being read, if one is: a tape's first shot and a count share it. */
let censusLoad: Promise<Census> | null = null
/** The tape whose first shot asked for the census and the next start, so each tape asks once. */
let censusTape = -1
/** When the profiles of the counts' keys were asked for, and last asked again (performance.now()): a break holds for them (PROFILE_HOLD_MS). */
let profilesAskedAt = -Infinity
let profilesAgainAt = -Infinity
/** How often, ms, a break holding for profiles asks again for those not answered. */
const PROFILES_AGAIN_MS = 5_000
let statsTimer: ReturnType<typeof setTimeout> | null = null

/** The break's clock, for tests: when the next is due, and when the last ended. */
export function statsClockForTest(): { due: number; endedAt: number } {
  return { due: statsDue, endedAt: statsEndedAt }
}
/** What the last count asked, for tests: counts, reads and events received (null before one). */
export function statsReadsForTest(): Meter | null {
  return lastMeter
}
/** Forget what has been read and counted, for tests. */
export function resetStatsReadsForTest(): void {
  tallies = newTallyCache()
  tickerTallies = newTallyCache()
  tickerReader = null
  lastMeter = null
  snapshot = null
  censusLoad = null
  censusWanted = false
  profilesAskedAt = -Infinity
  profilesAgainAt = -Infinity
}
/** The counts the breaks show, for tests and the local screenshots. */
export function statsSnapshotForTest(): StatsSnapshot | null {
  return snapshot
}
/** Swap the counts the breaks show, for tests (null to count them again). */
export function setStatsSnapshotForTest(s: StatsSnapshot | null): void {
  snapshot = s
  // As a count does: the profiles of its keys asked for now, a break holding for them.
  if (s) profilesAskedAt = profilesAgainAt = performance.now()
}
let timer: number | null = null
let ask: Ask = (f) => queryEach(f)
/**
 * Once a pinned relay has answered a tape question, how long the others
 * have, ms (relay.ts ReadOptions graceMs). Each pinned relay holds the whole
 * history, and waiting on the slower one, up to the 8 s deadline, cost TUNING
 * two to three seconds a question (measured 2026-11-11). Long enough for the
 * other's usual answer, so an event only one of them holds is still merged.
 */
export const TAPE_GRACE_MS = 1_000
/** The tape's own questions (where it starts, and its windows): settled once a pinned relay answers, TAPE_GRACE_MS on. */
let askTape: Ask = (f) => queryEach(f, undefined, { graceMs: TAPE_GRACE_MS })

/** How long one question may take before it counts as unanswered. */
export const READ_STUCK_MS = 25_000

/**
 * Every question the tape asks, with a deadline: one that never comes back
 * (a socket that died while the app was in the background, a sign-in
 * waiting on a signer app that never answers) used to hold the tape still
 * for good (arkinox, 2026-10-18: "i did get the tv to get stuck when i
 * switched away from the pwa to another android app and then back"). Past
 * READ_STUCK_MS it is taken as no relay answering, which is asked again,
 * never skipped; whatever it brings back late is dropped.
 */
function askWithin(f: Parameters<Ask>[0], via: Ask = ask): ReturnType<Ask> {
  return new Promise((resolve, reject) => {
    const late = setTimeout(() => reject(new TapeUnanswered()), READ_STUCK_MS)
    via(f).then((a) => { clearTimeout(late); resolve(a) }, (e) => { clearTimeout(late); reject(e) })
  })
}
/** When the reader may ask again after no relay answered, and how many times in a row that has happened. */
let retryAt = 0
let failures = 0
/** How long to wait after no relay answered, doubling to the most. */
const RETRY_MS = 2000
const RETRY_MAX_MS = 30_000
/** Unanswered reads in a row, with nothing left to play, before the screen says NO SIGNAL. */
const NO_SIGNAL_AFTER = 3

/** How far through the shot on screen the tape is, 0 to 1. */
export function shotProgress(): number {
  const shot = useTv.getState().shot
  if (!shot) return 0
  return Math.min(1, Math.max(0, (performance.now() - shotBegan) / 1000 / shot.length))
}

/** Whose shots with screen time are queued, in order, for tests. */
export function tvQueued(): string[] {
  return queue.filter(onAir).map((s) => s.pubkey)
}

/** Whose run on screen it is and since when (lib/tv/dwell), for tests. */
export function tvDwellRun(): { pubkey: string | null; since: number } {
  return dwell.run
}

/** Seconds since the shot on screen began. */
export function shotElapsed(): number {
  return (performance.now() - shotBegan) / 1000
}

/**
 * How far through its framing the camera is, 0 to 1, for the push-in: the
 * shot's, or, in a hyperjump's ride, the phase's (the tunnel, the line, then
 * what is left of the shot after it).
 */
export function framingProgress(): number {
  const s = useTv.getState()
  if (!s.shot) return 0
  const prelude = s.shot.prelude ?? 0
  const [from, length] = s.jump?.phase === 'warp' ? [0, JUMP_WARP_S] : s.jump ? [JUMP_WARP_S, JUMP_LINE_S] : [prelude, s.shot.length - prelude]
  return Math.min(1, Math.max(0, (shotElapsed() - from) / length))
}

/**
 * Play a tape item next, cutting the shot on screen short, for `length`
 * seconds when given: for tests and the smoke probe, which cannot wait for a
 * random start to land on one.
 */
export function cueItem(item: TapeItem, length?: number): void {
  const d = new Director()
  d.addItem(item)
  dwell.free(item.pubkey)
  queue.unshift(...d.release(Infinity).map((shot) => (length === undefined ? shot : { ...shot, length })))
  shotBegan = -Infinity
}

/**
 * A beacon flare lit, played next (store/useTvFlares.ts): after the shot on
 * screen has played out, never cutting it, and never ahead of a commercial,
 * a CYBERSPACE STATS break or an announcement, which tick puts on between
 * shots before it looks at the queue. False when TV is off.
 */
export function queueFlare(item: TapeItem & { kind: 'flare' }): boolean {
  if (!useTv.getState().on) return false
  const d = new Director()
  d.addItem(item)
  dwell.free(item.pubkey)
  queue.unshift(...d.release(Infinity))
  return true
}

/** Play a run of beats next as the director would cut them, for the smoke probe: a hyperjump, say. */
export function cueBeats(beats: Beat[]): void {
  const d = new Director()
  for (const b of beats) { d.add(b); dwell.free(b.pubkey) }
  queue.unshift(...d.release(Infinity))
  shotBegan = -Infinity
}

/** Swap the relay read, the tape's too, for tests. */
export function setTvAsk(fn: Ask): void { ask = fn; askTape = fn }
/** NIP-45 on the read relays, the most any counts (relay.ts countMost). */
let count: Count = (f) => countMost(f)
/** Swap the relay count, for tests. */
export function setTvCount(fn: Count): void { count = fn }
/** A count with the read's deadline: one that never comes back is no answer (null), never a hang. */
const countWithin: Count = (f) => new Promise((resolve) => {
  const late = setTimeout(() => resolve(null), READ_STUCK_MS)
  count(f).then((n) => { clearTimeout(late); resolve(n) }, () => { clearTimeout(late); resolve(null) })
})

const askTapeWithin: Ask = (f) => askWithin(f, askTape)

const live = (id: number, t: number): boolean => id === run && t === tape

/** An avatar not seen on tape for this long (tape time) is not drawn (TvLayer), and not scanned at. */
export const STALE_S = 30 * 60

/**
 * The avatars on screen, by the tape: in the plane the view is in, and seen
 * on tape lately, or the shot's own. TvLayer draws these (those in reach),
 * and TV's scan looks where they stand.
 */
export function shownAvatars(s: Pick<TvState, 'avatars' | 'shot' | 'tapeTime'>, plane: number): Array<[string, TvAvatar]> {
  return Object.entries(s.avatars).filter(([pk, a]) => a.plane === plane &&
    ((s.shot?.kind === 'trip' && pk === s.shot.pubkey) || s.tapeTime === null || Math.abs(s.tapeTime - a.at) <= STALE_S))
}

// The scan (lib/tv/scan.ts): TV opens bags where its avatars stand, as a
// spectator does, and only to SCAN_MAX_HEIGHT: TV never reaches further
// than a player (arkinox, 2026-10-19). One scanner a run, so a region is
// derived and asked about once however often TV comes back to it; what it
// shows is this tape's alone.
/** The heights TV derives at every place: those a player scans, and no more. */
export const TV_SCAN_HEIGHTS = scanHeights(SCAN_MAX_HEIGHT)
/** How many shots after the one on screen are scanned ahead. */
const SCAN_AHEAD = 3
/** How many finds the ticker keeps. */
const FINDS_KEPT = 4
let scanner: TvScanner | null = null
let keyWorker: RegionKeyWorker | null = null
/** The shots whose places were handed to the scanner, this run. */
const prepared = new Set<string>()
/** The bags kept as finds (rememberBag), this run: once each. */
const keptBags = new Set<string>()
/** What the last look at the scan was made of: nothing changed, no look. */
let looked: { avatars: TvState['avatars']; tapeTime: number | null; version: number; plane: number; scanner: TvScanner } | null = null
/** Replacements for the scan's reads, for tests. */
let scanOverride: Partial<ScanDeps> | null = null

/** Whether the scan still has work under way, for tests: what it opens has not all landed. */
export function tvScanBusy(): boolean { return (scanner?.busy ?? 0) > 0 }

/** Swap the scan's key derivation, relay read or opening, for tests (null puts them back). */
export function setTvScan(deps: Partial<ScanDeps> | null): void { scanOverride = deps }

function newScanner(): TvScanner {
  keyWorker = regionKeyWorker()
  const w = keyWorker
  return new TvScanner({
    derive: (at, heights) => w.keys(at, heights, MAX_COMPUTE_HEIGHT),
    query: askBags,
    open: (bag, key, turn) => unbagRecording(bag, hexToBytes(key.keyHex), resolveReference, { at: key.base, plane: key.plane as 0 | 1 }, key.height, { references: 0, ...(turn ? { turn } : {}) }),
    batch: RESCAN_BATCH,
    ...scanOverride,
    // Whatever a test swaps, never a height past a player's.
    heights: TV_SCAN_HEIGHTS,
  })
}

/**
 * The bags under these lookup ids, as RESCAN asks: with a limit, and an
 * answer that may be a relay's silent cap (strfry's 500) asked again in
 * halves and paged back (lib/secrets/rescan askAll), so no bag is dropped.
 * When the canonical relay did not answer every question it was asked, it
 * throws, so the scan asks again shortly (lib/tv/scan.ts) rather than taking
 * silence for an empty region. The canonical relay holds what everyone
 * places; another relay's quick empty answer used to stand for it while it
 * was still busy sending the census (8 s and out), and the region was never
 * asked about again: the shards of a whole stretch of a shot never came
 * (owner, 2026-12-01).
 */
async function askBags(ids: string[]): Promise<NostrEvent[]> {
  let whole = true
  const ask: RescanAsk = async (some, opts) => {
    // A throw is no answer either (askAll counts it as every relay unreachable).
    let answers: Awaited<ReturnType<RescanAsk>>
    try { answers = await askRelays(some, opts) } catch (e) { whole = false; throw e }
    if (!canonicalAnswered(answers)) whole = false
    return answers
  }
  const got = await askAll(ids, ask)
  if (!whole) throw new Error('The canonical relay did not answer.')
  // A bag its publisher asked not to be broadcast (spec §8.13: a tutorial's
  // seed) is never opened on TV, wherever an avatar stands.
  return got.events.filter((e) => !noBroadcast(e))
}

/** Whether the canonical relay answered among these (a question it was not asked counts as answered: nothing was owed). */
export function canonicalAnswered(answers: ReadonlyArray<{ url: string; outcome: string }>): boolean {
  const canon = normalizeURL(CYBERSPACE_RELAY)
  return answers.every((a) => normalizeURL(a.url) !== canon || a.outcome === 'answered')
}

/** Where a shot puts an avatar on screen: where it opens (where a ride boards), then every action's place. */
function shotPlaces(shot: Shot): ScanPlace[] {
  const first = shot.prelude ? shot.beats[0].from : shotOpening(shot)
  return [first, ...shot.beats.map((b) => ({ position: b.action.position, plane: b.action.plane }))]
}

/** Shots whose bags have been asked about and opened (the scan's prepare landed), this tape. */
const scanned = new Set<string>()
/** How long a tape's first shot may wait on TUNING for its bags and its TERRAIN chunks (ms). */
export const TUNE_HOLD_MS = 10_000
/** When the first shot of this tape began to wait, or null. */
let holdSince: number | null = null

/**
 * Whether a tape's first shot may begin: its bags opened (the scan) and its
 * TERRAIN read-ahead done (store/useTvTerrain.ts tvTerrainShotReady), or
 * TUNE_HOLD_MS gone. Later shots are read ahead while the one before plays;
 * the first had nothing before it, so it began with its shards still out
 * (the owner's "wandering around an empty place") and its TERRAIN flags not
 * yet in, and so never as TERRAIN.
 */
function firstShotReady(shot: Shot, now: number): boolean {
  if (holdSince === null) holdSince = now
  if (now - holdSince >= TUNE_HOLD_MS) return true
  // Its reads asked for now, if the read-ahead has not (ticker lines and a
  // resting pubkey's shots ahead of it in the queue can put it past
  // SCAN_AHEAD and TERRAIN_AHEAD).
  if (scanner) scanAhead(scanner, shot)
  tvTerrainPrepare(shot)
  const bagsIn = !scanner || shot.item !== undefined || shot.beats.length === 0 || scanned.has(shot.id)
  return bagsIn && tvTerrainShotReady(shot)
}

/** Hand a shot's places to the scanner, once a tape; `scanned` once its bags are asked about and opened. */
function scanAhead(sc: TvScanner, shot: Shot): void {
  if (shot.item || shot.beats.length === 0 || prepared.has(shot.id)) return
  prepared.add(shot.id)
  const id = shot.id
  void sc.prepare(shotPlaces(shot)).finally(() => { if (scanner === sc) scanned.add(id) })
}

/**
 * The scan, from the engine's tick: the next shots' places handed over
 * ahead, then a look at what is open where the avatars on screen stand,
 * as of the moment on tape. Never during a commercial (tick does not get
 * here under one), and nothing during a hyperjump's line, which shows only
 * its two blocks.
 */
function scanTick(s: TvState): void {
  const sc = scanner
  if (!sc || sealedSegment(s.shot)) return
  // One prepare a shot, the one on screen first: the worker derives in the
  // order asked, and each shot's bags are asked for as soon as its own keys
  // are in, not after every queued shot's.
  for (const shot of [s.shot, ...queue.slice(0, SCAN_AHEAD)]) if (shot) scanAhead(sc, shot)
  if (s.tapeTime === null || s.jump?.phase === 'line') return
  const plane = useCyberspace.getState().anchorPlane
  if (looked && looked.scanner === sc && looked.avatars === s.avatars && looked.tapeTime === s.tapeTime && looked.version === sc.version && looked.plane === plane) return
  looked = { avatars: s.avatars, tapeTime: s.tapeTime, version: sc.version, plane, scanner: sc }
  const opened: OpenedBag[] = []
  for (const [, a] of shownAvatars(s, plane)) opened.push(...sc.at(a.position, s.tapeTime))
  reveal(s, opened, plane)
}

/**
 * Show what the scan opened, and add it to your finds as spectating does
 * (arkinox, 2026-10-19: "add to your finds. My rationale: this encourages
 * users to watch tv to find new stuff"). Only what TV shows, a shard, a key
 * or a chest: a message or a coin in the same bag is neither shown nor
 * added. No place is recorded, since TV is not somewhere you stood, and no
 * chip is raised over the tube; the ticker says FOUND instead.
 *
 * No region key is held, ever (review of #390, round 2). A held key is an
 * ordinary key: RESCAN ALL and the Secrets list's SCAN open everything under
 * it as played, which would turn TV's watched finds into played ones, open a
 * chest sealed to a key TV showed, and open other people's messages and
 * coins in the same region (a lookup id names a region, not a bag). What TV
 * found is kept by the found cache instead, as watched.
 */
function reveal(s: TvState, opened: OpenedBag[], plane: number): void {
  const now = performance.now()
  const fresh = tvFresh(s, opened, plane, useMutes.getState().muted, useCyberspace.getState().identity.pubkey)
  for (const o of opened) {
    // Kept across a reload only when TV shows the whole bag: a kept bag
    // opens again whole (useFound), and a message in it would become a find.
    if (o.whole && !keptBags.has(o.bag.id)) {
      keptBags.add(o.bag.id)
      rememberBag(o.bag, hexToBytes(o.key.keyHex), o.items, o.refs, o.key.height, { at: o.key.base, plane: o.key.plane as 0 | 1 }, true)
    }
  }
  if (fresh.length > 0) {
    const found = { ...s.found }
    for (const { h, bagAt } of fresh) found[h.eventId] = { item: h, birth: now, bagAt }
    const lines = new Map<string, TvFindLine>()
    for (const { h, bagAt } of fresh) {
      const label = cleanText(hiddenLabel(h, 40), 40).toUpperCase()
      lines.set(label, { label, at: s.tapeTime ?? 0, bagAt: Math.max(bagAt, lines.get(label)?.bagAt ?? 0) })
    }
    const finds = [...s.finds.filter((f) => !lines.has(f.label)), ...lines.values()].slice(-FINDS_KEPT)
    useTv.setState({ found, finds })
    // Watched, not played: no chest among them opens by itself, and their
    // keys open nothing by themselves (useShards addDiscovered).
    useShards.getState().addDiscovered(fresh.map(({ h }) => h), { watched: true })
  }
}

/**
 * What a TV scan shows for the first time: in the plane the view is in only.
 * One bag holds a region and its twin (spec §7.6 Planes), so a scan opens the
 * other plane's entries too; those are neither a FOUND line nor a find here,
 * and stay unfound until TV shows them in their own plane. A find by someone
 * blocked, or muted by its id, is not shown (store/useMutes).
 */
export function tvFresh(s: Pick<TvState, 'found'>, opened: ReadonlyArray<Pick<OpenedBag, 'items' | 'bag'>>, plane: number, muted: Parameters<typeof findHidden>[1], me: string): Array<{ h: Hidden; bagAt: number }> {
  const fresh: Array<{ h: Hidden; bagAt: number }> = []
  const seen = new Set<string>()
  for (const o of opened) {
    for (const h of o.items) {
      if (h.plane !== plane || s.found[h.eventId] || seen.has(h.eventId) || findHidden(h, muted, me)) continue
      seen.add(h.eventId)
      fresh.push({ h, bagAt: o.bag.created_at })
    }
  }
  return fresh
}

async function readMore(id: number, t: number): Promise<void> {
  if (readingTape === t || !reader || !director || performance.now() < retryAt) return
  const r = reader
  const d = director
  readingTape = t
  const current = (): boolean => live(id, t) && r === reader
  try {
    while (current() && dwell.playable(queue, performance.now()) < QUEUE_LOW && !r.caughtUp) {
      const { beats, items, layers, hidden } = await r.read()
      if (!current()) return
      failures = 0
      // Nothing by someone blocked, or muted by its id, goes on air (store/useMutes).
      const muted = useMutes.getState().muted
      const me = useCyberspace.getState().identity.pubkey
      // The moves, the block layers (TERRAIN work, lib/tv/director.ts addLayer) and the moves left off the tape, in signing order.
      feedInOrder(d, withoutMuted(beats, muted, me), withoutMuted(layers, muted, me), hidden)
      for (const item of withoutMuted(items, muted, me)) d.addItem(item)
      queue.push(...d.release(r.readTo - 1))
    }
    if (current() && r.caughtUp) queue.push(...d.release(Infinity))
  } catch {
    // No relay answered: the same window is asked again, later. It is never
    // taken for an empty stretch of history.
    if (!current()) return
    failures++
    retryAt = performance.now() + Math.min(RETRY_MAX_MS, RETRY_MS * 2 ** (failures - 1))
    // Not over a commercial, which has no shot either (review of #384).
    if (failures >= NO_SIGNAL_AFTER && queue.length === 0 && useTv.getState().shot === null && useTv.getState().ad === null && useTv.getState().stats === null) useTv.setState({ status: 'no-signal' })
    // A shot still on screen says NO SIGNAL from tick, once it has played out.
  } finally {
    if (readingTape === t && r === reader) readingTape = -1
  }
}

// Back from the background: the shot picks up where it was, not as far on
// as the time away, and the reader may ask again at once.
let hidden: { shot: Shot | null; elapsed: number; holds: number; announcing: boolean } | null = null
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      hidden = { shot: useTv.getState().shot, elapsed: performance.now() - shotBegan, holds, announcing: announceBusy() }
      return
    }
    const was = hidden
    hidden = null
    if (!was || !useTv.getState().on) return
    // Only the shot that was on screen: one the throttled timer began while
    // away keeps its own start.
    // Not across an UPGRADE ANNOUNCEMENT, on either side or over the whole
    // time away: the shot stood still under it, and resumeTv puts it back
    // for all of the hold; this would count the time away a second time.
    const held = was.announcing || announceBusy() || was.holds !== holds
    if (was.shot !== null && useTv.getState().shot === was.shot && !held) shotBegan = performance.now() - was.elapsed
    retryAt = 0
    // A play the browser held while away is asked for again.
    resumeMusic()
  })
}

function frame(position: Position, plane: number, scaleExp: number): void {
  useCyberspace.getState().focusOn(position, plane as 0 | 1, TV_FOCUS_LABEL, scaleExp)
}

function arrive(shot: Shot): void {
  const s = useTv.getState()
  const b = shot.beats[0]
  useTv.setState({
    arrivals: [...s.arrivals, { pubkey: b.pubkey, at: b.at }].slice(-ARRIVALS_KEPT),
    avatars: { ...s.avatars, [b.pubkey]: { position: b.action.position, plane: b.action.plane, at: b.at, born: performance.now(), path: [b.action.position] } },
  })
}

function react(shot: Shot): void {
  const r = shot.item
  if (r?.kind !== 'reaction') return
  const s = useTv.getState()
  useTv.setState({ reactions: [...s.reactions, { pubkey: r.pubkey, at: r.at, content: r.content, on: r.on }].slice(-ARRIVALS_KEPT) })
}

/**
 * Count the avatar's chain as of `asOf` for the ticker's CHAIN OF n ACTIONS
 * (lib/tv/tickerChain: COUNT and the chain's edges, never the whole chain).
 * The moment is marked at once with no number, so no older count shows past
 * it while this one is asked; a point after it (a tape that started later)
 * is let go (askedAt). The ticker's reader is one an hour: on the stream box
 * TICKER_BUDGET and a count every shot, with the stats' list and their heads
 * read for good, so the ticker and LONGEST CHAIN say one number; on the site
 * SITE_TICKER_BUDGET, SITE_TICKER_CHAINS_KEPT chains, and a count only once
 * the tape has moved SITE_RECOUNT_S on (countDue).
 */
function needChain(pubkey: string, asOf: number, id: number): void {
  const site = !isBroadcast()
  const points = (): ChainCounts['points'] => useTv.getState().chains[pubkey]?.points ?? []
  const put = (next: ChainCounts['points']): void => useTv.setState({ chains: { ...useTv.getState().chains, [pubkey]: { pubkey, points: next } } })
  if (!countDue(points(), asOf, site)) return
  put(askedAt(points(), asOf))
  const waiting = (): boolean => points().some((p) => p.at === asOf && p.n === null)
  // One at a time: two asks of one chain would read its kept head at once. One let go meanwhile (a later tape) is not asked.
  tickerQueue = tickerQueue.then(async () => {
    if (id !== run || !waiting()) return
    const hour = Math.floor(Date.now() / 3_600_000)
    if (!tickerReader || tickerReader.hour !== hour || tickerReader.site !== site) tickerReader = { hour, site, reader: new Reader(askWithin, countWithin, site ? SITE_TICKER_BUDGET : TICKER_BUDGET) }
    if (tickerList !== tickerListUsed) { tickerTallies = newTallyCache(); tickerListUsed = tickerList }
    const n = await countChainAt(tickerReader.reader, tickerTallies, pubkey, asOf, { census: useTv.getState().census, list: tickerList, shared: tickerList ? tallies : null, keep: site ? SITE_TICKER_CHAINS_KEPT : TICKER_CHAINS_KEPT })
    if (id === run) put(answeredAt(points(), asOf, n))
  }).catch(() => { /* no relay answered: no line */ })
}

/** Count an avatar's chain for the ticker as of `asOf`, as a shot opening does, for tests: resolves once it is counted (or skipped). */
export function countChainForTest(pubkey: string, asOf: number): Promise<void> {
  needChain(pubkey, asOf, run)
  return tickerQueue
}

/**
 * Where a shot's avatar is first seen: where it stood before its first
 * action, or, when that action is a jump (a hyperjump, a spawn, a change of
 * plane), where it lands. A jump is a cut, never a fly-over (review of #370).
 */
export function shotOpening(shot: Shot): { position: Position; plane: number } {
  const first = shot.beats[0]
  return isJump(first) ? { position: first.action.position, plane: first.action.plane } : first.from
}

/** The tunnel's camera: close beside the rider, the streaks all round it. */
const WARP_FRAMING: Framing = { from: 7, to: 5, polar: 1.25, name: 'close', view: 'side', sun: false, spin: 1 }
/** The line's camera: over the two blocks, pulling back as the rider goes ("zoom out"). */
const LINE_FRAMING: Framing = { from: 16, to: 26, polar: 0.75, name: 'wide', view: 'above', sun: false, spin: 1 }

/**
 * A hyperjump's two blocks. B is where it landed, from its own `C`, always
 * exact. A is its `from_height` block: B itself on a ride to the block it
 * left (review of #379); else exact from the stop index once that height is
 * loaded; before then, where the rider stood (`c`), which on a chained ride
 * is A's coordinate itself and on a first ride the spot it boarded from.
 * Which of the two cannot be told from the event: `as_of` should mark a
 * first ride, but older clients put it on every ride (18 of the 19 on the
 * relay carry it), so a `c` is never named as block A.
 */
export function rideEnds(b: Beat): { from: RideEnd; to: RideEnd } {
  const a = b.action
  const to: RideEnd = { position: a.position, plane: a.plane, height: a.toHeight ?? 0, exact: true }
  if (a.fromHeight === a.toHeight) return { from: to, to }
  const stop = a.fromHeight !== undefined ? getStopByHeight(a.fromHeight) : undefined
  const at = stop ? coordToXyz(stopCoordExact(stop)) : null
  const from: RideEnd = at
    ? { position: { x: at.x, y: at.y, z: at.z }, plane: at.plane, height: a.fromHeight ?? 0, exact: true }
    : { position: b.from.position, plane: b.from.plane, height: a.fromHeight ?? 0, exact: false }
  return { from, to }
}

/** The zoom that holds both blocks within FIT_CELLS, and the point halfway between them. */
export function rideView(from: Position, to: Position): { centre: Position; scaleExp: number } {
  const span = (u: bigint, v: bigint): bigint => (u > v ? u - v : v - u)
  const extent = [span(from.x, to.x), span(from.y, to.y), span(from.z, to.z)].reduce((p, q) => (q > p ? q : p))
  let exp = 0
  while ((extent >> BigInt(exp)) > BigInt(FIT_CELLS) && exp < MAX_SCALE_EXP) exp++
  return { centre: { x: (from.x + to.x) / 2n, y: (from.y + to.y) / 2n, z: (from.z + to.z) / 2n }, scaleExp: exp }
}

/** The tunnel is over: cut to the two blocks and the line between them. */
function lineUp(jump: TvJump, now: number): void {
  const { centre, scaleExp } = rideView(jump.from.position, jump.to.position)
  useTv.setState({ jump: { ...jump, phase: 'line' }, scaleExp, framing: LINE_FRAMING, cutAt: now })
  frame(centre, jump.to.plane, scaleExp)
}

/**
 * When an avatar was born, for a shot that does not open with its spawn: as
 * it was, except a spawn that never played (its shot cut short before it, by
 * a cue) leaves it whole rather than held at nothing for good.
 */
function bornAfter(was: TvAvatar | undefined): number | undefined {
  return was?.born === Infinity ? undefined : was?.born
}

/** The ride is over: cut to the rider at B, for the rest of the shot. */
function land(shot: Shot, now: number): void {
  const s = useTv.getState()
  const opening = shotOpening(shot)
  // Where the zoom plan is when the ride ends, as it goes on from there.
  const scaleExp = scaleAt(zoom, shot.prelude ?? 0) ?? fitScale(shot.beats)
  const was = s.avatars[shot.pubkey]
  useTv.setState({
    jump: null,
    scaleExp,
    framing: shotFraming(shot.id),
    cutAt: now,
    avatars: { ...s.avatars, [shot.pubkey]: { position: opening.position, plane: opening.plane, at: shot.start, from: was && was.plane === opening.plane ? was.position : undefined, born: bornAfter(was), path: [opening.position] } },
  })
  frame(opening.position, opening.plane, scaleExp)
}

/** How many bag outlines stay in the world at once; the oldest go first. */
const BOXES_KEPT = 12
/** A located bag's box is framed this many powers of two under its own size: about 8 cells across. */
const BOX_FIT = 3

/**
 * Whether a hint box can be shown in the world: one box too uneven to frame
 * (a side more than 2^5 times another) plays in the inset instead, as a bag
 * with no hint does (review of #371).
 */
export function placeable(hint: HintBox | null): hint is HintBox {
  if (!hint) return false
  return Math.max(...hint.heights) - Math.min(...hint.heights) <= 5
}

/** The centre of a hint box: its base plus half of each side. */
export function boxCentre(hint: HintBox): Position {
  const half = (h: number): bigint => (h === 0 ? 0n : 1n << BigInt(h - 1))
  return { x: hint.base.x + half(hint.heights[0]), y: hint.base.y + half(hint.heights[1]), z: hint.base.z + half(hint.heights[2]) }
}

/**
 * A segment for a tape item (director TapeItem). A bag whose hint box says
 * where it is is shown there, the camera out far enough to hold the box; one
 * that does not is never placed (its region is the secret), and plays in an
 * inset over the last picture, as an object and a comment do (TvScreen).
 */
function beginSegment(shot: Shot, now: number): void {
  const s = useTv.getState()
  const item = shot.item
  const located = item?.kind === 'bag' && placeable(item.hint) ? item.hint : null
  // A flare: where it burns, its hundred gibsons in the picture.
  const flare = item?.kind === 'flare' ? item : null
  const scaleExp = located ? Math.max(0, Math.max(...located.heights) - BOX_FIT) : flare ? FLARE_TV_SCALE : s.scaleExp
  zoom = []
  useTv.setState({
    shot,
    played: 0,
    tapeTime: shot.start,
    scaleExp,
    skipped: s.shot && shot.start > s.shot.end ? shot.start - s.shot.end : 0,
    meanwhile: s.shot !== null && shot.start < s.shot.end,
    status: 'playing',
    cutAt: now,
    jump: null,
    ...(located ? { framing: { from: 26, to: 18, polar: 0.6, name: 'wide' as const, view: 'above' as const, sun: false, spin: 1 as const }, boxes: [...s.boxes.filter((b) => b.id !== shot.id), { id: shot.id, hint: located }].slice(-BOXES_KEPT) } : {}),
  })
  shotBegan = now
  if (located) frame(boxCentre(located), located.plane, scaleExp)
  if (flare) frame({ x: flare.position.x, y: flare.position.y + 45n, z: flare.position.z }, flare.plane, scaleExp)
}

/** The zoom a flare is framed at on TV: its column whole in the picture. */
export const FLARE_TV_SCALE = 2

function beginShot(shot: Shot, now: number, id: number): void {
  // BUILDING candidates that cannot play (their layer not accepted, or not a TERRAIN shot) taken out, so they hold the trip on screen not a moment;
  // a shot of nothing else is never on air.
  if (shot.kind === 'trip' && !pruneStays(shot, (b) => stayPlays(b, isTerrainShot(shot)))) return
  // On screen from here: a TERRAIN read-ahead still under way for it never prunes it now (store/useTvTerrain.ts).
  tvTerrainShotBegins(shot)
  dwell.onScreen(shot.pubkey, now)
  needChain(shot.pubkey, shotOpensAt(shot), id)
  if (shot.item) { beginSegment(shot, now); return }
  const s = useTv.getState()
  // A hyperjump's ride opens where the rider stood, in the tunnel (tick plays the rest).
  const ride = shot.prelude ? rideEnds(shot.beats[0]) : null
  const opening = ride ? shot.beats[0].from : shotOpening(shot)
  // A TERRAIN shot (lib/tv/terrainShot.ts) plays at a block's zoom, close, with the blocks round its avatar drawn.
  const terrain = ride === null && isTerrainShot(shot)
  // The zoom follows the moves (lib/tv/zoom.ts): it opens at the first span's.
  zoom = terrain ? [] : zoomPlan(shot.beats, shot.offsets, shot.length, shot.prelude ?? 0)
  const scaleExp = terrain ? TERRAIN_SCALE_EXP : zoom[0]?.scaleExp ?? fitScale(shot.beats)
  const before = s.shot
  // Straight on from the shot before: the same avatar, picking up where it
  // stopped, at the same zoom. Anything else is a cut, with static. The zoom
  // compared is the one on screen as the last shot ended (where its plan, or
  // its last step in, left it) against the one this shot opens at (its first
  // span's), not either trip's whole path: so a trip the director cut at
  // MAX_SHOT_S goes straight on when its nudges carry on at the same zoom,
  // and a new shot that opens at another zoom is a cut, not a jump of the
  // zoom under a continuing camera (review of #470).
  const was = s.avatars[shot.pubkey]
  // Only after a trip: a segment's author is not where its camera was (review of #371).
  const continues = ride === null && before !== null && before.kind === 'trip' && before.pubkey === shot.pubkey && was !== undefined &&
    was.plane === opening.plane && cells(was.position, opening.position, scaleExp) <= 1 && scaleExp === s.scaleExp &&
    // Into or out of TERRAIN is a cut: its camera is its own.
    terrainOn(s) === terrain
  const skipped = before && shot.start > before.end ? shot.start - before.end : 0
  useTv.setState({
    shot,
    played: 0,
    // A shot opening on a BUILDING beat opens a second before its layer, so its burst plays with the beat (lib/tv/director.ts shotOpensAt).
    tapeTime: shotOpensAt(shot),
    scaleExp,
    // A shot that follows straight on keeps its camera: a new framing would be a cut.
    framing: ride ? WARP_FRAMING : continues ? { ...s.framing, from: s.framing.to } : terrain ? terrainFraming(shot.id) : shotFraming(shot.id),
    jump: ride ? { phase: 'warp', ...ride } : null,
    terrain: terrain ? { ...terrainCameraFor(shot, continues), shot: shot.id } : null,
    skipped: continues ? 0 : skipped,
    meanwhile: before !== null && !continues && shot.start < before.end,
    status: 'playing',
    ...(continues ? {} : { cutAt: now }),
    // Facing kept across the cut: from where it was last seen, or as it was.
    avatars: { ...s.avatars, [shot.pubkey]: { born: shot.beats[0]?.action.type === 'spawn' ? Infinity : bornAfter(was), position: opening.position, plane: opening.plane, at: shot.start, from: was && was.plane === opening.plane && (was.position.x !== opening.position.x || was.position.y !== opening.position.y || was.position.z !== opening.position.z) ? was.position : was?.from, path: continues && shot.beats[0]?.action.type !== 'spawn' ? pathAfter(was, opening.position, opening.plane) : [opening.position] } },
  })
  shotBegan = now
  frame(opening.position, opening.plane, scaleExp)
}

/**
 * The census, read at or after `minReadAt` (unix s): the one in hand when it
 * is, else the one being read, else a new read of what is new since the one
 * in hand (lib/tv/stats loadCensus). A tape's first shot and a count share
 * it, so TV coming on and counting read it once (review of #537).
 */
async function freshCensus(minReadAt: number): Promise<Census> {
  for (let tries = 0; ; tries++) {
    const have = useTv.getState().census
    if (have && have.readAt >= minReadAt) return have
    if (!censusLoad) {
      censusLoad = loadCensus(askWithin, have).then((c) => { useTv.setState({ census: c }); return c })
      censusLoad.then(() => { censusLoad = null }, () => { censusLoad = null })
    }
    const c = await censusLoad
    if (c.readAt >= minReadAt || tries > 0) return c
  }
}

/** Ask for the profiles of every key the counts could show or count, that no answer has come for. Never throws. */
function askProfiles(keys: string[]): void {
  try {
    const p = useProfiles.getState()
    for (const pk of keys) if (p.profiles[pk] === undefined) p.request(pk)
  } catch { /* no page to ask from (tests) */ }
}

/**
 * Count the boards, as of the hour it is now (lib/tv/cyberspaceStats), unless
 * this hour is already counted (TV off and on again counts nothing again).
 * The census is the one TV read when it came on, or what is new since; the
 * rest is counted without reading whole chains (lib/tv/chainTally,
 * countByTally), what earlier counts read kept (tallies). The profiles of everyone a board could name or count are asked for, and a
 * break holds for them (PROFILE_HOLD_MS). A read no relay answers leaves the
 * last counts as they were. Nothing at all where this TV does not count
 * (statsOn: the site, with STATS_ON_SITE off).
 */
async function countBoards(id: number): Promise<void> {
  if (!statsOn(isBroadcast())) return
  const hour = asOfHour(Date.now() / 1000)
  if (snapshot && snapshot.asOf >= hour) return
  if (countingRun === id || id !== run || performance.now() - countedAt < STATS_RETRY_MS) return
  countingRun = id
  countedAt = performance.now()
  try {
    const census = await freshCensus(hour)
    if (id !== run) return
    // Version 1 hops not on the list do not count. The list is loaded here, so only a TV that counts pays for
    // it. If it does not load, or is empty (a core older than the census), count without it: an empty list would
    // wrongly cut every old chain.
    const listed = await loadV1HopList().catch(() => null)
    if (listed?.size) tickerList = listed
    if (id !== run) return
    const reader = new Reader(askWithin, countWithin)
    try {
      const off = statsFilter()
      const snap = await countByTally(reader, census, hour, listed?.size ? listed : null, tallies, (pk) => off.isAgent(pk) || off.hidden!(pk))
      if (id !== run) return
      snapshot = snap
    } finally {
      lastMeter = reader.meter
    }
    profilesAskedAt = profilesAgainAt = performance.now()
    askProfiles(keysToKnow(snapshot!))
  } catch {
    // No relay answered: the last counts stand, and the next break asks again.
  } finally {
    if (countingRun === id) countingRun = -1
  }
}

/**
 * Who a break leaves out, read as it comes on: agents by their kind 0; keys
 * whose kind 0 no answer has come about (undefined in the profile store: not
 * guessed humans, review of #537); and whoever this viewer has blocked.
 */
function statsFilter(): StatsFilter {
  const profiles = useProfiles.getState().profiles
  const blocked = useMutes.getState().muted.pubkeys
  return { isAgent: (pk) => isAgentProfile(profiles[pk]), isKnown: (pk) => profiles[pk] !== undefined, hidden: (pk) => blocked.has(pk) }
}

/**
 * A CYBERSPACE STATS break, if one is due and may start now (breakMayStart):
 * on screen, and true. Counts older than the hour are counted again
 * meanwhile, the old ones shown until the new are in; with none yet, it
 * waits for them, and then for the profiles that say who is an agent
 * (PROFILE_HOLD_MS). One asked for by the address (/tv?stats=<id>) plays as
 * soon as its counts and those profiles are in, over the gaps.
 */
function statsBreak(now: number, s: TvState, id: number): boolean {
  if (now < statsDue || s.ad !== null || explainerBusy()) return false
  const forced = forcedStats !== null
  if (!snapshot || asOfHour(Date.now() / 1000) > snapshot.asOf) void countBoards(id)
  if (!snapshot) return false
  // The longest a break runs, for the clock: a board is only counted out once one may start.
  const longest = AD_IN_MS + BEATS.ranking.end * 1000
  const clock = { now, due: statsDue, playing: s.status === 'playing', busy: false, adDue, adEndedAt, explainerDue: explainerDue(), explainerEndedAt: explainerEndedAt(), length: longest }
  if (!forced && !breakMayStart(clock)) return false
  // Who is an agent is in each key's kind 0: hold for the answers, up to PROFILE_HOLD_MS, asking again now and then.
  const filter = statsFilter()
  const keys = keysToKnow(snapshot)
  if (!profilesSettled(keys, filter.isKnown!, profilesAskedAt, now)) {
    if (now - profilesAgainAt >= PROFILES_AGAIN_MS) { profilesAgainAt = now; askProfiles(keys) }
    return false
  }
  const board = nextBoard(snapshot, filter, lastBoard, forcedStats)
  forcedStats = null
  if (!board) { statsDue = now + STATS_RETRY_MS; return false }
  lastBoard = board.id
  useTv.setState({ stats: { at: now, board }, shot: null, jump: null, played: 0, cutAt: now })
  dwell.onScreen(null, now)
  return true
}

/** How many times TV has picked up after an announcement: a shot's place kept while hidden is not put back across one. */
let holds = 0

/**
 * TV picks up after an UPGRADE ANNOUNCEMENT that held it `heldMs` (store/
 * useTvAnnounce): every clock here moves on by that, so the shot on screen
 * plays on from the beat and the framing it stopped at, a spot or a
 * CYBERSPACE STATS board from its scene, LATER or MEANWHILE from where it
 * was, and none of it counts toward a break being due, the gaps between
 * them, or anyone's screen time (lib/tv/dwell).
 */
function resumeTv(heldMs: number, now: number): void {
  if (!(heldMs > 0)) return
  holds++
  // Only what began before the hold: a retune under it (END OF TAPE's,
  // the stream's NO SIGNAL) began its own clocks then, which held nothing.
  const from = now - heldMs
  const on = (t: number): number => (t < from ? t + heldMs : t)
  shotBegan = on(shotBegan)
  adDue += heldMs
  adEndedAt += heldMs
  statsDue += heldMs
  statsEndedAt += heldMs
  dwell.hold(heldMs)
  const s = useTv.getState()
  useTv.setState({
    cutAt: on(s.cutAt),
    ad: s.ad ? { ...s.ad, at: on(s.ad.at) } : null,
    stats: s.stats ? { ...s.stats, at: on(s.stats.at) } : null,
  })
}

function tick(id: number): void {
  if (id !== run) return
  const t = tape
  const now = performance.now()
  let s = useTv.getState()
  if (dwell.playable(queue, now) < QUEUE_LOW) void readMore(id, t)
  // An UPGRADE ANNOUNCEMENT (store/useTvAnnounce) stops everything where it
  // is, the explainer and the breaks too: nothing here moves until it is
  // over, and then every clock moves on by the time it held (resumeTv).
  if (announceTick(now, resumeTv)) return
  s = useTv.getState()
  // An explainer (lib/tv/explainer) plays over whatever the tape is doing,
  // the live picture in its corner: its own clock, never over the spot.
  // A CYBERSPACE STATS break is a break like a spot, to an explainer.
  explainerTick(now, { playing: s.status === 'playing', ad: s.ad !== null || s.stats !== null, adEndedAt: Math.max(adEndedAt, statsEndedAt) })
  // A commercial on screen: nothing from the tape plays under it ("No
  // cyberspace actions play in the bg while the hosaka ad plays"). The tape
  // picks up where it was, after a cut.
  if (s.ad) {
    // The spot's own clock starts after the cut into it (review of #384).
    if (now - s.ad.at < AD_IN_MS + adLength(adById(s.ad.id)) * 1000) return
    // Over: the next shot starts in this same tick, so the way back is one cut, not two.
    adDue = now + adEveryMs(isBroadcast())
    adEndedAt = now
    useTv.setState({ ad: null, shot: null, cutAt: now })
    s = useTv.getState()
  }
  // A CYBERSPACE STATS break on screen: the same, on its own clock.
  if (s.stats) {
    if (now - s.stats.at < AD_IN_MS + statsLength(s.stats.board) * 1000) return
    statsDue = now + statsEveryMs(isBroadcast())
    statsEndedAt = now
    useTv.setState({ stats: null, shot: null, cutAt: now })
    s = useTv.getState()
  }
  scanTick(s)
  censusWhenIdle()
  // TERRAIN: the blocks round the shots coming read ahead, and the chunks the TERRAIN shot on screen draws (store/useTvTerrain.ts).
  tvTerrainTick(useTv.getState(), queue)
  // A block made while TV is on takes that person off the air at once:
  // their queued shots, the shot on screen, their avatar and their ticker
  // lines (review of #464, S6). Read every tick, since the tape was read
  // before the block.
  const blocked = useMutes.getState().muted.pubkeys
  let offAir = false
  if (blocked.size > 0) {
    queue = queue.filter((q) => !blocked.has(q.pubkey))
    offAir = s.shot !== null && blocked.has(s.shot.pubkey)
    if (offAir || Object.keys(s.avatars).some((pk) => blocked.has(pk)) || s.arrivals.some((a) => blocked.has(a.pubkey)) || s.reactions.some((r) => blocked.has(r.pubkey))) {
      const avatars = Object.fromEntries(Object.entries(s.avatars).filter(([pk]) => !blocked.has(pk)))
      useTv.setState({ avatars, arrivals: s.arrivals.filter((a) => !blocked.has(a.pubkey)), reactions: s.reactions.filter((r) => !blocked.has(r.pubkey)) })
      s = useTv.getState()
    }
  }
  // One pubkey has held the screen its time (lib/tv/dwell): on to someone
  // else's shot now, cutting this one short, when the tape has one ready.
  const moveOn = s.shot !== null && dwell.moveOn(queue, now)
  if (s.shot === null || offAir || (now - shotBegan) / 1000 >= s.shot.length || moveOn) {
    // A break, when one is due: between shots, never across one. Not while
    // an explainer is getting ready or on, nor close after one: it waits.
    if (now >= adDue && s.status === 'playing' && !explainerBusy() && now - explainerEndedAt() >= EXPLAINER_AD_GAP_MS && now - statsEndedAt >= STATS_GAP_MS) {
      const spot = nextAd(lastAd)
      lastAd = spot.id
      // The music plays on under the spot (2026-10-20: "setto of basspistol
      // says we don't have to mute the music while my hosaka ad plays").
      // holdMusicForAd is for a spot's own music (an explainer's holdMusic).
      useTv.setState({ ad: { at: now, id: spot.id }, shot: null, jump: null, played: 0, cutAt: now })
      dwell.onScreen(null, now)
      return
    }
    // A CYBERSPACE STATS break, when one is due: between shots too, never across one.
    if (statsBreak(now, s, id)) return
    // Arrivals and reactions take no screen time: each is a line on the
    // ticker. A resting pubkey's shots are passed over (lib/tv/dwell), or,
    // with no one else queued, play on while the tape is read for someone.
    const pick = dwell.pick(queue, now)
    // A tape's first shot waits on TUNING for what it shows (firstShotReady).
    if ('play' in pick && s.status === 'tuning' && !firstShotReady(queue[pick.play], now)) return
    const taken = queue.splice(0, 'play' in pick ? pick.play + 1 : queue.length)
    const next = 'play' in pick ? taken.pop() : undefined
    for (const q of taken) { if (q.kind === 'arrival') arrive(q); else if (q.kind === 'reaction') react(q) }
    if (next) {
      beginShot(next, now, id)
      // The ticker's numbers once a picture is up, not before: every bag and
      // object, megabytes, read ahead of the tape's first questions on the
      // same sockets held TUNING for seconds. Again on a new tape if they
      // did not come. And the next tape's start, picked ahead: first, as
      // it is one small question and the census is megabytes. And the
      // UPGRADE ANNOUNCEMENTs of the week: once a run, after the picture too.
      if (censusTape !== t) {
        censusTape = t
        pickNextStart()
        listenForAnnouncements()
        // Beacon flares lit, cued as they are heard (store/useTvFlares.ts).
        listenForFlares()
        // The census once the scan has nothing under way (censusWhenIdle):
        // megabytes on the canonical relay's one socket, read while the
        // first shot's bags were asked for, held those answers past their
        // 8 s and the shards never came (measured 2026-12-02).
        if (!useTv.getState().census) censusWanted = true
      }
      return
    }
    // The relays stopped answering mid-tape: say so over the last picture
    // rather than holding on it in silence. A read that answers plays on.
    if (failures >= NO_SIGNAL_AFTER && s.status === 'playing') useTv.setState({ status: 'no-signal' })
    if (reader?.caughtUp && readingTape !== t && s.status !== 'end') {
      useTv.setState({ status: 'end', shot: null, jump: null, cutAt: now })
      // Only if END OF TAPE is still what is on screen: anything played since
      // (a cued item) is not cut off by a retune.
      setTimeout(() => { if (live(id, t) && useTv.getState().status === 'end') void tune(id) }, END_HOLD_MS)
    }
    return
  }
  const elapsed = (now - shotBegan) / 1000
  // A hyperjump's ride: the tunnel, the line, then the rider at B. No beat
  // plays during it (the director put them all after it).
  if (s.jump) {
    if (s.jump.phase === 'warp' && elapsed >= JUMP_WARP_S) lineUp(s.jump, now)
    else if (s.jump.phase === 'line' && elapsed >= JUMP_S) land(s.shot, now)
    return
  }
  let played = s.played
  let avatars = s.avatars
  let tapeTime = s.tapeTime
  const terrainShot = terrainOn(s)
  while (played < s.shot.beats.length && s.shot.offsets[played] <= elapsed) {
    const b = s.shot.beats[played]
    played++
    // A BUILDING beat plays only once the TV terrain reader accepted its layer, in the TERRAIN scene; any other is passed over.
    if (b.stay && !stayPlays(b, terrainShot)) continue
    avatars = { ...avatars, [b.pubkey]: afterBeat(avatars[b.pubkey], b, performance.now()) }
    tapeTime = b.at
  }
  // The zoom, where the plan has it now (lib/tv/zoom.ts), re-anchored on the
  // avatar so it stays where render space is exact. In one power of two a
  // tick at most: a long zoom in steps faster than the tick, and a late tick
  // jumped several (review of #470); stepping in later is only ever wider
  // than the plan, so no move outruns the frame. Out at once: a zoom out is
  // never late for the move it makes room for.
  const planned = s.shot.kind === 'trip' ? scaleAt(zoom, elapsed) : null
  const want = planned !== null && planned < s.scaleExp ? s.scaleExp - 1 : planned
  const zoomed = want !== null && want !== s.scaleExp
  if (played === s.played && !zoomed) return
  const scaleExp = zoomed ? want : s.scaleExp
  useTv.setState(zoomed ? { played, avatars, tapeTime, scaleExp } : { played, avatars, tapeTime })
  // Keep the subject near the anchor: render space is only exact near it.
  const at = avatars[s.shot.pubkey]
  const cs = useCyberspace.getState()
  if (at && (zoomed || at.plane !== cs.anchorPlane || cells(at.position, cs.anchor, scaleExp) > REANCHOR_CELLS)) frame(at.position, at.plane, scaleExp)
}

/** Where the next tape starts, picked ahead (pickNextStart): kept on the device, so a return visit plays at once. */
export const NEXT_START_KEY = 'onosendai:tvNextStart'

/** The start picked ahead, used once: null when there is none (or no storage, or it is not a second gone by since the floor: V2_EPOCH, or the address's start), and a new random start is asked for. */
export function takeNextStart(floor: number = startFloor()): number | null {
  try {
    const t = Number(localStorage.getItem(NEXT_START_KEY))
    localStorage.removeItem(NEXT_START_KEY)
    return Number.isInteger(t) && t >= floor && t <= Date.now() / 1000 ? t : null
  } catch { return null }
}

/**
 * The earliest a tape may start: the address's /tv?start=YYYYMMDDHH (UTC) when
 * it gives one (lib/tv/tape.ts parseStartFloor), else V2_EPOCH. Read each
 * time, so every tape on the page keeps to it, not just the first.
 */
export function startFloor(search: string = typeof location === 'undefined' ? '' : location.search): number {
  return parseStartFloor(search) ?? V2_EPOCH
}

/**
 * The next tape's random start, picked now, while a picture is up, rather
 * than while TUNING: the same pick (randomStart), only earlier. A read no
 * relay answers leaves none, and the next tape asks as before.
 */
function pickNextStart(): void {
  randomStart(startFloor(), askTapeWithin).then((t) => {
    try { if (t !== null) localStorage.setItem(NEXT_START_KEY, String(t)) } catch { /* no storage: asked for when needed */ }
  }, () => {})
}

/** Pick a random event, and play from it: a new tape, nothing of the last one kept. */
async function tune(id: number): Promise<void> {
  if (id !== run) return
  const t = ++tape
  reader = null
  // Block layers play only where TERRAIN plays on TV (store/useTvTerrain.ts tvTerrainOn): off on the stream until it is measured.
  const terrain = tvTerrainOn()
  director = new Director(terrain ? { near: makeLayerNear() } : {})
  queue = []
  retryAt = 0
  failures = 0
  // A retune cutting a commercial short counts as one played: the next is adEveryMs on.
  // And it ended: an explainer keeps its gap from it (review of #471).
  if (useTv.getState().ad) { adDue = performance.now() + adEveryMs(isBroadcast()); adEndedAt = performance.now() }
  // A break cut short likewise.
  if (useTv.getState().stats) { statsDue = performance.now() + statsEveryMs(isBroadcast()); statsEndedAt = performance.now() }
  // A new tape shows only what it opens itself: the scan's memory stays, what it showed goes.
  looked = null
  dwell.onScreen(null, performance.now())
  prepared.clear()
  scanned.clear()
  holdSince = null
  newTapeTvTerrain()
  useTv.setState({ status: 'tuning', shot: null, played: 0, tapeTime: null, avatars: {}, arrivals: [], reactions: [], boxes: [], jump: null, terrain: null, ad: null, stats: null, skipped: 0, cutAt: performance.now(), found: {}, finds: [] })
  let from = takeNextStart()
  for (let attempt = 0; from === null; attempt++) {
    try {
      from = await randomStart(startFloor(), askTapeWithin)
      if (from === null) break
    } catch {
      // No relay answered: try again, and say so after a few.
      if (!live(id, t)) return
      if (attempt + 1 >= NO_SIGNAL_AFTER) useTv.setState({ status: 'no-signal' })
      await new Promise((r) => setTimeout(r, Math.min(RETRY_MAX_MS, RETRY_MS * 2 ** attempt)))
      if (!live(id, t)) return
    }
  }
  if (!live(id, t)) return
  // A floor (/tv?start=) can leave a stretch too quiet to pick from: play the newest move rather than say NO SIGNAL.
  if (from === null && startFloor() > V2_EPOCH) {
    try { from = await newestStart(askTapeWithin) } catch { /* no relay answered: NO SIGNAL, as before */ }
    if (!live(id, t)) return
  }
  if (from === null) { useTv.setState({ status: 'no-signal' }); return }
  useTv.setState({ status: 'tuning' })
  // From a shot's length before the event, so the trip it belongs to is
  // seen from its start rather than joined in the middle.
  reader = new TapeReader(Math.max(V2_EPOCH, from - MAX_SHOT_S), askTapeWithin, undefined, true, tvTerrainOn())
  void readMore(id, t)
}

/**
 * Where you were before TV took the camera, put back when it ends (review of
 * #370): the view, its anchor and zoom, the cursor, the pin, a place in a
 * chain's history, and whom you were spectating.
 */
interface Before {
  focus: CyberspaceSnapshot['focus']
  anchor: Position
  anchorPlane: CyberspaceSnapshot['anchorPlane']
  cursor: Position
  pin: CyberspaceSnapshot['pin']
  exploreIndex: number | null
  scaleExp: number
  focusReturnScale: CyberspaceSnapshot['focusReturnScale']
  farLook: number | null
  spectating: string | null
}
type CyberspaceSnapshot = ReturnType<typeof useCyberspace.getState>
let before: Before | null = null
/** The view as it is now, for OFF to put back; `spectating`, whoever was being watched. */
function viewNow(spectating: string | null): Before {
  const cs = useCyberspace.getState()
  return {
    focus: cs.focus, anchor: { ...cs.anchor }, anchorPlane: cs.anchorPlane, cursor: { ...cs.cursor }, pin: cs.pin,
    exploreIndex: cs.exploreIndex, scaleExp: cs.scaleExp, focusReturnScale: cs.focusReturnScale, farLook: cs.farLook, spectating,
  }
}
/** TV is saying it is on: what stands aside for it may end a view of its own, which is no other view taking over. */
let starting = false

/**
 * What TV asks of MAIN and the pad, told by store/mainOrView.ts (the MAIN or VIEW watcher, which App loads): this
 * module loads with the app's lightest ones (the newcomer view, the tutorial and the HUD import it), so it never loads
 * TERRAIN, portals or HOP HERE, with their watchers, itself.
 */
export interface TvMainHooks {
  /** MAIN past the tour (owner, 2026-12-03: only MAIN and VIEW): TERRAIN on, walking under it, not a tour step's TERRAIN. */
  inMain: () => boolean
  /** End MAIN quietly (TERRAIN off, the walk ended at your head, the zoom MAIN took given back). True when it ended. */
  leaveMain: () => boolean
  /** A portal is taking you. */
  portalEntering: () => boolean
  /** Let a held HOP HERE go, nothing sent. */
  releaseHopHold: () => void
}

/** Until the watcher says, nothing is MAIN: walking blocks TV as WALK always did. */
let hooks: TvMainHooks = { inMain: () => false, leaveMain: () => false, portalEntering: () => false, releaseHopHold: () => {} }

/** store/mainOrView.ts's word on MAIN, portals and HOP HERE. */
export function setTvMainHooks(h: TvMainHooks): void {
  hooks = h
}

/**
 * Why TV will not start now, or null when it can, in the words the menu's TV button shows (hud/TvScreen.tsx). Each
 * of these owns the camera or the screen, or has something on its way that TV's start would drop:
 *
 * | What | Why |
 * |---|---|
 * | a ride on a moving object | its one hop is made when contact ends; leaving the walk cancels it |
 * | MAIN with steps still landing (a closed segment, the open one, a fall) | MAIN ends as TV starts, and leaving the walk drops them |
 * | WALK, or TERRAIN on a tour step | the teaching list's WALK, unchanged |
 * | a hop being proved, a route running or paused, a HOSAKA job | TV would cover it, and its landing moves you under TV |
 * | hyperspace | the ride owns the camera |
 * | a placing session, or BUILD on the teaching list | the deploy cards own the screen |
 * | a deploy lined up or being sent | PLACE or CANCEL settles it first |
 * | a portal taking you | its hop and the walk it comes back to are its own |
 * | the /demo tour | the tour ends first (hud/DemoCoach.tsx watchTvFromTour) |
 */
export function tvBlocked(): string | null {
  const cs = useCyberspace.getState()
  if (useWalk.getState().riding) return 'Not while riding'
  if (cs.walking) {
    if (!hooks.inMain()) return 'Not during WALK'
    if (!walkIdle()) return 'Not while your last steps are landing'
  }
  if (moveInFlight(cs)) return 'Not while a hop is being proved'
  if (cs.transit !== null) return 'Not during hyperspace'
  const b = useBuilder.getState()
  if (b.active) return b.quiet ? 'Not while placing' : 'Not during BUILD'
  const sh = useShards.getState()
  if (sh.pending || sh.deployStatus === 'working') return 'Not while deploying'
  if (hooks.portalEntering()) return 'Not while a portal takes you'
  if (useDemo.getState().active) return 'Not during the tour'
  return null
}

export const useTv = create<TvState>((set, get) => ({
  on: false,
  status: 'tuning',
  shot: null,
  played: 0,
  tapeTime: null,
  avatars: {},
  cutAt: 0,
  skipped: 0,
  scaleExp: 0,
  framing: shotFraming(''),
  meanwhile: false,
  arrivals: [],
  reactions: [],
  found: {},
  finds: [],
  census: null,
  chains: {},
  boxes: [],
  jump: null,
  terrain: null,
  ad: null,
  stats: null,

  start: () => {
    if (get().on) return true
    if (tvBlocked() !== null) return false
    // A HOP HERE held: TV hears no keys, so the Enter let go would never reach it and a full bar would hop under TV.
    hooks.releaseHopHold()
    // From MAIN: MAIN ends quietly, as the VIEW key leaves it, so TV starts from your head and puts that back. TV off,
    // the watcher opens MAIN again.
    if (hooks.inMain() && !hooks.leaveMain()) return false
    const cs = useCyberspace.getState()
    before = viewNow(cs.spectate?.pubkey ?? null)
    if (cs.spectate) stopSpectating()
    run++
    scanner = newScanner()
    // TERRAIN's blocks round the avatars on tape: TV's own reader and worker (store/useTvTerrain.ts).
    startTvTerrain()
    dwell = new Dwell(dwellLimits(isBroadcast()))
    starting = true
    try { set({ on: true }) } finally { starting = false }
    // What stood aside for TV took a view of its own away with it (the tutorial's Cyber City card): OFF comes back to the
    // view under that, and the card opens its own again (store/useTutorial.ts comeBack).
    if (useCyberspace.getState().focus !== cs.focus && !before.spectating) before = viewNow(null)
    adDue = performance.now() + adEveryMs(isBroadcast())
    adEndedAt = -Infinity
    startExplainers(performance.now())
    startAnnouncements()
    // The stream's reload for a new version waits for a song's end with nothing of TV's own on.
    watchForSelfUpdate(() => { const st = get(); return st.on && st.ad === null && st.stats === null })
    forcedStats = forcedBoard(typeof window !== 'undefined' && window.location ? window.location.search : '')
    lastBoard = null
    statsEndedAt = -Infinity
    countedAt = -Infinity
    // Where this TV does not count (statsOn), no break is ever due.
    statsDue = !statsOn(isBroadcast()) ? Infinity : performance.now() + (forcedStats ? STATS_FORCED_MS : statsFirstMs(isBroadcast()))
    // In the tap that turned TV on, where a browser lets sound start.
    startMusic()
    startWatching()
    const id = run
    timer = setInterval(() => tick(id), TICK_MS) as unknown as number
    void tune(id)
    // The boards' counts: after the tape's own first reads, or at once for a board asked for by name.
    if (statsOn(isBroadcast())) statsTimer = setTimeout(() => { statsTimer = null; void countBoards(id) }, forcedStats ? 0 : STATS_LOAD_DELAY_MS)
    return true
  },

  retune: () => {
    if (get().on) void tune(run)
  },

  stop: () => {
    if (!get().on) return
    run++
    tape++
    if (timer !== null) clearInterval(timer)
    timer = null
    if (statsTimer !== null) clearTimeout(statsTimer)
    statsTimer = null
    statsDue = Infinity
    reader = null
    director = null
    queue = []
    scanner?.stop()
    censusWanted = false
    keyWorker?.close()
    keyWorker = null
    scanner = null
    stopTvTerrain()
    looked = null
    prepared.clear()
    scanned.clear()
    holdSince = null
    keptBags.clear()
    stopAnnouncements()
    // The flare listener goes with TV (store/useTvFlares.ts); the next TV plays the newest burning then.
    stopTvFlares()
    stopExplainers()
    stopMusic()
    stopWatching()
    set({ on: false, shot: null, played: 0, tapeTime: null, avatars: {}, arrivals: [], reactions: [], found: {}, finds: [], chains: {}, boxes: [], jump: null, terrain: null, ad: null, stats: null, status: 'tuning' })
    // A tap on an avatar during TV is not a request for its card afterwards.
    usePersonCard.getState().close()
    const cs = useCyberspace.getState()
    const was = before
    before = null
    const tvFocus = cs.focus?.label === TV_FOCUS_LABEL
    if (was && (was.focus !== null || was.exploreIndex !== null) && !was.spectating) {
      // A view or a place in history: put back whole, in one write. Ending
      // TV's view first (clearFocus) left the focus empty for a moment, and
      // a view's own watchers took that for RETURN: the Nearby list popped
      // open and lost its way back (review of #370, round 2).
      if (tvFocus) {
        useCyberspace.setState({
          focus: was.focus, anchor: was.anchor, anchorPlane: was.anchorPlane, exploreIndex: was.exploreIndex,
          pin: was.pin, cursor: was.cursor, scaleExp: was.scaleExp, focusReturnScale: was.focusReturnScale, farLook: was.farLook,
        })
      }
    } else {
      // At your head (or spectating): the anchor is wherever your head is
      // now, which clearFocus works out.
      // Not over a view that ended TV (Back onto the tour, say): it keeps the
      // zoom and the cursor it chose (review of #370, round 3). Before TV's
      // first shot nothing has taken the view, so a spectation is resumed
      // then too (round 4).
      if (tvFocus) cs.clearFocus()
      if (was && (tvFocus || cs.focus === null)) {
        useCyberspace.setState({ pin: was.pin, cursor: was.cursor, scaleExp: was.scaleExp, focusReturnScale: was.focusReturnScale, farLook: was.farLook })
        if (was.spectating) void spectate(was.spectating)
      }
    }
    // The stream keeps its address: it reloads onto TV (below), never onto the app.
    if (isBroadcast()) return
    try {
      if (isTvPath(window.location.pathname)) {
        if ((window.history.state as Record<string, unknown> | null)?.[PUSHED]) window.history.back()
        else window.history.replaceState(null, '', '/')
      }
    } catch { /* no history here */ }
  },
}))

// Whether TV is on, for store/useCeremony, which may not import this module (store/tvOn.ts).
setTvOn(useTv.getState().on)
useTv.subscribe((s) => setTvOn(s.on))

/** TV from a button: on a new history entry of its own, so Back leaves it. */
export function startTvInPlace(): void {
  // A /C/ link's view ends first, as the tour's start does (useDemo
  // startTourInPlace): its ending puts / in place of its own address, which
  // after the push would be TV's entry.
  if (useCoordRoute.getState().label !== null && useCyberspace.getState().focus) useCyberspace.getState().clearFocus(true)
  if (!useTv.getState().start() || !useTv.getState().on) return
  try { window.history.pushState({ [PUSHED]: 1 }, '', TV_PATH) } catch { /* no history here */ }
}

/** Whether an address is TV's. */
export function isTvPath(pathname: string): boolean {
  return /^\/tv\/?$/i.test(pathname)
}

// Any other view taking over (a VIEW, a spectation, a /C/ link) ends TV:
// the camera is no longer TV's to point.
useCyberspace.subscribe((st, prev) => {
  if (starting || !useTv.getState().on || st.focus === prev.focus) return
  if (st.focus?.label !== TV_FOCUS_LABEL) useTv.getState().stop()
})

// The stream is TV or nothing (lib/tv/broadcast): TV going off there, for
// whatever reason, reloads it onto TV again.
useTv.subscribe((st, prev) => {
  if (prev.on && !st.on && isBroadcast()) reloadBroadcast()
})
