/**
 * brawlerSlice1.test.tsx - the Brawler, slice 1 (owner, 2026-12-28; onosendai/ships/SHIP-CAPABILITIES.md):
 * - out for everyone, its blueprint the game's own like the Sailfin's: 164 blocks round one Singularity core, mirrored,
 *   in one piece, unlike every other recipe, with the key and lookup the format derives;
 * - on its Singularity core (no tank), heavier and slower than the Sailfin, its own voice on the shared engine;
 * - its seat shows HARDPOINT (round 9; WEAPON before: FIRE, LAUNCH) and no UTILITY at all: no SURVEY, no GATHER, no ULTRASURVEY (the owner's
 *   ruling: the Brawler's only survey is ULTRASURVEY, slice 2);
 * - FIRE spins the barrels up over two seconds and down once let go;
 * - it is ready to draw once its own model has come.
 */

// A window that hears events, with timers, and a storage (as developGesture.test.tsx has them).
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

import { createElement } from 'react'
import { mount, settled, textOf, type Host, type Mounted } from '../../../../test/elementRoot'
import { FOLD_MS } from '../../splitMenu'
import { SeatWeaponTools } from '../../../../terrain/TerrainView'
import { BLUEPRINT_SHIPS, BRAWLER, SAILFIN, SHIP_KINDS, SINGULARITY_CORE, shipKind } from '../../shipDef'
import { BRAWLER_RELEASED, shipOpen } from '../../released'
import { GUN_SPINUP_MS, seatGun, turnGun } from '../../seatWeapon'
import { escapeSeatMenu, foldWeaponOnTap, holdFire, releaseFire, resetSeatWeaponForTest, toggleWeaponMenu, useSeatGun, useWeaponMenu } from '../../../../store/useSeatWeapon'
import { useShip } from '../../../../store/useShip'
import { buildShipVoice } from '../../sound/shipVoice'
import { BRAWLER_VOICE } from '../../sound/brawlerVoice'
import { SAILFIN_VOICE } from '../../sound/sailfinVoice'
import { fakeContext } from '../../sound/__tests__/fakeAudio'
import { shipReady } from '../../ready'
import { shipLook } from '../../flight'
import '../../looks'
import { brawlerData, setBrawlerDataForTest, type BrawlerPacked } from '../data'

const seat = (on: boolean): void => { useShip.setState({ seated: on ? BRAWLER : null }) }

afterEach(() => {
  seat(false)
  resetSeatWeaponForTest()
  setBrawlerDataForTest(null)
})

describe('the Brawler is out, its blueprint the game\'s own', () => {
  it('is written out, a kind of its own with a recipe', () => {
    expect(BRAWLER_RELEASED).toBe(true)
    expect(shipOpen(BRAWLER.id)).toBe(true)
    expect(SHIP_KINDS.map((k) => k.id)).toContain('brawler')
    expect(shipKind('brawler')).toBe(BRAWLER)
    expect(BLUEPRINT_SHIPS).toContain(BRAWLER)
    expect(BRAWLER.unlock).toEqual([])
  })

  it('is 164 blocks round one Singularity core, mirrored, in one piece, unlike any other recipe, keyed as the format derives', async () => {
    const a = BRAWLER.recipe!
    expect(a.size).toEqual([11, 5, 12])
    const count: Record<number, number> = {}
    for (const id of a.cells) if (id) count[id] = (count[id] ?? 0) + 1
    // 117 Hullplate, 12 Chromeblade, 4 Darkglass, 8 Strut, 17 Coil, 3 Thruster, 2 Lens and the core.
    expect(count).toEqual({ 64: 117, 65: 12, 66: 4, 67: 8, 68: 17, 69: 3, 70: 2, [SINGULARITY_CORE]: 1 })
    const at = (x: number, y: number, z: number): number => a.cells[x + a.size[0] * (z + a.size[2] * y)]
    for (let y = 0; y < a.size[1]; y++) for (let z = 0; z < a.size[2]; z++) for (let x = 0; x < a.size[0]; x++) expect(at(x, y, z), `${x},${y},${z}`).toBe(at(a.size[0] - 1 - x, y, z))
    const inside = (x: number, y: number, z: number): boolean => x >= 0 && y >= 0 && z >= 0 && x < a.size[0] && y < a.size[1] && z < a.size[2]
    const start = a.cells.findIndex((c) => c > 0), seen = new Set<number>([start]), queue = [start]
    while (queue.length) {
      const i = queue.pop()!, x = i % a.size[0], z = Math.floor(i / a.size[0]) % a.size[2], y = Math.floor(i / (a.size[0] * a.size[2]))
      for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
        const j = x + dx + a.size[0] * (z + dz + a.size[2] * (y + dy))
        if (inside(x + dx, y + dy, z + dz) && a.cells[j] && !seen.has(j)) { seen.add(j); queue.push(j) }
      }
    }
    expect(seen.size).toBe(164)
    // The core is sealed: a block on each of its six faces.
    const core = a.cells.indexOf(SINGULARITY_CORE), cx = core % a.size[0], cz = Math.floor(core / a.size[0]) % a.size[2], cy = Math.floor(core / (a.size[0] * a.size[2]))
    for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) expect(at(cx + dx, cy + dy, cz + dz)).toBeGreaterThan(0)
    const { GAME_BUILDS, CARD_BUILDS } = await import('../../../blueprint/knownBuilds'), { MATERIAL_RECIPES } = await import('../../../materials/materialRecipes')
    const { sameArrangement } = await import('../../../blueprint/recipes'), { isHiddenLookup } = await import('../../../blueprint/hiddenRecipes')
    const others = [...GAME_BUILDS.map((b) => b.arrangement), ...CARD_BUILDS.map((b) => b.arrangement), ...MATERIAL_RECIPES.map((m) => m.recipe)].filter((o) => o !== a)
    for (const o of others) expect(sameArrangement(a, o)).toBe(false)
    expect(sameArrangement(a, SAILFIN.recipe!)).toBe(false)
    expect(isHiddenLookup(BRAWLER.lookup!)).toBe(false)
    const { keyOf } = await import('../../../blueprint/keyClient'), { bytesToHex } = await import('../../../events')
    const k = await keyOf(a)
    expect([bytesToHex(k.key), k.lookup]).toEqual([BRAWLER.keyHex, BRAWLER.lookup])
  }, 60_000)

  it('runs on a Singularity core (no tank), heavier and slower than the Sailfin', () => {
    expect(BRAWLER.power ?? 'singularity').toBe('singularity')
    expect(Math.max(...BRAWLER.steps)).toBeLessThan(Math.max(...SAILFIN.steps))
    expect(BRAWLER.burn).toBeLessThan(SAILFIN.burn)
    expect(BRAWLER.accel).toBeLessThan(SAILFIN.accel)
    expect(BRAWLER.about).not.toMatch(/survey/i)
  })
})

describe('its seat: HARDPOINT, and no UTILITY', () => {
  const byClass = (m: Mounted, cls: string): Host | undefined => m.all().find((h) => String(h.props.className ?? '').split(' ').includes(cls))
  const tap = (h: Host): void => { (h.props.onPointerDown as (e: unknown) => void)({ preventDefault() {}, stopPropagation() {}, pointerId: 1, pointerType: 'touch', currentTarget: { releasePointerCapture() {} } }) }

  it('shows HARDPOINT only; a tap turns it into BACK, LAUNCH out to its left, FIRE down; no SURVEY, GATHER or UTILITY anywhere', async () => {
    seat(true)
    const m = await mount(createElement(SeatWeaponTools, { holds: BRAWLER.weapon!, theme: BRAWLER.seatButtons }))
    try {
      const all = (): string => m.all().map((h) => textOf(h)).join(' ')
      expect(all()).toContain('HARDPOINT')
      expect(all()).not.toContain('WEAPON')
      expect(m.all().some((h) => h.props['data-icon'] === 'hardpoint')).toBe(true)
      expect(byClass(m, 'terrain-act--fire')).toBeUndefined()
      for (const word of ['UTILITY', 'SURVEY', 'GATHER']) expect(all()).not.toContain(word)
      // PLACE's slot is kept, hidden, so nothing moves.
      expect(m.all().filter((h) => String(h.props.className ?? '').includes('is-kept'))).toHaveLength(1)
      // In the ship's own colours (shipDef.ts seatButtons): HUD yellow, throttle orange, a dark plate.
      const group = byClass(m, 'terrain-tools--weapon')!
      expect(String(group.props.className)).toContain('terrain-tools--themed')
      expect(group.props.style).toMatchObject({ '--seat-main': '#ffc259', '--seat-sub': '#ff8a24' })
      tap(byClass(m, 'terrain-act--weapon')!)
      await settled()
      expect(useWeaponMenu.getState().open).toBe(true)
      // The button stays where it is, as BACK; LAUNCH slides out to its left, FIRE down into the slot under it.
      expect(all()).toContain('BACK')
      expect(all()).not.toContain('HARDPOINT')
      expect(m.all().some((h) => h.props['data-icon'] === 'back')).toBe(true)
      expect(String(byClass(m, 'terrain-act--launch')!.props.className)).toContain('terrain-act--split-left')
      expect(String(byClass(m, 'terrain-act--fire')!.props.className)).toContain('terrain-act--split-down')
      for (const word of ['UTILITY', 'SURVEY', 'GATHER']) expect(all()).not.toContain(word)
      expect(byClass(m, 'terrain-act--fire')!.props['aria-disabled']).toBeUndefined()
      // BACK folds it.
      tap(byClass(m, 'terrain-act--weapon')!)
      await settled()
      expect(useWeaponMenu.getState().open).toBe(false)
      expect(all()).toContain('HARDPOINT')
    } finally { await m.unmount() }
  })

  it('Esc folds an open HARDPOINT (hooks/useKeyboard.ts, store/useSeatWeapon.ts escapeSeatMenu)', async () => {
    seat(true)
    const m = await mount(createElement(SeatWeaponTools, { holds: BRAWLER.weapon! }))
    try {
      tap(byClass(m, 'terrain-act--weapon')!)
      await settled()
      expect(useWeaponMenu.getState().open).toBe(true)
      expect(escapeSeatMenu()).toBe(true)
      await settled()
      expect(useWeaponMenu.getState().open).toBe(false)
      expect(escapeSeatMenu()).toBe(false)
    } finally { await m.unmount() }
  })

  it('a ship with no seatButtons keeps the controls\' own look', async () => {
    seat(true)
    const m = await mount(createElement(SeatWeaponTools, { holds: BRAWLER.weapon! }))
    try {
      const group = byClass(m, 'terrain-tools--weapon')!
      expect(String(group.props.className)).not.toContain('terrain-tools--themed')
      expect(group.props.style).toBeUndefined()
    } finally { await m.unmount() }
  })

  it('open, a tap anywhere else folds FIRE and LAUNCH back into HARDPOINT; a tap on FIRE, or one while FIRE is held, does not', async () => {
    seat(true)
    const m = await mount(createElement(SeatWeaponTools, { holds: BRAWLER.weapon! }))
    try {
      tap(byClass(m, 'terrain-act--weapon')!)
      await settled()
      expect(useWeaponMenu.getState().open).toBe(true)
      // On FIRE or LAUNCH: they stay.
      foldWeaponOnTap({ closest: (sel: string) => (sel === '.terrain-act--split' ? {} : null) } as unknown as EventTarget)
      expect(useWeaponMenu.getState().open).toBe(true)
      // FIRE held: a tap elsewhere (the other thumb steering) leaves them open.
      holdFire()
      window.dispatchEvent(new Event('pointerdown'))
      expect(useWeaponMenu.getState().open).toBe(true)
      releaseFire()
      // Anywhere else: back to HARDPOINT alone.
      window.dispatchEvent(new Event('pointerdown'))
      await settled()
      expect(useWeaponMenu.getState().open).toBe(false)
      // Folding back in (round 10: every way a menu closes folds it the same), then gone.
      expect(String(byClass(m, 'terrain-act--fire')!.props.className)).toContain('is-folding')
      await new Promise((r) => setTimeout(r, FOLD_MS + 30))
      await settled()
      expect(byClass(m, 'terrain-act--fire')).toBeUndefined()
      expect(byClass(m, 'terrain-act--launch')).toBeUndefined()
      expect(String(byClass(m, 'terrain-act--weapon')!.props.className)).not.toContain('is-open')
    } finally { await m.unmount() }
  })

  it('a ship with no HARDPOINT opens nothing; out of the seat it closes', () => {
    useShip.setState({ seated: SAILFIN })
    toggleWeaponMenu()
    expect(useWeaponMenu.getState().open).toBe(false)
    seat(true)
    toggleWeaponMenu()
    expect(useWeaponMenu.getState().open).toBe(true)
    seat(false)
    expect(useWeaponMenu.getState().open).toBe(false)
  })
})

describe('FIRE: the gatling spins up', () => {
  it('comes up to speed over two seconds while held and runs down once let go', () => {
    seat(true)
    turnGun(1000)
    holdFire(1000)
    expect(useSeatGun.getState().since).toBe(1000)
    let t = 1000
    while (t < 1000 + GUN_SPINUP_MS / 2) { t += 16; turnGun(t) }
    expect(seatGun.speed).toBeGreaterThan(0.4)
    expect(seatGun.speed).toBeLessThan(0.6)
    while (t < 1000 + GUN_SPINUP_MS + 50) { t += 16; turnGun(t) }
    expect(seatGun.speed).toBe(1)
    const was = seatGun.angle
    t += 16; turnGun(t)
    expect(seatGun.angle).not.toBe(was)
    releaseFire()
    for (let i = 0; i < 200; i++) { t += 16; turnGun(t) }
    expect(seatGun.speed).toBe(0)
  })

  it('never holds in a seat without FIRE, and lets go on getting out', () => {
    useShip.setState({ seated: SAILFIN })
    holdFire(5)
    expect(useSeatGun.getState().since).toBeNull()
    seat(true)
    holdFire(5)
    expect(seatGun.held).toBe(true)
    seat(false)
    expect(seatGun.held).toBe(false)
    expect(useSeatGun.getState().since).toBeNull()
  })

  it('takes no step from a bad clock', () => {
    turnGun(Number.NaN)
    expect(Number.isFinite(seatGun.speed) && Number.isFinite(seatGun.angle)).toBe(true)
  })
})

describe('its voice and its model', () => {
  it('its own voice on the shared engine: grit, a lope and a sub, which the Sailfin\'s has none of', () => {
    expect(BRAWLER_VOICE.flavor?.growl).toBeGreaterThan(0)
    expect(BRAWLER_VOICE.flavor?.lope).toBeDefined()
    expect(SAILFIN_VOICE.flavor?.growl ?? SAILFIN_VOICE.flavor?.lope ?? SAILFIN_VOICE.flavor?.sub).toBeUndefined()
    expect(BRAWLER_VOICE.engineHz).toBeLessThan(SAILFIN_VOICE.engineHz)
    const count = (def: typeof BRAWLER_VOICE): number => {
      const ac = fakeContext() as unknown as BaseAudioContext
      const v = buildShipVoice(ac, def, (ac as unknown as { destination: AudioNode }).destination)
      v.enter(0)
      v.input({ speed: 0.5, asked: 0.8, burn: 0, turn: 0.2, strain: 0.1, strafe: 0, lift: 0 }, 0.1)
      const n = v.nodeCount()
      expect(v.exit(0.2)).toBeGreaterThan(0)
      v.stop()
      return n
    }
    // Its extra layers are its own nodes; the Sailfin's graph is the size it was.
    expect(count(BRAWLER_VOICE)).toBeGreaterThan(count(SAILFIN_VOICE))
  })

  it('is not ready to draw until its own model has come, then is', () => {
    expect(shipLook(BRAWLER.id).model).toBeDefined()
    expect(shipLook(SAILFIN.id).model).toBeUndefined()
    expect(brawlerData()).toBeNull()
    expect(shipReady(BRAWLER.id, 'lite')).toBe(false)
    setBrawlerDataForTest({ Q: 4000, PARTS: {}, PALETTE: [] } as unknown as BrawlerPacked)
    expect(shipReady(BRAWLER.id, 'lite')).toBe(true)
  })
})
