/**
 * sfxFiles.test.ts: the recorded sound effects (lib/sfxFiles.ts; owner item
 * #35, 2026-12-09): mine, place and step, a few CC0 variants each, played
 * through the one audio context and only through lib/sfx.ts's gates. A play
 * picks a loaded variant, never the same twice running, at a slightly
 * different pitch and level; footsteps are well under mine and place. With
 * nothing loaded it is silent and asks for the files. MUTE ALL, Sound
 * effects off, a hidden page, TV and TV's broadcast keep every one quiet.
 * Nothing is fetched as the module loads. The audio context is a recording fake.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const audio = vi.hoisted(() => ({ ctx: null as unknown }))
vi.mock('../audioContext', () => ({ audioContext: () => audio.ctx, wantSound: () => undefined }))

import { SFX_FILES, SFX_FILE_LEVEL, SFX_FILE_PITCH, loadSfxFiles, pickSfxFile, playSfxFile, preloadSfxFiles, resetSfxFiles, sfxFileUrl, type SfxFileBuffers } from '../sfxFiles'
import { resetSfx, sfx } from '../sfx'
import { setBroadcastForTest } from '../tv/broadcast'
import { setTvOn } from '../../store/tvOn'
import { useSoundMutes } from '../../store/useSoundMutes'
import { forgetSfxSwitch, setSfxOn } from '../../store/sfxSwitch'

interface Played { buffer: unknown; rate: number; gain: number; start: number }

function fakeContext() {
  const played: Played[] = []
  const destination = {}
  const ctx = {
    state: 'running',
    currentTime: 50,
    destination,
    decodeAudioData: vi.fn(async (b: ArrayBuffer) => ({ tag: b.byteLength })),
    createGain: () => {
      const g = { level: 0, to: null as unknown, connect: (to: unknown) => { g.to = to }, gain: { setValueAtTime: (v: number) => { g.level = v } } }
      return g
    },
    createBufferSource: () => {
      const p: Played = { buffer: null, rate: 1, gain: 0, start: -1 }
      const src = {
        set buffer(b: unknown) { p.buffer = b },
        playbackRate: { setValueAtTime: (v: number) => { p.rate = v } },
        connect: (g: { level: number; to: unknown }) => { Object.defineProperty(p, 'gain', { get: () => (g.to === destination ? g.level : -1), enumerable: true }) },
        start: (t: number) => { p.start = t; played.push(p) },
      }
      return src
    },
  }
  return { ctx, played }
}

const bufs = (): SfxFileBuffers => Object.fromEntries(Object.values(SFX_FILES).flat().map((n) => [n, { name: n } as unknown as AudioBuffer]))

let fake: ReturnType<typeof fakeContext>

beforeEach(() => {
  fake = fakeContext()
  audio.ctx = fake.ctx
  resetSfx()
  resetSfxFiles()
  setBroadcastForTest(false)
  setTvOn(false)
  useSoundMutes.setState({ master: false })
  forgetSfxSwitch()
})

afterEach(() => {
  setBroadcastForTest(null)
  setTvOn(false)
  useSoundMutes.setState({ master: false })
  vi.unstubAllGlobals()
})

describe('the files', () => {
  it('two to four variants of each, served from audio/blocks as MP3', () => {
    for (const list of Object.values(SFX_FILES)) {
      expect(list.length).toBeGreaterThanOrEqual(2)
      expect(list.length).toBeLessThanOrEqual(4)
    }
    expect(sfxFileUrl('mine-1')).toMatch(/audio\/blocks\/mine-1\.mp3$/)
  })

  it('footsteps are soft: well under mine and place', () => {
    expect(SFX_FILE_LEVEL.step).toBeLessThan(SFX_FILE_LEVEL.mine / 2)
    expect(SFX_FILE_LEVEL.step).toBeLessThan(SFX_FILE_LEVEL.place / 2)
  })

  it('loads every file through the shared context; one that fails is left out', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => (url.includes('mine-2') ? { ok: false } : { ok: true, arrayBuffer: async () => new ArrayBuffer(4) })))
    const into = await loadSfxFiles(fake.ctx as unknown as BaseAudioContext)
    expect(into['mine-1']).toBeTruthy()
    expect(into['mine-2']).toBeUndefined()
    expect(into['step-4']).toBeTruthy()
  })

  it('a failed load is not asked again at once (never every footstep)', async () => {
    const fetch = vi.fn(async () => ({ ok: false }))
    vi.stubGlobal('fetch', fetch)
    preloadSfxFiles(1000)
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(11))
    await new Promise((r) => setTimeout(r, 0))
    preloadSfxFiles(Date.now() + 1000)
    expect(fetch).toHaveBeenCalledTimes(11)
    preloadSfxFiles(Date.now() + 60_000)
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(22))
  })
})

describe('a play', () => {
  it('a loaded variant of its own sound, never the same twice running', () => {
    const b = bufs()
    let last: string | null = null
    for (let i = 0; i < 40; i++) {
      const pick = pickSfxFile('step', b)!
      expect(pick).toMatch(/^step-/)
      expect(pick).not.toBe(last)
      last = pick
    }
  })

  it('one variant loaded: that one, every time', () => {
    const b: SfxFileBuffers = { 'place-2': {} as AudioBuffer }
    expect(pickSfxFile('place', b)).toBe('place-2')
    expect(pickSfxFile('place', b)).toBe('place-2')
  })

  it('at a slightly different pitch and level each time, within bounds, to the speakers', () => {
    const b = bufs()
    for (let i = 0; i < 30; i++) expect(playSfxFile(fake.ctx as unknown as AudioContext, 50, 'mine', 1, b)).toBe(true)
    const rates = fake.played.map((p) => p.rate)
    expect(Math.min(...rates)).toBeGreaterThanOrEqual(1 - SFX_FILE_PITCH.mine)
    expect(Math.max(...rates)).toBeLessThanOrEqual(1 + SFX_FILE_PITCH.mine)
    expect(new Set(rates).size).toBeGreaterThan(1)
    const gains = fake.played.map((p) => p.gain)
    expect(Math.min(...gains)).toBeGreaterThan(0)
    expect(Math.max(...gains)).toBeLessThanOrEqual(SFX_FILE_LEVEL.mine * 1.15 + 1e-9)
    expect(fake.played.every((p) => p.start === 50)).toBe(true)
  })

  it('nothing loaded: silent, and asks for the files', () => {
    const fetch = vi.fn(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(4) }))
    vi.stubGlobal('fetch', fetch)
    expect(playSfxFile(fake.ctx as unknown as AudioContext, 50, 'place')).toBe(false)
    expect(fake.played).toHaveLength(0)
    expect(fetch).toHaveBeenCalled()
  })
})

describe('through sfx.play', () => {
  beforeEach(async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(4) })))
    preloadSfxFiles()
    await vi.waitFor(() => expect(fake.ctx.decodeAudioData).toHaveBeenCalledTimes(11))
    await new Promise((r) => setTimeout(r, 0))
  })

  it('mine, place and step each sound one recording', () => {
    expect(sfx.play('mine', undefined, 1000)).toBe(true)
    expect(sfx.play('place', undefined, 1000)).toBe(true)
    expect(sfx.play('step', undefined, 1000)).toBe(true)
    expect(fake.played).toHaveLength(3)
  })

  const quiet: Array<[string, () => void]> = [
    ['MUTE ALL', () => useSoundMutes.setState({ master: true })],
    ['Sound effects off', () => setSfxOn(false)],
    ['TV on', () => setTvOn(true)],
    ["TV's broadcast", () => setBroadcastForTest(true)],
    ['a hidden page', () => vi.stubGlobal('document', { visibilityState: 'hidden' })],
  ]
  for (const [what, set] of quiet) {
    it(`${what}: none of them sounds`, () => {
      set()
      try {
        for (const name of ['mine', 'place', 'step'] as const) expect(sfx.play(name, undefined, 1000)).toBe(false)
        expect(fake.played).toHaveLength(0)
      } finally { setSfxOn(true) }
    })
  }
})
