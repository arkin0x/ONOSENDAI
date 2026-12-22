/**
 * genesisGold.test.ts - the Genesis shard's gold strips in the hyperspace blocks' polished gold (owner, 2026-12-16:
 * "a white glowing block with reflective strips of gold ... not to look exactly like a hyperspace block"): its tile is
 * its own design, unchanged; the terrain shader draws only the strips (found by the tile's own rule) with
 * scene/goldEnv.ts's gold (the same shared sky, glints, rim and black sun), step for step the cubes' own program, and
 * the strips never bloom; the white facets glow as drawn, those beside a strip feeding no bloom so its halo stays off
 * the gold; and a Z+ face, seen straight on, shows the black sun in its strips.
 */
import { describe, expect, it, vi } from 'vitest'
import { ATLAS, CELL, PER_ROW, TILE_KINDS, buildAtlas, makeIconTile, makeTile, tileUrl } from '../../lib/terrain/tiles'
import { KINDS } from '../../lib/terrain/blocks'
import { Matrix3, Matrix4, Vector3, type WebGLProgramParametersWithUniforms } from 'three'
import { GOLD_FUNCTIONS, GOLD_METAL, GOLD_SKY_FRAME, SUN_INNER, goldEnv, setGoldSkyAxes } from '../../scene/goldEnv'
import { fieldMatrix } from '../../scene/TerrainLayer'
import { renderDirection, type AxisDirection, type ViewAxes } from '../../lib/space'
import { GOLD_STRIP_GLSL, GOLD_TILE, makeTerrainMaterial } from '../terrainMaterial'

const GENESIS = KINDS.find((k) => k.id === 197)!
const lum = (p: readonly number[]): number => (0.299 * p[0] + 0.587 * p[1] + 0.114 * p[2]) / 255
/** GOLD_STRIP_GLSL's goldStrip, as the test below reads it written. */
const goldStrip = (fc: readonly [number, number]): boolean => {
  const x = Math.min(Math.floor(fc[0] * 16), 15), y = Math.min(Math.floor(fc[1] * 16), 15)
  return x === y || x + y === 15 || x === 7 || x === 8
}
const fract = (v: number): number => v - Math.floor(v)
/** Every view frame there is: each of the three screen slots a signed cyberspace axis, all different. */
function everyAxes(): ViewAxes[] {
  const perms = [['x', 'y', 'z'], ['x', 'z', 'y'], ['y', 'x', 'z'], ['y', 'z', 'x'], ['z', 'x', 'y'], ['z', 'y', 'x']] as const
  const out: ViewAxes[] = []
  for (const p of perms) for (let s = 0; s < 8; s++) {
    const a = (i: number): AxisDirection => ({ axis: p[i], dir: (s >> i) & 1 ? -1 : 1 })
    out.push({ right: a(0), up: a(1), out: a(2) })
  }
  return out
}

describe('the Genesis shard in the hyperspace gold', () => {
  it('the gold tile is the Genesis shard\'s, read as the atlas numbers its tiles (three a kind)', () => {
    expect(GOLD_TILE).toBe(GENESIS.index)
    const m = makeTerrainMaterial()
    try {
      const frag = m.material.fragmentShader
      // Only the Genesis tile's strips: the rest of it is its own white facets, as drawn.
      expect(frag).toContain(`bool genesis = abs(floor(t / 3.0) - ${GOLD_TILE.toFixed(1)}) < 0.5;`)
      expect(frag).toContain('bool gilded = genesis && goldStrip(fc);')
      expect(frag).toContain('bool goldStrip(vec2 fc)')
      expect(frag).toContain('goldAt(gI, gN, edge, gW)')
      // The glints' footprint (fwidth) in uniform control flow, before the gilded branch: never inside it, nor in goldAt.
      expect(frag.indexOf('float gW = max(length(fwidth(normalize(goldSkyFrame * reflect(gI, gN)))), 1e-5);')).toBeGreaterThan(-1)
      expect(frag.lastIndexOf('fwidth(')).toBeLessThan(frag.indexOf('if (gilded)'))
      expect(GOLD_FUNCTIONS.replace(/\/\/.*$/gm, '')).not.toContain('fwidth')
      // Never blooms: a gold texel writes no tag, nor does a white one beside a strip (the moat, below).
      expect(frag).toContain('bool moat = genesis && !gilded && goldStripBeside(fc);')
      expect(frag).toContain('float lit = (gilded || moat) ? 0.0 :')
      expect(m.material.vertexShader).toContain('vGoldNormal = mat3(modelMatrix) * vNormal;')
    } finally {
      m.dispose()
    }
  })

  it('binds the hyperspace blocks\' own sky and its frame on every chunk\'s material and the see-through pass', () => {
    const m = makeTerrainMaterial()
    const chunk = m.forChunk({ dispose: () => {} } as never)
    try {
      for (const mat of [m.material, m.clearMaterial, chunk.material, chunk.clearMaterial]) {
        expect(mat.uniforms.goldEnvMap.value).toBe(goldEnv())
        expect(mat.uniforms.goldSkyFrame.value).toBe(GOLD_SKY_FRAME)
      }
    } finally {
      chunk.material.dispose(); chunk.clearMaterial.dispose()
      m.dispose()
    }
  })

  it('the gold function needs nothing a ShaderMaterial lacks (three\'s <common> is not in it), and reads the sky at level 0', () => {
    expect(GOLD_FUNCTIONS).toContain('vec3 goldAt(vec3 gI, vec3 gN, float edge, float w)')
    expect(GOLD_FUNCTIONS).toContain('goldGlints(')
    expect(GOLD_FUNCTIONS).toContain('textureLod(goldEnvMap, gUv, 0.0)')
    expect(GOLD_FUNCTIONS).not.toMatch(/RECIPROCAL_PI|texture2D/)
  })

  // Review of #1288: the gold is written twice (the cubes' program, and goldAt for the terrain). Every step of goldAt
  // is in the cubes' program, word for word but for the two spellings a ShaderMaterial needs, so a tweak to one alone fails here.
  it('goldAt is the cubes\' own gold, step for step', () => {
    const shader = { uniforms: {}, vertexShader: '#include <common>\n#include <project_vertex>', fragmentShader: '#include <common>\n#include <envmap_fragment>' } as unknown as WebGLProgramParametersWithUniforms
    GOLD_METAL.onBeforeCompile(shader)
    const cubes = shader.fragmentShader.split('\n').map((l) => l.trim())
    const body = GOLD_FUNCTIONS.slice(GOLD_FUNCTIONS.indexOf('vec3 goldAt(')).split('\n').slice(1).map((l) => l.trim())
      .filter((l) => l && !l.startsWith('//') && l !== '}' && !l.startsWith('return '))
      .map((l) => l.replace('textureLod(goldEnvMap, gUv, 0.0)', 'texture2D(goldEnvMap, gUv)').replace('0.15915494309189535', 'RECIPROCAL_PI2').replace('0.3183098861837907', 'RECIPROCAL_PI'))
    expect(body.length).toBeGreaterThan(15)
    for (const line of body) expect(cubes, line).toContain(line)
  })

  it('its tile is its own design (a white glowing crystal), and the shader\'s strips are its gold strips, pixel for pixel', () => {
    // The GLSL rule, read as written, run here for every pixel.
    const rule = GOLD_STRIP_GLSL.match(/return (.*);/)![1]
    expect(rule).toBe('p.x == p.y || p.x + p.y == 15.0 || p.x == 7.0 || p.x == 8.0')
    const strip = (x: number, y: number): boolean => x === y || x + y === 15 || x === 7 || x === 8
    for (let face = 0; face < 3; face++) {
      const t = makeTile(GENESIS, face)
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
        const p = t[y * 16 + x]
        // The tile draws its strips at full glow and its facets at less (lib/terrain/tiles.ts case 197): the strips the
        // shader gilds are exactly the tile's.
        const full = p[3] === Math.max(...Array.from({ length: 256 }, (_, i) => t[i][3]))
        expect(full, `strip at ${x},${y}`).toBe(strip(x, y))
        // White and glowing: every pixel glows, the facets pale.
        expect(p[3], `glow at ${x},${y}`).toBeGreaterThan(0)
        if (!strip(x, y)) expect(lum(p), `facet ${x},${y}`).toBeGreaterThan(0.6)
      }
    }
  })

  // The shader finds a strip from fract(c), the same two numbers it reads the atlas by (uv), on every face whichever
  // way the face turns c (a side's -y, a top's z): here each of the six faces, every pixel, the atlas texel the shader
  // reads against the strip it gilds. The atlas holds the tile's glow as 1 - alpha, so a strip (glow 1) is alpha 0.
  it('the gilded pixels are the tile\'s strips on all six faces, read through the shader\'s own uv', () => {
    const frag = makeTerrainMaterial()
    try {
      expect(frag.material.fragmentShader).toContain('vec2 uv = (cell + 8.0 + fract(c) * 16.0) / ')
      expect(frag.material.fragmentShader).toContain('vec2 fc = fract(c);')
    } finally { frag.dispose() }
    const atlas = buildAtlas()
    const faces: Array<[number, number, number]> = [[-1, 0, 0], [1, 0, 0], [0, -1, 0], [0, 1, 0], [0, 0, -1], [0, 0, 1]]
    const block: [number, number, number] = [5, 9, 13]
    for (const n of faces) {
      const k = n.findIndex((v) => v !== 0)
      const [a, b] = [0, 1, 2].filter((i) => i !== k)
      for (let j = 0; j < 16; j++) for (let i = 0; i < 16; i++) {
        // A point in pixel (i, j) of the face, in the chunk's blocks (vLocal).
        const p: [number, number, number] = [...block]
        p[k] += n[k] > 0 ? 1 : 0
        p[a] += (i + 0.5) / 16
        p[b] += (j + 0.5) / 16
        // The shader's c: x and z on a top or bottom, z and -y on an x side, x and -y on a z side.
        const c: [number, number] = k === 1 ? [p[0], p[2]] : k === 0 ? [p[2], -p[1]] : [p[0], -p[1]]
        const fc: [number, number] = [fract(c[0]), fract(c[1])]
        for (let f = 0; f < 3; f++) {
          const t = GOLD_TILE * 3 + f
          const tx = (t % PER_ROW) * CELL + 8 + Math.floor(fc[0] * 16), ty = Math.floor(t / PER_ROW) * CELL + 8 + Math.floor(fc[1] * 16)
          expect(tx).toBeLessThan(ATLAS)
          const alpha = atlas[(ty * ATLAS + tx) * 4 + 3]
          expect(goldStrip(fc), `face ${n} tile ${f} pixel ${i},${j}`).toBe(alpha === 0)
        }
      }
    }
  })

  // Owner, 2026-12-16: "the black sun should be seen in the reflection on the strips on the Z+ side". The sun stands at
  // +Z_cs (scene/BlackSun.tsx renderDirection(axes, 'z')), and a block's Z+ face looks that way: seen straight on from
  // its +Z side, the eye's ray comes back off it toward +Z, so the gold shows the sun at its heart, in every view frame.
  it('a Z+ face seen straight on reflects the black sun, wherever the view\'s axes put it', () => {
    const was = GOLD_SKY_FRAME.clone()
    try {
      for (const axes of everyAxes()) {
        setGoldSkyAxes(axes)
        // The face's normal in render space as the vertex shader gives it (mat3(modelMatrix) * vNormal), the chunk's
        // frame its field's (scene/TerrainLayer.tsx fieldMatrix).
        const model = fieldMatrix({ world: { origin: { x: 0n, y: 0n, z: 0n, plane: 0 } } } as never, axes, 0, new Matrix4())
        const nR = new Vector3(0, 0, 1).applyMatrix3(new Matrix3().setFromMatrix4(model)).normalize()
        // It faces the sun as the scene draws it.
        const sun = renderDirection(axes, 'z')
        expect(nR.toArray().map((v) => v + 0), JSON.stringify(axes)).toEqual(sun)
        // The eye on its +Z side looking straight at it (gI along -n): goldAt's reflected ray, in cyberspace's frame.
        const gI = nR.clone().negate()
        const gR = gI.clone().sub(nR.clone().multiplyScalar(2 * gI.dot(nR))).applyMatrix3(GOLD_SKY_FRAME)
        expect(gR.z).toBeCloseTo(1)
        // Inside the sun's dark disc (goldAt's sunA under SUN_INNER), and still at a few degrees off straight on.
        for (const off of [0, 0.03, 0.06]) {
          const tilt = gI.clone().add(new Vector3(...renderDirection(axes, 'x')).multiplyScalar(off)).normalize()
          const r = tilt.clone().sub(nR.clone().multiplyScalar(2 * tilt.dot(nR))).applyMatrix3(GOLD_SKY_FRAME)
          expect(Math.acos(Math.min(1, r.z))).toBeLessThan(SUN_INNER)
        }
      }
    } finally {
      GOLD_SKY_FRAME.copy(was)
    }
  })

  // The world bloom's halo lay over the one-pixel strips and greyed them (first shots, 2026-12-16): the white pixels
  // right beside a strip feed no bloom. Only those: the rest of the white still blooms, so the block still glows.
  it('only the white pixels right beside a strip are kept from the bloom, and most of the white still blooms', () => {
    expect(GOLD_STRIP_GLSL).toContain('vec2 k = vec2(0.0625, 0.0);')
    expect(GOLD_STRIP_GLSL).toContain('return goldStrip(fc + k) || goldStrip(fc - k) || goldStrip(fc + k.yx) || goldStrip(fc - k.yx);')
    const at = (x: number, y: number): boolean => x >= 0 && x < 16 && y >= 0 && y < 16 && goldStrip([(x + 0.5) / 16, (y + 0.5) / 16])
    let moat = 0, blooms = 0
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      if (at(x, y)) continue
      if (at(x + 1, y) || at(x - 1, y) || at(x, y + 1) || at(x, y - 1)) moat++
      else blooms++
    }
    expect(moat + blooms).toBe(256 - 60)
    expect(blooms).toBeGreaterThan(moat)
  })

  // Owner, 2026-12-16, of the preview: "the icon in the bag and in the hot bar is impossible to distinguish: the white
  // and the gold just bleed together into what looks like a white square ... Even if it's just a gold color, it doesn't
  // have to be reflective in the hot bar". The HUD picture (tileUrl) draws the strips a flat saturated gold; the atlas,
  // so every placed or held block, keeps the tile's own pixels.
  it('the HUD picture draws the strips a gold that stands off the white, and only the HUD picture', () => {
    // As tileUrl draws a pixel: the glow brightens it.
    const shown = (p: readonly number[]): number[] => [0, 1, 2].map((i) => Math.min(255, p[i] * (1 + p[3] * 0.6)))
    const strip = (x: number, y: number): boolean => x === y || x + y === 15 || x === 7 || x === 8
    for (let face = 0; face < 3; face++) {
      const icon = makeIconTile(GENESIS, face), tile = makeTile(GENESIS, face)
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
        const i = y * 16 + x
        if (!strip(x, y)) { expect(icon[i], `facet ${x},${y}`).toEqual(tile[i]); continue }
        const [r, g, b] = shown(icon[i])
        expect(icon[i][3], `flat at ${x},${y}`).toBe(0)
        // Saturated and warm, and far darker than the facets (which show near white): it reads at 40 px.
        expect(r - b, `gold at ${x},${y}`).toBeGreaterThan(150)
        expect(r).toBeGreaterThan(g)
        expect(lum([r, g, b]), `darker at ${x},${y}`).toBeLessThan(0.75)
        // The old picture's strip glowed to near white: that is what bled into the facets.
        expect(lum(shown(tile[i]))).toBeGreaterThan(0.9)
      }
    }
    // Every other kind's HUD picture is its tile, as before; the Voidpearl's keeps its colours without the pearl's light
    // (lib/terrain/__tests__/voidpearlTile.test.ts).
    for (const k of TILE_KINDS) if (k.id !== 197 && k.id !== 193) for (let face = 0; face < 3; face++) expect(makeIconTile(k, face)).toEqual(makeTile(k, face))
    // The atlas is the tile's own pixels (the strips glowing as drawn), never the HUD gold: the placed and held block are as they were.
    const atlas = buildAtlas()
    for (let face = 0; face < 3; face++) {
      const t = makeTile(GENESIS, face), ti = GENESIS.index * 3 + face
      const ox = (ti % PER_ROW) * CELL + 8, oy = Math.floor(ti / PER_ROW) * CELL + 8
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
        const o = ((oy + y) * ATLAS + ox + x) * 4, p = t[y * 16 + x]
        expect([atlas[o], atlas[o + 1], atlas[o + 2], atlas[o + 3]]).toEqual([...[0, 1, 2].map((c) => Math.round(p[c])), Math.round(255 * (1 - p[3]))])
      }
    }
  })

  // The HUD's picture (tileUrl) is drawn from makeIconTile, never the atlas's makeTile: a canvas stand-in records the pixels it is given.
  it('tileUrl draws the Genesis shard from makeIconTile', () => {
    const drawn: Uint8ClampedArray[] = []
    const ctx = {
      createImageData: (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
      putImageData: (img: { data: Uint8ClampedArray }) => { drawn.push(img.data) },
    }
    const canvas = { width: 0, height: 0, getContext: () => ctx, toDataURL: () => `data:image/png;base64,genesis-${drawn.length}` }
    vi.stubGlobal('document', { createElement: (tag: string) => { expect(tag).toBe('canvas'); return canvas } })
    try {
      // Face 2 (the bottom): a key no other test in this file has drawn, so tileUrl's cache cannot answer it.
      expect(tileUrl(GENESIS, 2)).toBe('data:image/png;base64,genesis-1')
      expect(drawn).toHaveLength(1)
      const shown = (p: readonly number[]): number[] => [0, 1, 2].map((i) => Math.min(255, p[i] * (1 + p[3] * 0.6)))
      const icon = makeIconTile(GENESIS, 2), tile = makeTile(GENESIS, 2)
      let differs = 0
      for (let i = 0; i < 256; i++) {
        const want = shown(icon[i])
        for (let c = 0; c < 3; c++) expect(Math.abs(drawn[0][i * 4 + c] - want[c]), `pixel ${i} channel ${c}`).toBeLessThanOrEqual(0.5)
        expect(drawn[0][i * 4 + 3]).toBe(255)
        if (shown(tile[i]).some((v, c) => Math.abs(Math.round(v) - drawn[0][i * 4 + c]) > 1)) differs++
      }
      // The strips (60 pixels) are where the two differ: makeTile's would have drawn them near white.
      expect(differs).toBe(60)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
