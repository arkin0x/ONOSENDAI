import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { raiseVoidsiren, useVoidsiren, voidsirenPlaying, voidsirenReady } from '../../../store/useVoidsiren'

describe('raising the Voidsiren', () => {
  beforeEach(() => useVoidsiren.setState({ playing: false, ready: false }))
  afterEach(() => vi.unstubAllGlobals())
  it('not in hand, or not drawn yet: it stays down, so a tap on the scene is still a tap', () => {
    raiseVoidsiren(true)
    expect(voidsirenPlaying()).toBe(false)
  })
  it('in hand: up, and down again with the same press', () => {
    voidsirenReady(true)
    raiseVoidsiren()
    expect(voidsirenPlaying()).toBe(true)
    raiseVoidsiren()
    expect(voidsirenPlaying()).toBe(false)
  })
  it('a mouse the scene holds is let go as it opens, not a frame later: the first click is on a pad', () => {
    const exitPointerLock = vi.fn()
    vi.stubGlobal('document', { pointerLockElement: { tagName: 'CANVAS' }, exitPointerLock, documentElement: { setAttribute() {}, removeAttribute() {} } })
    raiseVoidsiren(true)
    expect(exitPointerLock).not.toHaveBeenCalled()
    voidsirenReady(true)
    raiseVoidsiren(true)
    expect(exitPointerLock).toHaveBeenCalledTimes(1)
    raiseVoidsiren(false)
    expect(exitPointerLock).toHaveBeenCalledTimes(1)
  })
  it('covered or put away while it is played: closed, and it stays closed when it is back', () => {
    voidsirenReady(true)
    raiseVoidsiren(true)
    voidsirenReady(false)
    expect(voidsirenPlaying()).toBe(false)
    voidsirenReady(true)
    expect(voidsirenPlaying()).toBe(false)
  })
})
