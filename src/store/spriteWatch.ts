/**
 * spriteWatch.ts - the sprites you WATCH and the ones you have seen, on this device (owner, 2026-12-19: "how should
 * we handle 'bookmarking' a sprite?... is there a way to visualize how far a sprite has traveled since you bookmarked
 * it?", and "WATCH sounds good. proceed"). The rules are lib/sprites/watch.ts.
 *
 * KEPT HERE FIRST, and on your other devices through your private player record (store/playerSync.ts: sealed to you,
 * nothing readable on the relay; adoptSprites merges another device's copy in). A mark is a sprite's id (which names
 * it for ever, DECK-0011 §4), when WATCH was pressed, the block it was following then and where it was.
 *
 * KEPT PER IDENTITY IN INDEXEDDB, as the other per-npub records (store/useLadder.ts, store/craftMarks.ts): one record
 * per pubkey, `onosendai:sprites2:<pubkey>`, through lib/kvStore.ts (the prefix is in its MOVED_PREFIXES). Nothing is
 * ever deleted but a watch the player takes off themselves.
 *
 * ONE STEP TO SAVE. The page holds the record parsed, and a change is made to that, at once. What is saved is the two
 * merged (lib/sprites/watch.ts mergeRecords): the record as the database has it at that moment and the page's, read
 * and written in one step no other tab can come between (kvStore kvUpdate). Never the page's own copy alone: a hidden
 * tab reads what the others changed only when it is shown, and would write their finds away. What the player asked for
 * is saved at once, what they did not (a find, a distance) a moment later in idle time, and the rest as the page hides.
 * Without the database it is localStorage, read and written on the spot.
 *
 * THE RECORD BEFORE. Until 2026-12-21 it was `onosendai:sprites:<pubkey>`. A build from then, still open in another tab,
 * keeps only the ids it knows, so it would drop every traveller the next time it saved. So the record moved to a name of
 * its own, and the old one is left as it is: never written, never removed. What it holds is merged in on every read
 * whose record does not carry the mark of its very text (SpriteRecord `old`): the first time, the first time it can be
 * read after a load whose database was slow or failed (which starts a record without it), and again when a tab of the
 * old build adds to it.
 *
 * OUT OF REACH. A page that cannot open the database starts from nothing and writes to localStorage, whether kvStore
 * knows of records there (`blind`) or not (`local`: a player whose records were never anywhere else); the next load
 * sets that text aside when the database has a record of its own. So every such page leaves a word in localStorage
 * (ASIDE_PREFIX), and a later one that has the database merges what was set aside.
 *
 * GONE (lib/sprites/watch.ts, DECK-0011 §4.3). Most sprites watched or seen before that day are no longer there. Their
 * entries stay as they were, with the distance they had reached: they are not measured, draw no trail, and do not count
 * toward MAX_WATCHED.
 *
 * SEEN. A sprite is seen when it was drawn on your screen, bright enough to notice and with nothing in front of it, for
 * a moment (scene/sprites/spriteNotice.ts), or you clicked or tapped a light of it, or you WATCH it. Its first time is
 * kept, for good.
 * A codex record, never a game verdict: the chain's own sightings (DECK-0011 §8.2) are not read here.
 *
 * TRAVEL. How far each watched sprite has gone since its mark, and its trail, are worked out here in idle time, once a
 * second while something shows them (the card, the CODEX, the scene's trails) and never per frame: a few hashes per
 * sprite once its path is summed, since a mark keeps how far it was summed (lib/sprites/watch.ts measure).
 *
 * ONE BUDGET A PASS. A turn of a path is a hash or two (tens of microseconds), and a reader back after a month has
 * thousands of them per watched sprite, so a pass never sums "every sprite a good way further": all the sprites share
 * one budget, PASS_MS of the clock (less when the idle callback has less to give) and PASS_TURNS turns whatever the
 * clock says, and the pass stops where that runs out. The next carries on from there, soon (CATCH_UP_MS) while any
 * path is still behind. The open card's sprite comes first, then the CODEX's WATCHING rows in view, then the trails
 * the scene draws, then the rest in turn. On the main thread on purpose: within the budget it is a few milliseconds
 * of an idle callback, and the sprites worker would need the headers and a second copy of every mark.
 */

import { startTrailHops } from './trailHops'
import { create } from 'zustand'
import { fingerprint, kvCopiesOf, kvGet, kvMode, kvSet, kvUpdate } from '../lib/kvStore'
import { worldNow } from '../lib/worldClock'
import { seedBlocks } from '../lib/sprites/blocks'
import type { SpriteBlocks } from '../lib/sprites/engine'
import { knownSprite } from '../lib/sprites/id'
import { MtpBook, targetAt, type Units } from '../lib/sprites/motion'
import type { Sprite } from '../lib/sprites/resident'
import {
  NO_SPRITES, gibsonsOf, isMissing, measure, mergeRecords, newMark, pathNow, readSprites, trailOf, withMark, withSeen, withWatch, withoutWatch, writeSprites,
  type PathCtx, type PathNow, type SpriteRecord, type Trail,
} from '../lib/sprites/watch'
import { useSpriteOffer } from '../hud/spriteOffer'
import { noteStirColour } from './stirColours'
import { useCyberspace } from './useCyberspace'
import { useTerrain } from './useTerrain'

/** The record's prefix; the pubkey follows. */
export const SPRITES_PREFIX = 'onosendai:sprites2:'
/** Where the record was before travellers: merged in, and never written. */
export const OLD_SPRITES_PREFIX = 'onosendai:sprites:'
/** In localStorage, per pubkey: a page without the database kept sprites there (OUT OF REACH). */
export const ASIDE_PREFIX = 'onosendai:sprites-aside:'

interface SpriteWatchState {
  /** Whose record this is: the identity on screen. */
  owner: string
  record: SpriteRecord
}

export const useSpriteWatch = create<SpriteWatchState>(() => ({ owner: '', record: NO_SPRITES }))

/** `pubkey`'s record as stored, with the old one merged in when its text is not the one it was last merged from. */
export function spritesFor(pubkey: string): SpriteRecord {
  return pubkey ? withOld(pubkey, readSprites(kvGet(SPRITES_PREFIX + pubkey))) : NO_SPRITES
}

function withOld(pubkey: string, r: SpriteRecord): SpriteRecord {
  const text = kvGet(OLD_SPRITES_PREFIX + pubkey)
  if (text === null) return r
  const print = fingerprint(text)
  return r.old === print ? r : mergeRecords(r, readSprites(text), print)
}

const me = (): string => useCyberspace.getState().identity.pubkey

/** What is said, the app's own passing line (useTerrain's say), when the device will not keep a change. */
export const NOT_KEPT = 'Could not save on this device.'

/**
 * What this page last read of `owner`'s record, so that neither is parsed or merged again until its text is another:
 * the text and the record it says, and the text of the record before.
 */
let held: { owner: string; text: string | null | undefined; stored: SpriteRecord; oldText: string | null } = { owner: '', text: undefined, stored: NO_SPRITES, oldText: null }

/** `owner`'s record as this page has it: what it holds, with whatever is new in the store. */
function current(owner: string): SpriteRecord {
  const was = useSpriteWatch.getState()
  if (held.owner !== owner) held = { owner, text: undefined, stored: NO_SPRITES, oldText: null }
  let r = was.owner === owner ? was.record : unsaved.get(owner) ?? NO_SPRITES
  const text = kvGet(SPRITES_PREFIX + owner)
  if (text !== held.text) {
    held.text = text
    held.stored = readSprites(text)
    r = mergeRecords(held.stored, r, held.stored.old ?? r.old)
  }
  const oldText = kvGet(OLD_SPRITES_PREFIX + owner)
  if (oldText !== held.oldText) {
    held.oldText = oldText
    r = withOld(owner, r)
  }
  return r
}

/**
 * Change the record of the identity on screen, from what this page holds and what is stored now, and save it: at once,
 * or `soon` (ONE STEP TO SAVE). False when localStorage, where there is no database, refused the write (storage full):
 * then the change is not made on screen either, so the page never shows a watch that a reload would lose. The database
 * is tried again until it takes it.
 */
function change(fn: (r: SpriteRecord) => SpriteRecord, soon = false): boolean {
  const owner = me()
  if (!owner) return false
  const base = current(owner)
  const next = fn(base)
  let kept = true
  if (next !== held.stored) {
    if (kvMode() === 'idb') {
      unsaved.set(owner, next)
      if (soon) saveSoon()
      else void saveSprites()
    } else {
      try {
        localStorage.setItem(ASIDE_PREFIX + owner, '1')
        const text = writeSprites(next)
        kvSet(SPRITES_PREFIX + owner, text)
        held.text = text
        held.stored = next
      } catch { kept = false }
    }
  }
  show(owner, kept ? next : base)
  return kept
}

function show(owner: string, record: SpriteRecord): void {
  const was = useSpriteWatch.getState()
  if (was.owner !== owner || was.record !== record) useSpriteWatch.setState({ owner, record })
}

/** Records changed here and not yet in the database, by pubkey. */
const unsaved = new Map<string, SpriteRecord>()
/** How long finds and distances gather before they are saved together, in idle time. */
export const SAVE_SOON_MS = 250
/** The longest a refused save waits before it is tried again. */
const SAVE_RETRY_MAX_MS = 30_000
let saveTimer: ReturnType<typeof setTimeout> | null = null
let saveRetryMs = 0
let saving: Promise<boolean> | null = null

function saveSoon(waitMs = SAVE_SOON_MS): void {
  if (saveTimer !== null) return
  saveTimer = setTimeout(() => { saveTimer = null; later(() => void saveSprites()) }, waitMs)
}

/** Save what changed here now. True once the database has all of it; what it refused is kept in this page and tried again. */
export function saveSprites(): Promise<boolean> {
  if (saveTimer !== null) { clearTimeout(saveTimer); saveTimer = null }
  if (saving === null && unsaved.size === 0) return Promise.resolve(true)
  saving ??= (async () => {
    try {
      // What changes while this saves is saved by it too.
      for (let owner = nextUnsaved(); owner !== undefined; owner = nextUnsaved()) await saveOne(owner)
      saveRetryMs = 0
      return true
    } catch {
      saveRetryMs = Math.min(SAVE_RETRY_MAX_MS, saveRetryMs ? saveRetryMs * 2 : 1000)
      saveSoon(saveRetryMs)
      return false
    } finally { saving = null }
  })()
  return saving
}

const nextUnsaved = (): string | undefined => unsaved.keys().next().value

async function saveOne(owner: string): Promise<void> {
  let mine = NO_SPRITES
  let all = NO_SPRITES
  const text = await kvUpdate(SPRITES_PREFIX + owner, (raw) => {
    mine = unsaved.get(owner) ?? NO_SPRITES
    const stored = held.owner === owner && held.text === raw ? held.stored : readSprites(raw)
    all = mergeRecords(stored, mine, mine.old ?? stored.old)
    return all === stored ? raw : writeSprites(all)
  })
  if (unsaved.get(owner) === mine) unsaved.delete(owner)
  if (held.owner !== owner) return
  held.text = text
  held.stored = all
  // What other tabs had put there is this page's too, and what changed here meanwhile stays.
  const was = useSpriteWatch.getState()
  if (was.owner === owner) show(owner, mergeRecords(all, was.record, was.record.old ?? all.old))
}

/** A change the player asked for that was not kept: said once, quietly. */
function notKept(): void {
  try { useTerrain.getState().say(NOT_KEPT) } catch { /* nothing to say it with */ }
}

/**
 * Read the identity on screen's record again (the app's start, another identity, another tab's change), and keep what
 * the read merged. Nothing is written when there was nothing to merge.
 */
export function loadSprites(): void {
  const owner = me()
  if (!owner) { useSpriteWatch.setState({ owner, record: NO_SPRITES }); return }
  change((r) => r)
  void takeAside(owner)
}

let taking = false

/** Merge what pages without the database had kept (OUT OF REACH), once this one has it. The word stays until that is saved. */
async function takeAside(owner: string): Promise<void> {
  if (taking || kvMode() !== 'idb') return
  const key = SPRITES_PREFIX + owner
  let left: string | null
  try {
    if (localStorage.getItem(ASIDE_PREFIX + owner) === null) return
    // Not set aside yet (the database refused it this load): merged now, and looked for again.
    left = localStorage.getItem(key)
  } catch { return }
  taking = true
  try {
    const copies = await kvCopiesOf(key)
    if (left !== null) copies.push(left)
    if (me() !== owner) return
    const kept = change((r) => copies.reduce((all, text) => mergeRecords(all, readSprites(text)), r))
    if (kept && left === null && await saveSprites()) localStorage.removeItem(ASIDE_PREFIX + owner)
  } catch { /* the next load tries again */ } finally { taking = false }
}

/** `owner`'s record as this page has it (what the player record is made from). */
export function spriteRecordFor(owner: string): SpriteRecord {
  const s = useSpriteWatch.getState()
  return s.owner === owner ? s.record : spritesFor(owner)
}

/** Another device's copy (the player record), merged into the record of the identity on screen. */
export function adoptSprites(owner: string, other: SpriteRecord): void {
  if (!owner || me() !== owner) return
  change((r) => mergeRecords(r, other, r.old), true)
}

/** WATCH a sprite, from now: `now` is where it is and the block it follows, when its card knows. */
export function watchSprite(id: string, now: { block: number; units: Units } | null, wallMs: number = Math.floor(worldNow() * 1000)): void {
  if (!change((r) => withWatch(r, id, newMark(wallMs, now)))) { notKept(); return }
  travel.delete(id)
  settledIds.delete(id)
  nudge()
}

export function unwatchSprite(id: string): void {
  if (!change((r) => withoutWatch(r, id, Math.floor(worldNow() * 1000)))) { notKept(); return }
  travel.delete(id)
  settledIds.delete(id)
  if (trails.delete(id)) trailsDirty = true
  publish()
}

/** These sprites were seen now (a click or a tap on one, the scene's own). */
export function noteSpritesSeen(ids: readonly string[], at: number = Math.floor(Date.now() / 1000)): void {
  if (ids.length === 0) return
  const have = useSpriteWatch.getState()
  if (have.owner === me() && ids.every((id) => have.record.seen[id] !== undefined)) return
  change((r) => withSeen(r, ids, at), true)
}

/** Whether a sprite is still to be seen by the identity on screen (scene/spriteNotices.ts): false when there is none to keep it for. */
export function unseenSprite(id: string): boolean {
  const { owner, record } = useSpriteWatch.getState()
  return owner !== '' && owner === me() && record.seen[id] === undefined
}

/** What an idle callback is told: how long the browser has to give. */
interface Idle { timeRemaining(): number; didTimeout?: boolean }

/** An idle callback where there is one, the next task where there is not (then with nothing said of the time). */
function later(fn: (idle?: Idle) => void): void {
  const idle = (globalThis as { requestIdleCallback?: (cb: (d: Idle) => void, opts?: { timeout: number }) => number }).requestIdleCallback
  if (idle) idle(fn, { timeout: 1000 })
  else setTimeout(() => fn(), 0)
}

// ---- travel and trails ---------------------------------------------------------------------

/** What is shown of one watched sprite's travel. */
export interface SpriteTravel {
  /** Gibsons travelled since its mark, or null while that is not known (headers still coming, a long path still being summed). */
  gibsons: number | null
  /** The block it was following at its mark, or -1 while not known. */
  block: number
}

/** A watched sprite's trail as the scene draws it: the points behind it, and the glide it is in. */
export interface SpriteTrail {
  sprite: Sprite
  /** The path's points up to the glide's start (lib/sprites/watch.ts trailOf), or null when the glide it was marked in is all there is. */
  trail: Trail | null
  /** Where it was at its mark, when the trail does not already start there. */
  from: Units
  /** The glide in progress: from A to B over sprite time m0 to m1 (B null and m1 Infinity when resting). */
  now: PathNow
}

interface TravelState {
  /** Each watched sprite's travel, by id. */
  byId: Readonly<Record<string, SpriteTravel>>
  /** Bumped whenever a trail changed: the scene builds its line again. */
  trails: number
}

export const useSpriteTravel = create<TravelState>(() => ({ byId: {}, trails: 0 }))

const travel = new Map<string, SpriteTravel>()
const trails = new Map<string, SpriteTrail>()
const targets = new Map<string, Units>()
let trailsDirty = false

/** The trails worked out, by sprite id (read by scene/SpriteTrails.tsx when `useSpriteTravel`'s `trails` moves). */
export const spriteTrails = (): ReadonlyMap<string, SpriteTrail> => trails

/** The sprite an id names, kept: null for one that is gone. */
export const watchedSprite = (id: string): Sprite | null => knownSprite(id)

let blocks: SpriteBlocks | null = null
let mtp: MtpBook | null = null
let version = -1

/** For tests: block data of their own. */
export function setSpriteWatchBlocks(b: SpriteBlocks | null): void {
  blocks = b
  mtp = null
  version = -1
}

function target(s: Sprite, h: number, hash: string): Units {
  const key = `${s.id}@${h}:${hash}`
  const hit = targets.get(key)
  if (hit) return hit
  const t = targetAt(s, h, hash)
  if (targets.size >= 8192) targets.clear()
  targets.set(key, t)
  return t
}

/** The block data a path reads, or null before the clock is known. */
function ctx(): PathCtx | null {
  const b = (blocks ??= seedBlocks())
  const clock = b.clock()
  if (clock === null) return null
  const v = b.version()
  if (!mtp) mtp = new MtpBook(b.time)
  if (v !== version) { version = v; mtp.clear() }
  return { clock, time: b.time, hash: b.hash, mtp, target }
}

/** How often headers are asked for again, and how many heights at a time from the first one missing. */
const WANT_GAP_MS = 15_000
const WANT_SPAN = 96
/** ... and how far below it: a traveller's clock reads the 23 headers under a height (DECK-0011 §5.8). */
const WANT_BELOW = 23
let wantedAt = -Infinity

function want(height: number, clock: number): void {
  const now = Date.now()
  if (now - wantedAt < WANT_GAP_MS) return
  wantedAt = now
  const b = blocks
  if (!b) return
  const heights: number[] = []
  for (let h = Math.max(0, height - WANT_BELOW); h <= Math.min(clock, height + WANT_SPAN); h++) if (b.time(h) === undefined || b.hash(h) === undefined) heights.push(h)
  if (heights.length > 0) b.want(heights)
}

function publish(): void {
  const was = useSpriteTravel.getState()
  let same = Object.keys(was.byId).length === travel.size
  if (same) for (const [id, t] of travel) { const w = was.byId[id]; if (!w || w.gibsons !== t.gibsons || w.block !== t.block) { same = false; break } }
  if (same && !trailsDirty) return
  useSpriteTravel.setState({ byId: same ? was.byId : Object.fromEntries(travel), trails: trailsDirty ? was.trails + 1 : was.trails })
  trailsDirty = false
}

const sameNow = (a: PathNow, b: PathNow): boolean => a.k === b.k && a.kLo === b.kLo && a.hold === b.hold && a.m0 === b.m0 && a.m1 === b.m1

/** A pass's budget: at most this long by the clock, and this many turns summed whatever the clock says. */
export const PASS_MS = 8
export const PASS_TURNS = 160
/** Turns summed between two looks at the clock. */
const SLICE_TURNS = 4
/** How soon the next pass comes while a path is still behind. */
export const CATCH_UP_MS = 60

/** What a pass may spend. `now` is a clock in ms (tests hand in their own). */
export interface PassBudget { ms?: number; turns?: number; now?: () => number }

/** What the last pass did: for the pump (is anything still behind?) and for tests. */
export interface PassDone { turns: number; sprites: number; behind: boolean }
let lastPass: PassDone = { turns: 0, sprites: 0, behind: false }
export const lastSpritePass = (): PassDone => lastPass

const clockNow = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now())

/** The ids worked out first, by who asked: the open card's sprite, the CODEX's rows in view. */
const first: Record<'card' | 'codex', readonly string[]> = { card: [], codex: [] }

/** `who` shows these watched sprites now: their distances are worked out before the others' (none: no longer). */
export function firstSpriteTravel(who: 'card' | 'codex', ids: readonly string[]): void {
  first[who] = ids
}

/** Where the last pass stopped among the sprites nobody asked first, so each gets its turn. */
let turnAt = 0
/**
 * The watched sprites whose path is known to be summed as far as it can be for now: up to the clock, or waiting on a
 * header. A sprite a pass did not reach is behind only when it is not one of these; a block later it is a turn short,
 * which the next ordinary pass sums.
 */
const settledIds = new Set<string>()

/** The watched sprites a pass works on, in order: the card's, the rows in view, the scene's trails, then the rest from where the last pass stopped. */
function passOrder(watched: Readonly<Record<string, unknown>>): string[] {
  const out: string[] = []
  const had = new Set<string>()
  // One that is gone has no path to work out: what it had travelled stands in its mark.
  const add = (id: string): void => { if (watched[id] && !had.has(id) && watchedSprite(id)) { had.add(id); out.push(id) } }
  for (const id of first.card) add(id)
  for (const id of first.codex) add(id)
  for (const id of trailIds) add(id)
  if (showing > 0) {
    const rest = Object.keys(watched).filter((id) => !had.has(id))
    for (let i = 0; i < rest.length; i++) add(rest[(turnAt + i) % rest.length])
  }
  return out
}

/**
 * One pass, within one budget for all the sprites: each wanted watched sprite, in order, has its path summed further
 * a few turns at a time and its travel told, and those the scene asked a trail of have it made again when their glide
 * changed, until the budget is spent. What is left is the next pass's. `wallMs` and `budget` for tests.
 */
export function stepSpriteTravel(wallMs: number = Math.floor(worldNow() * 1000), budget: PassBudget = {}): void {
  lastPass = { turns: 0, sprites: 0, behind: false }
  const owner = me()
  const have = useSpriteWatch.getState()
  if (!owner || have.owner !== owner) return
  const c = ctx()
  for (const id of [...travel.keys()]) if (!have.record.watched[id]) { travel.delete(id); if (trails.delete(id)) trailsDirty = true }
  for (const id of [...trails.keys()]) if (!trailIds.has(id)) { trails.delete(id); trailsDirty = true }
  for (const id of [...settledIds]) if (!have.record.watched[id]) settledIds.delete(id)
  if (!c) { publish(); return }
  const now = budget.now ?? clockNow
  const until = now() + (budget.ms ?? PASS_MS)
  let left = budget.turns ?? PASS_TURNS
  const spent = (): boolean => left <= 0 || now() >= until
  const ids = passOrder(have.record.watched)
  const firsts = new Set([...first.card, ...first.codex, ...trailIds])
  let record = have.record
  let behind = false
  let done = 0
  let rest = 0
  for (const id of ids) {
    // The budget is spent: the others are the next pass's (the first of them always gets a look, so a pass moves on).
    if (done > 0 && spent()) {
      // Not reached: behind only if a path among them is still to be summed, never for the budget's sake alone.
      if (ids.slice(done).some((x) => !settledIds.has(x))) behind = true
      break
    }
    done++
    if (!firsts.has(id)) rest++
    const s = watchedSprite(id)
    let mark = record.watched[id]
    if (!s || !mark) continue
    const at = pathNow(s, wallMs, c)
    if (isMissing(at)) { want(at.missing, c.clock); settledIds.add(id); continue }
    if (!at) { settledIds.add(id); continue }
    // Its path, a few turns at a time, looking at the budget between.
    let m = measure(s, mark, at, c, Math.min(SLICE_TURNS, Math.max(1, left)))
    for (;;) {
      const walked = m.mark !== mark
      if (walked) { left -= SLICE_TURNS; lastPass.turns += SLICE_TURNS; record = withMark(record, id, m.mark); mark = m.mark }
      if (m.units !== null || m.missing >= 0 || !walked || spent()) break
      m = measure(s, mark, at, c, Math.min(SLICE_TURNS, Math.max(1, left)))
    }
    if (m.missing >= 0) want(m.missing, c.clock)
    else if (m.units === null) behind = true
    if (m.units === null && m.missing < 0) settledIds.delete(id)
    else settledIds.add(id)
    travel.set(id, { gibsons: m.units === null ? null : gibsonsOf(m.units), block: m.mark.block })
    if (!trailIds.has(id) || m.mark.from === null) continue
    const had = trails.get(id)
    if (had && sameNow(had.now, at) && had.from === m.mark.from) continue
    // A trail is some dozens of turns of its own: made when there is budget left, else in the next pass.
    if (spent()) { behind = true; continue }
    const t = trailOf(s, m.mark, at, c)
    if (isMissing(t)) { want(t.missing, c.clock); continue }
    const cost = t ? t.points.length / 3 : 1
    left -= cost
    lastPass.turns += cost
    trails.set(id, { sprite: s, trail: t, from: m.mark.from, now: at })
    trailsDirty = true
  }
  turnAt += rest
  lastPass.sprites = done
  lastPass.behind = behind
  if (record !== have.record) {
    // Only the marks summed further are changed, in the record as it is now.
    const marks = record.watched
    const kept = change((r) => {
      let next = r
      for (const [id, mark] of Object.entries(marks)) {
        const was = r.watched[id]
        if (was && was.at === mark.at && (was.upTo !== mark.upTo || was.from === null) && mark.upTo >= was.upTo) next = withMark(next, id, mark)
      }
      return next
    }, true)
    // The device would not keep it (storage full): what was summed is held for this page, or the same turns would be
    // summed again every pass and a long path never end. Only what the player asks for is ever rolled back.
    if (!kept && me() === owner) useSpriteWatch.setState({ owner, record })
  }
  publish()
}

/** How often travel is worked out while something shows it. */
export const TRAVEL_MS = 1000

let showing = 0
let trailIds: ReadonlySet<string> = new Set()
let timer: ReturnType<typeof setTimeout> | null = null
let queued = false

function wanted(): boolean { return showing > 0 || trailIds.size > 0 }

/** Where a watched sprite's centre is now, sprite units from its home's base, or null while that is not known (scene/SpriteTrails.tsx, of a traveller). */
export function watchedCentre(id: string): Units | null {
  const s = watchedSprite(id)
  const c = s && ctx()
  const p = s && c ? pathNow(s, Math.floor(worldNow() * 1000), c) : null
  if (p && isMissing(p)) { want(p.missing, (c as PathCtx).clock); return null }
  return p ? p.P : null
}

/** What a pass may spend of an idle callback: what the browser has left, never more than PASS_MS, and little when it only ran because it waited too long. */
export function idleBudget(idle?: Idle): PassBudget {
  if (!idle) return { ms: PASS_MS / 2 }
  if (idle.didTimeout) return { ms: PASS_MS / 4 }
  return { ms: Math.min(PASS_MS, Math.max(1, idle.timeRemaining())) }
}

function tick(): void {
  timer = null
  if (!wanted()) return
  if (!queued) {
    queued = true
    later((idle) => {
      queued = false
      if (!wanted()) return
      stepSpriteTravel(undefined, idleBudget(idle))
      // Still behind: the next pass soon, not a second from now.
      if (lastPass.behind && wanted()) { if (timer !== null) clearTimeout(timer); timer = setTimeout(tick, CATCH_UP_MS) }
    })
  }
  timer = setTimeout(tick, TRAVEL_MS)
}

/** Work it out now, and go on while it is wanted. */
function nudge(): void {
  if (!wanted()) return
  if (timer !== null) clearTimeout(timer)
  tick()
}

/** Something shows watched sprites' travel (the card, the CODEX): it is kept fresh until the returned function is called. */
export function showSpriteTravel(): () => void {
  showing += 1
  nudge()
  let on = true
  return () => { if (on) { on = false; showing -= 1 } }
}

/** The watched sprites the scene draws trails of now (those in its view's range); none, and no trail is worked out. */
export function wantSpriteTrails(ids: readonly string[]): void {
  const next = new Set(ids)
  if (next.size === trailIds.size && ids.every((id) => trailIds.has(id))) return
  trailIds = next
  nudge()
  if (next.size === 0 && trails.size > 0) { trails.clear(); trailsDirty = true; publish() }
}

let started = false

/** Follow the identity on screen, and other tabs. */
export function startSpriteWatch(): void {
  startTrailHops()
  if (started) return
  started = true
  useCyberspace.subscribe((s, p) => {
    if (s.identity.pubkey === p.identity.pubkey) return
    travel.clear()
    settledIds.clear()
    trails.clear()
    trailsDirty = true
    loadSprites()
    publish()
  })
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('storage', (e: StorageEvent) => { if (e.key === SPRITES_PREFIX + me() || e.key === OLD_SPRITES_PREFIX + me()) loadSprites() })
    // The page goes, or may: nothing found waits for idle time.
    window.addEventListener('pagehide', () => { void saveSprites() })
  }
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') void saveSprites() })
  }
  // A sprite is only ever offered by a click or a tap on a light of it the last frame drew (scene/Sprites.tsx).
  useSpriteOffer.subscribe((s, p) => {
    if (s.offer && s.offer.id !== p.offer?.id) noteSpritesSeen([s.offer.id])
    // A Stirring's colour, for the CODEX's picture (store/stirColours.ts).
    if (s.offer?.stir && s.offer !== p.offer) noteStirColour(me(), s.offer.stir.colour)
  })
  loadSprites()
}

/** Tests: forget this page's memory. */
export function resetSpriteWatchForTest(): void {
  travel.clear()
  trails.clear()
  targets.clear()
  trailsDirty = false
  showing = 0
  trailIds = new Set()
  if (timer !== null) clearTimeout(timer)
  timer = null
  taking = false
  if (saveTimer !== null) clearTimeout(saveTimer)
  saveTimer = null
  saveRetryMs = 0
  saving = null
  unsaved.clear()
  held = { owner: '', text: undefined, stored: NO_SPRITES, oldText: null }
  queued = false
  first.card = []
  first.codex = []
  turnAt = 0
  settledIds.clear()
  lastPass = { turns: 0, sprites: 0, behind: false }
  wantedAt = -Infinity
  setSpriteWatchBlocks(null)
  useSpriteWatch.setState({ owner: '', record: NO_SPRITES })
  useSpriteTravel.setState({ byId: {}, trails: 0 })
}

// DEV window handle, the house pattern: a browser check watches a sprite or reads its travel by hand.
if (import.meta.env.DEV && typeof window !== 'undefined') {
  ;(window as unknown as { __spriteWatch?: unknown }).__spriteWatch = { watch: useSpriteWatch, travel: useSpriteTravel, trails: spriteTrails, watchSprite, unwatchSprite, noteSpritesSeen, step: stepSpriteTravel, lastPass: lastSpritePass }
}
