/**
 * playerSync.ts - your PLAYER RECORD: what you build up while playing, on every device signed in as you (owner,
 * 2026-12-27: "assume that all codex stuff should be synced from day one. no more shipping without sync", and "badges
 * too"). One private record (lib/selfRecord.ts, `d` = `onosendai/player/<i>`), read and written by
 * store/selfRecordSync.ts; this is what is in it.
 *
 * | Section | What | Kept here in | Merge |
 * |---|---|---|---|
 * | `ww` | wild wells you WATCH | store/wildWatch.ts | the later mark; UNWATCH's tombstone wins over any mark made before it |
 * | `sw` | sprites you WATCH | store/spriteWatch.ts | as `ww` (how far each has gone is worked out on each device) |
 * | `ss` | sprites you have seen | store/spriteWatch.ts | the first time (soft) |
 * | `pf` | what your earlier chains proved for the CODEX | store/codexPast.ts | the first time (soft) |
 * | `pa` | every block your earlier chains arrived at | store/codexPast.ts | the first visit, a landfall over a port (soft) |
 * | `sc` | Stirring colours seen | store/stirColours.ts | either (soft) |
 * | `lr` | ladder rungs earned (BADGES) | store/useLadder.ts | the first time |
 * | `ft` | FEATS tiers earned | store/useFeats.ts | the first time |
 * | `bs` | when BADGES and FEATS were last looked at (the dot) | store/useLadder.ts, store/useFeats.ts | the latest (soft) |
 * | `cm` | things made that leave no other mark | store/craftMarks.ts | the first time |
 * | `sp` `tg` `gf` `tu` `nc` `ns` `rs` `ht` | starred places, TARGET, games found, the tutorial's end, the newcomer tour, NOTIFICATIONS read, respawns, takes | store/playerLists.ts | there |
 *
 * Not in it, because they already follow you: the chain itself and the CODEX finds it proves (public), your pins
 * (your kind 0), the rare blocks and materials and STATS (MINING's record), FEATS' numbers (ride in MINING's record),
 * TERRAIN's inventory (its own record), starred chunks (their own record). The ladder's rewards stay each device's
 * own: a reward is marked only once its card is on that device, and a rung earned elsewhere is paid here once.
 *
 * PRIVATE. Everything is inside the sealed body: no well, sprite, coordinate or badge is ever in a tag or in plain text.
 * A LOCAL identity, a tutorial run or a signer without NIP-44 keeps all of it on the device, as before.
 */

import { isSpriteIdEver } from '../lib/sprites/gone'
import type { Units } from '../lib/sprites/motion'
import type { SpriteRecord, WatchMark } from '../lib/sprites/watch'
import { isWildId, readWildMark, type WildMark, type WildWatchRecord } from '../lib/wildWells/watch'
import type { Arrival } from '../lib/codex'
import {
  canonical, firstRule, firstSoft, lastSoft, standing, watchRule,
  type Rules, type SectionRule, type SelfRecord, type Watch,
} from '../lib/selfRecord'
import { createSelfSync, type SelfSync } from './selfRecordSync'
import { adoptWildWatch, wildWatchFor } from './wildWatch'
import { adoptSprites, spriteRecordFor } from './spriteWatch'
import { keepPast, pastFinds } from './codexPast'
import { showPastFinds } from './codexFinds'
import { adoptLadder, ladderFor } from './useLadder'
import { adoptFeats, featsFor } from './useFeats'
import { adoptCraftMarks, craftMarks } from './craftMarks'
import { adoptStirColours, stirColoursOf } from './stirColours'
import { PLAYER_LIST_PARTS } from './playerLists'

export const PLAYER_D_PREFIX = 'onosendai/player/'

/** A sprite's mark as the record carries it: when, the block, where it was. How far it has gone since is each device's own. */
interface SpriteMark { at: number; block: number; from: Units | null }

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

function readSpriteMark(v: unknown): SpriteMark | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  if (!finite(o.at) || o.at <= 0) return null
  const f = o.from
  const from = Array.isArray(f) && f.length === 3 && f.every(finite) ? ([f[0], f[1], f[2]] as Units) : null
  const block = from && finite(o.block) && o.block >= 0 ? Math.floor(o.block) : -1
  return { at: Math.floor(o.at), block, from: block >= 0 ? from : null }
}

/**
 * An arrival as the record carries it, keyed by its block height: when first (`f`), and for a landfall its place
 * (`c`, the coordinate the LANDFALLS tile draws). A port's place is shown nowhere, so it is left out: a long-time
 * player's thousands of arrivals stay a few shards.
 */
export interface ArrivalMark { f: number; c?: string }
const arrivalRule: SectionRule<ArrivalMark> = {
  soft: true,
  valid: (v) => {
    if (!v || typeof v !== 'object') return null
    const a = v as Record<string, unknown>
    if (!finite(a.f) || a.f < 0) return null
    if (a.c !== undefined && (typeof a.c !== 'string' || !/^[0-9a-f]{64}$/.test(a.c))) return null
    return { f: Math.floor(a.f), ...(a.c !== undefined ? { c: a.c as string } : {}) }
  },
  // codex.ts joinArrival, with a fixed order on a tie so either side first gives the same.
  merge: (a, b) => {
    const rank = (x: ArrivalMark): string => `${x.c ? 0 : 1}:${String(x.f).padStart(15, '0')}:${x.c ?? ''}`
    const best = rank(a) <= rank(b) ? a : b
    return { f: Math.min(a.f, b.f), ...(best.c ? { c: best.c } : {}) }
  },
}
/** An arrival as the record carries it. */
export const arrivalMark = (a: Arrival): ArrivalMark => ({ f: a.first, ...(a.landfall ? { c: a.coordHex } : {}) })

const presentRule: SectionRule<number> = { ...firstSoft }

export const PLAYER_RULES: Rules = {
  ww: watchRule<WildMark>(readWildMark),
  sw: watchRule<SpriteMark>(readSpriteMark),
  ss: firstSoft,
  pf: firstSoft,
  pa: arrivalRule,
  sc: presentRule,
  lr: firstRule,
  ft: firstRule,
  bs: lastSoft,
  cm: firstRule,
  // Starred places, TARGET, games found, the tutorial's end, the newcomer tour, NOTIFICATIONS read, respawns, takes.
  ...Object.assign({}, ...PLAYER_LIST_PARTS.map((p) => p.rules)),
}

/** A list's watches and tombstones as a watch section. */
export function watches<M extends { at: number }>(marks: Readonly<Record<string, M>>, off: Readonly<Record<string, number>> | undefined): Record<string, Watch<M>> {
  const out: Record<string, Watch<M>> = {}
  for (const [id, m] of Object.entries(marks)) out[id] = { m }
  for (const [id, x] of Object.entries(off ?? {})) out[id] = { ...out[id], x }
  // A mark at or before its tombstone is gone: as the section's own merge reads it.
  for (const [id, w] of Object.entries(out)) if (w.m && w.x !== undefined && w.m.at <= w.x) out[id] = { x: w.x }
  return out
}

export const tombstones = (section: Record<string, unknown> | undefined): Record<string, number> => {
  const out: Record<string, number> = {}
  for (const [id, w] of Object.entries(section ?? {})) { const x = (w as Watch<{ at: number }>).x; if (x !== undefined) out[id] = x }
  return out
}

const nonEmpty = (o: Record<string, unknown>): boolean => Object.keys(o).length > 0
function put(rec: SelfRecord, section: string, entries: Record<string, unknown>): void {
  if (nonEmpty(entries)) rec[section] = entries
}

/** What the stores hold for `me`, as the record's sections. */
export function playerLocal(me: string): SelfRecord {
  const rec: SelfRecord = {}
  const wells = wildWatchFor(me)
  put(rec, 'ww', watches(wells.watched, wells.off))
  const sprites = spriteRecordFor(me)
  const marks: Record<string, SpriteMark> = {}
  for (const [id, m] of Object.entries(sprites.watched)) marks[id] = { at: m.at, block: m.from ? m.block : -1, from: m.from ? [m.from[0], m.from[1], m.from[2]] : null }
  put(rec, 'sw', watches(marks, sprites.off))
  put(rec, 'ss', { ...sprites.seen })
  const past = pastFinds(me)
  put(rec, 'pf', { ...past.firsts })
  put(rec, 'pa', Object.fromEntries(Object.values(past.arrivals).map((a) => [String(a.height), arrivalMark(a)])))
  put(rec, 'sc', Object.fromEntries(stirColoursOf(me).map((c) => [c, 0])))
  const ladder = ladderFor(me)
  put(rec, 'lr', { ...ladder.earned })
  const feats = featsFor(me)
  put(rec, 'ft', { ...feats.earned })
  const seen: Record<string, number> = {}
  if (ladder.seen > 0) seen.ladder = ladder.seen
  if (feats.seen > 0) seen.feats = feats.seen
  put(rec, 'bs', seen)
  put(rec, 'cm', { ...craftMarks(me) })
  for (const part of PLAYER_LIST_PARTS) part.local(me, rec)
  return rec
}

/** The relay's copy, merged into each store. */
export function playerAdopt(me: string, remote: SelfRecord): void {
  const wellMarks = standing<WildMark>(remote.ww)
  const wells: WildWatchRecord = { v: 1, watched: Object.fromEntries(Object.entries(wellMarks).filter(([id]) => isWildId(id))), off: Object.fromEntries(Object.entries(tombstones(remote.ww)).filter(([id]) => isWildId(id))) }
  if (nonEmpty(wells.watched) || nonEmpty(wells.off ?? {})) void adoptWildWatch(me, wells)

  const spriteMarks = standing<SpriteMark>(remote.sw)
  const watched: Record<string, WatchMark> = {}
  for (const [id, m] of Object.entries(spriteMarks)) if (isSpriteIdEver(id)) watched[id] = { at: m.at, block: m.block, from: m.from, upTo: -1, sum: 0 }
  const seen = Object.fromEntries(Object.entries((remote.ss ?? {}) as Record<string, number>).filter(([id]) => isSpriteIdEver(id)))
  const off = Object.fromEntries(Object.entries(tombstones(remote.sw)).filter(([id]) => isSpriteIdEver(id)))
  const sprites: SpriteRecord = { watched, seen, ...(nonEmpty(off) ? { off } : {}) }
  if (nonEmpty(watched) || nonEmpty(seen) || nonEmpty(off)) adoptSprites(me, sprites)

  const firsts = (remote.pf ?? {}) as Record<string, number>
  const arrivals: Record<number, Arrival> = {}
  for (const [h, m] of Object.entries((remote.pa ?? {}) as Record<string, ArrivalMark>)) {
    const height = Number(h)
    if (Number.isSafeInteger(height) && height >= 0) arrivals[height] = { height, first: m.f, landfall: !!m.c, coordHex: m.c ?? '' }
  }
  if (nonEmpty(firsts) || nonEmpty(arrivals)) {
    // Only what adds something: a past that already holds all of it is not written again.
    const had = pastFinds(me)
    const adds = (a: Arrival): boolean => { const was = had.arrivals[a.height]; return !was || canonical(arrivalRule.merge(arrivalMark(was), arrivalMark(a))) !== canonical(arrivalMark(was)) }
    if (Object.entries(firsts).some(([id, t]) => !(had.firsts[id] <= t)) || Object.values(arrivals).some(adds)) {
      keepPast(me, { firsts, arrivals })
      showPastFinds(me)
    }
  }

  const colours = Object.keys(remote.sc ?? {})
  if (colours.length > 0) adoptStirColours(me, colours)

  const looked = (remote.bs ?? {}) as Record<string, number>
  const rungs = (remote.lr ?? {}) as Record<string, number>
  if (nonEmpty(rungs) || looked.ladder) adoptLadder(me, { earned: rungs, seen: looked.ladder ?? 0 })
  const tiers = (remote.ft ?? {}) as Record<string, number>
  if (nonEmpty(tiers) || looked.feats) adoptFeats(me, { earned: tiers, seen: looked.feats ?? 0 })

  const crafts = (remote.cm ?? {}) as Record<string, number>
  if (nonEmpty(crafts)) adoptCraftMarks(me, crafts)

  for (const part of PLAYER_LIST_PARTS) { try { part.adopt(me, remote) } catch { /* that store keeps its own; read again next time */ } }
}

export const playerSync: SelfSync = createSelfSync({ name: 'player', prefix: PLAYER_D_PREFIX, rules: PLAYER_RULES, local: playerLocal, adopt: playerAdopt })
