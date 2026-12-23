/**
 * playing.test.ts: the Voidsiren as it is played: each pad and key is the tine of the very note it names, in the
 * Voidsiren's own voice and never the melody locks'; nobody walks, no slot is chosen and nothing else hears a key while
 * it is open; Esc and the ✕ close it.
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
import { noteKeyDown } from '../../../hud/melody/keyboard'
import { HANG, KEYS, TINES, isSharp } from '../../../lib/voidsiren/notes'
import { useCyberspace } from '../../../store/useCyberspace'
import { raiseVoidsiren, useVoidsiren, voidsirenPlaying } from '../../../store/useVoidsiren'
import { walkInputOpen } from '../../../store/walkInput'
import { tineLines } from '../../../lib/voidsiren/pose'
import HeldVoidsiren from '../HeldVoidsiren'

let at: Mounted
let dialog = false
const key = (code: string, repeat = false): { taken: boolean } => {
  const e = { code, key: code, target: null, repeat, ctrlKey: false, metaKey: false, altKey: false, taken: false, preventDefault() {}, stopImmediatePropagation() { e.taken = true } }
  noteKeyDown(e as unknown as KeyboardEvent)
  return e
}
const pads = (): Host[] => at.all().filter((h) => /\bmpad\b/.test(String(h.props.className)))
const press = async (h: Host): Promise<void> => {
  ;(h.props.onPointerDown as (e: unknown) => void)({ preventDefault() {}, stopPropagation() {}, pointerId: 1, target: {}, currentTarget: {} })
  ;(h.props.onPointerUp as ((e: unknown) => void) | undefined)?.({})
  await settled(2)
}

beforeEach(async () => {
  dialog = false
  vi.stubGlobal('document', { addEventListener() {}, removeEventListener() {}, querySelector: () => (dialog ? {} : null), pointerLockElement: null, exitPointerLock() {}, hidden: false, documentElement: { setAttribute() {}, removeAttribute() {} } })
  vi.stubGlobal('getComputedStyle', (el: { mark?: string; querySelector?: unknown; getBoundingClientRect?: unknown }) => { if (el.mark) return /near/.test(el.mark) ? { left: '0px', bottom: '40px', width: '280px', height: '0px' } : { left: '0px', bottom: '0px', width: '310px', height: '597px' }; el.querySelector = (s: string) => (/mark/.test(s) ? { mark: s } : null); el.getBoundingClientRect = () => ({ left: 40, top: 12 }); return { width: '310px', height: '597px' } })
  at = await mount(createElement(HeldVoidsiren, { shown: true, covered: false }))
  await settled()
  heard.tines.length = 0
  heard.locks.length = 0
  raiseVoidsiren(true)
  await settled()
})
afterEach(async () => { await at.unmount(); useVoidsiren.setState({ playing: false, ready: false }); useCyberspace.setState({ walking: false }); vi.unstubAllGlobals() })

const ALL_NOTES = Array.from({ length: TINES }, (_, i) => i)
const padOf = (note: number): Host => pads().find((h) => h.props['data-pad'] === note)!

describe('the pads and the tines', () => {
  it('two octaves as a piano has them, the C between them on both, no pad for a sharp of its own', () => {
    expect(pads().map((h) => h.props['data-pad'])).toEqual([...ALL_NOTES.slice(0, 13), ...ALL_NOTES.slice(12)])
    expect(padOf(1).props['aria-label']).toBe('C♯5'); expect(padOf(24).props['aria-label']).toBe('C7')
    expect(pads().filter((h) => /vpad--sharp/.test(String(h.props.className)))).toHaveLength(10)
  })
  it('every sharp stands in the gap between its two naturals, in two rows and in one; no two pads share a place', () => {
    for (const how of ['--two', '--one']) {
      const at = pads().map((h) => ({ note: h.props['data-pad'] as number, again: /again/.test(String(h.props.className)), at: String((h.props.style as Record<string, string>)[how]).split(' / ').map(Number) })).filter((p) => how === '--two' || !p.again)
      expect(new Set(at.map((p) => p.at.join())).size).toBe(at.length)
      for (const [k, p] of at.entries()) if (isSharp(p.note)) {
        const left = at.slice(0, k).reverse().find((q) => q.note === p.note - 1)!, right = at.slice(k).find((q) => q.note === p.note + 1)!
        expect(p.at[1]).toBe(left.at[1] + 1); expect(right.at[1]).toBe(left.at[1] + 2); expect(p.at[0]).toBe(left.at[0] - 1)
      }
      expect(Math.max(...at.map((p) => p.at[3]))).toBe(how === '--two' ? 17 : 31)
    }
  })
  it('touched one by one: its own tine every time, never the locks\' voice', async () => {
    for (const p of pads()) await press(p)
    expect(heard.tines).toEqual([...ALL_NOTES.slice(0, 13), ...ALL_NOTES.slice(12)])
    expect(heard.locks).toEqual([])
  })
  it('the keys play their notes, once however long they are held, and go no further', async () => {
    for (const code of Object.keys(KEYS)) { expect(key(code).taken).toBe(true); expect(key(code, true).taken).toBe(true) }
    expect(heard.tines).toEqual(Object.values(KEYS))
    await settled(2)
    expect(at.all().filter((h) => h.props.className === 'mpad__light')).toHaveLength(26)
  })
})

describe('its own tines, strummed', () => {
  const lines = tineLines({ width: 310, height: 597, hand: { x: 0, y: 0, long: 100 }, room: { x: 0, y: 0, w: 310, h: 597 }, near: { w: 280, foot: 40 } }, { open: 1, near: 0, sway: 0 }), y = (lines[0].y0 + lines[0].y1) / 2 + 12
  const pane = (): Host => at.all().find((h) => /^voidsiren__play\b/.test(String(h.props.className)))!
  const say = (what: 'Down' | 'Move' | 'Up', id: number, x: number, places: number[] = [], button = 0): void => {
    const el = { setPointerCapture() {} }, nativeEvent = { clientX: x, clientY: y, getCoalescedEvents: () => places.map((p) => ({ clientX: p, clientY: y })) }
    ;(pane().props[`onPointer${what}`] as (e: unknown) => void)({ stopPropagation() {}, target: el, currentTarget: el, pointerId: id, pointerType: what === 'Move' && button ? 'mouse' : 'touch', buttons: 0, button, clientX: x, clientY: y, timeStamp: 0, nativeEvent })
  }
  const ALL = [...HANG]
  it('one swipe told of in a single jump, and back in a few places: every one each way, and their pads light', async () => {
    say('Down', 7, 45)
    say('Move', 7, 345)
    expect(heard.tines).toEqual(ALL)
    say('Move', 7, 45, [300, 210, 120, 45])
    expect(heard.tines).toEqual([...ALL, ...[...ALL].reverse()])
    say('Up', 7, 45)
    say('Move', 7, 345)
    expect(heard.tines).toHaveLength(50)
    await settled(2)
    expect(at.all().filter((h) => h.props.className === 'mpad__light')).toHaveLength(26)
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
    await press(padOf(3))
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
    key('KeyX')
    expect(heard.tines).toEqual([2])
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
    for (const code of ['KeyA', 'Space', 'KeyP', 'Digit1', 'ShiftLeft', 'Enter', 'KeyF', 'ArrowUp']) expect(key(code).taken, code).toBe(true)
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
  it('the key still held from opening it plays nothing, E is a note like any other; Esc and the ✕ close it', async () => {
    key('KeyE', true); key('Digit3', true)
    expect(heard.tines).toEqual([])
    key('KeyE')
    expect(heard.tines).toEqual([16])
    expect(voidsirenPlaying()).toBe(true)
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
