/**
 * shardMark.ts - CREATE A SHARD's mark (the milestone ladder, lib/ladder/worldFacts.ts): the workshop's library is kept
 * for the browser, not per identity, and saving a shard sends nothing anywhere, so nothing else says which identity
 * built it. While the ladder runs, an edit that grows a workshop shard into a real shape (grewIntoShape: one already in
 * the list, SHAPE_MIN_POINTS distinct points now and fewer before) marks `shard` for the identity on screen
 * (store/craftMarks.ts), once, with its first time. An import, a paste or a copy adds a shard new to the list and marks
 * nothing. Device-local; nothing is published.
 */

import { useWorkshop } from './useWorkshop'
import { useCyberspace } from './useCyberspace'
import { noteCraft } from './craftMarks'
import { SHARD_MARK, grewIntoShape } from '../lib/ladder/worldFacts'

let watching: (() => void) | null = null

/** Start watching the workshop's edits. Returns how to stop (tests). */
export function watchShardMaking(): () => void {
  if (watching) return watching
  const stop = useWorkshop.subscribe((s, p) => {
    if (s.shards === p.shards) return
    const me = useCyberspace.getState().identity.pubkey
    if (me && grewIntoShape(p.shards, s.shards)) noteCraft(me, SHARD_MARK)
  })
  watching = () => { stop(); watching = null }
  return watching
}
