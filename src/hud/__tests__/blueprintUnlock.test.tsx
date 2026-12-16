/**
 * blueprintUnlock.test.tsx - NEW BLUEPRINT, the moment a blueprint is earned (owner, 2026-12-16: "we need something
 * juicier. Right now you get a toast that goes away silently and tapping it does literally nothing"):
 *
 * - raised once for each blueprint newly granted, in the order granted, and never for one already held;
 * - nothing on a reload: the card is the mark, so a page that loads it again raises nothing;
 * - the chip stays (no clock), plays its moment once, and is at rest after it, and when mounted again;
 * - a tap or click opens the bag on BLUEPRINTS at that card and the chip goes; ✕ only puts it away;
 * - the offer's key opens it too, only while the chip is drawn;
 * - under reduced motion nothing moves: the picture is whole from the start;
 * - no instruction text on it, and no toast any more.
 */

import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) }, clear: () => { mem.clear() }, key: () => null, get length() { return mem.size },
  }
}

const motion = { reduced: false }
vi.mock('../../hooks/useReducedMotion', () => ({
  useReducedMotion: () => motion.reduced,
  prefersReducedMotion: () => motion.reduced,
}))

// No canvas here: the picture as what it was asked to draw (how many blocks shown, how many still smoke, and whether it is still).
vi.mock('../blueprint/BlueprintModel', async () => {
  const { createElement: h } = await import('react')
  return {
    BlueprintModel: ({ view, still }: { view: { occupied: boolean[]; revealed: Map<number, number> }; still?: boolean }) =>
      h('i', { 'data-model': '', 'data-shown': view.revealed.size, 'data-smoke': view.occupied.filter(Boolean).length - view.revealed.size, 'data-still': !!still }),
  }
})

import { createElement } from 'react'
import { mount, settled, textOf, type Host, type Mounted } from '../../test/elementRoot'
import { useBlueprints } from '../../store/useBlueprints'
import { useCyberspace } from '../../store/useCyberspace'
import { useTerrain } from '../../store/useTerrain'
import { useToast } from '../../store/useToast'
import { useBagOpen } from '../../terrain/bagOpen'
import { holdBlueprintUnlocks, raiseBlueprintUnlock, resetBlueprintUnlocks, useBlueprintUnlock } from '../../store/blueprintUnlock'
import { COMPILER_CARD_ID, COMPILER_FOUND, COMPILER_GIFT, QUARRY_CARD_ID, grantCompilerIfDue, grantQuarryIfDue } from '../../lib/blueprint/gameBlueprint'
import { FERROVEIN, GLOWCORE, RUSTBAND } from '../../lib/blueprint/recipes'
import { fullView } from '../../lib/blueprint/format'
import { hiddenCount } from '../../lib/blueprint/draw'
import { REVEAL_MS, REVEAL_STEPS, assembledView, assemblyOrder, firstStep } from '../../lib/blueprint/unlockReveal'
import { sfx } from '../../lib/sfx'
import { BlueprintUnlockChip, NEW_BLUEPRINT_LABEL, OPEN_LABEL, openUnlockByKey } from '../BlueprintUnlockChip'

const pic = 'data:image/png;base64,iVBORw0KGgo='
const draw = async () => ({ iso: pic, z: pic })
let n = 0
const fresh = (): string => (++n).toString(16).padStart(64, 'b')
const as = async (pk: string): Promise<void> => {
  useCyberspace.setState({ identity: { ...useCyberspace.getState().identity, pubkey: pk } })
  await useBlueprints.getState().load(pk)
}
const waiting = (): string[] => useBlueprintUnlock.getState().queue.map((u) => u.rowKey)
const chip = (m: Mounted): Host | undefined => m.all().find((h) => typeof h.props.className === 'string' && /(^| )bp-unlock( |$)/.test(h.props.className as string))
const revealing = (m: Mounted): boolean => /is-revealing/.test(String(chip(m)?.props.className))
const picture = (m: Mounted): { shown: number; smoke: number; still: boolean } => {
  const p = m.all().find((h) => 'data-model' in h.props)!
  return { shown: p.props['data-shown'] as number, smoke: p.props['data-smoke'] as number, still: p.props['data-still'] as boolean }
}
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

let played: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  motion.reduced = false
  resetBlueprintUnlocks()
  useToast.setState({ toast: null })
  useTerrain.setState({ sheet: false })
  useBagOpen.setState({ tab: 'resources', focus: null })
  played = vi.spyOn(sfx, 'play').mockReturnValue(true)
})
afterEach(() => { played.mockRestore() })

describe('a blueprint earned raises its moment once', () => {
  it('once for each new blueprint, in the order granted; never again for one held', async () => {
    const pk = fresh()
    await as(pk)
    expect(await grantCompilerIfDue(pk, { 1: 9 }, draw)).toBe(false)
    expect(waiting()).toEqual([])
    // A Rustband is in both recipes: two blueprints, two moments, the Compiler's first.
    expect(await grantCompilerIfDue(pk, { [RUSTBAND]: 1 }, draw)).toBe(true)
    expect(await grantQuarryIfDue(pk, { [RUSTBAND]: 1 }, draw)).toBe(true)
    expect(waiting()).toEqual([`${pk}/${COMPILER_CARD_ID}`, `${pk}/${QUARRY_CARD_ID}`])
    expect(useBlueprintUnlock.getState().queue[0]).toMatchObject({ owner: pk, found: COMPILER_FOUND, played: false })
    // More of the same blocks, and others of the recipe: held already, nothing more.
    expect(await grantCompilerIfDue(pk, { [RUSTBAND]: 5, [GLOWCORE]: 1 }, draw)).toBe(false)
    expect(await grantQuarryIfDue(pk, { [RUSTBAND]: 5, [FERROVEIN]: 2 }, draw)).toBe(false)
    expect(waiting()).toHaveLength(2)
    // The old toast is gone: nothing that goes away by itself.
    expect(useToast.getState().toast).toBeNull()
  })

  it('nothing on a reload: the card read back from this device raises nothing', async () => {
    const pk = fresh()
    await as(pk)
    expect(await grantCompilerIfDue(pk, { [FERROVEIN]: 1 }, draw)).toBe(true)
    expect(waiting()).toHaveLength(1)
    // A reload: the page's memory gone, the identity's cards read again from IndexedDB.
    await settled(30)
    resetBlueprintUnlocks()
    useBlueprints.setState({ owner: '', loadedFor: '', cards: [] })
    await as(pk)
    expect(useBlueprints.getState().cards.some((c) => c.rowKey === `${pk}/${COMPILER_CARD_ID}`)).toBe(true)
    expect(await grantCompilerIfDue(pk, { [FERROVEIN]: 1 }, draw)).toBe(false)
    expect(waiting()).toEqual([])
    const m = await mount(createElement(BlueprintUnlockChip))
    expect(chip(m)).toBeUndefined()
    expect(played).not.toHaveBeenCalled()
    await m.unmount()
  })
})

describe('several earned together', () => {
  it('wait for the last to be granted, then come up in order; a release twice changes nothing', () => {
    const release = holdBlueprintUnlocks()
    const other = holdBlueprintUnlocks()
    expect(raiseBlueprintUnlock({ rowKey: 'a/1', owner: 'a', found: 'one' })).toBe(true)
    expect(raiseBlueprintUnlock({ rowKey: 'a/2', owner: 'a', found: 'two' })).toBe(true)
    expect(raiseBlueprintUnlock({ rowKey: 'a/1', owner: 'a', found: 'one' })).toBe(false)
    expect(waiting()).toEqual([])
    release()
    release()
    expect(waiting()).toEqual([])
    other()
    expect(waiting()).toEqual(['a/1', 'a/2'])
    // Nothing held now: the next comes up at once.
    expect(raiseBlueprintUnlock({ rowKey: 'a/3', owner: 'a', found: 'three' })).toBe(true)
    expect(waiting()).toEqual(['a/1', 'a/2', 'a/3'])
  })
})

describe('the NEW BLUEPRINT chip', () => {
  it('shows the blueprint, plays its moment once, then rests and stays; mounted again it is at rest', async () => {
    const pk = fresh()
    await as(pk)
    await grantCompilerIfDue(pk, { [GLOWCORE]: 1 }, draw)
    const m = await mount(createElement(BlueprintUnlockChip), { strict: true })
    const words = textOf(chip(m)!)
    expect(words).toContain(NEW_BLUEPRINT_LABEL)
    expect(words).toContain(COMPILER_GIFT.title)
    expect(words).toContain(OPEN_LABEL)
    // No instruction text (owner taste rule 1): the control says OPEN and nothing tells you to tap.
    expect(words).not.toMatch(/\b(tap|click|press|hold)\b/i)
    expect(revealing(m)).toBe(true)
    // The picture starts as smoke and is coming together.
    expect(picture(m).smoke).toBeGreaterThan(0)
    expect(picture(m).still).toBe(false)
    // One sound for the moment, though a strict mount runs its effect twice.
    expect(played).toHaveBeenCalledTimes(1)
    expect(played).toHaveBeenCalledWith('blueprint')
    await wait(REVEAL_MS + 200)
    expect(revealing(m)).toBe(false)
    // Whole, and drawn once: nothing drifts or cycles while it waits.
    expect(picture(m)).toMatchObject({ smoke: 0, still: true })
    expect(picture(m).shown).toBe(fullView(COMPILER_GIFT.recipe).revealed.size)
    // No clock: it is still there long after a toast would have gone, and nothing more sounded.
    expect(chip(m)).toBeDefined()
    expect(waiting()).toHaveLength(1)
    expect(played).toHaveBeenCalledTimes(1)
    // Folded away and brought back: at rest, silent.
    await m.unmount()
    const again = await mount(createElement(BlueprintUnlockChip))
    expect(chip(again)).toBeDefined()
    expect(revealing(again)).toBe(false)
    expect(picture(again)).toMatchObject({ smoke: 0, still: true })
    expect(played).toHaveBeenCalledTimes(1)
    await again.unmount()
  }, 15_000)

  it('a tap opens the bag on BLUEPRINTS at that card, and the next one waiting takes its turn', async () => {
    const pk = fresh()
    await as(pk)
    await grantCompilerIfDue(pk, { [RUSTBAND]: 1 }, draw)
    await grantQuarryIfDue(pk, { [RUSTBAND]: 1 }, draw)
    const m = await mount(createElement(BlueprintUnlockChip))
    expect(chip(m)!.props['data-unlock']).toBe(`${pk}/${COMPILER_CARD_ID}`)
    await m.press(OPEN_LABEL)
    expect(useTerrain.getState().sheet).toBe(true)
    expect(useBagOpen.getState()).toMatchObject({ tab: 'blueprints', focus: `${pk}/${COMPILER_CARD_ID}`, forSlot: false })
    // The Quarry Charge's now, with a moment of its own.
    expect(chip(m)!.props['data-unlock']).toBe(`${pk}/${QUARRY_CARD_ID}`)
    expect(revealing(m)).toBe(true)
    expect(played).toHaveBeenCalledTimes(2)
    // ✕ puts it away and opens nothing.
    useTerrain.setState({ sheet: false })
    useBagOpen.setState({ tab: 'resources', focus: null })
    await m.press('✕')
    expect(chip(m)).toBeUndefined()
    expect(waiting()).toEqual([])
    expect(useTerrain.getState().sheet).toBe(false)
    expect(useBagOpen.getState().tab).toBe('resources')
    // Still held, in the bag.
    expect(useBlueprints.getState().cards.some((c) => c.rowKey === `${pk}/${QUARRY_CARD_ID}`)).toBe(true)
    await m.unmount()
  })

  it('the offer key opens it only while the chip is drawn, once for a held key', async () => {
    const pk = fresh()
    await as(pk)
    await grantCompilerIfDue(pk, { [FERROVEIN]: 1 }, draw)
    // Waiting but not on screen (the stack folded, the menu over it): the key is left alone.
    expect(openUnlockByKey(false)).toBe(false)
    expect(useTerrain.getState().sheet).toBe(false)
    const m = await mount(createElement(BlueprintUnlockChip))
    // A repeat is taken and does nothing.
    expect(openUnlockByKey(true)).toBe(true)
    expect(useTerrain.getState().sheet).toBe(false)
    expect(openUnlockByKey(false)).toBe(true)
    await settled()
    expect(useTerrain.getState().sheet).toBe(true)
    expect(useBagOpen.getState()).toMatchObject({ tab: 'blueprints', focus: `${pk}/${COMPILER_CARD_ID}` })
    expect(chip(m)).toBeUndefined()
    expect(openUnlockByKey(false)).toBe(false)
    await m.unmount()
  })

  it('is drawn only for the identity it was earned by, and not for an archived card', async () => {
    const a = fresh(), b = fresh()
    await as(a)
    await grantCompilerIfDue(a, { [FERROVEIN]: 1 }, draw)
    const m = await mount(createElement(BlueprintUnlockChip))
    expect(chip(m)).toBeDefined()
    await as(b)
    await settled()
    expect(chip(m)).toBeUndefined()
    expect(waiting()).toEqual([])
    await as(a)
    await grantQuarryIfDue(a, { [FERROVEIN]: 1 }, draw)
    await settled()
    expect(chip(m)!.props['data-unlock']).toBe(`${a}/${QUARRY_CARD_ID}`)
    useBlueprints.getState().archive(`${a}/${QUARRY_CARD_ID}`, true)
    await settled()
    expect(chip(m)).toBeUndefined()
    await m.unmount()
  })

  it('reduced motion: no moment to play, the picture whole from the start, the chip and its sound all the same', async () => {
    motion.reduced = true
    const pk = fresh()
    await as(pk)
    await grantCompilerIfDue(pk, { [GLOWCORE]: 1 }, draw)
    const m = await mount(createElement(BlueprintUnlockChip))
    expect(chip(m)).toBeDefined()
    expect(revealing(m)).toBe(false)
    expect(picture(m)).toMatchObject({ smoke: 0, still: true })
    expect(played).toHaveBeenCalledTimes(1)
    await m.press(OPEN_LABEL)
    expect(useBagOpen.getState()).toMatchObject({ tab: 'blueprints', focus: `${pk}/${COMPILER_CARD_ID}` })
    await m.unmount()
  })
})

describe('the picture coming together', () => {
  const whole = fullView(COMPILER_GIFT.recipe)

  it('starts as smoke and ends as the blueprint itself, each step showing more, the lowest layer first', () => {
    const total = whole.revealed.size
    expect(hiddenCount(assembledView(whole, 0))).toBe(total)
    let last = total
    for (let s = 1; s < REVEAL_STEPS; s++) {
      const hidden = hiddenCount(assembledView(whole, s))
      expect(hidden).toBeLessThan(last)
      last = hidden
    }
    expect(assembledView(whole, REVEAL_STEPS)).toBe(whole)
    expect(assembledView(whole, REVEAL_STEPS + 3)).toBe(whole)
    // Never a block that is not the blueprint's, and the shape the same throughout.
    const mid = assembledView(whole, 2)
    expect(mid.occupied).toBe(whole.occupied)
    for (const [i, id] of mid.revealed) expect(whole.revealed.get(i)).toBe(id)
    // Layer by layer from the ground up.
    const ys = assemblyOrder(whole).map((i) => Math.floor(Math.floor(i / whole.size[0]) / whole.size[2]))
    expect(ys).toEqual([...ys].sort((p, q) => p - q))
    expect(ys).toHaveLength(total)
  })

  it('plays only the first time, and never under reduced motion', () => {
    expect(firstStep(false, false)).toBe(0)
    expect(firstStep(true, false)).toBe(REVEAL_STEPS)
    expect(firstStep(false, true)).toBe(REVEAL_STEPS)
  })
})
