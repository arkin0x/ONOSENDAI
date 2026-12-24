/**
 * finishChestSpinner.test.tsx - "You made it!" waits for its chest with a
 * spinner (owner's old iPad, 2026-12-02: the finish chest took a while to be
 * found and drawn).
 *
 * - On the deck, the card's words keep their room, unseen, under a white
 *   lucide spinner until the finish chest is both found (the scan opened the
 *   deck's bag) and drawn (scene/ChestLooks draws it as its look); then the
 *   normal card, the same words in the same place.
 * - Off the deck (a run resumed elsewhere) the words show at once, and after
 *   FINISH_WAIT_MAX_MS they show whatever the chest is doing: never a spinner
 *   and nothing to read for good. At a zoom where chests are not drawn, a
 *   found chest is as ready as it gets.
 * - The words sit in a live region from the card's first frame, busy while it
 *   waits, so a screen reader hears them as they show.
 * - The coach is always mounted: off the finish card a hop or a WALK step
 *   never re-renders it.
 * No network: the relay module is replaced.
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

import { mount, settled, textOf, type Host, type Mounted } from '../../test/elementRoot'
import { useTutorial } from '../../store/useTutorial'
import { useFinishChestWait } from '../useFinishChestWait'
import { MESSAGE_SCALE_MAX } from '../../lib/worldMarks'
import { useCyberspace } from '../../store/useCyberspace'
import { useShards } from '../../store/useShards'
import { setDrawnLooks } from '../../store/useOpenCeremony'
import { FINISH, RUN, TUTORIAL_SCRIPT } from '../../tutorial/script'
import { FREE_MOUSE_NEXT } from '../../tutorial/controls'
import { FINISH_WAIT_MAX_MS, finishChestWaiting, useTutorialStage } from '../../tutorial/director'
import { tutorialLayout } from '../../tutorial/layout'
import { courseToWorld } from '../../tutorial/course'
import { TutorialCoach } from '../TutorialCoach'

const SPAWN = { x: (1n << 40n) + 1000n, y: (1n << 40n) + 2050n, z: (1n << 40n) + 1500n }
const layout = tutorialLayout(SPAWN, 0)
const CHEST = 'f'.repeat(64)
const onDeck = courseToWorld(layout.frame, [0, 10, 31])
const offDeck = courseToWorld(layout.frame, [0, 1, 0])

const cls = (h: Host): string => String(h.props.className ?? '')
const spinner = (card: Mounted): Host | undefined => card.all().find((h) => cls(h) === 'tutorial__loading-spin')
const svgs = (card: Mounted): Host[] => card.all().filter((h) => h.type === 'svg')
const caption = (card: Mounted): Host => card.all().find((h) => h.type === 'p' && cls(h) === 'demo__caption')!
const waitLine = (card: Mounted): Host => card.all().find((h) => cls(h).startsWith('demo__wait'))!
const words = (card: Mounted): Host => card.all().find((h) => cls(h).startsWith('tutorial__loading') && !cls(h).includes('spin'))!

function stand(at: typeof onDeck): void {
  useCyberspace.setState({ events: [{ id: 'e', tags: [] } as never], position: at, headPlane: layout.plane, scaleExp: 0 })
}

let card: Mounted | null = null

beforeEach(() => {
  // The finish card as the run shows it, without the NEARBY chip it points at (no page here to find it in).
  useTutorial.setState({ active: true, index: 0, done: false, minimized: false, script: { steps: [{ ...FINISH, scene: undefined }] } })
  useTutorialStage.setState({ stage: { ids: { finishChest: CHEST } } as never, layout })
  useShards.setState({ discovered: {} })
  setDrawnLooks([])
  stand(onDeck)
})
afterEach(async () => {
  await card?.unmount()
  card = null
  vi.restoreAllMocks()
  useTutorial.setState({ active: false })
  useTutorialStage.setState({ stage: null, layout: null })
  setDrawnLooks([])
})

describe('finishChestWaiting', () => {
  const base = { step: 'finish', done: false, staged: true, onDeck: true, found: false, drawn: false, waitedMs: 0 }
  it('waits on the finish step, on the deck, until the chest is found and drawn, for at most FINISH_WAIT_MAX_MS', () => {
    expect(finishChestWaiting(base)).toBe(true)
    expect(finishChestWaiting({ ...base, found: true })).toBe(true)
    expect(finishChestWaiting({ ...base, drawn: true })).toBe(true)
    expect(finishChestWaiting({ ...base, found: true, drawn: true })).toBe(false)
    expect(finishChestWaiting({ ...base, onDeck: false })).toBe(false)
    expect(finishChestWaiting({ ...base, step: 'run' })).toBe(false)
    expect(finishChestWaiting({ ...base, done: true })).toBe(false)
    expect(finishChestWaiting({ ...base, staged: false })).toBe(false)
    expect(finishChestWaiting({ ...base, waitedMs: FINISH_WAIT_MAX_MS - 1 })).toBe(true)
    expect(finishChestWaiting({ ...base, waitedMs: FINISH_WAIT_MAX_MS })).toBe(false)
  })
})

describe('a card that waits on nothing', () => {
  it('draws what is in the way of NEXT over its hint, and its hint again after', async () => {
    const items = TUTORIAL_SCRIPT.steps.find((s) => s.id === 'inventory')!
    expect(items.wait).toBeUndefined()
    useTutorial.setState({ script: { steps: [{ ...items, scene: undefined }] }, stepNote: FREE_MOUSE_NEXT })
    card = await mount(<TutorialCoach />)
    expect(textOf(waitLine(card))).toBe(FREE_MOUSE_NEXT)
    useTutorial.setState({ stepNote: null })
    await settled()
    expect(textOf(waitLine(card))).toBe(items.hint)
  })
})

describe('the finish card', () => {
  it('shows a white lucide spinner over its unseen words until the chest is found and drawn, then the same words in their place', async () => {
    card = await mount(<TutorialCoach />)
    expect(card.says('You made it!')).toBe(true)
    const spin = spinner(card)!
    expect(spin).toBeDefined()
    expect(spin.props.role).toBe('img')
    expect(spin.props['aria-label']).toBe('Loading')
    // The live region, there from the card's first frame and busy while it waits.
    const region = words(card)
    expect(region.props['aria-live']).toBe('polite')
    expect(region.props['aria-busy']).toBe(true)
    expect(cls(region)).toContain('is-busy')
    expect(waitLine(card).props['aria-busy']).toBe(true)
    expect(svgs(card).some((s) => cls(s).includes('lucide-loader-circle'))).toBe(true)
    // The words are there, keeping their room, hidden from sight and from a screen reader.
    const hidden = caption(card)
    expect(textOf(hidden)).toBe(FINISH.caption)
    expect(hidden.props['aria-hidden']).toBe(true)
    expect(region.children.includes(hidden)).toBe(true)
    expect(cls(waitLine(card))).toContain('is-loading')
    // No emoji anywhere on the card.
    expect(card.all().map(textOf).join('')).not.toMatch(/\p{Extended_Pictographic}/u)

    // Found, not yet drawn: still waiting.
    useShards.setState({ discovered: { [CHEST]: {} as never } })
    await settled()
    expect(spinner(card)).toBeDefined()

    // Drawn too: the normal card.
    setDrawnLooks([CHEST])
    await settled()
    expect(spinner(card)).toBeUndefined()
    expect(svgs(card).some((s) => cls(s).includes('lucide-loader-circle'))).toBe(false)
    expect(textOf(caption(card))).toBe(FINISH.caption)
    expect(caption(card).props['aria-hidden']).toBeUndefined()
    expect(cls(waitLine(card))).not.toContain('is-loading')
    expect(textOf(waitLine(card))).toContain(FINISH.hint!)
    expect(waitLine(card).props['aria-busy']).toBeUndefined()
    // The same live region, no longer busy, the words shown inside it.
    expect(words(card)).toBe(region)
    expect(region.props['aria-busy']).toBe(false)
    expect(cls(region)).not.toContain('is-busy')
    expect(region.children.includes(caption(card))).toBe(true)
  })

  it('found, at a zoom where chests are not drawn: the words show', async () => {
    useShards.setState({ discovered: { [CHEST]: {} as never } })
    useCyberspace.setState({ scaleExp: MESSAGE_SCALE_MAX + 2 })
    card = await mount(<TutorialCoach />)
    expect(spinner(card)).toBeUndefined()
    // Not found yet, at that zoom: still waiting for the scan.
    useShards.setState({ discovered: {} })
    await settled()
    expect(spinner(card)).toBeDefined()
  })

  it('drawn but not found (an old chest of the same id drawn from before) is not enough', async () => {
    setDrawnLooks([CHEST])
    card = await mount(<TutorialCoach />)
    expect(spinner(card)).toBeDefined()
  })

  it('off the deck the words show at once: nothing would come', async () => {
    stand(offDeck)
    card = await mount(<TutorialCoach />)
    expect(spinner(card)).toBeUndefined()
    expect(caption(card).props['aria-hidden']).toBeUndefined()
  })

  it('after the longest wait the words show even if the chest never comes', async () => {
    const t0 = Date.now()
    const now = vi.spyOn(Date, 'now').mockReturnValue(t0)
    card = await mount(<TutorialCoach />)
    expect(spinner(card)).toBeDefined()
    now.mockReturnValue(t0 + FINISH_WAIT_MAX_MS + 1)
    // Anything that renders the card again reads the time (in the app, its own timer at the longest wait; here the chest found, not yet drawn).
    useShards.setState({ discovered: { [CHEST]: {} as never } })
    await settled()
    expect(spinner(card)).toBeUndefined()
  })
})

describe('the wait costs nothing off the finish card', () => {
  let renders = 0
  function Probe(): null { renders++; useFinishChestWait(); return null }

  it('a hop or a WALK step never re-renders it off the finish step, and on it only when the answer changes', async () => {
    useTutorial.setState({ script: { steps: [{ ...RUN }] } })
    card = await mount(<Probe />)
    const before = renders
    for (let i = 0; i < 5; i++) { stand(courseToWorld(layout.frame, [0, 1, i])); useCyberspace.setState({ headPlane: layout.plane, scaleExp: i % 2 }) }
    await settled()
    expect(renders).toBe(before)
    // Off the tour altogether: nothing either.
    useTutorial.setState({ active: false })
    await settled()
    const off = renders
    for (let i = 0; i < 5; i++) stand(courseToWorld(layout.frame, [i, 10, 31]))
    await settled()
    expect(renders).toBe(off)
    await card.unmount()
    // On the finish card, walking about the deck keeps the same answer: no render either.
    useTutorial.setState({ active: true, script: { steps: [{ ...FINISH, scene: undefined }] } })
    stand(onDeck)
    card = await mount(<Probe />)
    const on = renders
    for (let i = 0; i < 3; i++) stand(courseToWorld(layout.frame, [i - 1, 10, 31]))
    await settled()
    expect(renders).toBe(on)
  })
})
