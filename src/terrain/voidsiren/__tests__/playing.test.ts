/**
 * playing.test.ts: the Voidsiren as it is played: each pad and key is the tine of the very note it names, in the
 * Voidsiren's own voice and never the melody locks'; nobody walks, no slot is chosen and nothing else hears a key while
 * it is open; E, Esc and the ✕ close it.
 */

import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const heard = vi.hoisted(() => {
  const m = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = { get length() { return m.size }, clear: () => m.clear(), getItem: (k: string) => m.get(k) ?? null, key: (i: number) => [...m.keys()][i] ?? null, removeItem: (k: string) => { m.delete(k) }, setItem: (k: string, v: string) => { m.set(k, String(v)) } }
  return { tines: [] as number[], locks: [] as number[] }
})
vi.mock('../../../lib/workers', () => ({ postProof: vi.fn(), cancelProof: vi.fn(), setProofHandler: vi.fn() }))
vi.mock('../../../lib/relay', async (orig) => ({ ...(await orig<object>()), ...(await import('../../../test/offlineRelay')).offlineRelay }))
vi.mock('../../../scene/heldStage', async (orig) => ({ ...(await orig<object>()), HeldView: () => null }))
vi.mock('../../../lib/voidsiren/loadModel', () => ({ loadVoidsiren: async () => ({}) }))
vi.mock('../../../lib/voidsiren/voice', async (orig) => ({ ...(await orig<object>()), pluckTine: (i: number) => { heard.tines.push(i) }, wakeVoice: () => {} }))
vi.mock('../../../lib/melody/voice', async (orig) => ({ ...(await orig<object>()), playNote: (m: number) => { heard.locks.push(m) } }))

import { mount, settled, type Host, type Mounted } from '../../../test/elementRoot'
import { escapeTop, modalUp } from '../../../hooks/useEscape'
import { noteKeyDown, noteKeyUp } from '../../../hud/melody/keyboard'
import { PADS, noteName, padNote } from '../../../lib/melody/keys'
import { HANG, TINES, isSharp } from '../../../lib/voidsiren/model'
import { hz } from '../../../lib/voidsiren/voidVoice'
import { useCyberspace } from '../../../store/useCyberspace'
import { raiseVoidsiren, useVoidsiren, voidsirenPlaying } from '../../../store/useVoidsiren'
import { walkInputOpen } from '../../../store/walkInput'
import { tineLines } from '../../../lib/voidsiren/pose'
import HeldVoidsiren, { tineOf } from '../HeldVoidsiren'

let at: Mounted
let dialog = false
const key = (code: string, repeat = false): { taken: boolean } => {
  const e = { code, key: code, target: null, repeat, ctrlKey: false, metaKey: false, altKey: false, taken: false, preventDefault() {}, stopImmediatePropagation() { e.taken = true } }
  noteKeyDown(e as unknown as KeyboardEvent)
  return e
}
const lift = (code: string): void => noteKeyUp({ code, preventDefault() {}, stopImmediatePropagation() {} } as unknown as KeyboardEvent)
const pads = (): Host[] => at.all().filter((h) => /\bmpad\b/.test(String(h.props.className)))
const press = async (h: Host): Promise<void> => {
  ;(h.props.onPointerDown as (e: unknown) => void)({ preventDefault() {}, stopPropagation() {}, pointerId: 1, target: {}, currentTarget: {} })
  ;(h.props.onPointerUp as ((e: unknown) => void) | undefined)?.({})
  await settled(2)
}

beforeEach(async () => {
  dialog = false
  vi.stubGlobal('document', { addEventListener() {}, removeEventListener() {}, querySelector: () => (dialog ? {} : null), pointerLockElement: null, exitPointerLock() {}, hidden: false, documentElement: { setAttribute() {}, removeAttribute() {} } })
  vi.stubGlobal('getComputedStyle', (el: { querySelector?: unknown; getBoundingClientRect?: unknown }) => { el.querySelector = () => null; el.getBoundingClientRect = () => ({ left: 40, top: 12 }); return { width: '310px', height: '597px' } })
  at = await mount(createElement(HeldVoidsiren, { shown: true, covered: false }))
  await settled()
  heard.tines.length = 0
  heard.locks.length = 0
  raiseVoidsiren(true)
  await settled()
})
afterEach(async () => { await at.unmount(); useVoidsiren.setState({ playing: false, ready: false }); useCyberspace.setState({ walking: false }); vi.unstubAllGlobals() })

describe('the pads and the tines', () => {
  it('nineteen notes, nineteen tines: each sounds the note its pad names, a sharp on a sharp\'s tine', () => {
    const notes = PADS.flatMap((p) => [padNote(p, false), padNote(p, true)]).filter((m): m is number => m !== null)
    const all = [...new Set(notes)].sort((a, b) => a - b)
    expect(all.map(tineOf)).toEqual(Array.from({ length: TINES }, (_, i) => i))
    for (const midi of all) {
      expect(hz(tineOf(midi)), noteName(midi)).toBeCloseTo(440 * 2 ** ((midi - 69) / 12), 9)
      expect(isSharp(tineOf(midi)), noteName(midi)).toBe(noteName(midi).includes('♯'))
    }
  })
  it('touched one by one, plain and sharp: its own tine every time, never the locks\' voice', async () => {
    const twelve = pads().filter((h) => h.props['data-pad'] !== undefined), sharp = pads().find((h) => h.props['aria-label'] === 'Sharp')!
    expect(twelve).toHaveLength(12)
    for (const [i, p] of PADS.entries()) {
      await press(twelve[i])
      expect(heard.tines.at(-1)).toBe(p.midi - 71)
      if (padNote(p, true) === null) continue
      await press(sharp)
      await press(pads().filter((h) => h.props['data-pad'] !== undefined)[i])
      expect(heard.tines.at(-1)).toBe(p.midi - 70)
    }
    expect(heard.tines).toHaveLength(23)
    expect(heard.locks).toEqual([])
  })
  it('the keys ` 1 to 9 0 - and Shift play the same, and go no further', () => {
    for (const p of PADS) { expect(key(p.code).taken).toBe(true); lift(p.code) }
    expect(heard.tines).toEqual(PADS.map((p) => p.midi - 71))
    key('ShiftLeft'); key('Digit1'); lift('Digit1'); lift('ShiftLeft')
    expect(heard.tines.at(-1)).toBe(2)
    expect(heard.locks).toEqual([])
  })
})

describe('its own tines, strummed', () => {
  const lines = tineLines({ width: 310, height: 597, heldFoot: 0, sizeFoot: 0 }), y = (lines[0].y0 + lines[0].y1) / 2 + 12
  const pane = (): Host => at.all().find((h) => /^voidsiren__play\b/.test(String(h.props.className)))!
  const say = (what: 'Down' | 'Move' | 'Up', id: number, x: number, places: number[] = [], button = 0): void => {
    const el = { setPointerCapture() {} }, nativeEvent = { clientX: x, clientY: y, getCoalescedEvents: () => places.map((p) => ({ clientX: p, clientY: y })) }
    ;(pane().props[`onPointer${what}`] as (e: unknown) => void)({ stopPropagation() {}, target: el, currentTarget: el, pointerId: id, pointerType: what === 'Move' && button ? 'mouse' : 'touch', buttons: 0, button, clientX: x, clientY: y, timeStamp: 0, nativeEvent })
  }
  const ALL = [...HANG]
  it('one swipe told of in a single jump, and back in a few places: all nineteen each way, and their pads light', async () => {
    say('Down', 7, 45)
    say('Move', 7, 345)
    expect(heard.tines).toEqual(ALL)
    say('Move', 7, 45, [300, 210, 120, 45])
    expect(heard.tines).toEqual([...ALL, ...[...ALL].reverse()])
    say('Up', 7, 45)
    say('Move', 7, 345)
    expect(heard.tines).toHaveLength(38)
    await settled(2)
    expect(at.all().filter((h) => h.props.className === 'mpad__light')).toHaveLength(12)
    expect(heard.locks).toEqual([])
  })
  it('a mouse only passing over plays nothing, nor does its other button', () => {
    say('Move', 1, 45); say('Move', 1, 345)
    say('Down', 1, 45, [], 2); say('Move', 1, 345)
    expect(heard.tines).toEqual([])
  })
  it('a mouse let go in another window strums no more', () => {
    say('Down', 1, 45)
    say('Move', 1, 345, [], 1)
    say('Move', 1, 45)
    expect(heard.tines).toEqual([])
  })
  it('a chord on the pads while the other hand strums', async () => {
    say('Down', 3, 45)
    say('Move', 3, 190)
    const some = heard.tines.length
    expect(some).toBeGreaterThan(3)
    await press(pads().filter((h) => h.props['data-pad'] !== undefined)[2])
    expect(heard.tines[some]).toBe(3)
    say('Move', 3, 345)
    expect(heard.tines.filter((_, i) => i !== some)).toEqual(ALL)
  })
})

describe('close up, for the thumbs', () => {
  const nearer = (): Host => at.all().find((h) => /voidsiren__nearer/.test(String(h.props.className)))!
  const near = (): boolean => at.all().some((h) => /voidsiren__play is-near/.test(String(h.props.className)))
  it('its button brings it close and back; it opens over the pads each time; the keys play in both', async () => {
    expect(near()).toBe(false)
    ;(nearer().props.onClick as () => void)(); await settled()
    expect(near()).toBe(true)
    key('Digit1'); lift('Digit1')
    expect(heard.tines).toEqual([1])
    ;(nearer().props.onClick as () => void)(); await settled()
    expect(near()).toBe(false)
    ;(nearer().props.onClick as () => void)(); await settled()
    raiseVoidsiren(false); await settled(); raiseVoidsiren(true); await settled()
    expect(near()).toBe(false)
  })
})

describe('while it is open', () => {
  it('nobody walks and no other key is heard; closed, both are back', async () => {
    useCyberspace.setState({ walking: true })
    expect(modalUp()).toBe(true)
    expect(walkInputOpen()).toBe(false)
    for (const code of ['KeyW', 'KeyA', 'Space', 'KeyM', 'KeyV', 'Enter', 'KeyF', 'ArrowUp']) expect(key(code).taken, code).toBe(true)
    expect(heard.tines).toEqual([])
    raiseVoidsiren(false)
    await settled()
    expect(walkInputOpen()).toBe(true)
    for (const code of ['KeyW', 'Digit1', 'KeyE']) expect(key(code).taken, code).toBe(false)
  })
  it('a dialog over it keeps its keys', () => {
    dialog = true
    for (const code of ['Enter', 'Tab', 'KeyE']) expect(key(code).taken, code).toBe(false)
    expect(voidsirenPlaying()).toBe(true)
  })
  it('E closes it, not the E still held from opening it; Esc and the ✕ close it too', async () => {
    key('KeyE', true)
    expect(voidsirenPlaying()).toBe(true)
    key('KeyE')
    expect(voidsirenPlaying()).toBe(false)
    raiseVoidsiren(true); await settled()
    expect(key('Escape').taken).toBe(false)
    escapeTop()
    expect(voidsirenPlaying()).toBe(false)
    raiseVoidsiren(true); await settled()
    ;(at.all().find((h) => /voidsiren__close/.test(String(h.props.className)))!.props.onClick as () => void)()
    expect(voidsirenPlaying()).toBe(false)
    await settled()
    expect(pads()).toHaveLength(0)
  })
})
