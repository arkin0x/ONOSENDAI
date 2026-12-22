/**
 * A ship's blueprint card and the notice already on screen (coordinator, 2026-12-22: "a ship's card, and only a ship's,
 * may take the place of a blueprint notice already on screen. The Sailfin is the moment of this launch"): it goes
 * ahead of it; the notice passed stands right behind it, whole; never while that notice is in somebody's hands; and no
 * other card is given the same right.
 */
import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) }, clear: () => { mem.clear() }, key: () => null, get length() { return mem.size },
  }
}
vi.mock('../../hooks/useReducedMotion', () => ({ useReducedMotion: () => false, prefersReducedMotion: () => false }))
vi.mock('../blueprint/BlueprintModel', async () => {
  const { createElement: h } = await import('react')
  return { BlueprintModel: () => h('i', { 'data-model': '' }) }
})

import { createElement } from 'react'
import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { mount, settled, type Host, type Mounted } from '../../test/elementRoot'
import { useBlueprints } from '../../store/useBlueprints'
import { useCyberspace } from '../../store/useCyberspace'
import { useTerrain } from '../../store/useTerrain'
import { useBagOpen } from '../../terrain/bagOpen'
import { useItemsSeen } from '../../store/useItemsSeen'
import { sfx } from '../../lib/sfx'
import {
  holdBlueprintUnlocks, markUnlockPlayed, noteExamineFor, noteOpenedFor, noteUnlockHeld, noteUnlockOnScreen, orderQueue, raiseBlueprintUnlock,
  resetBlueprintUnlocks, useBlueprintUnlock, type BlueprintUnlock,
} from '../../store/blueprintUnlock'
import { COMPILER_CARD_ID, QUARRY_CARD_ID, grantCompilerIfDue, grantQuarryIfDue } from '../../lib/blueprint/gameBlueprint'
import { AURORA_CARD_ID, FLARE_CARD_ID, POD_CARD_ID, isShipCard } from '../../lib/blueprint/gameCard'
import { RUSTBAND } from '../../lib/blueprint/recipes'
import { SAILFIN, SKIFF } from '../../lib/ships/shipDef'
import { BlueprintUnlockLine, TAP_DONE_MS, resetUnlockAnnounced } from '../BlueprintUnlockChip'

const me = 'a'.repeat(64)
const key = (card: string): string => `${me}/${card}`
const SHIP = key(SAILFIN.cardId), OTHER_SHIP = key(SKIFF.cardId)
const waiting = (): string[] => useBlueprintUnlock.getState().queue.map((u) => u.rowKey)
const raise = (rowKey: string, batch?: number): void => { raiseBlueprintUnlock({ rowKey, owner: me, found: 'You found a blueprint', ...(batch !== undefined ? { batch } : {}) }) }
/** The game's first cards raised as they are for a new player: together, one notice, the first of them on screen and played. */
function noticeUp(): string[] {
  const release = holdBlueprintUnlocks()
  for (const c of [COMPILER_CARD_ID, QUARRY_CARD_ID, FLARE_CARD_ID, POD_CARD_ID, AURORA_CARD_ID]) raise(key(c))
  release()
  const first = waiting()[0]
  noteUnlockOnScreen(first)
  markUnlockPlayed(first)
  return waiting()
}

beforeEach(() => { resetBlueprintUnlocks(); resetUnlockAnnounced(); try { localStorage.clear() } catch { /* none */ } })

describe('a ship\'s card and the notice on screen', () => {
  it('goes ahead of it, and the notice it passed stands right behind it, whole and in its order', () => {
    const before = noticeUp()
    expect(before).toHaveLength(5)
    raise(SHIP)
    expect(waiting()).toEqual([SHIP, ...before])
    // Nothing lost of the notice passed: every one of it still waits, still one notice, its moment not owed again.
    const q = useBlueprintUnlock.getState().queue
    expect(new Set(q.slice(1).map((u) => u.batch)).size).toBe(1)
    expect(q.slice(1).every((u) => u.played)).toBe(true)
    expect(q[0].played).toBe(false)
  })

  it('waits while a finger or the pointer is on the notice, or the focus in it, and takes its place when they let go', () => {
    const before = noticeUp()
    noteUnlockHeld(true)
    raise(SHIP)
    expect(waiting()[0]).toBe(before[0])
    expect(waiting()).toContain(SHIP)
    noteUnlockHeld(false)
    expect(waiting()).toEqual([SHIP, ...before])
  })

  it('waits while the notice is open, in the bag or as its sheet, and takes its place when that is shut', () => {
    for (const [open, shut] of [[() => noteOpenedFor(key(COMPILER_CARD_ID)), () => noteOpenedFor(null)], [() => noteExamineFor(key(COMPILER_CARD_ID)), () => noteExamineFor(null)]] as const) {
      resetBlueprintUnlocks()
      const before = noticeUp()
      open()
      raise(SHIP)
      expect(waiting()[0]).toBe(before[0])
      shut()
      expect(waiting()).toEqual([SHIP, ...before])
    }
  })

  it('writes nothing to this device and touches no card: after a reload everything is as a reload leaves it today', () => {
    noticeUp()
    noteUnlockHeld(true)
    raise(SHIP)
    const cards = useBlueprints.getState().cards
    const set = vi.spyOn(localStorage, 'setItem')
    // The pass itself: the hand lets go.
    noteUnlockHeld(false)
    expect(waiting()[0]).toBe(SHIP)
    expect(set).not.toHaveBeenCalled()
    expect(useBlueprints.getState().cards).toBe(cards)
    expect(new Set(waiting()).size).toBe(6)
    set.mockRestore()
  })
})

describe('only a ship\'s card', () => {
  it('a tool\'s card raised while a notice is on screen waits behind it, as ever', () => {
    raise(key(QUARRY_CARD_ID))
    noteUnlockOnScreen(key(QUARRY_CARD_ID)); markUnlockPlayed(key(QUARRY_CARD_ID))
    raise(key(COMPILER_CARD_ID))
    expect(waiting()).toEqual([key(QUARRY_CARD_ID), key(COMPILER_CARD_ID)])
    // And a find's, behind both.
    raise(key('f'.repeat(64)))
    expect(waiting()).toEqual([key(QUARRY_CARD_ID), key(COMPILER_CARD_ID), key('f'.repeat(64))])
  })

  it('is told by the ship kinds\' own card ids, and by nothing else', () => {
    expect(isShipCard(SHIP)).toBe(true)
    expect(isShipCard(OTHER_SHIP)).toBe(true)
    for (const c of [COMPILER_CARD_ID, QUARRY_CARD_ID, FLARE_CARD_ID, POD_CARD_ID, AURORA_CARD_ID, 'f'.repeat(64), '']) expect(isShipCard(key(c))).toBe(false)
  })

  it('a second ship\'s card never passes a ship\'s that is on screen or has played', () => {
    raise(SHIP)
    noteUnlockOnScreen(SHIP); markUnlockPlayed(SHIP)
    raise(OTHER_SHIP)
    expect(waiting()).toEqual([SHIP, OTHER_SHIP])
  })

  it('orderQueue alone decides it, for blueprint notices only: no other notice of the app reads the hold or the ship rule', () => {
    const u = (rowKey: string, played = false): BlueprintUnlock => ({ rowKey, owner: me, found: '', played })
    expect(orderQueue([u(key(COMPILER_CARD_ID), true), u(SHIP)], key(COMPILER_CARD_ID), false).map((x) => x.rowKey)).toEqual([SHIP, key(COMPILER_CARD_ID)])
    expect(orderQueue([u(key(COMPILER_CARD_ID), true), u(SHIP)], key(COMPILER_CARD_ID), true).map((x) => x.rowKey)).toEqual([key(COMPILER_CARD_ID), SHIP])
    // The chest's, the badge's, storage's and the chain's notices are other components: none of them imports this queue's rule.
    const hud = resolve(__dirname, '..')
    const users = readdirSync(hud).filter((f) => /\.tsx?$/.test(f)).filter((f) => /noteUnlockHeld|isShipCard|orderQueue/.test(readFileSync(resolve(hud, f), 'utf8')))
    expect(users).toEqual(['BlueprintUnlockChip.tsx'])
  })
})

describe('on the page', () => {
  const chip = (m: Mounted): Host | undefined => m.all().find((h) => typeof h.props.className === 'string' && /(^| )bp-unlock( |$)/.test(h.props.className as string))
  const draw = async () => ({ iso: 'data:image/png;base64,iVBORw0KGgo=', z: 'data:image/png;base64,iVBORw0KGgo=' })

  it('the old notice leaves and the ship\'s card comes in with its own moment; under a pointer it stays until the pointer leaves; put away, the old one is back whole', async () => {
    const played = vi.spyOn(sfx, 'play').mockReturnValue(true)
    const pk = 'c'.repeat(64)
    useItemsSeen.setState({ owner: '', ready: false }); useTerrain.setState({ sheet: false }); useBagOpen.setState({ tab: 'resources', focus: null })
    useCyberspace.setState({ identity: { ...useCyberspace.getState().identity, pubkey: pk } })
    await useBlueprints.getState().load(pk)
    await grantCompilerIfDue(pk, { [RUSTBAND]: 1 }, draw)
    await grantQuarryIfDue(pk, { [RUSTBAND]: 1 }, draw)
    // A ship's card in the bag: the Compiler's record under the ship's card id stands in for it here.
    const compiler = useBlueprints.getState().cards.find((c) => c.rowKey === `${pk}/${COMPILER_CARD_ID}`)!
    const ship = `${pk}/${SAILFIN.cardId}`
    useBlueprints.setState({ cards: [...useBlueprints.getState().cards, { ...compiler, rowKey: ship }] })
    const m = await mount(createElement(BlueprintUnlockLine))
    const old = chip(m)!.props['data-unlock'] as string
    expect(old).toBe(`${pk}/${COMPILER_CARD_ID}`)
    // The pointer on it: the ship's card raised now waits.
    ;(chip(m)!.props.onPointerEnter as (e: unknown) => void)({ pointerType: 'mouse' })
    raiseBlueprintUnlock({ rowKey: ship, owner: pk, found: 'You found the Sailfin blueprint' })
    await settled()
    expect(chip(m)!.props['data-unlock']).toBe(old)
    // The pointer leaves: the old notice is gone from the screen and the ship's card is there, its moment playing.
    ;(chip(m)!.props.onPointerLeave as (e: unknown) => void)({ pointerType: 'mouse' })
    await settled()
    expect(chip(m)!.props['data-unlock']).toBe(ship)
    expect(String(chip(m)!.props.className)).toMatch(/is-revealing/)
    expect(useBlueprintUnlock.getState().queue.map((u) => u.rowKey)).toEqual([ship, `${pk}/${COMPILER_CARD_ID}`, `${pk}/${QUARRY_CARD_ID}`])
    // The ship's card put away: the notice it passed is back, both of it, with no second moment.
    const sounds = played.mock.calls.length
    await m.press('✕')
    await settled()
    expect(chip(m)!.props['data-unlock']).toBe(old)
    expect(useBlueprintUnlock.getState().queue.map((u) => u.rowKey)).toEqual([`${pk}/${COMPILER_CARD_ID}`, `${pk}/${QUARRY_CARD_ID}`])
    expect(String(chip(m)!.props.className)).not.toMatch(/is-revealing/)
    expect(played.mock.calls.length).toBe(sounds)
    await m.unmount()
    played.mockRestore()
  })

  /** A new player's two notices up and a ship's card in the bag, not raised yet. */
  async function up(pk: string): Promise<{ m: Mounted; old: string; ship: string; played: ReturnType<typeof vi.spyOn> }> {
    const played = vi.spyOn(sfx, 'play').mockReturnValue(true)
    useItemsSeen.setState({ owner: '', ready: false }); useTerrain.setState({ sheet: false }); useBagOpen.setState({ tab: 'resources', focus: null })
    useCyberspace.setState({ identity: { ...useCyberspace.getState().identity, pubkey: pk } })
    await useBlueprints.getState().load(pk)
    await grantCompilerIfDue(pk, { [RUSTBAND]: 1 }, draw)
    const compiler = useBlueprints.getState().cards.find((c) => c.rowKey === `${pk}/${COMPILER_CARD_ID}`)!
    const ship = `${pk}/${SAILFIN.cardId}`
    useBlueprints.setState({ cards: [...useBlueprints.getState().cards, { ...compiler, rowKey: ship }] })
    const m = await mount(createElement(BlueprintUnlockLine))
    return { m, old: `${pk}/${COMPILER_CARD_ID}`, ship, played }
  }
  const call = (m: Mounted, name: string, e: unknown): void => { (chip(m)!.props[name] as (e: unknown) => void)(e) }
  const cross = (m: Mounted): Host => m.all().find((h) => typeof h.props['aria-label'] === 'string' && /^Dismiss /.test(h.props['aria-label'] as string))!
  const finger = { pointerType: 'touch' }

  it('a finger down on the old notice holds the ship\'s card back until it is lifted AND its tap is done', async () => {
    const { m, old, ship, played } = await up('d'.repeat(64))
    call(m, 'onPointerDown', finger)
    raiseBlueprintUnlock({ rowKey: ship, owner: 'd'.repeat(64), found: 'You found the Sailfin blueprint' })
    await settled()
    expect(chip(m)!.props['data-unlock']).toBe(old)
    // Lifted, and the finger's leave that follows: the tap's click has not come yet, so the old card is still there.
    call(m, 'onPointerUp', finger); call(m, 'onPointerLeave', finger)
    await settled()
    expect(chip(m)!.props['data-unlock']).toBe(old)
    // The tap's click lands on the card it began on: the old notice's ✕ puts the old notice away, never the ship's card.
    ;(cross(m).props.onClick as (e: unknown) => void)({ detail: 1 })
    await settled()
    expect(useBlueprintUnlock.getState().queue.map((u) => u.rowKey)).toEqual([ship])
    expect(chip(m)!.props['data-unlock']).toBe(ship)
    await m.unmount(); played.mockRestore()
  })

  it('lifted with no tap after it, the ship\'s card comes once the tap\'s time is over, not before', async () => {
    const { m, old, ship, played } = await up('e'.repeat(64))
    call(m, 'onPointerDown', finger)
    raiseBlueprintUnlock({ rowKey: ship, owner: 'e'.repeat(64), found: 'You found the Sailfin blueprint' })
    call(m, 'onPointerUp', finger)
    await new Promise((r) => setTimeout(r, TAP_DONE_MS - 150)); await settled()
    expect(chip(m)!.props['data-unlock']).toBe(old)
    await new Promise((r) => setTimeout(r, 300)); await settled()
    expect(chip(m)!.props['data-unlock']).toBe(ship)
    await m.unmount(); played.mockRestore()
  })

  it('a tap that began on another card never puts a ship\'s card away or opens it; its own tap, and a key, do', async () => {
    const { m, ship, played } = await up('f'.repeat(64))
    raiseBlueprintUnlock({ rowKey: ship, owner: 'f'.repeat(64), found: 'You found the Sailfin blueprint' })
    await settled()
    expect(chip(m)!.props['data-unlock']).toBe(ship)
    // A click with a pointer that never went down on this card: nothing.
    ;(cross(m).props.onClick as (e: unknown) => void)({ detail: 1 })
    await settled()
    expect(chip(m)!.props['data-unlock']).toBe(ship)
    expect(useTerrain.getState().sheet).toBe(false)
    // Its own tap: down on it, then the click.
    call(m, 'onPointerDown', finger)
    ;(cross(m).props.onClick as (e: unknown) => void)({ detail: 1 })
    await settled()
    expect(useBlueprintUnlock.getState().queue.map((u) => u.rowKey)).not.toContain(ship)
    await m.unmount(); played.mockRestore()
  })

  it('the mouse leaving does not let go of a notice the focus is still in', async () => {
    const { m, old, ship, played } = await up('9'.repeat(64))
    call(m, 'onFocus', {}); call(m, 'onPointerEnter', { pointerType: 'mouse' })
    raiseBlueprintUnlock({ rowKey: ship, owner: '9'.repeat(64), found: 'You found the Sailfin blueprint' })
    call(m, 'onPointerLeave', { pointerType: 'mouse' })
    await settled()
    expect(chip(m)!.props['data-unlock']).toBe(old)
    call(m, 'onBlur', { relatedTarget: null, currentTarget: { contains: () => false } })
    await settled()
    expect(chip(m)!.props['data-unlock']).toBe(ship)
    await m.unmount(); played.mockRestore()
  })
})
