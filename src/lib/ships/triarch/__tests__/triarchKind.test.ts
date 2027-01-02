/**
 * triarchKind.test.ts - TRIARCH as a kind of ship (lib/ships/shipDef.ts TRIARCH): its throttle holds 32, 64, 96 and 128
 * and its overboost is 192; its design's recipe is 349 blocks, counted; its hotbar picture is there; and it is held
 * back: off the production host altogether, and on a preview only with its own switch (triarch/flag.ts), each case
 * loading the modules afresh, as a page load does.
 */
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
})

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.resetModules(); localStorage.clear() })

async function load(hostname: string, search: string, env: { dev: boolean; vercel?: string }) {
  vi.stubGlobal('window', {})
  vi.stubGlobal('location', { hostname, search })
  vi.stubEnv('DEV', env.dev)
  if (env.vercel !== undefined) vi.stubEnv('VITE_VERCEL_ENV', env.vercel)
  const flag = await import('../flag')
  const def = await import('../../shipDef')
  return { flag, def }
}

describe('TRIARCH flies', () => {
  it('its throttle steps are 32, 64, 96 and 128, full throttle holds 128, the overboost is 192', async () => {
    const { TRIARCH } = await import('../../shipDef')
    expect(TRIARCH.steps).toEqual([0, 32, 64, 96, 128])
    expect(Math.max(...TRIARCH.steps)).toBe(128)
    expect(TRIARCH.burn).toBe(192)
    expect(TRIARCH.analog).toBeUndefined()
    expect(TRIARCH.ground).toBeUndefined()
    // Heavy: seconds to reach 128 and to stop from it, and a swell into the overboost.
    expect(128 / TRIARCH.accel).toBeGreaterThan(4)
    expect(128 / TRIARCH.decel).toBeGreaterThan(2.5)
    expect(TRIARCH.burnEase).toBeGreaterThanOrEqual(1)
    expect(TRIARCH.thrust).toBe(10)
  })

  it('the throttle asks the drive for each step, 128 at the top, and 192 while the overboost is held', async () => {
    const { TRIARCH } = await import('../../shipDef')
    const ship = await import('../../../../store/useShip'), { shipDrive } = await import('../../drive')
    ship.useShip.setState({ seated: TRIARCH, step: 0, burn: false, reverse: false, empty: false, ease: 0 })
    const asked: number[] = []
    for (let n = 1; n <= 4; n++) { ship.setThrottle(n); asked.push(shipDrive.cruise) }
    expect(asked).toEqual([32, 64, 96, 128])
    // Past the top step there is no fifth: it holds 128.
    ship.setThrottle(9)
    expect([ship.useShip.getState().step, shipDrive.cruise]).toEqual([4, 128])
    ship.holdBurn(true)
    expect(shipDrive.cruise).toBe(192)
    expect([shipDrive.accel, shipDrive.decel]).toEqual([TRIARCH.accel, TRIARCH.decel])
    ship.holdBurn(false)
    expect(shipDrive.cruise).toBe(128)
    ship.allStop()
    expect(shipDrive.cruise).toBe(0)
    ship.useShip.setState({ seated: null, step: 0, burn: false })
  }, 60_000)

  it('its HARDPOINT is the CHAIN GUN and the LASER, by those words, R and F', async () => {
    const { TRIARCH } = await import('../../shipDef')
    expect(TRIARCH.weapon).toEqual(['fire', 'laser'])
    expect(TRIARCH.holdLabels).toEqual({ fire: 'CHAIN GUN', laser: 'LASER' })
    expect(TRIARCH.seatKeys).toEqual({ fire: 'KeyR', laser: 'KeyF' })
    expect(TRIARCH.rounds).toBe(9999)
    // Its player-facing words: American spelling.
    expect(TRIARCH.about).not.toMatch(/armour|colour|centre|metre/i)
  })
})

describe('TRIARCH\'s recipe', () => {
  it('is the design\'s 349 blocks, 9 wide, 8 high, 23 long, mirrored: two cores, four Thrusters, three Lenses', async () => {
    const { TRIARCH_BLOCKS, TRIARCH_SIZE } = await import('../../triarchRecipe')
    const m = await import('../../../materials/materialRecipes')
    expect(TRIARCH_SIZE).toEqual([9, 8, 23])
    expect(TRIARCH_BLOCKS.length).toBe(349)
    const count: Record<number, number> = {}
    for (const b of TRIARCH_BLOCKS) count[b.id] = (count[b.id] ?? 0) + 1
    expect(count).toEqual({ [m.HULLPLATE]: 193, [m.CHROMEBLADE]: 86, [m.COIL]: 54, [m.STRUT]: 5, [m.THRUSTER]: 4, [m.LENS]: 3, 196: 2, [m.DARKGLASS]: 2 })
    const at = (x: number, y: number, z: number): number => TRIARCH_BLOCKS.find((b) => b.at[0] === x && b.at[1] === y && b.at[2] === z)?.id ?? 0
    // Mirrored left and right, cell for cell.
    for (const b of TRIARCH_BLOCKS) expect(at(8 - b.at[0], b.at[1], b.at[2])).toBe(b.id)
    // The design's hand check, columns counted from the center line (column 4).
    expect([at(4, 6, 22), at(4 + 3, 0, 22), at(4 - 3, 0, 22), at(4, 2, 21)]).toEqual([m.THRUSTER, m.THRUSTER, m.THRUSTER, m.THRUSTER])
    expect([at(4 + 1, 2, 11), at(4 - 1, 2, 11)]).toEqual([196, 196])
    expect([at(4, 1, 3), at(4 + 2, 2, 5), at(4 - 2, 2, 5)]).toEqual([m.LENS, m.LENS, m.LENS])
    // Layer by layer, from the ground up.
    expect([0, 1, 2, 3, 4, 5, 6, 7].map((y) => TRIARCH_BLOCKS.filter((b) => b.at[1] === y).length)).toEqual([45, 93, 76, 79, 14, 8, 21, 13])
  })

  it('is no blueprint yet: it is longer than a blueprint\'s box, so the kind has no recipe, key or lookup', async () => {
    const { TRIARCH_SIZE } = await import('../../triarchRecipe'), { MAX_SIDE } = await import('../../../blueprint/format')
    const { TRIARCH, BLUEPRINT_SHIPS } = await import('../../shipDef')
    expect(TRIARCH_SIZE[2]).toBeGreaterThan(MAX_SIDE)
    expect([TRIARCH.recipe, TRIARCH.keyHex, TRIARCH.lookup]).toEqual([undefined, undefined, undefined])
    expect(BLUEPRINT_SHIPS.some((k) => k.id === 'triarch')).toBe(false)
  })
})

describe('TRIARCH\'s hotbar picture', () => {
  it('is there, a 192 by 192 PNG taken in the ship bay', () => {
    const file = fileURLToPath(new URL('../triarch.png', import.meta.url))
    expect(existsSync(file)).toBe(true)
    const png = readFileSync(file)
    expect(png.subarray(1, 4).toString('latin1')).toBe('PNG')
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([192, 192])
  })
})

describe('TRIARCH is held back', () => {
  for (const [host, env] of [['www.onosendai.tech', { dev: true }], ['onosendai.tech', { dev: false, vercel: 'production' }], ['onosendai-abc.vercel.app', { dev: false, vercel: 'production' }]] as const) {
    it(`on ${host} there is no trace of it, whatever the address asks and whatever the device kept`, async () => {
      localStorage.setItem('onosendai:triarch', '1')
      localStorage.setItem('onosendai:ship-grant', '1')
      const { flag, def } = await load(host, '?ship=1&triarch=1', env)
      expect(flag.TRIARCH_ON).toBe(false)
      expect(def.SHIP_KINDS.some((k) => k.id === 'triarch')).toBe(false)
      expect(def.shipKind('triarch')).toBeNull()
      expect(def.shipByItem(def.TRIARCH.itemId)).toBeNull()
      expect(def.shipByCard(def.TRIARCH.cardId)).toBeNull()
      expect(def.isShipItem(def.TRIARCH.itemId)).toBe(false)
      expect(def.BLUEPRINT_SHIPS.some((k) => k.id === 'triarch')).toBe(false)
      // The fastest ship's glide is as it was without it.
      expect(def.SHIP_CRUISE_MAX).toBe(Math.max(...def.SHIP_KINDS.filter((k) => !k.ground).map((k) => Math.max(...k.steps))))
      expect(def.SHIP_CRUISE_MAX).toBeLessThan(128)
      const released = await import('../../released')
      expect(released.shipReleased('triarch')).toBe(false)
      const looks = await import('../../looks'), outside = await import('../../outside')
      expect(looks.SHIP_PARTS.triarch).toBeUndefined()
      expect(outside.shipOutside('triarch')).toBeNull()
    })
  }

  it('on a preview it is there only with its own switch, and ?triarch=0 takes it away again', async () => {
    const preview = { dev: false, vercel: 'preview' } as const
    const off = await load('onosendai-git-x.vercel.app', '?ship=1', preview)
    expect(off.flag.TRIARCH_ON).toBe(false)
    expect(off.def.shipKind('triarch')).toBeNull()
    vi.resetModules()
    const on = await load('onosendai-git-x.vercel.app', '?ship=1&triarch=1', preview)
    expect(on.flag.TRIARCH_ON).toBe(true)
    expect(on.def.shipKind('triarch')).toBe(on.def.TRIARCH)
    expect(on.def.shipByItem(1120)).toBe(on.def.TRIARCH)
    // No other ship's place on the bar, and inside the ships' range.
    expect(on.def.SHIP_KINDS.filter((k) => k.itemId === 1120).length).toBe(1)
    expect(on.def.isShipItem(1120)).toBe(true)
    // Not out: only the preview's grant holds one.
    const released = await import('../../released')
    expect(released.shipReleased('triarch')).toBe(false)
    vi.resetModules()
    // Kept on the device until switched off.
    const kept = await load('onosendai-git-x.vercel.app', '', preview)
    expect(kept.flag.TRIARCH_ON).toBe(true)
    vi.resetModules()
    const gone = await load('onosendai-git-x.vercel.app', '?triarch=0', preview)
    expect(gone.flag.TRIARCH_ON).toBe(false)
    expect(localStorage.getItem('onosendai:triarch')).toBeNull()
  })
})
