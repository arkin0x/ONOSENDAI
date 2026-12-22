/**
 * field.ts - a chunk's blocks with PAD cells of its neighbours round them, as the crafted materials are built from
 * (build.ts) and walked into (lib/terrain/walls.ts).
 */

import { crafted, fieldSide, PAD, type CraftField } from './cells'
import { materialsOn } from '../released'
import { aroundIndex } from '../../terrain/light'

/** Whether a chunk holds any crafted block. */
export function hasCraft(blocks: Uint8Array): boolean {
  if (!materialsOn()) return false
  for (let i = 0; i < blocks.length; i++) if (crafted(blocks[i])) return true
  return false
}

const holds = new WeakMap<object, { blocks: Uint8Array; version: number; any: boolean }>()
/** Whether a loaded chunk does, looked for once for each version of its blocks. */
export function slotHasCraft(slot: { blocks: Uint8Array | null; version: number }): boolean {
  if (!slot.blocks) return false
  let h = holds.get(slot)
  if (!h || h.blocks !== slot.blocks || h.version !== slot.version) holds.set(slot, (h = { blocks: slot.blocks, version: slot.version, any: hasCraft(slot.blocks) }))
  return h.any
}

/** A chunk's place modulo 256, for the patterns that follow it. */
export function placeOf(base: { x: bigint; y: bigint; z: bigint }): [number, number, number] {
  return [Number(base.x & 255n), Number(base.y & 255n), Number(base.z & 255n)]
}

/** The field of a chunk from its own blocks and its 26 neighbours' (light.ts aroundIndex; null is open space). */
export function chunkField(around: ReadonlyArray<Uint8Array | null>, at: [number, number, number]): CraftField {
  const n = fieldSide(32), blocks = new Uint8Array(n * n * n)
  // Each axis in three spans: the neighbour's last PAD cells, the chunk's own 32, the other neighbour's first PAD.
  const spans = [{ d: -1, from: 32 - PAD, to: 32, out: 0 }, { d: 0, from: 0, to: 32, out: PAD }, { d: 1, from: 0, to: PAD, out: PAD + 32 }]
  for (const sy of spans) for (const sz of spans) for (const sx of spans) {
    const b = around[aroundIndex(sx.d, sy.d, sz.d)]
    if (!b) continue
    for (let y = sy.from; y < sy.to; y++) for (let z = sz.from; z < sz.to; z++) {
      const o = 32 * z + 1024 * y
      blocks.set(b.subarray(o + sx.from, o + sx.to), sx.out + n * (sz.out + z - sz.from + n * (sy.out + y - sy.from)))
    }
  }
  return { side: 32, blocks, at }
}
