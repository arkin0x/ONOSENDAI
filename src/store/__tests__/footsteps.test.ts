/**
 * footsteps.test.ts: footsteps while you walk under GRAVITY
 * (store/footsteps.ts; owner item #35, 2026-12-09). The counter steps once
 * every STRIDE_STEPS walked, at once after a rest, never in a burst; and the
 * frame asks lib/sfx.ts for a `step` only in WALK, at your head, with
 * GRAVITY on, on the ground, not riding, moving across gravity. Never in HOP
 * or VIEW, never flying (gravity off), never in a fall or a jump, never
 * spectating or looking back, never for a rise straight up, never for a jump
 * to elsewhere. Under MUTE ALL, Sound effects off and TV the step is asked
 * for and kept quiet by sfx's gates, and nothing sounds.
 */
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'

vi.hoisted(() => {
  const m = new Map<string, string>()
  ;(globalThis as { localStorage?: Storage }).localStorage = {
    get length() { return m.size },
    clear: () => m.clear(),
    getItem: (k: string) => m.get(k) ?? null,
    key: (i: number) => [...m.keys()][i] ?? null,
    removeItem: (k: string) => { m.delete(k) },
    setItem: (k: string, v: string) => { m.set(k, String(v)) },
  }
})
vi.mock('../../lib/relay', async (orig) => {
  const mod = await orig<typeof import('../../lib/relay')>()
  const { offlineRelay } = await import('../../test/offlineRelay')
  return { ...mod, ...offlineRelay, publishMany: vi.fn(async () => ({ ok: true })), query: vi.fn(async () => []), queryAny: vi.fn(async () => []) }
})
/** The one audio context, a fake that counts buffer sources started. */
const audio = vi.hoisted(() => ({ started: 0 }))
vi.mock('../../lib/audioContext', async (orig) => {
  const mod = await orig<typeof import('../../lib/audioContext')>()
  const param = { setValueAtTime: () => undefined }
  const ctx = {
    state: 'running',
    currentTime: 0,
    destination: {},
    createGain: () => ({ connect: () => undefined, gain: param }),
    createBufferSource: () => ({ connect: () => undefined, playbackRate: param, buffer: null, start: () => { audio.started++ } }),
    decodeAudioData: (_b: ArrayBuffer, ok: (buf: unknown) => void) => { ok({ duration: 0.1 }) },
  }
  return { ...mod, audioContext: () => ctx, wantSound: () => undefined }
})

import { JUMP_STEPS, REST_MS, STRIDE_STEPS, footstepDue, footstepFrame, freshFootsteps, readFootstepFrame, resetFootsteps } from '../footsteps'
import { useCyberspace } from '../useCyberspace'
import { useWalk } from '../useWalk'
import { resetSfx, sfx } from '../../lib/sfx'
import { preloadSfxFiles, resetSfxFiles } from '../../lib/sfxFiles'
import { useSoundMutes } from '../useSoundMutes'
import { setSfxOn, forgetSfxSwitch } from '../sfxSwitch'
import { setTvOn } from '../tvOn'
import { setBroadcastForTest } from '../../lib/tv/broadcast'
import type { Position } from '../../lib/space'
import { mossStand, mossUnderfoot } from '../../lib/materials/mossSteps'

describe('the counter', () => {
  const on = (moved: number) => ({ onFoot: true, moved, moving: moved > 0 })

  it('the first move sounds at once, then once every STRIDE_STEPS walked', () => {
    const st = freshFootsteps()
    expect(footstepDue(st, on(1), 0)).toBe(true)
    let steps = 0
    for (let i = 1; i <= 4 * STRIDE_STEPS; i++) if (footstepDue(st, on(1), i * 100)) steps++
    expect(steps).toBe(4)
  })

  it('a faster walk steps faster', () => {
    const count = (perFrame: number) => {
      const st = freshFootsteps()
      let n = 0
      for (let i = 0; i < 60; i++) if (footstepDue(st, on(perFrame), i * 16)) n++
      return n
    }
    expect(count(0.4)).toBeGreaterThan(count(0.1))
  })

  it('a long frame makes one footstep, not a burst', () => {
    const st = freshFootsteps()
    footstepDue(st, on(0.1), 0)
    expect(footstepDue(st, on(10 * STRIDE_STEPS), 16)).toBe(true)
    expect(footstepDue(st, on(0.1), 32)).toBe(false)
  })

  it('after a rest the next move sounds at once', () => {
    const st = freshFootsteps()
    footstepDue(st, on(1), 0)
    expect(footstepDue(st, on(1), 100)).toBe(false)
    expect(footstepDue(st, on(0), 100 + REST_MS + 1)).toBe(false)
    expect(footstepDue(st, on(1), 100 + REST_MS + 2)).toBe(true)
  })

  it('off foot is silent, and resets: the first move back on the ground sounds', () => {
    const st = freshFootsteps()
    footstepDue(st, on(1), 0)
    expect(footstepDue(st, { onFoot: false, moved: 3, moving: true }, 16)).toBe(false)
    expect(footstepDue(st, on(1), 32)).toBe(true)
  })

  it('the feet catching down a stair: counted, silent in the air, sounding as they land if one is due', () => {
    const air = (moved: number) => ({ onFoot: true, moved, moving: moved > 0, air: true })
    const st = freshFootsteps()
    expect(footstepDue(st, on(1), 0)).toBe(true)
    // A stride and more walked in the air: nothing sounds there.
    for (let i = 1; i <= STRIDE_STEPS + 2; i++) expect(footstepDue(st, air(1), i * 16)).toBe(false)
    // Landed: the footstep due sounds at once, then the cadence goes on.
    expect(footstepDue(st, on(0.1), 200)).toBe(true)
    expect(footstepDue(st, on(0.1), 216)).toBe(false)
  })

  it('standing still, or a fluid drift under MIN_SPEED, is silent', () => {
    const st = freshFootsteps()
    expect(footstepDue(st, on(0), 0)).toBe(false)
    expect(footstepDue(st, { onFoot: true, moved: 0.01, moving: false }, 16)).toBe(false)
  })
})

const HEAD: Position = { x: 0x1234567890abcdef12350n, y: 0xfedcba0987654321fed90n, z: 0x0f0f0f0f0f0f0f0f0f0f0n }
let at: Position = { ...HEAD }
let now = 1000
let play: MockInstance<typeof sfx.play>

/** One frame after the cursor moved by (dx, dy, dz) steps. */
function frame(dx = 0, dy = 0, dz = 0): void {
  at = { x: at.x + BigInt(dx), y: at.y + BigInt(dy), z: at.z + BigInt(dz) }
  useCyberspace.setState({ cursor: at })
  now += 120
  footstepFrame(now)
}
const steps = (): number => play.mock.calls.filter((c) => c[0] === 'step').length

beforeEach(async () => {
  at = { ...HEAD }
  now = 1000
  resetFootsteps()
  resetSfx()
  resetSfxFiles()
  setTvOn(false)
  setBroadcastForTest(false)
  useSoundMutes.setState({ master: false })
  forgetSfxSwitch()
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) })))
  preloadSfxFiles()
  await vi.waitFor(() => expect(globalThis.fetch).toHaveBeenCalled())
  await new Promise((r) => setTimeout(r, 0))
  audio.started = 0
  useCyberspace.setState({ cursor: at, scaleExp: 0, walking: true, spectate: null, exploreIndex: null, focus: null, transit: null })
  useWalk.setState({ gravity: true, falling: false, riding: false })
  play = vi.spyOn(sfx, 'play')
  footstepFrame(now)
})

afterEach(() => {
  play.mockRestore()
  setBroadcastForTest(null)
  setTvOn(false)
  useSoundMutes.setState({ master: false })
  useCyberspace.setState({ walking: false })
  useWalk.setState({ gravity: false })
  vi.unstubAllGlobals()
})

describe('the frame', () => {
  it('a step on the ground in WALK under GRAVITY: a footstep, and it sounds', () => {
    frame(1)
    expect(steps()).toBe(1)
    expect(audio.started).toBe(1)
  })

  it('a walk keeps stepping, at the stride', () => {
    for (let i = 0; i < 1 + 3 * STRIDE_STEPS; i++) frame(0, 0, 1)
    expect(steps()).toBe(4)
  })

  it('standing still: nothing', () => {
    for (let i = 0; i < 5; i++) frame()
    expect(steps()).toBe(0)
  })

  it('straight up or down (a stair\'s rise, the axis of gravity): nothing', () => {
    frame(0, 1)
    frame(0, -1)
    expect(steps()).toBe(0)
  })

  it('a jump to elsewhere (a respawn): not a step', () => {
    frame(JUMP_STEPS + 5)
    expect(steps()).toBe(0)
  })

  it('gravity off (flying): nothing', () => {
    useWalk.setState({ gravity: false })
    frame(1); frame(1)
    expect(steps()).toBe(0)
  })

  it('falling or in a jump: nothing', () => {
    useWalk.setState({ falling: true })
    frame(1); frame(1)
    expect(steps()).toBe(0)
  })

  it('riding a moving object: nothing', () => {
    useWalk.setState({ riding: true })
    frame(1)
    expect(steps()).toBe(0)
  })

  it('HOP or VIEW (not walking): nothing', () => {
    useCyberspace.setState({ walking: false })
    frame(1); frame(1)
    expect(steps()).toBe(0)
  })

  it('spectating or looking back along the chain: nothing', () => {
    useCyberspace.setState({ spectate: { pubkey: 'ab'.repeat(32) } as never })
    frame(1)
    useCyberspace.setState({ spectate: null, exploreIndex: 0 })
    frame(1)
    expect(steps()).toBe(0)
    expect(readFootstepFrame(now + 1).onFoot).toBe(false)
  })

  it('in WALK the recordings are fetched only once sound may be heard (never under MUTE ALL or TV)', async () => {
    resetSfxFiles()
    resetFootsteps()
    const fetch = vi.fn(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) }))
    vi.stubGlobal('fetch', fetch)
    useSoundMutes.setState({ master: true })
    setTvOn(true)
    for (let i = 0; i < 3; i++) frame()
    useSoundMutes.setState({ master: false })
    for (let i = 0; i < 3; i++) frame()
    expect(fetch).not.toHaveBeenCalled()
    setTvOn(false)
    frame()
    // The block sounds (11) and the wells' (4), since wells pull you in WALK.
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(15))
    // Asked once: later frames ask nothing more.
    for (let i = 0; i < 5; i++) frame()
    await new Promise((r) => setTimeout(r, 0))
    expect(fetch).toHaveBeenCalledTimes(15)
  })

  it('a frame that throws before it knows where you stand leaves you standing on no Mossweave: the slower walk never sticks', () => {
    mossStand([0, 0, 0])
    expect(mossUnderfoot()).toBe(true)
    const broken = vi.spyOn(useCyberspace, 'getState').mockImplementation(() => { throw new Error('broken') })
    expect(() => footstepFrame(1000)).not.toThrow()
    broken.mockRestore()
    expect(mossUnderfoot()).toBe(false)
  })

  it('the frame allocates nothing: the same answer object, frame after frame', () => {
    frame(1)
    const a = readFootstepFrame(now + 1)
    const b = readFootstepFrame(now + 2)
    expect(a).toBe(b)
  })

  it('MUTE ALL: asked for, kept quiet, nothing sounds', () => {
    useSoundMutes.setState({ master: true })
    frame(1)
    expect(play).toHaveReturnedWith(false)
    expect(audio.started).toBe(0)
  })

  it('Sound effects off: nothing sounds', () => {
    setSfxOn(false)
    try {
      frame(1)
      expect(play).toHaveReturnedWith(false)
      expect(audio.started).toBe(0)
    } finally { setSfxOn(true) }
  })

  it('TV on, or TV\'s broadcast: nothing sounds', () => {
    setTvOn(true)
    frame(1)
    setTvOn(false)
    setBroadcastForTest(true)
    now += REST_MS + 1
    frame(1)
    expect(play.mock.results.every((r) => r.value === false)).toBe(true)
    expect(audio.started).toBe(0)
  })
})
