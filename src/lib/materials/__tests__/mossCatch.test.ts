/**
 * mossCatch.test.ts - Mossweave catches you, on a floor (owner, rulings of
 * 2026-12-25): the rule alone, frame by frame.
 */

import { describe, expect, it } from 'vitest'
import { CAUGHT_STEP_UP, catchFrame, freshCatch, letGo, type CatchFrame } from '../mossCatch'

const ground = (moss: boolean): CatchFrame => ({ able: true, air: false, jumped: false, doubled: false, moss })
const air = (jumped: boolean, doubled = false): CatchFrame => ({ able: true, air: true, jumped, doubled, moss: false })
const OFF: CatchFrame = { able: false, air: false, jumped: false, doubled: false, moss: true }

describe('Mossweave catches you', () => {
  it('standing on it has you; walking off it lets go', () => {
    const s = freshCatch()
    expect(catchFrame(s, ground(false))).toBe(false)
    expect(catchFrame(s, ground(true))).toBe(true)
    expect(s.caught).toBe(true)
    expect(catchFrame(s, ground(true))).toBe(false)
    expect(catchFrame(s, ground(false))).toBe(true)
    expect(s.caught).toBe(false)
  })

  it('never with GRAVITY off, in a ship or held by a well, whatever is underfoot', () => {
    const s = freshCatch()
    catchFrame(s, OFF)
    expect(s.caught).toBe(false)
    catchFrame(s, ground(true))
    expect(s.caught).toBe(true)
    // GRAVITY switched off while caught: let go at once.
    expect(catchFrame(s, OFF)).toBe(true)
    expect(s).toEqual(freshCatch())
  })

  it('one jump comes back: caught in the air and caught again on landing', () => {
    const s = freshCatch()
    catchFrame(s, ground(true))
    expect(catchFrame(s, air(true))).toBe(false)
    expect(s.caught).toBe(true)
    catchFrame(s, ground(true))
    expect(s.caught).toBe(true)
  })

  it('a jump that comes down on anything else lets go', () => {
    const s = freshCatch()
    catchFrame(s, ground(true))
    catchFrame(s, air(true))
    expect(catchFrame(s, ground(false))).toBe(true)
    expect(s.caught).toBe(false)
  })

  it('a second jump in the air lets go at once, and the landing on Mossweave takes you again', () => {
    const s = freshCatch()
    catchFrame(s, ground(true))
    catchFrame(s, air(true))
    expect(catchFrame(s, air(true, true))).toBe(true)
    expect(s.caught).toBe(false)
    catchFrame(s, air(true, true))
    expect(s.caught).toBe(false)
    catchFrame(s, ground(true))
    expect(s.caught).toBe(true)
  })

  it('a step off an edge into a fall lets go', () => {
    const s = freshCatch()
    catchFrame(s, ground(true))
    expect(catchFrame(s, air(false))).toBe(true)
    expect(s.caught).toBe(false)
  })

  it('never caught in the air without having stood on it: a jump from other ground over Mossweave', () => {
    const s = freshCatch()
    catchFrame(s, ground(false))
    catchFrame(s, air(true))
    expect(s.caught).toBe(false)
  })

  it('let go by hand: not taken again while you stand there, taken again after leaving it', () => {
    const s = freshCatch()
    expect(letGo(s)).toBe(false)
    catchFrame(s, ground(true))
    expect(letGo(s)).toBe(true)
    expect(s.caught).toBe(false)
    catchFrame(s, ground(true))
    catchFrame(s, ground(true))
    expect(s.caught).toBe(false)
    // Off it and back on.
    catchFrame(s, ground(false))
    catchFrame(s, ground(true))
    expect(s.caught).toBe(true)
    // Let go, then a jump in place: the landing takes you again.
    letGo(s)
    catchFrame(s, air(true))
    expect(s.caught).toBe(false)
    catchFrame(s, ground(true))
    expect(s.caught).toBe(true)
  })

  it('let go by hand, walking on at the same height stays free; a step up or down onto Mossweave takes you again', () => {
    const s = freshCatch()
    catchFrame(s, ground(true))
    letGo(s)
    for (let i = 0; i < 5; i++) catchFrame(s, ground(true))
    expect(s.caught).toBe(false)
    expect(catchFrame(s, { ...ground(true), stepped: true })).toBe(true)
    expect(s.caught).toBe(true)
    // A step onto anything else takes nobody.
    letGo(s)
    catchFrame(s, { ...ground(false), stepped: true })
    expect(s.caught).toBe(false)
  })

  it('let go by hand in the air of a jump: the landing on Mossweave takes you again', () => {
    const s = freshCatch()
    catchFrame(s, ground(true))
    catchFrame(s, air(true))
    expect(letGo(s)).toBe(true)
    catchFrame(s, air(true))
    expect(s.caught).toBe(false)
    catchFrame(s, ground(true))
    expect(s.caught).toBe(true)
  })

  it('let go by hand in the air and landed before another frame in the air is read: the landing still takes you', () => {
    const s = freshCatch()
    catchFrame(s, ground(true))
    catchFrame(s, air(true))
    letGo(s)
    expect(s.released).toBe(false)
    catchFrame(s, ground(true))
    expect(s.caught).toBe(true)
  })

  it('caught, a step climbs one block', () => {
    expect(CAUGHT_STEP_UP).toBe(1n)
  })
})
