/**
 * audioContext.test.ts: the one audio context (hidden audio step 2). It is
 * made once and shared; while the browser holds it back, the next tap or
 * key anywhere (not one typed into a field) resumes it; once it runs, the
 * page stops listening for taps.
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { LARGER_RESERVE, audioContext, audioRunning, forgetAudioContext, onAudioContext, wantSound } from '../audioContext'

class FakeContext extends EventTarget {
  static made = 0
  state: 'suspended' | 'running' = 'suspended'
  resumes = 0
  static asked: unknown[] = []
  constructor(...a: unknown[]) { super(); FakeContext.made++; FakeContext.asked = a }
  async resume(): Promise<void> { this.resumes++; this.state = 'running'; this.dispatchEvent(new Event('statechange')) }
}

function fakeWindow(): EventTarget & { AudioContext: typeof FakeContext } {
  const w = new EventTarget() as EventTarget & { AudioContext: typeof FakeContext }
  w.AudioContext = FakeContext
  return w
}

afterEach(() => {
  forgetAudioContext()
  vi.unstubAllGlobals()
})

describe('the one audio context', () => {
  it('is made once and shared', () => {
    vi.stubGlobal('window', fakeWindow())
    FakeContext.made = 0
    expect(audioContext()).toBe(audioContext())
    expect(FakeContext.made).toBe(1)
  })

  it('keeps the browser\'s own reserve, but for the test on a preview build', () => {
    const at = (host: string, env: string, search: string): unknown[] => {
      forgetAudioContext()
      vi.stubEnv('DEV', false); vi.stubEnv('VITE_VERCEL_ENV', env)
      const location = { hostname: host, search }
      vi.stubGlobal('location', location)
      vi.stubGlobal('window', Object.assign(fakeWindow(), { location }))
      audioContext()
      vi.unstubAllEnvs()
      return FakeContext.asked
    }
    expect(at('localhost', 'preview', '?voidsiren=1&sound=b')).toEqual([{ latencyHint: LARGER_RESERVE }])
    expect(at('localhost', 'preview', '?voidsiren=1&sound=a')).toEqual([])
    expect(at('localhost', 'preview', '')).toEqual([])
    expect(at('www.onosendai.tech', 'production', '?sound=b')).toEqual([])
  })

  it('is resumed by the next tap after sound is wanted, never by typing in a field, and then stops listening', async () => {
    const w = fakeWindow()
    vi.stubGlobal('window', w)
    const ac = audioContext() as unknown as FakeContext
    let told = 0
    const off = onAudioContext(() => { told++ })
    wantSound()
    const typing = new Event('keydown')
    Object.defineProperty(typing, 'target', { value: { closest: (s: string) => (s.includes('input') ? {} : null) } })
    w.dispatchEvent(typing)
    expect(ac.resumes).toBe(0)
    w.dispatchEvent(new Event('pointerup'))
    await Promise.resolve()
    expect(audioRunning()).toBe(true)
    expect(told).toBeGreaterThan(0)
    w.dispatchEvent(new Event('pointerup'))
    expect(ac.resumes).toBe(1)
    off()
  })

  it('once it has run, a tap wakes it again after the browser holds it back, though no sound asked yet', async () => {
    const w = fakeWindow()
    vi.stubGlobal('window', w)
    const ac = audioContext() as unknown as FakeContext
    wantSound()
    w.dispatchEvent(new Event('pointerup'))
    await Promise.resolve()
    expect(audioRunning()).toBe(true)
    // A quiet spell: the browser holds it back.
    ac.state = 'suspended'
    ac.dispatchEvent(new Event('statechange'))
    const before = ac.resumes
    w.dispatchEvent(new Event('pointerdown'))
    expect(ac.resumes).toBe(before + 1)
  })

  it('is nothing where there is no Web Audio', () => {
    vi.stubGlobal('window', new EventTarget())
    expect(audioContext()).toBeNull()
    expect(audioRunning()).toBe(false)
    expect(() => wantSound()).not.toThrow()
  })
})
