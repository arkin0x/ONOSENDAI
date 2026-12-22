/** followDrag.test.ts - only a clear drag lets go of you in VIEW behind you (owner, 2026-12-21), never a tap or a brush. */
import { describe, expect, it } from 'vitest'
import { FollowDrag } from '../followDrag'
import { FOLLOW_DRAG_BUSY_PX, FOLLOW_DRAG_MOUSE_PX, FOLLOW_DRAG_PX } from '../followSettings'

describe('the drag that lets go of you', () => {
  it('a finger past the distance is one, once; a tap and a brush are not', () => {
    const d = new FollowDrag()
    d.down(1, 0, 0, false)
    expect(d.move(1, FOLLOW_DRAG_PX * 0.6, 0, false)).toBe(false)
    expect(d.up(1)).toBe(true)
    d.down(1, 0, 0, false)
    expect(d.move(1, FOLLOW_DRAG_PX * 0.6, 0, false)).toBe(false)
    expect(d.move(1, FOLLOW_DRAG_PX * 0.5, 0, false)).toBe(true)
    expect(d.move(1, 100, 0, false)).toBe(false)
    expect(d.up(1)).toBe(false)
  })
  it('a finger trembling in place never adds up to one', () => {
    const d = new FollowDrag()
    d.down(1, 0, 0, false)
    for (let i = 0; i < 100; i++) expect(d.move(1, i % 2 ? 6 : -6, 0, false)).toBe(false)
  })
  it('with a thumb on a control it takes a longer one', () => {
    const d = new FollowDrag()
    d.down(2, 0, 0, false)
    expect(d.move(2, FOLLOW_DRAG_PX + 5, 0, true)).toBe(false)
    expect(d.move(2, FOLLOW_DRAG_BUSY_PX - FOLLOW_DRAG_PX, 0, true)).toBe(true)
  })
  it('the mouse needs less, and a second finger is a pan or a pinch, not this', () => {
    const d = new FollowDrag()
    d.down(1, 0, 0, true)
    expect(d.move(1, 0, FOLLOW_DRAG_MOUSE_PX, false)).toBe(true)
    d.down(1, 0, 0, false)
    d.down(2, 50, 50, false)
    expect(d.move(1, 500, 0, false)).toBe(false)
    expect(d.move(2, 500, 0, false)).toBe(false)
  })
  it('the browser\'s own moves mid-drag, saying no button is down, never end it; a free mouse let go off the page does', () => {
    const d = new FollowDrag()
    d.down(1, 0, 0, true)
    expect(d.move(1, FOLLOW_DRAG_MOUSE_PX * 0.6, 0, false)).toBe(false)
    d.bare(0, 0, true)
    d.bare(0, -700, true)
    d.bare(0, 0, false)
    expect(d.move(1, FOLLOW_DRAG_MOUSE_PX * 0.6, 0, false)).toBe(true)
    d.down(1, 0, 0, true)
    d.bare(3, 0, false)
    expect(d.move(1, 500, 0, false)).toBe(false)
  })
})
