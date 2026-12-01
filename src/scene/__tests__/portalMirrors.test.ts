/**
 * portalMirrors.test.ts - the live view's budget (scene/portalRegistry.ts;
 * DECK-0003 §1.20): at most one or two at a time, the nearest on screen
 * within reach, only with the far end in the scene, every third frame, and
 * frames kept coming only while a window is near and on screen.
 */

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Mesh, ShaderMaterial } from 'three'
import { MIRROR, chooseLive, mirrorFrame, pickLive, portalsAnimating, registerWindow, setNearOnScreen, type MirrorCandidate } from '../portalRegistry'

const c = (id: number, distance: number, onScreen = true, farEndInScene = true): MirrorCandidate => ({ id, distance, onScreen, farEndInScene })

describe('which windows get a live view', () => {
  it('the nearest that qualify, capped', () => {
    const cands = [c(0, 30), c(1, 5), c(2, 12), c(3, 2)]
    expect(chooseLive(cands, MIRROR.maxLive)).toEqual([3, 1])
    expect(chooseLive(cands, MIRROR.maxLiveTouch)).toEqual([3])
  })

  it('never one off screen, too far, or whose far end is not in the scene', () => {
    expect(chooseLive([c(0, 1, false), c(1, MIRROR.nearCells + 1), c(2, 3, true, false)], 2)).toEqual([])
    expect(chooseLive([c(0, MIRROR.nearCells)], 2)).toEqual([0])
  })

  it('a phone gets one smaller view, everyone a view every third frame', () => {
    expect(MIRROR.maxLiveTouch).toBe(1)
    expect(MIRROR.sizeTouch).toBeLessThan(MIRROR.size)
    expect([0, 1, 2, 3, 4, 5, 6].filter(mirrorFrame)).toEqual([0, 3, 6])
  })
})

describe('frames for a moving shimmer', () => {
  it('only while a window is near and on screen', () => {
    expect(portalsAnimating()).toBe(false)
    const stop = registerWindow({ item: 'k', mesh: {} as Mesh, material: {} as ShaderMaterial })
    expect(portalsAnimating()).toBe(true)
    setNearOnScreen(0)
    expect(portalsAnimating()).toBe(false)
    setNearOnScreen(1)
    stop()
    expect(portalsAnimating()).toBe(false)
  })
})

describe('review of #1013: a frame allocates nothing', () => {
  it('pickLive writes the nearest into the list it is given, and reads only the first n', () => {
    const out: number[] = [9, 9, 9]
    const cands = [c(0, 30), c(1, 5), c(2, 12), c(3, 2)]
    expect(pickLive(cands, 4, 2, out)).toBe(2)
    expect(out).toEqual([3, 1])
    expect(pickLive(cands, 2, 2, out)).toBe(2)
    expect(out).toEqual([1, 0])
    expect(pickLive(cands, 0, 2, out)).toBe(0)
    expect(out).toEqual([])
  })

  it('the render loop puts every window back however it ends, and copies the camera without its children', () => {
    const src = readFileSync(join(__dirname, '..', 'PortalMirrors.tsx'), 'utf8')
    const loop = src.slice(src.indexOf('useFrame((state) => {'), src.indexOf('/**', src.indexOf('useFrame((state) => {')))
    expect(loop).toContain('finally {')
    expect(loop).toContain('cam.copy(camera, false)')
    expect(loop).not.toMatch(/\[\.\.\.|\.map\(|\.filter\(|new Set\(|new Array/)
  })
})

describe('review of #1013: an avatar is never a window', () => {
  it('only under a PortalItem, which avatars never have', async () => {
    const { drawsWindow } = await import('../ShardMesh')
    const shard = { extra: { portal: true } } as never
    expect(drawsWindow({ shard, world: true }, true)).toBe(true)
    expect(drawsWindow({ shard, world: true }, false)).toBe(false)
    expect(drawsWindow({ shard, world: true, ghost: true }, true)).toBe(false)
    const avatar = readFileSync(join(__dirname, '..', 'AvatarShape.tsx'), 'utf8')
    expect(avatar).not.toContain('PortalItem')
    expect(readFileSync(join(__dirname, '..', 'WorldShards.tsx'), 'utf8')).toContain('<PortalItem.Provider value={shardKey}>')
  })
})

describe('the owner\'s test of 2026-11-30: smooth sparkles', () => {
  it('the shimmer moves on continuous time: no floor() or step() of time, and frames keep coming for any window on screen', () => {
    const src = readFileSync(join(__dirname, '..', 'PortalWindow.tsx'), 'utf8')
    const shader = src.slice(src.indexOf('const FRAGMENT'), src.indexOf('`', src.indexOf('const FRAGMENT') + 30) + 1)
    expect(shader).not.toMatch(/floor\([^)]*uTime/)
    expect(shader).not.toMatch(/step\([^)]*uTime/)
    expect(shader).toContain('sin(uTime')
    expect(src).toContain('material.uniforms.uTime.value = state.clock.elapsedTime')
    const mirrors = readFileSync(join(__dirname, '..', 'PortalMirrors.tsx'), 'utf8')
    expect(mirrors).toContain('setNearOnScreen(seen)')
  })
})
