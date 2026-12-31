/**
 * TerrainNebula.tsx - the terrain's nebulas: a cloud wherever terrain K is
 * extreme, blue at low K and red at high K (arkinox, 2026-12-14), drawn from
 * the same volume of K the terrain dots draw (ShaderPointField), at every
 * zoom, with no surveying. The tiers, the puffs and the shaders are in
 * scene/nebulaPuffs.ts; this draws them, behind the Settings switch
 * Nebulas (store/useLayers.ts).
 *
 * Past the volume, the far levels (hooks/useNebulaFar.ts) carry the cloud out
 * to 16 times as far (owner, 2026-12-16: "I'd like to see them from a greater
 * distance"), each far cell the mean of the cells you would find there
 * (lib/nebulaField.ts), so a cloud seen from afar is the cloud you reach
 * (owner, 2026-12-18), each level's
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
 * nebulaSky, nebulaSkyUnderlay), and the front composite is drawn only while
 * shards or blocks are on show (nebulaFrontTargets). While the volume round
 * you is still loading (under half its ball known), whether you are inside
 * one, and its sky, stay as they were.
 */

import { useFrame } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { Color, InstancedBufferAttribute, InstancedBufferGeometry, Matrix4, Quaternion, type Camera, type Fog, type Mesh, type ShaderMaterial } from 'three'
import { laidTurn } from './viewTurnUpright'
import { useNebulaFar, type FarVolume } from '../hooks/useNebulaFar'
import { VOLUME_RADIUS, VOLUME_SIZE, type TerrainVolume } from '../hooks/useTerrainVolume'
import type { ViewWindow } from '../hooks/useViewWindow'
import { UNKNOWN } from '../lib/terrainUnknown'
import { stepFor, type Position, type ViewAxes } from '../lib/space'
import { useCyberspace } from '../store/useCyberspace'
import { terrainSession } from '../store/useTerrain'
import { tvIsOn } from '../store/tvOn'
import type { TerrainWorld } from '../lib/terrain/world'
import { drawnAnchor, drawnScale, fieldMatrix, fieldVisible } from './TerrainLayer'
import { chunkMaskAt, placeChunkMask, releaseChunkMask, sharedChunkMask, stepChunkMask } from './nebulaChunkMask'
import { bornAt } from './ShaderPointField'
import { walkEyeMix } from './camera'
import { buildNebulaPuffs, FAR_MIN_TIER, farOptions, nebulaImmersion, PUFF_STRIDE, type BuildOptions, type NebulaBirths } from './nebulaPuffs'
import {
  disposeNebulaRig, drawNebulaBuffer, INSIDE_OFF, INSIDE_ON, NEBULA_FRONT_ORDER, NEBULA_LAYER, NEBULA_ORDER, NEBULA_PRIORITY, nebulaFrontTargets, nebulaSky,
  newNebulaRig, QUAD, type NebulaFrameState,
} from './nebulaDraw'
import { mountSkyUnderlay, paintSkyUnderlay, retireSkyUnderlay, showSkyUnderlay, type SkyUnderlay, unmountSkyUnderlay } from './nebulaSkyUnderlay'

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

// The far levels' build options, in nebulaPuffs (light to import: the browser test's harness builds with them).
export { FAR_LIGHT, FAR_MIN_TIER, farOptions } from './nebulaPuffs'

/** The puffs of a volume as instanced geometry, with each cell's birth carried over from the last volume in `book`. */
export function nebulaGeometry(volume: TerrainVolume, book: BirthBook = own, opts?: BuildOptions): { geometry: InstancedBufferGeometry; count: number } | null {
  // Not a whole volume (one still being made, or a test's stand-in): nothing to draw rather than a throw.
  if (!wholeVolume(volume)) return null
  const N = VOLUME_SIZE
  const { values } = volume
  const now = performance.now() / 1000
  if (!book.ref || book.ref.scaleExp !== volume.scaleExp || book.ref.axes !== volume.axes) {
    // A zoom: a grid of other cells, none of them seen yet, so every one is born now and fades in over FADE_IN_S
    // (PUFF_VERTEX), the volume round you and every far level alike. Before the far levels a zoom's new grid always
    // came in still loading, its cells unknown, so each was born as it arrived; now the far levels have often loaded
    // it already (the next zoom out's volume is this one's first far level), and births carried over from the old
    // grid would show it all at once. A turn keeps the births, as before.
    if (book.ref && book.ref.scaleExp !== volume.scaleExp) book.births = null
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
    let known = 0
    for (let i = 0; i < values.length; i++) if (values[i] !== UNKNOWN) known++
    const read = { puffs: built.count, merged: built.merged, cells: built.cells.slice(), known, cx: String(volume.centre.x) }
    if (book === own) w.__nebula = read
    else if (opts?.stride) (w.__nebulaFar ??= {})[Math.log2(opts.stride)] = read
  }
  return { geometry, count: built.count }
}

/** Whether the view is inside a strong nebula, from how much of the ball round you is its stronger cloud: in from INSIDE_ON, out under INSIDE_OFF. */
export function insideNebula(was: boolean, share: number): boolean {
  return was ? share >= INSIDE_OFF : share >= INSIDE_ON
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

/**
 * Where a far level stands and how it is turned, for the volume and window now drawn: its middle from the window's,
 * and, while it is still the one laid out for the view before this one, the turn that keeps it where it is in the
 * world until its own comes (viewTurnUpright.ts laidTurn).
 */
export function farLevelPlace(far: Pick<FarVolume, 'centre' | 'axes'>, volume: Pick<TerrainVolume, 'centre' | 'axes' | 'scaleExp'>, win: Pick<ViewWindow, 'right' | 'up' | 'out'>): { position: [number, number, number]; quaternion: Quaternion } {
  const [x, y, z] = farOffset(far as FarVolume, volume as TerrainVolume)
  return { position: [win.right + x, win.up + y, win.out + z], quaternion: laidTurn(far.axes, volume.axes, new Quaternion()) }
}

/** What the chunk mask was last placed for (keepChunkMask). */
interface MaskKey { anchor: Position | null; centre: Position | null; zoom: number; axes: ViewAxes | null; world: TerrainWorld | null }
const maskFrame = new Matrix4()

/**
 * A frame of the chunk mask (nebulaChunkMask): placed round the chunk the cloud's middle is in (`centre`, its volume's),
 * in the blocks' own frame (TerrainLayer fieldMatrix), when the anchor, the middle, zoom, axes or field change; on
 * while the field's blocks are drawn.
 */
function keepChunkMask(k: MaskKey, axes: ViewAxes, centre: Position): void {
  const mask = sharedChunkMask()
  const s = terrainSession
  const zoom = drawnScale()
  const anchor = drawnAnchor()
  const world = s ? s.world : null
  const now = performance.now()
  // A new volume at the same middle (each step of a cursor that stays in its cell) is not a move.
  const moved = centre !== k.centre && (!k.centre || centre.x !== k.centre.x || centre.y !== k.centre.y || centre.z !== k.centre.z)
  if (!moved) k.centre = centre
  if (anchor !== k.anchor || moved || zoom !== k.zoom || axes !== k.axes || world !== k.world) {
    k.anchor = anchor; k.centre = centre; k.zoom = zoom; k.axes = axes; k.world = world
    if (s && world) {
      const o = world.origin
      const chunk = [centre.x - o.x, centre.y - o.y, centre.z - o.z].map((d) => (d > FAR_CHUNKS || d < -FAR_CHUNKS ? NaN : Number(d >> 5n)))
      const near = chunk.every((c) => Number.isFinite(c))
      placeChunkMask(mask, world, near ? [chunk[0], chunk[1], chunk[2]] : null, near ? fieldMatrix(s, axes, zoom, maskFrame) : null, now)
    } else placeChunkMask(mask, null, null, null, now)
  }
  stepChunkMask(mask, fieldVisible(s, useCyberspace.getState().plane, zoom, tvIsOn()), now)
}
/** Past this many gibsons from the field's origin the anchor is nowhere near its chunks. */
const FAR_CHUNKS = 1n << 30n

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
      const made = nebulaGeometry(v, book, { ...farOptions(v.level), share: v.share })
      if (made) out.push({ level: v.level, volume: v, geometry: made.geometry, count: made.count })
    }
    for (const f of farKept.current) if (!out.includes(f)) f.geometry.dispose()
    farKept.current = out
    return out
  }, [far])
  useEffect(() => () => { for (const f of farKept.current) f.geometry.dispose(); farKept.current = [] }, [])

  // The chunks that hold blocks, where the cloud thins (nebulaChunkMask): placed again when the frame of the blocks moves.
  const maskKey = useRef<MaskKey>({ anchor: null, centre: null, zoom: NaN, axes: null, world: null })
  // Gone: the shared mask lets the field go (it would keep the old world alive) and is off for the next nebula.
  useEffect(() => () => releaseChunkMask(sharedChunkMask()), [])

  const rig = useMemo(() => newNebulaRig(VOLUME_RADIUS), [])
  useEffect(() => () => disposeNebulaRig(rig), [rig])

  // How deep in a nebula the volume round you is (null, or not `known`, while it loads), and the sky of its stronger
  // cloud. Inside or not, and the sky kept, change only on a volume known well enough to tell.
  const immersion = useMemo(() => (wholeVolume(volume) ? nebulaImmersion(volume, FAR_MIN_TIER) : null), [volume])
  const sky = useMemo(() => (immersion?.known ? nebulaSky(immersion, new Color()) : null), [immersion])
  const frame = useRef<NebulaFrameState>({ fronts: true, inside: null, veil: 1 })
  const inside = useRef(false)
  const skyKept = useRef<Color | null>(null)
  // The sky is the page's, under the canvas: wherever the canvas draws nothing it shows, and it costs no pixel.
  const under = useRef<SkyUnderlay | null>(null)
  // Gone (Nebulas off, or the scene): a sky on show fades out as on the way out of a nebula, never cut.
  useEffect(() => () => { if (under.current) retireSkyUnderlay(under.current); under.current = null }, [rig])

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
    if (immersion?.known) {
      inside.current = insideNebula(inside.current, immersion.share)
      if (inside.current) skyKept.current = sky
    }
    const f = frame.current
    f.fronts = nebulaFrontTargets() > 0
    f.inside = inside.current ? skyKept.current : null
    const fading = rig.inside > 0
    keepChunkMask(maskKey.current, volume.axes, volume.centre)
    // Inside a chunk with blocks the sky's veil thins as the cloud does: the mask's reading at the camera.
    const eye = state.camera.matrixWorld.elements
    f.veil = chunkMaskAt(sharedChunkMask(), eye[12], eye[13], eye[14])
    drawNebulaBuffer(rig, state.gl, state.camera, state.clock.elapsedTime, meshes.current, composite, count, walkEyeMix.value, frontRef.current, state.scene.fog as Fog | null, f)
    // The page's sky under the canvas, painted once for each sky and faded by the compositor (nebulaSkyUnderlay).
    const el = state.gl.domElement
    if (under.current && under.current.canvas !== el) {
      unmountSkyUnderlay(under.current)
      under.current = null
    }
    if (!under.current) under.current = mountSkyUnderlay(el)
    const u = under.current
    if (u) {
      const on = !!f.inside && count > 0
      if (on && f.inside) paintSkyUnderlay(u, f.inside, fading)
      showSkyUnderlay(u, on, f.veil)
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
        const place = farLevelPlace(f.volume, volume, win)
        return (
          <group key={f.level} position={place.position} quaternion={place.quaternion}>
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
