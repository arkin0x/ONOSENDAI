/**
 * RoomOutline.tsx: a room you opened, as an outline (lib/roomOutline.ts;
 * owner, 2026-12-02).
 *
 * One breath when its door opens, and again on SHOW (the ROOM chip) or O;
 * in VIEW the room your avatar stands in shows faintly the whole time. Your
 * own rooms in BUILD are DoorRooms' and are left to it; any other room still
 * breathes there, so a visitor building who opens a door sees its room.
 *
 * Drawn as DoorRooms draws a room: the region's twelve edges in the red of a
 * lock, clipped to the view about the point that stands in it (the cursor,
 * else your avatar, else the door) when it is too big to draw whole, and each
 * face it was cut at a frame breathing outward (ClipWalls), so a big room
 * never reads as a small whole cube (arkinox, 2026-11-08). The frames come
 * and go with a breath; the faint VIEW line is still, with no frames.
 *
 * Crisp: its colour over what is behind and the alpha there written as the
 * tag (shardFaces.ts CRISP_LINE_BLEND), so the bloom never takes it, even
 * where it lies on a glowing lattice line of the same height (Rooms.tsx), and
 * a face under it keeps its tag (#1050). It fades right at the eye as the
 * world's lines do (nearFade.ts). The breath is the material's opacity,
 * written each frame: no re-render, and nothing drawn at all once it is over.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import { useFrame } from '@react-three/fiber'
import { BoxGeometry, EdgesGeometry, type LineBasicMaterial } from 'three'
import type { Position, ViewAxes } from '../lib/space'
import { BREATH_MS, BREATH_PEAK, breathAlpha, outlineAlpha, standsIn, type OpenRoom } from '../lib/roomOutline'
import { alignedOrigin, useCyberspace } from '../store/useCyberspace'
import { useBuilder } from '../store/useBuilder'
import { useRoomHere, useRoomOutline } from '../store/useRoomOutline'
import { ClipWalls } from './ClipWalls'
import { drawnRegion } from './DeployRegionBox'
import { ROOM_RED, ROOM_WALL_LABEL, ROOM_WALL_LOOK, ROOM_WALL_OPACITY } from './DoorRooms'
import { NEAR_FADE_LINES } from './nearFade'
import { CRISP_LINE_BLEND } from './shardFaces'
import { useDrawReach } from './buildZoom'

/** The widest a room is drawn, in cells, as DoorRooms draws one. */
const MAX_CELLS = 25
/** How far from the view's centre a room is still drawn, in cells (DoorRooms' REACH). */
const REACH = 400

/** One unit cube's edges for every outline, kept for the session. */
const EDGES = new EdgesGeometry(new BoxGeometry(1, 1, 1))

const now = (): number => performance.now()

/** The point a big room is clipped about: the first of these that stands in it. */
export function clipPoint(room: Pick<OpenRoom, 'at' | 'height'>, cursor: Position, head: Position): Position {
  if (standsIn(cursor, room.at, room.height)) return cursor
  if (standsIn(head, room.at, room.height)) return head
  return room.at
}

/** Whether DoorRooms already draws this room: one of your own, while the Builder is on. Rooms are keyed by their signer first (lib/doors roomKeyOf). */
export function drawnByBuilder(room: Pick<OpenRoom, 'key'>, me: string, building: boolean): boolean {
  return building && room.key.startsWith(`${me}:`)
}

export function RoomOutline({ axes }: { axes: ViewAxes }): JSX.Element | null {
  const building = useBuilder((s) => s.active)
  const me = useCyberspace((s) => s.identity.pubkey)
  const viewing = useCyberspace((s) => s.focus?.view === true && s.exploreIndex === null)
  const here = useRoomHere()
  const breath = useRoomOutline((s) => s.breath)
  // Over once its time is up: unmounted, so nothing is drawn or ticked.
  const [doneSeq, setDoneSeq] = useState(0)
  useEffect(() => {
    if (!breath) return
    const left = breath.startedAt + BREATH_MS - now()
    if (left <= 0) { setDoneSeq(breath.seq); return }
    const t = setTimeout(() => setDoneSeq(breath.seq), left + 16)
    return () => clearTimeout(t)
  }, [breath])
  const live = breath !== null && breath.seq !== doneSeq ? breath : null
  const breathing = live && !drawnByBuilder(live.room, me, building) ? live : null
  const faint = viewing && here && !drawnByBuilder(here, me, building) ? here : null
  if (!breathing && !faint) return null
  // One outline when the breath is the faint room's own: the breath rises from the faint line.
  const same = !!breathing && !!faint && breathing.room.key === faint.key
  return (
    <group>
      {faint && <Outline room={faint} axes={axes} faint startedAt={same ? breathing!.startedAt : null} />}
      {breathing && !same && <Outline room={breathing.room} axes={axes} faint={false} startedAt={breathing.startedAt} />}
    </group>
  )
}

/** One room's twelve edges, at the breath's opacity (or the faint line's), and its cut faces' frames. */
function Outline({ room, axes, faint, startedAt }: { room: OpenRoom; axes: ViewAxes; faint: boolean; startedAt: number | null }): JSX.Element | null {
  const anchor = useCyberspace((s) => s.anchor)
  const anchorPlane = useCyberspace((s) => s.anchorPlane)
  const scaleExp = useCyberspace((s) => s.scaleExp)
  const cursor = useCyberspace((s) => s.cursor)
  const head = useCyberspace((s) => s.position)
  const reach = useDrawReach((s) => Math.max(REACH, s.reach))
  const material = useRef<LineBasicMaterial>(null)
  // The frames' share of their own peak: the breath's opacity over its peak.
  const share = useRef(0)

  const box = useMemo(() => {
    if (room.plane !== anchorPlane) return null
    const region = drawnRegion(room.at, alignedOrigin(anchor, scaleExp), room.height, scaleExp, axes, MAX_CELLS, clipPoint(room, cursor, head))
    return region && Math.hypot(...region.centre) <= reach ? region : null
  }, [room, anchor, anchorPlane, scaleExp, axes, cursor, head, reach])

  // Held by value, so the frames' planes are not rebuilt on every cursor step that leaves the box where it was (DoorRooms Room).
  const shapeKey = box ? `${box.centre.join()}|${box.size.join()}|${box.faces.map((f) => `${f.slot}${f.sign}`).join()}` : ''
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const shape = useMemo(() => box, [shapeKey])

  const alphaAt = (t: number): number => outlineAlpha(startedAt === null ? null : t - startedAt, faint)
  useFrame(() => {
    const t = now()
    const a = alphaAt(t)
    // The frames breathe with a breath only: the faint VIEW line is still (owner, 2026-12-02).
    share.current = startedAt === null ? 0 : breathAlpha(t - startedAt) / BREATH_PEAK
    const m = material.current
    if (!m) return
    m.opacity = a
    m.visible = a > 0
  })

  if (!shape) return null
  return (
    <>
      <lineSegments geometry={EDGES} position={shape.centre} scale={shape.size} frustumCulled={false} renderOrder={9}>
        <lineBasicMaterial
          ref={material}
          color={ROOM_RED}
          toneMapped={false}
          transparent
          opacity={alphaAt(now())}
          depthTest={false}
          depthWrite={false}
          {...CRISP_LINE_BLEND}
          {...NEAR_FADE_LINES}
        />
      </lineSegments>
      {/* The room goes on past here (DoorRooms' frames): only where it was cut, and only while the outline shows. */}
      <ClipWalls centre={shape.centre} size={shape.size} faces={shape.faces} color={ROOM_RED} hideNear look={ROOM_WALL_LOOK} opacity={ROOM_WALL_OPACITY} label={ROOM_WALL_LABEL} bloom={false} share={share} />
    </>
  )
}
