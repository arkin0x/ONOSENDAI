/**
 * portalMirrors.test.ts - the live view's budget (scene/portalRegistry.ts;
 * DECK-0003 §1.19): at most one or two at a time, the nearest on screen
 * within reach, only with the far end in the scene, every third frame, and
 * frames kept coming only while a window is near and on screen.
 */

import { describe, expect, it } from 'vitest'
import type { Mesh, ShaderMaterial } from 'three'
import { MIRROR, chooseLive, mirrorFrame, portalsAnimating, registerWindow, setNearOnScreen, type MirrorCandidate } from '../portalRegistry'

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
