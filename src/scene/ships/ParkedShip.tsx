/**
 * ParkedShip.tsx - a ship left standing on its WORK PAD (store/workPadStore.ts; owner, 2026-12-29: "the ship stays
 * exactly where it is"), while you are out of its seat: its own whole hull, engines dark, level, pointing where it
 * pointed, its pilot's eye over the middle of its gibson as when you sat in it. Drawn in the TERRAIN field's frame
 * (TerrainLayer fieldMatrix), whose axes are cyberspace's, so it stays put as you walk. In its seat again, the ship is
 * the one drawn in your avatar's place (scene/ships/ShipOutside.tsx), never both.
 *
 * Its hull is its own, made once a kind: the one in your avatar's place can be in the scene only once.
 */

import { useEffect, useMemo, useRef } from 'react'
import { clearShipGlow, writeShipGlow } from '../../lib/ships/shipGlow'
import { useFrame } from '@react-three/fiber'
import { Group, Matrix4, Vector3, type Object3D } from 'three'
import { shipOutside } from '../../lib/ships/outside'
import { prepareShip, useShipReady } from '../../lib/ships/ready'
import { PAD_RAISE, padAxes, parkedEye } from '../../lib/ships/workPad'
import { offsetOf, terrainSession } from '../../store/useTerrain'
import { useCyberspace } from '../../store/useCyberspace'
import { useShip } from '../../store/useShip'
import { useWorkPad } from '../../store/workPadStore'
import { MAX_SCALE, drawnScale, fieldMatrix } from '../TerrainLayer'
import type { ViewAxes, Position } from '../../lib/space'

const hulls = new Map<string, Object3D | null>()
/** The parked hull of a kind, made once, once its whole hull is ready. */
function parkedHull(id: string): Object3D | null {
  let h = hulls.get(id)
  if (h === undefined) hulls.set(id, h = shipOutside(id)?.build(false).object ?? null)
  return h
}

const field = new Matrix4(), place = new Matrix4()
const ex = new Vector3(), ey = new Vector3(), ez = new Vector3(), at = new Vector3()

export function ParkedShip({ axes }: { axes: ViewAxes }): JSX.Element | null {
  const placed = useWorkPad((s) => s.placed)
  const seatedHere = useShip((s) => !!s.seated && s.seated.id === placed?.kind)
  const id = placed && !seatedHere ? placed.kind : null
  useEffect(() => { if (id) prepareShip(id) }, [id])
  const ready = useShipReady(id, 'outside')
  const hull = useMemo(() => (id && ready ? parkedHull(id) : null), [id, ready])
  const look = id ? shipOutside(id) : null
  const group = useRef<Group>(null)
  // Its own scale's group: where its lights glow from (lib/ships/shipGlow.ts), as the seat's do.
  const hullAt = useRef<Group>(null)
  useEffect(() => () => clearShipGlow('parked'), [])

  useFrame(() => {
    const g = group.current
    const p = useWorkPad.getState().placed
    const s = terrainSession
    if (!g) { clearShipGlow('parked'); return }
    const zoom = drawnScale()
    const on = !!p && !!s && s.plane === p.plane && s.plane === useCyberspace.getState().plane && zoom <= MAX_SCALE
    g.visible = on
    if (!on || !p || !s) { clearShipGlow('parked'); return }
    const cell = offsetOf(s, p.at as Position)
    const { a, up } = padAxes(p.down)
    // The feet on the glass in the middle of its gibson, the eye over them.
    at.set(cell[0] + 0.5, cell[1] + 0.5, cell[2] + 0.5)
    at.setComponent(a, cell[a] + (up > 0 ? 0 : 1) + up * (PAD_RAISE + parkedEye.eye))
    // Level, nose along its heading (the hull's nose is its -z, its engine at +z, its top +y), right-handed.
    ey.set(0, 0, 0).setComponent(a, up)
    ez.set(-p.fwd[0], -p.fwd[1], -p.fwd[2])
    ex.crossVectors(ey, ez)
    if (ex.lengthSq() < 1e-6) return
    ex.normalize()
    ez.crossVectors(ex, ey)
    place.makeBasis(ex, ey, ez).setPosition(at)
    fieldMatrix(s, axes, zoom, field)
    g.matrix.multiplyMatrices(field, place)
    g.matrixWorldNeedsUpdate = true
    // Standing on its pad, its lights still glow onto the blocks round it (owner, 2026-12-29, round 10).
    const h = hullAt.current
    if (h && look && look.glowLights.length) { h.updateWorldMatrix(true, false); writeShipGlow('parked', look.glowLights, h.matrixWorld, look.scale) }
    else clearShipGlow('parked')
  })

  if (!hull || !look) return null
  return (
    <group ref={group} matrixAutoUpdate={false} visible={false} name="parked-ship">
      <group ref={hullAt} scale={look.scale}>
        <primitive key={hull.uuid} object={hull} />
      </group>
    </group>
  )
}
