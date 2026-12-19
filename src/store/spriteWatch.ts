/**
 * spriteWatch.ts - the sprites you WATCH and the ones you have seen, on this device (owner, 2026-12-19: "how should
 * we handle 'bookmarking' a sprite?... is there a way to visualize how far a sprite has traveled since you bookmarked
 * it?", and "WATCH sounds good. proceed"). The rules are lib/sprites/watch.ts.
 *
 * DEVICE-LOCAL. Nothing here is published: no event of any kind, no new kind. A mark is a sprite's id (which names it
 * for ever, DECK-0011 §4), when WATCH was pressed, the block it was following then and where it was.
 *
 * KEPT PER IDENTITY IN INDEXEDDB, as the other per-npub records (store/useLadder.ts, store/craftMarks.ts): one record
 * per pubkey, `onosendai:sprites:<pubkey>`, through lib/kvStore.ts (the prefix is in its MOVED_PREFIXES). Every change
 * starts from the record as stored, so another tab's WATCH is never written over; nothing is ever deleted but a watch
 * the player takes off themselves.
 *
 * SEEN. A sprite is seen when the scene drew it within its own sight of the middle of your view (DECK-0011 §8.1's
 * distance, 2^n gibsons, from where you are looking), or you tapped it or opened its card. Its first time is kept.
 * A codex record, never a game verdict: the chain's own sightings (§8.2) are not read here.
 *
 * TRAVEL. How far each watched sprite has gone since its mark, and its trail, are worked out here in idle time, once a
 * second while something shows them (the card, the CODEX, the scene's trails) and never per frame: a few hashes per
 * sprite once its path is summed, since a mark keeps how far it was summed (lib/sprites/watch.ts measure).
 */

import { create } from 'zustand'
import { kvGet, kvSet } from '../lib/kvStore'
import { worldNow } from '../lib/worldClock'
import { seedBlocks } from '../lib/sprites/blocks'
import type { SpriteBlocks } from '../lib/sprites/engine'
import { spriteOfId } from '../lib/sprites/id'
import { MtpBook, targetAt, type Units } from '../lib/sprites/motion'
import type { Sprite } from '../lib/sprites/resident'
import { sightCheck } from '../lib/sprites/sight'
import {
  NO_SPRITES, gibsonsOf, isMissing, measure, mergeSeen, newMark, pathNow, readSprites, trailOf, withMark, withSeen, withWatch, withoutWatch, writeSprites,
  type PathCtx, type PathNow, type SpriteRecord, type Trail,
} from '../lib/sprites/watch'
import { onSpritesListed } from '../hud/spriteOffer'
import { useCyberspace } from './useCyberspace'

/** The record's prefix; the pubkey follows. */
export const SPRITES_PREFIX = 'onosendai:sprites:'

interface SpriteWatchState {
  /** Whose record this is: the identity on screen. */
  owner: string
  record: SpriteRecord
}

export const useSpriteWatch = create<SpriteWatchState>(() => ({ owner: '', record: NO_SPRITES }))

/** `pubkey`'s record as stored. */
export function spritesFor(pubkey: string): SpriteRecord {
  return pubkey ? readSprites(kvGet(SPRITES_PREFIX + pubkey)) : NO_SPRITES
}

const me = (): string => useCyberspace.getState().identity.pubkey

/** Change the record of the identity on screen, from what is stored now. */
function change(fn: (r: SpriteRecord) => SpriteRecord): void {
  const owner = me()
  if (!owner) return
  const stored = spritesFor(owner)
  const next = fn(stored)
  if (next !== stored) {
    try { kvSet(SPRITES_PREFIX + owner, writeSprites(next)) } catch { /* refused: kept for this page */ }
  }
  const was = useSpriteWatch.getState()
  if (was.owner !== owner || next !== stored || was.record === NO_SPRITES) useSpriteWatch.setState({ owner, record: next })
}

/** Read the identity on screen's record again (the app's start, another identity, another tab's change). */
export function loadSprites(): void {
  const owner = me()
  const was = useSpriteWatch.getState()
  const stored = owner ? mergeSeen(spritesFor(owner), was.owner === owner ? was.record : NO_SPRITES) : NO_SPRITES
  useSpriteWatch.setState({ owner, record: stored })
}

/** WATCH a sprite, from now: `now` is where it is and the block it follows, when its card knows. */
export function watchSprite(id: string, now: { block: number; units: Units } | null, wallMs: number = Math.floor(worldNow() * 1000)): void {
  change((r) => withWatch(r, id, newMark(wallMs, now)))
  travel.delete(id)
  nudge()
}

export function unwatchSprite(id: string): void {
  change((r) => withoutWatch(r, id))
  travel.delete(id)
  if (trails.delete(id)) trailsDirty = true
  publish()
}

/** These sprites were seen now (a tap, a card opened, the scene's own). */
export function noteSpritesSeen(ids: readonly string[], at: number = Math.floor(Date.now() / 1000)): void {
  if (ids.length === 0) return
  const have = useSpriteWatch.getState()
  if (have.owner === me() && ids.every((id) => have.record.seen[id] !== undefined)) return
  change((r) => withSeen(r, ids, at))
}

// ---- seen, from the scene -----------------------------------------------------------------

/** How often the sprites the scene draws are checked against your view, while any of them is not yet seen. */
export const SEEN_CHECK_MS = 3000

let listed: readonly Sprite[] = []
let seenTimer: ReturnType<typeof setTimeout> | null = null

/** An idle callback where there is one, the next task where there is not. */
function later(fn: () => void): void {
  const idle = (globalThis as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback
  if (idle) idle(fn, { timeout: 1000 })
  else setTimeout(fn, 0)
}

/**
 * The sprites the scene draws from now (hud/spriteOffer.ts spritesListed hands them on, whenever the engine has a new
 * list and never per frame; null when it draws none). Those not yet seen are checked in idle time, now and every
 * SEEN_CHECK_MS while there are any: one within its own sight of the middle of the view is seen.
 */
export function spritesDrawn(sprites: readonly Sprite[] | null): void {
  listed = sprites ?? []
  if (seenTimer !== null || listed.length === 0) return
  seenTimer = setTimeout(() => { seenTimer = null; later(checkSeen) }, 0)
}

function checkSeen(): void {
  const owner = me()
  if (!owner || listed.length === 0) return
  const have = useSpriteWatch.getState()
  const seen = have.owner === owner ? have.record.seen : spritesFor(owner).seen
  const fresh = listed.filter((s) => seen[s.id] === undefined)
  if (fresh.length === 0) return
  const st = useCyberspace.getState()
  const c = ctx()
  const found: string[] = []
  if (c) {
    const wall = Math.floor(worldNow() * 1000)
    for (const s of fresh.slice(0, 96)) {
      if (s.plane !== st.anchorPlane) continue
      const p = pathNow(s, wall, c)
      if (p && !isMissing(p) && sightCheck(s, p.P, st.anchor, st.anchorPlane).inSight) found.push(s.id)
    }
  }
  if (found.length > 0) noteSpritesSeen(found)
  if (found.length < fresh.length && seenTimer === null) seenTimer = setTimeout(() => { seenTimer = null; later(checkSeen) }, SEEN_CHECK_MS)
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
const sprites = new Map<string, Sprite | null>()
const targets = new Map<string, Units>()
let trailsDirty = false

/** The trails worked out, by sprite id (read by scene/SpriteTrails.tsx when `useSpriteTravel`'s `trails` moves). */
export const spriteTrails = (): ReadonlyMap<string, SpriteTrail> => trails

/** The sprite an id names, kept. */
export function watchedSprite(id: string): Sprite | null {
  let s = sprites.get(id)
  if (s === undefined) { s = spriteOfId(id); sprites.set(id, s) }
  return s
}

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
let wantedAt = -Infinity

function want(height: number, clock: number): void {
  const now = Date.now()
  if (now - wantedAt < WANT_GAP_MS) return
  wantedAt = now
  const b = blocks
  if (!b) return
  const heights: number[] = []
  for (let h = Math.max(0, height - 12); h <= Math.min(clock, height + WANT_SPAN); h++) if (b.time(h) === undefined || b.hash(h) === undefined) heights.push(h)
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

/**
 * One pass: every watched sprite that is wanted has its path summed a little further and its travel told; those the
 * scene asked a trail of have it made again when their glide changed. `wallMs` for tests.
 */
export function stepSpriteTravel(wallMs: number = Math.floor(worldNow() * 1000)): void {
  const owner = me()
  const have = useSpriteWatch.getState()
  if (!owner || have.owner !== owner) return
  const c = ctx()
  for (const id of [...travel.keys()]) if (!have.record.watched[id]) { travel.delete(id); if (trails.delete(id)) trailsDirty = true }
  for (const id of [...trails.keys()]) if (!trailIds.has(id)) { trails.delete(id); trailsDirty = true }
  if (!c) { publish(); return }
  const ids = showing > 0 ? Object.keys(have.record.watched) : [...trailIds].filter((id) => have.record.watched[id])
  let record = have.record
  for (const id of ids) {
    const s = watchedSprite(id)
    const mark = record.watched[id]
    if (!s || !mark) continue
    const now = pathNow(s, wallMs, c)
    if (isMissing(now)) { want(now.missing, c.clock); continue }
    if (!now) continue
    const m = measure(s, mark, now, c)
    if (m.missing >= 0) want(m.missing, c.clock)
    if (m.mark !== mark) record = withMark(record, id, m.mark)
    travel.set(id, { gibsons: m.units === null ? null : gibsonsOf(m.units), block: m.mark.block })
    if (!trailIds.has(id) || m.mark.from === null) continue
    const had = trails.get(id)
    if (had && sameNow(had.now, now) && had.from === m.mark.from) continue
    const t = trailOf(s, m.mark, now, c)
    if (isMissing(t)) { want(t.missing, c.clock); continue }
    trails.set(id, { sprite: s, trail: t, from: m.mark.from, now })
    trailsDirty = true
  }
  if (record !== have.record) {
    // Only the marks summed further are written, over the record as stored now (another tab's WATCH stays).
    const marks = record.watched
    change((r) => {
      let next = r
      for (const [id, mark] of Object.entries(marks)) {
        const was = r.watched[id]
        if (was && was.at === mark.at && (was.upTo !== mark.upTo || was.from === null) && mark.upTo >= was.upTo) next = withMark(next, id, mark)
      }
      return next
    })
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

function tick(): void {
  timer = null
  if (!wanted()) return
  if (!queued) {
    queued = true
    later(() => { queued = false; if (wanted()) stepSpriteTravel() })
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
  if (started) return
  started = true
  useCyberspace.subscribe((s, p) => {
    if (s.identity.pubkey === p.identity.pubkey) return
    travel.clear()
    trails.clear()
    trailsDirty = true
    loadSprites()
    publish()
  })
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('storage', (e: StorageEvent) => { if (e.key === SPRITES_PREFIX + me()) loadSprites() })
  }
  // The scene's own list of the sprites it draws, whenever it changes (scene/Sprites.tsx, through hud/spriteOffer.ts).
  onSpritesListed((list) => spritesDrawn(list as readonly Sprite[] | null))
  loadSprites()
}

/** Tests: forget this page's memory. */
export function resetSpriteWatchForTest(): void {
  travel.clear()
  trails.clear()
  sprites.clear()
  targets.clear()
  trailsDirty = false
  showing = 0
  trailIds = new Set()
  if (timer !== null) clearTimeout(timer)
  if (seenTimer !== null) clearTimeout(seenTimer)
  timer = null
  seenTimer = null
  queued = false
  listed = []
  wantedAt = -Infinity
  setSpriteWatchBlocks(null)
  useSpriteWatch.setState({ owner: '', record: NO_SPRITES })
  useSpriteTravel.setState({ byId: {}, trails: 0 })
}

// DEV window handle, the house pattern: a browser check watches a sprite or reads its travel by hand.
if (import.meta.env.DEV && typeof window !== 'undefined') {
  ;(window as unknown as { __spriteWatch?: unknown }).__spriteWatch = { watch: useSpriteWatch, travel: useSpriteTravel, trails: spriteTrails, watchSprite, unwatchSprite, noteSpritesSeen, step: stepSpriteTravel }
}
