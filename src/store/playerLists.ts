/**
 * playerLists.ts - the rest of what a player keeps, in the player record (store/playerSync.ts) beside the CODEX and the
 * badges: owner, 2026-12-27, "stats sync. landmarks sync. everything can sync."
 *
 * | Section | What | Kept here in | Merge |
 * |---|---|---|---|
 * | `sp` | Starred Places (SAVED), with their names and cairns | store/useStarred.ts | the newer edit; a removal's tombstone wins over anything older |
 * | `tg` | TARGET: the people you track | store/useCyberspace.ts | as `sp` |
 * | `gf` | games found | lib/games/discovered.ts | either |
 * | `tu` | how the tutorial ended (finished, skipped, said no) | tutorial/gate.ts | finished over skipped over no |
 * | `nc` | the newcomer tour's steps seen, and whether you saw it through | newcomer/useNewcomer.ts | either; through over not |
 * | `ns` | how far you have read NOTIFICATIONS | store/useNotifications.ts | the later (soft) |
 * | `rs` | respawns, each device's own count | store/useCyberspace.ts | each device's the higher; shown added up |
 * | `ht` | blocks taken before the Hammer falls out | lib/hammer/hammerRules.ts | the higher |
 *
 * A LIST THAT HAS NO TIMES of its own (a starred place renamed, a target taken off) gets them here: a ledger per list
 * and identity on this device (`onosendai:list-ledger:<list>:<pubkey>`) keeps, for each entry, when it was last
 * changed and when it was taken off, worked out by comparing the list with the ledger each time the record is made.
 * The relay's copy is laid into the ledger first and then into the list, so what came from another device is never
 * taken for a change made here. A list not read yet for the identity on screen is left out: its emptiness is never
 * taken for removals.
 */

import { kvGet, kvSet } from '../lib/kvStore'
import { canonical, firstRule, lastRule, lastSoft, standing, watchRule, type Rules, type SectionRule, type SelfRecord, type Watch } from '../lib/selfRecord'
import { MAX_STARRED, cleanPlaces, placeKey, type StarredPlace } from '../lib/starred'
import { noteFoundGame, notedGames } from '../lib/games/discovered'
import { readProgress, writeProgress, type TutorialProgress } from '../tutorial/gate'
import { takesKey } from '../lib/hammer/hammerRules'
import { adoptNewcomer, readRecord as readNewcomer } from '../newcomer/useNewcomer'
import { adoptNotificationsSeen, notificationsSeen } from './useNotifications'
import { adoptTargets, loadRespawns, setRespawns, targetsKept, useCyberspace } from './useCyberspace'
import { showPlaces, starredList, useStarred } from './useStarred'
import { useTutorial } from './useTutorial'

/** One part of the record: its sections' rules, what the stores hold, and the relay's copy handed back. */
export interface PlayerPart {
  rules: Rules
  local: (me: string, into: SelfRecord) => void
  adopt: (me: string, remote: SelfRecord) => void
}

// -- a list with a ledger ----------------------------------------------------------

/** An entry as the record carries it: when it was last changed (ms) and the entry itself. */
interface Kept<T> { at: number; v: T }

export interface ListSpec<T> {
  section: string
  name: string
  /** The list for `me`, or null while it has not been read for `me`. */
  items: (me: string) => readonly T[] | null
  key: (item: T) => string
  /** When an entry was made, for one the ledger has never seen (ms); else now. */
  born?: (item: T) => number
  valid: (v: unknown) => T | null
  /** The list for `me`, as the relay's copy leaves it (newest first; a list with a cap keeps the first `cap`). */
  apply: (me: string, items: T[]) => void
  /** The most the list holds: what the cap cuts is not taken off, and comes back when there is room. */
  cap?: number
}

const ledgerKey = (name: string, me: string): string => `onosendai:list-ledger:${name}:${me}`

function readLedger<T>(name: string, me: string, rule: SectionRule<Watch<Kept<T>>>): Record<string, Watch<Kept<T>>> {
  try {
    const raw = JSON.parse(kvGet(ledgerKey(name, me)) ?? '{}') as Record<string, unknown>
    const out: Record<string, Watch<Kept<T>>> = {}
    for (const [k, v] of Object.entries(raw ?? {})) { const w = rule.valid(v); if (w) out[k] = w }
    return out
  } catch { return {} }
}

export function listPart<T>(spec: ListSpec<T>, now: () => number = Date.now): PlayerPart {
  const rule = watchRule<Kept<T>>((v) => {
    if (!v || typeof v !== 'object') return null
    const o = v as { at?: unknown; v?: unknown }
    const item = spec.valid(o.v)
    return typeof o.at === 'number' && Number.isFinite(o.at) && o.at > 0 && item ? { at: o.at, v: item } : null
  })
  const keep = (me: string, ledger: Record<string, Watch<Kept<T>>>): void => { try { kvSet(ledgerKey(spec.name, me), JSON.stringify(ledger)) } catch { /* full: worked out again next time */ } }
  const shownKey = (me: string): string => `${ledgerKey(spec.name, me)}:shown`
  const readShown = (me: string): Set<string> => { try { const a = JSON.parse(kvGet(shownKey(me)) ?? '[]'); return new Set(Array.isArray(a) ? a.filter((x) => typeof x === 'string') : []) } catch { return new Set() } }
  const keepShown = (me: string, keys: string[]): void => {
    const text = JSON.stringify([...keys].sort())
    try { if (kvGet(shownKey(me)) !== text) kvSet(shownKey(me), text) } catch { /* full: nothing taken off from here meanwhile */ }
  }
  let restored = ''
  /** The list laid in, and what it shows remembered (a cap cuts the oldest). */
  const laid = (me: string, all: T[]): void => {
    spec.apply(me, all)
    keepShown(me, (spec.cap !== undefined ? all.slice(0, spec.cap) : all).map(spec.key))
  }
  const local = (me: string, into: SelfRecord): void => {
    const ledger = readLedger(spec.name, me, rule)
    const items = spec.items(me)
    if (items) {
      const t = now()
      let changed = false
      const here = new Map(items.map((it) => [spec.key(it), it]))
      for (const [k, it] of here) {
        const was = ledger[k]
        if (was?.m && canonical(was.m.v) === canonical(it)) continue
        // A change or a new entry: newer than anything it replaces, a tombstone included.
        const at = was ? Math.max(t, (was.m?.at ?? 0) + 1, (was.x ?? 0) + 1) : (spec.born?.(it) ?? t)
        ledger[k] = { m: { at, v: it }, ...(was?.x !== undefined ? { x: was.x } : {}) }
        changed = true
      }
      // Only what this list showed can have been taken off here: an entry it never showed (cut by the cap, not
      // laid in yet) is left alone. On a full list, one no newer than its oldest fell off the end, and stays too.
      const shown = readShown(me)
      const full = spec.cap !== undefined && here.size >= spec.cap
      const oldest = full ? Math.min(...[...here.keys()].map((k) => ledger[k]?.m?.at ?? Infinity)) : 0
      let hidden = false
      for (const [k, w] of Object.entries(ledger)) {
        if (!w.m || here.has(k)) continue
        if (!shown.has(k) || (full && w.m.at <= oldest)) { hidden = true; continue }
        ledger[k] = { x: Math.max(t, w.m.at, w.x ?? 0) }
        changed = true
      }
      if (changed) keep(me, ledger)
      keepShown(me, [...here.keys()])
      // Room on the list again: what the cap cut comes back, once for each such list.
      if (hidden && !full) {
        const all = Object.values(standing<Kept<T>>(ledger)).sort((a, b) => b.at - a.at).map((x) => x.v)
        const sig = `${me}|${all.map(spec.key).join(',')}`
        if (sig !== restored) { restored = sig; laid(me, all) }
      }
    }
    if (Object.keys(ledger).length > 0) into[spec.section] = ledger
  }
  return {
    rules: { [spec.section]: rule },
    local,
    adopt: (me, remote) => {
      const theirs = remote[spec.section]
      if (!theirs || spec.items(me) === null) return
      // The ledger as this list stands first, so a change made here is not taken for the relay's.
      local(me, {})
      const ledger = readLedger(spec.name, me, rule)
      let changed = false
      for (const [k, w] of Object.entries(theirs as Record<string, Watch<Kept<T>>>)) {
        const merged = ledger[k] ? rule.merge(ledger[k], w) : w
        if (canonical(merged) !== canonical(ledger[k] ?? null)) { ledger[k] = merged; changed = true }
      }
      if (!changed) return
      keep(me, ledger)
      const items = Object.values(standing<Kept<T>>(ledger)).sort((a, b) => b.at - a.at).map((k) => k.v)
      laid(me, items)
    },
  }
}

const made = <T>(spec: ListSpec<T>): PlayerPart => listPart(spec)

// -- the lists ------------------------------------------------------------------

export const placesPart = made<StarredPlace>({
  section: 'sp',
  name: 'starred-places',
  items: (me) => (starredList.ready() === me ? useStarred.getState().places : null),
  key: placeKey,
  born: (p) => p.at,
  valid: (v) => cleanPlaces([v])[0] ?? null,
  cap: MAX_STARRED,
  apply: (me, places) => {
    const list = places.slice(0, MAX_STARRED)
    showPlaces(list, me)
    starredList.save(list)
  },
})

interface Target { pubkey: string; name: string | null }
export const targetsPart = made<Target>({
  section: 'tg',
  name: 'targets',
  items: (me) => targetsKept(me),
  key: (t) => t.pubkey,
  valid: (v) => {
    const o = v as Partial<Target> | null
    return o && typeof o.pubkey === 'string' && /^[0-9a-f]{64}$/.test(o.pubkey) ? { pubkey: o.pubkey, name: typeof o.name === 'string' ? o.name.slice(0, 64) : null } : null
  },
  apply: (me, list) => adoptTargets(me, list),
})

// -- the rest -----------------------------------------------------------------------

const ENDS = { declined: 1, skipped: 2, finished: 3 } as const
interface Ended { step: string; ended: 'finished' | 'skipped'; declined?: true }
const rankOf = (e: Ended): number => (e.ended === 'finished' ? ENDS.finished : e.declined ? ENDS.declined : ENDS.skipped)
const endedRule: SectionRule<Ended> = {
  valid: (v) => {
    const o = v as Partial<Ended> | null
    if (!o || typeof o.step !== 'string' || o.step.length > 64 || (o.ended !== 'finished' && o.ended !== 'skipped')) return null
    return { step: o.step, ended: o.ended, ...(o.ended === 'skipped' && o.declined === true ? { declined: true as const } : {}) }
  },
  merge: (a, b) => (rankOf(a) !== rankOf(b) ? (rankOf(a) > rankOf(b) ? a : b) : canonical(a) >= canonical(b) ? a : b),
}

/** One device's own count: never lower than it was. */
const countRule: SectionRule<number> = { valid: (v) => (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : null), merge: (a, b) => Math.max(a, b) }

/** This device, in the record's per-device counts: made once, kept on the device. */
const DEVICE_KEY = 'onosendai:player-device'
export function deviceId(): string {
  try {
    const had = localStorage.getItem(DEVICE_KEY)
    if (had && /^[0-9a-f]{16}$/.test(had)) return had
    const id = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('')
    localStorage.setItem(DEVICE_KEY, id)
    return id
  } catch { return '0000000000000000' }
}
/** What the other devices' respawns came to when last added in, per identity (so this device's own count is the rest). */
const othersKey = (me: string): string => `onosendai:respawns-others:${me}`
const othersOf = (me: string): number => { try { return Math.max(0, Number(localStorage.getItem(othersKey(me))) || 0) } catch { return 0 } }

export const restPart: PlayerPart = {
  rules: { gf: firstRule, tu: endedRule, nc: firstRule, ns: lastSoft, rs: countRule, ht: lastRule },
  local: (me, into) => {
    if (!me) return
    const games = notedGames(me)
    if (games.length) into.gf = Object.fromEntries(games.map((g) => [g, 0]))
    const tp = readProgress(me)
    if (tp?.ended) into.tu = { end: { step: tp.step, ended: tp.ended, ...(tp.declined ? { declined: true } : {}) } }
    const nc = readNewcomer(me)
    const n: Record<string, number> = Object.fromEntries(nc.seen.map((s) => [`seen:${s}`, 0]))
    // Only a tour seen through: a device with no record of its own says nothing about whether you are new.
    if (nc.stage === 'graduated') n.past = 0
    if (Object.keys(n).length) into.nc = n
    const seen = notificationsSeen(me)
    if (seen > 0) into.ns = { upTo: seen }
    const own = Math.max(0, loadRespawns(me) - othersOf(me))
    if (own > 0) into.rs = { [deviceId()]: own }
    const takes = Number(kvGet(takesKey(me))) || 0
    if (takes > 0) into.ht = { n: takes }
  },
  adopt: (me, remote) => {
    if (!me) return
    for (const g of Object.keys(remote.gf ?? {})) if (/^[0-9a-f]{64}$/.test(g)) noteFoundGame(me, g)
    const end = (remote.tu as Record<string, Ended> | undefined)?.end
    if (end && !useTutorialRunning(me)) {
      const here = readProgress(me)
      const mine: Ended | null = here?.ended ? { step: here.step, ended: here.ended, ...(here.declined ? { declined: true as const } : {}) } : null
      const best = mine ? endedRule.merge(mine, end) : end
      if (!mine || canonical(best) !== canonical(mine)) {
        const next: TutorialProgress = { ...(here ?? {}), step: best.step, ended: best.ended, ...(best.declined ? { declined: true as const } : {}) }
        if (!best.declined) delete next.declined
        writeProgress(me, next)
      }
    }
    const nc = (remote.nc ?? {}) as Record<string, number>
    const steps = Object.keys(nc).filter((k) => k.startsWith('seen:')).map((k) => k.slice(5))
    if (steps.length || 'past' in nc) adoptNewcomer(me, { graduated: 'past' in nc, seen: steps })
    const upTo = (remote.ns as Record<string, number> | undefined)?.upTo
    if (upTo) adoptNotificationsSeen(me, upTo)
    const counts = (remote.rs ?? {}) as Record<string, number>
    const mine = deviceId()
    const others = Object.entries(counts).reduce((a, [d, c]) => a + (d === mine ? 0 : c), 0)
    const own = Math.max(0, loadRespawns(me) - othersOf(me), counts[mine] ?? 0)
    if (others !== othersOf(me) || own + others !== loadRespawns(me)) {
      // Only with the others' share kept: else this device would later send the total as its own.
      let kept = true
      try { localStorage.setItem(othersKey(me), String(others)) } catch { kept = false }
      if (kept) setRespawns(me, own + others)
    }
    const takes = (remote.ht as Record<string, number> | undefined)?.n
    if (takes && takes > (Number(kvGet(takesKey(me))) || 0)) { try { kvSet(takesKey(me), String(takes)) } catch { /* full */ } }
  },
}

/** A tutorial run under way for `me` here: what it is doing is left alone. */
function useTutorialRunning(me: string): boolean {
  const t = useTutorial.getState()
  return t.active && t.pubkey === me && useCyberspace.getState().identity.pubkey === me
}

/** Every part this file adds to the player record. */
export const PLAYER_LIST_PARTS: readonly PlayerPart[] = [placesPart, targetsPart, restPart]
