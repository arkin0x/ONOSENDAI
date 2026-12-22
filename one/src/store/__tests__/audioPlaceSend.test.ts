/**
 * audioPlaceSend.test.ts: the ears and a world source are told where they
 * are only when it changes, as plain values, never as per-frame ramps
 * (lib/audioPlace; arkinox, 2026-12-02: "perf seems bad when audio is
 * playing"). three's own update scheduled a ramp on all nine listener
 * parameters and all six of each source's every frame, which keeps a
 * panner working sample by sample. On a stand-in audio context that
 * records what is set and what is scheduled. Nothing leaves the machine.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}

vi.mock('../../lib/relay', () => ({
  publishMany: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => []),
  queryAny: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))

import { Euler, PerspectiveCamera, Quaternion } from 'three'
import { finalizeEvent, generateSecretKey } from 'nostr-tools/pure'
import { forgetOpenedAudio, sealAndUpload } from '../../lib/audioFile'
import type { AudioItem } from '../../lib/audioItem'
import { sha256Hex } from '../../lib/blossom'
import { forgetAudioContext } from '../../lib/audioContext'
import { toneWav } from '../../lib/__tests__/audioFixture'
import { moveListener, placeWorld, setWorldGain, startWorld, stopAllAudio, useHiddenAudio, worldKey, audioListener } from '../useHiddenAudio'
import { useSoundMutes } from '../useSoundMutes'

/** Any Web Audio node or param: every property is another, every call returns another, numbers are 0. */
function anything(): unknown {
  const fn = function () { /* a node */ }
  const p: unknown = new Proxy(fn, {
    get: (_t, k) => (k === 'then' ? undefined : k === Symbol.toPrimitive ? () => 0 : k === 'state' ? 'running' : k === 'currentTime' ? 0 : p),
    set: () => true,
    apply: () => p,
  })
  return p
}

/** Every value set on a recorded parameter, every value scheduled on one, and the last value scheduled. */
const log = { sets: 0, scheduled: 0, target: NaN }

/** An AudioParam that records: its value, how often it is set, and anything scheduled on it. */
function param(): { value: number } {
  let v = 0
  const schedule = (x: number): unknown => { log.scheduled++; log.target = x; return anything() }
  return {
    get value() { return v },
    set value(x: number) { v = x; log.sets++ },
    linearRampToValueAtTime: schedule,
    exponentialRampToValueAtTime: schedule,
    setValueAtTime: schedule,
    setTargetAtTime: schedule,
    cancelScheduledValues: () => anything(),
  } as { value: number }
}

const PLACED = ['gain', 'positionX', 'positionY', 'positionZ', 'forwardX', 'forwardY', 'forwardZ', 'upX', 'upY', 'upZ', 'orientationX', 'orientationY', 'orientationZ']
/** A node whose placing parameters record (param); everything else is anything(). */
function recorded(): Record<string, { value: number }> {
  const params: Record<string, { value: number }> = {}
  for (const k of PLACED) params[k] = param()
  return new Proxy(params, { get: (t, k) => (typeof k === 'string' && k in t ? t[k] : (anything() as never)), set: () => true })
}

const panners: Array<Record<string, { value: number }>> = []
class FakeContext extends EventTarget {
  state = 'running'
  currentTime = 0
  destination = anything()
  listener = recorded()
  createGain(): unknown { return anything() }
  createPanner(): unknown { const p = recorded(); panners.push(p); return p }
  createMediaElementSource(): unknown { return anything() }
  createBufferSource(): unknown { return anything() }
  decodeAudioData(_bytes: ArrayBuffer, ok: (b: unknown) => void): Promise<unknown> {
    ok(Object.assign(Object.create(anything() as object), { length: 8000, numberOfChannels: 1 }))
    return new Promise(() => {})
  }
  async resume(): Promise<void> {}
}

/** An element stand-in (the length probe's): it reports a second of metadata. */
class FakeAudio extends EventTarget {
  loop = false
  preload = ''
  paused = true
  duration = NaN
  private source = ''
  get src(): string { return this.source }
  set src(v: string) {
    this.source = v
    if (v && this.preload === 'metadata') {
      this.duration = 1
      queueMicrotask(() => this.dispatchEvent(new Event('loadedmetadata')))
    }
  }
  play(): Promise<void> { return Promise.reject(Object.assign(new Error('no'), { name: 'NotAllowedError' })) }
  pause(): void { this.paused = true }
  removeAttribute(): void { this.src = '' }
  load(): void {}
}

let shortAudio: AudioItem
const realFetch = globalThis.fetch
const flush = async (): Promise<void> => { for (let i = 0; i < 6; i++) await Promise.resolve() }

beforeEach(async () => {
  const w = new EventTarget() as EventTarget & { AudioContext: typeof FakeContext }
  w.AudioContext = FakeContext
  vi.stubGlobal('window', w)
  vi.stubGlobal('Audio', FakeAudio)
  log.sets = 0
  log.scheduled = 0
  panners.length = 0
  const blobs = new Map<string, Uint8Array>()
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    if (method === 'HEAD') return new Response(null, { status: 200 })
    if (method === 'PUT') {
      const body = new Uint8Array(init!.body as Uint8Array)
      const hash = sha256Hex(body)
      blobs.set(hash, body)
      return new Response(JSON.stringify({ url: `https://blossom.test/${hash}`, sha256: hash, size: body.byteLength }), { status: 200 })
    }
    const b = blobs.get(String(input).split('/').pop()!)
    return b ? new Response(b as BodyInit, { status: 200 }) : new Response(null, { status: 404 })
  }) as typeof fetch
  forgetOpenedAudio()
  const short = await sealAndUpload(new Blob([toneWav(1) as BlobPart], { type: 'audio/wav' }), 'https://blossom.test', async (t) => finalizeEvent(t, generateSecretKey()))
  shortAudio = { ...short, title: 'Trickle', about: '', autoplay: true, loop: true, retrigger: 'once', walkOnly: false }
})

afterEach(() => {
  stopAllAudio()
  forgetAudioContext()
  globalThis.fetch = realFetch
  vi.unstubAllGlobals()
})

function camera(at: [number, number, number], yawDeg: number): PerspectiveCamera {
  const c = new PerspectiveCamera()
  c.position.set(...at)
  c.quaternion.copy(new Quaternion().setFromEuler(new Euler(0, (yawDeg * Math.PI) / 180, 0)))
  return c
}

// The listener is made once for the module (useHiddenAudio audioListener), as in the app, where the
// context is never forgotten: every test here shares the first one's stand-in context, on purpose.
describe('the ears and a source are told only what changed, never by ramps', () => {
  it('the listener: placed and facing as the camera, then nothing sent while it stands still, and only its facing while it turns', () => {
    const l = audioListener()
    expect(l).not.toBeNull()
    const ears = (l!.context as unknown as FakeContext).listener
    moveListener(camera([1, 2, 3], 90))
    expect([ears.positionX.value, ears.positionY.value, ears.positionZ.value]).toEqual([1, 2, 3])
    // Facing 90 degrees left of -Z: along -X.
    expect(ears.forwardX.value).toBeCloseTo(-1, 6)
    expect(ears.forwardZ.value).toBeCloseTo(0, 6)
    expect(ears.upY.value).toBeCloseTo(1, 6)
    const first = log.sets
    expect(first).toBeGreaterThan(0)
    // Sixty frames standing still: nothing at all.
    for (let n = 0; n < 60; n++) moveListener(camera([1, 2, 3], 90))
    expect(log.sets).toBe(first)
    // Turning: the facing only, never the position.
    moveListener(camera([1, 2, 3], 80))
    expect(log.sets - first).toBeGreaterThan(0)
    expect(log.sets - first).toBeLessThanOrEqual(6)
    expect(ears.positionX.value).toBe(1)
    // Nothing is ever scheduled: no ramp, no timed value.
    expect(log.scheduled).toBe(0)
  })

  it('a world source: placed once, nothing sent while it stays, its new place when it moves, and nothing scheduled', async () => {
    await startWorld('t1', shortAudio)
    await flush()
    expect(useHiddenAudio.getState().entries[worldKey('t1')]?.phase).toBe('playing')
    const pan = panners[panners.length - 1]
    const before = log.sets
    placeWorld('t1', [4, 5, 6])
    expect([pan.positionX.value, pan.positionY.value, pan.positionZ.value]).toEqual([4, 5, 6])
    const placed = log.sets
    expect(placed - before).toBe(3)
    for (let n = 0; n < 60; n++) placeWorld('t1', [4, 5, 6])
    expect(log.sets).toBe(placed)
    placeWorld('t1', [4, 5, 7])
    expect(log.sets - placed).toBe(1)
    expect(pan.positionZ.value).toBe(7)
    expect(log.scheduled).toBe(0)
  })
  it('a world source\'s level, asked ten times a second, is eased toward a new level only when it changed', async () => {
    const gains: Array<{ value: number }> = []
    const made = FakeContext.prototype.createGain
    FakeContext.prototype.createGain = function (): unknown { const g = recorded(); gains.push(g.gain); return g }
    try {
      await startWorld('t2', shortAudio)
      await flush()
      const start = log.scheduled
      setWorldGain('t2', 0.5)
      const once = log.scheduled
      expect(once - start).toBe(1)
      for (let n = 0; n < 30; n++) setWorldGain('t2', 0.5)
      expect(log.scheduled).toBe(once)
      setWorldGain('t2', 0.6)
      expect(log.scheduled - once).toBe(1)
    } finally {
      FakeContext.prototype.createGain = made
    }
  })

  it('a mute after a level that was not sent again still silences, and unmuting brings the level back', async () => {
    useSoundMutes.setState({ ready: true, master: false })
    const made = FakeContext.prototype.createGain
    FakeContext.prototype.createGain = function (): unknown { return recorded() }
    try {
      await startWorld('t3', shortAudio)
      await flush()
      setWorldGain('t3', 0.5)
      expect(log.target).toBe(0.5)
      // MUTE ALL: eased to silence.
      let n = log.scheduled
      useSoundMutes.setState({ master: true })
      expect(log.scheduled).toBe(n + 1)
      expect(log.target).toBe(0)
      // The same level asked again while muted: nothing to send.
      n = log.scheduled
      for (let k = 0; k < 10; k++) setWorldGain('t3', 0.5)
      expect(log.scheduled).toBe(n)
      // Unmuted: back to the level it was asked for.
      useSoundMutes.setState({ master: false })
      expect(log.scheduled).toBe(n + 1)
      expect(log.target).toBe(0.5)
      n = log.scheduled
      setWorldGain('t3', 0.5)
      expect(log.scheduled).toBe(n)
    } finally {
      FakeContext.prototype.createGain = made
    }
  })

  it('looking up and down: up is the camera\'s own, at every tilt', () => {
    const l = audioListener()!
    const ears = (l.context as unknown as FakeContext).listener
    const c = new PerspectiveCamera()
    c.quaternion.setFromEuler(new Euler((-89 * Math.PI) / 180, 0, 0))
    moveListener(c)
    // Looking almost straight down: forward is down, up leans forward (-Z).
    expect(ears.forwardY.value).toBeCloseTo(-Math.sin((89 * Math.PI) / 180), 6)
    expect(ears.upZ.value).toBeCloseTo(-Math.sin((89 * Math.PI) / 180), 6)
    expect(ears.upY.value).toBeCloseTo(Math.cos((89 * Math.PI) / 180), 6)
  })

  it('a source placed by the scene before its voice is made starts at its place, never at the origin', async () => {
    placeWorld('t4', [7, 8, 9])
    await startWorld('t4', shortAudio)
    await flush()
    const pan = panners[panners.length - 1]
    expect([pan.positionX.value, pan.positionY.value, pan.positionZ.value]).toEqual([7, 8, 9])
  })
})
