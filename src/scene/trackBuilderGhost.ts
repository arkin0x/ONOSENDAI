/**
 * trackBuilderGhost.ts - one laid piece drawn as the track builder's ghost (scene/TrackBuilderScene.tsx): its road, and
 * its glass where it has any (a tube, the Pane, the Drop), which the course draws apart from the road
 * (lib/track/mesh.ts glassGeometry) and so the ghost must too, or a glass piece shows nothing until it is laid.
 */

import { Mesh, type Group, type Material } from 'three'
import { glassGeometry, pieceGeometry } from '../lib/track/mesh'
import type { Placed } from '../lib/track/course'

/** The ghost's road and glass for `pl`, added to `group`: the glass drawn after the road, as the course's is. */
export function ghostPiece(group: Group, pl: Placed, mat: Material, glassMat: Material): void {
  const level = pl.L > 1100 ? 'mid' : 'near'
  const road = new Mesh(pieceGeometry(pl, level), mat)
  road.matrixAutoUpdate = false; road.renderOrder = 4; road.raycast = () => undefined
  group.add(road)
  const g = glassGeometry(pl, level)
  if (!g) return
  const sheet = new Mesh(g, glassMat)
  sheet.name = 'ghost-glass'
  sheet.matrixAutoUpdate = false; sheet.renderOrder = 5; sheet.raycast = () => undefined
  group.add(sheet)
}
