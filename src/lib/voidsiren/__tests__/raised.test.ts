import { beforeEach, describe, expect, it } from 'vitest'
import { raiseVoidsiren, useVoidsiren, voidsirenPlaying, voidsirenReady } from '../../../store/useVoidsiren'

describe('raising the Voidsiren', () => {
  beforeEach(() => useVoidsiren.setState({ playing: false, ready: false }))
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
  it('covered or put away while raised: down, and it stays down when it is back', () => {
    voidsirenReady(true)
    raiseVoidsiren(true)
    voidsirenReady(false)
    expect(voidsirenPlaying()).toBe(false)
    voidsirenReady(true)
    expect(voidsirenPlaying()).toBe(false)
  })
})
