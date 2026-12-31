/**
 * miningHold.test.tsx - touch and hold a tile of the BAG's MINING, or right click it, and its card opens: the card a
 * freshly made prize opens before it is taken (terrain/PrizePanel.tsx PrizeCardView), with its name, its picture and
 * what it is, and no TAKE (owner, 2026-12-25: "I'd like to be able to see the item description/detail of anything in my
 * Mining tab by touching and holding it ... I like the modal that appears when you touch a newly compiled item before
 * collecting it"). A hold no longer picks a MINING tile up for the hotbar ("I guess I don't think we need touch and hold
 * to drag to the hot bar"): a tap still equips it, as before. Closing the card changes nothing. The real bag
 * (InventorySheet), a pointer driven through a stand-in window. No network.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'

vi.mock('../../hud/ItemThumb', async () => {
  const { createElement: h } = await import('react')
  return { ItemThumb: () => h('i') }
})
vi.mock('../../scene/CardSpin', async () => {
  const { createElement: h } = await import('react')
  return { CardSpin: ({ shard }: { shard?: { name?: string } }) => h('i', { 'data-spin': shard?.name ?? '' }) }
})
vi.mock('../../lib/contacts', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../lib/contacts')>()), followsOf: vi.fn(async () => []) }))

import { mount, settled, textOf, type Host, type Mounted } from '../../test/elementRoot'
import { setTerrainSession, useTerrain, type TerrainSession } from '../../store/useTerrain'
import { useCyberspace } from '../../store/useCyberspace'
import { AURORA_ID, COMPILER_ID, POD_ID, QUARRY_ID, QUARRY_PLUS_ID, emptyInventory, type Inventory } from '../../lib/terrain/terrainDb'
import { blockName } from '../../lib/terrain/blocks'
import { toolWhat } from '../../lib/blueprint/gameCard'
import { InventorySheet } from '../TerrainView'
import { bagClosed } from '../bagOpen'
import { HOLD_MS, IDLE, cancelBagDrag, useBagDrag } from '../bagDrag'
import { MiningCard, closeMiningCard, useMiningCard } from '../MiningCard'
import { resetHoldCard } from '../holdCard'

const bar = (hotbar: number[], extra: Partial<Inventory> = {}): Inventory => ({ ...emptyInventory(), hotbar: [...hotbar, ...new Array(9 - hotbar.length).fill(0)], counts: { 5: 3, 7: 2, 64: 4 }, ...extra })
const session = (): TerrainSession => {
  const cs = useCyberspace.getState()
  return { owner: cs.identity.pubkey || 'local', plane: cs.plane, kept: 'memory', db: null, pending: new Map(), ready: new Promise(() => {}), world: { origin: { ...cs.position } } } as unknown as TerrainSession
}

// A stand-in page: the hotbar's slot i under (100 + 50i, 900); anywhere else, no slot.
class Win extends EventTarget {
  innerWidth = 412
  innerHeight = 915
  setTimeout = (f: () => void, ms: number) => setTimeout(f, ms)
  clearTimeout = (t: ReturnType<typeof setTimeout>) => clearTimeout(t)
  setInterval = () => 0
  clearInterval = () => {}
  addEventListener(t: string, f: EventListenerOrEventListenerObject | null, o?: boolean | AddEventListenerOptions): void { super.addEventListener(t, f, typeof o === 'object' ? { ...o, capture: false } : undefined) }
  removeEventListener(t: string, f: EventListenerOrEventListenerObject | null): void { super.removeEventListener(t, f) }
}
const SLOT = (i: number): { clientX: number; clientY: number } => ({ clientX: 100 + 50 * i, clientY: 900 })
let win: Win
function stubPage(): void {
  win = new Win()
  const doc = Object.assign(new EventTarget(), {
    documentElement: { classList: { toggle: () => {} } },
    querySelector: () => null,
    elementFromPoint: (x: number, y: number) => {
      const i = Math.round((x - 100) / 50)
      const hit = y === 900 && i >= 0 && i <= 8
      return { closest: () => (hit ? { getAttribute: () => String(i) } : null) }
    },
  })
  vi.stubGlobal('window', win)
  vi.stubGlobal('document', doc)
}
const fire = (type: string, fields: Record<string, unknown>): Event => { const e = Object.assign(new Event(type, { cancelable: true }), fields); win.dispatchEvent(e); return e }
const named = (m: Mounted, label: string | RegExp): Host => {
  const b = m.all().find((h) => h.type === 'button' && (typeof label === 'string' ? h.props['aria-label'] === label : label.test(String(h.props['aria-label']))))
  if (!b) throw new Error(`no button named ${String(label)}; ${m.all().filter((h) => h.type === 'button').map((h) => String(h.props['aria-label'])).join(' | ')}`)
  return b
}
const press = (b: Host, pointerType: 'touch' | 'mouse' | 'pen' = 'touch', at = { clientX: 40, clientY: 300 }, button = 0): void => {
  const down = b.props.onPointerDown as ((e: unknown) => void) | undefined
  if (!down) throw new Error(`${String(b.props['aria-label'])} takes no press`)
  down({ pointerId: 1, pointerType, button, ...at, preventDefault: () => {} })
}
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
/** The click a let-go sends, as a browser does, to the tile and through the window first (capture). */
const click = async (b: Host): Promise<void> => {
  const e = fire('click', {})
  if (!e.defaultPrevented) (b.props.onClick as () => void)()
  await settled()
}
const T = () => useTerrain.getState()

beforeEach(() => {
  setTerrainSession(session())
  stubPage()
  useTerrain.setState({ sheet: true, message: null, inventory: bar([5], { slot: 0 }) })
  bagClosed()
  closeMiningCard()
  resetHoldCard()
})
afterEach(() => {
  closeMiningCard()
  cancelBagDrag()
  useBagDrag.setState(IDLE, true)
  vi.unstubAllGlobals()
  setTerrainSession(null)
  useTerrain.setState({ sheet: false, inventory: emptyInventory() })
})

describe('touch and hold on a MINING tile', () => {
  it('opens its card; the let-go after it equips nothing; nothing is picked up', async () => {
    const m = await mount(createElement(InventorySheet))
    try {
      const before = T().inventory
      const tile = named(m, `${blockName(7)}, 2: equip it`)
      press(tile)
      await wait(HOLD_MS - 120)
      expect(useMiningCard.getState().item).toBeNull()
      await wait(200)
      expect(useMiningCard.getState().item).toMatchObject({ name: blockName(7), prize: { type: 'block', block: 7 } })
      expect(useBagDrag.getState().phase).toBe('idle')
      fire('pointerup', { pointerId: 1, clientX: 40, clientY: 300 })
      await click(tile)
      expect(T().inventory).toBe(before)
    } finally { await m.unmount() }
  })

  it('a finger that moves first is a scroll: no card; a quick tap still equips, with no card', async () => {
    const m = await mount(createElement(InventorySheet))
    try {
      press(named(m, `${blockName(7)}, 2: equip it`))
      fire('pointermove', { pointerId: 1, clientX: 40, clientY: 340 })
      await wait(HOLD_MS + 80)
      fire('pointerup', { pointerId: 1, clientX: 40, clientY: 340 })
      expect(useMiningCard.getState().item).toBeNull()
      const tile = named(m, `${blockName(7)}, 2: equip it`)
      press(tile)
      await wait(60)
      fire('pointerup', { pointerId: 1, clientX: 40, clientY: 300 })
      await click(tile)
      expect(useMiningCard.getState().item).toBeNull()
      expect(T().inventory.hotbar.includes(7)).toBe(true)
    } finally { await m.unmount() }
  })

  it('on a slow frame, a finger that moved before the hold was up is still a scroll: the moves are heard first', async () => {
    const frames: Array<() => void> = []
    vi.stubGlobal('requestAnimationFrame', (f: () => void) => { frames.push(f); return frames.length })
    const m = await mount(createElement(InventorySheet))
    try {
      press(named(m, `${blockName(7)}, 2: equip it`))
      await wait(HOLD_MS + 40)
      // The hold is up, but the frame that hands over the finger's moves has not come yet.
      expect(useMiningCard.getState().item).toBeNull()
      fire('pointermove', { pointerId: 1, clientX: 40, clientY: 340 })
      for (const f of frames.splice(0)) f()
      expect(useMiningCard.getState().item).toBeNull()
      // Held still, the next frame opens it.
      press(named(m, `${blockName(7)}, 2: equip it`))
      await wait(HOLD_MS + 40)
      for (const f of frames.splice(0)) f()
      expect(useMiningCard.getState().item).toMatchObject({ name: blockName(7) })
    } finally { await m.unmount() }
  })

  it('carried to a hotbar slot, with a finger or a mouse, it is never dropped there', async () => {
    useTerrain.setState({ inventory: bar([COMPILER_ID, QUARRY_ID, 5], { compiler: 'made', charges: 3, slot: 2 } as Partial<Inventory>) })
    const m = await mount(createElement(InventorySheet))
    try {
      const before = T().inventory.hotbar
      for (const label of [`${blockName(7)}, 2: equip it`, 'The Compiler: choose it', 'Quarry Charges, 3: choose them']) {
        for (const kind of ['touch', 'mouse'] as const) {
          closeMiningCard()
          press(named(m, label), kind)
          if (kind === 'touch') await wait(HOLD_MS + 40)
          fire('pointermove', { pointerId: 1, clientX: 60, clientY: 320 })
          fire('pointermove', { pointerId: 1, ...SLOT(6) })
          expect(useBagDrag.getState().phase).toBe('idle')
          fire('pointerup', { pointerId: 1, ...SLOT(6) })
          await settled()
          expect(T().inventory.hotbar).toEqual(before)
        }
      }
    } finally { await m.unmount() }
  })
})

describe('after a hold that the browser ends with no click (Android)', () => {
  it('the next press anywhere is its own: a quick tap on the card\'s close button is not eaten', async () => {
    const m = await mount(createElement(InventorySheet))
    try {
      press(named(m, `${blockName(7)}, 2: equip it`))
      await wait(HOLD_MS + 40)
      expect(useMiningCard.getState().item).toMatchObject({ name: blockName(7) })
      fire('pointerup', { pointerId: 1, clientX: 40, clientY: 300 })
      // No click comes. A tap somewhere else (the card's X) at once, well inside the swallow's time: its click goes through.
      fire('pointerdown', { pointerId: 2, pointerType: 'touch', clientX: 300, clientY: 200 })
      fire('pointerup', { pointerId: 2, clientX: 300, clientY: 200 })
      expect(fire('click', {}).defaultPrevented).toBe(false)
    } finally { await m.unmount() }
  })
})

describe('right click, or a mouse held still, on a MINING tile', () => {
  it('right click opens its card, with no menu of the browser\'s', async () => {
    useTerrain.setState({ inventory: bar([COMPILER_ID, 5], { compiler: 'made', slot: 1 } as Partial<Inventory>) })
    const m = await mount(createElement(InventorySheet))
    try {
      let stopped = false
      ;(named(m, 'The Compiler: choose it').props.onContextMenu as (e: unknown) => void)({ preventDefault: () => { stopped = true } })
      expect(stopped).toBe(true)
      expect(useMiningCard.getState().item).toMatchObject({ name: 'Compiler', prize: { type: 'tool', tool: 'compiler' } })
    } finally { await m.unmount() }
  })

  it('a long press opens it once, though the browser\'s own long press menu comes after', async () => {
    const m = await mount(createElement(InventorySheet))
    try {
      const tile = named(m, `${blockName(5)}, 3: equip it`)
      press(tile, 'mouse')
      await wait(HOLD_MS + 40)
      const first = useMiningCard.getState().item
      expect(first).toMatchObject({ name: blockName(5) })
      ;(tile.props.onContextMenu as (e: unknown) => void)({ preventDefault: () => {} })
      expect(useMiningCard.getState().item).toBe(first)
      fire('pointerup', { pointerId: 1, clientX: 40, clientY: 300 })
      await click(tile)
      expect(T().inventory.slot).toBe(0)
    } finally { await m.unmount() }
  })
})

describe('every MINING tile has its card', () => {
  it('the tools, the blocks and the materials: each its name and its prize, as the tile names it', async () => {
    useTerrain.setState({
      inventory: bar([COMPILER_ID, QUARRY_ID, QUARRY_PLUS_ID, POD_ID, AURORA_ID], {
        compiler: 'made', charges: 3, chargesPlus: 2, pod: 'made', missiles: 50, auroras: 1, voidsiren: 'made', salvage: { salvage_1_0123456789: 1 }, flares: { 42: 2 }, slot: 0,
      } as unknown as Partial<Inventory>),
    })
    const m = await mount(createElement(InventorySheet))
    try {
      const seen = (label: string | RegExp): unknown => {
        closeMiningCard()
        ;(named(m, label).props.onContextMenu as (e: unknown) => void)({ preventDefault: () => {} })
        return useMiningCard.getState().item
      }
      expect(seen(/^The Compiler/)).toMatchObject({ name: 'Compiler', prize: { tool: 'compiler' } })
      expect(seen(/^Quarry Charges/)).toMatchObject({ name: 'Quarry Charge', prize: { tool: 'quarry-charge', count: 3 } })
      expect(seen(/^Quarry Charge\+/)).toMatchObject({ prize: { tool: 'quarry-charge-plus', count: 2 } })
      expect(seen(/^The Swarm Pod/)).toMatchObject({ name: 'Swarm Pod', prize: { tool: 'swarm-pod' } })
      expect(seen(/^The Voidsiren/)).toMatchObject({ name: 'Voidsiren', prize: { tool: 'voidsiren' } })
      expect(seen(/^The Aurora/)).toMatchObject({ name: 'Aurora', prize: { tool: 'aurora' } })
      expect(seen(/Beacon Flare/)).toMatchObject({ name: `${blockName(42)} Flare`, prize: { tool: 'beacon-flare', block: 42 } })
      expect(seen(/^Salvage|^Salvage /)).toMatchObject({ prize: { tool: 'salvage' } })
      expect(seen(`${blockName(5)}, 3: equip it`)).toMatchObject({ name: blockName(5), prize: { type: 'block', block: 5 } })
      expect(seen(`${blockName(64)}, 4: equip it`)).toMatchObject({ name: blockName(64), prize: { type: 'block', block: 64 } })
    } finally { await m.unmount() }
  })
})

describe('the card', () => {
  it('is the prize card: the name, the picture, what it is as its blueprint says, no maker, no TAKE; closed, nothing changes', async () => {
    const before = T().inventory
    useMiningCard.setState({ item: { name: 'Quarry Charge', prize: { type: 'tool', tool: 'quarry-charge', count: 3 } } })
    const m = await mount(createElement(MiningCard))
    try {
      const card = m.all().find((h) => String(h.props.className ?? '').includes('prize-card'))!
      expect(card).toBeDefined()
      expect(m.says('Quarry Charge')).toBe(true)
      expect(m.says(toolWhat({ type: 'tool', tool: 'quarry-charge', count: 3 }))).toBe(true)
      expect(m.all().some((h) => String(h.props.className ?? '').includes('prize-card__by'))).toBe(false)
      expect(m.buttons('TAKE')).toHaveLength(0)
      expect(m.all().some((h) => String(h.props.className ?? '').includes('prize-card__spin'))).toBe(true)
      ;(m.all().find((h) => h.type === 'button' && /close/i.test(String(h.props['aria-label'] ?? textOf(h))))!.props.onClick as () => void)()
      await settled()
      expect(useMiningCard.getState().item).toBeNull()
      expect(T().inventory).toBe(before)
      expect(m.all().some((h) => String(h.props.className ?? '').includes('prize-card'))).toBe(false)
    } finally { await m.unmount() }
  })

  it('a material says what a material\'s card says; a block of the ground, which has no words of its own yet, says nothing more', async () => {
    useMiningCard.setState({ item: { name: blockName(64), prize: { type: 'block', block: 64 } } })
    const m = await mount(createElement(MiningCard))
    try {
      expect(m.says(toolWhat({ type: 'block', block: 64 }))).toBe(true)
      useMiningCard.setState({ item: { name: blockName(5), prize: { type: 'block', block: 5 } } })
      await settled()
      expect(m.says(toolWhat({ type: 'block', block: 64 }))).toBe(false)
      expect(m.all().some((h) => String(h.props.className ?? '').includes('prize-card__what')), 'no empty line under the picture').toBe(false)
      expect(m.says(blockName(5))).toBe(true)
    } finally { await m.unmount() }
  })

  it('goes with the bag', async () => {
    useMiningCard.setState({ item: { name: 'Compiler', prize: { type: 'tool', tool: 'compiler' } } })
    const m = await mount(createElement(MiningCard))
    try {
      useTerrain.setState({ sheet: false })
      await settled()
      expect(useMiningCard.getState().item).toBeNull()
    } finally { await m.unmount() }
  })
})
