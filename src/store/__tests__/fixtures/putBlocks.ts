import type { TerrainSession } from '../../useTerrain'
import type { foldStored as Fold } from '../../../lib/terrain/chunkStore'

/** Blocks of yours in the chunks round you without the reach or the bag of a real PLACE, on screen and in storage: `[x, y, z, id]`, in chunk cells. */
export function putBlocks(s: TerrainSession, foldStored: typeof Fold, blocks: ReadonlyArray<readonly [number, number, number, number]>): void {
  const by = new Map<string, { slot: NonNullable<ReturnType<TerrainSession['world']['locate']>['slot']>; set: Map<number, number> }>()
  for (const [x, y, z, id] of blocks) {
    const { slot, cell } = s.world.locate(x, y, z)
    if (!slot?.own) continue
    s.world.setCs(x, y, z, id)
    slot.own[cell] = id
    if (!by.has(slot.key)) by.set(slot.key, { slot, set: new Map() })
    by.get(slot.key)!.set.set(cell, id)
  }
  if (!s.db) return
  for (const [key, { slot, set }] of by) {
    const revision = slot.revision ?? 2, ask = { plane: s.plane as 0 | 1, revision, grounds: new Map([[revision, slot.generated!]]) }
    // What waits in the log goes into the layer first: it was before these.
    void foldStored(s.db, s.owner, key, ask, Date.now())
    void foldStored(s.db, s.owner, key, { ...ask, set }, Date.now())
  }
}
