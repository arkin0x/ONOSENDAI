/**
 * heldGenesis.test.ts - the Genesis shard in hand is drawn as the placed one is (owner, 2026-12-16: "a placed genesis
 * shard block looks great but the one I'm holding doesn't look the same - please fix that"): the terrain's own
 * material, gilding and all, on one block meshed as a chunk is, its gold's sky turned by the world camera's turn.
 */
import { describe, expect, it } from 'vitest'
import { Matrix3, Quaternion, Vector3 } from 'three'
import { GOLD_SKY_FRAME, setGoldSkyAxes } from '../../scene/goldEnv'
import { tileTable } from '../../lib/terrain/blocks'
import { GOLD_BLOCK_ID, GOLD_TILE } from '../terrainMaterial'
import { heldGenesisGeometry, heldGenesisMaterial, heldSkyFrame } from '../HeldGenesis'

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
      expect(frag).toContain('goldAt(normalize(vGoldPos - cameraPosition), normalize(vGoldNormal), edge)')
      expect(frag).toContain('float lit = (gilded || moat) ? 0.0 :')
      // Its own sky frame (its canvas's camera never turns), not the world's shared one.
      expect(made.material.uniforms.goldSkyFrame.value).toBe(made.frame)
      expect(made.frame).not.toBe(GOLD_SKY_FRAME)
      expect(made.material.uniforms.goldEnvMap.value).toBeTruthy()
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
})
