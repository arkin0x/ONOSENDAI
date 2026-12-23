import { describe, expect, it } from 'vitest'
import { letDown } from '../voidVoice'

describe('the end of an echo', () => {
  it('goes evenly to nothing over its last stretch, and is left alone before it', () => {
    const d = new Float32Array(100).fill(1)
    letDown(d, 40)
    expect(d[99]).toBe(0)
    expect(d[79]).toBeCloseTo(0.5, 6)
    expect(d[60]).toBeCloseTo(0.975, 6)
    expect(Array.from(d.subarray(0, 60)).every((v) => v === 1)).toBe(true)
  })
  it('a sound shorter than that is let down too', () => {
    const d = new Float32Array(10).fill(1)
    letDown(d, 40)
    expect(d[9]).toBe(0)
    expect(d[0]).toBeCloseTo(9 / 40, 6)
  })
})
