/**
 * Travel.tsx — drives the avatar's catch-up after a move.
 *
 * Watches the anchor. At your own head that advances only when a proof lands
 * (`applyProofMessage` sets it, and nothing else does), so this fires at
 * exactly the right moment on its own: nothing moves while the work is being
 * done, and the journey begins the instant it is paid for. That ordering is
 * the point. Sliding during the computation would imply the move was already
 * happening, when in fact the whole premise of the protocol is that it has to
 * be earned first. While spectating, the anchor advances when THEIR proof
 * lands on the relay, and the same catch-up shows their hop.
 *
 * Scrubbing history and changing whose chain is shown are not moves, and snap.
 *
 * In VIEW the anchor is the view's, and stays where it is when your proof
 * lands: there the glide follows your position instead, from where you stood
 * to where you landed, so HOP HERE glides as a hop from your head does.
 *
 * The glide itself is lib/avatarLerp.ts AvatarLerp, the one every avatar
 * uses, over AVATAR_LERP_MS whatever the distance (arkinox, 2026-10-12). It
 * used to scale with distance here (220 ms plus 45 ms per cell, capped at
 * 900 ms); one constant for every avatar replaced that.
 *
 * A glide is never spent unseen: a late frame covers at most a sixth of it
 * (AvatarLerp catchUp, MAX_GLIDE_STEP_MS), and what can wait for the arrival
 * (discovery, the tutorial's next camera shot) waits for it (lib/hopStage.ts).
 *
 * The move is registered in a layout effect, before the browser can paint:
 * a passive effect could let one frame draw the avatar at its new place with
 * no offset yet, a flash at the destination before the glide began.
 */

import { useLayoutEffect, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { AvatarLerp, type Vec3 } from '../lib/avatarLerp'
import { anchorCentre, placeCentre, type Position, type ViewAxes } from '../lib/space'
import { travelOffset } from '../lib/travel'
import { glideDone, glideStart } from '../lib/hopStage'
import { alignedOrigin, useCyberspace } from '../store/useCyberspace'
import { ownDrivenView } from './avatarInView'

interface Props {
  axes: ViewAxes
}

export function Travel({ axes }: Props): null {
  const anchor = useCyberspace((s) => s.anchor)
  const scaleExp = useCyberspace((s) => s.scaleExp)
  // A new chain (respawn), a new avatar (spectate), or a new fixed point
  // (looking at a shard) is a cut, not a journey.
  const focusKey = useCyberspace((s) => `${s.focusPubkey()}:${s.genesisId}:${s.focus ? s.focus.position.x.toString() : ''}`)
  const exploring = useCyberspace((s) => s.exploreIndex !== null)
  // Where you stood when you left WALK, while that walk still lands (store standing; useWalk THE DRAIN).
  const standing = useCyberspace((s) => s.standing ?? null)

  const previous = useRef<Position>(anchor)
  const previousKey = useRef(focusKey)
  // Read with the anchor it is drawn against, in the same render (the anchor effect below).
  const drivenView = useCyberspace((s) => s.focus?.drive === true)
  // Catching up: a late frame holds the glide back rather than skipping it.
  const lerp = useRef(new AvatarLerp({ catchUp: true }))
  const out = useRef<Vec3>([0, 0, 0])

  useLayoutEffect(() => {
    const old = previous.current
    previous.current = anchor
    // The key is taken whether or not the anchor moved. A newcomer's first
    // COMMIT signs the spawn where they stand (a new genesis, the anchor
    // unmoved) and then the hop: left behind here, the stale key made that
    // hop read as a new chain, a cut, and the first hop of every new player
    // was drawn with no glide at all (measured 2026-11-12, scripts/hop-probe.mjs).
    const keyChanged = previousKey.current !== focusKey
    previousKey.current = focusKey
    if (old.x === anchor.x && old.y === anchor.y && old.z === anchor.z) return
    // Left WALK with its last moves still landing (store standing; useWalk THE DRAIN): you are drawn where you
    // stood, as the walk drew you, and the anchor held there is no journey. Nor is anything while it lands.
    if (standing !== null) {
      lerp.current.clear()
      travelOffset.set(0, 0, 0)
      glideDone()
      return
    }
    // Under a driven view (VIEW, BUILD) the anchor is the view riding its cursor, not you: you stand at your true head
    // in it (Avatar.tsx `placed`), so its move is no journey of yours. A glide of yours under way keeps going: it is
    // measured between two places in render cells, which the anchor's move leaves as they are.
    if (!keyChanged && drivenView) return

    if (keyChanged || exploring) {
      lerp.current.clear()
      travelOffset.set(0, 0, 0)
      glideDone()
      return
    }

    // Where the avatar was, expressed against the origin it now uses, as an
    // offset from where it now stands. Below the continuous range it stands
    // on the origin and the subtraction is of zero; in it the avatar stands
    // at its sub-cell position (anchorCentre), and travelOffset has to be
    // measured from there for the hop to end where the avatar is drawn.
    const [x, y, z] = placeCentre(old, alignedOrigin(anchor, scaleExp), scaleExp, axes)
    const [sx, sy, sz] = anchorCentre(anchor, scaleExp, axes)
    // A hop far enough to leave the drawn world snaps (AVATAR_SNAP_CELLS);
    // one that lands mid-glide continues from where the avatar is drawn.
    // It may be held a moment where it was, while the camera frames the hop
    // (lib/hopStage.ts holdGlide, the tutorial's first hop).
    const now = performance.now()
    lerp.current.move([x - sx, y - sy, z - sz], now, glideStart(now))
    travelOffset.set(...lerp.current.offset(now, out.current))
    // A snap is an arrival too: what waited for the glide goes now.
    if (!lerp.current.moving(now)) glideDone()
    // scaleExp and axes are read at commit time on purpose: a zoom or a rotation
    // mid-flight must not restart or re-aim a journey already under way.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anchor, focusKey])

  // HOP HERE from VIEW (owner, 2026-12-03: "my avatar position should LERP to the new position via hop like it used
  // to"): the proof lands and your position moves, but the anchor stays the view's (useCyberspace applyProofMessage
  // moves it only at your head), so the glide above never saw it. Here the same glide runs from where you stood to
  // where you landed, both placed against the view's anchor, while the avatar is drawn in your own VIEW.
  const position = useCyberspace((s) => s.position)
  const genesisId = useCyberspace((s) => s.genesisId)
  const previousPosition = useRef<Position>(position)
  const previousGenesis = useRef(genesisId)
  useLayoutEffect(() => {
    const old = previousPosition.current
    previousPosition.current = position
    // A newcomer's spawn signed (no chain to one) is not a new chain: their first hop glides too (see above).
    const newChain = previousGenesis.current !== '' && previousGenesis.current !== genesisId
    previousGenesis.current = genesisId
    if (old === position || (old.x === position.x && old.y === position.y && old.z === position.z)) return
    const s = useCyberspace.getState()
    // The walk you left landing (store standing): you are drawn where you stood already, and it lands there.
    if (standing !== null) return
    // At your head the anchor moved with you and the glide above has it.
    if (newChain || exploring || !ownDrivenView(s) || s.headPlane !== s.anchorPlane) return
    const origin = alignedOrigin(s.anchor, s.scaleExp)
    const [x, y, z] = placeCentre(old, origin, s.scaleExp, axes)
    const [nx, ny, nz] = placeCentre(position, origin, s.scaleExp, axes)
    const now = performance.now()
    lerp.current.move([x - nx, y - ny, z - nz], now, glideStart(now))
    travelOffset.set(...lerp.current.offset(now, out.current))
    if (!lerp.current.moving(now)) glideDone()
    // axes are read at landing time on purpose, as above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [position, genesisId])

  useFrame(() => {
    if (travelOffset.lengthSq() === 0) return
    travelOffset.set(...lerp.current.offset(performance.now(), out.current))
    // Arrived: discovery and the camera's next shot, held for the glide, go now.
    if (travelOffset.lengthSq() === 0) glideDone()
  })

  return null
}
