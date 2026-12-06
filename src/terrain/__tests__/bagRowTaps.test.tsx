/**
 * bagRowTaps.test.tsx: what the review of #1145 found about a row of the bag and its PLACE.
 * - A tap inside a confirmation a row opened (DELETE, PUBLISH: drawn in a portal, its clicks still handed to the row by
 *   React) never picks or equips the row behind it.
 * - From the keyboard a row picks on Enter or Space, as a tap does.
 * - In MAIN, PLACE aims first (store/mainPlace.ts): a spot your body takes is refused in the bag's line, nothing starts,
 *   and the bag and what is picked stay as they were.
 * - The way back from a placement brings back what was picked, where the list was scrolled and the menu to return to.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const main = vi.hoisted(() => ({ retired: true, mode: 'terrain' as string, close: null as string | null, began: 0, ended: 0, aiming: false }))
vi.mock('../../store/mainPlace', () => ({
  beginMainPlacing: () => { main.began++; return main.close },
  endMainPlacing: () => { main.ended++ },
  mainPlacing: () => main.aiming,
}))
vi.mock('../../store/modeOrder', async (orig) => ({ ...(await orig<typeof import('../../store/modeOrder')>()), customModesApply: () => main.retired }))
vi.mock('../../store/padMode', async (orig) => ({ ...(await orig<typeof import('../../store/padMode')>()), currentPadMode: () => main.mode }))

import { mountHook } from '../../test/hookRoot'
import { useTerrain } from '../../store/useTerrain'
import { useShards } from '../../store/useShards'
import { bagClosed, bagView, restoreView, useBagOpen, type BagPick } from '../bagOpen'
import { placeFromBag, tapFromElsewhere, useBagRow } from '../bagPlace'

const ENTRY = { kind: 'item' as const, id: 'k1', name: 'Silver Key' }
const PICK: BagPick = { tab: 'items', key: 'k1', name: 'Silver Key', entry: ENTRY }

/** An element of the row, and one outside it (a portal's confirmation): the row's `contains` tells them apart. */
const inRow = { closest: () => null }
const inPortal = { closest: () => null }
const row = { contains: (n: unknown) => n === inRow }

beforeEach(() => {
  bagClosed()
  Object.assign(main, { retired: true, mode: 'terrain', close: null, began: 0, ended: 0, aiming: false })
  useTerrain.setState({ sheet: true })
})
afterEach(() => { bagClosed(); useTerrain.setState({ sheet: false }) })

describe('a row of the bag', () => {
  it('tapFromElsewhere: a click from outside the row\'s own elements', () => {
    expect(tapFromElsewhere({ target: inPortal as unknown as EventTarget, currentTarget: row as unknown as EventTarget })).toBe(true)
    expect(tapFromElsewhere({ target: inRow as unknown as EventTarget, currentTarget: row as unknown as EventTarget })).toBe(false)
    // No row to ask (a test's bare event): not from elsewhere.
    expect(tapFromElsewhere({ target: null, currentTarget: null })).toBe(false)
  })

  it('a tap inside a confirmation the row opened neither picks nor equips the row', async () => {
    const h = mountHook(() => useBagRow('items', 'k1', 'Silver Key', ENTRY, undefined), undefined)
    const tap = (target: unknown): void => h.current().onClick({ target, currentTarget: row } as never)
    tap(inPortal)
    expect(useBagOpen.getState().pick).toBeNull()
    // The bag opened for a slot: the confirmation's tap does not equip it either.
    useBagOpen.setState({ forSlot: true })
    const before = useTerrain.getState().inventory
    tap(inPortal)
    expect(useTerrain.getState().inventory).toBe(before)
    useBagOpen.setState({ forSlot: false })
    // A tap on the row itself still picks it.
    tap(inRow)
    expect(useBagOpen.getState().pick?.key).toBe('k1')
    await h.unmount()
  })

  it('picks on Enter or Space when the row itself has focus, not when a button in it does', async () => {
    const h = mountHook(() => useBagRow('items', 'k1', 'Silver Key', ENTRY, undefined), undefined)
    let stopped = 0
    const key = (k: string, target: unknown): void => h.current().onKeyDown({ key: k, target, currentTarget: row, preventDefault: () => { stopped++ } } as never)
    key('Enter', inRow)
    expect(useBagOpen.getState().pick).toBeNull()
    key('Enter', row)
    expect(useBagOpen.getState().pick?.key).toBe('k1')
    expect(stopped).toBe(1)
    useBagOpen.setState({ pick: null })
    key(' ', row)
    expect(useBagOpen.getState().pick?.key).toBe('k1')
    key('a', row)
    expect(stopped).toBe(2)
    await h.unmount()
  })
})

describe('PLACE from the bag in MAIN', () => {
  it('aims first: a spot your body takes is refused, nothing starts, and the bag and its pick stay', () => {
    main.close = 'Too close: step back to place it.'
    useBagOpen.setState({ tab: 'items', pick: PICK, menuBack: true })
    const start = vi.fn(() => null)
    expect(placeFromBag('items', start)).toBe('Too close: step back to place it.')
    expect(start).not.toHaveBeenCalled()
    expect(useTerrain.getState().sheet).toBe(true)
    expect(useBagOpen.getState().pick).toEqual(PICK)
    expect(useBagOpen.getState().menuBack).toBe(true)
    expect(useBagOpen.getState().returnTo).toBeNull()
  })

  it('aimed, a refusal from the placement itself stops the aim and leaves the bag as it was', () => {
    useBagOpen.setState({ tab: 'items', pick: PICK, menuBack: true })
    expect(placeFromBag('items', () => 'Nothing to place.')).toBe('Nothing to place.')
    expect(main.began).toBe(1)
    expect(main.ended).toBe(1)
    expect(useTerrain.getState().sheet).toBe(true)
    expect(useBagOpen.getState().menuBack).toBe(true)
    expect(useBagOpen.getState().returnTo).toBeNull()
  })

  it('aimed and started: the bag closes, its view kept for the way back', () => {
    useBagOpen.setState({ tab: 'items', pick: PICK })
    expect(placeFromBag('items', () => null)).toBeNull()
    expect(main.began).toBe(1)
    expect(useTerrain.getState().sheet).toBe(false)
    expect(useBagOpen.getState().returnTo?.pick).toEqual(PICK)
  })

  it('with a placement lined up already (its cards up in MAIN): refused before aiming, and that placement is left alone', () => {
    const lined = { kind: 'shard' } as unknown as NonNullable<ReturnType<typeof useShards.getState>['pending']>
    const cancel = vi.fn()
    const real = useShards.getState().cancelDeploy
    useShards.setState({ pending: lined, placedLast: null, deployStatus: 'idle', cancelDeploy: cancel })
    main.aiming = true
    try {
      useBagOpen.setState({ tab: 'items', pick: PICK })
      const start = vi.fn(() => null)
      expect(placeFromBag('items', start)).toBe('Finish or cancel what is lined up first.')
      expect(start).not.toHaveBeenCalled()
      expect(main.began).toBe(0)
      expect(main.ended).toBe(0)
      expect(cancel).not.toHaveBeenCalled()
      expect(useShards.getState().pending).toBe(lined)
      expect(useBagOpen.getState().pick).toEqual(PICK)
      expect(useTerrain.getState().sheet).toBe(true)
      // A hide still sending: refused too, in its own words.
      useShards.setState({ pending: null, deployStatus: 'working' })
      expect(placeFromBag('items', start)).toBe('Still sending. Try again in a moment.')
      expect(cancel).not.toHaveBeenCalled()
    } finally {
      useShards.setState({ pending: null, placedLast: null, deployStatus: 'idle', cancelDeploy: real })
    }
  })

  it('a refusal after aiming undoes only what this press started: the deploy it lined up, not an aim taken before', () => {
    const cancel = vi.fn(() => useShards.setState({ pending: null }))
    const real = useShards.getState().cancelDeploy
    useShards.setState({ pending: null, placedLast: null, deployStatus: 'idle', cancelDeploy: cancel })
    main.aiming = true
    try {
      const mine = { kind: 'shard' } as unknown as NonNullable<ReturnType<typeof useShards.getState>['pending']>
      expect(placeFromBag('items', () => { useShards.setState({ pending: mine }); return 'That spot is taken.' })).toBe('That spot is taken.')
      expect(cancel).toHaveBeenCalledTimes(1)
      expect(main.ended).toBe(0)
    } finally {
      useShards.setState({ pending: null, cancelDeploy: real })
    }
  })

  it('in BUILD (not retired) or out of MAIN, no aim is asked for', () => {
    main.retired = false
    expect(placeFromBag('items', () => null)).toBeNull()
    main.retired = true
    main.mode = 'view'
    useTerrain.setState({ sheet: true })
    expect(placeFromBag('items', () => null)).toBeNull()
    expect(main.began).toBe(0)
  })
})

describe('the way back', () => {
  it('brings back what was picked, the scroll and the menu to return to', () => {
    useBagOpen.setState({ tab: 'items', itemsChip: 'keys', pick: PICK, menuBack: true, scroll: 240 })
    const view = bagView('items')
    bagClosed()
    expect(useBagOpen.getState().pick).toBeNull()
    restoreView(view)
    const s = useBagOpen.getState()
    expect(s.pick).toEqual(PICK)
    expect(s.menuBack).toBe(true)
    expect(s.scroll).toBe(240)
    expect(s.itemsChip).toBe('keys')
  })
})
