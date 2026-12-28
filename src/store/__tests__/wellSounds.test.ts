/**
 * wellSounds.test.ts - a gravity well's two sounds (store/wellSounds.ts; owner, 2026-12-27: "one when you enter their
 * pull, one when you land on their surface"): each once an entry and once a landing (after the wells take hold or a
 * jump), a wild well's its own, never again while you jitter at the edge of the pull or walk over the core, and silent
 * under MUTE ALL or with Sound effects off.
 * The audio context is a recording fake; nothing plays.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const audio = vi.hoisted(() => ({ ctx: null as unknown }))
vi.mock('../../lib/audioContext', () => ({ audioContext: () => audio.ctx, wantSound: () => undefined }))

import { preloadSfx, resetSfx, sfx } from '../../lib/sfx'
import { WELL_FILES, resetSfxFiles, sfxFileUrl } from '../../lib/sfxFiles'
import { setBroadcastForTest } from '../../lib/tv/broadcast'
import { setTvOn } from '../tvOn'
import { useSoundMutes } from '../useSoundMutes'
import { forgetSfxSwitch, setSfxOn } from '../sfxSwitch'
import { useWellPull } from '../wellPull'
import { LAND_AIR_MS, LAND_GAP_MS, LAND_HARD, LAND_MIN_SPEED, REENTER_MS, armLanding, forgetCore, hearCore, hearPull, resetWellSounds } from '../wellSounds'

/** A fake audio context that counts the sources each sound starts (oscillators and noise). */
function fakeContext() {
  const made = { sources: 0, buffers: [] as unknown[] }
  const param = () => ({ setValueAtTime: () => undefined, exponentialRampToValueAtTime: () => undefined })
  const node = () => ({ connect: () => undefined })
  const ctx = {
    state: 'running',
    currentTime: 100,
    sampleRate: 8000,
    destination: {},
    createGain: () => ({ ...node(), gain: param() }),
    createBiquadFilter: () => ({ ...node(), type: '', frequency: param(), Q: param() }),
    createOscillator: () => { made.sources++; return { ...node(), type: '', frequency: param(), start: () => undefined, stop: () => undefined } },
    createBuffer: (_c: number, n: number) => ({ getChannelData: () => new Float32Array(n) }),
    createBufferSource: () => {
      made.sources++
      const src = { ...node(), buffer: null as unknown, loop: false, playbackRate: param(), start: () => { made.buffers.push(src.buffer) }, stop: () => undefined }
      return src
    },
    decodeAudioData: (bytes: ArrayBuffer, ok: (b: unknown) => void) => { ok({ tag: bytes.byteLength }) },
  }
  return { ctx, made }
}

let fake: ReturnType<typeof fakeContext>
let clock = 10_000
const NONE: ReadonlySet<string> = new Set()
const wells = (...keys: string[]): ReadonlySet<string> => new Set(keys)
/** The pull's store as the walk leaves it, at `clock`: what the HUD's chip shows, and what the sound hears. */
const pull = (set: ReadonlySet<string>, on = true): void => { useWellPull.setState({ wells: set, warned: set, on }) }

beforeEach(() => {
  fake = fakeContext()
  audio.ctx = fake.ctx
  clock = 10_000
  vi.spyOn(performance, 'now').mockImplementation(() => clock)
  resetSfx()
  setBroadcastForTest(false)
  setTvOn(false)
  useSoundMutes.setState({ master: false })
  forgetSfxSwitch()
  useWellPull.setState({ wells: NONE, warned: NONE, on: true })
  resetWellSounds()
  resetSfxFiles()
})

afterEach(() => {
  useWellPull.setState({ wells: NONE, warned: NONE, on: true })
  setBroadcastForTest(null)
  useSoundMutes.setState({ master: false })
  vi.restoreAllMocks()
})

describe('the recordings (owner, 2026-12-28: "can we jazz it up a bit?")', () => {
  const NAMES = Object.values(WELL_FILES).flat()
  /** fetch answering each well file with bytes as long as its place in NAMES plus one, so a played buffer says which. */
  const byFile = () => vi.fn(async (url: string) => {
    const i = NAMES.findIndex((n) => String(url).endsWith(`/audio/wells/${n}.mp3`))
    return i < 0 ? { ok: false } : { ok: true, arrayBuffer: async () => new ArrayBuffer(i + 1) }
  })
  const played = (): string[] => fake.made.buffers.map((b) => NAMES[(b as { tag: number }).tag - 1])

  it('each of the four plays its own file, once it has come with the walk\'s sounds', async () => {
    expect(sfxFileUrl('well-land-wild')).toMatch(/\/audio\/wells\/well-land-wild\.mp3$/)
    const fetch = byFile()
    vi.stubGlobal('fetch', fetch)
    try {
      expect(preloadSfx()).toBe(true)
      await vi.waitFor(() => expect(fetch.mock.calls.filter(([u]) => String(u).includes('/audio/wells/'))).toHaveLength(4))
      await new Promise((r) => setTimeout(r, 0))
      pull(wells('a'))
      pull(NONE); clock += REENTER_MS + 1
      hearPull(wells('w'), true, clock, (k) => k === 'w')
      armLanding(); hearCore(false, false, 20, clock); hearCore(true, false, 20, clock += 500)
      armLanding(); hearCore(false, false, 20, clock += 16); hearCore(true, true, 20, clock += LAND_GAP_MS)
      expect(played()).toEqual(['well-enter', 'well-enter-wild', 'well-land', 'well-land-wild'])
      // A recording is all that plays: no synthesised voice over it.
      expect(fake.made.sources).toBe(4)
    } finally { vi.unstubAllGlobals() }
  })

  it('before the files come, the plainer synthesised sound plays in their place', () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false })))
    try {
      pull(wells('a'))
      expect(fake.made.sources).toBeGreaterThan(1)
      expect(fake.made.buffers.every((b) => !(b && typeof b === 'object' && 'tag' in b))).toBe(true)
    } finally { vi.unstubAllGlobals() }
  })
})

describe('entering the pull', () => {
  it('sounds once when a well starts to pull you, and not while it goes on pulling', () => {
    const play = vi.spyOn(sfx, 'play')
    pull(wells('a'))
    expect(play).toHaveBeenCalledTimes(1)
    expect(play).toHaveBeenLastCalledWith('wellEnter')
    expect(fake.made.sources).toBeGreaterThan(0)
    clock += 500
    pull(wells('a', 'b'))
    // A second well joining in, as you fall between two: an entry into its pull.
    expect(play).toHaveBeenCalledTimes(2)
    clock += 500
    pull(wells('b'))
    pull(wells('b'))
    expect(play).toHaveBeenCalledTimes(2)
  })

  it('jittering at the edge of the pull is one entry; out of it for REENTER_MS, the next is a new one', () => {
    const play = vi.spyOn(sfx, 'play')
    pull(wells('a'))
    for (let i = 0; i < 10; i++) {
      clock += 150
      pull(NONE)
      clock += 150
      pull(wells('a'))
    }
    expect(play).toHaveBeenCalledTimes(1)
    clock += 100
    pull(NONE)
    clock += REENTER_MS - 1
    pull(wells('a'))
    expect(play).toHaveBeenCalledTimes(1)
    pull(NONE)
    clock += REENTER_MS
    pull(wells('a'))
    expect(play).toHaveBeenCalledTimes(2)
  })

  it('gravity off is out of the pull, and turning it on inside a well\'s reach is entering it', () => {
    const play = vi.spyOn(sfx, 'play')
    // Gravity off: the chip's outline says the well would pull you. No sound.
    pull(wells('a'), false)
    expect(play).not.toHaveBeenCalled()
    clock += 1000
    pull(wells('a'), true)
    expect(play).toHaveBeenCalledTimes(1)
    // Off and on again at once: still the one entry.
    clock += 300
    pull(wells('a'), false)
    clock += 300
    pull(wells('a'), true)
    expect(play).toHaveBeenCalledTimes(1)
  })

  it('a wild well has its own, richer sound', () => {
    const play = vi.spyOn(sfx, 'play')
    expect(hearPull(wells('w'), true, clock, (k) => k === 'w')).toBe('wellEnterWild')
    expect(play).toHaveBeenLastCalledWith('wellEnterWild')
    expect(hearPull(wells('w', 'p'), true, clock + 10, (k) => k === 'w')).toBe('wellEnter')
  })
})

describe('landing on the core', () => {
  it('sounds once on touching down after the wells take hold, and not while you walk on it', () => {
    const play = vi.spyOn(sfx, 'play')
    // Taken hold of in the air, falling in, then down onto the core.
    armLanding()
    for (let i = 0; i < 30; i++) { clock += 16; hearCore(false, false, 20, clock) }
    clock += 16
    expect(hearCore(true, false, 20, clock)).toBe(true)
    expect(play).toHaveBeenCalledTimes(1)
    expect(play.mock.calls[0][0]).toBe('wellLand')
    // Walking round it: the curve leaves the core for a frame now and then.
    for (let i = 0; i < 200; i++) { clock += 16; hearCore(i % 9 !== 0, false, 1, clock) }
    expect(play).toHaveBeenCalledTimes(1)
    // Walking round a small or weak core that lets go of you and takes you back: long hops, even fast onto it. No jump, no landing.
    for (let i = 0; i < 600; i++) { clock += 16; hearCore(i % 60 >= 30, true, 14, clock) }
    expect(play).toHaveBeenCalledTimes(1)
  })

  it('a jump lands with a sound; a hold taken standing on the core settles with none', () => {
    const play = vi.spyOn(sfx, 'play')
    // Gravity turned on standing on a core: taken hold of, off it for a substep, then standing.
    hearCore(true, false, 0, clock)
    armLanding()
    hearCore(false, false, 0, clock += 16)
    expect(hearCore(true, false, 6, clock += 16)).toBe(false)
    // A jump: off it, up and down.
    armLanding()
    hearCore(false, false, -20, clock += 16)
    expect(hearCore(true, false, 22, clock += 700)).toBe(true)
    expect(play).toHaveBeenCalledTimes(1)
  })

  it('gravity off and on standing on a core, then a hop onto a small core: no thump', () => {
    const play = vi.spyOn(sfx, 'play')
    // Standing on a core.
    armLanding()
    hearCore(false, false, 20, clock)
    hearCore(true, false, 20, clock += 500)
    expect(play).toHaveBeenCalledTimes(1)
    // Gravity off: the wells let go, nothing is heard while they do not hold you. Then on where you stand: taken standing,
    // so not armed (store/walkFluid.ts), and held on the floor's face, not the core, for a while.
    forgetCore()
    for (let i = 0; i < 60; i++) { clock += 16; hearCore(false, false, 0, clock, true) }
    // A hop off the curve onto a small core, fast enough and long enough to pass for a landing.
    for (let i = 0; i < 20; i++) { clock += 16; hearCore(false, false, 12, clock, false) }
    expect(hearCore(true, false, 12, clock += LAND_GAP_MS)).toBe(false)
    expect(play).toHaveBeenCalledTimes(1)
  })

  it('forgetting while armed (a jump, then gravity off) leaves it unarmed; a jump that ends on a block spends the arming', () => {
    const play = vi.spyOn(sfx, 'play')
    armLanding()
    hearCore(false, false, 0, clock)
    forgetCore()
    expect(hearCore(true, false, 20, clock += 1000)).toBe(false)
    armLanding()
    hearCore(false, false, 0, clock += 16, false)
    hearCore(false, false, 0, clock += 400, true)
    hearCore(false, false, 0, clock += 400, false)
    expect(hearCore(true, false, 20, clock += 400)).toBe(false)
    expect(play).not.toHaveBeenCalled()
  })

  it('only coming down at LAND_MIN_SPEED or faster, and the arming is spent either way', () => {
    const play = vi.spyOn(sfx, 'play')
    armLanding()
    hearCore(false, false, 0, clock)
    expect(hearCore(true, false, LAND_MIN_SPEED - 0.5, clock += 1000)).toBe(false)
    hearCore(false, false, 0, clock += 16)
    expect(hearCore(true, false, LAND_MIN_SPEED, clock += 1000)).toBe(false)
    armLanding()
    hearCore(false, false, 0, clock += 16)
    expect(hearCore(true, false, LAND_MIN_SPEED, clock += 1000)).toBe(true)
    expect(play).toHaveBeenCalledTimes(1)
  })

  it('a short hop is no landing; a jump off the core long enough is, LAND_GAP_MS after the last', () => {
    const play = vi.spyOn(sfx, 'play')
    armLanding()
    hearCore(false, false, 0, clock)
    hearCore(true, false, 20, clock += LAND_AIR_MS)
    expect(play).toHaveBeenCalledTimes(1)
    // A jump pressed, but off for less than LAND_AIR_MS.
    armLanding()
    hearCore(false, false, 20, clock += 16)
    hearCore(true, false, 20, clock += LAND_AIR_MS - 30)
    expect(play).toHaveBeenCalledTimes(1)
    // A real jump, but within LAND_GAP_MS of the last landing.
    armLanding()
    hearCore(false, false, 20, clock += 16)
    hearCore(true, false, 20, clock += LAND_AIR_MS)
    expect(play).toHaveBeenCalledTimes(1)
    // A real jump after it.
    armLanding()
    hearCore(false, false, 20, clock += LAND_GAP_MS)
    hearCore(true, false, 20, clock += LAND_AIR_MS)
    expect(play).toHaveBeenCalledTimes(2)
  })

  it('a wild core has its own, and a harder landing is louder', () => {
    const play = vi.spyOn(sfx, 'play')
    armLanding()
    hearCore(false, true, 0, clock)
    hearCore(true, true, 48, clock += 1000)
    expect(play).toHaveBeenLastCalledWith('wellLandWild', 1)
    armLanding()
    hearCore(false, false, 0, clock += 16)
    hearCore(true, false, LAND_HARD / 2, clock += LAND_GAP_MS)
    expect(play).toHaveBeenLastCalledWith('wellLand', 0.5)
  })
})

describe('what keeps them quiet', () => {
  it('MUTE ALL: no source is started for either', () => {
    useSoundMutes.setState({ master: true })
    pull(wells('a'))
    armLanding()
    hearCore(false, false, 0, clock)
    hearCore(true, false, 20, clock += 1000)
    expect(fake.made.sources).toBe(0)
  })

  it('Sound effects off in Settings', () => {
    setSfxOn(false)
    try {
      pull(wells('a'))
      armLanding()
      hearCore(false, false, 0, clock)
      hearCore(true, false, 20, clock += 1000)
      expect(fake.made.sources).toBe(0)
    } finally {
      setSfxOn(true)
    }
  })

  it('TV on', () => {
    setTvOn(true)
    try {
      pull(wells('a'))
      expect(fake.made.sources).toBe(0)
    } finally {
      setTvOn(false)
    }
  })

  it('each plays when nothing keeps it quiet', () => {
    pull(wells('a'))
    const entered = fake.made.sources
    expect(entered).toBeGreaterThan(0)
    armLanding()
    hearCore(false, false, 0, clock)
    hearCore(true, false, 20, clock += 1000)
    expect(fake.made.sources).toBeGreaterThan(entered)
  })
})
