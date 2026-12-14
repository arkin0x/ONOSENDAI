/**
 * Earth.tsx — the planet, at the size the protocol actually puts it.
 *
 * Dataspace (plane 0) maps WGS84 onto the axes, and §9.7 fixes both the scale
 * and the placement exactly:
 *
 *   units_per_km = 1000 * 2^33      (from Cantor height 34 = 2 meters)
 *   u = km * units_per_km + 2^84
 *
 * So the planet's centre is the half-axis point on all three axes, and its
 * radius is 6371 km expressed in those units: 54,726,473,285,632,000 gibsons,
 * or 2^55.6. Nothing here is a chosen number. v1 drew a globe too but at an
 * invented scale, which quietly made every distance around it a lie.
 *
 * The consequence is worth stating, because it is the honest shape of dataspace
 * rather than a limitation of this component. The planet is 2^56.6 gibsons
 * across inside an axis 2^85 long, so it occupies about a 250-billionth of each
 * axis. A pubkey-derived spawn lands uniformly in that range and is therefore
 * some 10^8 Earth radii away from it. You do not stumble across Earth. You go
 * there, and until you do this draws nothing.
 */

import { useTv } from '../store/useTv'
import { useCallback, useEffect, useLayoutEffect, useMemo } from 'react'
import { markSceneTapHandled } from '../hooks/useCanvasTap'
import { BackSide, BufferGeometry, Float32BufferAttribute } from 'three'
import { BG, COAST, EARTH, MERIDIAN } from '../lib/palette'
import { GRID_RADIUS, cellDelta, stepFor, type Position, type ViewAxes } from '../lib/space'
import { EARTH_RADIUS_KM, formatLatLonDeg, originCsMetres, surfaceHit, surfaceVertex } from '../lib/earthSurface'
import { alignedOrigin, useCyberspace } from '../store/useCyberspace'
import { viewHyperspace } from '../store/useHyperspace'
import { useCoastline } from '../hooks/useCoastline'
import { WorldLabel } from './WorldLabel'
import { useDrawReach } from './buildZoom'
import { EARTH_BODY_SHARE, rayEntersEarth, wgs84Semi, type EarthBody } from '../lib/earthBody'

/** §9.7: 1 km = 1000 * 2^33 gibsons. */
const GIBSONS_PER_KM = 1000n * (1n << 33n)

/**
 * Mean radius, not the WGS84 semi-major axis.
 *
 * The mapping itself is a proper ellipsoid conversion, but the ellipsoid is
 * flattened by about a third of a percent, which is a quarter of a pixel on a
 * globe drawn twenty cells wide. A sphere at the mean radius is the honest
 * summary at any zoom this is visible at.
 */
const RADIUS_KM = 6371n
const RADIUS_GIBSONS = RADIUS_KM * GIBSONS_PER_KM

/** §9.7: the mapping is centred on the half-axis point. */
const CENTRE = 1n << 84n

interface Props {
  axes: ViewAxes
}

/** Fixed-point bigint division, so the ratio survives past 2^53. */
function inCells(value: bigint, step: bigint): number {
  return Number((value * 10_000n) / step) / 10_000
}

/** Earth in render space: its centre, mean radius and WGS84 semi-axes along the render axes, in cells (lib/earthBody.ts). */
export type EarthInRender = { centre: [number, number, number]; radius: number; semi: [number, number, number] }

/** Earth's globe in render space for a view (its centre, radius and semi-axes in cells, as Earth draws it); null off plane 0. */
export function earthInRender(position: Position, scaleExp: number, plane: number, axes: ViewAxes): EarthInRender | null {
  // Ideaspace has no physical mapping at all (§9.1), so there is no planet in it.
  if (plane !== 0) return null
  const radius = inCells(RADIUS_GIBSONS, stepFor(scaleExp))
  const origin = alignedOrigin(position, scaleExp)
  // Minus one half: the continuous family's cell-cube convention, the same
  // shift pointCentre applies, so the globe and its landfall shell stay
  // glued to each other AND to the cell-drawn world around them.
  const centre = [axes.right, axes.up, axes.out].map(
    (a) => (cellDelta(CENTRE, origin[a.axis], scaleExp) - 0.5) * a.dir,
  ) as [number, number, number]
  return { centre, radius, semi: wgs84Semi(radius, axes) }
}

/**
 * The globe as Earth draws it, or null where it draws none: off plane 0, too big to read as a sphere or smaller than
 * the unit you move in (the sector cage's cutoff), or off in the dark past `drawReach` (the reach every culled layer
 * shares, buildZoom.ts). What a tap on the globe is asked against (scene/ViewTapLayer.tsx earthUnderTap).
 */
export function drawnGlobe(position: Position, scaleExp: number, plane: number, axes: ViewAxes, drawReach: number): EarthInRender | null {
  const at = earthInRender(position, scaleExp, plane, axes)
  if (!at) return null
  const { centre, radius } = at
  if (radius * 2 > GRID_RADIUS * 8 || radius * 2 < 1) return null
  if (Math.hypot(...centre) > drawReach + radius) return null
  return at
}

/** The reach Earth culls by (buildZoom.ts), never less than the least: the fog is black inside it. */
export function earthDrawReach(): number {
  return Math.max(GRID_RADIUS * 8, useDrawReach.getState().reach)
}

// The body's size as a share of the WGS84 ground, the share the horizon test hides by too (lib/earthBody.ts).
export { EARTH_BODY_SHARE }
/** The body takes no ray: the shell behind it does (see Earth). */
const noRaycast = (): void => {}

/** The body draws before every other solid (renderOrder), so its depth is in before they are tested against it. */
export const EARTH_BODY_ORDER = -3

/**
 * The globe Earth draws now (drawnGlobe, as its own render computed it), or null while it draws none: what a tap in
 * VIEW asks whether the finger is on the planet (scene/ViewTapLayer.tsx earthUnder, earthUnderTap), so the tap is
 * tested against exactly the globe on screen, and a finger held down asks every frame without working it out again.
 */
export const drawnEarth: { current: EarthInRender | null } = { current: null }

/**
 * Where the ray (render space) first meets the WGS84 ground of `globe`, as a place on Earth: its position in
 * cyberspace, its latitude and longitude, and the label "EARTH · lat lon". Null when the ray misses the planet.
 */
export function earthPlaceOnRay(
  ray: { origin: { x: number; y: number; z: number }; direction: { x: number; y: number; z: number } },
  globe: EarthBody, scaleExp: number, axes: ViewAxes,
): { position: Position; lat: number; lon: number; label: string } | null {
  const { origin: o, direction: d } = ray
  const t = rayEntersEarth(globe, o.x, o.y, o.z, d.x, d.y, d.z)
  if (t === null) return null
  const [cx, cy, cz] = globe.centre
  const hit = surfaceHit([o.x + d.x * t - cx, o.y + d.y * t - cy, o.z + d.z * t - cz], scaleExp, axes)
  return { position: hit.position, lat: hit.lat, lon: hit.lon, label: `EARTH · ${formatLatLonDeg(hit.lat, hit.lon)}` }
}

/**
 * A tap on the globe: VIEW there, the cursor on the point tapped, named by its latitude and longitude. No pin: the
 * cross marker is off (arkinox, 2026-11-11); the star marks a place. False when the ray misses the planet.
 */
export function pickEarthPlace(
  ray: { origin: { x: number; y: number; z: number }; direction: { x: number; y: number; z: number } },
  globe: EarthBody, scaleExp: number, axes: ViewAxes,
): boolean {
  const place = earthPlaceOnRay(ray, globe, scaleExp, axes)
  if (!place) return false
  viewHyperspace(place.position, 0, place.label, undefined, null)
  return true
}

export function Earth({ axes }: Props): JSX.Element | null {
  const position = useCyberspace((s) => s.anchor)
  const scaleExp = useCyberspace((s) => s.scaleExp)
  const plane = useCyberspace((s) => s.anchorPlane)
  // The coarsest shoreline tier, whole: 5k points, 41 KB, fetched once.
  const coast = useCoastline(plane === 0 ? '110m' : null)
  // The reach every culled layer shares (buildZoom.ts), never less than the least: the fog is black inside it.
  const drawReach = useDrawReach((s) => Math.max(GRID_RADIUS * 8, s.reach))

  // Too big to read as a sphere, smaller than the unit you move in (the sector cage's cutoff, for the same reason), or
  // off in the dark somewhere: building a sphere nobody can see is wasted work, and at a random spawn that is the
  // overwhelmingly common case (drawnGlobe).
  const globe = useMemo(() => drawnGlobe(position, scaleExp, plane, axes, drawReach), [position, scaleExp, plane, axes, drawReach])

  // The graticule, replacing the old view-relative wireframe: a sphere
  // mesh's poles follow the camera's up axis, so its "meridians" were
  // decoration that reoriented with the view. These rings are geographic,
  // poles where §9.4 puts them, so the lines MEAN latitude and longitude
  // and the equator and prime meridian can be named. Vertices are float64
  // meter deltas from the render origin on the true ellipsoid
  // (earthSurface.ts), absolute in render space, so they live outside the
  // centred group below.
  const graticule = useMemo(() => {
    if (!globe) return null
    const originM = originCsMetres(alignedOrigin(position, scaleExp))
    const at = (lat: number, lon: number, altM = 0): [number, number, number] =>
      surfaceVertex(lat, lon, altM, originM, scaleExp, axes)
    const blue: number[] = []
    const green: number[] = []
    const ring = (
      out: number[], fix: 'lat' | 'lon', v: number, from: number, to: number, n: number,
    ): void => {
      let prev: [number, number, number] | null = null
      for (let i = 0; i <= n; i++) {
        const t = from + ((to - from) * i) / n
        const p = fix === 'lat' ? at(v, t) : at(t, v)
        if (prev) out.push(...prev, ...p)
        prev = p
      }
    }
    for (let lat = -75; lat <= 75; lat += 15) ring(lat === 0 ? green : blue, 'lat', lat, -180, 180, 96)
    for (let lon = -165; lon <= 180; lon += 15) if (lon !== 0) ring(blue, 'lon', lon, -90, 90, 24)
    // The prime meridian proper: the Greenwich half, pole to pole at lon 0.
    ring(green, 'lon', 0, -90, 90, 24)
    // The continents, whole: brighter than the rulings, because the
    // graticule is reference and the coast is content. 3D chords, so lines
    // crossing the antimeridian need no seam handling.
    const coastArr: number[] = []
    if (coast) {
      for (const line of coast.lines) {
        const n = line.pts.length / 2
        let prev: [number, number, number] | null = null
        for (let i = 0; i < n; i++) {
          const pnt = at(line.pts[i * 2], line.pts[i * 2 + 1])
          if (prev) coastArr.push(...prev, ...pnt)
          prev = pnt
        }
      }
    }
    const lift = EARTH_RADIUS_KM * 1000 * 0.06
    const make = (v: number[]): BufferGeometry => {
      const g = new BufferGeometry()
      g.setAttribute('position', new Float32BufferAttribute(v, 3))
      return g
    }
    return {
      blue: make(blue),
      green: make(green),
      coast: coastArr.length > 0 ? make(coastArr) : null,
      equatorAt: at(0, 90, lift),
      meridianAt: at(50, 0, lift),
    }
  }, [globe, position, scaleExp, axes, coast])

  // Its labels hide behind it, as its lines do by its depth (WorldLabel occluder).
  const behind = useCallback(() => globe, [globe])

  // The globe on screen, for a tap to be asked against (drawnEarth).
  const shown = globe && graticule ? globe : null
  useLayoutEffect(() => {
    drawnEarth.current = shown
    return () => { if (drawnEarth.current === shown) drawnEarth.current = null }
  }, [shown])

  useEffect(() => () => {
    if (!graticule) return
    graticule.blue.dispose()
    graticule.green.dispose()
    graticule.coast?.dispose()
  }, [graticule])

  if (!globe || !graticule) return null

  return (
    <>
      <group position={globe.centre}>
        {/* The planet's body: the solid the depth buffer needs, painted the
            page's own background (BG, no fog, no tone mapping), so it looks
            like the empty space it always did and the lines, the coast and the
            landfalls on the near side are what show of it, as before. Painted,
            not depth alone: anything drawn behind the scene with no depth test
            (a nebula's cloud, composited first) is covered by it too.
            Opaque (owner, 2026-12-13: "I dont know why I can see inside of
            the earth. it should be opaque"; "i shouldnt be able to see blocks
            that are occluded by the wgs84"): its FRONT faces, the WGS84
            ellipsoid itself, flattened at the poles, so nothing inside the
            planet or behind it shows through: not the far side's lines, dots
            and blocks, not the hX boxes' edges or a cursor at the core. It
            used to be its back faces only, so the camera saw into the globe
            and only the far inner wall hid anything. Drawn first
            (renderOrder), before every other solid, so its depth is in before
            they are tested against it; a hair under the ground
            (EARTH_BODY_SHARE) so the lines and dots on the near side are never
            z-fought away. No raycast: the tap is the shell's, below. */}
        <mesh
          renderOrder={EARTH_BODY_ORDER}
          scale={[globe.semi[0] * EARTH_BODY_SHARE, globe.semi[1] * EARTH_BODY_SHARE, globe.semi[2] * EARTH_BODY_SHARE]}
          raycast={noRaycast}
        >
          <sphereGeometry args={[1, 48, 24]} />
          <meshBasicMaterial color={BG} fog={false} toneMapped={false} />
        </mesh>
        {/* The planet's tap: its back faces, drawn as nothing (no colour, no
            depth), so the raycaster meets the planet where the ray LEAVES it,
            after every block, dot and mark on the near side, which keep the
            tap they always had (a finger's reach round a dot near the limb
            reaches past where the ray enters the ground). A click picks the
            POINT clicked, where the ray first meets the WGS84 ground
            (earthPlaceOnRay), not the planet: the sphere of interest
            (interest.ts) is centred there once you zoom in, and the EARTH
            button is what still means the centre. */}
        <mesh
          scale={[globe.semi[0], globe.semi[1], globe.semi[2]]}
          onClick={(e) => {
            // Cyberspace TV is watching only: the globe takes no click.
            if (e.delta > 8 || useTv.getState().on) return
            e.stopPropagation()
            markSceneTapHandled()
            pickEarthPlace(e.ray, globe, scaleExp, axes)
          }}
        >
          <sphereGeometry args={[1, 32, 16]} />
          <meshBasicMaterial colorWrite={false} depthWrite={false} side={BackSide} />
        </mesh>
        {/* The planet's name, over its north pole: never hidden by the horizon (from most sides the pole stands just
            behind the limb, and the name is the planet's, not a place's on it), nor cut by the body (no depth test). */}
        <WorldLabel
          text={`EARTH\nr 6371 km`}
          color={EARTH}
          at={[0, globe.radius, 0]}
          align="center"
          offset={[0, 0.8, 0]}
          px={11}
          opacity={0.9}
          depthTest={false}
        />
      </group>
      <lineSegments geometry={graticule.blue} frustumCulled={false}>
        <lineBasicMaterial color={EARTH} transparent opacity={0.32} toneMapped={false} />
      </lineSegments>
      {graticule.coast && (
        <lineSegments geometry={graticule.coast} frustumCulled={false}>
          <lineBasicMaterial color={COAST} transparent opacity={0.75} toneMapped={false} />
        </lineSegments>
      )}
      <lineSegments geometry={graticule.green} frustumCulled={false}>
        <lineBasicMaterial color={MERIDIAN} transparent opacity={0.75} toneMapped={false} />
      </lineSegments>
      <WorldLabel text="EQUATOR" color={MERIDIAN} at={graticule.equatorAt} px={10} opacity={0.85} align="center" occluder={behind} />
      <WorldLabel text="PRIME MERIDIAN" color={MERIDIAN} at={graticule.meridianAt} px={10} opacity={0.85} align="center" occluder={behind} />
    </>
  )
}
