import { describe, expect, it } from 'vitest'
import { TINES } from '../notes'
import { nearestReady, preparingOrder } from '../voidVoice'

describe('a tine played before its own recording is ready', () => {
  it('every tine is prepared, each once', () => {
    expect([...preparingOrder()].sort((a, b) => a - b)).toEqual(Array.from({ length: TINES }, (_, i) => i))
  })
  it('after the first five, every tine has one near enough to sound by', () => {
    const first = new Set(preparingOrder().slice(0, 5))
    for (let i = 0; i < TINES; i++) expect(nearestReady(i, (k) => first.has(k)), `tine ${i}`).not.toBeNull()
  })
  it('its own when it is ready, the nearest when not, none when all are far', () => {
    expect(nearestReady(7, (k) => k === 7 || k === 8)).toBe(7)
    expect(nearestReady(7, (k) => k === 8 || k === 4)).toBe(8)
    expect(nearestReady(0, (k) => k === 12)).toBeNull()
  })
})
