/**
 * CraftGhost.ts - the placing ghost of a crafted material (TerrainLayer.tsx Marks): the piece as it will stand in that
 * cell, joined to the blocks round it (lib/materials/craft/build.ts), drawn part clear. In the field's own frame. Made
 * again only when the cell, the material in hand or the blocks change.
 */

import { Group, type Mesh } from 'three'
import { pieceAt } from '../lib/materials/craft/one'
import { clearTable } from '../lib/terrain/blocks'
import type { TerrainWorld } from '../lib/terrain/world'
import { craftMark, craftMaterials, craftMeshes, type LooseCraft } from '../terrain/craftMaterial'

/** How much of it is there. */
const GHOST = 0.62

export class CraftGhost {
  readonly group = new Group()
  private wear: LooseCraft | null = null
  private see: Uint8Array | null = null
  private at: [number, number, number] = [NaN, NaN, NaN]
  private id = 0
  private version = -1

  constructor() { this.group.name = 'terrain-craft-ghost'; this.group.visible = false }

  /** Show material `id` as it would stand at a cell (cs offsets from the field's origin), or nothing (null). Answers whether it shows. */
  show(world: TerrainWorld, version: number, cell: readonly number[] | null, id: number): boolean {
    this.group.visible = cell !== null
    if (!cell) return false
    const [x, y, z] = cell
    if (x === this.at[0] && y === this.at[1] && z === this.at[2] && id === this.id && version === this.version) return true
    this.at = [x, y, z]; this.id = id; this.version = version
    this.clear()
    const o = world.origin, place = (v: bigint, d: number): number => Number((v + BigInt(d)) & 255n)
    const { piece, corner, whole } = pieceAt(id, [place(o.x, x), place(o.y, y), place(o.z, z)], (i, j, k) => world.blockCs(x + i, y + j, z + k), (this.see ??= clearTable()))
    if (!piece) return false
    const wear = (this.wear ??= craftMaterials({ ghost: GHOST }))
    // Just inside the cell, so a neighbour's own face on its side is not drawn again.
    wear.showCell(corner + 0.5, corner + 0.5, corner + 0.5, whole ? 9 : 0.499)
    for (const m of craftMeshes(piece, wear)) {
      if (craftMark(m)?.far) { m.geometry.dispose(); continue }
      m.renderOrder = 4
      m.raycast = () => {}
      m.onBeforeRender = () => wear.turnTo(m)
      this.group.add(m)
    }
    this.group.position.set(x - corner, y - corner, z - corner)
    return true
  }

  private clear(): void {
    for (const m of [...this.group.children] as Mesh[]) { this.group.remove(m); m.geometry.dispose() }
  }

  dispose(): void { this.clear(); this.wear?.dispose(); this.wear = null }
}
