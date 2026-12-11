/**
 * stepBoxMountedDeclined.test.tsx - MAIN on screen the whole time, through the welcome and its ✕ (review of #1241):
 * the first visit's step box ("1 of 3") stays away while the welcome is up, and stays away once the ✕ ends the run
 * for a first arrival, without TERRAIN being drawn afresh; after FIND IT and a skip later in the run it comes back,
 * as before. TerrainScreen and the tutorial's card are mounted together (test/elementRoot.ts), each store hook
 * subscribed as in the app, and the ✕ and FIND IT pressed through their real onClick. No network.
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
// What measures the page (the step box's room, the guards, the cover): nothing to measure here.
vi.mock('../hintRoom', async (orig) => ({ ...(await orig() as object), keepHintPlaced: () => () => {} }))
vi.mock('../../hooks/useCover', async (orig) => ({ ...(await orig() as object), useCover: () => () => undefined, useGuard: () => () => undefined }))
vi.mock('../../hooks/useEscape', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../hooks/useEscape')>()), useEscape: () => undefined }))
// A key this app made on this page load: a first arrival.
vi.mock('../../store/useCyberspace', async (orig) => {
  const real = await orig<typeof import('../../store/useCyberspace')>()
  return { ...real, keyMintedOnLoad: () => real.useCyberspace.getState().identity.pubkey }
})

import { mount, type Host, type Mounted } from '../../test/elementRoot'
import { TerrainScreen } from '../TerrainView'
import { useTerrain } from '../../store/useTerrain'
import { useCyberspace } from '../../store/useCyberspace'
import { useTutorial, watchFirstArrival } from '../../store/useTutorial'
import { emptyInventory } from '../../lib/terrain/terrainDb'
import { PROGRESS_PREFIX, noteLanding, tutorialDeclined } from '../../tutorial/gate'
import { TUTORIAL_SCRIPT } from '../../tutorial/script'
import { TutorialCoach } from '../../hud/TutorialCoach'

const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0))
const T = () => useTutorial.getState()
const pubkey = (): string => useCyberspace.getState().identity.pubkey

let screen: Mounted | null = null
let card: Mounted | null = null
const stepBox = (): boolean => screen!.all().some((h: Host) => String(h.props.className ?? '').includes('terrain-hint__box'))

let n = 0
beforeEach(async () => {
  n++
  useCyberspace.setState({ identity: { pubkey: n.toString(16).padStart(64, 'f'), npub: '' }, events: [], signerKind: 'local', transit: null })
  useCyberspace.setState({ selfCheck: { pubkey: pubkey(), status: 'none' } })
  localStorage.removeItem(PROGRESS_PREFIX + pubkey())
  useTutorial.setState({ script: TUTORIAL_SCRIPT })
  useTerrain.setState({ active: true, loading: false, sheet: false, message: null, hint: 0, inventory: { ...emptyInventory(), counts: { 1: 12 }, hotbar: [1, 0, 0, 0, 0, 0, 0, 0, 0], slot: 0 } })
  screen = await mount(<TerrainScreen covered={false} />)
  // A first arrival: the tutorial starts by itself, the welcome up over MAIN.
  noteLanding('/')
  const stop = watchFirstArrival()
  await flush(); await flush()
  stop()
  card = await mount(<TutorialCoach />)
})
afterEach(async () => {
  await card?.unmount(); card = null
  await screen?.unmount(); screen = null
  if (T().active) T().pause()
})

describe('MAIN mounted through the welcome', () => {
  it('the ✕: no step box while the welcome is up, nor after it', async () => {
    expect(T().active).toBe(true)
    expect(stepBox()).toBe(false)
    const x = card!.all().find((h) => h.type === 'button' && h.props['aria-label'] === 'Close the tutorial')!
    ;(x.props.onClick as () => void)()
    await flush(); await flush()
    expect(T().active).toBe(false)
    expect(tutorialDeclined(pubkey())).toBe(true)
    expect(stepBox()).toBe(false)
  })

  it('FIND IT, then a skip later in the run: the step box back, as before', async () => {
    const go = card!.buttons('FIND IT')[0]
    await card!.unmount(); card = null
    ;(go.props.onClick as () => void)()
    await flush()
    expect(T().active).toBe(true)
    expect(stepBox()).toBe(false)
    T().end('skipped')
    await flush(); await flush()
    expect(stepBox()).toBe(true)
  })
})
