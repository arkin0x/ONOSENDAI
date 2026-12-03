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
 *   and nothing to read for good.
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
import { useCyberspace } from '../../store/useCyberspace'
import { useShards } from '../../store/useShards'
import { setDrawnLooks } from '../../store/useOpenCeremony'
import { FINISH } from '../../tutorial/script'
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

function stand(at: typeof onDeck): void {
  useCyberspace.setState({ events: [{ id: 'e', tags: [] } as never], position: at, headPlane: layout.plane })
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

describe('the finish card', () => {
  it('shows a white lucide spinner over its unseen words until the chest is found and drawn, then the same words in their place', async () => {
    card = await mount(<TutorialCoach />)
    expect(card.says('You made it!')).toBe(true)
    const spin = spinner(card)!
    expect(spin).toBeDefined()
    expect(spin.props.role).toBe('status')
    expect(svgs(card).some((s) => cls(s).includes('lucide-loader-circle'))).toBe(true)
    // The words are there, keeping their room, hidden from sight and from a screen reader.
    const words = caption(card)
    expect(textOf(words)).toBe(FINISH.caption)
    expect(words.props['aria-hidden']).toBe(true)
    expect(card.all().some((h) => cls(h) === 'tutorial__loading' && h.children.includes(words))).toBe(true)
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
    // Anything that renders the card again (here a step on the deck) reads the time.
    stand(courseToWorld(layout.frame, [1, 10, 31]))
    await settled()
    expect(spinner(card)).toBeUndefined()
  })
})
