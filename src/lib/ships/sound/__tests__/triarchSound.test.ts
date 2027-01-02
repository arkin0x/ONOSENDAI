/**
 * triarchSound.test.ts: TRIARCH's engine (sound/triarchSound.ts, sound/triarchFiles.ts). Its files are there, each
 * credited, every recording in them named and CC0, the folder said in NOTICE.md; every loop's file holds its loop with
 * a second to spare on each side; the throttle's steps stand on the notes of its chord and each is louder than the one
 * before; a push is heard before the ship has moved; the overboost catches and lets go once each; and in the app it
 * obeys the switches every game sound obeys and leaves nothing behind. The context is a recording fake. (The loops'
 * seams, their loudness beside the other ships' and what a phone keeps are measured on the real files in a browser:
 * scripts/triarch-sound.mjs.)
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeContext, type FakeContext, type FakeNode } from './fakeAudio'

const audio = vi.hoisted(() => ({ ctx: null as unknown, wanted: 0 }))
vi.mock('../../../audioContext', () => ({ audioContext: () => audio.ctx, wantSound: () => { audio.wanted++ } }))
vi.mock('../../../audioWake', () => ({ wakeAudio: () => undefined }))

import { CORES, EXIT_S, PODS, TRIARCH_CRUISE, WHINE_HOME, buildTriarchVoice, makeTriarchSound, triarchMix, whineSemis, type TriarchBuffers } from '../triarchSound'
import { LOOP_PAD_S, PRISM_ARC_LOOP_S, PRISM_FILES, PRISM_LOOP_S, TRIARCH_FILE_NAMES, TRIARCH_LOOPS, TRIARCH_SHOTS } from '../triarchFiles'
import { PARKED_LEVEL } from '../shipSound'
import type { VoiceInput } from '../shipVoice'
import { makeShipFlightState } from '../../look/shipFlightState'
import { TRIARCH } from '../../shipDef'
import { useSoundMutes } from '../../../../store/useSoundMutes'
import { setBroadcastForTest } from '../../../tv/broadcast'
import { setTvOn } from '../../../../store/tvOn'
import { forgetSfxSwitch, setSfxOn } from '../../../../store/sfxSwitch'

const DIR = 'public/audio/triarch'
const at = (gibsons: number, o: Partial<VoiceInput> = {}): VoiceInput => ({ speed: gibsons / TRIARCH.burn, asked: gibsons / TRIARCH.burn, burn: 0, turn: 0, strain: 0, strafe: 0, lift: 0, ...o })

/** An MP3's length, s, by counting its frames (MPEG-1 layer III, as these are). */
function mp3Seconds(path: string): number {
  const b = readFileSync(path)
  let i = b.toString('latin1', 0, 3) === 'ID3' ? 10 + (((b[6] & 0x7f) << 21) | ((b[7] & 0x7f) << 14) | ((b[8] & 0x7f) << 7) | (b[9] & 0x7f)) : 0
  const KBPS = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320], HZ = [44100, 48000, 32000]
  let frames = 0, rate = 48000
  while (i + 4 <= b.length) {
    const kbps = KBPS[b[i + 2] >> 4], hz = HZ[(b[i + 2] >> 2) & 3]
    if (b[i] !== 0xff || (b[i + 1] & 0xfe) !== 0xfa || !kbps || !hz) { i++; continue }
    rate = hz; frames++
    i += Math.floor((144000 * kbps) / hz) + ((b[i + 2] >> 1) & 1)
  }
  return (frames * 1152) / rate
}

describe('the files', () => {
  const credits = readFileSync(`${DIR}/CREDITS.md`, 'utf8')
  const notice = readFileSync('NOTICE.md', 'utf8')
  const render = readFileSync('scripts/triarch-sfx-render.mjs', 'utf8')

  it('every file the app asks for is there and credited, and the folder holds no other', () => {
    expect(TRIARCH_FILE_NAMES).toHaveLength(16)
    expect(new Set(TRIARCH_FILE_NAMES).size).toBe(16)
    for (const name of TRIARCH_FILE_NAMES) {
      expect(existsSync(`${DIR}/${name}`), name).toBe(true)
      expect(credits, name).toContain(`| ${name} |`)
    }
    expect(readdirSync(DIR).filter((f) => f.endsWith('.mp3')).sort()).toEqual([...TRIARCH_FILE_NAMES].sort())
  })

  it('every recording the render takes is in the credits, with its page, and the credits name no other', () => {
    const used = new Set([...render.matchAll(/\bF\((\d+)\)|bowlHit\((\d+),/g)].map((m) => m[1] ?? m[2]))
    expect(used.size).toBe(27)
    const rows = [...credits.matchAll(/^\| (\d+) \| .+ \| https:\/\/freesound\.org\/people\/[^/]+\/sounds\/(\d+)\/ \|$/gm)]
    expect(rows.map((r) => r[1]).sort()).toEqual([...used].sort())
    for (const r of rows) expect(r[2]).toBe(r[1])
    // And every one a file's row says it is made from is one of them.
    const made = new Set([...credits.matchAll(/\| Freesound ([\d, ]+) \|$/gm)].flatMap((m) => m[1].split(', ')))
    expect([...made].sort()).toEqual([...used].sort())
  })

  it('they are CC0 alone: nothing synthesised, nothing from Mixkit, no preview file; and NOTICE.md says where', () => {
    expect(credits).toContain('Creative Commons 0 1.0')
    expect(credits).toContain('Nothing is synthesised and nothing is from Mixkit')
    expect(credits).toContain('No preview file is used')
    expect(render).not.toMatch(/mixkit\/|preview|Math\.random|Math\.sin\(2 \* Math\.PI \* f/)
    expect(notice).toContain('`public/audio/triarch/`')
    expect(notice).toContain('public/audio/triarch/CREDITS.md')
  })

  it('every loop sits inside its file with a second to spare on each side, so no encoder start or end is ever in it', () => {
    const loops: Array<[string, number]> = [...Object.values(TRIARCH_LOOPS).map((l) => [l.file, l.s] as [string, number]), [PRISM_FILES.glass, PRISM_LOOP_S], [PRISM_FILES.hum, PRISM_LOOP_S], [PRISM_FILES.arc, PRISM_ARC_LOOP_S]]
    expect(loops).toHaveLength(8)
    for (const [file, len] of loops) {
      const s = mp3Seconds(`${DIR}/${file}`)
      expect(s, file).toBeGreaterThanOrEqual(LOOP_PAD_S + len + LOOP_PAD_S - 0.03)
      expect(s, file).toBeLessThan(LOOP_PAD_S + len + LOOP_PAD_S + 0.15)
    }
  })

  it('they are small: the whole folder under 1.2 MB, no file over 150 KB', () => {
    const sizes = TRIARCH_FILE_NAMES.map((n) => readFileSync(`${DIR}/${n}`).length)
    expect(Math.max(...sizes)).toBeLessThan(150_000)
    expect(sizes.reduce((a, b) => a + b, 0)).toBeLessThan(1_200_000)
  })
})

describe('the engine follows the flight', () => {
  it('its cruise is its top step as a share of its overboost', () => {
    expect(TRIARCH_CRUISE).toBeCloseTo(Math.max(...TRIARCH.steps) / TRIARCH.burn, 9)
  })

  it('the pods stand on E5 at rest and on A5, C sharp 6, E6 and A6 at the four steps: an A major chord, climbed; the overboost carries them to C sharp 7', () => {
    const E5 = 659.26, hz = (v: VoiceInput): number => E5 * Math.pow(2, WHINE_HOME / 12) * triarchMix(v).pods.rate
    expect(hz(at(0))).toBeCloseTo(E5, 0)
    expect(TRIARCH.steps.slice(1).map((g) => Math.round(hz(at(g))))).toEqual([880, 1109, 1319, 1760])
    expect(Math.round(hz(at(192, { burn: 1 })))).toBe(2217)
    expect(whineSemis(0.5)).toBe(9)
    // Between two steps it is between their notes, never a jump.
    expect(whineSemis(0.6)).toBeGreaterThan(9)
    expect(whineSemis(0.6)).toBeLessThan(12)
  })

  it('each step is louder and more open than the one before, and the overboost more than any', () => {
    const mixes = [0, 32, 64, 96, 128].map((g) => triarchMix(at(g)))
    for (let i = 1; i < mixes.length; i++) {
      expect(mixes[i].core.gain).toBeGreaterThan(mixes[i - 1].core.gain)
      expect(mixes[i].core.cut).toBeGreaterThan(mixes[i - 1].core.cut)
      expect(mixes[i].pods.gain).toBeGreaterThan(mixes[i - 1].pods.gain)
      expect(mixes[i].pods.rate).toBeGreaterThan(mixes[i - 1].pods.rate)
      expect(mixes[i].air.gain).toBeGreaterThan(mixes[i - 1].air.gain)
      expect(mixes[i].boost.gain).toBe(0)
    }
    const boost = triarchMix(at(192, { burn: 1 }))
    expect(boost.boost.gain).toBeGreaterThan(1)
    expect(boost.core.gain).toBeGreaterThan(mixes[4].core.gain)
    expect(boost.pods.rate).toBeGreaterThan(mixes[4].pods.rate)
  })

  it('a push is heard before the ship has moved: asked for 128 from rest, the pods are already up and the core open', () => {
    const rest = triarchMix(at(0)), pushed = triarchMix({ ...at(0), asked: 128 / TRIARCH.burn })
    expect(pushed.pods.rate).toBeGreaterThan(rest.pods.rate * 1.3)
    expect(pushed.pods.gain).toBeGreaterThan(rest.pods.gain * 2)
    expect(pushed.core.cut).toBeGreaterThan(rest.core.cut + 1000)
    // And more open than it will be once the ship has settled at the same drive.
    expect(pushed.core.cut).toBeGreaterThan(triarchMix(at(128 * 0.4)).core.cut)
  })

  it('the cores are always there and never re-pitched; a slide fires on the side the ship is pushed from', () => {
    for (const g of [0, 64, 128]) { const m = triarchMix(at(g)); expect(m.cores.rate).toBe(1); expect(m.cores.gain).toBeGreaterThan(0.15) }
    const right = triarchMix(at(64, { strafe: 1 })), left = triarchMix(at(64, { strafe: -1 }))
    expect(right.air.side).toBeGreaterThan(0)
    expect(right.air.sidePan).toBeLessThan(0)
    expect(left.air.sidePan).toBeGreaterThan(0)
    expect(triarchMix(at(64)).air.side).toBe(0)
    expect(triarchMix(at(64, { lift: 1 })).air.belly).toBeGreaterThan(0)
    // Nothing a number is not.
    const odd = triarchMix({ speed: NaN, asked: Infinity, burn: -3, turn: 0, strain: NaN, strafe: NaN, lift: NaN })
    for (const part of Object.values(odd)) for (const v of Object.values(part)) expect(Number.isFinite(v)).toBe(true)
  })
})

const buf = (s: number): AudioBuffer => ({ duration: s }) as unknown as AudioBuffer
const allBuffers = (): TriarchBuffers => ({
  ...Object.fromEntries(Object.entries(TRIARCH_LOOPS).map(([k, l]) => [k, buf(l.s + 2 * LOOP_PAD_S)])),
  ...Object.fromEntries(Object.keys(TRIARCH_SHOTS).map((k) => [k, buf(3)])),
})
const sourcesOf = (ac: FakeContext): FakeNode[] => ac.made.filter((n) => n.kind === 'source')
const playing = (ac: FakeContext, b: AudioBuffer | null | undefined): FakeNode[] => sourcesOf(ac).filter((n) => n.buffer === b)

describe('the engine as a graph', () => {
  it('eight loops: the core, three pods, two cores, the air and the overboost, each looping inside its file', () => {
    const ac = fakeContext(), bufs = allBuffers()
    const v = buildTriarchVoice(ac as unknown as AudioContext, bufs, ac.destination as AudioNode)
    expect(sourcesOf(ac)).toHaveLength(1 + PODS.length + CORES.length + 1 + 1)
    expect(playing(ac, bufs.turbine)).toHaveLength(3)
    expect(playing(ac, bufs.cores)).toHaveLength(2)
    for (const s of sourcesOf(ac)) {
      expect(s.loop).toBe(true)
      expect(s.loopStart).toBe(LOOP_PAD_S)
      expect(s.started).toBe(false)
    }
    expect(playing(ac, bufs.core)[0].loopEnd).toBe(LOOP_PAD_S + TRIARCH_LOOPS.core.s)
    v.enter()
    const loops = sourcesOf(ac).filter((s) => s.loop)
    expect(loops.every((s) => s.started)).toBe(true)
    // The second core starts half a loop on from the first, so the two never move together.
    const starts = playing(ac, bufs.cores).map((s) => (s.start as unknown as { mock: { calls: number[][] } }).mock.calls[0][1])
    expect(starts).toEqual([LOOP_PAD_S, LOOP_PAD_S + TRIARCH_LOOPS.cores.s / 2])
    // Getting in is heard: its own sound, once.
    expect(playing(ac, bufs.seatIn)).toHaveLength(1)
    v.stop()
    expect(v.nodeCount()).toBe(0)
  })

  it('the overboost catches once and lets go once, however long it is held', () => {
    const ac = fakeContext(), bufs = allBuffers()
    const v = buildTriarchVoice(ac as unknown as AudioContext, bufs, ac.destination as AudioNode)
    v.enter()
    v.input(at(128))
    expect(playing(ac, bufs.boostIn)).toHaveLength(0)
    for (const burn of [0.2, 0.6, 1, 1, 1]) v.input(at(160, { burn }))
    expect(playing(ac, bufs.boostIn)).toHaveLength(1)
    expect(playing(ac, bufs.boostOut)).toHaveLength(0)
    for (const burn of [0.5, 0.1, 0.02, 0]) v.input(at(150, { burn }))
    expect(playing(ac, bufs.boostIn)).toHaveLength(1)
    expect(playing(ac, bufs.boostOut)).toHaveLength(1)
    v.stop()
  })

  it('getting out plays its own sound, gives its length, and stop leaves nothing; a sound of a moment lets go of its nodes when it ends', () => {
    const ac = fakeContext(), bufs = allBuffers()
    const v = buildTriarchVoice(ac as unknown as AudioContext, bufs, ac.destination as AudioNode)
    v.enter()
    const steady = v.nodeCount()
    // The seat-in sound ends: its two nodes are gone.
    playing(ac, bufs.seatIn)[0].onended?.()
    expect(v.nodeCount()).toBe(steady - 2)
    expect(v.exit()).toBe(EXIT_S)
    expect(playing(ac, bufs.seatOut)).toHaveLength(1)
    v.stop()
    expect(v.nodeCount()).toBe(0)
    expect(v.stopped).toBe(true)
    expect(sourcesOf(ac).filter((s) => s.loop).every((s) => s.stoppedAt)).toBe(true)
    // Stopped, it answers nothing and throws nothing.
    v.input(at(64)); v.enter(); expect(v.exit()).toBe(0)
  })

  it('a layer whose file has not come is left out, and the rest still sounds', () => {
    const ac = fakeContext()
    const v = buildTriarchVoice(ac as unknown as AudioContext, { core: buf(10), turbine: null }, ac.destination as AudioNode)
    expect(sourcesOf(ac)).toHaveLength(1)
    expect(() => { v.enter(); v.input(at(96, { burn: 1 })); v.exit(); v.stop() }).not.toThrow()
  })
})

describe('the engine in the app', () => {
  let ac: FakeContext
  const gateOf = (): { target: number } => (ac.made[0] as unknown as { gain: { target: number } }).gain
  const seated = (gibsons = 64) => { const s = makeShipFlightState(TRIARCH.burn); s.seated = true; s.speed = gibsons; s.speedAsked = gibsons; return s }
  const settle = async (): Promise<void> => { for (let i = 0; i < 40; i++) await Promise.resolve() }
  let fetched: string[]

  beforeEach(() => {
    vi.useFakeTimers()
    ac = fakeContext()
    ;(ac as unknown as { decodeAudioData: unknown }).decodeAudioData = (_b: ArrayBuffer, ok: (b: AudioBuffer) => void) => { ok(buf(12)) }
    audio.ctx = ac; audio.wanted = 0
    fetched = []
    vi.stubGlobal('fetch', vi.fn(async (url: string) => { fetched.push(url); return { ok: true, arrayBuffer: async () => new ArrayBuffer(8) } }))
    useSoundMutes.setState({ master: false, ready: true })
    setTvOn(false); setBroadcastForTest(false); forgetSfxSwitch(); setSfxOn(true)
  })
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); setSfxOn(true); useSoundMutes.setState({ master: false }) })

  it('asks for its files (and the laser\'s) on getting in, and comes up when they have come', async () => {
    const s = makeTriarchSound()
    expect(s.nodeCount()).toBe(0)
    s.enter(seated())
    expect(audio.wanted).toBe(1)
    expect(gateOf().target).toBe(1)
    expect(s.nodeCount()).toBe(1)
    expect(fetched.sort()).toEqual(TRIARCH_FILE_NAMES.map((n) => `/audio/triarch/${n}`).sort())
    await settle()
    expect(s.nodeCount()).toBeGreaterThan(25)
    expect(s.nodeCount()).toBeLessThanOrEqual(50)
    expect(sourcesOf(ac).filter((n) => n.loop && n.started)).toHaveLength(8)
    s.dispose()
    expect(s.nodeCount()).toBe(0)
  })

  it('obeys Sound effects, MUTE ALL and TV; parked it idles quietly, docked it is silent', async () => {
    const s = makeTriarchSound()
    s.enter(seated())
    await settle()
    setSfxOn(false)
    vi.advanceTimersByTime(250); s.update(seated())
    expect(gateOf().target).toBe(0)
    setSfxOn(true); useSoundMutes.setState({ master: true })
    vi.advanceTimersByTime(250); s.update(seated())
    expect(gateOf().target).toBe(0)
    useSoundMutes.setState({ master: false }); setTvOn(true)
    vi.advanceTimersByTime(250); s.update(seated())
    expect(gateOf().target).toBe(0)
    setTvOn(false)
    vi.advanceTimersByTime(250); s.update(seated())
    expect(gateOf().target).toBe(1)
    vi.advanceTimersByTime(250); s.update({ ...seated(0), parked: true })
    expect(gateOf().target).toBe(PARKED_LEVEL)
    vi.advanceTimersByTime(250); s.update({ ...seated(0), docked: true })
    expect(gateOf().target).toBe(0)
    s.dispose()
  })

  it('getting out winds down and then leaves no node, no timer and no listener', async () => {
    const s = makeTriarchSound()
    s.enter(seated())
    await settle()
    expect(ac.listenerCount('statechange')).toBe(1)
    s.exit()
    expect(s.nodeCount()).toBeGreaterThan(1)
    vi.advanceTimersByTime(EXIT_S * 1000 + 200)
    expect(s.nodeCount()).toBe(0)
    expect(ac.listenerCount('statechange')).toBe(0)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('out before its files have come: nothing is built afterwards', async () => {
    const s = makeTriarchSound()
    s.enter(seated())
    s.exit()
    await settle()
    expect(s.nodeCount()).toBe(0)
    expect(sourcesOf(ac)).toHaveLength(0)
  })

  it('a file that fails leaves the ship flying: the engine comes up with what came, and the file is asked for again next time', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => { fetched.push(url); return url.endsWith('engine-boost.mp3') ? { ok: false, status: 404 } : { ok: true, arrayBuffer: async () => new ArrayBuffer(8) } }))
    const s = makeTriarchSound()
    s.enter(seated())
    await settle()
    expect(sourcesOf(ac).filter((n) => n.loop && n.started)).toHaveLength(7)
    expect(() => s.update({ ...seated(150), burn: 1 })).not.toThrow()
    s.dispose()
    fetched = []
    s.enter(seated())
    expect(fetched).toEqual(['/audio/triarch/engine-boost.mp3'])
    s.dispose()
  })

  it('whoever is seated has a sound: with none, it comes up again, asked at most once a second', async () => {
    const s = makeTriarchSound()
    audio.ctx = null
    s.enter(seated())
    expect(s.nodeCount()).toBe(0)
    audio.ctx = ac
    vi.advanceTimersByTime(1100); s.update(seated())
    await settle()
    expect(s.nodeCount()).toBeGreaterThan(25)
    s.dispose()
  })
})
