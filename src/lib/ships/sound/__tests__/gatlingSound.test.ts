/**
 * gatlingSound.test.ts - the Brawler's gatling from its recordings (owner, 2026-12-28: "sound demo A is good"): FIRE
 * held plays the spin-up, then the fire loop (crossfaded in, never started again while held); let go, the spin-down
 * and the tail; a hit on a block one of three hits, never more than one every GUN_HIT_GAP_MS; and nothing under MUTE
 * ALL. The audio context is a recording fake and the files are stand-ins: nothing plays, nothing is fetched or sent.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeContext, type FakeContext, type FakeNode, type FakeParam } from './fakeAudio'

const audio = vi.hoisted(() => ({ ctx: null as unknown, bufs: {} as Record<string, unknown> }))
vi.mock('../../../audioContext', () => ({ audioContext: () => audio.ctx, wantSound: () => undefined }))
vi.mock('../../../audioWake', async (orig) => ({ ...(await orig<typeof import('../../../audioWake')>()), wakeAudio: () => undefined }))
vi.mock('../../../sfxFiles', async (orig) => ({
  ...(await orig<typeof import('../../../sfxFiles')>()),
  sfxBuffer: (n: string) => audio.bufs[n] ?? null,
  preloadSfxFiles: vi.fn(),
}))

import { canLoaded, CAN_LOADED_LEVEL } from '../ammoCanSound'
import { BLOCK_BREAK_GAP_MS, blockBreak, DRY_CLACK_AT_S, DRY_SPIN_AT_S, GUN_DRY_LOOP, GUN_HIT_GAP_MS, GUN_LEVEL, GUN_LOOP_AT, GUN_LOOP_END, GUN_LOOP_START, GUN_RELOAD_S, GUN_XFADE_S, RELOAD_DRY_SHARE, gunDry, gunHit, gunHold, gunReload, gunRound, resetGatlingSoundForTest } from '../gatlingSound'
import { DRY_SPIN_SET, GUN_FILES } from '../../../sfxFiles'
import { useSoundMutes } from '../../../../store/useSoundMutes'
import { forgetSfxSwitch } from '../../../../store/sfxSwitch'
import { setTvOn } from '../../../../store/tvOn'
import { setBroadcastForTest } from '../../../tv/broadcast'

const FILES: Record<string, number> = { 'gun-spin-up': 2, 'gun-fire-loop': 6, 'gun-spin-down': 1.5, 'gun-tail': 4.6, 'gun-hit-1': 0.62, 'gun-hit-2': 0.62, 'gun-hit-3': 0.62, 'gun-dry-spin-a': 9, 'gun-dry-clack': 0.3 }

let ac: FakeContext
const sources = (): FakeNode[] => ac.made.filter((n) => n.kind === 'source' && (n.buffer as { name?: string } | null)?.name)
const named = (name: string): FakeNode[] => sources().filter((n) => (n.buffer as { name: string }).name === name)
const startOf = (n: FakeNode): unknown[] => (n.start as ReturnType<typeof vi.fn>).mock.calls[0]
/** The level gain a source plays through (source -> level -> fade -> gate). */
const levelOf = (n: FakeNode): FakeParam => ((n.outputs as FakeNode[])[0].gain as FakeParam)

beforeEach(() => {
  ac = fakeContext()
  audio.ctx = ac
  audio.bufs = Object.fromEntries(Object.entries(FILES).map(([name, duration]) => [name, { name, duration }]))
  setBroadcastForTest(false)
  setTvOn(false)
  useSoundMutes.setState({ master: false })
  forgetSfxSwitch()
  resetGatlingSoundForTest()
})

afterEach(() => {
  resetGatlingSoundForTest()
  setBroadcastForTest(null)
  useSoundMutes.setState({ master: false })
  vi.useRealTimers()
})

describe('FIRE held and let go', () => {
  it('plays the spin-up, then the loop crossfaded in as the first round leaves; let go, the spin-down and the tail', () => {
    ac.currentTime = 10
    gunHold(true, 0)
    const [up] = named('gun-spin-up'), [loop] = named('gun-fire-loop')
    expect(startOf(up)).toEqual([10, 0])
    // The loop comes in GUN_XFADE_S before the barrels are up to speed (2 s), from its own start, looping its middle.
    expect(startOf(loop)[0]).toBeCloseTo(12 - GUN_XFADE_S, 6)
    expect(startOf(loop)[1]).toBe(GUN_LOOP_AT)
    expect(loop).toMatchObject({ loop: true, loopStart: GUN_LOOP_START, loopEnd: GUN_LOOP_END })
    // Equal power: the spin-up falls to silence as the loop rises to full.
    expect(levelOf(up).target).toBeCloseTo(0, 6)
    expect(levelOf(loop).target).toBeCloseTo(GUN_LEVEL, 6)
    expect(named('gun-spin-down')).toHaveLength(0)
    expect(named('gun-tail')).toHaveLength(0)

    ac.currentTime = 13.5
    gunHold(false, 1)
    expect(loop.stoppedAt).toBe(true)
    const [down] = named('gun-spin-down'), [tail] = named('gun-tail')
    expect(startOf(down)).toEqual([13.5, 0])
    expect(startOf(tail)).toEqual([13.5, 0])
    // 1.5 s of fire: the full tail.
    expect(levelOf(tail).target).toBeCloseTo(GUN_LEVEL, 6)
  })

  it('never starts the loop again while FIRE is held', () => {
    ac.currentTime = 10
    gunHold(true, 0)
    ac.currentTime = 12.5
    gunHold(true, 1)
    for (let i = 0; i < 40; i++) gunRound()
    ac.currentTime = 16
    gunHold(true, 1)
    expect(named('gun-fire-loop')).toHaveLength(1)
    expect(named('gun-spin-up')).toHaveLength(1)
  })

  it('let go during the spin-up: the spin-down as loud as the barrels had come, the loop never heard, no tail', () => {
    ac.currentTime = 10
    gunHold(true, 0)
    ac.currentTime = 10.5
    gunHold(false, 0.25)
    expect(named('gun-fire-loop')[0].stoppedAt).toBe(true)
    expect(levelOf(named('gun-spin-down')[0]).target).toBeCloseTo(GUN_LEVEL * 0.25, 6)
    expect(named('gun-tail')).toHaveLength(0)
  })

  it('a short burst has no tail; held again while the barrels still turn, the spin-up starts part way', () => {
    ac.currentTime = 10
    gunHold(true, 0)
    ac.currentTime = 12.2
    gunHold(false, 1)
    expect(named('gun-spin-down')).toHaveLength(1)
    expect(named('gun-tail')).toHaveLength(0)
    ac.currentTime = 12.6
    gunHold(true, 0.5)
    expect(named('gun-spin-down')[0].stoppedAt).toBe(true)
    expect(startOf(named('gun-spin-up')[1])).toEqual([12.6, 1])
    expect(startOf(named('gun-fire-loop')[1])[0]).toBeCloseTo(13.6 - GUN_XFADE_S, 6)
  })
})

describe('hits on a block', () => {
  it('one of the three, at most one every GUN_HIT_GAP_MS', () => {
    const heard = [1000, 1030, 1000 + GUN_HIT_GAP_MS - 1, 1000 + GUN_HIT_GAP_MS, 1100, 1300].map((t) => gunHit(5, t))
    expect(heard).toEqual([true, false, false, true, false, true])
    const hits = sources().filter((n) => /^gun-hit-[123]$/.test((n.buffer as { name: string }).name))
    expect(hits).toHaveLength(3)
  })

  it('quieter further away', () => {
    gunHit(0, 1000, () => 0.5)
    gunHit(60, 2000, () => 0.5)
    const [near, far] = sources()
    expect(levelOf(far).target).toBeLessThan(levelOf(near).target)
  })
})

describe('a block broken loose, and an Ammo Can loaded', () => {
  it('one of the five, never the same twice in a row, at most one every BLOCK_BREAK_GAP_MS', () => {
    audio.bufs = Object.fromEntries([1, 2, 3, 4, 5].map((i) => [`block-break-c-${i}`, { name: `block-break-c-${i}`, duration: 0.3 }]))
    const heard = [1000, 1000 + BLOCK_BREAK_GAP_MS - 1, 1000 + BLOCK_BREAK_GAP_MS].map((t) => blockBreak(1, t, () => 0.5))
    expect(heard).toEqual([true, false, true])
    expect(sources().map((n) => (n.buffer as { name: string }).name)).toEqual(['block-break-c-3', 'block-break-c-4'])
  })

  it('the load once, under the fire loop, and not again over itself', () => {
    audio.bufs = { 'ammo-loaded': { name: 'ammo-loaded', duration: 1.25 } }
    ac.currentTime = 10
    expect(canLoaded()).toBe(true)
    ac.currentTime = 11
    expect(canLoaded()).toBe(false)
    ac.currentTime = 11.3
    expect(canLoaded()).toBe(true)
    expect(named('ammo-loaded')).toHaveLength(2)
    expect(((named('ammo-loaded')[0].outputs as FakeNode[])[0].gain as FakeParam).target).toBeCloseTo(CAN_LOADED_LEVEL, 6)
  })
})

describe('the app\'s switches', () => {
  it('nothing under MUTE ALL', () => {
    useSoundMutes.setState({ master: true })
    gunHold(true, 0)
    expect(gunHit(5, 1000)).toBe(false)
    expect(sources()).toHaveLength(0)
  })

  it('muted while held: the gate closes on the loop', () => {
    vi.useFakeTimers()
    gunHold(true, 0)
    const gate = ac.made.find((n) => n.kind === 'gain' && (n.outputs as FakeNode[]).some((o) => o?.kind === 'comp'))!
    expect((gate.gain as FakeParam).target).toBe(1)
    useSoundMutes.setState({ master: true })
    vi.advanceTimersByTime(250)
    expect((gate.gain as FakeParam).target).toBe(0)
    useSoundMutes.setState({ master: false })
    vi.advanceTimersByTime(250)
    expect((gate.gain as FakeParam).target).toBe(1)
  })

  it('until the files have come, the synthesised gun plays in their place', () => {
    audio.bufs = {}
    gunHold(true, 0)
    expect(ac.made.filter((n) => n.kind === 'osc').length).toBeGreaterThan(0)
    const before = ac.made.length
    gunRound()
    expect(ac.made.length).toBeGreaterThan(before)
    gunHold(false, 1)
  })
})

describe('run dry, and an Ammo Can opened while held (owner, 2026-12-29, round 11: set A)', () => {
  it('the owner\'s pick is set A, and the files are its', () => {
    expect(DRY_SPIN_SET).toBe('a')
    expect(GUN_FILES.drySpin).toEqual(['gun-dry-spin-a'])
    expect(GUN_FILES.dryClack).toEqual(['gun-dry-clack'])
  })

  it('held with no rounds: the spin-up goes into the dry spin, the clack where the first round would leave; no tail on release', () => {
    ac.currentTime = 10
    gunHold(true, 0, true)
    expect(named('gun-fire-loop')).toHaveLength(0)
    const [dry] = named('gun-dry-spin-a'), [clack] = named('gun-dry-clack')
    expect(dry).toMatchObject({ loop: true, loopStart: GUN_DRY_LOOP[0], loopEnd: GUN_DRY_LOOP[1] })
    expect(startOf(clack)[0]).toBeCloseTo(12, 6)
    ac.currentTime = 15
    gunHold(false, 1)
    expect(dry.stoppedAt).toBe(true)
    expect(named('gun-spin-down')).toHaveLength(1)
    expect(named('gun-tail')).toHaveLength(0)
  })

  it('running dry while held: the loop out, its tail, the clack, then the dry spin; rounds back, the loop again; no second tail on release', () => {
    ac.currentTime = 10
    gunHold(true, 1)
    const [loop] = named('gun-fire-loop')
    ac.currentTime = 12
    gunDry(true, () => 0.5)
    expect(loop.stoppedAt).toBe(true)
    expect(named('gun-tail')).toHaveLength(1)
    expect(startOf(named('gun-dry-clack')[0])[0]).toBeCloseTo(12 + DRY_CLACK_AT_S, 6)
    const [dry] = named('gun-dry-spin-a')
    expect(startOf(dry)[0]).toBeCloseTo(12 + DRY_SPIN_AT_S, 6)
    // Called again while dry: nothing more.
    gunDry(true)
    expect(named('gun-dry-spin-a')).toHaveLength(1)
    ac.currentTime = 13
    gunDry(false)
    expect(dry.stoppedAt).toBe(true)
    expect(named('gun-fire-loop')).toHaveLength(2)
    // Dry again a moment later: too short a burst for a tail; and letting go after it, none either.
    ac.currentTime = 13.05
    gunDry(true)
    ac.currentTime = 14
    gunHold(false, 1)
    expect(named('gun-tail')).toHaveLength(1)
  })

  it('a can opened while held: the loop cut (no ducking), the clack, the dry spin low for GUN_RELOAD_S, then the loop back', () => {
    ac.currentTime = 10
    gunHold(true, 1)
    const [loop] = named('gun-fire-loop')
    ac.currentTime = 11
    expect(gunReload(() => 0.5)).toBe(true)
    expect(GUN_RELOAD_S).toBe(1)
    // Cut: stopped, not held on under the reload.
    expect(loop.stoppedAt).toBe(true)
    expect(named('gun-dry-clack')).toHaveLength(1)
    const [dry] = named('gun-dry-spin-a')
    expect(startOf(dry)[0]).toBeCloseTo(11 + DRY_SPIN_AT_S, 6)
    expect(levelOf(dry).target).toBeCloseTo(GUN_LEVEL * RELOAD_DRY_SHARE, 6)
    expect(dry.stoppedAt).toBe(true)
    const back = named('gun-fire-loop')[1]
    expect(startOf(back)[0]).toBeCloseTo(12, 6)
    expect(levelOf(back).target).toBeCloseTo(GUN_LEVEL, 6)
    // No second reload over the first; and none at all without a hold.
    expect(gunReload()).toBe(false)
    ac.currentTime = 11.5
    gunHold(false, 1)
    // Let go in the break: no tail.
    expect(named('gun-tail')).toHaveLength(0)
    expect(gunReload()).toBe(false)
  })
})
