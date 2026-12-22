/**
 * cameraSnap.test.ts - RECALL's one cut (owner, 2026-12-07, item 20: "Recall is instant, with no lerp"): asked once,
 * taken once by the next frame, and stale after a second with no frame, so it never cuts a later move.
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { askCameraSnap, takeCameraSnap } from '../cameraSnap'

afterEach(() => { vi.useRealTimers(); takeCameraSnap() })

describe('the camera snap', () => {
  it('is nothing until asked, then once', () => {
    expect(takeCameraSnap()).toBe(false)
    askCameraSnap()
    expect(takeCameraSnap()).toBe(true)
    expect(takeCameraSnap()).toBe(false)
  })

  it('goes stale when no frame takes it within a second (a hidden tab)', () => {
    let now = 1000
    vi.spyOn(performance, 'now').mockImplementation(() => now)
    askCameraSnap()
    now += 1500
    expect(takeCameraSnap()).toBe(false)
    askCameraSnap()
    now += 900
    expect(takeCameraSnap()).toBe(true)
    vi.restoreAllMocks()
  })
})
