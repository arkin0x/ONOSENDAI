/**
 * importKeep.ts - what an import's UPDATE does with a shard you have edited.
 *
 * arkinox, 2026-11-30: "Can we make the UPDATE only update from the import
 * if the import is newer than the latest edit in the workshop existing
 * version? I tweak things and would like to keep those tweaks."
 *
 * Kit zips are rebuilt often and every entry carries the build's time (or a
 * fixed one), so a file's date says nothing about whether that piece
 * changed. What the workshop knows instead is what it last received: every
 * import (new, copy or update) leaves a mark on the shard it made, `lastImport`,
 * with the fingerprint of the import and the fingerprint of the shard as the
 * import left it. The mark is editor data, like groups (lib/shardGroups.ts):
 * stored with the shard, never in its payload (sno-core toPayload writes only
 * the fields it knows), so it never reaches a relay.
 *
 * On UPDATE (updateVerdict):
 * - the import is the one last received: nothing new, the shard is left as it
 *   is ('current', UP TO DATE);
 * - the shard is as that import left it: the new one comes in ('apply');
 * - the shard was edited since: it is kept ('kept'), and the row offers the
 *   kit's version as a copy beside it, or over it, on a press. An edit the
 *   update carries anyway (the WALK word, bounce, springboard and origin, kept when
 *   the file says nothing of them) loses nothing, so the update goes ahead;
 * - a shard imported before marks existed: when updating it would change
 *   nothing it is UP TO DATE and gets its mark now; otherwise it is kept
 *   (KEPT YOURS), since nothing says whether it or the kit changed. Its time
 *   is no guide (an edit just after an import, a burst of edits): a wrong
 *   keep costs one press (OVERWRITE n KEPT), a wrong update costs a tweak.
 *
 * The fingerprints are lib/published.ts `fingerprint` over the payload with
 * the name set aside (UPDATE keeps your name for a piece, and renaming is
 * not an edit to lose).
 */

import { normalizeStored, toPayload, type ShardModel } from 'sno-core/shards'
import { fingerprint } from './published'
import { CONSTRAIN_FIELD, chosenConstrainOf } from './walkConstrain'
import { BOUNCE_FIELD, SPRINGBOARD_FIELD, bounceOf, springboardOf } from './walkBounce'
import { ORIGIN_FIELD, originIsCorner } from './shardOrigin'

/** What a shard last received from an import. */
export interface ImportMark {
  /** The import's fingerprint (importPrint). */
  from: string
  /** The shard's, as that import left it (importPrint). */
  local: string
  /** The same without the fields an update carries over from the bench (corePrint). */
  core: string
  /** When, ms. */
  at: number
}

type Marked = ShardModel & { lastImport?: ImportMark }

/** The fields an UPDATE keeps from the bench when the file says nothing of them (store/useWorkshop replaceShard). */
const CARRIED = [CONSTRAIN_FIELD, BOUNCE_FIELD, SPRINGBOARD_FIELD, ORIGIN_FIELD]

/** A shard's content fingerprint: its payload as stored, the name set aside. */
export function importPrint(s: ShardModel): string {
  return fingerprint(JSON.stringify(toPayload(normalizeStored({ ...s, name: '' }))))
}

/** The same, without the WALK word, bounce, springboard and origin. */
export function corePrint(s: ShardModel): string {
  if (!s.extra) return importPrint(s)
  const extra = Object.fromEntries(Object.entries(s.extra).filter(([k]) => !CARRIED.includes(k)))
  return importPrint({ ...s, extra: Object.keys(extra).length ? extra : undefined })
}

/** What `s` last received from an import, or null (never imported, or imported before marks existed). */
export function lastImportOf(s: ShardModel | null | undefined): ImportMark | null {
  const m = (s as Marked | null | undefined)?.lastImport
  return m && typeof m === 'object' && typeof m.from === 'string' && typeof m.local === 'string' && typeof m.core === 'string' ? m : null
}

/** `s` marked as just made from an import whose fingerprint is `from`. */
export function withImportMark<T extends ShardModel>(s: T, from: string, at = Date.now()): T {
  const { lastImport: _had, ...bare } = s as T & { lastImport?: ImportMark }
  void _had
  return { ...bare, lastImport: { from, local: importPrint(bare as T), core: corePrint(bare as T), at } } as unknown as T
}

/** `s` without its mark (a duplicate is a shard of its own). */
export function withoutImportMark<T extends ShardModel>(s: T): T {
  if ((s as Marked).lastImport === undefined) return s
  const { lastImport: _had, ...bare } = s as T & { lastImport?: ImportMark }
  void _had
  return bare as T
}

const sameCarried = (a: ShardModel, b: ShardModel): boolean =>
  chosenConstrainOf(a) === chosenConstrainOf(b) && bounceOf(a) === bounceOf(b) && springboardOf(a) === springboardOf(b) && originIsCorner(a) === originIsCorner(b)

/**
 * What UPDATE does with `local` given an import printed `from` (importPrint
 * of the incoming model): 'current' (nothing new), 'apply' (replace it),
 * 'kept' (yours was edited since its last import; `tracked` false when it
 * was imported before marks existed, so it is not known which side changed).
 * `merged` is what replacing it would make (store/useWorkshop updatedShard),
 * asked for only when needed.
 */
export type UpdateVerdict = { act: 'current' | 'apply' } | { act: 'kept'; tracked: boolean }

export function updateVerdict(local: ShardModel, from: string, merged: () => ShardModel): UpdateVerdict {
  const mark = lastImportOf(local)
  if (!mark) return importPrint(merged()) === importPrint(local) ? { act: 'current' } : { act: 'kept', tracked: false }
  if (from === mark.from) return { act: 'current' }
  if (importPrint(local) === mark.local) return { act: 'apply' }
  // Only what the update keeps from the bench changed: nothing is lost by it.
  if (corePrint(local) === mark.core && sameCarried(merged(), local)) return { act: 'apply' }
  return { act: 'kept', tracked: true }
}
