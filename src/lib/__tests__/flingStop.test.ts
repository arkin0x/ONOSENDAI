/**
 * flingStop.test.ts - a finger that lands on a box that scrolled within
 * FLING_STOP_MS (or inside one) only stops its glide (lib/flingStop.ts;
 * review of #1238, owner item #72).
 */
import { describe, expect, it } from 'vitest'
import { FLING_STOP_MS, noteScroll, stopsAFling } from '../flingStop'

/** A box inside a panel inside a page, as parentElement sees them. */
function tree() {
  const page = { parentElement: null } as unknown as Element
  const panel = { parentElement: page } as unknown as Element
  const button = { parentElement: panel } as unknown as Element
  return { page, panel, button }
}

describe('stopsAFling', () => {
  it('is true just after the panel holding the press scrolled, and false once it has been still FLING_STOP_MS', () => {
    const { panel, button } = tree()
    noteScroll(panel, 1000)
    expect(stopsAFling(button, 1000 + 10)).toBe(true)
    expect(stopsAFling(panel, 1000 + FLING_STOP_MS - 1)).toBe(true)
    expect(stopsAFling(button, 1000 + FLING_STOP_MS)).toBe(false)
  })

  it('a scroll of another box, or none at all, is no stop', () => {
    const { button } = tree()
    const other = tree()
    noteScroll(other.panel, 2000)
    expect(stopsAFling(button, 2005)).toBe(false)
    expect(stopsAFling(null, 2005)).toBe(false)
  })
})
