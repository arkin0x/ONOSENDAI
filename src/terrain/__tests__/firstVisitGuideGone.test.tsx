/**
 * firstVisitGuideGone.test.tsx - the first-visit guide box ("1 of 3 Mine a block: tap or click it (Q).") is gone
 * (owner, 2026-12-11: sick of it on screen when he is not doing the tutorial; and his permanent rule, no instruction
 * text in the HUD). MAIN is mounted the whole time with the tutorial's card and its toast (test/elementRoot.ts), each
 * store hook subscribed as in the app, and every button pressed through its real onClick:
 *   - a first arrival's welcome ✕ (#1241): no box, while the welcome is up or after;
 *   - FIND IT, then a skip later in the run: no box;
 *   - a returning player who skipped, the toast up: no box; LATER: no box;
 *   - START: the tutorial's own mine step, and no box.
 * Its saved progress (`<owner>|hint` in the terrain database) is left on disk, unread. No network.
 */
import 'fake-indexeddb/auto'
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
  ;(globalThis as { window?: unknown }).window ??= globalThis
  const g = globalThis as { addEventListener?: unknown; removeEventListener?: unknown; document?: unknown }
  g.addEventListener ??= () => {}
  g.removeEventListener ??= () => {}
  g.document ??= { addEventListener: () => {}, removeEventListener: () => {}, body: { nodeType: 1 }, documentElement: { dataset: {}, setAttribute: () => {}, removeAttribute: () => {}, hasAttribute: () => false } }
})

vi.mock('../../lib/workers', () => ({ postProof: vi.fn(), cancelProof: vi.fn(), setProofHandler: vi.fn() }))
vi.mock('../../lib/relay', async (orig) => ({
  ...(await orig() as object),
  onAuthChange: () => () => {},
  signInFailed: () => false,
  publishMany: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => []),
  queryAny: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))
// The welcome renders through a portal into document.body; here, the element itself.
vi.mock('react-dom', async (importOriginal) => ({ ...(await importOriginal<typeof import('react-dom')>()), createPortal: (el: unknown) => el }))
// What measures the page (the guards, the cover): nothing to measure here.
vi.mock('../../hooks/useCover', async (orig) => ({ ...(await orig() as object), useCover: () => () => undefined, useGuard: () => () => undefined }))
vi.mock('../../hooks/useEscape', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../hooks/useEscape')>()), useEscape: () => undefined }))
// Whether the key on screen was made on this page load (a first arrival): the test says.
const minted = vi.hoisted(() => ({ onLoad: true }))
vi.mock('../../store/useCyberspace', async (orig) => {
  const real = await orig<typeof import('../../store/useCyberspace')>()
  return { ...real, keyMintedOnLoad: () => (minted.onLoad ? real.useCyberspace.getState().identity.pubkey : null) }
})

import { mount, type Mounted } from '../../test/elementRoot'
import { TerrainScreen } from '../TerrainView'
import * as TerrainView from '../TerrainView'
import { useTerrain } from '../../store/useTerrain'
import { useCyberspace } from '../../store/useCyberspace'
import { useTutorial, watchFirstArrival } from '../../store/useTutorial'
import { emptyInventory } from '../../lib/terrain/terrainDb'
import { PROGRESS_PREFIX, noteLanding, tutorialDeclined, writeProgress } from '../../tutorial/gate'
import { TOAST_PREFIX, forgetTutorialToast, useTutorialToast } from '../../tutorial/toast'
import { TUTORIAL_SCRIPT, MINE } from '../../tutorial/script'
import { TutorialCoach } from '../../hud/TutorialCoach'
import { TutorialToast } from '../../hud/TutorialToast'

const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0))
const T = () => useTutorial.getState()
const pubkey = (): string => useCyberspace.getState().identity.pubkey
const stepId = (): string | null => (T().active ? T().script.steps[T().index]?.id ?? null : null)

let screen: Mounted | null = null
let card: Mounted | null = null
let toast: Mounted | null = null
/** The guide's box, or any of its words, anywhere in MAIN. */
const guide = (): boolean => screen!.all().some((h) => /terrain-hint__/.test(String(h.props.className ?? ''))) || /\b[1-3] of 3\b|Mine a block|Place it back|Open your bag/.test(screen!.all().map((h) => (h.type === '#text' ? String(h.props.text) : '')).join(' '))

function mainScreen(): Promise<Mounted> {
  useTerrain.setState({ active: true, loading: false, sheet: false, message: null, inventory: { ...emptyInventory(), counts: { 1: 12 }, hotbar: [1, 0, 0, 0, 0, 0, 0, 0, 0], slot: 0 } })
  return mount(<TerrainScreen covered={false} />)
}

let n = 0
beforeEach(() => {
  n++
  minted.onLoad = true
  useCyberspace.setState({ identity: { pubkey: n.toString(16).padStart(64, 'f'), npub: '' }, events: [], signerKind: 'local', transit: null })
  useCyberspace.setState({ selfCheck: { pubkey: pubkey(), status: 'none' } })
  localStorage.removeItem(PROGRESS_PREFIX + pubkey())
  localStorage.removeItem(TOAST_PREFIX + pubkey())
  forgetTutorialToast()
  useTutorial.setState({ script: TUTORIAL_SCRIPT })
})
afterEach(async () => {
  await toast?.unmount(); toast = null
  await card?.unmount(); card = null
  await screen?.unmount(); screen = null
  if (T().active) T().pause()
})

describe('the guide\'s code and words are gone', () => {
  it('MAIN exports no guide steps', () => {
    expect(Object.keys(TerrainView)).not.toContain('HINT_STEPS')
    expect(Object.keys(TerrainView)).not.toContain('HINT_SHORT')
    expect('hint' in useTerrain.getState()).toBe(false)
  })
})

describe('a first arrival, MAIN mounted through the welcome', () => {
  beforeEach(async () => {
    screen = await mainScreen()
    // The tutorial starts by itself, the welcome up over MAIN.
    noteLanding('/')
    const stop = watchFirstArrival()
    await flush(); await flush()
    stop()
    card = await mount(<TutorialCoach />)
  })

  it('the welcome\'s ✕ (#1241): no box while the welcome is up, nor after it', async () => {
    expect(T().active).toBe(true)
    expect(guide()).toBe(false)
    const x = card!.all().find((h) => h.type === 'button' && h.props['aria-label'] === 'Close the tutorial')!
    ;(x.props.onClick as () => void)()
    await flush(); await flush()
    expect(T().active).toBe(false)
    expect(tutorialDeclined(pubkey())).toBe(true)
    expect(guide()).toBe(false)
  })

  it('FIND IT, then a skip later in the run: no box', async () => {
    const go = card!.buttons('FIND IT')[0]
    await card!.unmount(); card = null
    ;(go.props.onClick as () => void)()
    await flush()
    expect(T().active).toBe(true)
    expect(guide()).toBe(false)
    T().end('skipped')
    await flush(); await flush()
    expect(guide()).toBe(false)
  })
})

describe('a returning player who skipped the tutorial, its toast up', () => {
  beforeEach(async () => {
    minted.onLoad = false
    useCyberspace.setState({ events: [{ id: 'e'.repeat(64), tags: [] } as never], selfCheck: { pubkey: pubkey(), status: 'found' } })
    // Skipped at the mine step: START picks the run up there.
    writeProgress(pubkey(), { step: MINE.id, ended: 'skipped' })
    screen = await mainScreen()
    card = await mount(<TutorialCoach />)
    useTutorialToast.setState({ offer: pubkey() })
    toast = await mount(<TutorialToast />)
  })

  it('skipped and returning: the toast, and no box', () => {
    expect(toast!.buttons('START')).toHaveLength(1)
    expect(T().active).toBe(false)
    expect(guide()).toBe(false)
  })

  it('LATER: the toast goes, and still no box', async () => {
    await toast!.press('LATER')
    await flush()
    expect(toast!.buttons('START')).toHaveLength(0)
    expect(guide()).toBe(false)
  })

  it('START: the tutorial\'s own mine step, and no box', async () => {
    // The coach's floating card measures the page (its safe area), which this DOM-less renderer has none of: the run's
    // own step is read from the store, as the coach reads it.
    await card!.unmount(); card = null
    await toast!.press('START')
    await flush(); await flush()
    expect(T().active).toBe(true)
    expect(stepId()).toBe(MINE.id)
    expect(guide()).toBe(false)
  })
})
