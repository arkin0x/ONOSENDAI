/**
 * blockCube.test.ts: a hyperjump block's cube is one cell across, never under one gibson, at small scales, and gives
 * way to the marker held on screen where it would be under BLOCK_CUBE_MIN_PX, or the scale is coarser than the cells
 * (owner, 2026-12-11).
 */
import { describe, expect, it } from 'vitest'
import { BLOCK_CUBE_MIN_PX, BLOCK_CUBE_SCALE_MAX, blockCubeShown, blockCubeSide } from '../blockCube'
import { DEST_CUBE_PX, pixelsForCells, projScaleOf } from '../../markerSize'
import { OCCUPANCY_SCALE_MAX } from '../../space'

const proj = projScaleOf(900, 55)

describe('a block cube, one cell and never under a gibson', () => {
  it('is max(1 cell, 1 gibson) at every scale', () => {
    for (const scaleExp of [-3, -1, 0, 1, 3, 12, 20, 33]) {
      expect(blockCubeSide(scaleExp)).toBe(Math.max(1, 2 ** -scaleExp))
    }
    // At 2^0 a cell is a gibson; finer than that (a gibson wider than a cell) the gibson is the floor.
    expect(blockCubeSide(0)).toBe(1)
    expect(blockCubeSide(-2)).toBe(4)
    expect(blockCubeSide(20)).toBe(1)
  })

  it('hands over at the size the selected marker is held at, and up to the last scale of cells', () => {
    expect(BLOCK_CUBE_MIN_PX).toBe(DEST_CUBE_PX)
    expect(BLOCK_CUBE_SCALE_MAX).toBe(OCCUPANCY_SCALE_MAX)
  })

  it('is the cube at small scales while it is at least the threshold on screen', () => {
    for (const scaleExp of [0, 3, 16, BLOCK_CUBE_SCALE_MAX]) {
      for (const depth of [2, 10, 40]) {
        expect(pixelsForCells(blockCubeSide(scaleExp), depth, proj)).toBeGreaterThanOrEqual(BLOCK_CUBE_MIN_PX)
        expect(blockCubeShown(scaleExp, depth, proj)).toBe(true)
      }
    }
  })

  it('swaps to the marker past the threshold: a wide view where one cell is under 16 px', () => {
    // The depth where one cell is exactly the threshold on screen.
    const edge = proj / BLOCK_CUBE_MIN_PX
    expect(blockCubeShown(4, edge * 0.99, proj)).toBe(true)
    expect(blockCubeShown(4, edge * 1.01, proj)).toBe(false)
    expect(blockCubeShown(4, edge * 10, proj)).toBe(false)
  })

  it('is never the cube coarser than the cells, however near: cyberspace scale keeps its look', () => {
    for (const scaleExp of [BLOCK_CUBE_SCALE_MAX + 1, 49, 82, 84]) {
      expect(blockCubeShown(scaleExp, 0.5, proj)).toBe(false)
    }
  })
})
