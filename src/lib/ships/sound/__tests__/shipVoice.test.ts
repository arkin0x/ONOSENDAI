/**
 * shipVoice.test.ts: a ship's voice is one small fixed graph (lib/ships/sound/shipVoice.ts): it follows the flight
 * without making nodes, lights the afterburner once a burn, and leaves nothing running when stopped. The context is
 * a recording fake; how it sounds is measured in the lab (ships/lab), not here.
 */
import { describe, expect, it } from 'vitest'
import { FIRST_SHIP_VOICE } from '../firstShipVoice'
import { buildShipVoice, type VoiceInput } from '../shipVoice'
import { fakeContext } from './fakeAudio'

const rest: VoiceInput = { speed: 0, asked: 0, burn: 0, turn: 0, strain: 0, strafe: 0, lift: 0 }
const build = () => { const ac = fakeContext(); const v = buildShipVoice(ac as unknown as BaseAudioContext, FIRST_SHIP_VOICE, ac.destination as AudioNode); return { ac, v } }
const param = (n: unknown, k: string): { target: number } => (n as Record<string, { target: number }>)[k]

describe('the engine\'s noise', () => {
  const noises = (ac: ReturnType<typeof fakeContext>, from = 0) => ac.made.slice(from).filter((n) => n.kind === 'source' && n.loop === true).map((n) => n.buffer as { getChannelData: () => Float32Array })
  it('is made once a context and kept: a voice built again plays the very same buffers, and no new one is made', () => {
    const ac = fakeContext()
    let buffers = 0
    const make = ac.createBuffer
    ac.createBuffer = (c: number, n: number) => { buffers++; return make(c, n) }
    buildShipVoice(ac as unknown as BaseAudioContext, FIRST_SHIP_VOICE, ac.destination as AudioNode)
    const first = noises(ac), madeFirst = buffers, nodes = ac.made.length
    buildShipVoice(ac as unknown as BaseAudioContext, FIRST_SHIP_VOICE, ac.destination as AudioNode)
    const second = noises(ac, nodes)
    expect(first.length).toBeGreaterThanOrEqual(2)
    expect(second.length).toBe(first.length)
    second.forEach((b, i) => expect(b).toBe(first[i]))
    // Whatever else a voice makes buffers for, the two noises are not made again.
    expect(buffers - madeFirst).toBe(madeFirst - 2)
  })
  it('is sample for sample what a context that never kept any gets', () => {
    const a = fakeContext(), b = fakeContext()
    buildShipVoice(a as unknown as BaseAudioContext, FIRST_SHIP_VOICE, a.destination as AudioNode)
    buildShipVoice(a as unknown as BaseAudioContext, FIRST_SHIP_VOICE, a.destination as AudioNode)
    buildShipVoice(b as unknown as BaseAudioContext, FIRST_SHIP_VOICE, b.destination as AudioNode)
    const kept = noises(a), fresh = noises(b)
    fresh.forEach((f, i) => {
      const x = f.getChannelData(), y = kept[kept.length - fresh.length + i].getChannelData()
      expect(x.length).toBe(y.length)
      let differ = 0, loud = 0
      for (let k = 0; k < x.length; k++) { if (x[k] !== y[k]) differ++; if (Math.abs(x[k]) > 0.01) loud++ }
      expect(differ).toBe(0)
      expect(loud).toBeGreaterThan(x.length / 4)
    })
  })
})

describe('a ship voice', () => {
  it('is a fixed graph of about fifty nodes, silent until someone gets in', () => {
    const { ac, v } = build()
    expect(v.nodeCount()).toBeLessThanOrEqual(60)
    expect(v.nodeCount()).toBe(ac.made.length)
    expect(ac.made.some((n) => n.started)).toBe(false)
    v.enter()
    expect(ac.made.filter((n) => n.kind === 'osc' && n.started).length).toBeGreaterThanOrEqual(8)
  })
  it('follows the flight without making a node', () => {
    const { ac, v } = build()
    v.enter()
    const before = ac.made.length
    for (let i = 0; i < 200; i++) v.input({ ...rest, speed: i / 400, asked: 0.5, strafe: Math.sin(i), lift: Math.cos(i), turn: Math.sin(i / 3), strain: 0.5 })
    expect(ac.made.length).toBe(before)
  })
  it('answers a speed asked for before the ship has moved', () => {
    const { ac, v } = build()
    v.enter(); v.input(rest)
    const tone = ac.made.filter((n) => n.kind === 'filter' && n.type === 'lowpass')
    // The engine's lowpass is the one most closed at rest.
    const engine = tone.reduce((a, b) => (param(a, 'frequency').target <= param(b, 'frequency').target ? a : b))
    const closed = param(engine, 'frequency').target
    v.input({ ...rest, asked: 0.2 })
    expect(param(engine, 'frequency').target).toBeGreaterThan(closed * 2)
  })
  it('rises with speed', () => {
    const { ac, v } = build()
    v.enter(); v.input(rest)
    const oscs = ac.made.filter((n) => n.kind === 'osc')
    const slow = oscs.map((n) => param(n, 'frequency').target)
    v.input({ ...rest, speed: 1, asked: 1 })
    const fast = oscs.map((n) => param(n, 'frequency').target)
    expect(fast.filter((f, i) => f > slow[i]).length).toBeGreaterThanOrEqual(7)
  })
  it('lights the afterburner once a burn and lets it go once', () => {
    const { ac, v } = build()
    const graph = v.nodeCount()
    v.enter(); v.input(rest)
    const fixed = ac.made.length
    v.input({ ...rest, burn: 1, asked: 1 })
    const lit = ac.made.length
    expect(lit).toBeGreaterThan(fixed)
    v.input({ ...rest, burn: 1, asked: 1 }); v.input({ ...rest, burn: 0.9, asked: 1 })
    expect(ac.made.length).toBe(lit)
    v.input(rest)
    expect(ac.made.length).toBeGreaterThan(lit)
    const released = ac.made.length
    v.input(rest)
    expect(ac.made.length).toBe(released)
    // A sound of a moment lets its nodes go when it ends.
    for (const n of ac.made) n.onended?.()
    expect(v.nodeCount()).toBe(graph)
  })
  it('takes any number it is given', () => {
    const { ac, v } = build()
    v.enter()
    v.input({ speed: NaN, asked: Infinity, burn: -4, turn: 9, strain: NaN, strafe: -9, lift: NaN })
    for (const n of ac.made) for (const k of ['gain', 'frequency', 'pan', 'detune']) { const p = (n as Record<string, { target?: number }>)[k]; if (p && typeof p.target === 'number') expect(Number.isFinite(p.target)).toBe(true) }
  })
  it('leaves nothing running when stopped', () => {
    const { ac, v } = build()
    v.enter(); v.input({ ...rest, speed: 0.5, asked: 0.5 })
    const fixed = ac.made.filter((n) => n.started && n.onended === null)
    for (const n of ac.made) n.onended?.()
    v.stop()
    expect(v.stopped).toBe(true)
    for (const n of fixed) expect(n.stoppedAt).toBe(true)
    expect(v.nodeCount()).toBe(0)
    const count = ac.made.length
    v.input({ ...rest, burn: 1 }); v.enter()
    expect(ac.made.length).toBe(count)
  })
})

describe("a ship's own flavour (owner, 2026-12-22: a unique engine noise for every ship)", () => {
  const make = (def: Parameters<typeof buildShipVoice>[1]) => { const ac = fakeContext(); const v = buildShipVoice(ac as unknown as BaseAudioContext, def, ac.destination as AudioNode); return { ac, v } }
  it("leaves the first ship's voice as it was: no flavour, the same graph node for node", async () => {
    expect(FIRST_SHIP_VOICE.flavor).toBeUndefined()
    const a = make(FIRST_SHIP_VOICE), b = make({ ...FIRST_SHIP_VOICE, flavor: {} })
    expect(b.ac.made.map((n) => n.kind)).toEqual(a.ac.made.map((n) => n.kind))
    expect(b.v.nodeCount()).toBe(a.v.nodeCount())
  })
  it('the Sailfin is another definition on the same graph, a few nodes more, and not a pitched-up Skiff', async () => {
    const { SAILFIN_VOICE } = await import('../sailfinVoice')
    const skiff = make(FIRST_SHIP_VOICE), sail = make(SAILFIN_VOICE)
    // A few more: its own flavour, and the four of the falter a ship that runs out has (two beats, their mix, their depth).
    expect(sail.v.nodeCount()).toBeGreaterThan(skiff.v.nodeCount())
    expect(sail.v.nodeCount()).toBeLessThanOrEqual(skiff.v.nodeCount() + 14)
    expect(sail.v.nodeCount()).toBeLessThanOrEqual(66)
    // Its notes are not the Skiff's times one number: the core's interval, the ring and the rails all differ in kind.
    expect(SAILFIN_VOICE.coreInterval).not.toBe(FIRST_SHIP_VOICE.coreInterval)
    expect(SAILFIN_VOICE.railHz / SAILFIN_VOICE.coreHz).not.toBeCloseTo(FIRST_SHIP_VOICE.railHz / FIRST_SHIP_VOICE.coreHz, 1)
    expect(SAILFIN_VOICE.flavor?.engineWave).not.toBe('sawtooth')
    expect(SAILFIN_VOICE.flavor?.ignite).toBe('snap')
    // It follows the flight without making a node, and takes any number.
    sail.v.enter()
    const before = sail.ac.made.length
    for (let i = 0; i < 200; i++) sail.v.input({ ...rest, speed: i / 400, asked: 0.5, strafe: Math.sin(i), lift: Math.cos(i), turn: Math.sin(i / 3), strain: 0.5 })
    sail.v.input({ speed: NaN, asked: Infinity, burn: -4, turn: NaN, strain: 9, strafe: NaN, lift: -Infinity })
    expect(sail.ac.made.length).toBe(before)
    // The burn catches once and lets go once, with sounds of its own, and they let their nodes go.
    const graph = sail.v.nodeCount()
    sail.v.input({ ...rest, burn: 1, asked: 1 })
    const lit = sail.ac.made.length
    expect(lit).toBeGreaterThan(before)
    sail.v.input({ ...rest, burn: 1, asked: 1 })
    expect(sail.ac.made.length).toBe(lit)
    sail.v.input(rest)
    expect(sail.ac.made.length).toBeGreaterThan(lit)
    // Only what the burn made: the voice's own nodes run on.
    for (const n of sail.ac.made.slice(before)) n.onended?.()
    expect(sail.v.nodeCount()).toBe(graph)
    sail.v.stop()
    expect(sail.v.nodeCount()).toBe(0)
  })

  it('stop lets go of everything at once, the sounds of getting in still going too: twenty times in and out leaves nothing, for both ships', async () => {
    const { SAILFIN_VOICE } = await import('../sailfinVoice')
    for (const def of [FIRST_SHIP_VOICE, SAILFIN_VOICE]) {
      const ac = fakeContext()
      const left = (): number => ac.made.filter((n) => !n.disconnected).length
      const sounding = (): number => ac.made.filter((n) => n.started && !n.stoppedAt).length
      for (let round = 0; round < 20; round++) {
        const v = buildShipVoice(ac as unknown as BaseAudioContext, def, ac.destination as AudioNode)
        const built = v.nodeCount()
        v.enter()
        // The sounds of getting in are a few nodes more, and none of them has ended: nothing here ever ends by itself.
        expect(v.nodeCount()).toBeGreaterThan(built)
        v.input({ ...rest, burn: 1, asked: 1 })
        v.input({ ...rest, starve: round % 2 })
        if (round % 3 === 0) v.exit()
        v.stop()
        expect(v.nodeCount()).toBe(0)
        expect(v.stopped).toBe(true)
        // Stopped twice is stopped once.
        v.stop()
        expect(v.nodeCount()).toBe(0)
      }
      expect(left()).toBe(0)
      expect(sounding()).toBe(0)
    }
  })
})
