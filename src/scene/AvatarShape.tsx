/**
 * AvatarShape.tsx - what an avatar looks like: their shard, or the dodecahedron.
 *
 * Every place an avatar is drawn (you, a target, the one being spectated)
 * asks useAvatars for the pubkey's shard and draws it in the dodecahedron's
 * cell, unlit under the bloom as deployed shards are; without one, the
 * wireframe icosahedron in the colour the caller gives.
 *
 * A shard scales with the zoom like everything else, and once it is smaller
 * than the icosahedron it is drawn as the icosahedron, the marker (lib/avatar
 * avatarDraw). The marker is shrunk at the top of the scale ladder (lib/avatar
 * spectatorScale), so an avatar at full zoom out is a mark inside cyberspace
 * rather than an eighth of it. Applied here rather than at the three call
 * sites so you, a target and a spectated avatar cannot disagree about how big
 * anybody is.
 */

import { avatarDraw, avatarDrawKept, spectatorScale } from '../lib/avatar'
import { useAvatarShard } from '../store/useAvatars'
import { useCyberspace } from '../store/useCyberspace'
import { useTryEye } from '../store/tryEye'
import { ShardMesh } from './ShardMesh'
import { markerEdges, markerMaterialProps } from './avatarMarker'

/**
 * The marker's edges, one for every avatar for as long as the page is open.
 * Each avatar made its own, passed as a prop, and r3f disposes only what it
 * made: none was ever freed, and the renderer kept each one's buffers and
 * vertex state. Cyberspace TV mounts the tape's avatars afresh at most cuts,
 * so a long watch added one for every avatar at every cut (arkinox,
 * 2026-10-20: "the perf on /tv on my laptop is not satisfactory").
 */
const MARKER_EDGES = markerEdges()

/** While live state fades somebody out or in, their shape is drawn see-through at about this, and the share of the moment is written on it. */
const FADING_DIM = 0.999

interface Props {
  pubkey: string
  color: string
  renderOrder?: number
  depthTest?: boolean
  /**
   * Seen from inside, in WALK: a shard's faces have their backs culled, and
   * the plain icosahedron, a cage of edges with nothing sticking out of it,
   * is not drawn at all, since from its centre it is only lines across the
   * view.
   */
  firstPerson?: boolean
  /** A faint outline of the icosahedron whatever the avatar is: where you really stand while WALK runs ahead. */
  outline?: boolean
  /** Its own shape at any zoom, never the marker (Cyberspace TV: avatarDrawKept). */
  keepShape?: boolean
  /**
   * The share of full opacity to draw a shard at: only ever below 1 in build
   * mode, while the avatar stands between the camera and the build cursor
   * (BuildOccluders). It is the one thing that makes an avatar see-through;
   * the shard's own opacity is still ignored. The marker is lines, which
   * never block, so it never takes it.
   */
  dim?: number
  /** How much is drawn while a proven break's move fades them out or in (scene/verdictFade.ts), shape and marker alike. */
  fade?: number
  /**
   * Live state is fading them out or in: their shape, shard or marker, is drawn so that its opacity can be written on
   * it each frame (OtherAvatar, BuildOccluders fadeMaterial), on top of `fade`.
   */
  fades?: boolean
}

export function AvatarShape({ pubkey, color, renderOrder = 0, depthTest = true, firstPerson = false, outline = false, keepShape = false, dim: asked = 1, fade = 1, fades = false }: Props): JSX.Element | null {
  const dim = fades ? asked * FADING_DIM : asked
  const worn = useAvatarShard(pubkey)
  // SET EYE's TRY WALK: your own avatar drawn as the workshop shard you look from, on this device only (store/tryEye.ts).
  const tried = useTryEye((t) => (t.pubkey === pubkey ? t.shard : null))
  const shard = tried ?? worn
  const scaleExp = useCyberspace((s) => s.scaleExp)
  const spectator = spectatorScale(scaleExp)
  const draw = !outline && shard && shard.vertices.length > 0 ? (keepShape ? avatarDrawKept(shard, scaleExp, spectator) : avatarDraw(shard, scaleExp)) : 'marker'
  if (shard && draw !== 'marker') {
    const k = draw.mesh
    return (
      <group scale={[k, k, k]}>
        {/* An avatar is opaque whatever its shard says (DECK-0003 §3.3); only the build dim sees through it. */}
        {/* An avatar ignores `anim` (DECK-0003 §1.14, §3.3). */}
        <ShardMesh shard={shard} world cull={firstPerson} still ignoreOpacity dim={dim * fade} />
      </group>
    )
  }
  if (firstPerson) return null
  return (
    <group scale={[spectator, spectator, spectator]}>
      <lineSegments geometry={MARKER_EDGES} frustumCulled={false} renderOrder={renderOrder}>
        {/* The Builder's dims never reach a cage of lines; a live fade does, written on `share` (the proven-break fade's opacity) each frame. */}
        {fades
          ? <lineBasicMaterial key="fades" color={color} toneMapped={false} depthTest={depthTest} transparent userData={{ share: outline ? 0.3 * fade : fade }} />
          : <lineBasicMaterial key="marker" color={color} toneMapped={false} {...markerMaterialProps({ depthTest, outline, fade })} />}
      </lineSegments>
    </group>
  )
}
