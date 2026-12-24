/**
 * coachOverMenu.test.tsx - on a phone, upright or on its side, the tutorial's card never lies on the open menu (2026-12-22: it lay on TV).
 *
 * - the card folds while the menu is open and unfolds as it shuts, unless the player folded it;
 * - on a step about the menu it stays open, at the foot;
 * - its folded bar pressed over the menu shuts the menu and shows the words, and NEXT on it the next step's;
 * - a menu a step left open shuts as the next card comes; one the player opened stays while steps move on by themselves;
 * - on a wide screen, whose menu stands at the sides, nothing changes.
 * Where the boxes really stand is measured by scripts/tutorial-walk-shots.mjs MENU=1. No network.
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
vi.mock('../../hooks/useCover', async (orig) => ({ ...(await orig<typeof import('../../hooks/useCover')>()), useCover: () => () => undefined }))
vi.mock('../../hooks/useEscape', () => ({ useEscape: () => undefined }))
vi.mock('../../hooks/useProfile', () => ({ useProfile: () => null }))

import { mount, settled, type Host, type Mounted } from '../../test/elementRoot'
import { useTutorial } from '../../store/useTutorial'
import { setMenuOpen, useMenuIsOpen, useMenuOpen } from '../../hooks/useMenuOpen'
import { TUTORIAL_SCRIPT } from '../../tutorial/script'
import { MENU_UNDER_CARD, pointsIntoMenu } from '../../tutorial/coachPlace'
import { TutorialCoach } from '../TutorialCoach'

const cls = (h: Host): string => String(h.props.className ?? '')
const box = (card: Mounted): Host => card.all().find((h) => /^demo( |$)/.test(cls(h)))!
const folded = (card: Mounted): boolean => cls(box(card)).includes('demo--min')
const atFoot = (card: Mounted): boolean => cls(box(card)).includes('demo--bottom')
const menu = async (open: boolean): Promise<void> => { setMenuOpen(open); await settled() }
const at = (id: string): void => { useTutorial.setState({ active: true, script: TUTORIAL_SCRIPT, index: TUTORIAL_SCRIPT.steps.findIndex((s) => s.id === id), done: false, minimized: false }) }

/** The card beside the menu's own open state, as App holds it. */
function App(): JSX.Element {
  useMenuOpen(false)
  return <TutorialCoach />
}

let narrow = true
let card: Mounted | null = null
const vars = new Map<string, string>()
/** What stands at the foot of the screen. */
let docked: unknown[] = []
/** Every element's box: the test's elements are plain records (test/elementRoot.ts), so it is lent to them all, unlisted. */
const BOX = { top: 8, bottom: 208, left: 8, right: 382, width: 374, height: 200 }
beforeEach(() => {
  narrow = true
  docked = []
  vars.clear()
  localStorage.clear()
  Object.defineProperty(Object.prototype, 'getBoundingClientRect', { configurable: true, enumerable: false, writable: true, value: () => BOX })
  const listens = { addEventListener: () => undefined, removeEventListener: () => undefined }
  vi.stubGlobal('window', { ...listens, setTimeout, clearTimeout, setInterval, clearInterval, innerWidth: 390, innerHeight: 844, matchMedia: (q: string) => ({ ...listens, matches: q === MENU_UNDER_CARD && narrow }) })
  vi.stubGlobal('document', {
    ...listens,
    body: { nodeType: 1, appendChild: () => undefined },
    documentElement: { style: { setProperty: (k: string, v: string) => { vars.set(k, v) }, removeProperty: (k: string) => { vars.delete(k) } } },
    createElement: () => ({ style: {}, remove: () => undefined }),
    querySelector: () => null,
    querySelectorAll: (q: string) => (q.includes('.terrain-hotbar') ? docked : []),
  })
  vi.stubGlobal('getComputedStyle', () => ({ paddingTop: '0px', paddingBottom: '0px' }))
  vi.stubGlobal('MutationObserver', class { observe(): void {} disconnect(): void {} })
  useMenuIsOpen.setState({ open: false, toggleable: true })
})
afterEach(async () => {
  await card?.unmount()
  card = null
  useTutorial.setState({ active: false, minimized: false })
  useMenuIsOpen.setState({ open: false, toggleable: true })
  delete (Object.prototype as { getBoundingClientRect?: unknown }).getBoundingClientRect
  vi.unstubAllGlobals()
})

const cards = TUTORIAL_SCRIPT.steps.filter((s) => !s.modal)

describe('the card over the menu of a phone', () => {
  it.each(cards.map((s) => s.id))('%s: never open over the menu, and open again as it shuts', async (id) => {
    at(id)
    card = await mount(<App />)
    expect(folded(card)).toBe(false)
    await menu(true)
    const about = pointsIntoMenu(TUTORIAL_SCRIPT.steps.find((s) => s.id === id))
    expect([folded(card), atFoot(card)]).toEqual(about ? [false, true] : [true, false])
    // The menu has the room above the card at the foot (8 px up, 200 high), or below its bar.
    expect([...vars]).toEqual(about ? [['--menu-foot', '208px']] : [['--menu-top', '208px']])
    // Only drawn so: the blueprint cards still wait for the tutorial's card (tutorialCardUp).
    expect(useTutorial.getState().minimized).toBe(false)
    await menu(false)
    expect(folded(card)).toBe(false)
    expect(vars.size).toBe(0)
  })

  it.each([['hidden under it: the card is at the very foot', false, '208px'], ['in sight: the card stands on it', true, '352px']])('the hotbar %s', async (_, seen, foot) => {
    docked = [{ checkVisibility: () => seen, getBoundingClientRect: () => ({ top: 700, bottom: 830, left: 0, right: 390, width: 390, height: 130 }) }]
    at('agents')
    card = await mount(<App />)
    await menu(true)
    expect(vars.get('--menu-foot')).toBe(foot)
  })

  it('its folded bar pressed over the menu shuts the menu and shows the words', async () => {
    at('city')
    card = await mount(<App />)
    await menu(true)
    const bar = card.all().find((h) => cls(h).includes('demo__bar'))!
    ;(bar.props.onClick as () => void)()
    await settled()
    expect(useMenuIsOpen.getState().open).toBe(false)
    expect(folded(card)).toBe(false)
  })

  it('NEXT on the folded bar shuts the menu for the words of the next step', async () => {
    const real = useTutorial.getState().next
    useTutorial.setState({ next: () => at('run') })
    try {
      at('gravity')
      card = await mount(<App />)
      await menu(true)
      const next = card.all().find((h) => h.type === 'button' && cls(h) === 'demo__icon')!
      ;(next.props.onClick as () => void)()
      await settled()
      expect([useMenuIsOpen.getState().open, folded(card)]).toEqual([false, false])
    } finally { useTutorial.setState({ next: real }) }
  })

  it.each([
    ['agents', 'choice', 'straylight'], ['agents', 'choice', 'build-place'], ['friend', 'choice', 'straylight'],
    ['inventory', 'take'], ['earth-board', 'earth-pick'],
  ])('a menu left open by %s is shut by the time the next card shows (%s %s)', async (...ids) => {
    at(ids[0])
    card = await mount(<App />)
    await menu(true)
    for (const id of ids.slice(1)) { at(id); await settled() }
    expect([useMenuIsOpen.getState().open, folded(card), vars.size]).toEqual([false, false, 0])
    // Opened by the player there, it folds the card as on any step.
    await menu(true)
    expect([useMenuIsOpen.getState().open, folded(card)]).toEqual([true, true])
  })

  it('a menu the player opened stays open as a step moves on by itself', async () => {
    at('survey')
    card = await mount(<App />)
    await menu(true)
    at('mine')
    await settled()
    expect([useMenuIsOpen.getState().open, folded(card)]).toEqual([true, true])
  })

  it('a card the player folded stays folded as the menu shuts', async () => {
    at('city')
    useTutorial.setState({ minimized: true })
    card = await mount(<App />)
    await menu(true)
    await menu(false)
    expect(folded(card)).toBe(true)
  })

  it('a menu open but not drawn (a friend watched) folds nothing', async () => {
    at('city')
    card = await mount(<App />)
    useMenuIsOpen.setState({ toggleable: false })
    await menu(true)
    expect(folded(card)).toBe(false)
  })

  it('a wide screen is as it was', async () => {
    narrow = false
    at('city')
    card = await mount(<App />)
    await menu(true)
    expect([folded(card), atFoot(card)]).toEqual([false, false])
    // And a menu there is not shut from under the player.
    for (const id of ['agents', 'choice', 'straylight']) { at(id); await settled() }
    expect(useMenuIsOpen.getState().open).toBe(true)
  })
})
