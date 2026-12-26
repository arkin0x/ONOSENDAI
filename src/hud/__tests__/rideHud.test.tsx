/**
 * rideHud.test.tsx - during a ride past the tour, and right after it, the screen has the HUD of the mode you rode from
 * (owner, 2026-12-19, of a HOSAKA ride: "the hud looks the same as before - old controls instead of new ones, strange
 * chat chip").
 *
 * Drawn as App draws it (App.tsx: showPad, RideDock, RidePad, RideBarLine), from GO, from VIEW behind you and from a
 * free VIEW, for a ride HOSAKA computes, one proved here and one only boarded, a ride chained from a stop included:
 * - the bottom row, the hotbar and the thumb controls are the mode's own, in its own layer;
 * - none of the old pad, no CONTROLS chip, and CHAT the row's square button;
 * - the ride's bar, with its words and CANCEL;
 * and after it lands, is cancelled, is left, or fails, that mode is up again and the old pad never is.
 */

import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement, isValidElement, type ComponentType, type ReactElement, type ReactNode } from 'react'
import { renderToString } from 'react-dom/server'

vi.hoisted(() => {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
  ;(globalThis as { WebSocket?: unknown }).WebSocket = class {
    static OPEN = 1
    readyState = 0
    onopen = null; onclose = null; onerror = null; onmessage = null
    send(): void {}
    close(): void {}
    addEventListener(): void {}
    removeEventListener(): void {}
  }
  ;(globalThis as { window?: unknown }).window ??= globalThis
  const g = globalThis as { addEventListener?: unknown; removeEventListener?: unknown }
  g.addEventListener ??= () => {}
  g.removeEventListener ??= () => {}
})
vi.mock('../../lib/workers', () => ({ postProof: vi.fn(), cancelProof: vi.fn(), setProofHandler: vi.fn() }))
const published = vi.hoisted(() => ({ n: 0 }))
// Every way the app sends an event, counted: none may run here.
vi.mock('../../lib/relay', async (orig) => ({
  ...(await orig() as object),
  publish: vi.fn(async () => { published.n++; return { ok: true } }),
  publishMany: vi.fn(async () => { published.n++; return { ok: true } }),
  publishOnceTo: vi.fn(async () => { published.n++; return { ok: true } }),
  publishLight: vi.fn(async () => { published.n++; return true }),
  publishFirst: vi.fn(async () => { published.n++; return { ok: true } }),
  query: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))
vi.mock('../../lib/chains', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/chains')>()),
  fetchChainEvents: vi.fn(async () => []),
  confirmChainEvents: vi.fn(async () => []),
  watchAuthor: vi.fn(() => () => {}),
}))
// A server render reads a zustand store's initial state; here each hook reads the live state.
vi.mock('zustand', async (importOriginal) => {
  const real = await importOriginal<typeof import('zustand')>()
  const live = (init: Parameters<typeof real.create>[0]) => {
    const hook = real.create(init)
    return Object.assign((sel: (s: unknown) => unknown = (x) => x) => sel(hook.getState()), hook)
  }
  return { ...real, create: (init?: Parameters<typeof real.create>[0]) => (init === undefined ? live : live(init)) }
})

/** The pad past the tour everywhere, as the tutorial is to have it too: the ride inside it keeps the tour's bar all the same. */
const pad = vi.hoisted(() => ({ everywhere: false }))
vi.mock('../../store/modeOrder', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../store/modeOrder')>()
  return { ...real, customModesApply: () => pad.everywhere || real.customModesApply(), useCustomModesApply: () => pad.everywhere || real.useCustomModesApply() }
})

import { RideDock, RidePad } from '../RideDock'
import { endRide } from '../rideLine'
import { returnToAvatarForRide } from '../HyperspacePanel'
import { ChatDock } from '../ChatDock'
import { HyperspaceBar, RideBarLine } from '../HyperspaceBar'
import { TouchControls } from '../TouchControls'
import { TerrainDock } from '../../terrain/TerrainDock'
import { useCyberspace } from '../../store/useCyberspace'
import { useTerrain } from '../../store/useTerrain'
import { HAMMER_ID, POD_ID, emptyInventory, withHammer, withPod } from '../../lib/terrain/terrainDb'
import { useWalk } from '../../store/useWalk'
import { useRideRun } from '../../store/rideRun'
import { padShows, RIDE_LOOK_LABEL, rideLook, rideNow, rideScreenNow, useRideFrom } from '../../store/rideScreen'
import { currentPadMode } from '../../store/padMode'
import { oldPadHeld, watchMainOrView } from '../../store/mainOrView'
import { useNewcomer } from '../../newcomer/useNewcomer'
import { useTutorial } from '../../store/useTutorial'
import { openFreeView, pressView, useViewToggle } from '../../store/viewToggle'
import { recall } from '../../store/padMode'
import { closeFollow, following, openFollow } from '../../store/followView'
import { useHyperspace } from '../../store/useHyperspace'
import { placeSpawn } from '../../store/fixtures/placeSpawn'
import '../../store/placeSession'
import '../../store/hotbarPlace'

const S = () => useCyberspace.getState()
const TRANSIT = { previousId: 'e'.repeat(64), fromHeight: 3, plane: 0 } as never
const IDLE_RUN = { progress: null, hosaka: false, path: null, error: null, boarding: false }
const flush = async (): Promise<void> => { for (let i = 0; i < 6; i++) await Promise.resolve() }

type El = ReactElement<Record<string, unknown> & { className?: string; children?: ReactNode }>

/** Every element `draw` returns (its own, not its children components'), its hooks run inside a render. */
function tree(draw: () => ReactNode): El[] {
  let out: ReactNode = null
  renderToString(createElement(() => { out = draw(); return null }))
  const all: El[] = []
  const walk = (n: ReactNode): void => {
    if (Array.isArray(n)) { n.forEach(walk); return }
    if (!isValidElement(n)) return
    all.push(n as El)
    walk((n as El).props.children)
  }
  walk(out)
  return all
}
const classes = (els: El[]): string[] => els.map((x) => String(x.props.className ?? '')).filter(Boolean)
/** The old pad's parts: the zoom keys, the globe and cube, the 2^n hub (as historyKeepsMain.test.tsx reads them). */
const oldPadParts = (): string[] => classes(tree(() => TouchControls())).filter((c) => /touchpad__hub|touchpad__key--(earth|cube|zoomout|zoomin|region)\b/.test(c))
const html = (C: ComponentType): string => renderToString(createElement(C))
const count = (markup: string, re: RegExp): number => (markup.match(re) ?? []).length

const JOB = { action: 'ride', stage: 'computing', jobId: 'j1' }
const PROGRESS = { done: 12, total: 35, etaMs: 95_000, price: null } as never
/** The mode's own class on the row's mode button. */
const FACE = { go: 'terraindock__btn--go', view: 'terraindock__btn--viewing' } as const

const settled = async (mode: string): Promise<void> => {
  for (let i = 0; i < 40; i++) { await flush(); if (currentPadMode() === mode && !useRideFrom.getState().over) return; await new Promise((r) => setTimeout(r, 0)) }
}
/** What App draws at the bottom (App.tsx): the old pad, or the mode's. */
const drawsPad = (): boolean => padShows({ open: true, menuCrowded: false, held: oldPadHeld(), ride: rideScreenNow() })
/** The old HOP pad on screen: App draws the pad and it is neither GO's nor VIEW's. */
const oldPadUp = (): boolean => drawsPad() && currentPadMode() === 'hop'

const board = (): void => { useCyberspace.setState({ transit: TRANSIT }) }
const hosaka = (progress = 0.34): void => {
  useCyberspace.setState({ cloud: { ...S().cloud, status: 'computing', progress, job: { ...JOB, pubkey: S().identity.pubkey } as never } })
}
const hosakaOff = { status: 'idle', progress: null, job: null, rideError: null } as const
/** completeRide's landing: at the stop, off the boarding. */
const land = (): void => {
  const at = { ...S().position, x: S().position.x + 500n }
  useCyberspace.setState({ transit: null, position: at, cursor: { ...at }, anchor: { ...at }, cloud: { ...S().cloud, ...hosakaOff } })
  useRideRun.setState(IDLE_RUN)
}
function rideOver(): void {
  useRideRun.setState(IDLE_RUN)
  useCyberspace.setState({ transit: null, cloud: { ...S().cloud, ...hosakaOff } })
}

let stop: (() => void) | null = null
/** A ride takes longer than the watcher waits between two openings of GO (mainOrView RETRY_MS): the clock goes on. */
let late = 0
const realNow = Date.now.bind(Date)
const later = (): void => { late += 5000 }
vi.spyOn(Date, 'now').mockImplementation(() => realNow() + late)

beforeEach(async () => {
  await placeSpawn()
  useNewcomer.setState({ record: { seen: [] } })
  useTutorial.setState({ active: false })
  useHyperspace.setState({ viewOwned: false })
  useViewToggle.setState({ fromMain: false, terrainFrom: null })
  rideOver()
  if (S().focus) S().clearFocus()
  published.n = 0
  later()
  stop = watchMainOrView(() => Promise.resolve())
  await settled('terrain')
  closeFollow()
  await flush()
  expect(currentPadMode()).toBe('terrain')
})

afterEach(async () => {
  rideOver()
  await flush()
  stop?.()
  stop = null
  if (useTerrain.getState().active) void useTerrain.getState().exit()
  if (S().walking) useWalk.getState().exit()
  expect(published.n).toBe(0)
})

/** The three ways a ride runs, each as the app starts it. */
const RIDES = {
  'HOSAKA computes it': () => { board(); hosaka() },
  'proved here': () => { board(); useRideRun.setState({ progress: PROGRESS }); rideLook() },
  'only boarded': board,
  'HOSAKA, chained from a stop (no boarding)': () => hosaka(),
} as const
/** startRide's end: the ride's own look goes with the ride. */
const lookOff = (): void => { if (S().focus?.label === RIDE_LOOK_LABEL && !S().viewing()) { useHyperspace.setState({ viewOwned: false }); S().clearFocus() } }
/** The ways a ride ends. */
const ENDS = {
  'it lands': () => { land(); lookOff() },
  'CANCEL, nothing paid': () => { if (S().cloud.job) useCyberspace.setState({ cloud: { ...S().cloud, status: 'awaiting_payment', job: { ...JOB, stage: 'awaiting_payment' } as never } }); endRide(); useRideRun.setState(IDLE_RUN); lookOff() },
  'CANCEL on a paid ride, then EXIT': () => { endRide(); useRideRun.setState(IDLE_RUN); lookOff(); if (S().transit) endRide() },
  'HOSAKA fails and you leave the line': () => { useCyberspace.setState({ cloud: { ...S().cloud, status: 'error', job: { ...JOB } as never, rideError: 'no' } }); useRideRun.setState(IDLE_RUN); lookOff(); if (S().transit) endRide() },
} as const

for (const from of ['go', 'view'] as const) {
  describe(`ridden from ${from === 'go' ? 'GO' : 'VIEW behind you'}`, () => {
    for (const [how, ride] of Object.entries(RIDES)) {
      it(`${how}: its own row, hotbar and controls, at rest, and none of the old pad`, async () => {
        if (from === 'view') { expect(openFollow()).toBe(true); await flush() }
        // The row as the mode has it, the walk's STOP aside.
        const before = html(TerrainDock)
        expect(before).toContain(FACE[from])
        ride()
        await flush()
        expect(currentPadMode()).toBe('hop')
        expect(rideScreenNow()).toBe('home')
        // GO closing took nothing of the ride with it.
        expect(rideNow()).toBe(true)
        expect(oldPadUp()).toBe(false)
        const hud = html(RideDock)
        // GO's own layer, so GO's own measures place it; the row in it is GO's to the letter.
        expect(hud).toMatch(new RegExp(`class="terrainview is-riding${from === 'view' ? ' is-behind' : ''}"`))
        const bare = (row: string): string => row.replace(/<span class="terraindock__cell terraindock__cell--stop">.*?<\/span>(?=<)/, '')
        expect(hud).toContain(bare(before))
        expect(count(hud, /class="terrain-slot[ "]/g)).toBe(9)
        expect(hud.includes('terrain-hotbar--view')).toBe(from === 'view')
        for (const tool of ['place', 'smash', 'survey']) expect(hud).toMatch(new RegExp(`<button[^>]*terrain-act--${tool}[^>]*disabled`))
        // SMASH as MAIN has it (owner, 2026-12-26): only with the Hammer, the Compiler or the pod in hand, its place kept.
        const hand = useTerrain.getState().inventory
        useTerrain.setState({ inventory: { ...emptyInventory(), slot: 4 } })
        expect(html(RideDock)).toMatch(/<span class="terrain-tools__slot terrain-tools__slot--smash"><button[^>]*class="terrain-act terrain-act--smash is-away"[^>]*disabled/)
        const tools = withPod(withHammer(emptyInventory()))
        for (const id of [HAMMER_ID, POD_ID]) {
          useTerrain.setState({ inventory: { ...tools, slot: tools.hotbar.indexOf(id) } })
          expect(html(RideDock)).toMatch(/<button[^>]*class="terrain-act terrain-act--smash"[^>]*disabled/)
        }
        useTerrain.setState({ inventory: hand })
        const pad = html(RidePad)
        expect(pad).toContain('walkstick-home')
        for (const key of ['jump', 'down']) expect(pad).toMatch(new RegExp(`<button[^>]*touchpad__key--${key}[^>]*disabled`))
        for (const word of ['RECALL', 'TERRAIN', 'MODES', 'STOP', 'CONTROLS']) expect(hud + pad).not.toContain(word)
        // CHAT: one button, the row's (its word hidden there), never the star and GOAL group.
        const chat = html(ChatDock)
        expect(chat).toContain('chatdock__chip')
        expect(chat).not.toContain('goalgroup')
      })
      for (const [ends, end] of Object.entries(ENDS)) {
        it(`${how}, then ${ends}: ${from === 'go' ? 'GO' : 'VIEW behind you'} again, and never the old pad between`, async () => {
          if (from === 'view') { openFollow(); await flush() }
          ride()
          await flush()
          expect(rideNow()).toBe(true)
          later()
          const seen: boolean[] = []
          const offs = [useCyberspace, useRideRun, useTerrain].map((st) => (st as { subscribe: (l: () => void) => () => void }).subscribe(() => seen.push(oldPadUp())))
          end()
          seen.push(oldPadUp())
          await settled('terrain')
          offs.forEach((off) => off())
          expect(currentPadMode()).toBe('terrain')
          expect(following()).toBe(from === 'view')
          expect(rideScreenNow()).toBe('off')
          expect(html(RideDock)).toBe('')
          expect(seen).not.toContain(true)
          expect(oldPadParts()).toEqual([])
          expect(html(TerrainDock)).toContain(FACE[from])
        })
      }
    }
  })
}

describe('ridden from a free VIEW', () => {
  const intoView = async (): Promise<void> => { expect(openFreeView()).toBe('view'); await flush(); expect(useRideFrom.getState().from).toBe('free') }

  for (const [how, ride] of Object.entries(RIDES)) {
    it(`${how}: VIEW's own HUD through it and after it`, async () => {
      await intoView()
      // BOARD and RIDE bring the camera home first (HyperspacePanel boardFromAnywhere).
      returnToAvatarForRide()
      ride()
      await flush()
      expect(currentPadMode()).toBe('view')
      expect(rideScreenNow()).toBe('view')
      expect(rideNow()).toBe(true)
      expect(html(RideDock)).toBe('')
      const mid = html(TouchControls)
      expect(mid).toContain('terraindock--view')
      expect(mid).toContain('nudgebtn')
      expect(mid).toContain('RECALL')
      expect(mid).not.toContain('STOP')
      land()
      await flush()
      expect(currentPadMode()).toBe('view')
      expect(S().cursor).toEqual(S().position)
      expect(html(TouchControls)).toContain('terraindock--view')
    })
  }

  it('RECALL goes back to the ride, never refused, and the round goes on as ever', async () => {
    await intoView()
    board()
    await flush()
    recall()
    expect(rideScreenNow()).toBe('home')
    expect(html(RideDock)).toContain(FACE.view)
    expect(S().transit).not.toBe(null)
    pressView()
    expect(html(RideDock)).toContain(FACE.go)
    pressView()
    expect(currentPadMode()).toBe('view')
  })
})

describe('a look at a block is no mode of yours', () => {
  it('BOARD from a look over GO: GO\'s HUD, no pad and no GO opening for the moment it is asked', async () => {
    S().viewAt({ x: 5n, y: 5n, z: 5n }, 0, 'BLOCK 9')
    useHyperspace.setState({ viewOwned: true })
    await flush()
    expect(currentPadMode()).toBe('view')
    expect(useRideFrom.getState().from).toBe('go')
    returnToAvatarForRide()
    useRideRun.setState({ boarding: true })
    await flush()
    expect(currentPadMode()).toBe('hop')
    expect(rideScreenNow()).toBe('home')
    expect(oldPadUp()).toBe(false)
    expect(html(RideDock)).toContain(FACE.go)
    // Refused: GO.
    later()
    useRideRun.setState({ boarding: false, error: 'no' })
    await settled('terrain')
    expect(currentPadMode()).toBe('terrain')
  })
})

describe('the ride\'s bar', () => {
  it('its words, its progress and CANCEL, whichever HUD is under it', async () => {
    board()
    hosaka()
    await flush()
    const bar = html(RideBarLine)
    expect(bar).toMatch(/hyperbar__label[^>]*>HOSAKA<span class="hyperbar__pct">34(<!-- -->)?%/)
    expect(bar).toContain('scaleX(0.34)')
    // The whole sentence is for a screen reader only.
    expect(bar).toMatch(/sr-only" role="status">Riding via HOSAKA 34%: HOSAKA is computing the proof</)
    expect(bar).toMatch(/hyperbar__end[^>]*>CANCEL/)
    pressView()
    expect(rideScreenNow()).toBe('view')
    expect(html(RideBarLine)).toBe(bar)
    // No share known: a light along the bar, and no number.
    useCyberspace.setState({ cloud: { ...S().cloud, progress: null } })
    expect(html(RideBarLine)).toContain('hyperbar__track is-unknown')
    expect(html(RideBarLine)).not.toContain('hyperbar__pct')
    rideOver()
    useRideRun.setState({ progress: PROGRESS, path: { fromHeight: 1, toHeight: 850000 } })
    expect(html(RideBarLine)).toMatch(/hyperbar__label[^>]*>#850000<span class="hyperbar__pct">32(<!-- -->)?%/)
    expect(html(RideBarLine)).toContain('block 12 of 35')
  })

  it('boarded: says so with no instruction line; why a ride failed is the card\'s to say, once', () => {
    board()
    expect(html(RideBarLine)).toMatch(/>BOARDED<.*EXIT/)
    expect(html(RideBarLine)).not.toContain('PICK A BLOCK')
    useRideRun.setState({ error: 'The signer refused' })
    expect(html(RideBarLine)).not.toContain('The signer refused')
    expect(html(RideBarLine)).toMatch(/>BOARDED<.*EXIT/)
  })

  it('in the tutorial it is the tour\'s own bar, whatever pad the tutorial has, and never both', () => {
    board()
    pad.everywhere = true
    try {
      expect([html(HyperspaceBar) !== '', html(RideBarLine) !== '']).toEqual([false, true])
      useTutorial.setState({ active: true })
      expect([html(HyperspaceBar) !== '', html(RideBarLine) !== '']).toEqual([true, false])
      expect(html(HyperspaceBar)).toContain('EXIT')
      expect(html(RideDock)).toBe('')
    } finally { pad.everywhere = false; useTutorial.setState({ active: false }) }
  })
})
