/**
 * TerrainNebula.tsx - the terrain's nebulas: a cloud wherever terrain K is
 * extreme, blue at low K and red at high K (arkinox, 2026-12-14), drawn from
 * the same volume of K the terrain dots draw (ShaderPointField), at every
 * zoom, with no surveying. The tiers, the puffs and the shaders are in
 * scene/nebulaPuffs.ts; this draws them, behind the Settings switch
 * Nebulas (store/useLayers.ts).
 *
 * Past the volume, the far levels (hooks/useNebulaFar.ts) carry the cloud out
 * to 16 times as far from coarser samples of the same world (owner,
 * 2026-12-16: "I'd like to see them from a greater distance"), each level's
 * puffs on a mesh of their own, darkened toward black with distance as the
 * scene's fog darkens everything else, and the outermost to black at its
 * edge.
 *
 * Two steps a frame, and nothing at all while no level holds an extreme
 * cell:
 *
 * 1. Just before the composer draws the frame (NEBULA_PRIORITY), the puffs
 *    are added into a small buffer, a quarter of the view's width and height,
 *    from the frame's own camera. The puffs live in the scene where the dots
 *    do, on a layer of their own (NEBULA_LAYER) that the main view never
 *    draws, so they move with the window exactly as the dots do.
 * 2. In the frame itself, before anything else is drawn (NEBULA_ORDER, first
 *    in the opaque queue), that buffer is laid over the part of the screen
 *    the cloud covers, and everything opaque draws over it. Then, after
 *    every opaque thing, a share of it (NEBULA_FRONT) is laid again at the
 *    cloud's own depth: where a shard or a block is behind the cloud, the
 *    cloud shows over it, dimmed, so its colour still reads (owner,
 *    2026-12-16); behind them it stays hidden; in the open the two lays add
 *    to the whole. Lines, dots and labels draw after both. Neither lay adds
 *    an alpha the bloom can see (worldBloom.tsx), so the cloud is the colour
 *    it was made as on every screen and the bloom stays as it was.
 *
 * Measured against the other ways (puffs drawn at full size; a raymarch of
 * the volume) in the PR: at a phone's 390x844 the buffer keeps the worst
 * cloud found, a whole view of it, to about a sixteenth of the pixels.
 *
 * Two savings keep a frame inside a strong nebula near what it cost before
 * the far levels: there the far levels go out and the nebula's own colour
 * fills the sky from the page under the canvas instead (nebulaDraw INSIDE_ON,
 * nebulaSky), and the front composite is drawn only while shards or blocks
 * are on show (nebulaFrontTargets).
 */

import { useFrame } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { Color, InstancedBufferAttribute, InstancedBufferGeometry, type Camera, type Fog, type Mesh, type ShaderMaterial } from 'three'
import { useNebulaFar, type FarVolume } from '../hooks/useNebulaFar'
import { VOLUME_RADIUS, VOLUME_SIZE, type TerrainVolume } from '../hooks/useTerrainVolume'
import type { ViewWindow } from '../hooks/useViewWindow'
import { UNKNOWN } from '../lib/terrainUnknown'
import { stepFor, type Position, type ViewAxes } from '../lib/space'
import { useCyberspace } from '../store/useCyberspace'
import { bornAt } from './ShaderPointField'
import { walkEyeMix } from './camera'
import { BG } from '../lib/palette'
import { buildNebulaPuffs, nebulaImmersion, PUFF_STRIDE, type BuildOptions, type NebulaBirths } from './nebulaPuffs'
import {
  disposeNebulaRig, drawNebulaBuffer, INSIDE_OFF, INSIDE_ON, NEBULA_FRONT_ORDER, NEBULA_LAYER, NEBULA_ORDER, NEBULA_PRIORITY, nebulaFrontTargets, nebulaSky,
  newNebulaRig, QUAD, SKY_EDGE, type NebulaFrameState,
} from './nebulaDraw'

/** Births by cell, kept across rebuilds and landings exactly as the dots keep theirs (ShaderPointField): one book per level. */
export interface BirthBook {
  births: NebulaBirths | null
  spare: Float32Array | null
  ref: { origin: Position; scaleExp: number; axes: ViewAxes } | null
}

export function newBirthBook(): BirthBook {
  return { births: null, spare: null, ref: null }
}

/** The volume round you's book. */
const own = newBirthBook()

/** A volume with everything the puffs are built from. */
function wholeVolume(v: Partial<TerrainVolume> | null | undefined): v is TerrainVolume {
  return !!v && typeof v.scaleExp === 'number' && !!v.values && v.values.length === VOLUME_SIZE ** 3 && !!v.centre && !!v.axes
}

/**
 * A far level's puffs: its cells are 2^level render cells apart, so are its puffs and their size, and each carries
 * that much more light (along a line of sight through a cloud it meets 2^level times fewer of them), times FAR_LIGHT;
 * at most two puffs a cell, still merging, so a far cloud costs about what the volume's does. Only the soft tier and
 * stronger: from afar a nebula is its deeper cloud, and the faint haze that fills most of a wide one would wash the
 * sky pale.
 */
export function farOptions(level: number): BuildOptions {
  const stride = 2 ** level
  return { stride, boost: stride * FAR_LIGHT, maxPuffs: 2, minTier: FAR_MIN_TIER }
}

/** The weakest tier the far levels draw (nebulaTier: 1 faint, 2 soft, 3 bright, 4 core). */
export const FAR_MIN_TIER = 2

/**
 * The far cloud's light against the near cloud's, before its darkening with distance (nebulaDraw FAR_DIM). Inside a
 * wide nebula every far level is cloud all round: at this the sky there sums to about a fifth of the cloud beside
 * you, deep and dim, and the near cloud keeps its shape against it.
 */
export const FAR_LIGHT = 0.3

/** The puffs of a volume as instanced geometry, with each cell's birth carried over from the last volume in `book`. */
export function nebulaGeometry(volume: TerrainVolume, book: BirthBook = own, opts?: BuildOptions): { geometry: InstancedBufferGeometry; count: number } | null {
  // Not a whole volume (one still being made, or a test's stand-in): nothing to draw rather than a throw.
  if (!wholeVolume(volume)) return null
  const N = VOLUME_SIZE
  const { values } = volume
  const now = performance.now() / 1000
  if (!book.ref || book.ref.scaleExp !== volume.scaleExp || book.ref.axes !== volume.axes) {
    book.ref = { origin: volume.centre, scaleExp: volume.scaleExp, axes: volume.axes }
  }
  const step = stepFor(volume.scaleExp)
  const at = [volume.axes.right, volume.axes.up, volume.axes.out].map(
    (a) => Number((volume.centre[a.axis] - book.ref!.origin[a.axis]) / step) * a.dir,
  ) as [number, number, number]
  const last = book.births
  const next = book.spare && book.spare.length === N * N * N && book.spare !== last?.birth ? book.spare : new Float32Array(N * N * N)
  next.fill(NaN)
  for (let depth = 0; depth < N; depth++) {
    for (let row = 0; row < N; row++) {
      for (let col = 0; col < N; col++) {
        const i = (depth * N + row) * N + col
        if (values[i] === UNKNOWN) continue
        const was = bornAt(last, at, col, row, depth, N)
        next[i] = Number.isNaN(was) ? now : was
      }
    }
  }
  book.spare = last?.birth ?? null
  book.births = { at, birth: next }

  const built = buildNebulaPuffs(volume, (i) => next[i], opts)
  const geometry = new InstancedBufferGeometry()
  // Its own copy of the quad: disposing a geometry deletes its attributes' buffers, and the composite keeps QUAD.
  geometry.setAttribute('position', QUAD.getAttribute('position').clone())
  geometry.setIndex(QUAD.getIndex()!.clone())
  geometry.setAttribute('aPuff', new InstancedBufferAttribute(built.puff.slice(0, built.count * PUFF_STRIDE), PUFF_STRIDE))
  geometry.setAttribute('aLook', new InstancedBufferAttribute(built.look.slice(0, built.count * PUFF_STRIDE), PUFF_STRIDE))
  geometry.instanceCount = built.count

  // Lets the browser verifier read what was built.
  if (import.meta.env.DEV) {
    const w = window as unknown as { __nebula?: Record<string, unknown>; __nebulaFar?: Record<number, unknown> }
    const read = { puffs: built.count, merged: built.merged, cells: built.cells.slice() }
    if (book === own) w.__nebula = read
    else if (opts?.stride) (w.__nebulaFar ??= {})[Math.log2(opts.stride)] = read
  }
  return { geometry, count: built.count }
}

/** Whether the view is inside a strong nebula, from how much of the ball round you is its stronger cloud: in from INSIDE_ON, out under INSIDE_OFF. */
export function insideNebula(was: boolean, share: number): boolean {
  return was ? share >= INSIDE_OFF : share >= INSIDE_ON
}

/** The page's colour, linear, which the sky is laid over; and scratch colours for the sums. */
const PAGE = new Color(BG)
const pageAndSky = new Color()
const pageAndEdge = new Color()

/** The sky as the canvas's own background: its colour in the middle, SKY_EDGE of it at the corners; none (the page's) when `hex` is -1. */
function paintSky(el: HTMLCanvasElement, sky: Color, hex: number): void {
  if (hex < 0) {
    el.style.backgroundColor = ''
    el.style.backgroundImage = ''
    return
  }
  const css = (h: number): string => `#${h.toString(16).padStart(6, '0')}`
  const edge = css(pageAndEdge.copy(sky).multiplyScalar(SKY_EDGE).add(PAGE).getHex())
  el.style.backgroundColor = edge
  el.style.backgroundImage = `radial-gradient(closest-corner circle at 50% 50%, ${css(hex)} 0%, ${edge} 100%)`
}

/** A far level drawn: its volume, its puffs, and where its middle is from the volume round you's, in render cells. */
interface FarBuilt { level: number; volume: FarVolume; geometry: InstancedBufferGeometry; count: number }

/** Where a far level's middle is from the volume's, in render cells along the view's axes. */
function farOffset(far: FarVolume, volume: TerrainVolume): [number, number, number] {
  const step = stepFor(volume.scaleExp)
  return [volume.axes.right, volume.axes.up, volume.axes.out].map(
    (a) => Number((far.centre[a.axis] - volume.centre[a.axis]) / step) * a.dir,
  ) as [number, number, number]
}

interface Props {
  volume: TerrainVolume
  win: ViewWindow
  /** The terrain is suspended (an Earth or hyperspace view): no far cloud is asked for. */
  idle?: boolean
}

export function TerrainNebula({ volume, win, idle = false }: Props): JSX.Element | null {
  const puffsRef = useRef<Mesh>(null)
  const compositeRef = useRef<Mesh>(null)
  const frontRef = useRef<Mesh>(null)
  const plane = useCyberspace((s) => s.anchorPlane)
  const far = useNebulaFar(volume, plane, idle)

  const built = useMemo(() => nebulaGeometry(volume), [volume])
  useEffect(() => () => built?.geometry.dispose(), [built])

  // Each far level rebuilt only when its own volume changed; its births carried in a book of its own.
  const books = useRef(new Map<number, BirthBook>())
  const farKept = useRef<FarBuilt[]>([])
  const farBuilt = useMemo(() => {
    const out: FarBuilt[] = []
    for (const v of far) {
      const was = farKept.current.find((f) => f.level === v.level)
      if (was && was.volume === v) { out.push(was); continue }
      let book = books.current.get(v.level)
      if (!book) books.current.set(v.level, (book = newBirthBook()))
      const made = nebulaGeometry(v, book, farOptions(v.level))
      if (made) out.push({ level: v.level, volume: v, geometry: made.geometry, count: made.count })
    }
    for (const f of farKept.current) if (!out.includes(f)) f.geometry.dispose()
    farKept.current = out
    return out
  }, [far])
  useEffect(() => () => { for (const f of farKept.current) f.geometry.dispose(); farKept.current = [] }, [])

  const rig = useMemo(() => newNebulaRig(VOLUME_RADIUS), [])
  useEffect(() => () => disposeNebulaRig(rig), [rig])

  // How deep in a nebula the volume round you is, and its sky if it is a strong one.
  const immersion = useMemo(() => (wholeVolume(volume) ? nebulaImmersion(volume, FAR_MIN_TIER) : null), [volume])
  const sky = useMemo(() => (immersion ? nebulaSky(immersion, new Color()) : null), [immersion])
  const frame = useRef<NebulaFrameState>({ fronts: true, inside: null })
  const inside = useRef(false)
  // The sky is the page's colour under the canvas: wherever the canvas draws nothing it shows, and it costs no pixel.
  const skyHex = useRef(-1)
  const canvas = useRef<HTMLCanvasElement | null>(null)
  useEffect(() => () => { if (canvas.current) paintSky(canvas.current, rig.sky, -1) }, [rig])

  // Every level's mesh, the volume's first, as drawNebulaBuffer takes them; made again only when a level comes or goes.
  const farMeshes = useRef(new Map<number, Mesh>())
  const meshes = useRef<Mesh[]>([])
  const count = (built?.count ?? 0) + farBuilt.reduce((t, f) => t + f.count, 0)
  // On their own layer, which only the nebula's own draw turns on.
  useLayoutEffect(() => {
    const list: Mesh[] = []
    if (puffsRef.current) { puffsRef.current.layers.set(NEBULA_LAYER); list.push(puffsRef.current) }
    for (const f of farBuilt) {
      const m = farMeshes.current.get(f.level)
      if (m) { m.layers.set(NEBULA_LAYER); list.push(m) }
    }
    meshes.current = list
  }, [built, farBuilt])

  useFrame((state) => {
    const composite = compositeRef.current
    if (!composite || !built || meshes.current.length === 0) return
    inside.current = insideNebula(inside.current, immersion?.share ?? 0)
    const f = frame.current
    f.fronts = nebulaFrontTargets() > 0
    f.inside = inside.current ? sky : null
    drawNebulaBuffer(rig, state.gl, state.camera, state.clock.elapsedTime, meshes.current, composite, count, walkEyeMix.value, frontRef.current, state.scene.fog as Fog | null, f)
    // Set on the canvas only when it changes; none at all (the page's own) outside a strong nebula.
    const el = state.gl.domElement
    canvas.current = el
    const hex = rig.inside > 0 ? pageAndSky.copy(PAGE).add(rig.sky).getHex() : -1
    if (hex !== skyHex.current) {
      skyHex.current = hex
      paintSky(el, rig.sky, hex)
    }
  }, NEBULA_PRIORITY)

  // Shown in the view the buffer was drawn for and nowhere else (a portal's camera sees nothing of it).
  const onBeforeRender = useMemo(() => (_r: unknown, _s: unknown, camera: Camera, _g: unknown, material: unknown): void => {
    const m = material as ShaderMaterial | undefined
    if (m?.uniforms?.uOn) m.uniforms.uOn.value = camera === rig.drawnFor ? 1 : 0
  }, [rig])

  if (!built) return null
  return (
    <>
      <group position={[win.right, win.up, win.out]}>
        <mesh
          ref={puffsRef}
          geometry={built.geometry}
          frustumCulled={false}
          raycast={() => {}}
          name="terrain-nebula-puffs"
        />
        <mesh
          ref={compositeRef}
          geometry={QUAD}
          frustumCulled={false}
          renderOrder={NEBULA_ORDER}
          visible={false}
          raycast={() => {}}
          onBeforeRender={onBeforeRender}
          name="terrain-nebula"
        />
        <mesh
          ref={frontRef}
          geometry={QUAD}
          frustumCulled={false}
          renderOrder={NEBULA_FRONT_ORDER}
          visible={false}
          raycast={() => {}}
          onBeforeRender={onBeforeRender}
          name="terrain-nebula-front"
        />
      </group>
      {farBuilt.map((f) => {
        const [x, y, z] = farOffset(f.volume, volume)
        return (
          <group key={f.level} position={[win.right + x, win.up + y, win.out + z]}>
            <mesh
              ref={(m: Mesh | null) => { if (m) farMeshes.current.set(f.level, m); else farMeshes.current.delete(f.level) }}
              geometry={f.geometry}
              frustumCulled={false}
              raycast={() => {}}
              userData={{ nebulaLevel: f.level }}
              name={`terrain-nebula-far-${f.level}`}
            />
          </group>
        )
      })}
    </>
  )
}

/** For the tests: what the module keeps between builds. */
export function resetNebulaBirths(): void {
  own.births = null
  own.spare = null
  own.ref = null
}
