/**
 * brawlerRound10.test.tsx - the Brawler, round 10 (owner, 2026-12-29, after flying the combined build;
 * onosendai/ships/SHIP-CAPABILITIES.md):
 * - BACK folds a seat menu exactly as a tap elsewhere and Esc do, through one fold, for HARDPOINT and UTILITY alike;
 * - a hold's key, held, opens its menu with the hold lit and works it; let go, the menu folds (two keys: at the last);
 *   the keys are the kind's (seatKeys), with no ship named in the code;
 * - no number in the gatling's reticle.
 * Nothing here sends anything.
 */

const win = Object.assign(new EventTarget(), { setInterval, clearInterval, setTimeout, clearTimeout })
;(globalThis as { window?: unknown }).window = (globalThis as { window?: unknown }).window ?? win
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

import '../../../../test/materialsOn'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../../../terrain/HeldCompiler', () => ({ HeldCompiler: () => null }))
const ahead = vi.hoisted(() => ({ n: 0 }))
vi.mock('../../../../store/walkAhead', async (orig) => ({ ...(await orig<object>()), eventsAhead: () => ahead.n }))

import { createElement } from 'react'
import { mount, settled, textOf, type Host, type Mounted } from '../../../../test/elementRoot'
import { SeatWeaponTools, terrainKeys } from '../../../../terrain/TerrainView'
import { BRAWLER, SAILFIN, type ShipKind } from '../../shipDef'
import { FOLD_MS, SPLIT_MAIN_CLASS, foldSplit, openSplit, tapFolds } from '../../splitMenu'
import { gatherBeam } from '../../gatherBeam'
import { seatGun } from '../../seatWeapon'
import { useShip } from '../../../../store/useShip'
import { escapeSeatMenu, foldWeaponOnTap, resetSeatWeaponForTest, useSeatGun, useWeaponMenu } from '../../../../store/useSeatWeapon'
import { foldUtilityOnTap, resetSeatUtilityForTest, useGather, useUltra, useUtilityMenu, useWorkPad } from '../../../../store/useSeatUtility'
import { keyLabel, pressSeatKey, releaseSeatKey, releaseSeatKeys, resetSeatKeysForTest, seatHoldOfKey, seatMenuOf, useSeatKeys } from '../../../../store/seatKeys'
import { drawDashNumbers } from '../hud'

const seat = (k: ShipKind | null): void => { useShip.setState({ seated: k }) }
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
const folded = async (): Promise<void> => { await wait(FOLD_MS + 30); await settled() }

afterEach(() => {
  releaseSeatKeys()
  seat(null)
  resetSeatKeysForTest()
  resetSeatUtilityForTest()
  resetSeatWeaponForTest()
  ahead.n = 0
})

const byClass = (m: Mounted, cls: string): Host | undefined => m.all().find((h) => String(h.props.className ?? '').split(' ').includes(cls))
const cls = (m: Mounted, c: string): string => String(byClass(m, c)?.props.className ?? '')
const tap = (h: Host): void => { (h.props.onPointerDown as (e: unknown) => void)({ preventDefault() {}, stopPropagation() {}, pointerId: 1, pointerType: 'touch', currentTarget: { releasePointerCapture() {}, setPointerCapture() {} } }) }
const hardpointBtn = (m: Mounted): Host => m.all().find((h) => String(h.props.className ?? '').split(' ').includes('terrain-act--weapon') && !String(h.props.className).includes('terrain-act--utility'))!
const utilityBtn = (m: Mounted): Host => byClass(m, 'terrain-act--utility')!
const tools = (): Promise<Mounted> => mount(createElement(SeatWeaponTools, { holds: BRAWLER.weapon!, utility: BRAWLER.utility!, theme: BRAWLER.seatButtons, keys: BRAWLER.seatKeys }))

describe('BACK folds a menu as a tap elsewhere and Esc do', () => {
  it('a tap on a menu\'s own button (BACK) is never also a tap elsewhere: one fold, never folded and opened again', () => {
    const onMain = { closest: (sel: string) => (sel === `.${SPLIT_MAIN_CLASS}` ? {} : null) } as unknown as EventTarget
    expect(tapFolds(onMain, false)).toBe(false)
    expect(tapFolds({ closest: () => null } as unknown as EventTarget, false)).toBe(true)
    seat(BRAWLER)
    openSplit(useWeaponMenu)
    foldWeaponOnTap(onMain)
    expect(useWeaponMenu.getState().open).toBe(true)
    openSplit(useUtilityMenu)
    foldUtilityOnTap(onMain)
    expect(useUtilityMenu.getState().open).toBe(true)
  })

  for (const menu of ['hardpoint', 'utility'] as const) {
    it(`${menu.toUpperCase()}: BACK, Esc and a tap elsewhere each fold it the same way, its holds sliding back in, then gone`, async () => {
      seat(BRAWLER)
      const m = await tools()
      const btn = (): Host => (menu === 'hardpoint' ? hardpointBtn(m) : utilityBtn(m))
      const store = menu === 'hardpoint' ? useWeaponMenu : useUtilityMenu
      const hold = menu === 'hardpoint' ? 'terrain-act--fire' : 'terrain-act--gather'
      try {
        const ways: Array<[string, () => void]> = [
          ['BACK', () => tap(btn())],
          ['Esc', () => { expect(escapeSeatMenu()).toBe(true) }],
          ['a tap elsewhere', () => { window.dispatchEvent(new Event('pointerdown')) }],
        ]
        const seen: string[] = []
        for (const [, close] of ways) {
          tap(btn())
          await settled()
          expect(store.getState()).toEqual({ open: true, folding: false })
          expect(textOf(btn())).toContain('BACK')
          close()
          await settled()
          // Closed at once (nothing pressable, the button itself again), its holds still drawn, folding back in.
          expect(store.getState()).toEqual({ open: false, folding: true })
          expect(textOf(btn())).not.toContain('BACK')
          seen.push(cls(m, hold).split(' ').filter((c) => c === 'is-folding' || c.startsWith('terrain-act--split')).sort().join(' '))
          await folded()
          expect(store.getState()).toEqual({ open: false, folding: false })
          expect(byClass(m, hold)).toBeUndefined()
        }
        // All three looked the same.
        expect(new Set(seen).size).toBe(1)
        expect(seen[0]).toContain('is-folding')
      } finally { await m.unmount() }
    })
  }

  it('opened again while it folds: open at once, the fold stopped', async () => {
    seat(BRAWLER)
    openSplit(useWeaponMenu)
    foldSplit(useWeaponMenu)
    openSplit(useWeaponMenu)
    expect(useWeaponMenu.getState()).toEqual({ open: true, folding: false })
    await wait(FOLD_MS + 30)
    expect(useWeaponMenu.getState()).toEqual({ open: true, folding: false })
  })
})

describe('a hold\'s key opens its menu while it is down', () => {
  it('the keys are the kind\'s: each a hold of one of its menus; the Sailfin has none', () => {
    expect(BRAWLER.seatKeys).toEqual({ fire: 'KeyR', launch: 'KeyF', gather: 'KeyQ', ultrasurvey: 'KeyG', workpad: 'KeyE' })
    expect(seatHoldOfKey(BRAWLER, 'KeyF')).toBe('launch')
    expect(seatHoldOfKey(BRAWLER, 'KeyQ')).toBe('gather')
    expect(seatHoldOfKey(BRAWLER, 'KeyW')).toBeNull()
    expect(seatMenuOf(BRAWLER, 'launch')).toBe('hardpoint')
    expect(seatMenuOf(BRAWLER, 'workpad')).toBe('utility')
    expect(SAILFIN.seatKeys).toBeUndefined()
    expect(seatHoldOfKey(SAILFIN, 'KeyF')).toBeNull()
    expect(keyLabel('KeyR')).toBe('R')
  })

  it('F pressed: HARDPOINT opens with LAUNCH lit; held, it stays; let go, it folds back (press, hold, release)', async () => {
    seat(BRAWLER)
    const m = await tools()
    try {
      expect(pressSeatKey('KeyF')).toBe(true)
      await settled()
      expect(useWeaponMenu.getState().open).toBe(true)
      expect(textOf(hardpointBtn(m))).toContain('BACK')
      expect(useSeatKeys.getState().lit).toEqual(['launch'])
      expect(cls(m, 'terrain-act--launch')).toContain('is-keyed')
      expect(cls(m, 'terrain-act--fire')).not.toContain('is-keyed')
      // Held: its repeats change nothing.
      expect(pressSeatKey('KeyF', true)).toBe(true)
      await wait(60)
      expect(useWeaponMenu.getState().open).toBe(true)
      expect(releaseSeatKey('KeyF')).toBe(true)
      await settled()
      expect(useWeaponMenu.getState()).toEqual({ open: false, folding: true })
      expect(useSeatKeys.getState().lit).toEqual([])
      expect(cls(m, 'terrain-act--launch')).toContain('is-folding')
      await folded()
      expect(byClass(m, 'terrain-act--launch')).toBeUndefined()
      expect(textOf(hardpointBtn(m))).toContain('HARDPOINT')
    } finally { await m.unmount() }
  })

  it('R held fires as it always did, the gun spinning while the key is down, and lets go with it', () => {
    seat(BRAWLER)
    pressSeatKey('KeyR')
    expect(seatGun.held).toBe(true)
    expect(useSeatGun.getState().since).not.toBeNull()
    expect(useSeatKeys.getState().lit).toEqual(['fire'])
    releaseSeatKey('KeyR')
    expect(seatGun.held).toBe(false)
    expect(useSeatGun.getState().since).toBeNull()
  })

  it('UTILITY\'s keys: Q holds GATHER, G charges ULTRASURVEY, each with UTILITY open and that hold lit', () => {
    seat(BRAWLER)
    pressSeatKey('KeyQ')
    expect(useUtilityMenu.getState().open).toBe(true)
    expect(useGather.getState().held).toBe(true)
    expect(gatherBeam.held).toBe(true)
    expect(useSeatKeys.getState().lit).toEqual(['gather'])
    releaseSeatKey('KeyQ')
    expect(useGather.getState().held).toBe(false)
    expect(useUtilityMenu.getState().open).toBe(false)
    pressSeatKey('KeyG')
    expect(useUtilityMenu.getState().open).toBe(true)
    expect(useUltra.getState().since).not.toBeNull()
    releaseSeatKey('KeyG')
    expect(useUltra.getState().since).toBeNull()
    expect(useUtilityMenu.getState().open).toBe(false)
  })

  it('E: UTILITY opens with WORK PAD lit while it is down (the pad toggled as E always did), and folds on release', () => {
    seat(BRAWLER)
    useWorkPad.setState({ placed: { kind: BRAWLER.id, at: { x: 0n, y: 0n, z: 0n }, plane: 0, down: { axis: 'y', dir: -1 }, fwd: [0, 0, -1], side: 16 } })
    pressSeatKey('KeyE')
    expect(useUtilityMenu.getState().open).toBe(true)
    expect(useSeatKeys.getState().lit).toEqual(['workpad'])
    // Out, E stows it.
    expect(useWorkPad.getState().placed).toBeNull()
    releaseSeatKey('KeyE')
    expect(useUtilityMenu.getState().open).toBe(false)
  })

  it('a key for the other menu switches to it; a menu a tap opened still folds when the key is let go', () => {
    seat(BRAWLER)
    openSplit(useUtilityMenu)
    pressSeatKey('KeyR')
    expect(useWeaponMenu.getState().open).toBe(true)
    expect(useUtilityMenu.getState().open).toBe(false)
    releaseSeatKey('KeyR')
    expect(useWeaponMenu.getState().open).toBe(false)
    // Opened by a tap, then a key of its own pressed and let go: back to the buttons at rest.
    openSplit(useWeaponMenu)
    pressSeatKey('KeyF')
    expect(useWeaponMenu.getState().open).toBe(true)
    releaseSeatKey('KeyF')
    expect(useWeaponMenu.getState().open).toBe(false)
  })

  it('two keys at once: the menu stays open until the last is let go, in either order; across menus the latest still down shows', () => {
    seat(BRAWLER)
    pressSeatKey('KeyF'); pressSeatKey('KeyR')
    expect(useSeatKeys.getState().lit).toEqual(['launch', 'fire'])
    releaseSeatKey('KeyF')
    expect(useWeaponMenu.getState().open).toBe(true)
    expect(useSeatKeys.getState().lit).toEqual(['fire'])
    releaseSeatKey('KeyR')
    expect(useWeaponMenu.getState().open).toBe(false)
    // The other order.
    pressSeatKey('KeyF'); pressSeatKey('KeyR')
    releaseSeatKey('KeyR')
    expect(useWeaponMenu.getState().open).toBe(true)
    releaseSeatKey('KeyF')
    expect(useWeaponMenu.getState().open).toBe(false)
    // Across the two menus: the latest pressed shows; its key let go, the one still down shows its own.
    pressSeatKey('KeyR'); pressSeatKey('KeyQ')
    expect(useUtilityMenu.getState().open).toBe(true)
    expect(useWeaponMenu.getState().open).toBe(false)
    releaseSeatKey('KeyQ')
    expect(useWeaponMenu.getState().open).toBe(true)
    expect(useUtilityMenu.getState().open).toBe(false)
    releaseSeatKey('KeyR')
    expect(useWeaponMenu.getState().open).toBe(false)
    expect(seatGun.held).toBe(false)
    expect(useGather.getState().held).toBe(false)
  })

  it('data, not a ship: another kind\'s own keys work its holds, and a key it does not give does nothing', () => {
    const other: ShipKind = { ...SAILFIN, id: 'testship', weapon: ['fire'], seatKeys: { fire: 'KeyX' } }
    seat(other)
    expect(pressSeatKey('KeyR')).toBe(false)
    expect(pressSeatKey('KeyX')).toBe(true)
    expect(useWeaponMenu.getState().open).toBe(true)
    expect(seatGun.held).toBe(true)
    releaseSeatKey('KeyX')
    expect(useWeaponMenu.getState().open).toBe(false)
    expect(seatGun.held).toBe(false)
  })

  it('out of the seat: no key is a hold key, and keys down are forgotten', () => {
    expect(pressSeatKey('KeyF')).toBe(false)
    seat(BRAWLER)
    pressSeatKey('KeyR')
    seat(null)
    expect(useSeatKeys.getState().lit).toEqual([])
    expect(releaseSeatKey('KeyR')).toBe(false)
    expect(seatGun.held).toBe(false)
  })

  it('through TERRAIN\'s own keys (terrain/TerrainView.tsx terrainKeys): F down opens HARDPOINT with LAUNCH lit and is taken, F up folds it', () => {
    type L = (e: unknown) => void
    const ls = new Map<string, L[]>()
    const on = { addEventListener: (t: string, f: L) => { ls.set(t, [...(ls.get(t) ?? []), f]) }, removeEventListener: (t: string, f: L) => { ls.set(t, (ls.get(t) ?? []).filter((g) => g !== f)) } }
    const fire = (type: string, code: string, repeat = false): { prevented: boolean } => {
      const e = { code, repeat, prevented: false, target: { closest: () => null }, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, timeStamp: 0, preventDefault() { e.prevented = true }, stopImmediatePropagation() {}, stopPropagation() {} }
      for (const f of ls.get(type) ?? []) f(e)
      return e
    }
    seat(BRAWLER)
    const stop = terrainKeys(on as unknown as EventTarget)
    try {
      expect(fire('keydown', 'KeyF').prevented).toBe(true)
      expect(useWeaponMenu.getState().open).toBe(true)
      expect(useSeatKeys.getState().lit).toEqual(['launch'])
      fire('keydown', 'KeyF', true)
      fire('keyup', 'KeyF')
      expect(useWeaponMenu.getState().open).toBe(false)
      expect(useSeatKeys.getState().lit).toEqual([])
      fire('keydown', 'KeyQ')
      expect(useUtilityMenu.getState().open).toBe(true)
      expect(useGather.getState().held).toBe(true)
      fire('keyup', 'KeyQ')
      expect(useGather.getState().held).toBe(false)
      expect(useUtilityMenu.getState().open).toBe(false)
    } finally { stop() }
  })
})

describe('the gatling\'s reticle', () => {
  it('shows no number: the dash draws the heading, the speed and the two counts, nothing more', () => {
    const drawn: string[] = []
    const c = { clearRect() {}, save() {}, restore() {}, fillText(s: string) { drawn.push(s) }, set font(_v: string) {}, set textAlign(_v: string) {}, set textBaseline(_v: string) {}, set shadowColor(_v: string) {}, set shadowBlur(_v: number) {}, set globalAlpha(_v: number) {}, set fillStyle(_v: string) {} }
    drawDashNumbers(c as unknown as CanvasRenderingContext2D, { heading: '090', speed: '7', hot: false, missiles: '12', rounds: '9999' })
    expect(new Set(drawn)).toEqual(new Set(['090', '7', '12', '9999']))
  })
})
