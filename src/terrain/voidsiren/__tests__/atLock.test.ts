/**
 * atLock.test.ts: the Voidsiren raised at a chest or a door that opens to a melody: up in front of it with something else
 * in the hand too, its pads and keys the lock's; the wrong tune leaves it shut; the right one is played back with a light
 * for each note, it opens on the last, all the colours hold, and it is gone again; a tap ends the wait, never the opening.
 */

import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const heard = vi.hoisted(() => {
  const m = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = { get length() { return m.size }, clear: () => m.clear(), getItem: (k: string) => m.get(k) ?? null, key: (i: number) => [...m.keys()][i] ?? null, removeItem: (k: string) => { m.delete(k) }, setItem: (k: string, v: string) => { m.set(k, String(v)) } }
  return { tines: [] as number[], answers: [] as Array<{ midi: number; last: boolean; at: number }>, all: [] as number[][], lights: [] as Array<{ midi: number; size: number }> }
})
vi.mock('../../../lib/workers', () => ({ postProof: vi.fn(), cancelProof: vi.fn(), setProofHandler: vi.fn() }))
vi.mock('../../../lib/relay', async (orig) => ({ ...(await orig<object>()), ...(await import('../../../test/offlineRelay')).offlineRelay }))
vi.mock('../../../scene/heldStage', async (orig) => ({ ...(await orig<object>()), HeldView: () => null }))
vi.mock('../../../lib/voidsiren/loadModel', () => ({ loadVoidsiren: async () => ({}) }))
vi.mock('../../../lib/voidsiren/voice', async (orig) => ({ ...(await orig<object>()), pluckTine: (i: number) => { heard.tines.push(i) }, wakeVoice: () => {} }))
vi.mock('../../../lib/melody/voice', async (orig) => ({ ...(await orig<object>()), playNote: () => {}, playAnswer: (midi: number, last: boolean) => { heard.answers.push({ midi, last, at: performance.now() }) } }))
vi.mock('../VoidsirenLight', () => ({ default: () => null, lightOut: () => {}, lightNote: (midi: number, _a: number, _l: number, size: number) => { heard.lights.push({ midi, size }) }, lightAll: (n: Array<{ midi: number }>) => { heard.all.push(n.map((x) => x.midi)) } }))

import { mount, settled, type Host, type Mounted } from '../../../test/elementRoot'
import { escapeTop, modalUp } from '../../../hooks/useEscape'
import { noteKeyDown } from '../../../hud/melody/keyboard'
import { newMelodyLock } from '../../../lib/melody/keyClient'
import { LOWEST } from '../../../lib/voidsiren/notes'
import { useMelody, type MelodyAt } from '../../../store/useMelody'
import { useVoidsiren, voidsirenPlaying } from '../../../store/useVoidsiren'
import HeldVoidsiren from '../HeldVoidsiren'

const PLACE = new Uint8Array(32).fill(9), TUNE = [72, 84, 96, 79], GAPS = [150, 400, 120]
let at: Mounted, opened: number[], back: number, lock: MelodyAt
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
const until = async (ok: () => boolean, ms = 6000): Promise<void> => { const end = Date.now() + ms; while (!ok() && Date.now() < end) { await wait(15); await settled() } }
const find = (what: RegExp): Host | undefined => at.all().find((h) => what.test(String(h.props.className)))
const pane = (): Host | undefined => find(/^voidsiren__play\b/)
const press = async (midi: number): Promise<void> => { (at.all().find((h) => h.props['data-pad'] === midi - LOWEST)!.props.onPointerDown as (e: unknown) => void)({ preventDefault() {}, stopPropagation() {}, pointerId: 1, target: {} }); await settled() }
const marks = (): string => String(find(/^mmarks/)?.props['aria-label'])

beforeEach(async () => {
  vi.stubGlobal('document', { addEventListener() {}, removeEventListener() {}, querySelector: () => null, querySelectorAll: () => [], pointerLockElement: null, exitPointerLock() {}, hidden: false, documentElement: { setAttribute() {}, removeAttribute() {} } })
  vi.stubGlobal('getComputedStyle', (el: { querySelector?: unknown; getBoundingClientRect?: unknown }) => { el.querySelector = () => null; el.getBoundingClientRect = () => ({ left: 0, top: 0 }); return { width: '310px', height: '597px' } })
  for (const l of [heard.tines, heard.answers, heard.all, heard.lights]) l.length = 0
  opened = []; back = 0
  const made = await newMelodyLock(TUNE, PLACE)
  lock = { id: 'c', name: 'Tune', ask: { count: 4, salt: made.salt, lock: made.lock.pubkey }, mine: false, locationKey: async () => PLACE, here: () => true, rhythm: () => GAPS, open: async () => { opened.push(performance.now()) }, back: () => { back++ } }
  // Something else is in the hand.
  at = await mount(createElement(HeldVoidsiren, { shown: false, covered: false }))
  await settled()
})
afterEach(async () => { useMelody.getState().close(); await settled(); await at.unmount(); useVoidsiren.setState({ playing: false, ready: false, lock: false }); vi.unstubAllGlobals() })
const raise = async (): Promise<void> => { useMelody.getState().play(lock); await settled(3) }

describe('at a lock', () => {
  it('it is up with whatever is in the hand, one line for the lock, and put away unplayed the card is back', async () => {
    expect(pane()).toBeUndefined()
    await raise()
    expect(voidsirenPlaying()).toBe(true); expect(modalUp()).toBe(true)
    expect(String(pane()!.props.className)).toBe('voidsiren__play is-lock')
    expect(marks()).toBe('0 of 4 notes')
    expect(find(/mbar__hear/)).toBeUndefined()
    escapeTop(); await settled(3)
    expect([useMelody.getState().at, back, voidsirenPlaying(), pane()]).toEqual([null, 1, false, undefined])
  })
  it('pads and keys are the lock\'s: heard, lit as played, and a wrong tune opens nothing', async () => {
    await raise()
    for (const m of [72, 74, 76]) await press(m)
    noteKeyDown({ code: 'KeyI', key: 'i', target: null, preventDefault() {}, stopImmediatePropagation() {} } as unknown as KeyboardEvent)
    await until(() => marks() === '4 of 4 notes')
    expect(heard.tines).toEqual([0, 2, 4, 24])
    await until(() => marks() === '0 of 4 notes')
    expect([marks(), opened.length, heard.answers.length, heard.all.length]).toEqual(['0 of 4 notes', 0, 0, 0])
    expect(heard.lights.every((l) => l.size === 1)).toBe(true)
  }, 15_000)
  it('the right one: played back in its own time with a larger light for each, open on the last, held, then gone', async () => {
    await raise()
    for (const m of TUNE) await press(m)
    const plucked = heard.tines.length
    await until(() => heard.answers.length > 0)
    heard.lights.splice(0, 4)
    expect(String(pane()!.props.className)).toContain('is-won')
    // Pads play nothing meanwhile.
    await press(77)
    expect(heard.tines).toHaveLength(plucked)
    expect(opened).toEqual([])
    await until(() => opened.length > 0)
    expect(heard.answers.map((a) => [a.midi, a.last])).toEqual([[72, false], [84, false], [96, false], [79, true]])
    heard.answers.slice(1).forEach((a, i) => expect(Math.abs(a.at - heard.answers[i].at - GAPS[i])).toBeLessThan(90))
    expect(opened[0] - heard.answers[3].at).toBeLessThan(90)
    await until(() => heard.all.length > 0)
    expect(heard.all).toHaveLength(1)
    expect(heard.all[0].slice(0, 4)).toEqual([72, 84, 96, 79])
    expect(heard.lights.filter((l) => l.size > 1).map((l) => l.midi)).toEqual(TUNE)
    // Up for about three seconds more, the light going at the end of them.
    await wait(1200); await settled()
    expect(pane()).toBeDefined()
    await until(() => !!find(/terrain-held--voidsiren.* is-over/), 3000)
    expect(find(/terrain-held--voidsiren.* is-over/)).toBeDefined()
    await until(() => !pane(), 3000)
    expect([performance.now() - opened[0] > 2800, back, opened.length, voidsirenPlaying()]).toEqual([true, 0, 1, false])
  }, 20_000)
  it('a tap ends it early and it is open at once; the last taps of a quick hand do not', async () => {
    lock = { ...lock, rhythm: () => [1200, 1200, 1200] }
    await raise()
    for (const m of TUNE) await press(m)
    await until(() => String(pane()!.props.className).includes('is-won'))
    const tap = (): void => (pane()!.props.onPointerDownCapture as () => void)()
    tap(); await settled()
    expect(opened).toHaveLength(0)
    await wait(950); tap(); await settled()
    expect(opened).toHaveLength(1)
    await until(() => !pane(), 2000)
    expect([pane(), opened.length]).toEqual([undefined, 1])
  }, 15_000)
})
