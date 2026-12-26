/**
 * looseCopy.test.ts - the copy of a placed block that wiggles when it will not come (scene/LooseFx.tsx) looks exactly
 * like the block shown (owner, 2026-12-26, from a phone video: "weird texture on top of mossveil when trying to take",
 * and "materials - they jiggle the base block instead of the displayed block").
 */

import { describe, expect, it } from 'vitest'
import type { DataTexture, ShaderMaterial } from 'three'
import { BOX_FACE_TILES, copyLook, copyPiece } from '../LooseFx'
import { tileTexture } from '../quarryDrops'
import { blockKind } from '../../lib/terrain/blocks'
import { onePiece, pieceAt } from '../../lib/materials/craft/one'
import { clearTable } from '../../lib/terrain/blocks'
import { GLASS } from '../../lib/materials/craft/cells'

const pixels = (m: ShaderMaterial): Uint8Array => ((m.uniforms.uMap.value as DataTexture).image.data as Uint8Array)
const same = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((v, i) => v === b[i])

describe("a stuck block's copy wears the block's own tiles", () => {
  it('Mossveil: its moss top on top, its sides on the sides, its bottom below, as the block is drawn', () => {
    const kind = blockKind(4)!
    expect(kind.name).toBe('Mossveil')
    const { materials } = copyLook(kind)
    const tile = (face: number): Uint8Array => tileTexture(kind, face).image.data as Uint8Array
    // BoxGeometry's faces: +x, -x, +y (top), -y (bottom), +z, -z.
    expect(BOX_FACE_TILES).toEqual([1, 1, 0, 2, 1, 1])
    expect(same(pixels(materials[2]!), tile(0))).toBe(true)
    expect(same(pixels(materials[3]!), tile(2))).toBe(true)
    for (const side of [0, 1, 4, 5]) expect(same(pixels(materials[side]!), tile(1))).toBe(true)
    // The top is not the side's tile (the copy wore the side's on top).
    expect(same(tile(0), tile(1))).toBe(false)
  })
})

describe("a stuck material's copy is the piece shown in its cell", () => {
  // A row of Darkglass, three along x, in an otherwise empty world: the middle one is part of the row, not a cube.
  const row = new Set(['4,5,6', '5,5,6', '6,5,6'])
  const world = { origin: { x: 1000n, y: 2000n, z: 3000n }, blockCs: (x: number, y: number, z: number): number => (row.has(`${x},${y},${z}`) ? GLASS : 0) }

  it('joined to the blocks round it, as the world and the placing ghost build it', () => {
    const at = copyPiece(world as never, [5, 5, 6], GLASS)!
    expect(at.piece).not.toBeNull()
    expect(at.whole).toBe(false)
    const place = (v: bigint, d: number): number => Number((v + BigInt(d)) & 255n)
    const ghost = pieceAt(GLASS, [place(1000n, 5), place(2000n, 5), place(3000n, 6)], (i, j, k) => world.blockCs(5 + i, 5 + j, 6 + k), clearTable())
    expect(at.corner).toBe(ghost.corner)
    expect(Array.from(at.piece!.solid.floats)).toEqual(Array.from(ghost.piece!.solid.floats))
    expect(Array.from(at.piece!.glass.floats)).toEqual(Array.from(ghost.piece!.glass.floats))
  })

  it('never the loose piece (a whole block of it) where it stands among others', () => {
    const at = copyPiece(world as never, [5, 5, 6], GLASS)!
    const loose = onePiece(GLASS)!
    expect(at.piece).not.toBe(loose)
    expect(Array.from(at.piece!.glass.floats)).not.toEqual(Array.from(loose.glass.floats))
  })

  it('alone, it is its loose piece, all its own', () => {
    const alone = { origin: world.origin, blockCs: (x: number, y: number, z: number): number => (x === 5 && y === 5 && z === 6 ? GLASS : 0) }
    const at = copyPiece(alone as never, [5, 5, 6], GLASS)!
    expect(at.whole).toBe(true)
  })
})
