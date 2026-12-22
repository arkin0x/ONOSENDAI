/**
 * placeUnify.test.tsx - one PLACE for everything placed (owner, 2026-12-18: "The place mechanics and overlay should be
 * the same everywhere ... I'm still unable to toggle between Go and View with the Go button on the top right. That
 * needs to work too"; and "This nudge button needs to be on the top left of the place panel in any place mode/for any
 * place item, be it a chest, shard, message, blueprint, etc. ... PLACE should be the same for all things"):
 *   1. the GO/VIEW toggle over the cards takes every flow across, both ways, and is never refused: a message, a chest
 *      and a blueprint from MAKE, a shard from SHARDS, the workshop's PLACE IT, a seed, a shard aimed into a chest,
 *      MOVE, EDIT and ADD; off only while it is sent, on a ride, or while SELECT picks a portal's far end;
 *   2. each flow's way back on CANCEL (the bag again, the workshop on the model, the chest's composer) and DONE survives
 *      the crossing, whichever side it ends on;
 *   3. the hotbar stands under VIEW's cards whatever lined them up (store/hotbarPlace.ts placingOverBar);
 *   4. NUDGE on the cards (hud/PlaceNudge.tsx): its arrows step the placement in GO and in VIEW; zoom, Earth,
 *      cyberspace and the region picker take it into VIEW from GO and then act there (ruled 2026-12-18, D1).
 *
 * The mode machine is the app's whole: VIEW and MAIN are stood in for as in placeToggle.test.tsx (pressView swaps them as
 * the button does, with TERRAIN's own refusal), and the rest is real. Nothing is signed or sent.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { window?: unknown }).window ??= globalThis
;(globalThis as { addEventListener?: unknown }).addEventListener ??= () => {}
;(globalThis as { removeEventListener?: unknown }).removeEventListener ??= () => {}
if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
    key: () => null,
    get length() { return mem.size },
  }
}
vi.mock('../../terrain/HeldCompiler', () => ({ HeldCompiler: () => null }))
vi.mock('../../terrain/HeldShard', () => ({ HeldShard: () => null }))

// The one placing layout fits, or not (a short screen on its side: terrain/placingLayout.ts).
const layout = vi.hoisted(() => ({ fits: true }))
vi.mock('../../terrain/placingLayout', async (orig) => ({ ...(await orig<typeof import('../../terrain/placingLayout')>()), usePlacingLayout: () => layout.fits }))
// Mounted with no layout (test/elementRoot.ts): the HUD's covers and guards measure nothing.
vi.mock('../../hooks/useCover', async (orig) => ({ ...(await orig<typeof import('../../hooks/useCover')>()), useCover: () => () => {}, useGuard: () => () => {} }))
// A blueprint's record read as good (lib/blueprint/format.ts), for PUT IN A CHEST's card.
const bpRead = vi.hoisted(() => ({ ok: false }))
vi.mock('../../lib/blueprint/format', async (orig) => {
  const real = await orig<typeof import('../../lib/blueprint/format')>()
  return { ...real, readRecord: ((r: never) => (bpRead.ok ? {} : real.readRecord(r))) as typeof real.readRecord }
})
const pad = vi.hoisted(() => ({ mode: 'terrain' as string, viewZoom: 0, press: (): string => 'terrain' }))
const reopened = vi.hoisted(() => ({ views: [] as Array<{ tab: string }> }))
vi.mock('../padMode', async (orig) => {
  const real = await orig<typeof import('../padMode')>()
  const { useBuilder } = await import('../useBuilder')
  return {
    ...real,
    currentPadMode: () => pad.mode,
    switchMode: (to: string) => { if (to === 'build') useBuilder.getState().enter('build'); else pad.mode = to },
    enterTerrainMode: () => { pad.press(); return pad.mode === 'terrain' },
  }
})
vi.mock('../viewToggle', async (orig) => ({ ...(await orig<typeof import('../viewToggle')>()), pressView: () => pad.press(), openFreeView: () => { pad.press(); return pad.mode } }))
vi.mock('../../hooks/useMouseLock', async (orig) => ({
  ...(await orig<typeof import('../../hooks/useMouseLock')>()),
  mouseLocked: () => false,
  freeMouse: () => {},
  recapture: () => true,
  recaptureSoon: () => false,
}))
vi.mock('../modeOrder', async (orig) => ({ ...(await orig<typeof import('../modeOrder')>()), customModesApply: () => true }))
// The bag coming back (terrain/bagOpen.ts reopenBagLater): noted, as the bag's own component would open it.
vi.mock('../../terrain/bagOpen', async (orig) => ({
  ...(await orig<typeof import('../../terrain/bagOpen')>()),
  reopenBagLater: (view: { tab: string }) => { reopened.views.push(view) },
}))

import { createElement } from 'react'
import { mount } from '../../test/elementRoot'
import { setTerrainSession, useTerrain, type TerrainSession } from '../useTerrain'
import { emptyInventory, type Inventory } from '../../lib/terrain/terrainDb'
import { withHeld, type HeldEntry } from '../../lib/terrain/hotbarSlots'
import { terrainCursor } from '../../lib/terrain/terrainCursor'
import { placeHeldFromMain, placeHeldFromView, placingOverBar, useHotbarReturn } from '../hotbarPlace'
import { mainPlacing } from '../mainPlace'
import { placedPointNow, placeToggleOff, placeToggleWay, togglePlacing } from '../placeToggle'
import { setPlaceCrossing } from '../placeCrossing'
import { usePlacing } from '../placeSession'
import { useWorkshop } from '../useWorkshop'
import { useShards, type ChestDraft } from '../useShards'
import { useBuilder } from '../useBuilder'
import { donePlacing, useStash } from '../../hud/stash'
import { useCyberspace } from '../useCyberspace'
import { useViewToggle } from '../viewToggle'
import { useBagOpen } from '../../terrain/bagOpen'
import { placeFromBag, putBlueprintInChestFromBag } from '../../terrain/bagPlace'
import { terrainKeys } from '../../terrain/TerrainView'
import { terrainInput } from '../../terrain/terrainInput'
import { TouchControls } from '../../hud/TouchControls'
import { usePortalDraft } from '../portalDraft'
import { useNudge } from '../nudge'
import { useRegion } from '../useRegion'
import { EARTH_SCALE_EXP } from '../../lib/hyperspace/interest'
import { MAX_SCALE_EXP, type Position } from '../../lib/space'
import { PlaceNudgeButton, PlaceNudgePad, nudgeRegion, nudgeZoom } from '../../hud/PlaceNudge'
import { stepCursor } from '../cursorStep'

const lantern: HeldEntry = { kind: 'shard', id: 'lantern-1', name: 'Lantern' }
const beacon: HeldEntry = { kind: 'shard', id: 'beacon-1', name: 'Beacon' }
const origin = { x: 1000n, y: 2000n, z: 3000n }
const at = (c: [number, number, number]): Position => ({ x: origin.x + BigInt(c[0]), y: origin.y + BigInt(c[1]), z: origin.z + BigInt(c[2]) })
const tri = { unit: 0, extent: 4, mode: 'solid', vertices: [{ p: [0, 0, 0], c: [1, 1, 1] }, { p: [1, 0, 0], c: [1, 1, 1] }, { p: [0, 1, 0], c: [1, 1, 1] }], faces: [[0, 1, 2]], up: false, spin: 0 }
const chestDraft: ChestDraft = { name: 'Gift', lock: null, requires: '', contents: [{ kind: 'shard', shardId: 'lantern-1' } as never] }

/** A block in slot 2, the beacon in slot 3, the lantern in slot 5 (chosen), the rest empty. */
function bar(): Inventory {
  const inv = { ...emptyInventory(), hotbar: [1000, 5, 0, 0, 0, 0, 0, 0, 0], counts: { 5: 3 }, compiler: 'made' as const }
  return withHeld(withHeld(inv, beacon, 2), lantern, 4)
}

/** Let the subscribers' microtasks and the toggle's frames run. */
const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 40))

let you: Position
let openedWorkshop: Array<string | undefined>
const realOpenWorkshop = useWorkshop.getState().openWorkshop

beforeEach(() => {
  const cs = useCyberspace.getState()
  setTerrainSession({ owner: cs.identity.pubkey || 'local', plane: cs.plane, kept: 'memory', db: null, pending: new Map(), ready: new Promise(() => {}), world: { origin, blockCs: () => 0 } } as unknown as TerrainSession)
  openedWorkshop = []
  useWorkshop.setState({ shards: [{ id: 'lantern-1', name: 'Lantern', ...tri } as never, { id: 'beacon-1', name: 'Beacon', ...tri } as never], openWorkshop: (id?: string) => { openedWorkshop.push(id) } })
  useShards.setState({ pending: null, placedLast: null, deployStatus: 'idle', deployInto: null, workshopBack: null, chestBack: null })
  useTerrain.setState({ inventory: bar(), message: null, active: true, sheet: false })
  useBagOpen.setState({ forSlot: false, pick: null, lastFill: null, tab: 'resources', returnTo: null })
  useStash.getState().close()
  useStash.setState({ doneTo: null, returnToChest: false })
  useBuilder.setState({ itemDraft: null } as never)
  usePortalDraft.setState({ selecting: null })
  useNudge.setState({ open: false })
  useRegion.getState().exit()
  reopened.views = []
  terrainCursor.hit = { cell: [1, 2, 3], normal: [0, 1, 0], distance: 2 }
  terrainCursor.air = null
  terrainCursor.ahead = [0, 0, 3]
  terrainCursor.eye = null
  you = at([1, 3, 1])
  useCyberspace.setState({ walking: false, position: you, cursor: { ...you }, focus: null, placeAim: null, scaleExp: 0, buildStep: null, buildExact: false, buildSettle: null, transit: null })
  pad.mode = 'terrain'
  pad.viewZoom = 0
  pad.press = () => {
    const s = useCyberspace.getState()
    if (pad.mode === 'terrain') {
      pad.mode = 'view'
      useTerrain.setState({ active: false })
      useCyberspace.setState({ focus: { position: { ...s.position }, plane: s.plane, label: 'VIEW', drive: true, view: true }, cursor: { ...s.position }, scaleExp: pad.viewZoom })
      useViewToggle.setState({ fromMain: true, terrainFrom: null })
    } else {
      pad.mode = 'terrain'
      useCyberspace.setState({ focus: null, cursor: { ...s.position }, scaleExp: 0 })
      useTerrain.setState({ active: true })
      useViewToggle.setState({ fromMain: false, terrainFrom: null })
    }
    return pad.mode
  }
})
afterEach(() => {
  setPlaceCrossing(null)
  useShards.setState({ deployStatus: 'idle' })
  useShards.getState().cancelDeploy()
  useBuilder.setState({ active: false, quiet: false, via: null, leftAvatar: false, scrub: null })
  useHotbarReturn.setState({ on: false, terrainFrom: null })
  useStash.getState().close()
  useCyberspace.setState({ placeAim: null, focus: null, spectate: null, exploreIndex: null, transit: null })
  useWorkshop.setState({ openWorkshop: realOpenWorkshop })
  usePlacing.setState({ fromMain: false })
  useNudge.setState({ open: false })
  layout.fits = true
  bpRead.ok = false
  terrainInput.action = null
  useRegion.getState().exit()
  setTerrainSession(null)
  terrainCursor.hit = null
  terrainCursor.ahead = null
})

async function toggle(): Promise<void> {
  await togglePlacing()
  await settle()
}

/** In VIEW first, as the VIEW button opens it from MAIN. */
function inView(): void {
  pad.press()
  expect(pad.mode).toBe('view')
}

/** The cards up over MAIN with the toggle to VIEW lit. */
function expectGo(): void {
  expect(pad.mode).toBe('terrain')
  expect(mainPlacing()).toBe(true)
  expect(placeToggleWay()).toBe('view')
  expect(placingOverBar()).toBe(true)
}

/** VIEW's placing session with the toggle back to GO lit, and VIEW's hotbar under the cards. */
function expectView(): void {
  expect(pad.mode).toBe('view')
  expect(mainPlacing()).toBe(false)
  const b = useBuilder.getState()
  expect(b.active && b.quiet).toBe(true)
  expect(placeToggleWay()).toBe('go')
  expect(placingOverBar()).toBe(true)
}

/**
 * Across and back twice from where it started, the very placement lined up all the while, the placed point kept;
 * ends on the side it started on, or the other with `endOther`.
 */
async function crossBothWays(endOther = false): Promise<void> {
  const p = useShards.getState().pending
  expect(p).not.toBeNull()
  const startedGo = mainPlacing()
  for (let i = 0; i < (endOther ? 3 : 4); i++) {
    const point = placedPointNow()
    expect(placeToggleWay()).not.toBeNull()
    await toggle()
    expect(useShards.getState().pending).toBe(p)
    expect(placedPointNow()).toEqual(point)
    if (mainPlacing() === startedGo) { if (startedGo) expectGo(); else expectView() }
    else if (startedGo) expectView()
    else expectGo()
  }
}

describe('1 and 2. every flow crosses both ways, and its way back survives the crossing', () => {
  it('a message from MAKE, in GO: across and back, then CANCEL in VIEW brings MAKE back', async () => {
    expect(placeFromBag('make', () => { useShards.getState().startDeployMessage('meet at the fountain'); return null })).toBeNull()
    await settle()
    expectGo()
    await crossBothWays(true)
    expectView()
    // Not the hotbar's own placement: no hotbar way home, and VIEW again stays VIEW-from-MAIN.
    expect(useHotbarReturn.getState().on).toBe(false)
    expect(useViewToggle.getState().fromMain).toBe(true)
    useShards.getState().cancelDeploy(true)
    await settle()
    expect(useShards.getState().pending).toBeNull()
    expect(reopened.views.map((v) => v.tab)).toEqual(['make'])
  })

  it('a chest from MAKE, in VIEW: across and back, then CANCEL in GO brings MAKE back', async () => {
    inView()
    expect(placeFromBag('make', () => { useShards.getState().startPlaceChest(); return null })).toBeNull()
    await settle()
    expect(useShards.getState().pending?.type).toBe('chest')
    expectView()
    await crossBothWays(true)
    expectGo()
    useShards.getState().cancelDeploy(true)
    await settle()
    expect(reopened.views.map((v) => v.tab)).toEqual(['make'])
  })

  it('a shard from SHARDS and a blueprint from BLUEPRINTS: across and back, CANCEL brings that tab back', async () => {
    expect(placeFromBag('shards', () => { useShards.getState().startDeployShard('beacon-1'); return null })).toBeNull()
    await settle()
    await crossBothWays()
    useShards.getState().cancelDeploy(true)
    await settle()
    expect(reopened.views.map((v) => v.tab)).toEqual(['shards'])

    inView()
    expect(placeFromBag('blueprints', () => { useShards.getState().startDeployBlueprint({ key: 'bp-1', name: 'Shed', source: 'mine', record: {} } as never); return null })).toBeNull()
    await settle()
    expect(useShards.getState().pending?.type).toBe('blueprint')
    await crossBothWays(true)
    useShards.getState().cancelDeploy(true)
    await settle()
    expect(reopened.views.map((v) => v.tab)).toEqual(['shards', 'blueprints'])
  })

  it('the workshop\'s PLACE IT: across and back, then CANCEL in VIEW opens the workshop on the model', async () => {
    useShards.getState().startDeployShard('lantern-1', 'workshop')
    await settle()
    expectGo()
    await crossBothWays(true)
    expectView()
    useShards.getState().cancelDeploy(true)
    await settle()
    expect(openedWorkshop).toEqual(['lantern-1'])
  })

  it('the workshop\'s PLACE IT placed, then DONE after the crossing: the workshop on the model', async () => {
    inView()
    useShards.getState().startDeployShard('lantern-1', 'workshop')
    await settle()
    expectView()
    await crossBothWays(true)
    expectGo()
    // Placed: AGAIN's copy lined up, DONE's way back noted.
    const again = { ...useShards.getState().pending! }
    useShards.setState({ deployStatus: 'done', pending: again, placedLast: { pending: again, settings: {}, step: 0, spot: 'x', count: 1 } as never })
    await settle()
    expect(useStash.getState().doneTo).toEqual({ to: 'workshop', shardId: 'lantern-1' })
    await toggle()
    expectView()
    donePlacing()
    await settle()
    expect(useShards.getState().pending).toBeNull()
    expect(openedWorkshop).toEqual(['lantern-1'])
  })

  it('a shard aimed into a chest: across and back, then CANCEL gives the chest back to its composer', async () => {
    useStash.getState().aimIntoChest(chestDraft, 0)
    await settle()
    expect(useShards.getState().pending).toMatchObject({ type: 'shard', intoChest: { contentIndex: 0 } })
    expectGo()
    await crossBothWays(true)
    expectView()
    useShards.getState().cancelDeploy(true)
    await settle()
    expect(useStash.getState().chest).toBe(true)
    expect((useBuilder.getState() as unknown as { itemDraft: { type: string; name: string } | null }).itemDraft).toMatchObject({ type: 'chest', name: 'Gift' })
  })

  it('a seed: across and back, never refused', async () => {
    useShards.getState().startDeploySeed({ text: 'SEEDO', caps: {}, scale: 0, title: 'Fern' } as never)
    await settle()
    expectGo()
    await crossBothWays()
    useShards.getState().cancelDeploy(true)
    await settle()
    expect(useShards.getState().pending).toBeNull()
    expect(pad.mode).toBe('terrain')
  })

  it('MOVE and EDIT, which open in VIEW on the thing itself: to GO and back, CANCEL leaves the side it ended on', async () => {
    inView()
    useShards.setState({ pending: { type: 'message', text: 'meet at the fountain', move: { eventId: 'm-1' } } as never, deployStatus: 'idle' })
    await settle()
    expectView()
    await crossBothWays(true)
    expectGo()
    useShards.getState().cancelDeploy(true)
    await settle()
    expect(useShards.getState().pending).toBeNull()
    expect(pad.mode).toBe('terrain')

    inView()
    useShards.setState({ pending: { type: 'shard', shardId: 'lantern-1', edit: { eventId: 'e-1' } } as never, deployStatus: 'idle' })
    await settle()
    expectView()
    await crossBothWays()
    expectView()
    useShards.getState().cancelDeploy(true)
    await settle()
    expect(useShards.getState().pending).toBeNull()
    expect(useBuilder.getState().active).toBe(false)
    expect(pad.mode).toBe('view')
  })

  it('ADD into a door\'s room: the room\'s height goes across with it, both ways', async () => {
    inView()
    useShards.getState().startDeployShard('lantern-1')
    await settle()
    expectView()
    useShards.setState({ deployInto: 9 })
    await toggle()
    expectGo()
    expect(useShards.getState().deployInto).toBe(9)
    await toggle()
    expectView()
    expect(useShards.getState().deployInto).toBe(9)
    // CANCEL keeps the room for what goes in next, as before; the session ended, the height goes with it.
    useShards.getState().cancelDeploy(true)
    await settle()
    expect(useShards.getState().deployInto).toBe(9)
    useBuilder.getState().exit()
    expect(useShards.getState().deployInto).toBeNull()
  })

  it('the hotbar\'s own placement still goes home its own way', async () => {
    inView()
    useShards.getState().startDeployShard('beacon-1')
    await settle()
    expect(useHotbarReturn.getState().on).toBe(false)
    await toggle()
    expectGo()
    await toggle()
    expectView()
    expect(useHotbarReturn.getState().on).toBe(false)
  })
})

describe('1. the toggle is never refused: off only while it cannot cross, and says why', () => {
  it('sending, on a ride, and SELECT picking a portal\'s far end', async () => {
    useShards.getState().startDeployShard('beacon-1')
    await settle()
    expect(placeToggleWay()).toBe('view')
    expect(placeToggleOff()).toBeNull()
    useShards.setState({ deployStatus: 'working' })
    expect(placeToggleWay()).toBeNull()
    expect(placeToggleOff()).toMatch(/Sending/)
    useShards.setState({ deployStatus: 'idle' })
    useCyberspace.setState({ transit: {} as never })
    expect(placeToggleWay()).toBeNull()
    expect(placeToggleOff()).toMatch(/ride/)
    useCyberspace.setState({ transit: null })
    usePortalDraft.setState({ selecting: {} as never })
    expect(placeToggleWay()).toBeNull()
    expect(placeToggleOff()).toMatch(/portal/)
    usePortalDraft.setState({ selecting: null })
    expect(placeToggleWay()).toBe('view')
    // A press while off does nothing at all: nothing said, nothing moved.
    useShards.setState({ deployStatus: 'working' })
    await toggle()
    expect(useTerrain.getState().message).toBeNull()
    expectGoish()
    useShards.setState({ deployStatus: 'idle' })
  })
})

function expectGoish(): void {
  expect(pad.mode).toBe('terrain')
  expect(mainPlacing()).toBe(true)
}

describe('4. NUDGE on the cards (hud/PlaceNudge.tsx)', () => {
  it('in GO its arrows step the placement there; zoom, Earth, cyberspace and region take it to VIEW first', async () => {
    useShards.getState().startDeployMessage('hello')
    await settle()
    expectGo()
    const p0 = placedPointNow()
    stepCursor('up')
    expectGoish()
    expect(placedPointNow()).not.toEqual(p0)
    const p1 = placedPointNow()

    await nudgeZoom(1)
    await settle()
    expectView()
    expect(useCyberspace.getState().scaleExp).toBe(pad.viewZoom + 1)
    expect(placedPointNow()).toEqual(p1)

    await toggle()
    expectGo()
    await nudgeZoom('earth')
    await settle()
    expectView()
    expect(useCyberspace.getState().scaleExp).toBe(EARTH_SCALE_EXP)

    await toggle()
    expectGo()
    await nudgeZoom('cube')
    await settle()
    expectView()
    expect(useCyberspace.getState().scaleExp).toBe(MAX_SCALE_EXP)

    await toggle()
    expectGo()
    await nudgeRegion()
    await settle()
    expectView()
    expect(useRegion.getState().active).toBe(true)
  })

  it('in VIEW every key acts in place: the zooms, the reset to 2^0, and the region on and off', async () => {
    inView()
    useShards.getState().startDeployMessage('hello')
    await settle()
    expectView()
    await nudgeZoom(2)
    expect(useCyberspace.getState().scaleExp).toBe(2)
    await nudgeZoom(-1)
    expect(useCyberspace.getState().scaleExp).toBe(1)
    await nudgeZoom('reset')
    expect(useCyberspace.getState().scaleExp).toBe(0)
    await nudgeRegion()
    expect(useRegion.getState().active).toBe(true)
    await nudgeRegion()
    expect(useRegion.getState().active).toBe(false)
    expectView()
  })

  it('while it is being sent, a GO zoom does nothing', async () => {
    useShards.getState().startDeployMessage('hello')
    await settle()
    useShards.setState({ deployStatus: 'working' })
    await nudgeZoom(1)
    await settle()
    expectGoish()
    expect(useCyberspace.getState().scaleExp).toBe(0)
    useShards.setState({ deployStatus: 'idle' })
  })

  it('the button opens and shuts the pad; the pad shows VIEW\'s keys; both stay open across the toggle, and shut with the cards', async () => {
    useShards.getState().startDeployMessage('hello')
    await settle()
    const btn = await mount(createElement(PlaceNudgeButton))
    const goPad = await mount(createElement(PlaceNudgePad, { inView: false }))
    expect(goPad.all().length).toBe(0)
    // A keyboard's or a screen reader's click (detail 0), as the button's own onClick hears it.
    const click = (): void => { (btn.buttons('NUDGE')[0].props.onClick as (e: unknown) => void)({ stopPropagation: () => {}, nativeEvent: {}, detail: 0 }) }
    click()
    await settle()
    expect(useNudge.getState().open).toBe(true)
    await goPad.unmount()
    const padGo = await mount(createElement(PlaceNudgePad, { inView: false }))
    const cls = padGo.all().find((h) => h.type === 'div')?.props.className as string
    expect(cls).toContain('touchpad touchpad--mode-view touchpad--nudge touchpad--place is-open')
    const keys = padGo.all().filter((h) => h.type === 'button').map((h) => String(h.props.className).match(/touchpad__(key--\w+|hub)/)?.[1])
    expect(keys).toHaveLength(12)
    expect(new Set(keys)).toEqual(new Set(['key--region', 'key--earth', 'key--cube', 'key--up', 'key--away', 'key--down', 'key--left', 'key--toward', 'key--right', 'key--zoomout', 'hub', 'key--zoomin']))
    // GO prints no keyboard letters: none of them steps it there.
    expect(padGo.says('R')).toBe(false)
    await padGo.unmount()
    // Across to VIEW, NUDGE still open; the pad there prints VIEW's keys.
    await toggle()
    expect(useNudge.getState().open).toBe(true)
    const padView = await mount(createElement(PlaceNudgePad, { inView: true }))
    expect(padView.says('Q')).toBe(true)
    expect(padView.says('W')).toBe(true)
    await padView.unmount()
    // The cards gone (the button with them): shut, so the next placement starts clear.
    await btn.unmount()
    expect(useNudge.getState().open).toBe(false)
  })
})

describe('review of #1348', () => {
  /** ADD on a door (its session with the room's height), then the hotbar's PLACE HERE in it, taken to GO. */
  async function addThenHotbarInGo(): Promise<void> {
    inView()
    useBuilder.getState().enter('build')
    useShards.setState({ deployInto: 9 })
    placeHeldFromView(() => {})
    await settle()
    expect(useHotbarReturn.getState().on).toBe(true)
    expectView()
    expect(useShards.getState().deployInto).toBe(9)
    await toggle()
    expectGo()
    expect(useShards.getState().deployInto).toBe(9)
  }

  /** The next placement in MAIN starts at its own height: no room's height left over. */
  async function freshMainPlacementAtItsOwnHeight(): Promise<void> {
    expect(useShards.getState().deployInto).toBeNull()
    if (pad.mode !== 'terrain') pad.press()
    placeHeldFromMain()
    await settle()
    expect(mainPlacing()).toBe(true)
    expect(useShards.getState().deployInto).toBeNull()
    expect(useShards.getState().deployHeight).not.toBe(9)
  }

  it('1. ADD\'s room height goes when the placement ends in GO: CANCEL', async () => {
    await addThenHotbarInGo()
    useShards.getState().cancelDeploy(true)
    await settle()
    expect(useShards.getState().pending).toBeNull()
    await freshMainPlacementAtItsOwnHeight()
  })

  it('1. ADD\'s room height goes when the placement ends in GO: placed, then DONE on AGAIN\'s copy', async () => {
    await addThenHotbarInGo()
    const again = { ...useShards.getState().pending! }
    useShards.setState({ deployStatus: 'done', pending: again, placedLast: { pending: again, settings: {}, step: 0, spot: 'x', count: 1 } as never })
    await settle()
    // AGAIN's copy is still the room's.
    expect(useShards.getState().deployInto).toBe(9)
    donePlacing()
    await settle()
    expect(useShards.getState().pending).toBeNull()
    await freshMainPlacementAtItsOwnHeight()
  })

  it('1. back in VIEW the session holds the height again, and ends it with itself', async () => {
    await addThenHotbarInGo()
    await toggle()
    expectView()
    expect(useShards.getState().deployInto).toBe(9)
    useShards.getState().cancelDeploy(true)
    await settle()
    useBuilder.getState().exit()
    expect(useShards.getState().deployInto).toBeNull()
  })

  it('4. a slot chosen never ends a placement lined up elsewhere, in VIEW or in GO: a cashu message keeps its token', async () => {
    inView()
    useShards.getState().startDeployMessage('cashuAeyJ0b2tlbiI6W119 for you', 'cashu')
    await settle()
    expectView()
    const p = useShards.getState().pending
    const pick = (i: number): void => { useTerrain.getState().selectSlot(i) }
    pick(2) // the beacon, a shard
    pick(1) // a block
    pick(4) // the lantern
    await settle()
    expect(useShards.getState().pending).toBe(p)
    expect(useShards.getState().pending).toMatchObject({ type: 'message', cashu: true, text: 'cashuAeyJ0b2tlbiI6W119 for you' })
    await toggle()
    expectGo()
    pick(2)
    pick(1)
    pick(4)
    await settle()
    expect(useShards.getState().pending).toBe(p)
    expectGo()
  })

  it('4. the hotbar\'s own placement is still swapped by a slot', async () => {
    placeHeldFromMain()
    await settle()
    expect(useShards.getState().pending).toMatchObject({ type: 'shard', shardId: 'lantern-1' })
    useTerrain.getState().selectSlot(2)
    await settle()
    expect(useShards.getState().pending).toMatchObject({ type: 'shard', shardId: 'beacon-1' })
  })

  it('5. a MOVE begun in MAIN, taken to GO and back to VIEW, still goes back to MAIN on CANCEL', async () => {
    inView()
    usePlacing.setState({ fromMain: true })
    useShards.setState({ pending: { type: 'message', text: 'meet at the fountain', move: { eventId: 'm-1' } } as never, deployStatus: 'idle' })
    await settle()
    expectView()
    await toggle()
    expectGo()
    await toggle()
    expectView()
    expect(usePlacing.getState().fromMain).toBe(true)
    useShards.getState().cancelDeploy(true)
    await settle()
    expect(pad.mode).toBe('terrain')
  })
})

describe('review of #1348, delta', () => {
  /** The toggle to GO pressed, MAIN not yet come (pressView does nothing yet): the crossing under way. */
  function goWaiting(): Promise<void> {
    const real = pad.press
    pad.press = () => pad.mode
    const crossing = togglePlacing()
    pad.press = real
    return crossing
  }

  it('1. CANCEL while it crosses to GO: ADD\'s room height goes, and the next placement starts at its own height', async () => {
    inView()
    useBuilder.getState().enter('build')
    useShards.setState({ deployInto: 9 })
    placeHeldFromView(() => {})
    await settle()
    expectView()
    const crossing = goWaiting()
    await settle()
    expect(useBuilder.getState().active).toBe(false)
    useShards.getState().cancelDeploy(true)
    await crossing
    await settle()
    expect(useShards.getState().pending).toBeNull()
    expect(useShards.getState().deployInto).toBeNull()
  })

  it('5. CANCEL while it crosses to GO: MAIN\'s way back goes too, never given to the next placement', async () => {
    inView()
    usePlacing.setState({ fromMain: true })
    useShards.setState({ pending: { type: 'message', text: 'meet at the fountain', move: { eventId: 'm-1' } } as never, deployStatus: 'idle' })
    await settle()
    expectView()
    const crossing = goWaiting()
    await settle()
    useShards.getState().cancelDeploy(true)
    await crossing
    await settle()
    // Something else lined up in VIEW, with no way back to MAIN of its own: across and back, it still has none.
    if (pad.mode !== 'view') inView()
    usePlacing.setState({ fromMain: false })
    useShards.getState().startDeployShard('beacon-1')
    await settle()
    expectView()
    await toggle()
    expectGo()
    await toggle()
    expectView()
    expect(usePlacing.getState().fromMain).toBe(false)
  })

  it('2. a blueprint PUT IN A CHEST from the bag over MAIN swaps on a slot chosen, as a shard from the bag does', async () => {
    bpRead.ok = true
    const card = { rowKey: 'bp-1', key: 'bp-1', name: 'Shed', source: 'mine', record: {} } as never
    expect(putBlueprintInChestFromBag(card, 'Shed')).toBeNull()
    await settle()
    expectGo()
    expect(useShards.getState().pending).toMatchObject({ type: 'chest', contents: [{ kind: 'blueprint' }] })
    useTerrain.getState().selectSlot(2)
    await settle()
    expect(useShards.getState().pending).toMatchObject({ type: 'shard', shardId: 'beacon-1' })
  })

  it('3. E in GO with NUDGE open places nothing; shut, it places', async () => {
    placeHeldFromMain()
    await settle()
    expectGo()
    const win = new EventTarget()
    const stop = terrainKeys(win)
    const key = (type: string): Event => Object.assign(new Event(type, { cancelable: true }), { code: 'KeyE', key: 'e', repeat: false, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false })
    try {
      useNudge.setState({ open: true })
      win.dispatchEvent(key('keydown'))
      win.dispatchEvent(key('keyup'))
      expect(terrainInput.action).toBeNull()
      useNudge.setState({ open: false })
      win.dispatchEvent(key('keydown'))
      win.dispatchEvent(key('keyup'))
      expect(terrainInput.action).toEqual({ kind: 'place', at: null })
    } finally {
      stop()
      terrainInput.action = null
    }
  })

  it('6. a short phone on its side: NUDGE open in VIEW shuts as the cards come up; in the one layout it stays theirs', async () => {
    for (const fits of [false, true]) {
      layout.fits = fits
      inView()
      const m = await mount(createElement(TouchControls))
      try {
        useNudge.setState({ open: true })
        await settle()
        expect(useNudge.getState().open).toBe(true)
        useShards.getState().startDeployMessage('Presents for you that way')
        await settle()
        expectView()
        expect(useNudge.getState().open).toBe(fits)
      } finally {
        m.unmount()
        useShards.getState().cancelDeploy()
        useBuilder.setState({ active: false, quiet: false, via: null, leftAvatar: false, scrub: null })
        useNudge.setState({ open: false })
        pad.mode = 'view'
        pad.press()
        await settle()
      }
    }
  })

  it('a door sealed in GO keeps its room for what goes in next', async () => {
    inView()
    useBuilder.getState().enter('build')
    useShards.setState({ deployInto: 9 })
    useShards.getState().startPlaceDoor()
    await settle()
    expectView()
    await toggle()
    expectGo()
    // Sealed there: the door's own room takes what goes next, as a door sealed in MAIN always has.
    const mine = useShards.getState().mine
    useShards.setState({ deployStatus: 'working' })
    useShards.setState({ pending: null, placedLast: null, deployStatus: 'done', mine: [...mine, { eventId: 'door-1', chest: { door: 12 } } as never] })
    await settle()
    expect(useShards.getState().deployInto).toBe(12)
    useShards.setState({ mine })
  })

  it('4. after a toggle, a slot chosen in VIEW still swaps the hotbar\'s own placement', async () => {
    inView()
    placeHeldFromView(() => {})
    await settle()
    expectView()
    expect(useShards.getState().pending).toMatchObject({ type: 'shard', shardId: 'lantern-1' })
    await toggle()
    expectGo()
    await toggle()
    expectView()
    expect(useHotbarReturn.getState().on).toBe(true)
    useTerrain.getState().selectSlot(2)
    await settle()
    expect(useShards.getState().pending).toMatchObject({ type: 'shard', shardId: 'beacon-1' })
    expect(pad.mode).toBe('view')
  })
})
