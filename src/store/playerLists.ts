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
 * | `lu` | LOCK UPRIGHT: when last turned on (`on`) and last turned off (`off`) | store/lockUpright.ts | each the later (soft); the later of the two is how it stands |
 *
 * A LIST THAT HAS NO TIMES of its own (a starred place renamed, a target taken off) gets them from a ledger per list
 * and identity on this device (store/listLedger.ts): when each entry was last changed, and when it was taken off. A
 * removal is noted by the list's store the moment it is made; stars and renames are found by comparing the list with
 * the ledger each time the record is made.
 * The relay's copy is laid into the ledger first and then into the list, so what came from another device is never
 * taken for a change made here. A list not read yet for the identity on screen is left out: its emptiness is never
 * taken for removals.
 */

import { kvGet, kvSet } from '../lib/kvStore'
import { canonical, firstRule, lastRule, lastSoft, standing, watchRule, type Rules, type SectionRule, type SelfRecord } from '../lib/selfRecord'
import { readLedgerRaw, writeLedger, type Kept, type Ledger } from './listLedger'
import { MAX_STARRED, cleanPlaces, placeKey, type StarredPlace } from '../lib/starred'
import { noteFoundGame, notedGames } from '../lib/games/discovered'
import { readProgress, writeProgress, type TutorialProgress } from '../tutorial/gate'
import { takesKey } from '../lib/hammer/hammerRules'
import { adoptNewcomer, readRecord as readNewcomer } from '../newcomer/useNewcomer'
import { adoptNotificationsSeen, notificationsSeen } from './useNotifications'
import { TARGETS_LEDGER, adoptTargets, loadRespawns, setRespawns, targetsKept, useCyberspace } from './useCyberspace'
import { STARRED_LIST, showPlaces, starredList, useStarred } from './useStarred'
import { useTutorial } from './useTutorial'
import { adoptLockUpright, lockUprightFor } from './lockUpright'

/** One part of the record: its sections' rules, what the stores hold, and the relay's copy handed back. */
export interface PlayerPart {
  rules: Rules
  local: (me: string, into: SelfRecord) => void
  adopt: (me: string, remote: SelfRecord) => void
}

// -- a list with a ledger ----------------------------------------------------------

export interface ListSpec<T> {
  section: string
  /** The ledger's name (store/listLedger.ts), the one the list's store notes removals and stars under. */
  name: string
  /** The list for `me`, or null while it has not been read for `me`. */
  items: (me: string) => readonly T[] | null
  key: (item: T) => string
  /** When an entry was made (ms), if it says: an entry the ledger has taken off comes back only if made after. */
  born?: (item: T) => number
  valid: (v: unknown) => T | null
  /** The list for `me`, as the relay's copy leaves it (newest first; a list with a cap keeps what fits). */
  apply: (me: string, items: T[]) => void
  /** The most the list shows (the rest stand on the relay and come back when there is room). */
  cap?: number
}

export function listPart<T>(spec: ListSpec<T>, now: () => number = Date.now): PlayerPart {
  const rule = watchRule<Kept<T>>((v) => {
    if (!v || typeof v !== 'object') return null
    const o = v as { at?: unknown; v?: unknown }
    const item = spec.valid(o.v)
    return typeof o.at === 'number' && Number.isFinite(o.at) && o.at > 0 && item ? { at: o.at, v: item } : null
  })
  const read = (me: string): Ledger<T> => {
    const out: Ledger<T> = {}
    for (const [k, v] of Object.entries(readLedgerRaw(spec.name, me))) { const w = rule.valid(v); if (w) out[k] = w }
    return out
  }
  /**
   * The ledger brought up to the list: a new entry, a renamed one. Nothing is taken off here: removals are noted
   * by the list's store as they are made (listLedger.ts noteRemoved), and an entry missing from the list (a full
   * list's oldest, one not laid in yet) is not one. An entry the ledger has taken off stays off unless it was made
   * after (a star, an UNDO: noteAdded), so another tab's stale copy never brings it back.
   */
  const local = (me: string, into: SelfRecord): void => {
    const items = spec.items(me)
    if (items) {
      const ledger = read(me)
      const t = now()
      const first = Object.keys(ledger).length === 0
      const changes: Ledger<T> = {}
      for (const it of items) {
        const k = spec.key(it)
        const was = ledger[k]
        if (was?.m && canonical(was.m.v) === canonical(it)) continue
        if (was && !was.m) {
          // Taken off: only an entry made after that is back.
          const born = spec.born?.(it)
          if (born === undefined || born <= (was.x ?? 0)) continue
          changes[k] = { m: { at: Math.max(born, (was.x ?? 0) + 1), v: it }, x: was.x }
          continue
        }
        // A change, newer than what it replaces; a new entry, from when it was made (the first time, long ago, so
        // a removal another device made of it wins).
        const at = was?.m ? Math.max(t, was.m.at + 1, (was.x ?? 0) + 1) : (spec.born?.(it) ?? (first ? 1 : t))
        changes[k] = { m: { at, v: it }, ...(was?.x !== undefined ? { x: was.x } : {}) }
      }
      writeLedger(spec.name, me, changes)
    }
    const ledger = read(me)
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
      const ledger = read(me)
      const take: Ledger<T> = {}
      for (const [k, w] of Object.entries(theirs as Ledger<T>)) {
        const merged = ledger[k] ? rule.merge(ledger[k], w) : w
        if (canonical(merged) !== canonical(ledger[k] ?? null)) take[k] = merged
      }
      writeLedger(spec.name, me, take)
      const standingNow = Object.values(standing<Kept<T>>(read(me))).sort((a, b) => b.at - a.at).map((k) => k.v)
      // Laid in when the relay changed something, or the list differs from what stands (an entry taken off left
      // on it, room for one a full list had cut).
      const shown = (spec.items(me) ?? []).map(spec.key).sort()
      const due = standingNow.slice(0, spec.cap ?? standingNow.length).map(spec.key).sort()
      if (Object.keys(take).length > 0 || canonical(shown) !== canonical(due)) spec.apply(me, standingNow)
    },
  }
}

const made = <T>(spec: ListSpec<T>): PlayerPart => listPart(spec)

// -- the lists ------------------------------------------------------------------

export const placesPart = made<StarredPlace>({
  section: 'sp',
  name: STARRED_LIST,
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
  name: TARGETS_LEDGER,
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
  rules: { gf: firstRule, tu: endedRule, nc: firstRule, ns: lastSoft, rs: countRule, ht: lastRule, lu: lastSoft },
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
    const lock = lockUprightFor(me)
    if (lock.on !== undefined || lock.off !== undefined) into.lu = { ...lock }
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
    if (remote.lu) adoptLockUpright(me, remote.lu)
  },
}

/** A tutorial run under way for `me` here: what it is doing is left alone. */
function useTutorialRunning(me: string): boolean {
  const t = useTutorial.getState()
  return t.active && t.pubkey === me && useCyberspace.getState().identity.pubkey === me
}

/** Every part this file adds to the player record. */
export const PLAYER_LIST_PARTS: readonly PlayerPart[] = [placesPart, targetsPart, restPart]
