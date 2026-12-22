/**
 * coachOverMenu.test.tsx - on an upright phone the tutorial's card never lies on the open menu (2026-12-22: it lay on TV).
 *
 * - the card folds while the menu is open and unfolds as it shuts, unless the player folded it;
 * - on a step about the menu it stays open, at the foot;
 * - its folded bar pressed over the menu shuts the menu and shows the words;
 * - on a wide or sideways screen nothing changes.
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
vi.mock('../../hooks/useCover', () => ({ useCover: () => () => undefined }))
vi.mock('../../hooks/useEscape', () => ({ useEscape: () => undefined }))

import { mount, settled, type Host, type Mounted } from '../../test/elementRoot'
import { useTutorial } from '../../store/useTutorial'
import { useMenuIsOpen } from '../../hooks/useMenuOpen'
import { TUTORIAL_SCRIPT } from '../../tutorial/script'
import { MENU_UNDER_CARD, pointsIntoMenu } from '../../tutorial/coachPlace'
import { TutorialCoach } from '../TutorialCoach'

const cls = (h: Host): string => String(h.props.className ?? '')
const box = (card: Mounted): Host => card.all().find((h) => /^demo( |$)/.test(cls(h)))!
const folded = (card: Mounted): boolean => cls(box(card)).includes('demo--min')
const atFoot = (card: Mounted): boolean => cls(box(card)).includes('demo--bottom')
const menu = async (open: boolean): Promise<void> => { useMenuIsOpen.setState({ open }); await settled() }
const at = (id: string): void => { useTutorial.setState({ active: true, script: TUTORIAL_SCRIPT, index: TUTORIAL_SCRIPT.steps.findIndex((s) => s.id === id), done: false, minimized: false }) }

let upright = true
let card: Mounted | null = null
beforeEach(() => {
  upright = true
  const w = globalThis as unknown as { window?: Record<string, unknown> }
  w.window ??= {}
  vi.stubGlobal('window', Object.assign(w.window, { innerWidth: 390, innerHeight: 844, addEventListener: () => undefined, removeEventListener: () => undefined, matchMedia: (q: string) => ({ matches: q === MENU_UNDER_CARD && upright, addEventListener: () => undefined, removeEventListener: () => undefined }) }))
  useMenuIsOpen.setState({ open: false, toggleable: true })
})
afterEach(() => { card?.unmount(); card = null; useTutorial.setState({ active: false, minimized: false }); useMenuIsOpen.setState({ open: false, toggleable: true }); vi.unstubAllGlobals() })

const cards = TUTORIAL_SCRIPT.steps.filter((s) => !s.modal)

describe('the card over the menu of an upright phone', () => {
  it.each(cards.map((s) => s.id))('%s: never open over the menu, and open again as it shuts', async (id) => {
    at(id)
    card = mount(<TutorialCoach />)
    await settled()
    expect(folded(card)).toBe(false)
    await menu(true)
    const about = pointsIntoMenu(TUTORIAL_SCRIPT.steps.find((s) => s.id === id))
    expect([folded(card), atFoot(card)]).toEqual(about ? [false, true] : [true, false])
    // Only drawn so: the blueprint cards still wait for the tutorial's card (tutorialCardUp).
    expect(useTutorial.getState().minimized).toBe(false)
    await menu(false)
    expect(folded(card)).toBe(false)
  })

  it('a card the player folded stays folded as the menu shuts', async () => {
    at('city')
    useTutorial.setState({ minimized: true })
    card = mount(<TutorialCoach />)
    await menu(true)
    await menu(false)
    expect(folded(card)).toBe(true)
  })

  it('a menu open but not drawn (a friend watched) folds nothing', async () => {
    at('city')
    card = mount(<TutorialCoach />)
    useMenuIsOpen.setState({ toggleable: false })
    await menu(true)
    expect(folded(card)).toBe(false)
  })

  it('a wide or sideways screen is as it was', async () => {
    upright = false
    at('city')
    card = mount(<TutorialCoach />)
    await menu(true)
    expect([folded(card), atFoot(card)]).toEqual([false, false])
  })
})
