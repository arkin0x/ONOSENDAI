/**
 * ShardGhost.tsx — the thing about to be placed, at the cursor.
 *
 * While deploying, this draws what you are aiming, see-through, where and at
 * the size it would land: a shard at 2^(unit - scaleExp) cells per model unit.
 * Moving the cursor moves it, so you place by looking. A message has no ghost
 * beyond the cursor cube: its words are in the hide panel, and a line of them
 * floating at the cursor only got in the way (owner, 2026-11-29: "the message
 * text probably doesnt need to be there. it only shows up in this mode but
 * its kinda annoying").
 * A shard looks as it will once placed (its own colours and the headlamp's
 * shading, at GHOST_OPACITY), with thin crisp edges (ShardMesh GHOST_EDGES)
 * and no bloom, so it lines up with what stands around it (owner, 2026-11-16:
 * "its hard to line up what we are placing"). A shard that is only fog, glow
 * or points has no faces to edge, so it is outlined instead: its box, thin
 * and white, drawn over everything, so it shows where it goes from inside or
 * behind other shards (scene/softPick.tsx; arkinox, 2026-11-22).
 *
 * The unit is the deploy bar's `deployUnit`, not the workshop model's, because
 * the two can differ: SCALE MULTIPLIER changes the size this deployment goes
 * out at and the ghost has to be the thing that lands, size included. It is
 * seeded from the model's own unit, so a deploy that never touches the control
 * ghosts exactly as it always did. The same is true of the pose: with SNAP TO
 * EARTH on, the ghost stands on the ground at the cursor exactly as the
 * deployed shard will, because both come from one function of the position
 * (lib/pose.ts).
 *
 * The position follows the same rule. A deploy hides the item at
 * deployPoint, the centre of the cursor's cell at the zoom you build in, or
 * at the finer build STEP when one is set (or of the region, when the bag is
 * smaller than that cell), and WorldShards and
 * WorldMessages draw a hidden item at its true place (itemCentre; a shard or
 * a look that says "origin": "corner" from its gibson's low corner,
 * shardOrigin, DECK-0003 §1.21). The ghost is drawn the same way from that
 * same deployPoint and sealed by the one
 * regionBox both use, so it is exactly what lands, centred in the cursor
 * cube, at every zoom (arkinox, 2026-10-01).
 *
 * FINE ROTATION hands the spin to the camera. Every frame the look direction
 * is read back into cyberspace axes and turned into a compass bearing at the
 * cursor, so orbiting turns the shard to face the way you are looking: the
 * shard's +Z points away from the viewer, into the screen, which is how the
 * bench presents a shard (its camera sits on the model's -Z side and looks
 * along +Z, toward the black sun). Turn it off and the spin stays where the
 * orbit left it.
 *
 * A blueprint card ghosts as the holo schematic it will be (HoloSchematic),
 * faint, one gibson, in the world's axes, with its title.
 */

import { usePortalDraft } from '../store/portalDraft'
import { useFrame } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import { Group } from 'three'
import { shardDeployPoint, shardOrigin, type ViewAxes } from '../lib/space'
import { buildAt, buildPlane, buildStepOf } from '../lib/buildCursor'
import { bearingOf, csDirection, frameOf, placedPose, snapOffered, type V3 } from '../lib/pose'
import { alignedOrigin, useCyberspace } from '../store/useCyberspace'
import { lookModelOf, pendingCorner, sealingDoor, useShards } from '../store/useShards'
import { seedDraftName } from '../store/plantSeed'
import { seedSnapOffered, standArrows } from '../lib/seeds/orientation'
import { SeedArrows } from './SeedArrows'
import { ShardMesh } from './ShardMesh'
import { shardRegionBox } from '../lib/clip'
import { WorldLabel } from './WorldLabel'
import { AudioSphereGhost } from './AudioSphereGhost'
import { turnForDeploy } from '../lib/turn'
import { GhostGlow } from './PointBillboards'
import { softModel } from './softPick'
import { HoloSchematic } from './HoloSchematic'
import { finderView, readRecord } from '../lib/blueprint/format'
import { noteBoxSide } from './WorldMessages'
import { wellTakes } from '../store/wellTakes'

interface Props {
  axes: ViewAxes
}

export function ShardGhost({ axes }: Props): JSX.Element | null {
  const pending = useShards((s) => s.pending)
  // A chest ghosts as the model it wears (the hide bar's model row), placed
  // as a shard is, so the ghost shows exactly where it lands (D2).
  const look = useShards((s) => (s.pending?.type === 'chest' ? s.pending.look ?? null : null))
  const lookModel = useMemo(() => (look ? lookModelOf(look) : null), [look])
  const shardModel = useShards((s) => (s.pending?.type === 'shard' ? s.pendingShard() : null))
  const model = shardModel ?? lookModel
  // What will land: the model turned by the deploy bar's TURN row, the same function the deploy uses.
  const deployTurn = useShards((s) => s.deployTurn)
  // A "corner" shard is moved back into the cursor's cell after the turn, exactly as the deploy moves it (lib/turn.ts turnForDeploy).
  // Whether it is drawn from the corner: a shard by its own field, a chest or a door only by a custom look's
  // closed model, one rule with the placing and the scene (store/useShards.ts pendingCorner, lib/looks.ts lookCorner).
  const cornerShard = useShards(pendingCorner)
  const shard = useMemo(() => (model ? turnForDeploy(model, deployTurn, cornerShard) : null), [model, deployTurn, cornerShard])
  // Only fog, glow or points: its glow drawn whatever the Settings switch says, and its outline over everything (softPick.tsx).
  const soft = useMemo(() => (shard ? softModel(shard) : false), [shard])
  const scaleExp = useCyberspace((s) => s.scaleExp)
  const unit = useShards((s) => s.deployUnit)
  const group = useRef<Group>(null)

  const scale = useMemo(() => {
    if (!shard) return 1
    const exp = unit - scaleExp
    return exp >= 0 ? Number(1n << BigInt(exp)) : 1 / Number(1n << BigInt(-exp))
  }, [shard, unit, scaleExp])
  // Where the deploy will hide it, and the region it will be sealed to there:
  // the preview is cropped the way the placed shard will be, so what you see
  // is what lands.
  const cursor = useCyberspace(buildAt)
  const deployHeight = useShards((s) => s.deployHeight)
  // The cell it snaps to is the build STEP's, the zoom's unless a finer one is set.
  const step = useCyberspace(buildStepOf)
  // A "corner" shard is hidden where it fills the cursor's cube at every step (lib/space.ts cornerDeployPoint), as the deploy hides it.
  // A chest or door whose custom look says corner snaps the same way (cornerShard, above).
  // A portal on SELECT stays where HIDE held it while the cursor picks its endpoint, and after
  // CONFIRM until it is hidden or the cursor moves (store/portalDraft.ts `selecting`, `spot`).
  const held = usePortalDraft((s) => s.selecting)
  const spot = usePortalDraft((s) => s.spot)
  const at = useMemo(() => held?.at ?? spot?.at ?? shardDeployPoint(cursor, step, deployHeight, cornerShard), [held, spot, cursor, step, deployHeight, cornerShard])
  const clipHeight = held?.height ?? deployHeight
  // A shard or a look lands where its own origin field says (DECK-0003 §1.21): from its gibson's centre, or
  // from its low corner for "corner", which at 2^0 fills the cursor's cube as a block there would.
  const corner = cornerShard
  const clip = useMemo(() => (shard ? shardRegionBox(at, clipHeight, unit, axes, corner) : undefined), [shard, at, clipHeight, unit, axes, corner])

  // Standing on the ground where it lands, if that is what is being deployed.
  // The build view's plane, where the deploy lands (lib/buildCursor.ts).
  const plane = useCyberspace(buildPlane)
  const up = useShards((s) => s.deployUp)
  const spin = useShards((s) => s.deploySpin)
  // A seed stands on Earth wherever it is planted in dataspace (orientation.ts seedSnapOffered).
  const standing = up && (pending?.type === 'seed' ? seedSnapOffered(plane) : snapOffered(plane, deployHeight))
  // A seed's arrows: which way its bloom will stand, after TURN, SNAP TO EARTH and FINE ROTATION (DECK-0008 §5.7).
  const seedScale = pending?.type === 'seed' ? pending.seed.scale : null
  const seedArrows = useMemo(
    () => (seedScale === null ? null : standArrows(deployTurn, placedPose(axes, standing ? { at, spin } : undefined))),
    [seedScale, deployTurn, standing, at, spin, axes],
  )
  // About the size of a bloom (some sixteen units of its scale), never smaller than a cell or past a few.
  const arrowLength = seedScale === null ? 1 : Math.min(6, Math.max(1.2, 16 * 2 ** (seedScale - scaleExp)))
  // In the view frame either way, exactly as WorldShards draws what lands
  // (pose.ts placedPose): after a compass turn the ghost turns with its place.
  const pose = useMemo(
    () => (shard ? placedPose(axes, standing ? { at, spin } : undefined) : undefined),
    [shard, standing, at, spin, axes],
  )
  // The frame the bearing is measured in, where it lands: recomputed only when
  // the cursor moves, not every frame the camera turns.
  const frame = useMemo(() => (standing ? frameOf(at) : null), [standing, at])

  // Where the item lands, live, from the deploy point, read straight from the
  // stores each frame like the cursor cube, not from a React commit: a shard
  // or a look by its origin (shardOrigin), a mark at its gibson's centre.
  const drawsShard = !!shard && (pending?.type === 'shard' || pending?.type === 'chest')
  const landingAt = (): [number, number, number] => {
    const st = useCyberspace.getState()
    // A chest placed first (R18) stays where PLACE CHEST put it while its modal is filled.
    const pd = useShards.getState().pending
    const spot = pd?.type === 'chest' ? pd.spot : undefined
    const draft = usePortalDraft.getState()
    const p = spot?.at ?? draft.selecting?.at ?? draft.spot?.at ?? shardDeployPoint(buildAt(st), buildStepOf(st), useShards.getState().deployHeight, cornerShard)
    return shardOrigin(p, alignedOrigin(st.anchor, st.scaleExp), st.scaleExp, axes, drawsShard && corner)
  }

  // Ride the live cursor, like the cursor cube does, rather than a React commit.
  useFrame((state) => {
    const g = group.current
    // A seed has no mesh group (its ghost is its label and arrows), but its FINE ROTATION follows the camera all the same.
    if (!g && pending?.type !== 'seed') return
    const b = landingAt()
    g?.position.set(b[0], b[1], b[2])
    // On a gravity well's surface (`?wellbuild=1`) the well draws the shard standing in its cell (store/wellShardTurn.ts).
    if (g) g.visible = !wellTakes.now

    // FINE ROTATION: the camera owns the spin. The direction from the camera
    // to the ghost is the way you are looking; read into cyberspace axes and
    // flattened onto the ground at the cursor, its compass bearing is where
    // the shard's +Z should face. Only a changed whole degree is written, so
    // a still camera writes nothing.
    if (!frame || !useShards.getState().deployFollow) return
    const c = state.camera.position
    const look: V3 = [b[0] - c.x, b[1] - c.y, b[2] - c.z]
    const bearing = bearingOf(frame, csDirection(axes, look))
    if (bearing !== null && bearing !== useShards.getState().deploySpin) useShards.getState().setDeploySpin(bearing)
  })


  // A blueprint card's schematic, as it will stand.
  const card = pending?.type === 'blueprint' ? pending.card : null
  const cardView = useMemo(() => { const r = card ? readRecord(card.record) : null; return r ? finderView(r) : null }, [card])

  // The door's name under what is sealed to it (4.3); its X is on the bar's chip.
  const me = useCyberspace((s) => s.identity.pubkey)
  const sealing = useShards((s) => (s.pending ? sealingDoor(s, me, (s.pending.type === 'chest' && s.pending.spot?.at) || at, plane, deployHeight)?.name ?? null : null))
  const sealed = sealing !== null && <WorldLabel text={sealing} color="#ff3b4e" follow={landingAt} align="center" px={11} />

  // A message has no label at the cursor: the hide panel holds its words. A
  // key, a chest and hidden audio ghost as their name at the cursor.
  if (pending?.type === 'message' || pending?.type === 'key' || (pending?.type === 'chest' && !shard) || pending?.type === 'audio' || pending?.type === 'seed') {
    return (
      <>
      {/* Hidden audio's sphere: full volume inside, a one-shot's trigger zone (AudioSphereGhost). */}
      {pending.type === 'audio' && <AudioSphereGhost landingAt={landingAt} />}
      {seedArrows && <SeedArrows follow={landingAt} up={seedArrows.up} front={seedArrows.front} length={arrowLength} />}
      {sealed}
      {pending.type !== 'message' && <WorldLabel
        text={pending.type === 'key' ? pending.key.name : pending.type === 'audio' ? `AUDIO · ${pending.audio.title}` : pending.type === 'seed' ? `SEED · ${seedDraftName(pending.seed)}` : pending.name}
        color="#ffd27d"
        follow={landingAt}
        align="center"
        px={13}
        opacity={0.5}
      />}
      </>
    )
  }

  if (pending?.type === 'blueprint') {
    return (
      <>
        <group ref={group}>{cardView && <HoloSchematic view={cardView} at={[0, 0, 0]} side={noteBoxSide(scaleExp)} axes={axes} opacity={0.55} />}</group>
        {sealed}
        <WorldLabel text={`BLUEPRINT · ${readRecord(pending.card.record)?.title ?? 'blueprint'}`} color="#ffd27d" follow={landingAt} align="center" px={13} opacity={0.6} />
      </>
    )
  }

  if (!shard || (pending?.type !== 'shard' && pending?.type !== 'chest') || !Number.isFinite(scale)) return null

  return (
    <>
      <group ref={group}>
        {/* As the world draws what lands: its own colours and shading, see-through, crisp edges, no bloom (shardFaces.ts GHOST_OPACITY). */}
        {/* Only fog, glow or points: its glow always drawn, and its outline over everything (ShardMesh SoftOutline). */}
        <GhostGlow always={soft}>
          <ShardMesh shard={shard} scale={scale} ghost headlamp world noBloom edges clip={clip} pose={pose} />
        </GhostGlow>
      </group>
      {sealed}
      {pending.type === 'chest' && pending.name && <WorldLabel text={pending.name} color="#ffd27d" follow={landingAt} align="center" px={13} opacity={0.5} />}
    </>
  )
}
