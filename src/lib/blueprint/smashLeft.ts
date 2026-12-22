/**
 * smashLeft.ts - a smash whose page went before its answer was stored.
 *
 * Its blocks go in the same step as a note of what was smashed (terrainDb.ts SmashNote), and the note stays until the
 * prize is stored or there is none. One left behind is worked out again when the app next opens, by one tab, and its
 * prize gets the id it would have had, so it is there once however often it is stored.
 */
import { holdName, letGoOf } from '../claimRow'
import { openTerrainDb, readSmashes, settleSmash, type SmashNote } from '../terrain/terrainDb'
import { useBlueprints } from '../../store/useBlueprints'
import { withDb } from '../../store/useQuarry'
import { compile, type Found, type SmashDeps } from './smash'
import type { ToyRow } from './blueprintDb'

const lockOf = (id: string): string => `onosendai:smash:${id}`
/** Smashes this page works on, or did: never taken for left behind here. */
const ours = new Set<string>()

export function smashBegun(n: SmashNote): void { ours.add(n.id); void holdName(lockOf(n.id)) }

/** Answered: `won` once its prize is stored. `noted`: its blocks are in storage, or on their way, and the note with them. */
export function smashAnswered(n: SmashNote, won: boolean, noted: boolean): void {
  if (!noted) { letGoOf(lockOf(n.id)); return }
  void withDb(n.owner, (db) => settleSmash(db, n, won)).catch(() => { /* answered again when the app next opens, the same */ }).finally(() => letGoOf(lockOf(n.id)))
}

/** What a smash won, as rows: their ids are the smash's own, whichever page works them out. */
export const prizesWon = (n: SmashNote, found: readonly Found[]): ToyRow[] => found.map((f, i) => ({
  rowKey: `${n.owner}/${f.lookup}/${f.record?.id ?? f.maker}/${n.id}/${f.record ? 0 : i}`,
  owner: n.owner, prize: f.prize, name: f.name, maker: f.maker, lookup: f.lookup,
  record: f.record ?? undefined, at: n.at, made: n.made,
}))

async function answerLeft(owner: string, depsFor: (lo: { x: bigint; y: bigint; z: bigint }, size: readonly [number, number, number]) => SmashDeps): Promise<boolean> {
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
        const got = await compile({ size: n.size, cells: n.cells }, depsFor({ x: BigInt(n.lo.x), y: BigInt(n.lo.y), z: BigInt(n.lo.z) }, n.size))
        // No answer from the relay: asked again later.
        if (!got.found.length && got.offline) { all = false; continue }
        if (got.found.length && !await useBlueprints.getState().addLeft(owner, prizesWon(n, got.found))) { all = false; continue }
        await settleSmash(db, n, got.found.length > 0 || got.unknown > 0)
      } catch { all = false } finally { letGoOf(lockOf(id)) }
    }
  } finally { db.close() }
  return all
}
/** How long until one that could not be answered, or is another open tab's, is looked at again. */
const AGAIN_MS = 30_000

/** Answer what was left behind, for each identity once its blueprints are read. */
export function startSmashesLeft(depsFor: Parameters<typeof answerLeft>[1]): void {
  const look = (owner: string): void => {
    if (!owner) return
    void answerLeft(owner, depsFor).then((all) => { if (!all) setTimeout(() => { if (useBlueprints.getState().loadedFor === owner) look(owner) }, AGAIN_MS) }, () => { /* no storage */ })
  }
  look(useBlueprints.getState().loadedFor)
  useBlueprints.subscribe((s, was) => { if (s.loadedFor !== was.loadedFor) look(s.loadedFor) })
}
