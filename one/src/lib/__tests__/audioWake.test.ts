/**
 * audioWake.test.ts: the first sound after a quiet spell plays (owner,
 * 2026-12-18: "if no sfx are playing for a while, when i trigger something
 * that should play sfx ... i just hear nothing. but the next sound will play
 * fine").
 *
 * A sound asked for while the browser holds the audio context back
 * ('suspended', or 'interrupted' on iOS Safari) waits for resume() and then
 * plays, once; several waiting all play, in their order and spacing; one let
 * out past its cap (SFX_LATE_MS) is dropped, as it would land after its
 * moment. A tap or key wakes a context that has run before. The context is a
 * fake; nothing plays.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SFX_LATE_MS, resetAudioWake, wakeAudio, whenRunning } from '../audioWake'

type State = 'running' | 'suspended' | 'interrupted' | 'closed'

/** A context whose resume() is answered by hand (`letOut`), as a real one's is a moment later. */
class FakeContext extends EventTarget {
  state: State
  currentTime = 50
  resumes = 0
  private answer: Array<() => void> = []
  constructor(state: State) { super(); this.state = state }
  resume(): Promise<void> {
    this.resumes++
    return new Promise<void>((res) => { this.answer.push(res) })
  }
  /** The browser lets sound out: the state changes, then resume() resolves. */
  async letOut(): Promise<void> {
    this.state = 'running'
    this.dispatchEvent(new Event('statechange'))
    for (const r of this.answer.splice(0)) r()
    await Promise.resolve()
    await Promise.resolve()
  }
  /** The resume() answers but the state changes only later (no statechange first). */
  async answerOnly(): Promise<void> {
    this.state = 'running'
    for (const r of this.answer.splice(0)) r()
    await Promise.resolve()
    await Promise.resolve()
  }
}

let clock = 1000
const asAc = (f: FakeContext): AudioContext => f as unknown as AudioContext

beforeEach(() => {
  clock = 1000
  vi.spyOn(performance, 'now').mockImplementation(() => clock)
  resetAudioWake()
})

afterEach(() => {
  resetAudioWake()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('a sound asked for while the context is held back', () => {
  it('running: plays at once, on the context clock', () => {
    const ac = new FakeContext('running')
    const play = vi.fn()
    expect(whenRunning(asAc(ac), play)).toBe(true)
    expect(play).toHaveBeenCalledTimes(1)
    expect(play).toHaveBeenCalledWith(ac, 50, 0)
    expect(ac.resumes).toBe(0)
  })

  it('suspended: asks for resume(), and plays once it resolves (not before, not twice)', async () => {
    const ac = new FakeContext('suspended')
    const play = vi.fn()
    expect(whenRunning(asAc(ac), play)).toBe(true)
    expect(ac.resumes).toBeGreaterThanOrEqual(1)
    expect(play).not.toHaveBeenCalled()
    clock += 250 // a real wake from idle takes a few hundred ms
    ac.currentTime = 50.25
    await ac.answerOnly()
    expect(play).toHaveBeenCalledTimes(1)
    expect(play.mock.calls[0][1]).toBeCloseTo(50.25)
    // The statechange arriving after the answer plays nothing again.
    ac.dispatchEvent(new Event('statechange'))
    await Promise.resolve()
    expect(play).toHaveBeenCalledTimes(1)
  })

  it('interrupted (iOS Safari): asks for resume() too, and plays when the context runs again', async () => {
    const ac = new FakeContext('interrupted')
    const play = vi.fn()
    expect(whenRunning(asAc(ac), play)).toBe(true)
    expect(ac.resumes).toBeGreaterThanOrEqual(1)
    expect(play).not.toHaveBeenCalled()
    clock += 120
    await ac.letOut()
    expect(play).toHaveBeenCalledTimes(1)
  })

  it('several waiting: all play, in order, keeping their spacing', async () => {
    const ac = new FakeContext('suspended')
    const at: Array<[string, number]> = []
    whenRunning(asAc(ac), (_c, t) => { at.push(['a', t]) })
    clock += 60
    whenRunning(asAc(ac), (_c, t) => { at.push(['b', t]) })
    clock += 40
    whenRunning(asAc(ac), (_c, t) => { at.push(['c', t]) })
    clock += 150
    await ac.letOut()
    expect(at.map(([n]) => n)).toEqual(['a', 'b', 'c'])
    expect(at[0][1]).toBeCloseTo(50)
    expect(at[1][1]).toBeCloseTo(50.06)
    expect(at[2][1]).toBeCloseTo(50.1)
  })

  it('one let out past its cap is dropped; one inside it still plays', async () => {
    const ac = new FakeContext('suspended')
    const stale = vi.fn()
    const fresh = vi.fn()
    whenRunning(asAc(ac), stale)
    clock += SFX_LATE_MS - 100
    whenRunning(asAc(ac), fresh)
    clock += 200 // stale is now SFX_LATE_MS + 100 late, fresh 200
    await ac.letOut()
    expect(stale).not.toHaveBeenCalled()
    expect(fresh).toHaveBeenCalledTimes(1)
  })

  it('a longer cap of its own is kept (the message chime)', async () => {
    const ac = new FakeContext('suspended')
    const play = vi.fn()
    whenRunning(asAc(ac), play, { lateMs: 2000 })
    clock += 1500
    await ac.letOut()
    expect(play).toHaveBeenCalledTimes(1)
  })

  it('a gate closed while it waited keeps it quiet', async () => {
    const ac = new FakeContext('suspended')
    const play = vi.fn()
    let open = true
    whenRunning(asAc(ac), play, { still: () => open })
    open = false
    await ac.letOut()
    expect(play).not.toHaveBeenCalled()
  })

  it('at most 32 wait: past that the oldest give way, and the 32 newest play', async () => {
    const ac = new FakeContext('suspended')
    const played: number[] = []
    for (let i = 0; i < 40; i++) whenRunning(asAc(ac), () => { played.push(i) })
    await ac.letOut()
    expect(played).toEqual(Array.from({ length: 32 }, (_, k) => k + 8))
  })

  it('a resume that never answers: nothing plays, nothing throws, stale ones are let go, and a later run plays the fresh', async () => {
    const ac = new FakeContext('suspended')
    const stale = vi.fn()
    const fresh = vi.fn()
    expect(whenRunning(asAc(ac), stale)).toBe(true)
    await Promise.resolve()
    expect(stale).not.toHaveBeenCalled()
    clock += 5000 // resume() still has not answered
    expect(whenRunning(asAc(ac), fresh)).toBe(true)
    expect(stale).not.toHaveBeenCalled()
    expect(fresh).not.toHaveBeenCalled()
    clock += 100
    await ac.letOut()
    expect(stale).not.toHaveBeenCalled()
    expect(fresh).toHaveBeenCalledTimes(1)
  })

  it('tells a late play how late it is, the same for every one let out together', async () => {
    const ac = new FakeContext('suspended')
    const lates: number[] = []
    whenRunning(asAc(ac), (_c, _t, late) => { lates.push(late) })
    clock += 100
    whenRunning(asAc(ac), (_c, _t, late) => { lates.push(late) })
    clock += 200
    await ac.letOut()
    expect(lates[0]).toBeCloseTo(0.3)
    expect(lates[1]).toBeCloseTo(0.3)
    const now = new FakeContext('running')
    whenRunning(asAc(now), (_c, _t, late) => { lates.push(late) })
    expect(lates[2]).toBe(0)
  })

  it('a closed context: nothing, and no resume', () => {
    const ac = new FakeContext('closed')
    const play = vi.fn()
    expect(whenRunning(asAc(ac), play)).toBe(false)
    expect(ac.resumes).toBe(0)
    expect(play).not.toHaveBeenCalled()
  })

  it('a voice that throws does not keep the others quiet', async () => {
    const ac = new FakeContext('suspended')
    const after = vi.fn()
    whenRunning(asAc(ac), () => { throw new Error('no node') })
    whenRunning(asAc(ac), after)
    await ac.letOut()
    expect(after).toHaveBeenCalledTimes(1)
  })
})

describe('waking the context', () => {
  function fakeWindow(): EventTarget {
    return new EventTarget()
  }

  it('a tap or key wakes a context that has run before and fell asleep', () => {
    const w = fakeWindow()
    vi.stubGlobal('window', w)
    const ac = new FakeContext('running')
    whenRunning(asAc(ac), () => {})
    ac.state = 'suspended'
    ac.dispatchEvent(new Event('statechange'))
    const before = ac.resumes
    w.dispatchEvent(new Event('pointerdown'))
    expect(ac.resumes).toBe(before + 1)
    w.dispatchEvent(new Event('keydown'))
    expect(ac.resumes).toBe(before + 2)
  })

  it('a tap does nothing to a running context', () => {
    const w = fakeWindow()
    vi.stubGlobal('window', w)
    const ac = new FakeContext('running')
    wakeAudio(asAc(ac))
    w.dispatchEvent(new Event('pointerdown'))
    expect(ac.resumes).toBe(0)
  })

  it('never wakes a context that has not yet been let out (the first unlock stays wantSound\'s)', () => {
    const w = fakeWindow()
    vi.stubGlobal('window', w)
    const ac = new FakeContext('suspended')
    wakeAudio(asAc(ac))
    const before = ac.resumes
    w.dispatchEvent(new Event('pointerdown'))
    expect(ac.resumes).toBe(before)
  })

  it('the page coming back into view wakes a context that has run', () => {
    const w = fakeWindow()
    const doc = Object.assign(new EventTarget(), { visibilityState: 'hidden' as 'hidden' | 'visible' })
    vi.stubGlobal('window', w)
    vi.stubGlobal('document', doc)
    const ac = new FakeContext('running')
    whenRunning(asAc(ac), () => {})
    ac.state = 'interrupted'
    const before = ac.resumes
    doc.dispatchEvent(new Event('visibilitychange'))
    expect(ac.resumes).toBe(before)
    doc.visibilityState = 'visible'
    doc.dispatchEvent(new Event('visibilitychange'))
    expect(ac.resumes).toBe(before + 1)
  })

  it('a resume that never answers is asked again by the next tap', () => {
    const w = fakeWindow()
    vi.stubGlobal('window', w)
    const ac = new FakeContext('running')
    whenRunning(asAc(ac), () => {})
    ac.state = 'suspended'
    whenRunning(asAc(ac), () => {})
    const before = ac.resumes
    w.dispatchEvent(new Event('keydown'))
    w.dispatchEvent(new Event('pointerdown'))
    expect(ac.resumes).toBe(before + 2)
  })

  it('a waiting sound plays when a tap lets the context out', async () => {
    const w = fakeWindow()
    vi.stubGlobal('window', w)
    const ac = new FakeContext('running')
    whenRunning(asAc(ac), () => {})
    ac.state = 'interrupted'
    const play = vi.fn()
    whenRunning(asAc(ac), play)
    w.dispatchEvent(new Event('touchend'))
    clock += 90
    await ac.letOut()
    expect(play).toHaveBeenCalledTimes(1)
  })
})
