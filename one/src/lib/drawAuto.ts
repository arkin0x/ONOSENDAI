/**
 * drawAuto.ts - a new shard's DRAW follows what it holds until its author
 * picks one (owner, 2026-12-11: "the workshop should default to POINTS. once
 * you have >1 point, it switches to LINES. Once you have >0 faces, it
 * switches to SOLID. If the user overrides it, it stays overridden
 * regardless of any vert or face count").
 *
 * While a shard is automatic its `mode` is worked out from its counts after
 * every edit, both ways: 0 or 1 point is POINTS, more than 1 point and no
 * faces is LINES, any face is SOLID, and deleting walks it back down. A DRAW
 * picked by hand turns that off for good.
 *
 * The mark is the workshop's own, kept on the shard as it is stored on this
 * device and in its undo steps, never in a payload: sno-core's toPayload
 * writes only the fields it knows and `extra`, so the mark changes no id, no
 * signature and no hash, and a published shard carries the DRAW it held when
 * it went out. The mark holds the shard's own id, so it means "automatic"
 * only on the shard it was made for: every copy (DUPLICATE, a copy opened in
 * place, an import's UPDATE, anything read back from a payload) has another
 * id or no mark, and keeps the DRAW it was made with, as an overridden shard.
 */

import type { ShardModel } from 'sno-core/shards'

type ShardMode = ShardModel['mode']

/** A shard as the workshop stores it: `drawAuto`, when it is the shard's own id, makes DRAW follow the counts. */
type Marked = ShardModel & { drawAuto?: string }

/** Whether a shard's DRAW still follows what it holds. */
export function drawIsAuto(s: Pick<ShardModel, 'id'> | null | undefined): boolean {
  return !!s && (s as Marked).drawAuto === s.id
}

/** The DRAW an automatic shard takes for what it holds: POINTS for 0 or 1 point, LINES for more, SOLID once it has a face. */
export function autoDraw(s: Pick<ShardModel, 'vertices' | 'faces'>): ShardMode {
  if (s.faces.length > 0) return 'solid'
  return s.vertices.length > 1 ? 'lines' : 'points'
}

/** `s` made automatic, its DRAW set for what it holds. */
export function withDrawAuto<T extends ShardModel>(s: T): T {
  return { ...s, drawAuto: s.id, mode: autoDraw(s) } as T
}

/** `s` with DRAW no longer automatic (a DRAW picked by hand, an import's own): the mark gone, `mode` as it is. */
export function drawOverridden<T extends ShardModel>(s: T): T {
  if (!('drawAuto' in s)) return s
  const { drawAuto: _gone, ...rest } = s as T & { drawAuto?: string }
  void _gone
  return rest as unknown as T
}

/** After an edit: an automatic shard's DRAW for what it now holds; anything else, the same object. */
export function followDraw<T extends ShardModel>(s: T): T {
  if (!drawIsAuto(s)) return s
  const mode = autoDraw(s)
  return mode === s.mode ? s : { ...s, mode }
}
