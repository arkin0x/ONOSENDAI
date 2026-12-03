/** audioPlace.test.ts: values sent only when they moved, directly, and the old browsers' setters where the parameters are missing. */
import { describe, expect, it, vi } from 'vitest'
import { PLACE_EPSILON, sendListener, sendSource, sentRecord, type ListenerLike, type PannerLike } from '../audioPlace'

const p = (): { value: number } => ({ value: 0 })

describe('sendListener', () => {
  it('sends all nine the first time, then only what moved past PLACE_EPSILON', () => {
    const l: ListenerLike = { positionX: p(), positionY: p(), positionZ: p(), forwardX: p(), forwardY: p(), forwardZ: p(), upX: p(), upY: p(), upZ: p() }
    const last = sentRecord(9)
    expect(sendListener(l, last, [1, 2, 3], [0, 0, -1], [0, 1, 0])).toBe(9)
    expect(sendListener(l, last, [1, 2, 3], [0, 0, -1], [0, 1, 0])).toBe(0)
    expect(sendListener(l, last, [1 + PLACE_EPSILON / 2, 2, 3], [0, 0, -1], [0, 1, 0])).toBe(0)
    expect(sendListener(l, last, [1.5, 2, 3], [0, 0, -1], [0, 1, 0])).toBe(1)
    expect(l.positionX!.value).toBe(1.5)
  })

  it('where a browser has no listener parameters, its setters, each only when its part moved', () => {
    const setPosition = vi.fn()
    const setOrientation = vi.fn()
    const last = sentRecord(9)
    sendListener({ setPosition, setOrientation }, last, [1, 2, 3], [0, 0, -1], [0, 1, 0])
    sendListener({ setPosition, setOrientation }, last, [1, 2, 3], [1, 0, 0], [0, 1, 0])
    expect(setPosition).toHaveBeenCalledTimes(1)
    expect(setOrientation).toHaveBeenCalledTimes(2)
  })
})

describe('sendSource', () => {
  it('sends a place once, then only what moved; the setter where there are no parameters', () => {
    const s: PannerLike = { positionX: p(), positionY: p(), positionZ: p() }
    const last = sentRecord(3)
    expect(sendSource(s, last, [4, 5, 6])).toBe(3)
    expect(sendSource(s, last, [4, 5, 6])).toBe(0)
    expect(sendSource(s, last, [4, 5, 7])).toBe(1)
    const setPosition = vi.fn()
    const old = sentRecord(3)
    sendSource({ setPosition }, old, [1, 1, 1])
    sendSource({ setPosition }, old, [1, 1, 1])
    expect(setPosition).toHaveBeenCalledTimes(1)
  })
})
