import type { TerrainSession } from '../../useTerrain'
import type { CellEdit, writeEdits as Write } from '../../../lib/terrain/chunkStore'

/** Blocks of yours in the chunks round you without the reach or the bag of a real PLACE, on screen and in storage: `[x, y, z, id]`, in chunk cells. */
export function putBlocks(s: TerrainSession, writeEdits: typeof Write, blocks: ReadonlyArray<readonly [number, number, number, number]>): void {
  const by = new Map<string, { slot: NonNullable<ReturnType<TerrainSession['world']['locate']>['slot']>; edits: CellEdit[] }>()
  for (const [x, y, z, id] of blocks) {
    const { slot, cell } = s.world.locate(x, y, z)
    if (!slot?.own) continue
    const before = slot.own[cell]
    s.world.setCs(x, y, z, id)
    slot.own[cell] = id
    if (before === id) continue
    if (!by.has(slot.key)) by.set(slot.key, { slot, edits: [] })
    by.get(slot.key)!.edits.push({ cell, id, before })
  }
  if (!s.db || !by.size) return
  void writeEdits(s.db, s.owner, [...by].map(([chunk, { slot, edits }]) => ({ chunk, ground: slot.generated ?? null, revision: slot.revision ?? 2, edits })), Date.now())
}
