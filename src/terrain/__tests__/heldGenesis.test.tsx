/**
 * heldGenesis.test.ts - the Genesis shard in hand is drawn as the placed one is (owner, 2026-12-16: "a placed genesis
 * shard block looks great but the one I'm holding doesn't look the same - please fix that"): the terrain's own
 * material, gilding and all, on one block meshed as a chunk is, its gold's sky turned by the world camera's turn.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { Matrix3, Quaternion, Vector3 } from 'three'

/**
 * Every canvas the held things make (scene/heldStage.tsx, stood in for here): one each time the shared canvas is made
 * (a WebGL context), and the Genesis shard's scene (its shaders, its bloom) mounted in it once.
 */
const canvases = vi.hoisted(() => ({ made: 0, mounts: 0 }))
vi.mock('@react-three/fiber', () => ({
  useThree: () => () => {},
  useFrame: () => {},
}))
vi.mock('../../workshop/benchBloom', () => ({ BenchBloom: () => null }))

import { mount, type Host } from '../../test/elementRoot'
import { GOLD_SKY_FRAME, goldEnv, setGoldSkyAxes } from '../../scene/goldEnv'
import { cameraPose } from '../../lib/cameraPose'
import { tileTable } from '../../lib/terrain/blocks'
import { emptyInventory } from '../../lib/terrain/terrainDb'
import { useTerrain } from '../../store/useTerrain'
import { GOLD_BLOCK_ID, GOLD_TILE } from '../terrainMaterial'
import { HeldGenesis, genesisInHand, heldFollow, heldGenesisGeometry, heldGenesisMaterial, heldSkyFrame } from '../HeldGenesis'
import { HeldBlock } from '../TerrainView'
import { heldStageViews, setHeldBackend } from '../../scene/heldStage'

const classes = (h: Host): string[] => String(h.props.className ?? '').split(' ')
const byClass = (all: Host[], name: string): Host | undefined => all.find((h) => classes(h).includes(name))
const tick = (ms = 0): Promise<void> => new Promise((r) => setTimeout(r, ms))

describe('the Genesis shard in hand', () => {
  it('is the Genesis block id, whose tile is the gilded one', () => {
    expect(tileTable()[GOLD_BLOCK_ID]).toBe(GOLD_TILE)
  })

  it('wears the placed block\'s material: the strips gilded with the cubes\' gold, never blooming, the facets beside them held from the bloom', () => {
    const made = heldGenesisMaterial()
    try {
      const frag = made.material.fragmentShader
      expect(frag).toContain('bool goldStrip(vec2 fc)')
      expect(frag).toContain('bool gilded = genesis && goldStrip(fc);')
      expect(frag).toContain('bool moat = genesis && !gilded && goldStripBeside(fc);')
      expect(frag).toContain('goldAt(gI, gN, edge, gW)')
      expect(frag).toContain('float lit = (gilded || moat) ? 0.0 :')
      // Its own sky frame (its canvas's camera never turns), not the world's shared one.
      expect(made.material.uniforms.goldSkyFrame.value).toBe(made.frame)
      expect(made.frame).not.toBe(GOLD_SKY_FRAME)
      // Its own gold sky, disposed with it: a held renderer let go leaves no listener on the page's shared one.
      expect(made.material.uniforms.goldEnvMap.value).toBeTruthy()
      expect(made.material.uniforms.goldEnvMap.value).not.toBe(goldEnv())
      let gone = false
      ;(made.material.uniforms.goldEnvMap.value as { addEventListener: (t: string, f: () => void) => void }).addEventListener('dispose', () => { gone = true })
      made.dispose()
      expect(gone).toBe(true)
    } finally {
      made.dispose()
    }
  })

  it('is one block, six faces, each with the tile a placed Genesis shard has, the block from 0 to 1', () => {
    const geo = heldGenesisGeometry()
    try {
      const tile = geo.getAttribute('tile'), face = geo.getAttribute('face'), pos = geo.getAttribute('position')
      expect(geo.getIndex()!.count).toBe(36)
      const faces = new Set<number>()
      for (let i = 0; i < tile.count; i++) {
        const t = tile.getX(i) % 256
        expect(Math.floor(t / 3)).toBe(GOLD_TILE)
        faces.add(face.getX(i))
        for (const v of [pos.getX(i), pos.getY(i), pos.getZ(i)]) expect([0, 1]).toContain(v)
      }
      expect([...faces].sort()).toEqual([0, 1, 2, 3, 4, 5])
    } finally {
      geo.dispose()
    }
  })

  it('turns its gold\'s sky by the world camera\'s turn, so the gold moves as you look round and the sun stands where it stands', () => {
    const was = GOLD_SKY_FRAME.clone()
    try {
      setGoldSkyAxes({ right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: -1 } })
      const pose = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 3)
      const frame = heldSkyFrame(pose, new Matrix3())
      // A ray in the held canvas's frame is the same ray turned by the world camera, then into cyberspace's frame.
      const v = new Vector3(0.3, -0.2, -0.9).normalize()
      const want = v.clone().applyQuaternion(pose).applyMatrix3(GOLD_SKY_FRAME)
      const got = v.clone().applyMatrix3(frame)
      expect(got.distanceTo(want)).toBeLessThan(1e-9)
      // Facing the sun (the world camera unturned in the canonical view looks along +Z_cs), a face turned to you
      // sends your ray back behind you, away from the sun; turned round to face away (-Z_cs), it sends it to the sun.
      const back = heldSkyFrame(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI), new Matrix3())
      expect(new Vector3(0, 0, 1).applyMatrix3(back).z).toBeCloseTo(1)
    } finally {
      GOLD_SKY_FRAME.copy(was)
    }
  })

  // Review of #1288: mounted only while its slot was chosen, every pass of the wheel over it made a new WebGL context,
  // its shaders and a bloom composer. Now it stays mounted, hidden for another slot, as the Quarry Charge does.
  it('a pass of the wheel back and forth over its slot makes no new canvas: hidden in place, the one canvas kept', async () => {
    const hotbar = [1, GOLD_BLOCK_ID, 0, 0, 0, 0, 0, 0, 0]
    useTerrain.setState({ inventory: { ...emptyInventory(), counts: { 1: 4, [GOLD_BLOCK_ID]: 2 }, hotbar, slot: 1 } })
    const shown = (): boolean => genesisInHand(useTerrain.getState().inventory)
    expect(shown()).toBe(true)
    canvases.made = 0
    const seen = new Set<string>()
    setHeldBackend(() => {
      canvases.made++
      return { render: (list) => { for (const v of list) if (!seen.has(v.id)) { seen.add(v.id); canvases.mounts++ } }, place: () => {}, invalidate: () => {}, dispose: () => {} }
    })
    // As TerrainView mounts it: shown while the chosen slot is a Genesis shard you have.
    const Mounted = (): JSX.Element => createElement(HeldGenesis, { shown: useTerrain((st) => genesisInHand(st.inventory)) })
    const m = await mount(createElement(Mounted))
    await tick()
    expect(canvases.made).toBe(1)
    expect(heldStageViews()).toHaveLength(1)
    for (let i = 0; i < 6; i++) {
      const slot = i % 2 === 0 ? 0 : 1
      useTerrain.getState().selectSlot(slot)
      await tick()
      expect(shown()).toBe(slot === 1)
      const outer = byClass(m.all(), 'terrain-held--genesis')!
      expect(outer.props.style).toEqual(slot === 1 ? undefined : { visibility: 'hidden' })
    }
    expect(canvases.made).toBe(1)
    expect(canvases.mounts).toBe(1)
    expect(heldStageViews()).toHaveLength(1)
    // TerrainView mounts it while you own one, after HeldBlock: the glow's halo (added light) stays behind the block.
    const view = readFileSync(resolve(__dirname, '../TerrainView.tsx'), 'utf8')
    const line = view.slice(view.indexOf('return active ?'))
    expect(line.indexOf('<HeldGenesis shown={genesis} />')).toBeGreaterThan(line.indexOf('<HeldBlock />'))
    expect(line.indexOf('<HeldBlock />')).toBeGreaterThan(-1)
    // The carried block's own cube draws no Genesis canvas of its own: only its glow.
    const b = await mount(createElement(HeldBlock))
    expect(byClass(b.all(), 'terrain-held--genesis')).toBeUndefined()
    expect(byClass(b.all(), 'terrain-held__cube')).toBeUndefined()
    await b.unmount()
    await m.unmount()
    setHeldBackend(null)
  })

  it('draws only when seen and only when something changed: hidden, or the camera still, it draws nothing', () => {
    const was = cameraPose.clone()
    try {
      let draws = 0, visible = false
      const f = heldFollow(new Matrix3(), () => { draws++ }, () => visible)
      // Hidden (the bag open, the pad put away): the camera turns, nothing is drawn.
      f.tick(); cameraPose.setFromAxisAngle(new Vector3(0, 1, 0), 0.4); f.tick()
      expect(draws).toBe(0)
      // Seen again: the change waiting is drawn once, then nothing while the camera is still.
      visible = true
      f.tick(); f.tick(); f.tick()
      expect(draws).toBe(1)
      cameraPose.setFromAxisAngle(new Vector3(0, 1, 0), 0.5); f.tick(); f.tick()
      expect(draws).toBe(2)
      f.dirty(); f.tick()
      expect(draws).toBe(3)
    } finally {
      cameraPose.copy(was)
    }
  })
})
