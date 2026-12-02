/**
 * RoomOutline.tsx: a room you opened, as an outline (lib/roomOutline.ts;
 * owner, 2026-12-02).
 *
 * One breath when its door opens, and again on SHOW (the ROOM chip) or O;
 * in VIEW the room your avatar stands in shows faintly the whole time. The
 * owner's own rooms in BUILD are DoorRooms' and are left as they are; while
 * the Builder is on this draws nothing, so the two never stack.
 *
 * Drawn as DoorRooms draws a room: the region's twelve edges in the red of a
 * lock, clipped to the view about the point that stands in it (the cursor,
 * else your avatar, else the door) when it is too big to draw whole. Crisp:
 * the line blends as the build grids do (shardFaces.ts NO_BLOOM_BLEND), its
 * colour over what is behind and no alpha of its own, so the bloom never
 * takes it and a face under it keeps its tag (#1050). It fades right at the
 * eye as the world's lines do (nearFade.ts). The breath is the material's
 * opacity, written each frame: no re-render, and nothing drawn at all once
 * it is over.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import { useFrame } from '@react-three/fiber'
import { BoxGeometry, EdgesGeometry, type LineBasicMaterial } from 'three'
import type { Position, ViewAxes } from '../lib/space'
import { BREATH_MS, outlineAlpha, standsIn, type OpenRoom } from '../lib/roomOutline'
import { alignedOrigin, useCyberspace } from '../store/useCyberspace'
import { useBuilder } from '../store/useBuilder'
import { useRoomHere, useRoomOutline } from '../store/useRoomOutline'
import { drawnRegion } from './DeployRegionBox'
import { ROOM_RED } from './DoorRooms'
import { NEAR_FADE_LINES } from './nearFade'
import { NO_BLOOM_BLEND } from './shardFaces'
import { useDrawReach } from './buildZoom'

/** The widest a room is drawn, in cells, as DoorRooms draws one. */
const MAX_CELLS = 25
/** How far from the view's centre a room is still drawn, in cells (DoorRooms' REACH). */
const REACH = 400

const now = (): number => performance.now()

/** The point a big room is clipped about: the first of these that stands in it. */
export function clipPoint(room: Pick<OpenRoom, 'at' | 'height'>, cursor: Position, head: Position): Position {
  if (standsIn(cursor, room.at, room.height)) return cursor
  if (standsIn(head, room.at, room.height)) return head
  return room.at
}

export function RoomOutline({ axes }: { axes: ViewAxes }): JSX.Element | null {
  const building = useBuilder((s) => s.active)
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
  const breathing = breath !== null && breath.seq !== doneSeq ? breath : null

  if (building) return null
  const faint = viewing ? here : null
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

/** One room's twelve edges, at the breath's opacity (or the faint line's). */
function Outline({ room, axes, faint, startedAt }: { room: OpenRoom; axes: ViewAxes; faint: boolean; startedAt: number | null }): JSX.Element | null {
  const anchor = useCyberspace((s) => s.anchor)
  const anchorPlane = useCyberspace((s) => s.anchorPlane)
  const scaleExp = useCyberspace((s) => s.scaleExp)
  const cursor = useCyberspace((s) => s.cursor)
  const head = useCyberspace((s) => s.position)
  const reach = useDrawReach((s) => Math.max(REACH, s.reach))
  const geometry = useMemo(() => new EdgesGeometry(new BoxGeometry(1, 1, 1)), [])
  useEffect(() => () => geometry.dispose(), [geometry])
  const material = useRef<LineBasicMaterial>(null)

  const box = useMemo(() => {
    if (room.plane !== anchorPlane) return null
    const region = drawnRegion(room.at, alignedOrigin(anchor, scaleExp), room.height, scaleExp, axes, MAX_CELLS, clipPoint(room, cursor, head))
    return region && Math.hypot(...region.centre) <= reach ? region : null
  }, [room, anchor, anchorPlane, scaleExp, axes, cursor, head, reach])

  const alphaAt = (t: number): number => outlineAlpha(startedAt === null ? null : t - startedAt, faint)
  useFrame(() => {
    const m = material.current
    if (!m) return
    if (import.meta.env.DEV) (window as unknown as { __roomLine?: unknown }).__roomLine = m
    m.opacity = alphaAt(now())
    m.visible = m.opacity > 0
  })

  if (!box) return null
  return (
    <lineSegments geometry={geometry} position={box.centre} scale={box.size} frustumCulled={false} renderOrder={9}>
      <lineBasicMaterial
        ref={material}
        color={ROOM_RED}
        toneMapped={false}
        transparent
        opacity={alphaAt(now())}
        depthTest={false}
        depthWrite={false}
        {...NO_BLOOM_BLEND}
        {...NEAR_FADE_LINES}
      />
    </lineSegments>
  )
}
