/**
 * smashLeft.ts - a smash whose page went before its answer was stored.
 *
 * Its blocks go in the same step as a note of what was smashed (terrainDb.ts SmashNote), and the note stays until the
 * prize is stored or there is none. One left behind is worked out again when the app next opens, by one tab, and its
 * prize gets the id it would have had, so it is there once however often it is stored.
 */
import { holdName, letGoOf } from '../claimRow'
import { openTerrainDb, readSmashes, settleSmash, type SmashNote } from '../terrain/terrainDb'
import { queryChecked, type CheckedRead } from '../relay'
import { useBlueprints } from '../../store/useBlueprints'
import { useCyberspace } from '../../store/useCyberspace'
import { BLUEPRINT_RECORD_KIND } from './format'
import { floatAnswered, withDb } from '../../store/useQuarry'
import { compile, type Found, type SmashDeps } from './smash'
import type { ToyRow } from './blueprintDb'

const lockOf = (id: string): string => `onosendai:smash:${id}`
/** Smashes this page works on, or did: never taken for left behind here. */
const ours = new Set<string>()

export function smashBegun(n: SmashNote): void { ours.add(n.id); void holdName(lockOf(n.id)) }

/** Answered: `won` once its prize is stored. `noted`: done once its blocks are in storage, and the note with them; null when they never go there. */
export function smashAnswered(n: SmashNote, won: boolean, noted: Promise<unknown> | null): void {
  if (!noted) { letGoOf(lockOf(n.id)); return }
  void noted.then(() => withDb(n.owner, (db) => settleSmash(db, n, won))).catch(() => { /* answered again when the app next opens, the same */ }).finally(() => letGoOf(lockOf(n.id)))
}

/** What a smash won, as rows: their ids are the smash's own, whichever page works them out. */
export const prizesWon = (n: SmashNote, found: readonly Found[]): ToyRow[] => found.map((f, i) => ({
  rowKey: `${n.owner}/${f.lookup}/${f.record?.id ?? f.maker}/${n.id}/${f.record ? 0 : i}`,
  owner: n.owner, prize: f.prize, name: f.name, maker: f.maker, lookup: f.lookup,
  record: f.record ?? undefined, at: n.at, made: n.made,
}))

/** What a smash asks, as smashRun.ts makes it, with its own way to ask the relay. */
export type LeftDeps = (lo: { x: bigint; y: bigint; z: bigint }, size: readonly [number, number, number], relay: SmashDeps['relay']) => SmashDeps

/** The relay asked for a smash left behind: no answer is never taken for "no such blueprint". One struck while LOCAL asks the device alone, as it did then. */
export const leftAsker = (struckLive: boolean, live: () => boolean, ask: (f: { kinds: number[]; '#d': string[]; limit: number }) => Promise<CheckedRead>): SmashDeps['relay'] => async (lookup) => {
  if (!struckLive) return null
  if (!live()) throw new Error('not asked while LOCAL')
  const { events, trouble } = await ask({ kinds: [BLUEPRINT_RECORD_KIND], '#d': [lookup], limit: 50 })
  if (!events.length && trouble) throw new Error(trouble)
  return events
}

/** How long one that cannot be answered waits; then it counts as none, and what Salvage saved comes back. */
export const LEFT_FOR_S = 7 * 86_400

const shown = (owner: string): boolean => useBlueprints.getState().loadedFor === owner

async function answerLeft(owner: string, depsFor: LeftDeps): Promise<boolean> {
  let all = true
  const db = await openTerrainDb()
  try {
    for (const { id } of await readSmashes(db, owner)) {
      if (ours.has(id)) continue
      if (!await holdName(lockOf(id))) { all = false; continue }
      try {
        // Another tab may have answered it before this one held it.
        const n = (await readSmashes(db, owner)).find((x) => x.id === id)
        if (!n) continue
        // What it is asked with (cards, follows) is the identity's on screen: another there now, and it waits for its own.
        if (!shown(owner)) return true
        const old = Math.floor(Date.now() / 1000) - n.made > LEFT_FOR_S
        const relay = leftAsker(n.live, () => useCyberspace.getState().live, (q) => queryChecked(q))
        const got = await compile({ size: n.size, cells: n.cells }, depsFor({ x: BigInt(n.lo.x), y: BigInt(n.lo.y), z: BigInt(n.lo.z) }, n.size, relay)).catch(() => null)
        if (!shown(owner)) return true
        if ((!got || (!got.found.length && got.offline)) && !old) { all = false; continue }
        if (got?.found.length && !await useBlueprints.getState().addLeft(owner, prizesWon(n, got.found))) { all = false; continue }
        await settleSmash(db, n, !!got && (got.found.length > 0 || got.unknown > 0))
        floatAnswered(owner)
      } catch { all = false } finally { letGoOf(lockOf(id)) }
    }
  } finally { db.close() }
  return all
}
/** How long until one that could not be answered, or is another open tab's, is looked at again: twice as long each time. */
const AGAIN_MS = 30_000, AGAIN_MOST_MS = 600_000

/** Answer what was left behind, for each identity once its blueprints are read. */
export function startSmashesLeft(depsFor: LeftDeps): void {
  const look = (owner: string, wait = AGAIN_MS): void => {
    if (!owner) return
    void answerLeft(owner, depsFor).then((all) => { if (!all) setTimeout(() => { if (shown(owner)) look(owner, Math.min(AGAIN_MOST_MS, wait * 2)) }, wait) }, () => { /* no storage */ })
  }
  look(useBlueprints.getState().loadedFor)
  useBlueprints.subscribe((s, was) => { if (s.loadedFor !== was.loadedFor) look(s.loadedFor) })
}
