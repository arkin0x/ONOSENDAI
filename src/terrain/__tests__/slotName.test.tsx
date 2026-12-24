/**
 * slotName.test.tsx - the name over the hotbar when a slot is tapped (terrain/SlotName.tsx; owner, 2026-12-21: "tapping
 * on a hotbar slot should briefly show a popup right above the hotbar with the name of the thing you tapped on (full
 * shard name)"): the whole name however long, for a tap and a number key in MAIN alike, gone after about a second and a
 * half, replaced by the next tap, nothing for an empty slot; and where it stands: over the bar, on no control.
 */

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import type { ShardModel } from 'sno-core/shards'
import { mount, settled, textOf, type Host, type Mounted } from '../../test/elementRoot'
import { useTerrain } from '../../store/useTerrain'
import { useWorkshop } from '../../store/useWorkshop'
import { COMPILER_ID, QUARRY_ID, QUARRY_PLUS_ID, emptyInventory } from '../../lib/terrain/terrainDb'
import { blockName } from '../../lib/terrain/blocks'
import { SAILFIN, SHIP_KINDS, SKIFF } from '../../lib/ships/shipDef'
import { HotbarSlots, pressSlot, tapSlot, useSlotMenu } from '../Hotbar'
import { terrainKeys } from '../TerrainView'
import { SLOT_NAME_HOLD_MS, SLOT_NAME_MS, SLOT_NAME_UNDER, SlotName, hideSlotName, planName, planOffStick, slotName, useSlotName } from '../SlotName'

const CSS = readFileSync(join(__dirname, '..', '..', 'styles.css'), 'utf8')
const LONG = 'Basilica of the Drowned Choir, north transept clerestory window with the broken tracery and the ivy, version 14 final'
const shown = (): string | null => useSlotName.getState().name

beforeEach(() => {
  vi.stubGlobal('window', { innerWidth: 412, innerHeight: 915, addEventListener: () => {}, removeEventListener: () => {}, setTimeout: (f: () => void, ms: number) => setTimeout(f, ms), clearTimeout: (t: ReturnType<typeof setTimeout>) => clearTimeout(t) })
  useWorkshop.setState({ shards: [{ id: 'long', name: LONG, vertices: [[0, 0, 0]], faces: [], updatedAt: 1 } as unknown as ShardModel] })
  const held = [null, null, { kind: 'shard' as const, id: 'long', name: 'cut' }, null, null, null, null, null, null]
  useTerrain.setState({ sheet: false, message: null, inventory: { ...emptyInventory(), compiler: 'made', hotbar: [COMPILER_ID, 5, 0, QUARRY_ID, 0, 0, 0, 0, 0], counts: { 5: 3 }, held, slot: 8 } as never })
  useSlotMenu.setState({ open: null, moving: null })
  hideSlotName()
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  hideSlotName()
  useSlotMenu.setState({ open: null, moving: null })
  useTerrain.setState({ sheet: false, inventory: emptyInventory() })
})

describe('what it says', () => {
  it('the full name of a shard, a block and a tool; nothing for an empty slot', () => {
    const inv = useTerrain.getState().inventory
    expect([0, 1, 2, 3, 4].map((i) => slotName(inv, i))).toEqual(['The Compiler', blockName(5), LONG, 'Quarry Charges', null])
    expect(slotName({ ...inv, hotbar: [QUARRY_PLUS_ID, 0, 0, 0, 0, 0, 0, 0, 0] }, 0)).toBe('Quarry Charge+')
  })

  it('a ship by its name, every ship there is', () => {
    const inv = useTerrain.getState().inventory
    const at = (itemId: number): string | null => slotName({ ...inv, hotbar: [itemId, 0, 0, 0, 0, 0, 0, 0, 0] }, 0)
    expect([at(SAILFIN.itemId), at(SKIFF.itemId)]).toEqual(['Sailfin', 'Skiff'])
    for (const k of SHIP_KINDS) expect(at(k.itemId)).not.toBe(blockName(k.itemId))
  })

  it('a long shard name is drawn whole, and its plate wraps rather than cuts', async () => {
    const m: Mounted = await mount(createElement(SlotName))
    try {
      expect(m.all()).toHaveLength(0)
      pressSlot(2)
      await settled()
      const plate = m.all().find((h: Host) => String(h.props.className).includes('slotname__text'))!
      expect(textOf(plate)).toBe(LONG)
      const rules = [...CSS.matchAll(/\n(\.slotname[^{]*|\.hudline__text) \{([^}]*)\}/g)].map((r) => r[2]).join('')
      expect(rules).toContain('overflow-wrap: anywhere')
      expect(rules).toContain('pointer-events: none')
      expect(rules).not.toMatch(/ellipsis|nowrap|line-clamp|max-height|overflow: hidden/)
    } finally { await m.unmount() }
    expect(shown()).toBeNull()
  })
})

describe('when it shows', () => {
  it('holds about a second and a half, then goes; a new tap replaces it and starts the time again', () => {
    vi.useFakeTimers()
    expect(SLOT_NAME_HOLD_MS).toBe(1500)
    tapSlot(1)
    expect(shown()).toBe(blockName(5))
    vi.advanceTimersByTime(SLOT_NAME_MS - 100)
    const n = useSlotName.getState().n
    tapSlot(0)
    expect(shown()).toBe('The Compiler')
    expect(useSlotName.getState().n).toBe(n + 1)
    vi.advanceTimersByTime(SLOT_NAME_MS - 100)
    expect(shown()).toBe('The Compiler')
    vi.advanceTimersByTime(100)
    expect(shown()).toBeNull()
  })

  it('an empty slot shows nothing and puts the last name away', () => {
    tapSlot(1)
    pressSlot(5)
    expect(shown()).toBeNull()
  })

  it('a number key counts as a tap', () => {
    const on = new EventTarget()
    const stop = terrainKeys(on)
    try {
      const e = new Event('keydown', { cancelable: true })
      Object.assign(e, { code: 'Digit3', key: '3', repeat: false, metaKey: false, ctrlKey: false, altKey: false })
      on.dispatchEvent(e)
      expect(shown()).toBe(LONG)
      // Held down, its repeats are the one press: the name is not begun again.
      const n = useSlotName.getState().n
      const again = new Event('keydown', { cancelable: true })
      Object.assign(again, { code: 'Digit3', key: '3', repeat: true, metaKey: false, ctrlKey: false, altKey: false })
      on.dispatchEvent(again)
      expect(again.defaultPrevented).toBe(true)
      expect(useSlotName.getState().n).toBe(n)
    } finally { stop() }
  })

  it('the long-press menu takes its place, and a MOVE names nothing', async () => {
    const m = await mount(createElement(HotbarSlots))
    try {
      tapSlot(1)
      useSlotMenu.setState({ open: 1, moving: null })
      await settled()
      expect(shown()).toBeNull()
      useSlotMenu.setState({ open: null, moving: 1 })
      tapSlot(6)
      expect(shown()).toBeNull()
    } finally { await m.unmount() }
  })
})

describe('where it stands', () => {
  const box = (left: number, top: number, width: number, height: number) => ({ left, top, right: left + width, bottom: top + height })
  const text = (nat: number) => ({ nat, oneLine: 28, lh: 16, pad: 28 })
  // MAIN on a 412 by 915 phone, as measured (hudLine.test.tsx): the hotbar, the tools, JUMP and DOWN.
  const hotbar = box(9, 816, 394, 44)
  const tools = [box(202, 658, 66, 150), box(276, 655, 122, 128)]

  it('on a phone, just over the hotbar beside the tools, on none of them', () => {
    const s = planName({ vw: 412, vh: 915 }, hotbar, [hotbar, ...tools], null, [], [], text(150))
    if (s === null || s === 'hold') throw new Error('no spot')
    expect(s.top + 28).toBe(816 - 8)
    expect(s.width).toBe(150)
    expect(s.left + s.width).toBeLessThanOrEqual(202 - 8)
    // A long one wraps there rather than leave the bar.
    const l = planName({ vw: 412, vh: 915 }, hotbar, [hotbar, ...tools], null, [], [], { ...text(700), heightAt: (w: number) => 12 + 16 * Math.ceil(672 / (w - 28)) })
    if (l === null || l === 'hold') throw new Error('no spot')
    expect(l.left + l.width).toBeLessThanOrEqual(202 - 8)
    expect(l.top + 12 + 16 * Math.ceil(672 / (l.width - 28))).toBe(816 - 8)
  })

  it('with no clear place, none: it never covers a control', () => {
    expect(planName({ vw: 412, vh: 915 }, hotbar, [hotbar, box(0, 0, 412, 915)], null, [], [], text(150))).toBeNull()
  })

  it('stands clear of the one line and the buttons; the walk stick\'s resting mark is minded apart', () => {
    expect(SLOT_NAME_UNDER).toContain('button')
    expect(SLOT_NAME_UNDER).toContain('.hudline__text:not(.hudline__probe)')
    expect(SLOT_NAME_UNDER).not.toContain('walkstick-home')
  })

  it('on a phone with the stick at rest: a short name between it and the bar, a very long one over the controls, whole', () => {
    // MAIN at 390 by 844, as measured in the pictures (scripts/hud-batch-b-shots.mjs): the bar, MOVE's ring, the tools, JUMP and DOWN.
    const bar = box(6, 745, 378, 44), stick = box(17, 595, 112, 112)
    const boxes = [bar, box(192, 587, 54, 150), box(254, 584, 122, 80)]
    const tall = (nat: number) => (w: number) => 12 + 16 * Math.ceil((nat - 28) / (w - 28))
    const at = (nat: number) => {
      const s = planOffStick([stick])({ vw: 390, vh: 844 }, bar, boxes, null, [], [], { ...text(nat), heightAt: tall(nat) })
      if (s === null || s === 'hold') throw new Error('no spot')
      const foot = s.top + tall(nat)(s.width)
      for (const o of [...boxes, stick]) expect(s.left < o.right && o.left < s.left + s.width && s.top < o.bottom && o.top < foot).toBe(false)
      return { ...s, foot }
    }
    expect(at(86).foot).toBe(745 - 8)
    const long = at(780)
    expect(long.foot).toBeLessThanOrEqual(584 - 8)
    expect(long.width).toBeGreaterThan(300)
  })
})
