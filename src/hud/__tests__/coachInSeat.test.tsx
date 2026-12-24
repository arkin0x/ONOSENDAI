/**
 * coachInSeat.test.tsx - the tutorial's card while the player sits in a ship (coordinator, 2026-12-23).
 *
 * - on a step done on foot the ship's slot glows, and the line under the caption, which names buttons a ship hides, keeps
 *   its room unseen; out of the ship both are the step's own again;
 * - parked in a free VIEW, and on every other step, nothing changes. No network.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  const m = new Map<string, string>()
  ;(globalThis as { localStorage?: Storage }).localStorage = {
    get length() { return m.size },
    clear: () => m.clear(),
    getItem: (k: string) => m.get(k) ?? null,
    key: (i: number) => [...m.keys()][i] ?? null,
    removeItem: (k: string) => { m.delete(k) },
    setItem: (k: string, v: string) => { m.set(k, String(v)) },
  }
  ;(globalThis as { document?: unknown }).document ??= { addEventListener: () => undefined, removeEventListener: () => undefined, body: { nodeType: 1 } }
})

vi.mock('../../lib/relay', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/relay')>()),
  onAuthChange: () => () => {},
  signInFailed: () => false,
  publishMany: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => []),
  queryAny: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))
vi.mock('react-dom', async (importOriginal) => ({ ...(await importOriginal<typeof import('react-dom')>()), createPortal: (el: unknown) => el }))
vi.mock('../../hooks/useCover', () => ({ useCover: () => () => undefined }))
vi.mock('../../hooks/useEscape', () => ({ useEscape: () => undefined }))
vi.mock('../../hooks/useProfile', () => ({ useProfile: () => null }))

import { mount, settled, type Host, type Mounted } from '../../test/elementRoot'
import { useTutorial } from '../../store/useTutorial'
import { useCyberspace } from '../../store/useCyberspace'
import { useShip } from '../../store/useShip'
import { SAILFIN } from '../../lib/ships/shipDef'
import { TUTORIAL_SCRIPT } from '../../tutorial/script'
import { CONTROLS as C, CROSS, SEAT_SLOT, VIEW_SLOT } from '../../tutorial/controls'
import { TutorialCoach } from '../TutorialCoach'

const cls = (h: Host): string => String(h.props.className ?? '')
const step = (id: string) => TUTORIAL_SCRIPT.steps.find((s) => s.id === id)!
const line = (): Host | undefined => card!.all().find((h) => /^demo__wait( |$)/.test(cls(h)))
const hidden = (): boolean => cls(line()!).includes('is-inseat')
const sit = async (on: boolean): Promise<void> => { useShip.setState({ seated: on ? SAILFIN : null }); await settled() }
const show = async (id: string): Promise<void> => {
  useTutorial.setState({ active: true, script: TUTORIAL_SCRIPT, index: TUTORIAL_SCRIPT.steps.indexOf(step(id)), done: false, minimized: false, stepNote: null, stepHighlight: null })
  card = await mount(<TutorialCoach />)
  await settled()
}

let card: Mounted | null = null
/** What the card last asked the page for: the control that glows. */
let glows = ''
beforeEach(() => {
  glows = ''
  Object.defineProperty(Object.prototype, 'getBoundingClientRect', { configurable: true, enumerable: false, writable: true, value: () => ({ top: 8, bottom: 208, left: 8, right: 382, width: 374, height: 200 }) })
  const listens = { addEventListener: () => undefined, removeEventListener: () => undefined }
  vi.stubGlobal('window', { ...listens, setTimeout, clearTimeout, setInterval, clearInterval, innerWidth: 390, innerHeight: 844, matchMedia: () => ({ ...listens, matches: false }) })
  vi.stubGlobal('document', {
    ...listens,
    body: { nodeType: 1, appendChild: () => undefined },
    documentElement: { style: { setProperty: () => undefined, removeProperty: () => undefined } },
    createElement: () => ({ style: {}, remove: () => undefined }),
    querySelector: () => null,
    querySelectorAll: (q: string) => { glows = q; return [] },
  })
  vi.stubGlobal('getComputedStyle', () => ({ paddingTop: '0px', paddingBottom: '0px' }))
  vi.stubGlobal('MutationObserver', class { observe(): void {} disconnect(): void {} })
  useCyberspace.setState({ walking: true })
})
afterEach(async () => {
  await card?.unmount()
  card = null
  useShip.setState({ seated: null })
  useCyberspace.setState({ walking: false })
  useTutorial.setState({ active: false })
  delete (Object.prototype as { getBoundingClientRect?: unknown }).getBoundingClientRect
  vi.unstubAllGlobals()
})

const onFoot = TUTORIAL_SCRIPT.steps.filter((s) => s.onFoot)

describe('the card in a ship', () => {
  it('every step that points at, or waits for, what a ship hides is one done on foot', () => {
    const gone: string[] = [VIEW_SLOT, C.survey.at, CROSS, C.place.at, `${C.down.at}, ${C.gravity.at}`]
    const waits = ['main', 'terrain-open', 'terrain-survey', 'terrain-mine', 'terrain-place', 'gravity', 'see-finish']
    const needs = TUTORIAL_SCRIPT.steps.filter((s) => gone.includes(s.scene?.highlight ?? '') || waits.includes(s.wait ?? ''))
    expect(onFoot.map((s) => s.id)).toEqual(needs.map((s) => s.id))
    expect(onFoot.map((s) => s.id)).toEqual(['open-terrain', 'survey', 'mine', 'place-blocks', 'walk', 'gravity', 'run'])
  })

  it.each(onFoot.map((s) => s.id))('%s: the ship\'s slot glows and the line is unseen, until you are out', async (id) => {
    await show(id)
    expect(hidden()).toBe(false)
    await sit(true)
    expect(glows).toBe(SEAT_SLOT)
    expect(hidden()).toBe(true)
    glows = ''
    await sit(false)
    expect(glows).toBe(step(id).scene?.highlight ?? '')
    expect(hidden()).toBe(false)
  })

  it('a note of the step\'s own is unseen too, and what it points at gives way to the slot', async () => {
    await show('place-blocks')
    useTutorial.setState({ stepNote: 'Pick a block', stepHighlight: '.terrain-hotbar > .terrain-slot:nth-child(5)' })
    await sit(true)
    expect([glows, hidden()]).toEqual([SEAT_SLOT, true])
  })

  it('parked in a free VIEW the step\'s own stay: RECALL is there', async () => {
    await show('walk')
    useCyberspace.setState({ walking: false })
    useShip.setState({ seated: SAILFIN })
    await settled()
    expect([glows, hidden()]).toEqual([VIEW_SLOT, false])
  })

  it('done, the line says so', async () => {
    await show('walk')
    await sit(true)
    useTutorial.setState({ done: true })
    await settled()
    expect(hidden()).toBe(false)
  })

  it('a step a ship is no hindrance to is as it was', async () => {
    await show('inventory')
    await sit(true)
    expect(glows).toBe('[data-panel-id="items"]')
    expect(card!.all().some((h) => cls(h).includes('is-inseat'))).toBe(false)
  })
})
