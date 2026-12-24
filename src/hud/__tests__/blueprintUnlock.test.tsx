/**
 * blueprintUnlock.test.tsx - NEW BLUEPRINT, the moment a blueprint is earned (owner, 2026-12-16: "we need something
 * juicier. Right now you get a toast that goes away silently and tapping it does literally nothing"):
 *
 * - raised once for each blueprint newly granted, in the order granted, and never for one already held;
 * - nothing on a reload: the card is the mark, so a page that loads it again raises nothing;
 * - the chip stays (no clock), plays its moment once, and is at rest after it, and when mounted again;
 * - a tap or click opens the bag on BLUEPRINTS at that card and the chip goes; ✕ and Esc only put it away;
 * - no fanfare for a card already seen: the BLUEPRINTS list opened, or a grant landing while it is open;
 * - the offer's key opens it, only while the chip is drawn, after a shard on offer; again, it closes that bag;
 * - the keycap follows the modes live; the status region is there empty first, then says the words;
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

// EXAMINE draws on canvases: here it is a mark saying whose sheet is up, closed by a press.
vi.mock('../blueprint/BlueprintsModal', async (actual) => {
  const { createElement: h } = await import('react')
  return {
    ...(await actual<typeof import('../blueprint/BlueprintsModal')>()),
    BlueprintExamine: ({ card, onClose }: { card: { rowKey: string }; onClose: () => void }) => h('button', { 'data-examine': card.rowKey, onClick: onClose }, 'close examine'),
  }
})

import { Fragment, createElement } from 'react'
import { escapeTop, registerEscape } from '../../hooks/useEscape'
import { blueprintSeenAs } from '../../lib/itemsSeen'
import { useDemo } from '../../store/useDemo'
import { useItemsSeen } from '../../store/useItemsSeen'
import { useShards } from '../../store/useShards'
import { useTutorial } from '../../store/useTutorial'
import { useTutorialStage } from '../../tutorial/director'
import { rememberOpened } from '../../store/useOpenedChests'
import { CHEST_NEAR } from '../useFinishChestHold'
import { useTeachingList } from '../../store/modeOrder'
import { clearShardOffer, offerShard, useShardOffer } from '../shardOffer'
import { PortalChip } from '../PortalChip'
import { usePortals } from '../../store/usePortals'
import { ShardOfferLine } from '../ShardOfferChip'
import { mount, settled, textOf, type Host, type Mounted } from '../../test/elementRoot'
import { useBlueprints } from '../../store/useBlueprints'
import { useCyberspace } from '../../store/useCyberspace'
import { fromYours } from '../../test/standAt'
import { useTerrain } from '../../store/useTerrain'
import { useToast } from '../../store/useToast'
import { useBagOpen } from '../../terrain/bagOpen'
import { CATCH_UP_MAX, batchBlueprintUnlocks, markUnlockPlayed, noteUnlockOnScreen, orderQueue, dismissBlueprintBatch, catchUpCards, catchUpDone, holdBlueprintUnlocks, inOneNotice, newUnlockBatch, raiseBlueprintUnlock, resetBlueprintUnlocks, runBlueprintCatchUp, useBlueprintUnlock } from '../../store/blueprintUnlock'
import { COMPILER_CARD_ID, COMPILER_FOUND, COMPILER_GIFT, POD_GIFT, QUARRY_CARD_ID, QUARRY_GIFT, grantCompilerIfDue, grantGiftIfDue, grantQuarryIfDue } from '../../lib/blueprint/gameBlueprint'
import { CHRONITE, FERROVEIN, GLOWCORE, RUSTBAND } from '../../lib/blueprint/recipes'
import { POD_CARD_ID } from '../../lib/blueprint/gameCard'
import { fullView } from '../../lib/blueprint/format'
import { hiddenCount } from '../../lib/blueprint/draw'
import { REVEAL_MS, REVEAL_STEPS, assembledView, assemblyOrder, firstStep } from '../../lib/blueprint/unlockReveal'
import { sfx } from '../../lib/sfx'
import { BlueprintUnlockExamine, BlueprintUnlockLine, NEW_BLUEPRINT_LABEL, OPEN_LABEL, bagOpenedByChip, closeBagOpenedByChip, openOfferedByKey, openUnlockByKey, resetUnlockAnnounced, unlockName, useBlueprintUnlockWatch } from '../BlueprintUnlockChip'
import { PIC } from '../../test/pictures'

const pic = PIC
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

/** A step whose card can be folded: the welcome, the first, is a window over everything and stays up. */
const CARD_STEP = useTutorial.getState().script.steps.findIndex((s) => s.id === 'mine')

/** As App has them: the watch, for as long as the page is up, and the stack's last line. */
function Stack(): JSX.Element {
  useBlueprintUnlockWatch()
  return createElement(Fragment, null, createElement(BlueprintUnlockLine), createElement(BlueprintUnlockExamine))
}
const examined = (m: Mounted): string | undefined => m.all().find((h) => 'data-examine' in h.props)?.props['data-examine'] as string | undefined
/** As if earned before this version: nothing on this page or this device remembers a moment for it. */
const forgetMoments = (pk: string): void => { resetBlueprintUnlocks(); localStorage.removeItem(`onosendai:blueprint-raised:${pk}`) }
const status = (m: Mounted): Host => m.all().find((h) => h.props.role === 'status')!
const keycap = (m: Mounted): Host | undefined => m.all().find((h) => h.type === 'kbd')
const cardOf = (rowKey: string) => useBlueprints.getState().cards.find((c) => c.rowKey === rowKey)!
/** This identity's seen record read, nothing seen since NEW began. */
/**
 * A blueprint somebody else made, found by `pk` (a chest, a bag): not a tool. Made from another identity's Compiler
 * record under an id of its own, and taken into OBTAINED, which raises its moment as any find's.
 */
async function findOne(pk: string): Promise<string> {
  const maker = fresh()
  await as(maker)
  await grantCompilerIfDue(maker, { [FERROVEIN]: 1 }, draw)
  const record = { ...cardOf(`${maker}/${COMPILER_CARD_ID}`).record, id: fresh() }
  useBlueprintUnlock.setState({ queue: useBlueprintUnlock.getState().queue.filter((u) => u.owner !== maker) })
  await as(pk)
  return useBlueprints.getState().addFound(record, maker, fromYours())!.rowKey
}
const seenReady = (pk: string): void => useItemsSeen.setState({ owner: pk, ready: true, seen: { through: { keys: 0, loot: 0, blueprints: 0 }, ids: [] } as never })

let played: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  motion.reduced = false
  resetBlueprintUnlocks()
  resetUnlockAnnounced()
  useItemsSeen.setState({ owner: '', ready: false })
  useShardOffer.setState({ offer: null })
  useDemo.setState({ active: false })
  useTutorial.setState({ active: false })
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
    const m = await mount(createElement(Stack))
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
    const m = await mount(createElement(Stack), { strict: true })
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
    const again = await mount(createElement(Stack))
    expect(chip(again)).toBeDefined()
    expect(revealing(again)).toBe(false)
    expect(picture(again)).toMatchObject({ smoke: 0, still: true })
    expect(played).toHaveBeenCalledTimes(1)
    await again.unmount()
  }, 15_000)

  it('a tap opens the bag on BLUEPRINTS at that card; the list is every card looked at, so no find waits after it, but a tool does', async () => {
    const pk = fresh()
    const find = await findOne(pk)
    await grantCompilerIfDue(pk, { [RUSTBAND]: 1 }, draw)
    await grantQuarryIfDue(pk, { [RUSTBAND]: 1 }, draw)
    // The tools first, the find behind them.
    expect(waiting()).toEqual([`${pk}/${COMPILER_CARD_ID}`, `${pk}/${QUARRY_CARD_ID}`, find])
    const m = await mount(createElement(Stack))
    expect(chip(m)!.props['data-unlock']).toBe(`${pk}/${COMPILER_CARD_ID}`)
    await m.press(OPEN_LABEL)
    expect(useTerrain.getState().sheet).toBe(true)
    expect(useBagOpen.getState()).toMatchObject({ tab: 'blueprints', focus: `${pk}/${COMPILER_CARD_ID}`, forSlot: false })
    // Its EXAMINE sheet is up over the bag: the whole blueprint, not only its row.
    expect(examined(m)).toBe(`${pk}/${COMPILER_CARD_ID}`)
    // Closed by hand: the bag is still there on that row.
    await m.press('close examine')
    expect(examined(m)).toBeUndefined()
    expect(useTerrain.getState().sheet).toBe(true)
    expect(useBagOpen.getState().tab).toBe('blueprints')
    // The find is in that list too: seen there, so no chip and no fanfare for it. The Quarry Charge's, a tool's,
    // waits under the bag for its moment.
    expect(chip(m)).toBeUndefined()
    expect(waiting()).toEqual([`${pk}/${QUARRY_CARD_ID}`])
    useTerrain.setState({ sheet: false })
    useBagOpen.setState({ tab: 'resources', focus: null })
    await settled()
    expect(chip(m)!.props['data-unlock']).toBe(`${pk}/${QUARRY_CARD_ID}`)
    expect(played).toHaveBeenCalledTimes(2)
    await m.unmount()
  })

  it('✕ puts it away and opens nothing, and the next one waiting takes its turn with a moment of its own; Esc does the same', async () => {
    const pk = fresh()
    await as(pk)
    await grantCompilerIfDue(pk, { [RUSTBAND]: 1 }, draw)
    await grantQuarryIfDue(pk, { [RUSTBAND]: 1 }, draw)
    const m = await mount(createElement(Stack))
    await m.press('✕')
    expect(useTerrain.getState().sheet).toBe(false)
    expect(chip(m)!.props['data-unlock']).toBe(`${pk}/${QUARRY_CARD_ID}`)
    expect(revealing(m)).toBe(true)
    expect(played).toHaveBeenCalledTimes(2)
    // Esc: the chip is on the Escape stack, and its closer only puts it away.
    expect(escapeTop()).toBe(true)
    await settled()
    expect(chip(m)).toBeUndefined()
    expect(waiting()).toEqual([])
    expect(useTerrain.getState().sheet).toBe(false)
    expect(useBagOpen.getState().tab).toBe('resources')
    // Nothing left on the stack for it, and both cards still held.
    expect(escapeTop()).toBe(false)
    expect(useBlueprints.getState().cards.filter((c) => c.owner === pk)).toHaveLength(2)
    await m.unmount()
  })

  it('no fanfare for a find already seen: looked at in the BLUEPRINTS list before its turn; a tool has its moment all the same', async () => {
    const pk = fresh()
    const find = await findOne(pk)
    seenReady(pk)
    expect(waiting()).toEqual([find])
    // Seen with no chip on screen (the menu or the bag over the stack): BLUEPRINTS opened marks every card in it.
    useItemsSeen.getState().markKind('blueprints', [blueprintSeenAs(cardOf(find))])
    const m = await mount(createElement(Stack))
    expect(chip(m)).toBeUndefined()
    expect(waiting()).toEqual([])
    expect(played).not.toHaveBeenCalled()
    expect(textOf(status(m))).toBe('')
    // A tool's card seen the same way: its chip comes up.
    await grantCompilerIfDue(pk, { [FERROVEIN]: 1 }, draw)
    useItemsSeen.getState().markKind('blueprints', [blueprintSeenAs(cardOf(`${pk}/${COMPILER_CARD_ID}`))])
    await settled()
    expect(chip(m)!.props['data-unlock']).toBe(`${pk}/${COMPILER_CARD_ID}`)
    expect(played).toHaveBeenCalledTimes(1)
    await m.unmount()
  })

  it('a find landing while the bag shows BLUEPRINTS plays nothing after it shuts; a tool landing there plays after it shuts; one under another tab still has its moment', async () => {
    const pk = fresh()
    await as(pk)
    seenReady(pk)
    const m = await mount(createElement(Stack))
    useBagOpen.setState({ tab: 'blueprints' })
    useTerrain.setState({ sheet: true })
    await settled()
    // A find taken while the list is open: looked at there, so let go.
    await findOne(pk)
    await settled()
    expect(waiting()).toEqual([])
    // A tool due while the list is open (the owner's swarm pod, 2026-12-17): it waits for the bag to shut.
    await grantCompilerIfDue(pk, { [GLOWCORE]: 1 }, draw)
    await settled()
    expect(waiting()).toEqual([`${pk}/${COMPILER_CARD_ID}`])
    expect(chip(m)).toBeUndefined()
    useTerrain.setState({ sheet: false })
    useBagOpen.setState({ tab: 'resources' })
    await settled()
    expect(chip(m)!.props['data-unlock']).toBe(`${pk}/${COMPILER_CARD_ID}`)
    expect(played).toHaveBeenCalledTimes(1)
    await m.press('✕')
    // The bag on MINING: the card is not looked at, so it is still NEW and its chip waits.
    useTerrain.setState({ sheet: true })
    await settled()
    await grantQuarryIfDue(pk, { [RUSTBAND]: 1 }, draw)
    await settled()
    expect(waiting()).toEqual([`${pk}/${QUARRY_CARD_ID}`])
    useTerrain.setState({ sheet: false })
    await settled()
    expect(chip(m)!.props['data-unlock']).toBe(`${pk}/${QUARRY_CARD_ID}`)
    expect(played).toHaveBeenCalledTimes(2)
    await m.unmount()
  })

  it('the offer key opens it only while the chip is drawn, once for a held key; the key again closes that bag', async () => {
    const pk = fresh()
    await as(pk)
    await grantCompilerIfDue(pk, { [FERROVEIN]: 1 }, draw)
    // Waiting but not on screen (the stack taken away): the key is left alone.
    expect(openUnlockByKey(false)).toBe(false)
    expect(useTerrain.getState().sheet).toBe(false)
    const m = await mount(createElement(Stack))
    // A repeat is taken and does nothing.
    expect(openOfferedByKey(true)).toBe(true)
    expect(useTerrain.getState().sheet).toBe(false)
    expect(bagOpenedByChip()).toBe(false)
    expect(closeBagOpenedByChip()).toBe(false)
    expect(openOfferedByKey(false)).toBe(true)
    await settled()
    expect(useTerrain.getState().sheet).toBe(true)
    expect(useBagOpen.getState()).toMatchObject({ tab: 'blueprints', focus: `${pk}/${COMPILER_CARD_ID}` })
    expect(chip(m)).toBeUndefined()
    expect(openUnlockByKey(false)).toBe(false)
    // EXAMINE is up, over the bag the chip opened, still on that card: the key closes both.
    expect(examined(m)).toBe(`${pk}/${COMPILER_CARD_ID}`)
    expect(bagOpenedByChip()).toBe(true)
    expect(closeBagOpenedByChip()).toBe(true)
    await settled()
    expect(examined(m)).toBeUndefined()
    expect(useTerrain.getState().sheet).toBe(false)
    // Once: with the bag shut the key is nobody's.
    expect(closeBagOpenedByChip()).toBe(false)
    await m.unmount()
  })

  it('the key opens it with the MENU open beside it, as the chip stays drawn there; never under a modal (owner, 2026-12-18)', async () => {
    const pk = fresh()
    await as(pk)
    await grantCompilerIfDue(pk, { [FERROVEIN]: 1 }, draw)
    const m = await mount(createElement(Stack))
    await settled()
    expect(chip(m)).toBeDefined()
    // A modal up: the key is left alone, asked before the chip's count has dropped (its modalUp check, not the count).
    const modal = registerEscape('modal', () => undefined)
    expect(openUnlockByKey(false)).toBe(false)
    await settled()
    // Then the chip hides under it, and the key stays left alone.
    expect(chip(m)).toBeUndefined()
    expect(openOfferedByKey(false)).toBe(false)
    expect(useTerrain.getState().sheet).toBe(false)
    modal()
    await settled()
    // The MENU open (its panels beside the scene): the chip is drawn, with its Y keycap, so Y opens it.
    const menu = registerEscape('menu', () => undefined)
    await settled()
    expect(chip(m)).toBeDefined()
    expect(openOfferedByKey(false)).toBe(true)
    await settled()
    expect(useTerrain.getState().sheet).toBe(true)
    expect(useBagOpen.getState()).toMatchObject({ tab: 'blueprints', focus: `${pk}/${COMPILER_CARD_ID}` })
    menu()
    await m.unmount()
  })

  it('the key closes only the bag the chip opened, while it stays on that card', async () => {
    const pk = fresh()
    await as(pk)
    await grantCompilerIfDue(pk, { [FERROVEIN]: 1 }, draw)
    const m = await mount(createElement(Stack))
    // A bag opened some other way, on BLUEPRINTS: not the chip's.
    useBagOpen.setState({ tab: 'blueprints', focus: null })
    useTerrain.setState({ sheet: true })
    expect(closeBagOpenedByChip()).toBe(false)
    expect(useTerrain.getState().sheet).toBe(true)
    useTerrain.setState({ sheet: false })
    useBagOpen.setState({ tab: 'resources' })
    await settled()
    // The chip is gone (the list was open), so open it as the chip does, then look at another tab.
    await grantQuarryIfDue(pk, { [FERROVEIN]: 1 }, draw)
    await settled()
    await m.press(OPEN_LABEL)
    expect(bagOpenedByChip()).toBe(true)
    useBagOpen.setState({ tab: 'make' })
    await settled()
    expect(bagOpenedByChip()).toBe(false)
    expect(closeBagOpenedByChip()).toBe(false)
    expect(useTerrain.getState().sheet).toBe(true)
    // Back on BLUEPRINTS by hand: still not the chip's bag any more.
    useBagOpen.setState({ tab: 'blueprints' })
    await settled()
    expect(closeBagOpenedByChip()).toBe(false)
    await m.unmount()
  })

  it('a shard on offer takes the key ahead of the blueprint chip', async () => {
    const pk = fresh()
    await as(pk)
    await grantCompilerIfDue(pk, { [FERROVEIN]: 1 }, draw)
    const was = useShards.getState()
    const selectSecret = vi.fn()
    useShards.setState({ secretByEvent: ((k: string) => (k === 'tower' ? { key: 'tower' } : null)) as never, selectSecret: selectSecret as never })
    const m = await mount(createElement('div', null, createElement(ShardOfferLine), createElement(Stack)))
    offerShard('tower', 'Tower')
    await settled()
    expect(chip(m)).toBeDefined()
    // The first press is the shard's: its card opens, the bag stays shut, the blueprint's chip stays.
    expect(openOfferedByKey(false)).toBe(true)
    await settled()
    expect(selectSecret).toHaveBeenCalledWith('tower')
    expect(useShardOffer.getState().offer).toBeNull()
    expect(useTerrain.getState().sheet).toBe(false)
    expect(chip(m)).toBeDefined()
    // With nothing else offered the next press is the blueprint's.
    expect(openOfferedByKey(false)).toBe(true)
    await settled()
    expect(selectSecret).toHaveBeenCalledTimes(1)
    expect(useTerrain.getState().sheet).toBe(true)
    expect(useBagOpen.getState().focus).toBe(`${pk}/${COMPILER_CARD_ID}`)
    await m.unmount()
    useShards.setState({ secretByEvent: was.secretByEvent, selectSecret: was.selectSecret })
  })

  // The portal's USE takes Y too (hud/portalKey.ts): with a NEW BLUEPRINT chip up as well, the newer of the two takes it.
  const portalHere = (): void => {
    const at = { x: 1n, y: 2n, z: 3n }
    usePortals.setState({ entering: false, offer: { key: `p${Math.random()}`, portal: { at, plane: 0, boxes: [] }, to: { hex: '0'.repeat(64), position: at, plane: 0, label: '' }, from: at, fromPlane: 0, distance: 12n, eta: { oneHop: true, seconds: 1 } } as never })
  }
  const withPortal = async (run: (used: () => number) => Promise<void>): Promise<void> => {
    const was = usePortals.getState().enter
    let n = 0
    usePortals.setState({ enter: async () => { n += 1 } })
    try { await run(() => n) } finally { usePortals.setState({ enter: was, offer: null, entering: false }) }
  }

  it("the portal card's Y works with the MENU open beside it, as the NEW BLUEPRINT chip's does; never under a modal", async () => {
    await withPortal(async (used) => {
      const m = await mount(createElement(PortalChip))
      portalHere()
      await settled()
      const modal = registerEscape('modal', () => undefined)
      expect(openOfferedByKey(false)).toBe(false)
      modal()
      const menu = registerEscape('menu', () => undefined)
      try {
        expect(openOfferedByKey(false)).toBe(true)
        await settled()
        expect(used()).toBe(1)
      } finally { menu() }
      await m.unmount()
    })
  })

  it('the blueprint chip up first, then a portal stepped into: Y uses the portal, and the chip stays', async () => {
    const pk = fresh()
    await as(pk)
    await grantCompilerIfDue(pk, { [FERROVEIN]: 1 }, draw)
    await withPortal(async (used) => {
      const m = await mount(createElement('div', null, createElement(PortalChip), createElement(Stack)))
      expect(chip(m)).toBeDefined()
      portalHere()
      await settled()
      expect(openOfferedByKey(false)).toBe(true)
      await settled()
      expect(used()).toBe(1)
      expect(useTerrain.getState().sheet).toBe(false)
      expect(chip(m)).toBeDefined()
      await m.unmount()
    })
  })

  it('a portal stepped into first, then the blueprint chip: Y opens the blueprint, and the portal waits', async () => {
    const pk = fresh()
    await as(pk)
    await withPortal(async (used) => {
      const m = await mount(createElement('div', null, createElement(PortalChip), createElement(Stack)))
      portalHere()
      await settled()
      await grantCompilerIfDue(pk, { [FERROVEIN]: 1 }, draw)
      await settled()
      expect(chip(m)).toBeDefined()
      expect(openOfferedByKey(false)).toBe(true)
      await settled()
      expect(used()).toBe(0)
      expect(useTerrain.getState().sheet).toBe(true)
      expect(useBagOpen.getState().focus).toBe(`${pk}/${COMPILER_CARD_ID}`)
      expect(usePortals.getState().offer).not.toBeNull()
      await m.unmount()
    })
  })

  it('with the MENU open the newest offer still takes Y: a shard clicked after the portal opens, and the portal waits (review of #1334)', async () => {
    const was = useShards.getState()
    const selectSecret = vi.fn()
    useShards.setState({ secretByEvent: ((k: string) => (k === 'tower' ? { key: 'tower' } : null)) as never, selectSecret: selectSecret as never })
    await withPortal(async (used) => {
      const m = await mount(createElement('div', null, createElement(PortalChip), createElement(ShardOfferLine)))
      portalHere()
      await settled()
      offerShard('tower', 'Tower')
      await settled()
      const menu = registerEscape('menu', () => undefined)
      try {
        expect(openOfferedByKey(false)).toBe(true)
        await settled()
        expect(selectSecret).toHaveBeenCalledWith('tower')
        expect(used()).toBe(0)
        expect(usePortals.getState().offer).not.toBeNull()
      } finally { menu() }
      await m.unmount()
    })
    useShards.setState({ secretByEvent: was.secretByEvent, selectSecret: was.selectSecret })
  })

  it('with the MENU open a shard on offer still takes Y ahead of the blueprint chip (review of #1334)', async () => {
    const pk = fresh()
    await as(pk)
    await grantCompilerIfDue(pk, { [FERROVEIN]: 1 }, draw)
    const was = useShards.getState()
    const selectSecret = vi.fn()
    useShards.setState({ secretByEvent: ((k: string) => (k === 'tower' ? { key: 'tower' } : null)) as never, selectSecret: selectSecret as never })
    const m = await mount(createElement('div', null, createElement(ShardOfferLine), createElement(Stack)))
    offerShard('tower', 'Tower')
    await settled()
    const menu = registerEscape('menu', () => undefined)
    await settled()
    try {
      expect(chip(m)).toBeDefined()
      expect(openOfferedByKey(false)).toBe(true)
      await settled()
      expect(selectSecret).toHaveBeenCalledWith('tower')
      expect(useTerrain.getState().sheet).toBe(false)
      expect(chip(m)).toBeDefined()
    } finally { menu() }
    await m.unmount()
    useShards.setState({ secretByEvent: was.secretByEvent, selectSecret: was.selectSecret })
  })

  it('an offer that has gone never outranks the portal (review of #1329): blueprint up, portal, a shard clicked and put away with its ✕, then Y uses the portal', async () => {
    const pk = fresh()
    await as(pk)
    await grantCompilerIfDue(pk, { [FERROVEIN]: 1 }, draw)
    const was = useShards.getState()
    const selectSecret = vi.fn()
    useShards.setState({ secretByEvent: ((k: string) => (k === 'tower' ? { key: 'tower' } : null)) as never, selectSecret: selectSecret as never })
    await withPortal(async (used) => {
      const m = await mount(createElement('div', null, createElement(PortalChip), createElement(ShardOfferLine), createElement(Stack)))
      expect(chip(m)).toBeDefined()
      portalHere()
      await settled()
      offerShard('tower', 'Tower')
      await settled()
      clearShardOffer()
      await settled()
      expect(openOfferedByKey(false)).toBe(true)
      await settled()
      expect(used()).toBe(1)
      expect(selectSecret).not.toHaveBeenCalled()
      expect(useTerrain.getState().sheet).toBe(false)
      // A blueprint chip that has gone (put away with its ✕) counts no more either: the portal is the key's.
      dismissBlueprintBatch(`${pk}/${COMPILER_CARD_ID}`)
      await settled()
      expect(chip(m)).toBeUndefined()
      portalHere()
      await settled()
      expect(openOfferedByKey(false)).toBe(true)
      expect(used()).toBe(2)
      await m.unmount()
    })
    useShards.setState({ secretByEvent: was.secretByEvent, selectSecret: was.selectSecret })
  })

  it('the keycap follows the modes live: printed while the key is the offer\'s, the tutorial\'s too, gone on the teaching list', async () => {
    const pk = fresh()
    await as(pk)
    await grantCompilerIfDue(pk, { [FERROVEIN]: 1 }, draw)
    // /demo stands on the modes past the tour for everyone: the key is the offer's.
    useDemo.setState({ active: true })
    const m = await mount(createElement(Stack))
    expect(textOf(keycap(m)!)).toBe('Y')
    // The tutorial running, its card folded so the chip shows: the same keys (2026-12-22).
    useDemo.setState({ active: false })
    useTutorial.setState({ active: true, minimized: true, index: CARD_STEP })
    await settled()
    expect(textOf(keycap(m)!)).toBe('Y')
    useTutorial.setState({ active: false, minimized: false, index: 0 })
    // Y is WALK's on the teaching list, so no keycap, with no remount.
    useTeachingList.setState({ on: true })
    await settled()
    expect(chip(m)).toBeDefined()
    expect(keycap(m)).toBeUndefined()
    useTeachingList.setState({ on: false })
    await settled()
    expect(textOf(keycap(m)!)).toBe('Y')
    await m.unmount()
  })

  it('the status region is on the page empty first, then says the words once the chip is up, once', async () => {
    const pk = fresh()
    await as(pk)
    const m = await mount(createElement(Stack))
    // Mounted with nothing to say.
    expect(status(m)).toBeDefined()
    expect(textOf(status(m))).toBe('')
    expect(chip(m)).toBeUndefined()
    const region = status(m)
    await grantCompilerIfDue(pk, { [FERROVEIN]: 1 }, draw)
    await settled()
    // The same region, its words changed: that is what a screen reader announces.
    expect(status(m)).toBe(region)
    expect(textOf(status(m))).toBe(COMPILER_FOUND)
    await m.press('✕')
    expect(textOf(status(m))).toBe('')
    await m.unmount()
  })

  it('is drawn only for the identity it was earned by, and not for an archived card', async () => {
    const a = fresh(), b = fresh()
    await as(a)
    await grantCompilerIfDue(a, { [FERROVEIN]: 1 }, draw)
    const m = await mount(createElement(Stack))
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
    const m = await mount(createElement(Stack))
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

describe('every blueprint obtained raises it, a found card too', () => {
  /** A record somebody else made, as a chest or a bag hands it over: the Compiler's own, from another identity's card. */
  const someRecord = async (): Promise<{ record: ReturnType<typeof cardOf>['record']; title: string }> => {
    const maker = fresh()
    await as(maker)
    await grantCompilerIfDue(maker, { [FERROVEIN]: 1 }, draw)
    return { record: cardOf(`${maker}/${COMPILER_CARD_ID}`).record, title: COMPILER_GIFT.title }
  }

  it('a found card raises it once; taken again while held, nothing; nothing on a reload', async () => {
    const { record, title } = await someRecord()
    const pk = fresh()
    await as(pk)
    resetBlueprintUnlocks()
    const card = useBlueprints.getState().addFound(record, 'someone', fromYours())
    expect(card?.source).toBe('found')
    expect(waiting()).toEqual([card!.rowKey])
    expect(useBlueprintUnlock.getState().queue[0]).toMatchObject({ owner: pk, found: `You found the ${title} blueprint`, played: false })
    // Held already: TAKE A COPY again adds nothing and raises nothing.
    expect(useBlueprints.getState().addFound(record, 'someone', fromYours())).toBeNull()
    expect(waiting()).toHaveLength(1)
    // Its chip, as any other.
    const m = await mount(createElement(Stack))
    expect(chip(m)!.props['data-unlock']).toBe(card!.rowKey)
    expect(played).toHaveBeenCalledTimes(1)
    await m.unmount()
    // A reload: the page's memory gone, the cards read again. Held, so nothing is taken and nothing raised.
    await settled(30)
    resetBlueprintUnlocks()
    useBlueprints.setState({ owner: '', loadedFor: '', cards: [] })
    await as(pk)
    expect(useBlueprints.getState().addFound(record, 'someone', fromYours())).toBeNull()
    const again = await mount(createElement(Stack))
    expect(waiting()).toEqual([])
    expect(chip(again)).toBeUndefined()
    expect(played).toHaveBeenCalledTimes(1)
    await again.unmount()
  })
})

describe('the catch-up for blueprints held from before', () => {
  const card = (owner: string, i: number, source = 'found', archived = false) => ({ rowKey: `${owner}/${i}`, owner, source, at: 1000 + i, archived })

  it('is the 8 most recent found or game cards, the oldest of them first; made and archived ones are left out', () => {
    const cards = [...Array(12).keys()].map((i) => card('me', i))
    const due = catchUpCards([...cards, card('me', 50, 'made'), card('me', 51, 'found', true), card('you', 52), card('me', 53, 'game')], 'me')
    expect(due).toHaveLength(CATCH_UP_MAX)
    expect(CATCH_UP_MAX).toBe(8)
    expect(due.map((c) => c.rowKey)).toEqual(['me/5', 'me/6', 'me/7', 'me/8', 'me/9', 'me/10', 'me/11', 'me/53'])
    expect(catchUpCards(cards, 'me', new Set(['me/11']))[7].rowKey).toBe('me/10')
  })

  it('runs once for an identity, with a count on each; a second identity has its own; the cap of 8 holds', () => {
    const a = fresh(), b = fresh()
    const mine = [...Array(11).keys()].map((i) => card(a, i))
    expect(catchUpDone(a)).toBe(false)
    expect(runBlueprintCatchUp(a, mine, (c) => `found ${c.rowKey}`)).toBe(true)
    expect(waiting()).toEqual([3, 4, 5, 6, 7, 8, 9, 10].map((i) => `${a}/${i}`))
    expect(useBlueprintUnlock.getState().queue[0]).toMatchObject({ catchUp: true, of: { n: 1, total: 8 }, found: `found ${a}/3`, played: false })
    expect(useBlueprintUnlock.getState().queue[7].of).toEqual({ n: 8, total: 8 })
    expect(catchUpDone(a)).toBe(true)
    // Never again: on this page, or after a reload (the page's memory gone, the marker still on the device).
    expect(runBlueprintCatchUp(a, mine, () => '')).toBe(false)
    resetBlueprintUnlocks()
    expect(runBlueprintCatchUp(a, mine, () => '')).toBe(false)
    expect(waiting()).toEqual([])
    // Another identity on this device: its own, once. One card alone carries no count.
    expect(catchUpDone(b)).toBe(false)
    expect(runBlueprintCatchUp(b, [card(b, 1)], () => 'one')).toBe(true)
    expect(waiting()).toEqual([`${b}/1`])
    expect(useBlueprintUnlock.getState().queue[0].of).toBeUndefined()
    expect(runBlueprintCatchUp(b, [card(b, 1)], () => 'one')).toBe(false)
  })

  it('one earned while the tutorial guides waits for its card to go, then has its moment; a folded card is out of the way', async () => {
    const pk = fresh()
    await as(pk)
    seenReady(pk)
    useTutorial.setState({ active: true, minimized: false, index: CARD_STEP })
    const m = await mount(createElement(Stack))
    try {
      await grantCompilerIfDue(pk, { [RUSTBAND]: 1 }, draw)
      await settled()
      expect(waiting()).toHaveLength(1)
      expect(chip(m)).toBeUndefined()
      expect(openUnlockByKey(false)).toBe(false)
      expect(played).not.toHaveBeenCalled()
      useTutorial.setState({ minimized: true })
      await settled()
      expect(chip(m)).toBeDefined()
      expect(played).toHaveBeenCalledTimes(1)
      // Unfolded again: away, still waiting; its moment is not played twice.
      useTutorial.setState({ minimized: false })
      await settled()
      expect(chip(m)).toBeUndefined()
      expect(waiting()).toHaveLength(1)
      useTutorial.setState({ active: false })
      await settled()
      expect(chip(m)).toBeDefined()
      expect(played).toHaveBeenCalledTimes(1)
    } finally {
      useTutorial.setState({ active: false, minimized: false, index: 0 })
      await m.unmount()
    }
  })

  it('waits by the tutorial\'s finish chest until it is opened, or walked away from', async () => {
    const pk = fresh()
    await as(pk)
    seenReady(pk)
    const chestAt = useCyberspace.getState().position, plane = useCyberspace.getState().headPlane
    const away = { ...chestAt, x: chestAt.x + BigInt(CHEST_NEAR) + 1n }
    useTutorialStage.setState({ stage: { ids: { finishChest: 'finish' } } as never })
    useShards.setState({ discovered: { finish: { eventId: 'finish', type: 'chest', at: chestAt, plane, chest: { name: 'finish', lockPubkey: 'lock' } } as never } })
    const m = await mount(createElement(Stack))
    try {
      await grantCompilerIfDue(pk, { [RUSTBAND]: 1 }, draw)
      await settled()
      expect(waiting()).toHaveLength(1)
      expect(chip(m)).toBeUndefined()
      expect(played).not.toHaveBeenCalled()
      // Walked away from, unopened: up. Back beside it: away again, its moment not played twice.
      useCyberspace.setState({ position: away })
      await settled()
      expect(chip(m)).toBeDefined()
      useCyberspace.setState({ position: chestAt })
      await settled()
      expect(chip(m)).toBeUndefined()
      expect(waiting()).toHaveLength(1)
      // Opened by another identity here changes nothing; by this one, the card comes up beside it.
      rememberOpened('someone else', 'finish', 'lock', [])
      await settled()
      expect(chip(m)).toBeUndefined()
      rememberOpened(pk, 'finish', 'lock', [])
      await settled()
      expect(chip(m)).toBeDefined()
      expect(played).toHaveBeenCalledTimes(1)
    } finally {
      useTutorialStage.setState({ stage: null })
      useShards.setState({ discovered: {} })
      useCyberspace.setState({ position: chestAt })
      await m.unmount()
    }
  })

  it('on the page: waits out the tour, then each held card has its moment though it was looked at long ago; never after a reload', async () => {
    const pk = fresh()
    await as(pk)
    await grantCompilerIfDue(pk, { [RUSTBAND]: 1 }, draw)
    await grantQuarryIfDue(pk, { [RUSTBAND]: 1 }, draw)
    forgetMoments(pk)
    // Both looked at long ago.
    seenReady(pk)
    useItemsSeen.getState().markKind('blueprints', useBlueprints.getState().cards.map(blueprintSeenAs))
    // The tour running: nothing yet, and nothing marked.
    useTutorial.setState({ active: true })
    const m = await mount(createElement(Stack))
    expect(chip(m)).toBeUndefined()
    expect(catchUpDone(pk)).toBe(false)
    useTutorial.setState({ active: false })
    await settled()
    expect(catchUpDone(pk)).toBe(true)
    expect(waiting()).toHaveLength(2)
    expect(textOf(chip(m)!)).toContain('1 / 2')
    expect(revealing(m)).toBe(true)
    expect(played).toHaveBeenCalledTimes(1)
    // ✕ puts that one away; the next has its turn. Esc puts that one away too.
    await m.press('✕')
    expect(textOf(chip(m)!)).toContain('2 / 2')
    expect(played).toHaveBeenCalledTimes(2)
    expect(escapeTop()).toBe(true)
    await settled()
    expect(chip(m)).toBeUndefined()
    await m.unmount()
    // A reload: nothing.
    resetBlueprintUnlocks()
    useBlueprints.setState({ owner: '', loadedFor: '', cards: [] })
    await as(pk)
    const again = await mount(createElement(Stack))
    expect(waiting()).toEqual([])
    expect(chip(again)).toBeUndefined()
    expect(played).toHaveBeenCalledTimes(2)
    await again.unmount()
  })

  it('leaves out a card whose moment was raised live before it ran, and opening one keeps the rest waiting', async () => {
    const pk = fresh()
    await as(pk)
    await grantCompilerIfDue(pk, { [RUSTBAND]: 1 }, draw)
    await grantQuarryIfDue(pk, { [RUSTBAND]: 1 }, draw)
    // Earned live (during the tour, say), then the page reloaded before normal play: no second moment for them.
    resetBlueprintUnlocks()
    const m = await mount(createElement(Stack))
    expect(catchUpDone(pk)).toBe(true)
    expect(waiting()).toEqual([])
    await m.unmount()
    // Another identity, both held from before: opening the first one's sheet keeps the second for after the bag.
    const other = fresh()
    await as(other)
    await grantCompilerIfDue(other, { [RUSTBAND]: 1 }, draw)
    await grantQuarryIfDue(other, { [RUSTBAND]: 1 }, draw)
    forgetMoments(other)
    const n2 = await mount(createElement(Stack))
    expect(waiting()).toHaveLength(2)
    await n2.press(OPEN_LABEL)
    expect(chip(n2)).toBeUndefined()
    expect(waiting()).toHaveLength(1)
    useBlueprintUnlock.setState({ examineFor: null })
    useTerrain.setState({ sheet: false })
    useBagOpen.setState({ tab: 'resources', focus: null })
    await settled()
    expect(textOf(chip(n2)!)).toContain('2 / 2')
    await n2.unmount()
  })
})

describe('several taken at once (TAKE ALL) are one batch', () => {
  it('they are one batch however many, with no place among them; one alone is as one found by itself', () => {
    const end = batchBlueprintUnlocks()
    for (let i = 0; i < 11; i++) raiseBlueprintUnlock({ rowKey: `t/${i}`, owner: 't', found: `f${i}` })
    // Nothing until the whole take is done.
    expect(waiting()).toEqual([])
    end()
    end()
    const q = useBlueprintUnlock.getState().queue
    expect(q).toHaveLength(11)
    expect(q.every((u) => inOneNotice(u, q[0]) && u.of === undefined)).toBe(true)
    const one = batchBlueprintUnlocks()
    raiseBlueprintUnlock({ rowKey: 't/20', owner: 't', found: 'f20' })
    one()
    expect(useBlueprintUnlock.getState().queue.filter((u) => inOneNotice(u, useBlueprintUnlock.getState().queue[11])).map((u) => u.rowKey)).toEqual(['t/20'])
  })

  it('Esc puts away every plate waiting from that batch at once, and only that batch; ✕ only the one', async () => {
    const end = batchBlueprintUnlocks()
    for (let i = 0; i < 3; i++) raiseBlueprintUnlock({ rowKey: `e/${i}`, owner: 'e', found: '' })
    end()
    raiseBlueprintUnlock({ rowKey: 'e/alone', owner: 'e', found: '' })
    // ✕ is dismissBlueprintUnlock: one.
    dismissBlueprintBatch('nothing')
    expect(waiting()).toHaveLength(4)
    dismissBlueprintBatch('e/0')
    expect(waiting()).toEqual(['e/alone'])
    dismissBlueprintBatch('e/alone')
    expect(waiting()).toEqual([])
    // The game's gifts granted under one hold are a batch too; on the page, one Esc and none is left.
    const pk = fresh()
    await as(pk)
    const release = holdBlueprintUnlocks()
    await grantCompilerIfDue(pk, { [RUSTBAND]: 1 }, draw)
    await grantQuarryIfDue(pk, { [RUSTBAND]: 1 }, draw)
    release()
    const m = await mount(createElement(Stack))
    expect(waiting()).toHaveLength(2)
    expect(chip(m)).toBeDefined()
    expect(escapeTop()).toBe(true)
    await settled()
    expect(chip(m)).toBeUndefined()
    expect(waiting()).toEqual([])
    expect(useBlueprints.getState().cards.filter((c) => c.owner === pk)).toHaveLength(2)
    expect(played).toHaveBeenCalledTimes(1)
    await m.unmount()
  })
})

describe('several earned at the same moment are one notice (2026-12-22)', () => {
const words = (m: Mounted, cls: string): string => textOf(m.all().find((x) => x.props.className === cls)!)
  const earnTwo = async (pk: string): Promise<void> => {
    const release = holdBlueprintUnlocks()
    await grantQuarryIfDue(pk, { [RUSTBAND]: 1 }, draw)
    await grantCompilerIfDue(pk, { [RUSTBAND]: 1 }, draw)
    release()
  }

  it('one plate counts and names them, with one moment; OPEN shows the list at the first, no sheet, and none is left', async () => {
    const pk = fresh()
    await as(pk)
    await earnTwo(pk)
    const m = await mount(createElement(Stack))
    expect(words(m, 'bp-unlock__kicker')).toBe('2 NEW BLUEPRINTS')
    expect(words(m, 'bp-unlock__name')).toBe('The Compiler, The Quarry Charge')
    await settled()
    expect(textOf(status(m))).toBe('You found 2 blueprints')
    await m.press(OPEN_LABEL)
    expect(useTerrain.getState().sheet).toBe(true)
    expect(useBagOpen.getState()).toMatchObject({ tab: 'blueprints', focus: `${pk}/${COMPILER_CARD_ID}` })
    expect(examined(m)).toBeUndefined()
    expect(waiting()).toEqual([])
    expect(played).toHaveBeenCalledTimes(1)
    await m.unmount()
  })

  it('✕ puts all of them away; the next one earned, by itself, has the plate it always had', async () => {
    const pk = fresh()
    await as(pk)
    await earnTwo(pk)
    const m = await mount(createElement(Stack))
    await m.press('✕')
    expect(waiting()).toEqual([])
    await grantGiftIfDue(POD_GIFT, pk, { [CHRONITE]: 1 }, draw)
    await settled()
    expect(words(m, 'bp-unlock__kicker')).toBe(NEW_BLUEPRINT_LABEL)
    expect(words(m, 'bp-unlock__name')).toBe('The Swarm Pod')
    await m.unmount()
  })

  it('one whose pictures came late, after the plate was let up, joins it and replays nothing', async () => {
    const pk = fresh()
    await as(pk)
    const batch = newUnlockBatch()
    await grantGiftIfDue(COMPILER_GIFT, pk, { [RUSTBAND]: 1 }, draw, batch)
    const m = await mount(createElement(Stack))
    expect(words(m, 'bp-unlock__kicker')).toBe(NEW_BLUEPRINT_LABEL)
    await grantGiftIfDue(QUARRY_GIFT, pk, { [RUSTBAND]: 1 }, draw, batch)
    await settled()
    expect(words(m, 'bp-unlock__kicker')).toBe('2 NEW BLUEPRINTS')
    expect(played).toHaveBeenCalledTimes(1)
    await m.unmount()
  })

  it('more than two are the first and how many more, on a deck; every name is in what a screen reader hears', async () => {
    expect([unlockName(['A']), unlockName(['A', 'B']), unlockName(['A', 'B', 'C'])]).toEqual(['A', 'A, B', 'A and 2 more'])
    const pk = fresh()
    await as(pk)
    const release = holdBlueprintUnlocks()
    await grantQuarryIfDue(pk, { [RUSTBAND]: 1 }, draw)
    await grantCompilerIfDue(pk, { [RUSTBAND]: 1 }, draw)
    await grantGiftIfDue(POD_GIFT, pk, { [CHRONITE]: 1 }, draw)
    release()
    const m = await mount(createElement(Stack))
    const all = waiting().length
    expect(words(m, 'bp-unlock__kicker')).toBe(`${all} NEW BLUEPRINTS`)
    expect(words(m, 'bp-unlock__name')).toMatch(new RegExp(`^The Compiler and ${all - 1} more$`))
    expect(m.all().filter((x) => String(x.props.className).includes('bp-unlock__under'))).toHaveLength(2)
    expect(String(m.all().find((x) => x.props.className === 'bp-unlock__open')!.props['aria-label'])).toMatch(/The Compiler, .*The Swarm Pod/)
    await m.unmount()
  })

  it('the catch-up keeps a chip each', () => {
    const u = { owner: 'c', found: '', played: false, batch: 1, catchUp: true }
    expect(inOneNotice({ ...u, rowKey: 'c/1' }, { ...u, rowKey: 'c/2' })).toBe(false)
  })
})

describe('storage that keeps nothing (full, or refusing)', () => {
  const real = globalThis.localStorage
  /** Reads what it held before; every write throws, as a full quota does. */
  const full = (): void => {
    ;(globalThis as { localStorage?: unknown }).localStorage = { ...real, getItem: (k: string) => real.getItem(k), setItem: () => { throw new Error('QuotaExceededError') }, removeItem: () => { /* kept */ } }
  }
  afterEach(() => { (globalThis as { localStorage?: unknown }).localStorage = real })
  const card = (owner: string, i: number) => ({ rowKey: `${owner}/${i}`, owner, source: 'found', at: 1000 + i })

  it('the marker did not stick: no catch-up on that load, or the next, so nothing replays across reloads', () => {
    const pk = fresh()
    full()
    expect(runBlueprintCatchUp(pk, [card(pk, 1), card(pk, 2)], () => '')).toBe(false)
    expect(waiting()).toEqual([])
    expect(catchUpDone(pk)).toBe(false)
    // Asked again on the same page, and after a reload with storage still full: nothing, every time.
    expect(runBlueprintCatchUp(pk, [card(pk, 1), card(pk, 2)], () => '')).toBe(false)
    resetBlueprintUnlocks()
    expect(runBlueprintCatchUp(pk, [card(pk, 1), card(pk, 2)], () => '')).toBe(false)
    expect(waiting()).toEqual([])
    // Storage working again on a later load: it runs, once.
    ;(globalThis as { localStorage?: unknown }).localStorage = real
    resetBlueprintUnlocks()
    expect(runBlueprintCatchUp(pk, [card(pk, 1), card(pk, 2)], () => '')).toBe(true)
    expect(waiting()).toHaveLength(2)
    resetBlueprintUnlocks()
    expect(runBlueprintCatchUp(pk, [card(pk, 1), card(pk, 2)], () => '')).toBe(false)
  })

  it('a live moment that could not be noted: no catch-up on that load, so its card is not replayed', () => {
    const pk = fresh()
    full()
    expect(raiseBlueprintUnlock({ rowKey: `${pk}/1`, owner: pk, found: '' })).toBe(true)
    expect(waiting()).toEqual([`${pk}/1`])
    // Storage back within the same load: still no catch-up here, which would have counted that card as never raised.
    ;(globalThis as { localStorage?: unknown }).localStorage = real
    expect(runBlueprintCatchUp(pk, [card(pk, 1), card(pk, 2)], () => '')).toBe(false)
    expect(waiting()).toEqual([`${pk}/1`])
    expect(catchUpDone(pk)).toBe(false)
  })
})

describe('tool blueprints first (owner, 2026-12-17: "tool blueprints should be prioritized over all others")', () => {
  const tool = (owner: string, id: string): string => `${owner}/game:${id}`

  it('raised together under one hold, the tools come up first, Compiler, Quarry Charge, Beacon Flare, Swarm Pod, Missile, then the rest as they came', () => {
    const release = holdBlueprintUnlocks()
    for (const k of ['h/aa', tool('h', 'missile'), 'h/bb', tool('h', 'swarm-pod'), tool('h', 'compiler'), tool('h', 'beacon-flare'), tool('h', 'quarry-charge')]) raiseBlueprintUnlock({ rowKey: k, owner: 'h', found: k })
    release()
    expect(waiting()).toEqual([tool('h', 'compiler'), tool('h', 'quarry-charge'), tool('h', 'beacon-flare'), tool('h', 'swarm-pod'), tool('h', 'missile'), 'h/aa', 'h/bb'])
  })

  it('a tool raised after others are waiting goes ahead of them, but never ahead of the one on screen', () => {
    raiseBlueprintUnlock({ rowKey: 'w/aa', owner: 'w', found: 'aa' })
    raiseBlueprintUnlock({ rowKey: 'w/bb', owner: 'w', found: 'bb' })
    markUnlockPlayed('w/aa')
    raiseBlueprintUnlock({ rowKey: tool('w', 'swarm-pod'), owner: 'w', found: 'pod' })
    expect(waiting()).toEqual(['w/aa', tool('w', 'swarm-pod'), 'w/bb'])
    raiseBlueprintUnlock({ rowKey: tool('w', 'compiler'), owner: 'w', found: 'compiler' })
    expect(waiting()).toEqual(['w/aa', tool('w', 'compiler'), tool('w', 'swarm-pod'), 'w/bb'])
  })

  it('orderQueue keeps the order of everything that is not a tool', () => {
    const u = (rowKey: string, played = false) => ({ rowKey, owner: 'o', found: '', played })
    expect(orderQueue([u('o/3'), u('o/1'), u(tool('o', 'missile')), u('o/2')]).map((x) => x.rowKey)).toEqual([tool('o', 'missile'), 'o/3', 'o/1', 'o/2'])
  })

  it('a batch (TAKE ALL) puts its tools first', () => {
    const end = batchBlueprintUnlocks()
    for (let i = 0; i < 3; i++) raiseBlueprintUnlock({ rowKey: `b/${i}`, owner: 'b', found: `f${i}` })
    raiseBlueprintUnlock({ rowKey: tool('b', 'swarm-pod'), owner: 'b', found: 'pod' })
    raiseBlueprintUnlock({ rowKey: tool('b', 'compiler'), owner: 'b', found: 'compiler' })
    end()
    expect(waiting()).toEqual([tool('b', 'compiler'), tool('b', 'swarm-pod'), 'b/0', 'b/1', 'b/2'])
  })

  it('the catch-up: the tools first, always among the 8, then the most recent of the rest, oldest first', () => {
    const card = (rowKey: string, at: number, source = 'found') => ({ rowKey, owner: 'c', source, at })
    const finds = [...Array(10).keys()].map((i) => card(`c/${i}`, 2000 + i))
    // The tools held long before every find.
    const tools = [card(tool('c', 'swarm-pod'), 10, 'game'), card(tool('c', 'compiler'), 30, 'game'), card(tool('c', 'quarry-charge'), 20, 'game')]
    const due = catchUpCards([...finds, ...tools], 'c')
    expect(due.map((c) => c.rowKey)).toEqual([tool('c', 'compiler'), tool('c', 'quarry-charge'), tool('c', 'swarm-pod'), 'c/5', 'c/6', 'c/7', 'c/8', 'c/9'])
    const a = fresh()
    expect(runBlueprintCatchUp(a, [card(`${a}/x`, 5000), { ...card(tool(a, 'swarm-pod'), 10, 'game'), owner: a }, { ...card(`${a}/y`, 4000), owner: a }].map((c) => ({ ...c, owner: a })), () => '')).toBe(true)
    expect(waiting()).toEqual([tool(a, 'swarm-pod'), `${a}/y`, `${a}/x`])
    expect(useBlueprintUnlock.getState().queue[0].of).toEqual({ n: 1, total: 3 })
  })
})

describe("the owner's missing swarm pod moment (2026-12-17: \"its the only one im not getting\")", () => {
  it('a tool raised live behind the catch-up is not let go when an earlier chip opens the bag on BLUEPRINTS', async () => {
    const pk = fresh()
    await as(pk)
    await grantCompilerIfDue(pk, { [RUSTBAND]: 1 }, draw)
    await grantQuarryIfDue(pk, { [RUSTBAND]: 1 }, draw)
    // Held from before the moment existed: the catch-up gives them theirs, on the first load in normal play.
    forgetMoments(pk)
    seenReady(pk)
    useItemsSeen.getState().markKind('blueprints', useBlueprints.getState().cards.map(blueprintSeenAs))
    const m = await mount(createElement(Stack))
    expect(catchUpDone(pk)).toBe(true)
    expect(waiting()).toEqual([`${pk}/${COMPILER_CARD_ID}`, `${pk}/${QUARRY_CARD_ID}`])
    // The swarm pod granted live on that same load (a Chronite held), its record sealed a moment later: behind them.
    expect(await grantGiftIfDue(POD_GIFT, pk, { [CHRONITE]: 1 })).toBe(true)
    await settled()
    expect(waiting()).toEqual([`${pk}/${COMPILER_CARD_ID}`, `${pk}/${QUARRY_CARD_ID}`, `${pk}/${POD_CARD_ID}`])
    // The first chip tapped: the bag on BLUEPRINTS, every card in the list looked at. The pod's moment waits.
    await m.press(OPEN_LABEL)
    expect(waiting()).toEqual([`${pk}/${QUARRY_CARD_ID}`, `${pk}/${POD_CARD_ID}`])
    useBlueprintUnlock.setState({ examineFor: null })
    useTerrain.setState({ sheet: false })
    useBagOpen.setState({ tab: 'resources', focus: null })
    await settled()
    expect(chip(m)!.props['data-unlock']).toBe(`${pk}/${QUARRY_CARD_ID}`)
    await m.press('✕')
    expect(chip(m)!.props['data-unlock']).toBe(`${pk}/${POD_CARD_ID}`)
    expect(revealing(m)).toBe(true)
    expect(played).toHaveBeenCalledTimes(3)
    await m.unmount()
  })
})

describe('review of #1320', () => {
  it('a tool chip waiting for a card archived is let go: brought back the same session, it plays nothing again', async () => {
    const pk = fresh()
    await as(pk)
    seenReady(pk)
    await grantCompilerIfDue(pk, { [RUSTBAND]: 1 }, draw)
    await grantQuarryIfDue(pk, { [RUSTBAND]: 1 }, draw)
    const m = await mount(createElement(Stack))
    expect(chip(m)!.props['data-unlock']).toBe(`${pk}/${COMPILER_CARD_ID}`)
    // The Quarry Charge's card filed away while its chip waits.
    useBlueprints.getState().archive(`${pk}/${QUARRY_CARD_ID}`, true)
    await settled()
    expect(waiting()).toEqual([`${pk}/${COMPILER_CARD_ID}`])
    await m.press('✕')
    expect(chip(m)).toBeUndefined()
    // Brought back: no chip, no second moment.
    useBlueprints.getState().archive(`${pk}/${QUARRY_CARD_ID}`, false)
    await settled()
    expect(waiting()).toEqual([])
    expect(chip(m)).toBeUndefined()
    expect(played).toHaveBeenCalledTimes(1)
    await m.unmount()
  })

  it('nothing is put ahead of the chip on screen, even before its moment has played', async () => {
    raiseBlueprintUnlock({ rowKey: 'v/aa', owner: 'v', found: 'aa' })
    raiseBlueprintUnlock({ rowKey: 'v/bb', owner: 'v', found: 'bb' })
    // Drawn, its moment not played yet.
    noteUnlockOnScreen('v/aa')
    raiseBlueprintUnlock({ rowKey: 'v/game:swarm-pod', owner: 'v', found: 'pod' })
    expect(waiting()).toEqual(['v/aa', 'v/game:swarm-pod', 'v/bb'])
    expect(useBlueprintUnlock.getState().queue[0].played).toBe(false)
    // Nothing on screen: the tool goes first.
    noteUnlockOnScreen(null)
    raiseBlueprintUnlock({ rowKey: 'v/game:compiler', owner: 'v', found: 'compiler' })
    expect(waiting()).toEqual(['v/game:compiler', 'v/game:swarm-pod', 'v/aa', 'v/bb'])
  })

  it('the line notes the chip it draws, and lets go of it when it goes', async () => {
    const pk = fresh()
    const find = await findOne(pk)
    seenReady(pk)
    const m = await mount(createElement(Stack))
    expect(chip(m)!.props['data-unlock']).toBe(find)
    // As if its moment had not played yet: a tool raised now still waits behind the chip on screen.
    useBlueprintUnlock.setState({ queue: useBlueprintUnlock.getState().queue.map((u) => ({ ...u, played: false })) })
    raiseBlueprintUnlock({ rowKey: `${pk}/game:compiler`, owner: pk, found: 'compiler' })
    expect(waiting()[0]).toBe(find)
    await m.unmount()
    // Gone from the screen: nothing pinned.
    expect(orderQueue([{ rowKey: 'z/1', owner: 'z', found: '', played: false }, { rowKey: 'z/game:missile', owner: 'z', found: '', played: false }]).map((u) => u.rowKey)).toEqual(['z/game:missile', 'z/1'])
  })
})
