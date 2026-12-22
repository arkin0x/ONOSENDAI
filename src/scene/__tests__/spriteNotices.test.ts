/**
 * spriteNotices.test.ts - the frame that draws the sprites only goes through its own numbers (scene/spriteNotices.ts):
 * the page is asked what is in front of one after the frame, and what was seen is told then too (review of #1380).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { window?: unknown }).window ??= globalThis
const did = vi.hoisted(() => ({ rects: 0, points: 0, told: [] as string[], cover: null as unknown }))
vi.mock('../../store/spriteWatch', () => ({ unseenSprite: (id: string) => !did.told.includes(id), noteSpritesSeen: (ids: string[]) => { did.told.push(...ids) } }))
vi.mock('../TerrainLayer', () => ({ blockOcclusion: () => null }))
vi.mock('../StopField', () => ({ behindEarth: () => false }))
vi.mock('../../store/useTerrain', () => ({ terrainSession: {} }))
vi.mock('../../hooks/useCanvasTap', () => ({ isSceneTarget: (t: unknown) => t === 'scene' }))

import { Object3D, PerspectiveCamera } from 'three'
import { SpriteNotice } from '../sprites/spriteNotice'
import { noteDrawn } from '../spriteNotices'

const camera = new PerspectiveCamera(60, 390 / 844, 0.1, 5000)
camera.updateMatrixWorld()
const canvas = { getBoundingClientRect: () => { did.rects++; return { left: 0, top: 0, width: 390, height: 844 } } }
const view = { camera, scene: { fog: null }, size: { height: 844 }, gl: { domElement: canvas } }
const out = { head: new Float32Array([0, 0, -30]), tail: new Float32Array([0, 0, -30, 1]), look: new Float32Array([1, 1, 1, 0.5]), seed: new Float32Array([1, 0]) }
const field = { spriteOf: () => ({ id: 'a' }) }
const mesh = new Object3D()

beforeEach(() => {
  vi.useFakeTimers()
  did.rects = 0; did.points = 0; did.told = []; did.cover = 'scene'
  vi.stubGlobal('document', { elementFromPoint: () => { did.points++; return did.cover } })
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

/** Frames for a second and a half; `after` runs what waits for the frame's end. */
function frames(after: () => void): void {
  const notice = new SpriteNotice()
  for (let t = 0; t < 1.5; t += 0.05) {
    const was = { ...did, told: did.told.length }
    noteDrawn(notice, t, 1, field as never, out as never, mesh, {} as never, view as never)
    expect([did.rects, did.points, did.told.length]).toEqual([was.rects, was.points, was.told])
    after()
  }
}

describe('in the frame', () => {
  it('nothing is asked of the page and nothing told; after it, both are', () => {
    frames(() => vi.advanceTimersByTime(1))
    expect(did.rects).toBeGreaterThan(0)
    expect(did.points).toBeGreaterThan(0)
    expect(did.told).toEqual(['a'])
  })

  it('a panel over it still hides it', () => {
    did.cover = 'panel'
    frames(() => vi.advanceTimersByTime(1))
    expect(did.points).toBeGreaterThan(0)
    expect(did.told).toEqual([])
  })

  it('a page too busy to ask between two looks does not count one twice or lose it', () => {
    let n = 0
    frames(() => { if (++n % 6 === 0) vi.advanceTimersByTime(1) })
    expect(did.told).toEqual(['a'])
  })
})
