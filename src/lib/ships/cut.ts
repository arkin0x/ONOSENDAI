/**
 * cut.ts - a ship's hulls once they are cut (skiff/model.ts, sailfin/model.ts): the corners as plain arrays, kept for as
 * long as the page is open, so that a hull is cut once however often you sit down or look at your ship from behind.
 *
 * Whoever cut them: a worker while you walk (ready.ts), or the page itself where it has none.
 */

import { BufferAttribute, BufferGeometry } from 'three'

/** One mesh of a ship, to be drawn: what skiff/kit.ts Kit gives, or the same once cut. */
export interface Piece {
  readonly triangles: number
  /** A geometry of your own to draw and to dispose. */
  geometry(): BufferGeometry
}

/** A mesh's corners, by attribute: numbers, and how many a corner. */
export type CutMesh = Record<string, { array: Float32Array<ArrayBuffer>; size: number }>
/** A view of a ship: its meshes by name, as its model names them. */
export type CutShip = Record<string, CutMesh>

/** The views a ship is cut for: its cockpit's hull, the light ship, the whole ship from outside. */
export type ShipView = 'seat' | 'lite' | 'outside'

const kept = new Map<string, Record<string, Piece>>()
const keyOf = (id: string, view: ShipView): string => `${id} ${view}`

/** Every mesh of a model's parts, as arrays. */
export function cutShip(parts: object): CutShip {
  const out: CutShip = {}
  for (const [name, piece] of Object.entries(parts) as Array<[string, Piece]>) {
    const mesh: CutMesh = {}
    for (const [a, attribute] of Object.entries(piece.geometry().attributes)) mesh[a] = { array: attribute.array as Float32Array<ArrayBuffer>, size: attribute.itemSize }
    out[name] = mesh
  }
  return out
}

/** Keep a view that has been cut. The first one stays. */
export function keepCut(id: string, view: ShipView, ship: CutShip): void {
  if (kept.has(keyOf(id, view))) return
  const pieces: Record<string, Piece> = {}
  for (const [name, mesh] of Object.entries(ship)) {
    pieces[name] = {
      triangles: (mesh.position?.array.length ?? 0) / 9,
      geometry: () => {
        const g = new BufferGeometry()
        for (const [a, { array, size }] of Object.entries(mesh)) g.setAttribute(a, new BufferAttribute(array, size))
        return g
      },
    }
  }
  kept.set(keyOf(id, view), pieces)
}

export const isCut = (id: string, view: ShipView): boolean => kept.has(keyOf(id, view))

/** A view's meshes: the ones kept, or cut here and now by `model` and kept. */
export function shipPieces<T extends object>(id: string, view: ShipView, model: () => T): { [K in keyof T]: Piece } {
  if (!isCut(id, view)) keepCut(id, view, cutShip(model()))
  return kept.get(keyOf(id, view)) as { [K in keyof T]: Piece }
}
