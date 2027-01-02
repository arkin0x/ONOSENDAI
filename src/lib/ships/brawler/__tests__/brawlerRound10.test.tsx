/**
 * brawlerRound10.test.tsx - the Brawler, round 10 (owner, 2026-12-29, after flying the combined build;
 * onosendai/ships/SHIP-CAPABILITIES.md):
 * - BACK folds a seat menu exactly as a tap elsewhere and Esc do, through one fold, for HARDPOINT and UTILITY alike;
 * - a hold's key, held, opens its menu with the hold lit and works it; let go, the menu folds (two keys: at the last);
 *   the keys are the kind's (seatKeys), with no ship named in the code;
 * - no number in the gatling's reticle;
 * - its lights glow onto the blocks round it: six from its look table, through a small fixed array the blocks' shader reads;
 * - the floating drops (every kind's) are lit by their cell's light, the lamp and the ship's glow, as the blocks are, and
 *   drawn at 60% of their old size, gathered from as far as ever.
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
import { Matrix4, Quaternion, Vector3 } from 'three'
import { shipOutside } from '../../outside'
import { SHIP_GLOW_MOST, SHIP_GLOWS, clearShipGlow, resetShipGlowForTest, shipGlowUniforms, writeShipGlow } from '../../shipGlow'
import { SKIFF } from '../../shipDef'
import { BRAWLER_SCALE } from '../model'
import { makeTerrainMaterial } from '../../../../terrain/terrainMaterial'
import { DROP_SHINE, DropField, type DropLight } from '../../../../scene/quarryDrops'
import { DROP_SIZE, HOME_RADIUS, makeDrop } from '../../../terrain/quarry'
import { LIGHT_BYTES, shineInto, texelIndex } from '../../../terrain/light'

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

describe('the Brawler\'s lights glow onto the blocks round it', () => {
  afterEach(() => { resetShipGlowForTest() })

  it('its look table gives six: red left and right, violet ahead, yellow above, green below, violet behind; the Sailfin and the Skiff none', () => {
    const g = shipOutside(BRAWLER.id)!.glowLights
    expect(g.length).toBe(6)
    expect(g.length).toBeLessThanOrEqual(SHIP_GLOWS)
    const red = g.filter((l) => l.color[0] > 0.9 && l.color[1] < 0.2)
    expect(red.map((l) => Math.sign(l.at[0])).sort()).toEqual([-1, 1])
    const violet = g.filter((l) => l.color[2] > 0.9 && l.color[0] < 0.7)
    expect(violet.map((l) => Math.sign(l.at[2])).sort()).toEqual([-1, 1])
    const yellow = g.find((l) => l.color[0] > 0.9 && l.color[1] > 0.6 && l.color[2] < 0.4)!
    expect(yellow.at[1]).toBeGreaterThan(0)
    const green = g.find((l) => l.color[1] > 0.9 && l.color[0] < 0.4)!
    expect(green.at[1]).toBeLessThan(-1)
    for (const l of g) { expect(l.radius).toBeGreaterThan(0); expect(l.strength).toBeGreaterThan(0) }
    expect(shipOutside(SAILFIN.id)!.glowLights).toEqual([])
    expect(shipOutside(SKIFF.id)!.glowLights).toEqual([])
  })

  it('placed through the drawn ship\'s matrix: where it is, turned as it is, its reach in the scene\'s units', () => {
    const lights = shipOutside(BRAWLER.id)!.glowLights
    const perCell = 3
    const turn = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2)
    const m = new Matrix4().compose(new Vector3(10, 20, 30), turn, new Vector3().setScalar(BRAWLER_SCALE * perCell))
    writeShipGlow('seat', lights, m, BRAWLER_SCALE)
    const u = shipGlowUniforms
    expect(u.shipGlowN.value).toBe(6)
    for (let i = 0; i < 6; i++) {
      const want = new Vector3(...lights[i].at).applyMatrix4(m)
      expect(u.shipGlowPos.value[i].x).toBeCloseTo(want.x, 4)
      expect(u.shipGlowPos.value[i].y).toBeCloseTo(want.y, 4)
      expect(u.shipGlowPos.value[i].z).toBeCloseTo(want.z, 4)
      expect(u.shipGlowPos.value[i].w).toBeCloseTo(lights[i].radius * perCell, 4)
      expect(u.shipGlowCol.value[i].x).toBeCloseTo(lights[i].color[0] * lights[i].strength, 5)
    }
    // Turned a quarter left, its left side faces the scene's +z.
    const left = lights.findIndex((l) => l.at[0] < -2)
    expect(u.shipGlowPos.value[left].z).toBeGreaterThan(30)
    // The same arrays every frame: nothing made.
    const arr = u.shipGlowPos.value, first = arr[0]
    writeShipGlow('seat', lights, m, BRAWLER_SCALE)
    expect(u.shipGlowPos.value).toBe(arr)
    expect(u.shipGlowPos.value[0]).toBe(first)
  })

  it('one on its pad and one in the seat share the six; each goes out on its own; a ship with none writes none', () => {
    const lights = shipOutside(BRAWLER.id)!.glowLights
    const m = new Matrix4().makeScale(BRAWLER_SCALE, BRAWLER_SCALE, BRAWLER_SCALE)
    writeShipGlow('parked', lights, m, BRAWLER_SCALE)
    expect(shipGlowUniforms.shipGlowN.value).toBe(6)
    writeShipGlow('seat', [], m, BRAWLER_SCALE)
    expect(shipGlowUniforms.shipGlowN.value).toBe(6)
    writeShipGlow('seat', lights.slice(0, 2), m, BRAWLER_SCALE)
    expect(shipGlowUniforms.shipGlowN.value).toBe(SHIP_GLOWS)
    clearShipGlow('parked')
    expect(shipGlowUniforms.shipGlowN.value).toBe(2)
    clearShipGlow('seat')
    expect(shipGlowUniforms.shipGlowN.value).toBe(0)
  })

  it('the blocks read them: your field\'s materials share the one set, TV\'s blocks keep theirs off', () => {
    const own = makeTerrainMaterial()
    try {
      expect(own.material.uniforms.shipGlowN).toBe(shipGlowUniforms.shipGlowN)
      expect(own.material.uniforms.shipGlowPos).toBe(shipGlowUniforms.shipGlowPos)
      const chunk = own.forChunk(null, [0, 0, 0])
      expect(chunk.material.uniforms.shipGlowN).toBe(shipGlowUniforms.shipGlowN)
      chunk.dispose()
      expect(own.material.fragmentShader).toContain(`uniform vec4 shipGlowPos[${SHIP_GLOWS}]`)
      expect(own.material.fragmentShader).toContain('if (shipGlowN > 0)')
      expect(own.material.fragmentShader).toContain(`sg *= ${SHIP_GLOW_MOST.toFixed(3)} / max(`)
    } finally { own.dispose() }
    const cut = { uCutEye: { value: new Vector3() }, uCutTarget: { value: new Vector3() }, uCutParams: { value: new Vector3() }, uCutRadius: { value: 0 }, uCutSoft: { value: 0 }, uCutKeep: { value: 0 }, uCutLine: { value: 0 } }
    const tv = makeTerrainMaterial({ cutaway: cut })
    try {
      expect(tv.material.uniforms.shipGlowN).not.toBe(shipGlowUniforms.shipGlowN)
      expect(tv.material.uniforms.shipGlowN.value).toBe(0)
    } finally { tv.dispose() }
  })
})

describe('the floating drops are lit as the blocks round them, and smaller', () => {
  const field = { world: { origin: { x: 1000n, y: 2000n, z: 3000n } }, plane: 0 }
  const drops = [makeDrop(1000n, 2000n, 3000n, 0, 1, Date.now()), makeDrop(1005n, 2000n, 3000n, 0, 1, Date.now()), makeDrop(1002n, 2001n, 3000n, 0, 40, Date.now())]
  const lightOf = (f: DropField, id: number, i: number): number[] => [...(f.kinds.get(id)!.light.array as Float32Array).slice(i * 3, i * 3 + 3)]

  it('drawn at 60% of the 0.34 they were; gathered from as far as ever', () => {
    expect(DROP_SIZE).toBeCloseTo(0.34 * 0.6, 2)
    expect(HOME_RADIUS).toBe(7)
    const f = new DropField()
    f.update(field, drops, 1)
    const m = new Matrix4()
    f.kinds.get(1)!.mesh.getMatrixAt(0, m)
    expect(new Vector3().setFromMatrixScale(m).x).toBeCloseTo(DROP_SIZE, 5)
    f.dispose()
  })

  it('a cell\'s light: dark in a cave, full in the open, a solid cell its brightest open neighbour\'s', () => {
    const light = new Uint8Array(LIGHT_BYTES)
    const put = (x: number, y: number, z: number, v: number, a = 255): void => { const o = 4 * texelIndex(x, y, z); light[o] = light[o + 1] = light[o + 2] = v; light[o + 3] = a }
    put(1, 1, 1, 255)
    put(2, 1, 1, 30)
    const out = new Vector3()
    expect(shineInto(light, 1, 1, 1, out).x).toBeCloseTo(1.4, 3)
    expect(shineInto(light, 2, 1, 1, out).x).toBeLessThan(0.03)
    // (1, 2, 1) is solid (no open share): it reads its open neighbour (1, 1, 1).
    expect(shineInto(light, 1, 2, 1, out).x).toBeCloseTo(1.4, 3)
  })

  it('each drop carries its cell\'s light (dark in a cave, as now in the open), read again only when a chunk\'s light changes', () => {
    let epoch = 0, reads = 0
    const reader: DropLight = { epoch: () => epoch, shine: (x, _y, _z, out) => { reads++; return x < 3 ? out.set(0.01, 0.01, 0.02) : out.set(1, 1, 1) } }
    const f = new DropField()
    f.update(field, drops, 1, undefined, 0, reader)
    expect(lightOf(f, 1, 0)).toEqual([0.01, 0.01, 0.02].map((v) => Math.fround(v)))
    expect(lightOf(f, 1, 1)).toEqual([1, 1, 1])
    // A frame with no change reads nothing.
    const before = reads
    expect(f.update(field, drops, 1, undefined, 0, reader)).toBe(false)
    expect(reads).toBe(before)
    expect(f.relights).toBe(0)
    // A chunk's light changed: read again, every drop, once.
    epoch++
    f.update(field, drops, 1, undefined, 0, reader)
    expect(f.relights).toBe(1)
    expect(reads).toBe(before + drops.length)
    // Never past the brightest a drop is drawn.
    const bright: DropLight = { epoch: () => 99, shine: (_x, _y, _z, out) => out.set(1.4, 1.4, 1.4) }
    f.update(field, drops, 1, undefined, 0, bright)
    expect(lightOf(f, 40, 0)).toEqual([DROP_SHINE.most, DROP_SHINE.most, DROP_SHINE.most].map((v) => Math.fround(v)))
    f.dispose()
  })

  it('with no light worked out (no reader) they are as they always were: full light', () => {
    const f = new DropField()
    f.update(field, drops, 1)
    expect(lightOf(f, 1, 0)).toEqual([1, 1, 1])
    f.dispose()
  })

  it('every kind\'s shader reads the lamp and the ship\'s glow, the blocks\' own uniforms', () => {
    const f = new DropField()
    f.update(field, drops, 1)
    for (const k of f.kinds.values()) {
      expect(k.material!.uniforms.shipGlowN).toBe(shipGlowUniforms.shipGlowN)
      expect(k.material!.uniforms.uLamp).toBe(f.lamp)
      expect(k.material!.vertexShader).toContain('if (shipGlowN > 0)')
      // Together never past SHIP_GLOW_MOST of its colour, as on the blocks: no white wash in a tunnel.
      expect(k.material!.vertexShader).toContain(`${SHIP_GLOW_MOST.toFixed(3)} / max(`)
      expect(k.material!.fragmentShader).toContain('vLight')
    }
    f.dispose()
  })
})
