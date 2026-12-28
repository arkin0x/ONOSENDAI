/**
 * sfxFiles.test.ts: the recorded sound effects (lib/sfxFiles.ts; owner item
 * #35, 2026-12-09): mine, place and step, a few CC0 variants each, played
 * through the one audio context and only through lib/sfx.ts's gates. A play
 * picks a loaded variant, never the same twice running, at a slightly
 * different pitch and level; footsteps are well under mine and place. With
 * nothing loaded it is silent and asks for the files. MUTE ALL, Sound
 * effects off, a hidden page, TV and TV's broadcast keep every one quiet.
 * Nothing is fetched as the module loads. The rare tiers (owner, 2026-12-11)
 * play in place of mine, one sound, each its own, under the same gates, and
 * are fetched only for TERRAIN. The audio context is a recording fake.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const audio = vi.hoisted(() => ({ ctx: null as unknown, make: null as null | (() => unknown) }))
vi.mock('../audioContext', () => ({ audioContext: () => (audio.make ? audio.make() : audio.ctx), wantSound: () => undefined }))

import { RARE_FILES, RARE_TIERS, SFX_FILES, SFX_FILE_LEVEL, SFX_FILE_PITCH, loadSfxFiles, pickSfxFile, playSfxFile, preloadSfxFiles, rareSoundOf, rareTierOf, resetSfxFiles, sfxFileUrl, WELL_FILES, type SfxFileBuffers } from '../sfxFiles'
import { EMPTY, KINDS, blockName } from '../terrain/blocks'
import { B, RARE, RARE_HOURS_R4 } from '../terrain/generate'
import { preloadSfx, resetSfx, sfx } from '../sfx'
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
    // The callback form, as an old Safari has it: no promise back.
    decodeAudioData: vi.fn((b: ArrayBuffer, ok?: (buf: unknown) => void, fail?: () => void) => {
      if (ctx.undecodable) fail?.()
      else ok?.({ tag: b.byteLength })
      return undefined
    }),
    undecodable: false,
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

  it('a file that would not come is asked again only after a pause, longer each time, and only what is missing', async () => {
    const fetch = vi.fn(async (url: string) => (url.includes('step-4') ? { ok: false } : { ok: true, arrayBuffer: async () => new ArrayBuffer(4) }))
    vi.stubGlobal('fetch', fetch)
    preloadSfxFiles(0)
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(11))
    await new Promise((r) => setTimeout(r, 0))
    // At once, and 10 s on: nothing.
    preloadSfxFiles(Date.now())
    preloadSfxFiles(Date.now() + 10_000)
    expect(fetch).toHaveBeenCalledTimes(11)
    // After the first pause: the missing one alone.
    preloadSfxFiles(Date.now() + 16_000)
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(12))
    await new Promise((r) => setTimeout(r, 0))
    // The next pause is four times as long.
    preloadSfxFiles(Date.now() + 16_000)
    expect(fetch).toHaveBeenCalledTimes(12)
    preloadSfxFiles(Date.now() + 61_000)
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(13))
    expect(fetch.mock.calls.slice(11).every((c) => String(c[0]).includes('step-4'))).toBe(true)
  })

  it('files this browser cannot decode (an old Safari) are never fetched again this session', async () => {
    const fetch = vi.fn(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(4) }))
    vi.stubGlobal('fetch', fetch)
    fake.ctx.undecodable = true
    preloadSfxFiles(0)
    await vi.waitFor(() => expect(fake.ctx.decodeAudioData).toHaveBeenCalledTimes(11))
    await new Promise((r) => setTimeout(r, 0))
    for (const later of [1_000, 60_000, 3_600_000]) preloadSfxFiles(Date.now() + later)
    // A play with nothing loaded asks too: still nothing.
    expect(playSfxFile(fake.ctx as unknown as AudioContext, 50, 'step')).toBe(false)
    await new Promise((r) => setTimeout(r, 0))
    expect(fetch).toHaveBeenCalledTimes(11)
  })

  it('decodes by the callback form, which every Safari has', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(4) })))
    const into = await loadSfxFiles(fake.ctx as unknown as BaseAudioContext)
    expect(Object.keys(into)).toHaveLength(11)
    for (const call of fake.ctx.decodeAudioData.mock.calls) expect(typeof call[1]).toBe('function')
  })
})

describe('only while sound may be heard', () => {
  beforeEach(() => { vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(4) }))) })

  const quiet: Array<[string, () => void]> = [
    ['MUTE ALL', () => useSoundMutes.setState({ master: true })],
    ['Sound effects off', () => setSfxOn(false)],
    ['TV on', () => setTvOn(true)],
  ]
  for (const [what, set] of quiet) {
    it(`${what}: preloadSfx fetches nothing and makes no context; once allowed, it does`, () => {
      const made = vi.fn(() => fake.ctx)
      audio.ctx = null
      audio.make = made
      set()
      try {
        expect(preloadSfx()).toBe(false)
        expect(made).not.toHaveBeenCalled()
        expect(globalThis.fetch).not.toHaveBeenCalled()
      } finally {
        useSoundMutes.setState({ master: false }); setSfxOn(true); setTvOn(false)
      }
      expect(preloadSfx()).toBe(true)
      expect(made).toHaveBeenCalled()
      expect(globalThis.fetch).toHaveBeenCalled()
      audio.make = null
    })
  }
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

describe('the rare tiers (owner, 2026-12-11: "special sounds for mining rare blocks")', () => {
  const ALL_FILES = [...Object.values(SFX_FILES).flat(), ...Object.values(RARE_FILES).flat()]
  /** fetch answering each file with bytes as long as its place in ALL_FILES plus one, so a decoded buffer says which file it is. */
  const byFile = () => vi.fn(async (url: string) => {
    const i = ALL_FILES.findIndex((n) => String(url).endsWith(`/${n}.mp3`))
    return i < 0 ? { ok: false } : { ok: true, arrayBuffer: async () => new ArrayBuffer(i + 1) }
  })
  const fileOf = (p: { buffer: unknown }): string => ALL_FILES[(p.buffer as { tag: number }).tag - 1]
  const RARE_COUNT = Object.values(RARE_FILES).flat().length

  it('every tier of the rare band, Glowcore to Genesis shard, on the doubling curve, by its block\'s own id and name', () => {
    expect(RARE_TIERS.map((t) => t.name)).toEqual(['Glowcore', 'Voidpearl', 'Auroric', 'Chronite', 'Gibsonite', 'Singularity core', 'Relic shard', 'Genesis shard'])
    for (const t of RARE_TIERS) expect(blockName(t.id)).toBe(t.name)
    // The rare band (generate.ts RARE) and Glowcore, nothing else; the hours match revision 4's curve.
    expect(new Set(RARE_TIERS.map((t) => t.id))).toEqual(new Set([B.GLOWCORE, ...RARE.map(([id]) => id)]))
    RARE_TIERS.forEach((t, i) => expect(t.hours).toBe(2 ** i))
    for (const t of RARE_TIERS.slice(1)) expect(RARE_HOURS_R4[t.id]).toBe(t.hours)
  })

  it('each tier its own sound; every other block, none (the mine clink)', () => {
    for (const t of RARE_TIERS) expect(rareSoundOf(t.id)).toBe(t.sound)
    expect(new Set(RARE_TIERS.map((t) => rareSoundOf(t.id))).size).toBe(RARE_TIERS.length)
    for (const k of KINDS) if (!RARE_TIERS.some((t) => t.id === k.id)) expect(rareSoundOf(k.id)).toBeNull()
    expect(rareSoundOf(EMPTY)).toBeNull()
    expect(rareSoundOf(255)).toBeNull()
  })

  it('each tier\'s place, commonest 0 to rarest 7; any other block -1', () => {
    RARE_TIERS.forEach((t, i) => expect(rareTierOf(t.id)).toBe(i))
    expect(rareTierOf(1)).toBe(-1)
    expect(rareTierOf(EMPTY)).toBe(-1)
  })

  it('files served from audio/blocks as MP3; the commoner tiers vary, the rarest four are one signature each', () => {
    expect(sfxFileUrl('rare-genesis-1')).toMatch(/audio\/blocks\/rare-genesis-1\.mp3$/)
    expect(RARE_FILES.glowcore.length).toBeGreaterThanOrEqual(2)
    for (const s of ['gibsonite', 'singularity', 'relic', 'genesis'] as const) expect(RARE_FILES[s]).toHaveLength(1)
  })

  it('never louder than the mine clink, and they wander less in pitch, the rarest least', () => {
    for (const t of RARE_TIERS) {
      expect(SFX_FILE_LEVEL[t.sound]).toBeLessThanOrEqual(SFX_FILE_LEVEL.mine)
      expect(SFX_FILE_PITCH[t.sound]).toBeLessThan(SFX_FILE_PITCH.mine)
    }
    expect(SFX_FILE_PITCH.genesis).toBeLessThanOrEqual(SFX_FILE_PITCH.glowcore)
  })

  it('fetched only when asked for by TERRAIN: the blocks bank (WALK) never fetches them', async () => {
    const fetch = byFile()
    vi.stubGlobal('fetch', fetch)
    // WALK asks for the block sounds (11) and the wells' (4).
    const WALK = 11 + Object.values(WELL_FILES).flat().length
    expect(preloadSfx()).toBe(true)
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(WALK))
    await new Promise((r) => setTimeout(r, 0))
    expect(fetch.mock.calls.some((c) => String(c[0]).includes('rare-'))).toBe(false)
    expect(preloadSfx(true)).toBe(true)
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(WALK + RARE_COUNT))
    await new Promise((r) => setTimeout(r, 0))
    // Asked again, once they have all come: nothing.
    preloadSfx(true)
    expect(fetch).toHaveBeenCalledTimes(WALK + RARE_COUNT)
  })

  it('a rare bank that would not come keeps its own pause; the blocks bank is not held back by it', async () => {
    const fetch = vi.fn(async (url: string) => (String(url).includes('rare-') ? { ok: false } : { ok: true, arrayBuffer: async () => new ArrayBuffer(4) }))
    vi.stubGlobal('fetch', fetch)
    preloadSfxFiles(0, 'rare')
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(RARE_COUNT))
    await new Promise((r) => setTimeout(r, 0))
    preloadSfxFiles(Date.now(), 'rare')
    expect(fetch).toHaveBeenCalledTimes(RARE_COUNT)
    preloadSfxFiles(Date.now())
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(RARE_COUNT + 11))
  })

  describe('through sfx.play', () => {
    let fetch: ReturnType<typeof byFile>
    beforeEach(async () => {
      fetch = byFile()
      vi.stubGlobal('fetch', fetch)
      preloadSfxFiles()
      preloadSfxFiles(0, 'rare')
      await vi.waitFor(() => expect(fake.ctx.decodeAudioData).toHaveBeenCalledTimes(11 + RARE_COUNT))
      await new Promise((r) => setTimeout(r, 0))
    })

    it('each tier sounds one recording, its own, never a mine clink with it', () => {
      for (const t of RARE_TIERS) {
        const before = fake.played.length
        expect(sfx.play(t.sound, undefined, 1000)).toBe(true)
        expect(fake.played.length - before).toBe(1)
        expect(fileOf(fake.played[before])).toMatch(new RegExp(`^rare-${t.sound}-\\d$`))
      }
      // The common mine is unchanged: one clink.
      expect(sfx.play('mine', undefined, 1000)).toBe(true)
      expect(fileOf(fake.played.at(-1)!)).toMatch(/^mine-\d$/)
      expect(fake.played).toHaveLength(RARE_TIERS.length + 1)
    })

    it('at a slightly different pitch and level each time, within its bounds', () => {
      for (let i = 0; i < 30; i++) sfx.play('glowcore', undefined, 1000 + i * 100)
      const rates = fake.played.map((p) => p.rate)
      expect(Math.min(...rates)).toBeGreaterThanOrEqual(1 - SFX_FILE_PITCH.glowcore)
      expect(Math.max(...rates)).toBeLessThanOrEqual(1 + SFX_FILE_PITCH.glowcore)
      expect(new Set(rates).size).toBeGreaterThan(1)
      const gains = fake.played.map((p) => p.gain)
      expect(Math.max(...gains)).toBeLessThanOrEqual(SFX_FILE_LEVEL.glowcore * 1.15 + 1e-9)
      // A vein mined in a run: never the same variant twice running.
      const names = fake.played.map(fileOf)
      for (let i = 1; i < names.length; i++) expect(names[i]).not.toBe(names[i - 1])
    })

    const quiet: Array<[string, () => void]> = [
      ['MUTE ALL', () => useSoundMutes.setState({ master: true })],
      ['Sound effects off', () => setSfxOn(false)],
      ['TV on', () => setTvOn(true)],
      ["TV's broadcast", () => setBroadcastForTest(true)],
      ['a hidden page', () => vi.stubGlobal('document', { visibilityState: 'hidden' })],
    ]
    for (const [what, set] of quiet) {
      it(`${what}: no tier sounds`, () => {
        set()
        try {
          for (const t of RARE_TIERS) expect(sfx.play(t.sound, undefined, 1000)).toBe(false)
          expect(fake.played).toHaveLength(0)
        } finally { setSfxOn(true) }
      })
    }
  })

  it('before its files have come: one mine clink in its place (a block mined is never silent), and the rare files are asked for', async () => {
    const fetch = byFile()
    vi.stubGlobal('fetch', fetch)
    preloadSfxFiles()
    await vi.waitFor(() => expect(fake.ctx.decodeAudioData).toHaveBeenCalledTimes(11))
    await new Promise((r) => setTimeout(r, 0))
    expect(sfx.play('genesis', undefined, 1000)).toBe(true)
    expect(fake.played).toHaveLength(1)
    expect(fileOf(fake.played[0])).toMatch(/^mine-\d$/)
    await vi.waitFor(() => expect(fetch.mock.calls.filter((c) => String(c[0]).includes('rare-'))).toHaveLength(RARE_COUNT))
  })
})
