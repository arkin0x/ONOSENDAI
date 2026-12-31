/**
 * LiveScene.tsx - live movement's place in the scene (store/liveState.ts).
 *
 * `LiveStep` runs before anything draws: everybody live is moved a frame on.
 * `LiveSelf` runs after the camera's rig, which is what places your own feet
 * (lib/walkEye.ts), and tells of them. `LiveCarried` draws what avatars drawn
 * live fly, each its own, and hold, all of them together; the bodies
 * themselves are OtherAvatar's, as ever.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import { useFrame } from '@react-three/fiber'
import { Quaternion, type Group, type Vector3 } from 'three'
import type { Drawn } from '../../lib/live/viewer'
import { worldNow } from '../../lib/worldClock'
import { drawnAvatars } from '../../lib/targets'
import { setLiveScene, stepLivePeople, stepLiveSelf, useLiveDrawn } from '../../store/liveState'
import { useCyberspace } from '../../store/useCyberspace'
import { cardOpen } from '../../hooks/useMouseLock'
import { BodyGuard, useBodyFrame } from './BodyGuard'
import { HeldThings, drawsItem, type PutInHand } from './HeldThing'
import { ShipBody } from './ShipBody'
import { LIVE_FEET, liveTurn, turnOfDrawn } from './livePlace'
import { forgetOwnBody, ownBody } from './ownBody'
import { PLAIN, bodyKind, shipBodyOf } from './shipBodies'
import '../../lib/ships/looks'
import { shipLook } from '../../lib/ships/flight'
import { prepareShip, useShipReady } from '../../lib/ships/ready'

setLiveScene({
  draws: drawsItem,
  turnOf: (pubkey) => { const d = drawnAvatars[pubkey]; return d ? turnOfDrawn(d.quaternion, useCyberspace.getState().axes()) : null },
  forget: forgetOwnBody,
  panelOpen: cardOpen,
})

/** Everybody live, one frame on, before their avatars read it. */
export function LiveStep(): null {
  useFrame(() => { stepLivePeople(performance.now()) }, -2)
  return null
}

/** You, told of once a frame. Mounted straight after the rig, so its place for your feet is this frame's. */
export function LiveSelf(): null {
  useFrame(() => {
    const now = performance.now()
    stepLiveSelf(ownBody(Math.round(worldNow() * 1_000), now), now)
  })
  return null
}

/** What everybody drawn live holds, and the ship they are in. */
export function LiveCarried(): JSX.Element | null {
  const drawn = useLiveDrawn((s) => s.drawn)
  const who = Object.keys(drawn)
  return who.length ? (
    <>
      {who.map((pk) => <BodyGuard key={pk} what="a ship"><Carried pubkey={pk} live={drawn[pk]} /></BodyGuard>)}
      <BodyGuard what="what people hold"><HeldThings each={eachHand} after={who.join()} /></BodyGuard>
    </>
  ) : null
}

/** How often a ship's model that could not be had is asked for again, ms. */
const MODEL_AGAIN_MS = 15_000

/** Whose hands are not looked at again: a fault in one takes nobody else's with it. */
const dropped = new WeakSet<Drawn>()
const turned = new Quaternion()
/** What is in every hand drawn live, where their avatar is drawn, and only while it is. */
function eachHand(put: PutInHand): void {
  const { drawn } = useLiveDrawn.getState()
  const axes = useCyberspace.getState().axes()
  for (const pk in drawn) {
    const live = drawn[pk], body = drawnAvatars[pk]
    if (!live.item || !body?.parent || live.size <= 0.5 || live.opacity <= 0.5 || dropped.has(live)) continue
    try { put(pk, live.item, live.itemSize * live.size, body.parent.position, liveTurn(live.turn, axes, 'path', turned)) } catch (e) {
      dropped.add(live)
      console.error('live movement: what somebody holds is not drawn', e)
    }
  }
}

function Carried({ pubkey, live }: { pubkey: string; live: Drawn }): JSX.Element {
  const group = useRef<Group>(null)
  // The ship they are in or were last in, by a kind there is a body for; none until they board one.
  const [kind, setKind] = useState<string | null>(null)
  const rides = kind !== null && !!shipBodyOf(kind).rides
  useBodyFrame(() => {
    if (live.ship) { const k = bodyKind(live.ship[0]); if (k !== kind) setKind(k) }
    const g = group.current
    // On foot there is nothing here to place.
    if (!g || kind === null) return
    // Where their avatar is drawn, and only while it is: hidden, muted, a target or not is its own to say.
    const body = drawnAvatars[pubkey]
    g.visible = !!body?.parent
    if (!g.visible) return
    // A ground vehicle on its wheels where their feet are; a ship where their body is.
    g.position.copy((rides ? (body.parent!.userData[LIVE_FEET] as Vector3 | undefined) : undefined) ?? body.parent!.position)
    // A ground vehicle (the Cyber Hornet) laid along the surface under it, its top their up, as your own is drawn.
    liveTurn(live.turn, useCyberspace.getState().axes(), rides ? 'upright' : 'path', g.quaternion, rides ? live.up : undefined)
  })
  const ship = useMemo(() => () => ({ ship: live.ship, size: live.shipSize, opacity: live.opacity }), [live])
  // A kind whose model comes in a chunk of its own (the Brawler, the Hornet) is fetched once somebody is seen in one, and
  // drawn once it has come; until then, or while it cannot be had, in the plain hull, asked for again now and then.
  const own = kind !== null && !!shipLook(kind).model
  const ready = useShipReady(own ? kind : null, 'lite')
  useEffect(() => {
    if (!own || ready) return
    prepareShip(kind!)
    const again = setInterval(() => prepareShip(kind!), MODEL_AGAIN_MS)
    return () => clearInterval(again)
  }, [own, ready, kind])
  const drawnAs = kind === null ? null : own && !ready ? PLAIN : kind
  return (
    <group ref={group} visible={false} name="live-ship" userData={{ kind: drawnAs }}>
      {drawnAs !== null && <ShipBody key={drawnAs} kind={drawnAs} read={ship} />}
    </group>
  )
}
