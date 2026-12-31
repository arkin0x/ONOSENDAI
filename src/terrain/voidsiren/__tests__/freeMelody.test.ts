/**
 * freeMelody.test.ts: the Voidsiren played for itself shows the notes so far as a lock's marks, left to right over the
 * pads; once there is one, a ✕ clears them and SAVE keeps them as a melody in the bag (owner, 2026-12-25). At a melody
 * lock there is no such line. Nothing here reaches a network.
 */

import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  const m = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = { get length() { return m.size }, clear: () => m.clear(), getItem: (k: string) => m.get(k) ?? null, key: (i: number) => [...m.keys()][i] ?? null, removeItem: (k: string) => { m.delete(k) }, setItem: (k: string, v: string) => { m.set(k, String(v)) } }
})
vi.mock('../../../lib/workers', () => ({ postProof: vi.fn(), cancelProof: vi.fn(), setProofHandler: vi.fn() }))
vi.mock('../../../lib/relay', async (orig) => ({ ...(await orig<object>()), ...(await import('../../../test/offlineRelay')).offlineRelay }))
vi.mock('../../../scene/heldStage', async (orig) => ({ ...(await orig<object>()), HeldView: () => null }))
vi.mock('../../../lib/voidsiren/loadModel', () => ({ loadVoidsiren: async () => ({}) }))
vi.mock('../../../lib/voidsiren/voice', async (orig) => ({ ...(await orig<object>()), pluckTine: () => {}, wakeVoice: () => {} }))
vi.mock('../../../lib/melody/voice', async (orig) => ({ ...(await orig<object>()), playNote: () => {} }))

import { mount, settled, type Host, type Mounted } from '../../../test/elementRoot'
import { noteKeyDown } from '../../../hud/melody/keyboard'
import { SAVED_MS } from '../../../hud/melody/FreeMelodyLine'
import { MAX_SAVED_MELODIES, MAX_SAVED_NOTES } from '../../../lib/melody/savedMelodies'
import { raiseVoidsiren, useVoidsiren } from '../../../store/useVoidsiren'
import { useCyberspace } from '../../../store/useCyberspace'
import { resetSavedMelodies, saveMelody, setMelodyTitle, setSavedMelodiesDeps, useSavedMelodies } from '../../../store/savedMelodies'
import HeldVoidsiren from '../HeldVoidsiren'

let at: Mounted
const cls = (h: Host): string => String(h.props.className ?? '')
const key = (code: string): void => {
  const e = { code, key: code, target: null, repeat: false, ctrlKey: false, metaKey: false, altKey: false, preventDefault() {}, stopImmediatePropagation() {} }
  noteKeyDown(e as unknown as KeyboardEvent)
}
const line = (): Host | undefined => at.all().find((h) => /\bvoidsiren__free\b/.test(cls(h)))
const lit = (): number => at.all().filter((h) => /\bmmark\b/.test(cls(h)) && /\bis-on\b/.test(cls(h))).length
const button = (name: string): Host | undefined => at.all().find((h) => h.type === 'button' && h.props['aria-label'] === name)
const press = async (h: Host): Promise<void> => { ;(h.props.onClick as (e: unknown) => void)({ currentTarget: { blur() {} } }); await settled(2) }
const pad = (note: number): Host => at.all().find((h) => /\bmpad\b/.test(cls(h)) && h.props['data-pad'] === note)!
const tap = async (note: number): Promise<void> => {
  ;(pad(note).props.onPointerDown as (e: unknown) => void)({ preventDefault() {}, stopPropagation() {}, pointerId: 1, target: {}, currentTarget: {} })
  ;(pad(note).props.onPointerUp as ((e: unknown) => void) | undefined)?.({})
  await settled(2)
}
function memStorage() {
  const m = new Map<string, string>()
  return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v) }, removeItem: (k: string) => { m.delete(k) } }
}

beforeEach(async () => {
  resetSavedMelodies()
  setSavedMelodiesDeps({ self: () => 'ab'.repeat(32), live: () => false, storage: memStorage() })
  vi.stubGlobal('document', { addEventListener() {}, removeEventListener() {}, querySelector: () => null, pointerLockElement: null, exitPointerLock() {}, hidden: false, documentElement: { setAttribute() {}, removeAttribute() {} } })
  vi.stubGlobal('getComputedStyle', (el: { mark?: string; querySelector?: unknown; getBoundingClientRect?: unknown }) => { if (el.mark) return /near/.test(el.mark) ? { left: '0px', bottom: '40px', width: '280px', height: '0px' } : { left: '0px', bottom: '0px', width: '310px', height: '597px' }; el.querySelector = (s: string) => (/mark/.test(s) ? { mark: s } : null); el.getBoundingClientRect = () => ({ left: 40, top: 12 }); return { width: '310px', height: '597px' } })
  at = await mount(createElement(HeldVoidsiren, { shown: true, covered: false }))
  await settled()
  raiseVoidsiren(true)
  await settled()
})
afterEach(async () => { await at.unmount(); useVoidsiren.setState({ playing: false, ready: false }); useCyberspace.setState({ walking: false }); setSavedMelodiesDeps(null); vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('played for itself', () => {
  it('its line is there from the start, with no mark and no button until a note is played', () => {
    expect(line()).toBeDefined()
    expect(lit()).toBe(0)
    expect(button('Clear')).toBeUndefined()
    expect(button('Save')).toBeUndefined()
  })
  it('a mark for each note, left to right in the order played, pads and keys alike; then the ✕ and SAVE, SAVE last', async () => {
    await tap(0); key('KeyE'); await settled(2); await tap(24)
    expect(lit()).toBe(3)
    const marks = at.all().filter((h) => /\bmmark\b/.test(cls(h)))
    expect(marks.map((h) => (h.props.style as Record<string, string>)['--rise'])).toEqual(['8px', `${-((88 - 84) / 12) * 8}px`, '-8px'])
    const kids = at.all().filter((h) => h.type === 'button' && /voidsiren__free-act/.test(cls(h)))
    expect(kids.map((h) => h.props['aria-label'])).toEqual(['Clear', 'Save'])
  })
  it('the ✕ clears them, and its buttons go', async () => {
    await tap(3); await tap(5)
    await press(button('Clear')!)
    expect(lit()).toBe(0)
    expect(button('Clear')).toBeUndefined()
    expect(useSavedMelodies.getState().melodies).toEqual([])
  })
  it('SAVE keeps them, with when each sounded, as a melody in the bag; the next note starts a new one', async () => {
    let clock = 1000
    const now = vi.spyOn(performance, 'now').mockImplementation(() => clock)
    await tap(0); clock = 1400; await tap(4); clock = 2150; await tap(7)
    now.mockRestore()
    await press(button('Save')!)
    const [m] = useSavedMelodies.getState().melodies
    expect(m.notes).toEqual([72, 76, 79])
    expect(m.gaps).toEqual([400, 750])
    expect(button('Saved')).toBeDefined()
    await new Promise((r) => setTimeout(r, SAVED_MS + 30))
    await settled(2)
    expect(lit()).toBe(0)
    expect(button('Saved')).toBeUndefined()
    await tap(9)
    expect(lit()).toBe(1)
  })
  it('keeps no more than a melody lock takes; the rest still sound', async () => {
    for (let i = 0; i < MAX_SAVED_NOTES + 4; i++) await tap(i)
    expect(lit()).toBe(MAX_SAVED_NOTES)
  })
  it('with the bag full of melodies, SAVE says so and keeps nothing more; the notes stay', async () => {
    for (let i = 0; i < MAX_SAVED_MELODIES; i++) expect(saveMelody([{ midi: 72, ms: 0 }]).result).toBe('ok')
    await tap(2)
    await press(button('Save')!)
    expect(useSavedMelodies.getState().melodies).toHaveLength(MAX_SAVED_MELODIES)
    expect(at.all().some((h) => /voidsiren__full/.test(cls(h)))).toBe(true)
    expect(lit()).toBe(1)
  })
  it('saved, a field for its title follows; its title kept, or none when the next note comes first', async () => {
    // Both saves in the same second (a melody's time is whole seconds), the older with the larger id: the newer is still listed first.
    setSavedMelodiesDeps({ self: () => 'ab'.repeat(32), live: () => false, storage: memStorage(), now: () => 1_767_000_000_000 })
    const ids = [0xff, 0x00]
    const real = crypto.getRandomValues.bind(crypto)
    vi.spyOn(crypto, 'getRandomValues').mockImplementation(<T extends ArrayBufferView | null>(a: T): T => (a instanceof Uint8Array && a.length === 8 && ids.length ? (a.fill(ids.shift()!), a) : real(a as never)))
    await tap(0); await tap(4)
    await press(button('Save')!)
    expect(at.all().some((h) => h.type === 'input')).toBe(false)
    await new Promise((r) => setTimeout(r, SAVED_MS + 30))
    await settled(2)
    const field = (): Host | undefined => at.all().find((h) => h.type === 'input' && h.props['aria-label'] === 'Title')
    expect(field()).toBeDefined()
    ;(field()!.props.onChange as (e: unknown) => void)({ target: { value: '  Wind  Chest ' } })
    await settled(2)
    const form = at.all().find((h) => h.type === 'form')!
    ;(form.props.onSubmit as (e: unknown) => void)({ preventDefault() {} })
    await settled(2)
    expect(useSavedMelodies.getState().melodies[0].title).toBe('Wind Chest')
    expect(field()).toBeUndefined()
    await tap(7)
    await press(button('Save')!)
    await new Promise((r) => setTimeout(r, SAVED_MS + 30))
    await settled(2)
    expect(field()).toBeDefined()
    await tap(9)
    expect(field()).toBeUndefined()
    expect(useSavedMelodies.getState().melodies[0].title).toBeUndefined()
  })
  it('closed and opened again, it starts empty', async () => {
    await tap(1)
    raiseVoidsiren(false); await settled(); raiseVoidsiren(true); await settled()
    expect(lit()).toBe(0)
  })
})

describe('a melody played again', () => {
  const gold = (): boolean => at.all().some((h) => /\bvoidsiren__gold\b/.test(cls(h)))
  const said = (): string | null => { const h = at.all().find((x) => /voidsiren__played/.test(cls(x))); return h ? at.says('You played') ? 'shown' : null : null }
  it('all of a saved one\'s notes in order, whatever the rhythm: a gold frame round them, the width of its marks; one more note and it goes', async () => {
    saveMelody([{ midi: 72, ms: 0 }, { midi: 76, ms: 900 }, { midi: 79, ms: 1000 }])
    await tap(0); await tap(4)
    expect(gold()).toBe(false)
    await tap(7)
    expect(gold()).toBe(true)
    const svg = at.all().find((h) => /\bvoidsiren__gold\b/.test(cls(h)))!
    expect(svg.props.width).toBe(3 * 12 + 2 * 5 + 14)
    expect(said()).toBeNull()
    // In the bag already: SAVE is its tick, and keeps no second copy.
    expect(button('Save')).toBeUndefined()
    expect(button('Saved')!.props.disabled).toBe(true)
    expect(useSavedMelodies.getState().melodies).toHaveLength(1)
    await tap(9)
    expect(gold()).toBe(false)
    expect(button('Save')!.props.disabled).toBe(false)
  })
  it('titled, the line says "You played" and its title, white where a lock\'s name is', async () => {
    const { id } = saveMelody([{ midi: 80, ms: 0 }, { midi: 82, ms: 300 }])
    setMelodyTitle(id!, 'Wind Chest')
    await tap(8); await tap(10)
    expect(gold()).toBe(true)
    expect(at.says('You played Wind Chest')).toBe(true)
    const line = at.all().find((h) => /voidsiren__played/.test(cls(h)))!
    expect(cls(line)).toMatch(/\bmline\b/)
    await press(button('Clear')!)
    expect(at.says('You played')).toBe(false)
    expect(gold()).toBe(false)
  })
  it('a saved melody of the most notes, then one more note: the frame goes, as for any other', async () => {
    const notes = Array.from({ length: MAX_SAVED_NOTES }, (_, i) => i)
    saveMelody(notes.map((n, i) => ({ midi: 72 + n, ms: i * 200 })))
    for (const n of notes) await tap(n)
    expect(gold()).toBe(true)
    await tap(20)
    expect(gold()).toBe(false)
    expect(lit()).toBe(MAX_SAVED_NOTES)
    await press(button('Clear')!)
    for (const n of notes) await tap(n)
    expect(gold()).toBe(true)
  })
  it('notes in another order, or only some of them, are not it', async () => {
    saveMelody([{ midi: 72, ms: 0 }, { midi: 76, ms: 300 }, { midi: 79, ms: 600 }])
    await tap(4); await tap(0); await tap(7)
    expect(gold()).toBe(false)
  })
})

describe('the relay', () => {
  it('playing, saving aside, never reads it, so a signer is asked nothing', async () => {
    let reads = 0
    setSavedMelodiesDeps({ self: () => 'ab'.repeat(32), live: () => true, storage: memStorage(), fetch: async () => { reads++; return { events: [], trouble: false } } })
    raiseVoidsiren(false); await settled(); raiseVoidsiren(true); await settled()
    await tap(0); await tap(4); await tap(7)
    await settled()
    expect(reads).toBe(0)
  })
})
