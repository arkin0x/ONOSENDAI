/**
 * EarthHorizon.tsx: Earth hides its far side from outside, at every zoom from 2^40 up (arkinox, 2026-12-18: "I can
 * still see through the earth and the blocks on the far side").
 *
 * One solid that paints no colour, only depth: the WGS84 ellipsoid sunk a little under the ground
 * (earthSurface.ts HORIZON_SINK), front faces only, drawn first. Whatever its line of sight from the camera passes
 * through the planet fails the depth test against it, whatever it is: the far side's hyperjump dots and blocks, its
 * coastlines and graticule, the sphere of interest's far arc, shards, avatars and labels. Nothing on the near side or
 * above the ground is touched: the surface is convex, so the line of sight to anything on it that faces the camera
 * never enters it, still less the solid under it.
 *
 * It is drawn only while the camera is outside the planet, from 2^40 up (earthSurface.ts horizonOn), checked every
 * frame from the camera's place with no allocation. Inside the planet, and at street and room scale, it is not drawn,
 * so neither of #234's black outs comes back (the whole view gone black from under the ground, a black floor cutting
 * off what stands just under it). Earth's other solids are left as they were: the globe body's back faces from 2^50
 * (Earth.tsx), which still give the view from inside the planet its far wall and take the globe's taps, and the ground
 * patch under the graticule from 2^40 to 2^49 (EarthPatch.tsx). From outside this one stands in front of both, so
 * they never fight it for a pixel; neither paints a colour either.
 *
 * It takes no tap: a tap on the planet is the globe body's (Earth.tsx), as before.
 */

import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { FrontSide, SphereGeometry, Vector3, type Mesh } from 'three'
import { GRID_RADIUS, type ViewAxes } from '../lib/space'
import { EARTH_HORIZON_MIN_SCALE, horizonOn, horizonRadii } from '../lib/earthSurface'
import { useCyberspace } from '../store/useCyberspace'
import { earthInRender } from './Earth'
import { useDrawReach } from './buildZoom'

/** Drawn before anything it hides, as the ground patch is (EarthPatch renderOrder -2). */
const HORIZON_ORDER = -2

/**
 * The unit sphere it is scaled from, shared. 64 by 32: a facet's middle sags at most a quarter of a percent of the
 * radius under its corners, inside the 0.3% sink, so the solid stays under the ground everywhere; 4,000 triangles,
 * half of them facing the camera, drawn once a frame with no colour.
 */
const unitSphere = new SphereGeometry(1, 64, 32)

function noRaycast(): void {}

export function EarthHorizon({ axes }: { axes: ViewAxes }): JSX.Element | null {
  const anchor = useCyberspace((s) => s.anchor)
  const scaleExp = useCyberspace((s) => s.scaleExp)
  const plane = useCyberspace((s) => s.anchorPlane)
  // The reach every culled layer shares (buildZoom.ts), never less than the least, as Earth.tsx reads it.
  const drawReach = useDrawReach((s) => Math.max(GRID_RADIUS * 8, s.reach))

  const solid = useMemo(() => {
    if (scaleExp < EARTH_HORIZON_MIN_SCALE) return null
    // Ideaspace has no planet (§9.1).
    const at = earthInRender(anchor, scaleExp, plane, axes)
    if (!at) return null
    // Smaller than a cell, as Earth.tsx stops drawing the globe; or nowhere near anything drawn.
    if (at.radius * 2 < 1) return null
    if (Math.hypot(...at.centre) > drawReach + at.radius) return null
    const r = horizonRadii(scaleExp)
    // The poles are on Y_cs (§9.4): whichever screen axis shows it takes the polar semi-axis.
    const scale = [axes.right, axes.up, axes.out].map((a) => (a.axis === 'y' ? r.polar : r.equatorial)) as [number, number, number]
    return { centre: at.centre, scale }
  }, [anchor, scaleExp, plane, axes, drawReach])

  const mesh = useRef<Mesh>(null)
  const eye = useMemo(() => new Vector3(), [])
  useFrame(({ camera }) => {
    const m = mesh.current
    if (!m) return
    // The camera in the solid's own frame, where the solid is the unit sphere. Its matrices brought up to date first:
    // on the frame it mounts they are not set yet, and a camera inside the planet would read as outside.
    m.updateWorldMatrix(true, false)
    m.worldToLocal(eye.copy(camera.position))
    m.visible = horizonOn(scaleExp, eye.lengthSq())
  })

  if (!solid) return null
  return (
    <mesh
      ref={mesh}
      name="earth-horizon"
      geometry={unitSphere}
      position={solid.centre}
      scale={solid.scale}
      renderOrder={HORIZON_ORDER}
      raycast={noRaycast}
      visible={false}
    >
      <meshBasicMaterial colorWrite={false} side={FrontSide} />
    </mesh>
  )
}
