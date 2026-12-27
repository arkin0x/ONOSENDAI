/**
 * layers.test.ts - the store behind the Terrain dots and hX boxes switches in
 * the View panel (the switches themselves are in
 * hud/__tests__/viewPanel.test.ts).
 *
 * Both layers start on, which is the scene as it has always looked. Turning
 * one off flips only that layer, is remembered on this device, and survives a
 * fresh load of the store. Storage that throws or is missing reads as both on
 * and never breaks a toggle. And the switches are a view preference only: the
 * proof, the cursor, the position and the route are the same objects after a
 * toggle as before it.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type Layers = typeof import('../useLayers')

function memoryStorage(seed: Record<string, string> = {}): Storage & { map: Map<string, string> } {
  const map = new Map<string, string>(Object.entries(seed))
  return {
    map,
    get length() { return map.size },
    clear: () => map.clear(),
    getItem: (k: string) => map.get(k) ?? null,
    key: (i: number) => [...map.keys()][i] ?? null,
    removeItem: (k: string) => { map.delete(k) },
    setItem: (k: string, v: string) => { map.set(k, String(v)) },
  }
}

function blockedStorage(): Storage {
  const no = (): never => { throw new DOMException('The operation is insecure.', 'SecurityError') }
  return { length: 0, clear: no, getItem: no, key: no, removeItem: no, setItem: no }
}

const g = globalThis as { localStorage?: Storage }
const original = g.localStorage

/** A fresh copy of the store module, created against whatever storage is installed now. */
async function freshStore(storage: Storage | undefined): Promise<Layers> {
  if (storage === undefined) delete g.localStorage
  else g.localStorage = storage
  vi.resetModules()
  return import('../useLayers')
}

afterEach(() => {
  if (original === undefined) delete g.localStorage
  else g.localStorage = original
})

describe('scene layer switches', () => {
  it('start with both layers on', async () => {
    const { useLayers } = await freshStore(memoryStorage())
    expect(useLayers.getState().dots).toBe(true)
    expect(useLayers.getState().boxes).toBe(true)
  })

  it('turn off only the layer pressed, and remember it on this device', async () => {
    const storage = memoryStorage()
    const { useLayers, LAYERS_KEY } = await freshStore(storage)

    useLayers.getState().toggleLayer('dots')
    expect(useLayers.getState().dots).toBe(false)
    expect(useLayers.getState().boxes).toBe(true)
    expect(JSON.parse(storage.map.get(LAYERS_KEY) ?? 'null')).toEqual({ dots: false, boxes: true, walkAvatarHidden: false, walkLookSphere: false, headlamp: true, spatialAudio: false, glow: true, walkLimits: true, blockShading: true, hxWalls: true, nebulas: true, sprites: true, blockStars: true })

    // A reload: the store is created again from what was stored.
    const reloaded = await freshStore(storage)
    expect(reloaded.useLayers.getState().dots).toBe(false)
    expect(reloaded.useLayers.getState().boxes).toBe(true)

    reloaded.useLayers.getState().toggleLayer('boxes')
    reloaded.useLayers.getState().toggleLayer('dots')
    expect(reloaded.useLayers.getState()).toMatchObject({ dots: true, boxes: false })
    expect(JSON.parse(storage.map.get(LAYERS_KEY) ?? 'null')).toEqual({ dots: true, boxes: false, walkAvatarHidden: false, walkLookSphere: false, headlamp: true, spatialAudio: false, glow: true, walkLimits: true, blockShading: true, hxWalls: true, nebulas: true, sprites: true, blockStars: true })
  })

  it('keep WALK\'s avatar shown unless it is explicitly hidden', async () => {
    const { loadLayers, LAYERS_KEY } = await freshStore(memoryStorage())
    expect(loadLayers().walkAvatarHidden).toBe(false)
    const stored = await freshStore(memoryStorage({ [LAYERS_KEY]: JSON.stringify({ walkAvatarHidden: true }) }))
    expect(stored.useLayers.getState()).toMatchObject({ dots: true, boxes: true, walkAvatarHidden: true })
    const odd = await freshStore(memoryStorage({ [LAYERS_KEY]: JSON.stringify({ walkAvatarHidden: 'yes' }) }))
    expect(odd.useLayers.getState().walkAvatarHidden).toBe(false)
  })

  it('hide WALK\'s look sphere for a new device, keep it for existing players, and honour explicit choices', async () => {
    const storage = memoryStorage()
    const { useLayers, loadLayers, LAYERS_KEY } = await freshStore(storage)
    // New device: nothing stored, so off (also with storage blocked).
    expect(loadLayers().walkLookSphere).toBe(false)
    expect(useLayers.getState().walkLookSphere).toBe(false)
    // An explicit on is remembered.
    useLayers.getState().setLayer('walkLookSphere', true)
    expect(JSON.parse(storage.map.get(LAYERS_KEY) ?? 'null')).toMatchObject({ walkLookSphere: true })
    expect((await freshStore(storage)).useLayers.getState().walkLookSphere).toBe(true)
    // An explicit off is remembered.
    useLayers.getState().setLayer('walkLookSphere', false)
    expect((await freshStore(storage)).useLayers.getState().walkLookSphere).toBe(false)
    // A new device that changes another switch keeps the sphere off.
    const other = memoryStorage()
    const o = await freshStore(other)
    o.useLayers.getState().setLayer('glow', false)
    expect((await freshStore(other)).useLayers.getState().walkLookSphere).toBe(false)
    // Storage blocked: off too.
    expect((await freshStore(blockedStorage())).useLayers.getState().walkLookSphere).toBe(false)
    // Existing player: a stored blob from before the sphere existed keeps it on.
    const older = await freshStore(memoryStorage({ [LAYERS_KEY]: JSON.stringify({ dots: true, boxes: false, walkAvatarHidden: true }) }))
    expect(older.useLayers.getState()).toMatchObject({ boxes: false, walkAvatarHidden: true, walkLookSphere: true })
    const odd = await freshStore(memoryStorage({ [LAYERS_KEY]: JSON.stringify({ walkLookSphere: 0 }) }))
    expect(odd.useLayers.getState().walkLookSphere).toBe(true)
  })

  it('shade with the headlamp unless it is explicitly off, and remember turning it off', async () => {
    const storage = memoryStorage()
    const { useLayers, loadLayers, LAYERS_KEY } = await freshStore(storage)
    expect(loadLayers().headlamp).toBe(true)
    expect(useLayers.getState().headlamp).toBe(true)
    useLayers.getState().setLayer('headlamp', false)
    expect(JSON.parse(storage.map.get(LAYERS_KEY) ?? 'null')).toEqual({ dots: true, boxes: true, walkAvatarHidden: false, walkLookSphere: false, headlamp: false, spatialAudio: false, glow: true, walkLimits: true, blockShading: true, hxWalls: true, nebulas: true, sprites: true, blockStars: true })
    const reloaded = await freshStore(storage)
    expect(reloaded.useLayers.getState()).toMatchObject({ dots: true, boxes: true, walkAvatarHidden: false, headlamp: false })
    // A value stored before the switch existed, or an odd one, reads on.
    for (const raw of [JSON.stringify({ dots: false, boxes: true, walkAvatarHidden: true }), JSON.stringify({ headlamp: 0 }), JSON.stringify({ headlamp: 'off' })]) {
      const old = await freshStore(memoryStorage({ [LAYERS_KEY]: raw }))
      expect(old.useLayers.getState().headlamp, raw).toBe(true)
    }
  })

  it('draw glow halos unless explicitly off, and remember turning them off', async () => {
    const storage = memoryStorage()
    const { useLayers, loadLayers, LAYERS_KEY } = await freshStore(storage)
    expect(loadLayers().glow).toBe(true)
    expect(useLayers.getState().glow).toBe(true)
    useLayers.getState().setLayer('glow', false)
    expect(JSON.parse(storage.map.get(LAYERS_KEY) ?? 'null')).toMatchObject({ glow: false, headlamp: true })
    expect(loadLayers().glow).toBe(false)
    // A value stored before the switch existed, or an odd one, reads on (loadLayers reads the storage each time: no reload needed).
    for (const raw of [JSON.stringify({ dots: false }), JSON.stringify({ glow: 0 }), JSON.stringify({ glow: 'off' })]) {
      g.localStorage = memoryStorage({ [LAYERS_KEY]: raw })
      expect(loadLayers().glow, raw).toBe(true)
    }
  })

  it('draw the nebulas unless explicitly off, and remember turning them off (arkinox, 2026-12-14)', async () => {
    const storage = memoryStorage()
    const { useLayers, loadLayers, LAYERS_KEY, DEFAULT_LAYERS } = await freshStore(storage)
    expect(DEFAULT_LAYERS.nebulas).toBe(true)
    expect(loadLayers().nebulas).toBe(true)
    expect(useLayers.getState().nebulas).toBe(true)
    useLayers.getState().setLayer('nebulas', false)
    expect(JSON.parse(storage.map.get(LAYERS_KEY) ?? 'null')).toMatchObject({ nebulas: false, dots: true })
    expect(loadLayers().nebulas).toBe(false)
    useLayers.getState().toggleLayer('nebulas')
    expect(useLayers.getState().nebulas).toBe(true)
    expect(JSON.parse(storage.map.get(LAYERS_KEY) ?? 'null')).toMatchObject({ nebulas: true })
    // The volume both are drawn from is wanted while either is on, and suspended only with both off.
    const { terrainVolumeWanted } = await import('../useLayers')
    expect(terrainVolumeWanted({ dots: true, nebulas: true })).toBe(true)
    expect(terrainVolumeWanted({ dots: false, nebulas: true })).toBe(true)
    expect(terrainVolumeWanted({ dots: true, nebulas: false })).toBe(true)
    expect(terrainVolumeWanted({ dots: false, nebulas: false })).toBe(false)
    // An odd stored value reads on, as every other switch's does.
    for (const raw of [JSON.stringify({ dots: false, nebulas: 0 }), JSON.stringify({ nebulas: 'off' })]) {
      g.localStorage = memoryStorage({ [LAYERS_KEY]: raw })
      expect(loadLayers().nebulas, raw).toBe(true)
    }
    // A device that saved its switches before the nebulas existed has no key for them: they follow its dots, so one
    // that turned the dots off to spare its CPU keeps the terrain volume suspended (coordinator, 2026-12-14).
    g.localStorage = memoryStorage({ [LAYERS_KEY]: JSON.stringify({ dots: false, boxes: true, hxWalls: false }) })
    expect(loadLayers()).toMatchObject({ dots: false, nebulas: false })
    expect(terrainVolumeWanted(loadLayers())).toBe(false)
    g.localStorage = memoryStorage({ [LAYERS_KEY]: JSON.stringify({ dots: true, boxes: false }) })
    expect(loadLayers()).toMatchObject({ dots: true, nebulas: true })
    g.localStorage = memoryStorage({ [LAYERS_KEY]: JSON.stringify({ boxes: false }) })
    expect(loadLayers().nebulas).toBe(true)
    // Once saved, the nebulas' own choice stands, whatever the dots are.
    g.localStorage = memoryStorage({ [LAYERS_KEY]: JSON.stringify({ dots: false, nebulas: true }) })
    expect(loadLayers()).toMatchObject({ dots: false, nebulas: true })
    g.localStorage = memoryStorage({ [LAYERS_KEY]: JSON.stringify({ dots: true, nebulas: false }) })
    expect(loadLayers()).toMatchObject({ dots: true, nebulas: false })
  })

  it('draw the sprites unless explicitly off, and remember turning them off (arkinox, 2026-12-19)', async () => {
    const storage = memoryStorage()
    const { useLayers, loadLayers, LAYERS_KEY, DEFAULT_LAYERS } = await freshStore(storage)
    expect(DEFAULT_LAYERS.sprites).toBe(true)
    expect(loadLayers().sprites).toBe(true)
    expect(useLayers.getState().sprites).toBe(true)
    useLayers.getState().setLayer('sprites', false)
    expect(JSON.parse(storage.map.get(LAYERS_KEY) ?? 'null')).toMatchObject({ sprites: false, nebulas: true, dots: true })
    expect(loadLayers().sprites).toBe(false)
    useLayers.getState().toggleLayer('sprites')
    expect(useLayers.getState().sprites).toBe(true)
    expect(JSON.parse(storage.map.get(LAYERS_KEY) ?? 'null')).toMatchObject({ sprites: true })
    // An odd stored value reads on, as every other switch's does.
    for (const raw of [JSON.stringify({ nebulas: false, sprites: 0 }), JSON.stringify({ sprites: 'off' })]) {
      g.localStorage = memoryStorage({ [LAYERS_KEY]: raw })
      expect(loadLayers().sprites, raw).toBe(true)
    }
    // A device that saved its switches before the sprites existed has no key for them: they follow its nebulas (which
    // follow its dots), so one that turned those off to spare itself is not handed a new layer to draw.
    g.localStorage = memoryStorage({ [LAYERS_KEY]: JSON.stringify({ dots: true, nebulas: false }) })
    expect(loadLayers()).toMatchObject({ nebulas: false, sprites: false })
    g.localStorage = memoryStorage({ [LAYERS_KEY]: JSON.stringify({ dots: false, boxes: true }) })
    expect(loadLayers()).toMatchObject({ dots: false, nebulas: false, sprites: false })
    g.localStorage = memoryStorage({ [LAYERS_KEY]: JSON.stringify({ dots: false, nebulas: true }) })
    expect(loadLayers()).toMatchObject({ nebulas: true, sprites: true, blockStars: true })
    g.localStorage = memoryStorage({ [LAYERS_KEY]: JSON.stringify({ boxes: false }) })
    expect(loadLayers().sprites).toBe(true)
    // Once saved, the sprites' own choice stands, whatever the nebulas are.
    g.localStorage = memoryStorage({ [LAYERS_KEY]: JSON.stringify({ nebulas: false, sprites: true }) })
    expect(loadLayers()).toMatchObject({ nebulas: false, sprites: true })
    g.localStorage = memoryStorage({ [LAYERS_KEY]: JSON.stringify({ nebulas: true, sprites: false }) })
    expect(loadLayers()).toMatchObject({ nebulas: true, sprites: false })
  })

  it('draws the block stars on every device unless they were turned off there (owner, 2026-12-27)', async () => {
    const { loadLayers, LAYERS_KEY } = await freshStore(memoryStorage())
    expect(loadLayers().blockStars).toBe(true)
    // Saved before they existed, even with every other layer off: on.
    g.localStorage = memoryStorage({ [LAYERS_KEY]: JSON.stringify({ dots: false, nebulas: false, sprites: false }) })
    expect(loadLayers().blockStars).toBe(true)
    g.localStorage = memoryStorage({ [LAYERS_KEY]: JSON.stringify({ blockStars: false }) })
    expect(loadLayers().blockStars).toBe(false)
    g.localStorage = memoryStorage({ [LAYERS_KEY]: JSON.stringify({ blockStars: 'yes' }) })
    expect(loadLayers().blockStars).toBe(true)
  })

  it('hide Spatial Audio unless it is explicitly on, and remember turning it on (arkinox, 2026-11-22)', async () => {
    const storage = memoryStorage()
    const { useLayers, loadLayers, LAYERS_KEY } = await freshStore(storage)
    expect(loadLayers().spatialAudio).toBe(false)
    expect(useLayers.getState().spatialAudio).toBe(false)
    useLayers.getState().setLayer('spatialAudio', true)
    expect(JSON.parse(storage.map.get(LAYERS_KEY) ?? 'null')).toEqual({ dots: true, boxes: true, walkAvatarHidden: false, walkLookSphere: false, headlamp: true, spatialAudio: true, glow: true, walkLimits: true, blockShading: true, hxWalls: true, nebulas: true, sprites: true, blockStars: true })
    // An explicit on survives a reload, and a toggle of another switch keeps it.
    const reloaded = await freshStore(storage)
    expect(reloaded.useLayers.getState()).toMatchObject({ dots: true, headlamp: true, spatialAudio: true, glow: true })
    reloaded.useLayers.getState().toggleLayer('dots')
    expect((await freshStore(storage)).useLayers.getState()).toMatchObject({ dots: false, spatialAudio: true })
    // Nothing stored, or odd: off.
    for (const raw of [JSON.stringify({ dots: false, headlamp: false }), JSON.stringify({ spatialAudio: 1 }), JSON.stringify({ spatialAudio: 'on' })]) {
      const old = await freshStore(memoryStorage({ [LAYERS_KEY]: raw }))
      expect(old.useLayers.getState().spatialAudio, raw).toBe(false)
    }
  })

  it('do not carry the old Sound spheres flag over: a stored audioSpheres cannot say who chose it, so it reads as the new default, off', async () => {
    const { LAYERS_KEY, spatialAudioStored } = await freshStore(memoryStorage())
    // What a device that touched any switch before holds: every flag, audioSpheres on by default.
    const before = { dots: false, boxes: true, walkAvatarHidden: false, walkLookSphere: true, headlamp: true, audioSpheres: true, glow: true, walkLimits: true }
    const storage = memoryStorage({ [LAYERS_KEY]: JSON.stringify(before) })
    const { useLayers } = await freshStore(storage)
    expect(useLayers.getState()).toMatchObject({ dots: false, spatialAudio: false })
    expect(spatialAudioStored({ audioSpheres: true })).toBe(false)
    expect(spatialAudioStored({ audioSpheres: false })).toBe(false)
    // The next save writes the new flag and drops the old one.
    useLayers.getState().toggleLayer('boxes')
    const saved = JSON.parse(storage.map.get(LAYERS_KEY) ?? 'null')
    expect(saved).toMatchObject({ dots: false, boxes: false, spatialAudio: false })
    expect(saved).not.toHaveProperty('audioSpheres')
    // An explicit on of the new switch is kept, whatever the old flag said.
    expect(spatialAudioStored({ audioSpheres: false, spatialAudio: true })).toBe(true)
  })

  it('read both on, and still toggle, when storage throws', async () => {
    const { useLayers, loadLayers, saveLayers } = await freshStore(blockedStorage())
    expect(useLayers.getState().dots).toBe(true)
    expect(useLayers.getState().boxes).toBe(true)
    expect(() => loadLayers()).not.toThrow()
    expect(() => saveLayers({ dots: false, boxes: false, walkAvatarHidden: false, walkLookSphere: true, headlamp: true, spatialAudio: false, glow: true, walkLimits: true, blockShading: true, hxWalls: true, nebulas: true, sprites: true, blockStars: true })).not.toThrow()
    expect(() => useLayers.getState().toggleLayer('boxes')).not.toThrow()
    // Kept in memory for the visit.
    expect(useLayers.getState().boxes).toBe(false)
  })

  it('read both on when there is no storage at all', async () => {
    const { useLayers } = await freshStore(undefined)
    expect(useLayers.getState()).toMatchObject({ dots: true, boxes: true })
    expect(() => useLayers.getState().setLayer('dots', false)).not.toThrow()
    expect(useLayers.getState().dots).toBe(false)
  })

  it('read both on from a corrupt or foreign stored value', async () => {
    for (const raw of ['{not json', 'null', '"off"', '{"dots":0,"boxes":"no"}']) {
      const { useLayers } = await freshStore(memoryStorage({ 'onosendai:layers': raw }))
      expect(useLayers.getState(), raw).toMatchObject({ dots: true, boxes: true })
    }
  })
})

describe('the switches leave the proof and movement alone', () => {
  let storage: Storage

  beforeEach(() => { storage = memoryStorage() })

  // It imports the whole game store fresh, which under a loaded test run can pass the default 5 s.
  it('changes no proof, cursor, position, anchor, route or commit mode', { timeout: 30_000 }, async () => {
    const { useLayers } = await freshStore(storage)
    // Same module graph as the store above, so this is the live game state.
    const { useCyberspace } = await import('../useCyberspace')
    const S = () => useCyberspace.getState()
    const before = {
      proof: S().proof, cursor: S().cursor, position: S().position, anchor: S().anchor,
      plan: S().plan, moveMode: S().moveMode, scaleExp: S().scaleExp, plane: S().plane,
    }
    let writes = 0
    const unsub = useCyberspace.subscribe(() => { writes++ })

    useLayers.getState().toggleLayer('dots')
    useLayers.getState().toggleLayer('boxes')
    useLayers.getState().toggleLayer('dots')
    useLayers.getState().toggleLayer('boxes')
    unsub()

    expect(writes).toBe(0)
    expect(S().proof).toBe(before.proof)
    expect(S().cursor).toBe(before.cursor)
    expect(S().position).toBe(before.position)
    expect(S().anchor).toBe(before.anchor)
    expect(S().plan).toBe(before.plan)
    expect(S().moveMode).toBe(before.moveMode)
    expect(S().scaleExp).toBe(before.scaleExp)
    expect(S().plane).toBe(before.plane)
  })
})
