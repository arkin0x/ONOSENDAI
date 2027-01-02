/**
 * Scene.tsx — assembles the spatial view.
 *
 * Perspective, inside a volume of gibsons, orbiting the cursor.
 *
 * The camera is a real perspective rig rather than the orthographic slice this
 * replaced. Two things carried over from the spatial-model prototype:
 *
 * - **Bloom over black**, from v1. With a threshold near zero every non-black
 *   pixel glows, which is what makes line geometry read as emitted light rather
 *   than as thin tinted strokes. Cheap, and it does most of the aesthetic work.
 * - **The aligned-subtree nest as rooms**, drawn in 3D. Per §4.5 the boxes are
 *   not chosen by anyone: everyone inside one computes the same root, so they
 *   are the shared structure of the space, and their edges are exactly the
 *   expensive boundaries.
 *
 * The world group carries no rotation. `axes` decides which cyberspace axis maps
 * to which screen axis, and the camera orbits freely within that frame, so the
 * quaternion pair the orthographic rig needed (which cancelled itself out) is
 * gone.
 */

import { markSceneCanvas } from './sceneCanvas'
import { Canvas, useThree } from '@react-three/fiber'
import { sceneEvents } from './sceneEvents'
import { ViewTapLayer, viewTapAiming } from './ViewTapLayer'
import { GlowWorldCanvas } from './PointBillboards'
import { OrbitControls } from '@react-three/drei'
import { EffectComposer } from '@react-three/postprocessing'
import { WorldBloom, resolveColourOnly } from './worldBloom'
import { memo, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { flushSync, useFrame } from '@react-three/fiber'
import { sceneFov } from '../store/portraitFov'
import { chaseRise } from '../lib/ships/ground/ride'
import { BackSide, Quaternion, Spherical, Vector3, type Fog, type Mesh, type PerspectiveCamera } from 'three'
import { lockShift } from './lockFrame'
import { applyLensShift, lensShift, stepShift, uncoveredBand, type Cover } from '../lib/coverBand'
import { readCovers, setCoverWatch } from '../hooks/useCover'
import { useBuilder } from '../store/useBuilder'
import { watchContext } from '../lib/glContext'
import { broadcastDpr, isBroadcast, isPortraitBroadcast, portraitFov, recoverLostContext } from '../lib/tv/broadcast'
import { keepPrograms } from '../lib/keepPrograms'
import { sortWithoutBoxing } from '../lib/sortNoAlloc'
import { FrameDriver } from './frameDriver'
import { BG } from '../lib/palette'
import { GRID_RADIUS, cellDelta, claimScreenAxes, itemCentre, levelScreenAxes, originShift, placeCentre, renderDirection, viewAxes, type AxisName, type Position, type ViewAxes } from '../lib/space'
import { WORLD_DOWN, upOf } from '../lib/walkDown'
import { csDirection } from '../lib/pose'
import { carryOrbit } from '../lib/zoomOrbit'
import { AVATAR_LERP_MS, lerpRemaining } from '../lib/avatarLerp'
import { takeCameraSnap } from '../lib/cameraSnap'
import { setWalkFacing, walkBody, walkEye, walkFacing, walkFall, walkFallUp, walkGlide, walkRide, walkRise } from '../lib/walkEye'
import { WalkEyeRig } from './walkEyeRig'
import { eyePoint, followCam, FreeGlide } from './followCam'
import { trackFrame, trackRestore } from './trackRide'
import { TrackCourse } from './TrackCourse'
import { trackOn } from '../lib/track/switch'
import { rideLookAbout, rideLookFrame, rideLookRestore } from '../lib/ships/rideLook'
import { FollowRoom } from './followRoom'
import { FollowDrag } from '../lib/followDrag'
import { FOLLOW_RECALL_GLIDE, FOLLOW_STEER_DEG_S } from '../lib/followSettings'
import { avatarReach } from '../lib/avatar'
import { followRecall, following, followZoom, steerNow, useFollowView, zoomFollow } from '../store/followView'
import { letGo, letGoLanded } from '../store/viewToggle'
import { useSpriteFollow } from '../store/spriteFollow'
import { followLook } from '../lib/followLook'
import { holding } from '../store/walkHold'
import { lockWanted, mouseLocked, recapture } from '../hooks/useMouseLock'
import { useAvatars } from '../store/useAvatars'
import { tryEyeFor } from '../store/tryEye'
import { clearWalkLook, lookRadPerPx, takeWalkFace, takeWalkLook, takeWalkLookRad, takeWalkTurn, walkLookPointerDone, walkLookByPointer, walkSteerBy } from '../lib/walkLook'
import { readClock } from '../lib/worldClock'
import { tickWalkClock } from '../lib/stallDt'
import { tickFall, tickRide, useWalk, walkDown } from '../store/useWalk'
import { groundFluid, stepFloor, tickFluid } from '../store/walkFluid'
import { rollCamera, walkerUp, unrollCamera, wellTurn, wellUp } from './wellRoll'
import { groundOnWell, groundWellFollows } from '../store/groundWell'
import { orbitCamera, orbitUp, unOrbitCamera } from './orbitRoll'
import { OrbitTube } from './OrbitTube'
import { orbitsOn } from '../lib/ships/orbitSwitch'
import { orbitLookBy } from '../store/shipOrbit'
import { shipAtt, shipAttAim, shipAttRotate, shipTurn } from '../store/shipAttitude'
import { steerCamera, turnCamera, unturnCamera } from './mossTurn'
import { GravityWells } from './GravityWells'
import { WildWells } from './WildWells'
import { MirrorOut } from './MirrorOut'
import { WildLens } from './WildLens'
import { WildOrbit } from './WildOrbit'
import { WellProbe, wellProbeAsked } from './WellProbe'
import { wildWellsOn } from '../lib/wildWells/switch'
import { footstepFrame } from '../store/footsteps'
import { STEP_UP_MAX } from '../store/walkStep'
import { orbitOffset } from '../workshop/benchAxes'
import { WalkProbe } from './WalkProbe'
import { commitAnchor, commitScale, committedAnchor } from '../lib/renderFrame'
import { alignedOrigin, samePosition, useCyberspace } from '../store/useCyberspace'
import { cameraPose } from '../lib/cameraPose'
import { useTerrainVolume } from '../hooks/useTerrainVolume'
import { useHyperspace } from '../store/useHyperspace'
import { useWorkshop } from '../store/useWorkshop'
import { terrainVolumeWanted, useLayers } from '../store/useLayers'
import { NEBULA_FOLLOW_MS, useViewWindow } from '../hooks/useViewWindow'
import { useTargets } from '../hooks/useTargets'
import { Avatar } from './Avatar'
import { BlackSun } from './BlackSun'
import { AuroraSky, AuroraStones } from './AuroraSky'
import { CoveringBox } from './CoveringBox'
import { CrossingFlash } from './CrossingFlash'
import { Earth } from './Earth'
import { EarthPatch } from './EarthPatch'
import { EarthHorizon } from './EarthHorizon'
import { SphereOfInterest } from './SphereOfInterest'
import { EarthPin } from './EarthPin'
import { interestSphere, sphereFrameDistance } from '../lib/hyperspace/interest'
import { Cursor } from './Cursor'
import { HyperspaceCone } from './HyperspaceCone'
import { CyberspaceLattice } from './CyberspaceLattice'
import { StopField } from './StopField'
import { StopCubes } from './StopCubes'
import { StopBurst } from './StopBurst'
import { TourLine } from './TourLine'
import { useDemo } from '../store/useDemo'
import { HOP_FRAME_MS, clearTutorialZoom, endShotEase, noteZoomFrom, setTutorialFrame, setTutorialRestore, takeTutorialRestore, useTutorialCam, type HopFrame, type TutorialShot } from '../store/useTutorialCam'
import { chestShotDir, easeOrbit, fitInBand, frameHop, liftSide, smooth01, type Orbit } from '../lib/hopFraming'
import { TourCameraState } from '../demo/tourDistance'
import { TransitAvatar } from './TransitAvatar'
import { RidePath } from './RidePath'
import { PathTrail } from './PathTrail'
import { GameRegionBox } from './GameRegionBox'
import { PrefixRegionBox } from './PrefixRegionBox'
import { RegionSelectBox } from './RegionSelectBox'
import { Rooms } from './Rooms'
import { SectorBox } from './SectorBox'
import { ShaderPointField } from './ShaderPointField'
import { FollowDots } from './FollowDots'
import { DOT_LOOK } from './dotLooks'
import { TerrainNebula } from './TerrainNebula'
import { Sprites } from './Sprites'
import { SpriteTrails } from './SpriteTrails'
import { SpriteRoute } from './SpriteRoute'
import { SecretRegions } from './SecretRegions'
import { SpawnMarker } from './SpawnMarker'
import { TutorialBoxMark, TutorialTarget } from './TutorialTarget'
import { TargetAvatars } from './TargetAvatars'
import { PresenceAvatars } from './PresenceAvatars'
import { LiveCarried, LiveSelf, LiveStep } from './live/LiveScene'
import { PortalMirrors } from './PortalMirrors'
import { CursorTagAnchor } from './CursorTagAnchor'
import { WorldShards } from './WorldShards'
import { TerrainLayer } from './TerrainLayer'
import { ShipCockpitLayer } from './ShipCockpitLayer'
import { shipThumb, useShip } from '../store/useShip'
import { rearShare, shipReach, shipViewShare } from '../lib/ships/outside'
import { atFullReverse, rearMaySwing, rearSwing } from '../lib/ships/rearView'
import { shipFlight } from '../lib/ships/flight'
import { shipDrive } from '../lib/ships/drive'
import { FarTerrain } from './FarTerrain'
import { BlockStars } from './BlockStars'
import { HxWall } from './HxWall'
import { MarkerWall } from './MarkerWall'
import { RegionMarkers } from './RegionMarkers'
import { MarkerSurveyBox } from './MarkerSurveyBox'
import { surveyCam, surveyCamApply, surveyCamRestore, surveyZoomedAt } from './surveyCam'
import { useMarkerSurvey } from '../store/markerSurvey'
import { markerOn } from '../lib/marker/markerFlag'
import { PrizeToys } from './PrizeToys'
import { Flares } from './Flares'
import { WorldSeeds } from './WorldSeeds'
import { FarShardDots } from './FarShardDots'
import { WorldMessages } from './WorldMessages'
import { ChestLooks } from './ChestLooks'
import { BuildOccluders } from './BuildOccluders'
import { HiddenAudio } from './HiddenAudio'
import { AudioSpheres } from './AudioSpheres'
import { StarredMarks } from './StarredMarks'
import { SkullMarks } from './SkullMarks'
import { ShardGhost } from './ShardGhost'
import { DeployRegionBox } from './DeployRegionBox'
import { ScanRegionBox } from './ScanRegionBox'
import { DoorRooms } from './DoorRooms'
import { RoomOutline } from './RoomOutline'
import { StepBox } from './StepBox'
import { ChatRoomBox } from './ChatRoomBox'
import { TargetProjector } from './TargetProjector'
import { Travel } from './Travel'
import { TvLayer } from './TvLayer'
import { TvScreenEffect } from './TvScreenEffect'
import { useTv } from '../store/useTv'
import { PortraitFovLens } from './PortraitFovLens'
import { CAMERA_FAR, CAMERA_NEAR, FOV, ORBIT_MAX_DISTANCE, ORBIT_MIN_DISTANCE, walkEyeMix } from './camera'
import { headlampReach, headlampUniforms } from './headlamp'
import { lineFade } from './nearFade'
import { COMPOSER_SAMPLES, useComposerBufferType } from './composerBudget'
import { viewDpr } from './renderBudget'
import './radialFog'
import { fogFar, fogNear, stepFog, type FogState, type FogView } from './fog'
import { cameraNear, nextReach, orbitMaxDistance, stepOrbitLimit, useDrawReach } from './buildZoom'
import { panGesture, sceneMouse, steerToSpend, takeFlyReanchor, useFlyTouches, viewRig, type RigCamera } from './ViewFly'
import { DollyEase, followBy, followTau, OrbitUndo, POLE_MARGIN } from '../lib/cameraFollow'

/** Starting distance from the cursor, in cells. Orbit takes over from here. */
const START_DISTANCE = 26


/**
 * Where a reframe puts the camera: the usual 26 cells, or far enough out for
 * the whole sphere of interest to be in shot when there is one
 * (interest.sphereFrameDistance, about 69 cells). Without this the ring was
 * drawn 32 cells from the centre while the camera framed 13.5, so the
 * boundary of the lit region was always outside the picture and the cut
 * looked like missing data, which is the thing the ring exists to prevent.
 * Clamped to the orbit's own limit so the camera never starts somewhere it
 * cannot be dollied back to.
 */
function startDistance(hasSphere: boolean, fov: number = FOV): number {
  if (!hasSphere) return START_DISTANCE
  return Math.min(ORBIT_MAX_DISTANCE, sphereFrameDistance(fov))
}

/**
 * A click or scrub inside an owned hyperspace view is a move within one view
 * of the world, not a change of subject, so the camera flies instead of
 * cutting. The stretched time constant does the flying; the cell bound keeps
 * a cross-space jump, whose start would be off in the dark anyway, an honest
 * cut.
 */
const GLIDE_TAU = 0.45
const GLIDE_SECONDS = 1.6
const GLIDE_MAX_CELLS = 300
/** In WALK, how far off on each axis your gibson may be and still be where the last frame drew it. Small: a respawn a few steps away is a cut, not a glide. */
const SAME_PLACE_CELLS = 3
/** In WALK, how far on each axis your gibson may go in one frame and still have gone there, not been put there: more than a fast ship covers in a slow frame. */
const WENT_CELLS = 32

/**
 * Seconds of the stretched follow (GLIDE_TAU) the view's centre takes back
 * from a framed hop's middle to the avatar, once the tutorial stops framing
 * it, so the camera settles onto the avatar rather than flicking there.
 */
const FRAME_RETURN_S = 0.6

/**
 * Records the anchor the scene is being drawn against, in the commit that
 * draws it (lib/renderFrame.ts). First in World, so its layout effect runs
 * in the same commit as every mesh placed against the anchor.
 */
function FrameCommit(): null {
  const anchor = useCyberspace((s) => s.anchor)
  const scaleExp = useCyberspace((s) => s.scaleExp)
  useLayoutEffect(() => { commitAnchor(anchor) }, [anchor])
  useLayoutEffect(() => { commitScale(scaleExp) }, [scaleExp])
  return null
}

/**
 * The gibson K field: the view window and the terrain volume around it,
 * which follow every landing (the anchor) and every settle of the cursor.
 * Their own component, so a landing re-renders this and not the whole world
 * (World): each part of the world already follows what it draws by itself,
 * and World rendering all of them again at each landing was a long task per
 * step of a walk (owner's diag, 2026-11-21).
 */
function TerrainField({ axes, idle, dots, nebulas, sprites }: { axes: ViewAxes; idle: boolean; dots: boolean; nebulas: boolean; sprites: boolean }): JSX.Element | null {
  const win = useViewWindow()
  // With the dots off the nebula reads its own volume (NebulaField), and this one reads nothing; nor does it for the dots that follow you (FollowDots), which ask for themselves.
  const volume = useTerrainVolume(win, axes, idle, false, !dots || DOT_LOOK !== null)
  if (idle && !sprites) return null
  return (
    <>
      {/* The terrain dots are the protocol's picture of K: never in a well's reflection (MirrorOut). */}
      {!idle && dots && <MirrorOut name="mirror-out-dots">{DOT_LOOK ? <FollowDots axes={axes} look={DOT_LOOK} /> : <ShaderPointField volume={volume} win={win} />}</MirrorOut>}
      {/* Clouds where K is extreme (Settings > Nebulas). */}
      {!idle && nebulas && <NebulaField axes={axes} />}
      {/* The wildlife of cyberspace (Settings > Sprites; DECK-0011). They read no terrain volume, so they stay with the dots and the nebulas off. */}
      {sprites && <Sprites axes={axes} />}
      {/* Where each watched sprite has been since its WATCH (store/spriteWatch.ts): one faint line, with the sprites. */}
      {sprites && <SpriteTrails axes={axes} />}
      {/* A sprite's route, from ROUTE on its card (store/spriteFollow.ts): traced, with where it is now marked. */}
      {sprites && <SpriteRoute axes={axes} />}
    </>
  )
}

/**
 * The nebula's own window and volume, following the cursor while it moves (useViewWindow NEBULA_FOLLOW_MS), where
 * the dots wait for it to stop; the same K, from the same cache. A component of its own, so following re-renders
 * the nebula and nothing else.
 */
function NebulaField({ axes }: { axes: ViewAxes }): JSX.Element {
  const win = useViewWindow(NEBULA_FOLLOW_MS)
  const volume = useTerrainVolume(win, axes, false, true)
  return <TerrainNebula volume={volume} win={win} />
}

/** The target and presence markers, which follow where you stand (useTargets): their own component, as TerrainField. */
function TargetMarkers({ axes }: { axes: ViewAxes }): JSX.Element {
  const targets = useTargets()
  return <TargetProjector axes={axes} targets={targets} />
}

export function World(): JSX.Element {
  const view = useCyberspace((s) => s.view)
  const scaleExp = useCyberspace((s) => s.scaleExp)
  const pubkey = useCyberspace((s) => s.focusPubkey())
  const axes = useMemo(() => useCyberspace.getState().axes(), [view])

  // The gibson K field is meaningless wallpaper while an Earth or hyperspace
  // view holds the camera, and its scans are real CPU: suspend both together.
  // A hyperspace VIEW counts only while its cursor is on the thing: driven
  // off it, the VIEW is any VIEW and the field comes back.
  const owned = useHyperspace((s) => s.viewOwned)
  const scrubbing = useHyperspace((s) => s.scrubHeight !== null)
  const offThing = useCyberspace((s) => s.focus?.view === true && !(s.focus.named !== undefined && samePosition(s.cursor, s.focus.named.position)))
  const hyperView = (owned && !offThing) || scrubbing
  // The layers the View panel can turn off (store/useLayers).
  // The dots and the nebulas both switched off suspend exactly as a hyperspace
  // view does: no scans, no terrain runs queued, no per-frame uniforms. Either
  // one on keeps the volume both are drawn from. Only drawing changes.
  const dotsOn = useLayers((s) => s.dots)
  const nebulasOn = useLayers((s) => s.nebulas)
  // Sprites: off with the terrain in an Earth or hyperspace view, and under Cyberspace TV, whose tape is another time.
  const spritesOn = useLayers((s) => s.sprites) && !hyperView
  const boxesOn = useLayers((s) => s.boxes)
  // The Region Marker's size survey out past the scale it began at (scene/surveyCam.ts): the field is not read at a zoom
  // nobody walks at, so nothing is loaded for it (store/markerSurvey.ts).
  const surveying = useMarkerSurvey((s) => s.active)
  const fieldIdle = hyperView || !terrainVolumeWanted({ dots: dotsOn, nebulas: nebulasOn }) || (surveying && surveyZoomedAt(scaleExp))
  // Cyberspace TV draws the tape, not today: the space itself stays, and
  // everything that is about now (you, your cursor, the people here, what
  // you have found) steps aside for the avatars on tape (TvLayer).
  const tv = useTv((s) => s.on)

  if (tv) {
    return (
      <group>
        <FrameCommit />
        <BlackSun axes={axes} />
        <TerrainField axes={axes} idle={fieldIdle} dots={dotsOn} nebulas={nebulasOn} sprites={false} />
        {boxesOn && <Rooms axes={axes} />}
        <SectorBox axes={axes} />
        <Earth axes={axes} />
        <EarthHorizon axes={axes} />
        <CyberspaceLattice axes={axes} />
        <TvLayer axes={axes} />
        {/* Beacon flares burning where TV looks (Flares.tsx). */}
        <Flares axes={axes} />
      </group>
    )
  }

  return (
    <group>
      <FrameCommit />
      {/* Runs before anything that reads travelOffset. */}
      <Travel axes={axes} />
      {/* The protocol's own pictures stay out of the wells' reflections (MirrorOut; owner, 2026-12-26). */}
      <MirrorOut name="mirror-out-targets"><TargetMarkers axes={axes} /></MirrorOut>
      {/* Hidden audio sounding where it is hidden, heard at the camera (DECK-0007). */}
      <HiddenAudio axes={axes} />
      {/* At infinity, so it draws behind everything regardless of tree order. */}
      <BlackSun axes={axes} />
      {/* The Aurora's sky over the room you stand in, behind everything (AuroraSky.tsx; DECK-0010 §8.8.9). */}
      <AuroraSky axes={axes} />
      <TerrainField axes={axes} idle={fieldIdle} dots={dotsOn} nebulas={nebulasOn} sprites={spritesOn} />
      <MirrorOut name="mirror-out-boxes">
        {boxesOn && <Rooms axes={axes} />}
        <SectorBox axes={axes} />
      </MirrorOut>
      <Earth axes={axes} />
      {/* Hides what is past Earth's horizon from outside the planet, from 2^40 up (EarthHorizon.tsx). */}
      <EarthHorizon axes={axes} />
      <MirrorOut name="mirror-out-lattice"><CyberspaceLattice axes={axes} /></MirrorOut>
      <EarthPatch axes={axes} />
      <MirrorOut name="mirror-out-interest"><SphereOfInterest axes={axes} /></MirrorOut>
      <EarthPin axes={axes} />
      {/* The hyperspace line's stops, placed true-size like the cage and the
          planet: ports in ideaspace, landfalls on Earth's surface. */}
      <MirrorOut name="mirror-out-line">
        <StopField axes={axes} />
        <StopCubes axes={axes} />
        <StopBurst axes={axes} />
        <TourLine axes={axes} />
      </MirrorOut>
      <TransitAvatar axes={axes} />
      <MirrorOut name="mirror-out-chain">
        <RidePath axes={axes} />
        <CoveringBox axes={axes} />
        <CrossingFlash axes={axes} />
        <PathTrail axes={axes} scaleExp={scaleExp} />
        <GameRegionBox axes={axes} />
        <PrefixRegionBox axes={axes} />
        <RegionSelectBox axes={axes} />
        <SpawnMarker pubkey={pubkey} axes={axes} />
        {/* The tutorial's hop target over the course's start, while the tutorial runs (owner, 2026-11-13). */}
        <TutorialTarget axes={axes} />
        <TutorialBoxMark axes={axes} />
      </MirrorOut>
      <TargetAvatars axes={axes} />
      <PresenceAvatars axes={axes} />
      {/* What the people drawn live hold, and the ships they are in. */}
      <LiveCarried />
      <WorldShards axes={axes} />
      {/* Portals: the live view through a window near you, the name as you come near, the ring where a portal lands you. */}
      <PortalMirrors axes={axes} />
      {/* The blocks of the chunks you surveyed, in every mode, and TERRAIN's marks (TerrainLayer). */}
      <TerrainLayer axes={axes} />
      {/* The Bitcoin blocks nearest you as stars on a far sky, unless Settings has them off (BlockStars). */}
      <BlockStars axes={axes} />
      {/* The cockpit of the ship you sit in (store/useShip.ts), drawn last, over the world. */}
      <ShipCockpitLayer />
      {/* A far focus (spectating someone, or VIEW away from your field): the blocks round it as of now, where your own field holds none (FarTerrain). */}
      <FarTerrain axes={axes} />
      {/* In first person, a wall at each nearby 2^X line above h12, in its hX box's colour and named by its height (Settings > hX boundaries). */}
      <MirrorOut name="mirror-out-hx-walls"><HxWall axes={axes} /></MirrorOut>
      {/* The Region Marker's walk-through sign on the faces of your h12 room, NOW ENTERING and NOW LEAVING (MarkerWall.tsx), only while it is on. */}
      {markerOn() && <MirrorOut name="mirror-out-marker-walls"><MarkerWall axes={axes} /></MirrorOut>}
      {/* What a smash compiled, waiting where the build stood (PrizeToys). */}
      <PrizeToys axes={axes} />
      {/* Beacon flares: the fuse while one is lit, then its plume (Flares.tsx). */}
      {/* Each Aurora's stone at its coordinate (AuroraSky.tsx). */}
      <AuroraStones axes={axes} />
      {/* Each Region Marker standing here, at its coordinate (RegionMarkers.tsx), only while it is on. */}
      {markerOn() && <RegionMarkers axes={axes} />}
      {/* The size survey's outline: the chosen tier's region round you and the smaller tiers inside it (MarkerSurveyBox.tsx; store/markerSurvey.ts). */}
      {markerOn() && <MirrorOut name="mirror-out-marker-survey"><MarkerSurveyBox axes={axes} /></MirrorOut>}
      {/* Each gravity well's dark core and faint ring, and the placing card's ghost (GravityWells.tsx; DECK-0010 §8.12). */}
      <GravityWells axes={axes} />
      {/* The test course, on a preview's ?track=1 only, drawn on this device and never published (TrackCourse.tsx). */}
      {trackOn() && <TrackCourse />}
      {/* Wild gravity wells, moving through space (WildWells.tsx): for everyone unless turned off (lib/wildWells/switch.ts). */}
      {wildWellsOn() && <WildWells axes={axes} />}
      {/* The parking tube round a gravity well, on unless the orbit switch says off (OrbitTube.tsx; store/shipOrbit.ts). */}
      {orbitsOn() && <OrbitTube axes={axes} />}
      {wildWellsOn() && <WildLens />}
      {/* A watched wild well's whole path, while its ORBIT is open (store/wildOrbit.ts). */}
      {wildWellsOn() && <WildOrbit axes={axes} />}
      {/* ?wellprobe=1: the wells' frame times with the mirror and the lens on and off, in the console only (WellProbe.tsx). */}
      {wellProbeAsked() && <WellProbe />}
      <Flares axes={axes} />
      {/* Each seed's bloom, grown here from its DNA and the blocks since it was planted (DECK-0008). */}
      <WorldSeeds axes={axes} />
      {/* The world shards and seeds too small on screen to draw, one dot each; also where their size cull runs (farCull.ts). */}
      <FarShardDots />
      <WorldMessages axes={axes} />
      {/* Each hidden sound's full-volume sphere, behind the Settings switch (AudioSpheres). */}
      <MirrorOut name="mirror-out-audio"><AudioSpheres axes={axes} /></MirrorOut>
      <ChestLooks axes={axes} />
      {/* In build mode, dims the shards and looks above that stand between the camera and the build cursor. */}
      <BuildOccluders axes={axes} />
      <MirrorOut name="mirror-out-marks">
        <StarredMarks axes={axes} />
        <SkullMarks axes={axes} />
        <ShardGhost axes={axes} />
        <DeployRegionBox axes={axes} />
        {/* SCAN mode's purple cube at the cursor (store/useScan.ts). */}
        <ScanRegionBox axes={axes} />
      </MirrorOut>
      <DoorRooms axes={axes} />
      <MirrorOut name="mirror-out-cursor">
        {/* A room you opened: one breath as its door opens or on SHOW, faint in VIEW while you stand in it. */}
        <RoomOutline axes={axes} />
        <StepBox axes={axes} />
        <ChatRoomBox axes={axes} />
        <SecretRegions axes={axes} />
        <Cursor axes={axes} />
        {/* VIEW's cursor readout, words in the page moved beside the cursor each frame; draws nothing here (CursorTagAnchor). */}
        <CursorTagAnchor axes={axes} />
        {/* VIEW's tap on a touch screen: the grid patch and the ghost cursor while a finger is down (ViewTapLayer). */}
        <ViewTapLayer />
      </MirrorOut>
      <Avatar />
      {import.meta.env.DEV && <WalkProbe axes={axes} />}
    </group>
  )
}

/**
 * Keeps the cursor's controls aligned with what you can actually see.
 *
 * WASD moves along the axes of the snapped `view` frame. That was fine when the
 * only way to change viewpoint was the 90 degree turn (Shift+WASD then, the
 * arrow keys and the compass's ROT arrows now), which changes that frame. With
 * free orbit the camera can end up anywhere, and orbiting 180 degrees leaves the
 * controls inverted: you press right and the cursor goes left.
 *
 * So take the camera's actual right and up vectors, snap each to whichever of
 * the three local axes it most closely aligns with, and map that back to a
 * cyberspace axis and sign. The scene's world group carries no rotation, so
 * local x/y/z are exactly `axes.right`, `axes.up` and `axes.out`.
 *
 * Snapping to the nearest axis means the controls change only when you pass 45
 * degrees, so they stay predictable rather than drifting continuously.
 */
function ScreenAxes(): null {
  const view = useCyberspace((s) => s.view)
  const axes = useMemo(() => useCyberspace.getState().axes(), [view])
  const right = useRef(new Vector3())
  const up = useRef(new Vector3())
  const out = useRef(new Vector3())
  const steerRight = useRef(new Vector3())
  const steerOut = useRef(new Vector3())

  useFrame((state) => {
    // The third basis vector is the camera's +Z, which points out of the screen
    // toward the viewer, exactly what `out` means here. Deriving out as "the
    // axis the other two did not claim" kept its original sign, so R and F
    // pushed the wrong way once an orbit flipped that axis.
    // Behind you in VIEW (scene/followCam.ts) it is your eye's camera the keys go by, never the one behind.
    if (followCam.headValid) {
      right.current.set(1, 0, 0).applyQuaternion(followCam.head)
      up.current.set(0, 1, 0).applyQuaternion(followCam.head)
      out.current.set(0, 0, 1).applyQuaternion(followCam.head)
    } else state.camera.matrixWorld.extractBasis(right.current, up.current, out.current)
    // WALK's facing, unsnapped, for a forward or backward press's diagonal
    // and wall slide (lib/walkSlide.ts); read before levelScreenAxes lays
    // the basis flat in place.
    const live = useCyberspace.getState()
    const walking = live.walking
    // While the view comes round onto a Mossweave face the camera on screen is held back (mossTurn.ts): the walk goes by
    // the rig's own camera, in the view as it now is, and for the frame before the rig has one, by the view's own axes.
    const steer = walking ? steerCamera(performance.now()) : null
    if (steer?.wait) walkFacing.valid = false
    else if (steer?.own) {
      steerRight.current.set(1, 0, 0).applyQuaternion(steer.own)
      steerOut.current.set(0, 0, 1).applyQuaternion(steer.own)
      setWalkFacing(steerRight.current, steerOut.current, live.view === view ? axes : live.axes())
    } else if (walking && shipAtt.on) {
      // A ship that flies: the walk's facing is its attitude's (store/shipAttitude.ts), written as it turns.
    } else if (walking) setWalkFacing(right.current, out.current, live.view === view ? axes : live.axes())
    else walkFacing.valid = false
    // The permutation itself is claimScreenAxes, in space.ts, so the property
    // that makes it correct (three different axes for any camera angle) can be
    // asserted without a camera. Under GRAVITY in WALK the keys are level
    // across gravity (levelScreenAxes, walkDown): looking down a stair never
    // turns W into down.
    const screen = walking && useWalk.getState().gravity
      ? levelScreenAxes(right.current, up.current, out.current, axes, walkDown())
      : claimScreenAxes(right.current, up.current, out.current, axes)
    useCyberspace.getState().setScreenAxes(screen)
    if (import.meta.env.DEV) {
      ;(window as unknown as { __screenAxes?: unknown }).__screenAxes = screen
    }
  })

  return null
}

/**
 * Hands the camera, each frame, to the things that cannot reach this Canvas:
 * its orientation to the compass, which has its own Canvas, and in a dev build
 * the scene, renderer and camera to the browser harness.
 *
 * Nothing here writes to the page. It used to publish the on-screen size of one
 * cell as `--cell-px` on the root element for the HUD's scale instrument; that
 * instrument went in August (e89798eb) and nothing has read the variable since,
 * but it was still set on every frame the camera moved, and a custom property
 * changed on the root restyles the whole document. Taking it out cut style
 * recalculation in fluid WALK from 73 to 14 ms a second (headless production
 * build, 4x CPU throttle, 2026-11-21). scene/__tests__/cameraShare.test.tsx
 * checks that nothing here writes to the page.
 */
export function CameraShare(): null {
  useFrame((state) => {
    // Share the camera's orientation with the compass, which renders in its own
    // Canvas and cannot reach this one's camera.
    cameraPose.copy(state.camera.quaternion)

    if (import.meta.env.DEV) {
      // R3F 8 keeps no handle on the canvas node, so the browser harness has no
      // other way to inspect what is actually in the scene.
      const w = window as unknown as { __scene?: unknown; __camera?: unknown; __gl?: unknown }
      w.__scene = state.scene
      // The renderer, for renderer.info: what a memory soak counts.
      w.__gl = state.gl
      // The camera is not a child of the scene in R3F, so traversal cannot find
      // it and the harness has no other route to the view basis.
      w.__camera = state.camera
    }
  })
  return null
}

/**
 * When HeadlampRig reads the camera: after everything that moves it (the Rig
 * at 0, Cyberspace TV's camera at 0.5, TvLayer) and before the composer draws
 * the frame at 1. At 0 it read TV's camera a frame late, so the first frame
 * after every cut was shaded for the shot before it (review of #456).
 */
const HEADLAMP_PRIORITY = 0.75

/**
 * The scene's fog, its start and end following the camera's distance from
 * what it looks at (fog.ts fogNear, fogFar), smoothly, never stepping (a
 * switch into or out of WALK eases with the eye's glide, fog.ts stepFog), and
 * the layers' reach set beyond its end (buildZoom.ts nextReach). One Fog for
 * the page, its distances moved in place every frame: a new Fog object would
 * send every fogged material back for its program (three compares the fog by
 * identity), where the distances are uniforms.
 */
function SceneFog(): JSX.Element {
  const fog = useRef<Fog>(null)
  const kept = useRef<FogState>({ view: null, near: 0, far: 0, owed: null })
  const controls = useThree((s) => s.controls) as unknown as { target: Vector3 } | null
  useLayoutEffect(() => {
    // The browser harness reads and sets it, as it reads __rig.
    if (import.meta.env.DEV) (window as unknown as { __fog?: unknown }).__fog = fog.current
  }, [])
  useFrame((state) => {
    const f = fog.current
    if (!f) return
    // The browser harness can pin the fog, to shoot the old one against the new.
    const pin = import.meta.env.DEV ? (window as unknown as { __fogFixed?: [number, number] }).__fogFixed : undefined
    if (pin) {
      f.near = pin[0]
      f.far = pin[1]
    } else {
      // TV's own fog over a walk it shows; WALK's reaches far ahead of the walker (fog.ts WALK_FOG_FAR).
      const view: FogView = useTv.getState().on ? 'tv' : useCyberspace.getState().walking ? 'walk' : 'orbit'
      // A stopped VIEW fly brings the target in close; the distance it drops is owed and fades (ViewFly.ts reachOwed).
      const distance = controls ? state.camera.position.distanceTo(controls.target) + viewRig.reachOwed : 0
      kept.current = stepFog(kept.current, view, distance, performance.now())
      f.near = kept.current.near
      f.far = kept.current.far
    }
    // The layers draw at least as far as the fog's end can be seen from the
    // camera, out at once and in only well inside it: a step is in the black.
    const was = useDrawReach.getState().reach
    const reach = nextReach(was, f.far + state.camera.position.length())
    if (reach !== was) useDrawReach.setState({ reach })
  }, HEADLAMP_PRIORITY)
  return <fog ref={fog} attach="fog" args={[0x000000, fogNear('orbit', 0), fogFar('orbit', 0)]} />
}

/**
 * Keeps the world's headlamp (scene/headlamp.ts) in step: on or off with the
 * View panel's switch, and its reach the camera's distance from what it looks
 * at (the orbit's target, which Cyberspace TV's camera drives too). Two
 * numbers written into the uniforms every headlamp material shares; nothing
 * is allocated and no material is touched.
 */
function HeadlampRig(): null {
  const on = useLayers((s) => s.headlamp)
  // In the commit, before any frame is drawn: a switch saved off never shows one frame on.
  useLayoutEffect(() => { headlampUniforms.uHeadlamp.value = on ? 1 : 0 }, [on])
  const controls = useThree((s) => s.controls) as unknown as { target: Vector3; maxDistance: number } | null
  useFrame((state) => {
    // Lines fade out right at the eye, except in WALK, where the eye is on the avatar and that is how far anything is (scene/nearFade.ts).
    lineFade.on.value = useCyberspace.getState().walking && !followCam.applied && !surveyCam.applied ? 0 : 1
    if (!controls) return
    // A stopped VIEW fly brings the target in close; the reach fades in after it rather than stepping (ViewFly.ts reachOwed).
    headlampUniforms.uHeadlampReach.value = headlampReach(state.camera.position.distanceTo(controls.target) + viewRig.reachOwed, controls.maxDistance)
  }, HEADLAMP_PRIORITY)
  return null
}

/**
 * When LensShift sets the projection: before anything else in the frame. It
 * reads only the covers and the canvas, never the camera's pose, and running
 * first means everything that projects this frame (the target markers, the
 * labels, a tap) sees the projection the frame is drawn with.
 */
const LENS_PRIORITY = -1
/**
 * Time constant of the framing's glide, in seconds: a panel opening, closing
 * or growing slides the picture to its new middle rather than jumping it.
 */
const LENS_TAU = 0.14
const NO_SHIFT = { x: 0, y: 0 }

/**
 * The upright stream's camera (lib/tv/broadcast isPortraitBroadcast): as wide
 * across as the 16:9 stream's camera is from top to bottom (portraitFov), so
 * a shot frames its subject across the narrow frame as it does on the wide
 * one and the tall frame fills with the world above and below. Mounted on
 * that stream alone; everywhere else PortraitFovLens sets the camera's angle
 * (FOV while the screen is as wide as tall or wider; taller than wide, the
 * Settings choice, or the widest the screen allows with none).
 */
function PortraitLens(): null {
  const camera = useThree((s) => s.camera) as PerspectiveCamera
  const width = useThree((s) => s.size.width)
  const height = useThree((s) => s.size.height)
  useLayoutEffect(() => {
    if (!camera.isPerspectiveCamera || !(height > 0)) return
    camera.fov = portraitFov(FOV, width / height)
    camera.updateProjectionMatrix()
  }, [camera, width, height])
  return null
}

/**
 * Frames the orbit's focus in the middle of what the HUD leaves uncovered,
 * in BUILD (arkinox, 2026-10-25: the build cursor sat on the deploy bar's top
 * edge on a phone, with the shard being placed hidden under it).
 *
 * A lens shift, not a camera move (lib/coverBand.ts): the picture slides, the
 * camera and the orbit stay exactly as they are, so a drag turns about the
 * same point and nothing in the world moves. The covers are the overlays that
 * opted in (hooks/useCover.ts), measured outside the frame loop; this only
 * reads them, and they are measured only while the shift is in use
 * (setCoverWatch). Off outside BUILD, in WALK (the eye looks where you face)
 * and on Cyberspace TV, whose picture and stream are composed centred: TV
 * drops the shift at once rather than gliding.
 *
 * It holds still while a finger or the mouse drags the scene (an orbit or a
 * pinch) and glides to wherever the framing should be once the drag lets go:
 * a cover that moves mid-drag (the pad lifting, caught by the next measure up
 * to half a second late) never slides the picture under the finger (review of
 * #505).
 */
function LensShift(): null {
  const shift = useRef({ x: 0, y: 0 })
  // The target, worked out again only when the covers or the canvas change.
  const aim = useRef<{ covers: readonly Cover[]; size: unknown; target: { x: number; y: number } } | null>(null)
  const watched = useRef(false)
  useEffect(() => () => { setCoverWatch(false) }, [])
  // The workshop stops this canvas's frames (frameloop "never"), so the frame
  // below never sees BUILD end under it: stop measuring here while the bench
  // is open, and the next frame after it closes starts again (review of #508).
  const benchOpen = useWorkshop((s) => s.open)
  useEffect(() => { if (benchOpen && watched.current) { watched.current = false; setCoverWatch(false) } }, [benchOpen])
  // The pointers dragging the scene now: down on the canvas, until they lift.
  // On the document in the capture phase, as the walk look listens, so a
  // release over the HUD or one a HUD handler stops still ends the hold.
  const dragging = useRef(new Set<number>())
  const surface = useThree((s) => (s.events.connected as HTMLElement | null | undefined | false) || s.gl.domElement)
  useEffect(() => {
    const held = dragging.current
    const down = (e: PointerEvent): void => { held.add(e.pointerId) }
    const up = (e: PointerEvent): void => { held.delete(e.pointerId) }
    // A mouse release this never heard (let go off the page) must not hold the framing.
    const move = (e: PointerEvent): void => { if (e.pointerType === 'mouse' && e.buttons === 0) held.delete(e.pointerId) }
    const clear = (): void => { held.clear() }
    const doc = surface.ownerDocument
    surface.addEventListener('pointerdown', down)
    doc.addEventListener('pointerup', up, true)
    doc.addEventListener('pointercancel', up, true)
    doc.addEventListener('pointermove', move, true)
    window.addEventListener('blur', clear)
    return () => {
      surface.removeEventListener('pointerdown', down)
      doc.removeEventListener('pointerup', up, true)
      doc.removeEventListener('pointercancel', up, true)
      doc.removeEventListener('pointermove', move, true)
      window.removeEventListener('blur', clear)
      held.clear()
    }
  }, [surface])
  useFrame((state, dt) => {
    const cam = state.camera as PerspectiveCamera
    if (!cam.isPerspectiveCamera) return
    const { width, height, left, top } = state.size
    const tv = useTv.getState().on || isBroadcast()
    // BUILD, and the tour's chest shot, which frames the chest in the same band (useTutorialCam shot).
    const on = !tv && (useBuilder.getState().active || useTutorialCam.getState().shot !== null) && !useCyberspace.getState().walking
    if (on !== watched.current) { watched.current = on; setCoverWatch(on) }
    let target = NO_SHIFT
    if (on) {
      const covers = readCovers()
      const a = aim.current
      if (a && a.covers === covers && a.size === state.size) target = a.target
      else {
        // The covers are in viewport pixels; the band is in the canvas's.
        const local = left === 0 && top === 0 ? covers : covers.map((c) => ({ edge: c.edge, box: { left: c.box.left - left, top: c.box.top - top, right: c.box.right - left, bottom: c.box.bottom - top } }))
        target = lensShift(width, height, uncoveredBand(width, height, local))
        aim.current = { covers, size: state.size, target }
      }
    }
    // The Voidsiren raised at a chest or a door: that is seen beside it, or in its arch (lockFrame.ts).
    if (!tv) target = lockShift(cam, state.size) ?? target
    // The Region Marker's size survey: the region framed in what the place card leaves uncovered (scene/surveyCam.ts).
    if (!tv && surveyCam.band) target = lensShift(width, height, surveyCam.band)
    const s = shift.current
    if (tv) { s.x = 0; s.y = 0 } else stepShift(s, target, dt, LENS_TAU, dragging.current.size > 0)
    applyLensShift(cam, width, height, s)
  }, LENS_PRIORITY)
  return null
}

/**
 * Orbit around the cursor, with the axis views as snap-backs.
 *
 * Free orbit and the 90° axis remapping are both worth having and they do
 * different jobs: orbit is for looking, the 90 degree turn (the arrow keys) is for recovering a precise,
 * axis-aligned view once you have finished looking. So changing `view` does not
 * merely remap the axes, it also returns the camera to straight-on.
 */
/**
 * The WALK camera's distance from the avatar's eye (walkEyeRig.ts), in render
 * cells: as good as at it, and far enough off it that the orbit still has a
 * direction to turn about.
 */
const WALK_EYE = 0.001
/** Scratch for the eye's line of sight, so the frame loop allocates nothing. */
const walkDir = new Vector3()
/**
 * Where a fall's up (lib/walkEye.ts walkFallUp: cyberspace +Y unless the view
 * is turned) points in the render frame of a view: worked out once per view
 * and axis, for a fall.
 */
let upFor: { view: Quaternion | null; axis: AxisName; sign: 1 | -1; dir: [number, number, number] } = { view: null, axis: 'y', sign: 1, dir: [0, 1, 0] }
function renderUp(view: Quaternion, axis: AxisName, sign: 1 | -1): [number, number, number] {
  if (upFor.view !== view || upFor.axis !== axis || upFor.sign !== sign) {
    const d = renderDirection(viewAxes(view), axis)
    upFor = { view, axis, sign, dir: [d[0] * sign, d[1] * sign, d[2] * sign] }
  }
  return upFor.dir
}

/** stepFloor's point out of the step WALK: none, so it forgets its last lift. */
const NO_LEAD: readonly [number, number, number] = [0, 0, 0]

/** Each cyberspace axis's render direction in `view`, kept for the last view asked: fluid WALK's eye offset (walkGlide) is by cyberspace axis. */
let glideFor: { view: Quaternion | null; x: [number, number, number]; y: [number, number, number]; z: [number, number, number] } = { view: null, x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }
function glideAxes(view: Quaternion): typeof glideFor {
  if (glideFor.view !== view) {
    const axes = viewAxes(view)
    const d = (a: AxisName): [number, number, number] => { const v = renderDirection(axes, a); return [v[0], v[1], v[2]] }
    glideFor = { view, x: d('x'), y: d('y'), z: d('z') }
  }
  return glideFor
}

/**
 * Turn `v` (render space, through `axes`) by `rad` about the cyberspace
 * vector `axis` (unit), right-handed in cyberspace's own components, as
 * store/useWalk.ts measures a carried turn (Rodrigues).
 */
function turnAbout(v: Vector3, axes: ViewAxes, axis: readonly number[], rad: number): void {
  const basis = [axes.right, axes.up, axes.out]
  const r = [v.x, v.y, v.z]
  const c = [0, 0, 0]
  for (let i = 0; i < 3; i++) c[AXIS_SLOT[basis[i].axis]] += basis[i].dir * r[i]
  const k = axis, cos = Math.cos(rad), sin = Math.sin(rad)
  const dot = k[0] * c[0] + k[1] * c[1] + k[2] * c[2]
  const x = [k[1] * c[2] - k[2] * c[1], k[2] * c[0] - k[0] * c[2], k[0] * c[1] - k[1] * c[0]]
  const o = [0, 1, 2].map((q) => c[q] * cos + x[q] * sin + k[q] * dot * (1 - cos))
  v.set(basis[0].dir * o[AXIS_SLOT[basis[0].axis]], basis[1].dir * o[AXIS_SLOT[basis[1].axis]], basis[2].dir * o[AXIS_SLOT[basis[2].axis]])
}

/** A cyberspace axis's slot in an x, y, z triple. */
const AXIS_SLOT: Record<AxisName, 0 | 1 | 2> = { x: 0, y: 1, z: 2 }

/** OrbitControls as spendCoast needs it. */
interface Coasting { enableDamping: boolean; update: () => void }

/**
 * Spend what is left of the controls' coast (their damping) at once: one
 * update with no damping applies the rest of the turn and zeroes it, so the
 * turn a touch's first finger began does not go on under OrbitUndo's way
 * back (lib/cameraFollow.ts).
 */
function spendCoast(c: Coasting): void {
  const damping = c.enableDamping
  c.enableDamping = false
  c.update()
  c.enableDamping = damping
}

/** RECALL's camera as it stood when it was pressed, kept until the frame's end, when your eye is known (followCam.ts recall). */
const recallFrom = { asked: false, near: false, pos: new Vector3(), quat: new Quaternion() }
/** Your up this frame, for the camera behind you. */
const followUp = new Vector3(0, 1, 0)
/** How far off the black behind a cut-away block stands, in cells: past any tunnel, short of the sky. */
const ROCK_FAR = 60
/** The black behind takes no taps. */
const noTap = (): void => {}

/** Exported for the test that the black sun stands on the reticle at load (scene/__tests__/blackSunCentred.test.tsx). */
/** Whether the chase camera has widened the view (Rig's frame, lib/ships/ground/ride.ts chaseStep), to give the lens its own angle back. */
let chaseWidened = false

export function Rig(): JSX.Element {
  const view = useCyberspace((s) => s.view)
  const genesisId = useCyberspace((s) => s.genesisId)
  const focusPubkey = useCyberspace((s) => s.focusPubkey())
  // All three axes: a focus that moves along y or z alone is a change of focus too (review of #635, B1).
  const focusPoint = useCyberspace((s) => (s.focus ? `${s.focus.position.x},${s.focus.position.y},${s.focus.position.z}` : ''))
  // Scrubbing the chain moves the anchor along history. A step within the fly
  // bound glides there the way a hyperspace click does, and a step too far to
  // fly cuts, but neither touches the orbit you have chosen: re-framing
  // straight-on at START_DISTANCE on every step threw away the angle the user
  // was looking from, which is what made scrubbing a spectated chain snap.
  const exploreIndex = useCyberspace((s) => s.exploreIndex)
  const prevDeps = useRef<{ view: unknown; genesisId: unknown; focusPubkey: unknown; focusPoint: string; exploreIndex: number | null } | null>(null)
  // Whether the last change of focus also moved the anchor, read off the
  // store change itself (the subscription below), which is the one place
  // that can tell "VIEW began where you stand" from "VIEW began somewhere
  // else and a frame has already rendered it".
  const focusMovedAnchor = useRef(true)
  useEffect(() => useCyberspace.subscribe((st, prev) => {
    if (st.focus === prev.focus) return
    focusMovedAnchor.current = !(st.anchor.x === prev.anchor.x && st.anchor.y === prev.anchor.y && st.anchor.z === prev.anchor.z && st.anchorPlane === prev.anchorPlane)
  }), [])
  // What the last rendered frame was anchored on. A chain step is judged
  // against this, not against the last effect run: a spectated chain arriving
  // moves the anchor (and can change plane) without any effect firing.
  const lastSeen = useRef<{ anchor: Position; plane: number; scaleExp: number } | null>(null)
  // The frame before the anchor last changed, and the frame after. A frame can
  // render between the store update and this effect, in which case lastSeen
  // already shows the new anchor and the old one is here.
  const lastChange = useRef<{ from: { anchor: Position; plane: number; scaleExp: number }; to: { anchor: Position; plane: number; scaleExp: number } } | null>(null)
  const controls = useRef<{
    object: { position: Vector3 }
    target: Vector3
    update: () => void
    minDistance: number
    maxDistance: number
    enableZoom: boolean
    enableRotate: boolean
    autoRotate: boolean
  } | null>(null)
  // WALK's first person (store/useWalk.ts): whether the last frame was
  // walking, and the eye's glide into the avatar or back out of it, as
  // distances from the target. `outTo` is the orbit distance WALK was
  // entered from, which is where leaving it puts the camera back.
  const walkWas = useRef(false)
  // WALK's look direction, from the eye outward to the camera: kept between
  // frames so only the walker's own turning changes it.
  const walkLook = useRef<Vector3 | null>(null)
  // `mixFrom` is how far onto the avatar's eye the glide starts (eyeMix), so
  // a WALK left and entered again mid-glide carries on from where it was.
  const eye = useRef<{ from: number; to: number; t0: number; mixFrom: number } | null>(null)
  const outTo = useRef(START_DISTANCE)
  // The avatar's eye (walkEyeRig.ts): the orbit's target is the walker's
  // point plus `eyeShift`, which is the eye's offset times `eyeMix`, 0 out of
  // WALK and 1 in it, glided between with the camera's distance.
  const eyeRig = useMemo(() => new WalkEyeRig(), [])
  const eyeShift = useRef(new Vector3())
  const eyeMix = useRef(0)
  const eyeVec = useMemo(() => new Vector3(), [])
  const eyeFwd = useMemo(() => new Vector3(), [])
  // VIEW behind you (followCam.ts): the room behind, the drag that lets go of you and what is left of it for the
  // free camera, the pose the last frame drew (for the free camera to go on from) and the way you faced (for RECALL).
  const room = useMemo(() => new FollowRoom(), [])
  const leaveDrag = useMemo(() => new FollowDrag(), [])
  const carried = useRef<{ id: number; x: number; y: number; dx: number; dy: number } | null>(null)
  const behind = useRef<{ pos: Vector3; aim: Vector3; distance: number; valid: boolean }>({ pos: new Vector3(), aim: new Vector3(), distance: 0, valid: false })
  const leaveShift = useRef(new Vector3())
  // The camera as last drawn from behind you, from the point it stands on; and the glide out of it near a well.
  const drawn = useMemo(() => ({ valid: false, pos: new Vector3(), quat: new Quaternion() }), [])
  const freeGlide = useMemo(() => new FreeGlide(), [])
  useEffect(() => () => { useFollowView.setState({ outside: false, away: false }) }, [])
  const faced = useRef<{ view: Quaternion; look: Vector3 } | null>(null)
  const pinchFrom = useRef<number | null>(null)
  const rockRef = useRef<Mesh>(null)

  // The camera always travels with the cursor (lib/cameraFollow.ts): it moves
  // by exactly what the follow point moves, so the angle you chose stays and
  // the keys keep their screen directions. It used to stop following once
  // you orbited and only turn to watch the cursor, which near Y- spun the
  // view half a turn (arkinox, 2026-12-03).
  const smooth = useRef(new Vector3())
  /** The target as the last frame left it: how far the walk itself moved it this frame (groundWellFollows). */
  const lastTarget = useRef(new Vector3(NaN, NaN, NaN))
  const prevOrigin = useRef<Position | null>(null)
  /** Where your gibson was drawn last frame, from prevOrigin: without the height of a jump or a fall, or what carries you. */
  const stood = useRef(new Vector3())
  const prevScale = useRef(-1)
  // Seconds of stretched follow left in a hyperspace fly-to, and the frame
  // the previous focus effect saw, so the next one can tell a move within
  // the same view from a change of subject.
  const glideLeft = useRef(0)
  // The camera's offset from its target as last drawn. A cut that keeps the
  // orbit reads it from here rather than from the controls at effect time: by
  // then the frame loop's origin shift has moved camera and target by the
  // whole change of anchor, and for a far change (another avatar, a universe
  // away at 2^0) both sit at the same astronomical coordinate with their
  // 26-unit difference gone to double precision. OrbitControls clamped that
  // zero offset to its minimum distance straight overhead: the avatar seen
  // from two units above, looking down.
  const lastOffset = useRef(new Vector3(0, 0, START_DISTANCE))
  // The orbit to land a cut with: the one the camera had, unless it has
  // collapsed, in which case the standard framing distance straight on.
  const keptOffset = (): Vector3 => (lastOffset.current.lengthSq() >= 1 ? lastOffset.current.clone() : new Vector3(0, 0, START_DISTANCE))

  // A /demo step's own camera (DemoScene.distance and faceFrom; useDemo
  // tourCamera): the step's camera, the distance owed back when the tour
  // moves on, and the move still to make (demo/tourDistance.ts).
  const tourCam = useMemo(() => new TourCameraState(), [])
  useEffect(() => {
    const check = (d: ReturnType<typeof useDemo.getState>): void => { tourCam.step(d.active ? d.camera : null, lastOffset.current.length()) }
    check(useDemo.getState())
    return useDemo.subscribe(check)
  }, [tourCam])
  // The first-arrival tutorial's idle orbit spin around the cursor (feedback
  // item 14); off for everyone else, so the controls are untouched.
  const tutorialSpin = useTutorialCam((s) => s.spin)
  // The tutorial's framed hop (useTutorialCam frame): the shot under way,
  // and whether the last frame was framing one.
  const frameShot = useRef<{ frame: HopFrame; t0: number; from: Orbit; to: Orbit } | null>(null)
  // The chest shot's centre, size and front, worked out once per shot, render frame and view (useTutorialCam shot), not every frame.
  const shotHold = useRef<{ shot: TutorialShot; ox: bigint; oy: bigint; oz: bigint; scaleExp: number; axes: unknown; t: [number, number, number]; radius: number; front: Vector3 } | null>(null)
  const framing = useRef(false)
  const sideVec = useMemo(() => new Vector3(), [])
  const turnVec = useMemo(() => new Vector3(), [])
  // The player took the camera (OrbitControls starts on a drag, a pinch and
  // the wheel alike): the tutorial's shots stand down and leave it with them.
  useEffect(() => {
    const c = controls.current as unknown as { addEventListener?: (t: string, f: () => void) => void; removeEventListener?: (t: string, f: () => void) => void } | null
    const standDown = (): void => { clearTutorialZoom(); setTutorialFrame(null); setTutorialRestore(null) }
    c?.addEventListener?.('start', standDown)
    return () => c?.removeEventListener?.('start', standDown)
  }, [])
  // The rig re-framed on its own (a cut or a straight-on reframe): the step's
  // camera comes back only when the view has just arrived at the step's own
  // place. A block landing late reframed straight on, which put the camera on
  // the far side of Earth from it (arkinox, 2026-10-27); but a stop tapped
  // elsewhere, or a reframe while the view was already there, keeps the
  // visitor's own pinch and angle (review of #523).
  const reposeTour = (arrived: boolean): void => {
    const s = useCyberspace.getState()
    tourCam.reframed(arrived, s.focus?.position ?? null, s.position)
  }

  // Re-framed on an axis snap and on a respawn. A respawn moves the render
  // origin home in one step, and the per-frame shift below would faithfully
  // carry the camera the same distance, which is the whole width of the axis:
  // the avatar would be at the origin and the camera 10^20 cells away. Treating
  // it as a fresh frame, like a zoom, is what puts you back at your spawn.
  useEffect(() => {
    const c = controls.current
    if (!c) return
    const s = useCyberspace.getState()
    const before = prevDeps.current
    prevDeps.current = { view, genesisId, focusPubkey, focusPoint, exploreIndex }
    // The view arrived somewhere new in this change (for the tour's camera).
    const arrived = before === null || before.focusPubkey !== focusPubkey || before.focusPoint !== focusPoint
    // A chain step: only the explored index changed. Keep the orbit. Near
    // enough, the per-frame origin shift below carries the camera into the
    // new frame still looking at the old action and the stretched follow
    // eases it onto the new one; too far, cut to the new action with the
    // same offset from it that the camera had from the old.
    const stepOnly = before !== null && before.view === view && before.genesisId === genesisId &&
      before.focusPubkey === focusPubkey && before.focusPoint === focusPoint && before.exploreIndex !== exploreIndex
    const trace = (branch: string, extra: Record<string, unknown> = {}): void => {
      if (import.meta.env.DEV) (window as unknown as { __rigLast?: unknown }).__rigLast = { branch, stepOnly, before, exploreIndex, seenPlane: seen?.plane, plane: s.anchorPlane, seenScale: seen?.scaleExp, scale: s.scaleExp, ...extra }
    }
    const same = (a: { anchor: Position; plane: number; scaleExp: number }): boolean =>
      a.anchor.x === s.anchor.x && a.anchor.y === s.anchor.y && a.anchor.z === s.anchor.z && a.plane === s.anchorPlane && a.scaleExp === s.scaleExp
    // Where the camera was looking before this step: the last frame if it has
    // not rendered the new anchor yet, else the frame before the change.
    const last = lastSeen.current
    const seen = last === null ? null : !same(last) ? last : (lastChange.current !== null && same(lastChange.current.to) ? lastChange.current.from : null)
    if (stepOnly && seen !== null) {
      // The plane is not part of the frame: the axes come from the camera and
      // the origin from the anchor, so a hop that lands in the other plane
      // has the same continuous path as any other and glides. Only its
      // content swaps under the camera.
      const sameFrame = seen.scaleExp === s.scaleExp
      const cells = sameFrame ? Math.max(
        Math.abs(cellDelta(s.anchor.x, seen.anchor.x, s.scaleExp)),
        Math.abs(cellDelta(s.anchor.y, seen.anchor.y, s.scaleExp)),
        Math.abs(cellDelta(s.anchor.z, seen.anchor.z, s.scaleExp)),
      ) : Infinity
      trace(cells === 0 ? 'step-none' : cells < GLIDE_MAX_CELLS ? 'step-glide' : 'step-cut', { cells, sameFrame })
      if (cells === 0) return
      if (cells < GLIDE_MAX_CELLS) {
        glideLeft.current = GLIDE_SECONDS
        return
      }
      const offset = keptOffset()
      const [x, y, z] = s.cursorOffset()
      glideLeft.current = 0
      viewRig.reset(true)
      smooth.current.set(x, y, z)
      c.target.copy(smooth.current)
      c.object.position.copy(smooth.current).add(offset)
      prevOrigin.current = null
      c.update()
      reposeTour(arrived)
      return
    }
    // A change of focus at the same zoom: a stop clicked from another, RETURN
    // to the avatar, a shard picked from the panel. Keep the orbit, exactly as
    // a chain step does: near enough, the per-frame origin shift below
    // carries the camera into the new frame still looking at the old point
    // and the stretched follow eases it onto the new one, which is the fly;
    // too far, cut to the new point with the same offset the camera had from
    // the old. This used to demand that hyperspace owned the view on both
    // sides of the change and that the zoom had not moved since the LAST
    // focus, so a stop clicked after any wheel zoom re-framed straight on
    // at the default distance instead: the scene jumped and the click read
    // as having gone nowhere. `seen` is frame-accurate, so a zoom in between
    // no longer disqualifies the fly; only a zoom in the same change does.
    // A change of spectated identity is not a change of focus: the two
    // avatars are a universe apart and there is no orbit worth keeping, so
    // SPECTATE and RETURN re-frame straight on, as boot does.
    const focusOnly = before !== null && before.view === view && before.genesisId === genesisId &&
      before.exploreIndex === exploreIndex && before.focusPubkey === focusPubkey && before.focusPoint !== focusPoint
    // VIEW's fly re-anchored the view on where it has flown (scene/ViewFly.ts):
    // the camera is already there and the per-frame origin shift carries it,
    // so there is nothing to glide to and no follow to change. Only when the
    // focus now is the very one that re-anchor made.
    const flyMoved = takeFlyReanchor(s.focus)
    if (focusOnly && flyMoved) {
      trace('focus-fly')
      return
    }
    // A focus that begins or ends where the scene already stands: VIEW
    // turned on or off at your head, which anchors the view exactly where you
    // are. Nothing moved, so the camera stays exactly as it was, orbit and
    // all; a zoom VIEW's end restores is carried by the frame loop below
    // like any other zoom. It used to fall through to the re-frame whenever
    // no move had been seen yet, snapping the camera straight on (arkinox,
    // 2026-10-13: "when I activate the View button, it switches my camera").
    if (focusOnly && !focusMovedAnchor.current) {
      trace('focus-in-place')
      return
    }
    if (focusOnly && seen !== null && seen.scaleExp === s.scaleExp) {
      const cells = Math.max(
        Math.abs(cellDelta(s.anchor.x, seen.anchor.x, s.scaleExp)),
        Math.abs(cellDelta(s.anchor.y, seen.anchor.y, s.scaleExp)),
        Math.abs(cellDelta(s.anchor.z, seen.anchor.z, s.scaleExp)),
      )
      trace(cells === 0 ? 'focus-none' : cells < GLIDE_MAX_CELLS ? 'focus-glide' : 'focus-cut', { cells })
      if (cells === 0) return
      if (cells < GLIDE_MAX_CELLS) {
        glideLeft.current = GLIDE_SECONDS
        return
      }
      const offset = keptOffset()
      const [x, y, z] = s.cursorOffset()
      glideLeft.current = 0
      viewRig.reset(true)
      smooth.current.set(x, y, z)
      c.target.copy(smooth.current)
      c.object.position.copy(smooth.current).add(offset)
      prevOrigin.current = null
      c.update()
      reposeTour(arrived)
      return
    }
    // In WALK, and your gibson is where the last frame drew it, on the ground or in the air: a chain of its own has begun under you (its first moves landing,
    // which move the anchor as well), and there is nothing to frame. The per-frame origin shift below carries the camera; a
    // cut here lost it the frame it carries from, and the eye stood as far off as the walk had come (a ship ten seconds
    // out: 200 gibsons) and eased back for over a second.
    if (s.walking && before !== null && before.view === view && before.focusPubkey === focusPubkey && prevOrigin.current && prevScale.current === s.scaleExp) {
      const by = originShift(prevOrigin.current, alignedOrigin(s.anchor, s.scaleExp), s.scaleExp, s.axes())
      const to = s.cursorOffset()
      if (stood.current.toArray().every((v, i) => Math.abs(v + by[i] - to[i]) < SAME_PLACE_CELLS)) { trace('walk-in-place'); return }
    }
    trace('reframe')
    glideLeft.current = 0
    viewRig.reset()
    const [x, y, z] = s.cursorOffset()
    smooth.current.set(x, y, z)
    c.target.copy(smooth.current)
    c.object.position.set(x, y, z + startDistance(interestSphere(s.focus, s.scaleExp) !== null, (c.object as { fov?: number }).fov))
    prevOrigin.current = null
    c.update()
    reposeTour(arrived)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, genesisId, focusPubkey, focusPoint, exploreIndex])

  useEffect(() => {
    if (!import.meta.env.DEV) return
    ;(window as unknown as { __rig?: unknown }).__rig = () => {
      const c = controls.current
      return c ? { position: c.object.position.toArray(), target: c.target.toArray() } : null
    }
  }, [])

  // WALK's look is the rig's own (lib/walkLook.ts): a drag on the scene, by
  // mouse, finger or pen, is spent on the line of sight below, at a gain set
  // per screen width. OrbitControls turns nothing in WALK; it scaled a drag
  // by the screen's height and lost most of it (arkinox, 2026-10-23: "it
  // takes wayyyy to much dragging to look around while in WALK mode").
  // One pointer on the scene at a time, as OrbitControls had it: a second
  // finger on the scene ends the turn rather than jumping it. A finger
  // holding a pad key is not on the scene, so a thumb can walk while the
  // other looks; that is why this does not ask for the primary pointer.
  const surface = useThree((s) => (s.events.connected as HTMLElement | null | undefined | false) || s.gl.domElement)
  useEffect(() => {
    let held: { id: number; x: number; y: number } | null = null
    // Where the pointer that may let go of you last was: a captured mouse says only how far it moved.
    let at = { x: 0, y: 0 }
    const down = (e: PointerEvent): void => {
      carried.current = null
      // Behind you in VIEW a drag on the scene lets go of you (owner, 2026-12-21); it never turns you.
      if (following()) { leaveDrag.down(e.pointerId, e.clientX, e.clientY, e.pointerType === 'mouse'); at = { x: e.clientX, y: e.clientY }; return }
      // The same pointer down again means its release was missed: a new drag.
      if (held && e.pointerId !== held.id) { walkLookPointerDone(held.id); held = null; return }
      if (!useCyberspace.getState().walking || (e.pointerType === 'mouse' && e.button !== 0)) return
      held = { id: e.pointerId, x: e.clientX, y: e.clientY }
    }
    const move = (e: PointerEvent): void => {
      const c = carried.current
      if (c && c.id === e.pointerId) {
        // The drag that let go of you goes on as the free camera's orbit, with no second press.
        // A bare move that goes nowhere is the browser's own (lib/followDrag.ts bare).
        if (e.pointerType === 'mouse' && e.buttons === 0) { if (e.clientX !== c.x || e.clientY !== c.y) carried.current = null; return }
        // Still captured (looking round yourself until you land): it says only how far it moved.
        const captured = e.pointerType === 'mouse' && mouseLocked()
        c.dx += captured ? e.movementX ?? 0 : e.clientX - c.x; c.dy += captured ? e.movementY ?? 0 : e.clientY - c.y
        c.x = e.clientX; c.y = e.clientY
        return
      }
      if (following()) {
        const locked = e.pointerType === 'mouse' && mouseLocked()
        const dx = locked ? e.movementX ?? 0 : e.clientX - at.x, dy = locked ? e.movementY ?? 0 : e.clientY - at.y
        if (e.pointerType === 'mouse' && e.buttons === 0) { leaveDrag.bare(dx, dy, locked); return }
        if (!locked) at = { x: e.clientX, y: e.clientY }
        if (!leaveDrag.move(e.pointerId, dx, dy, holding() || steerNow() !== 0 || shipThumb.on)) return
        // The right button's drag is the free camera's pan, which hears it for itself (ViewFly.ts).
        // Mid-ride or mid-jump it only looks round you, and lets go if it is still held as you land (store/viewToggle.ts letGo).
        const own = (e.buttons & 2) === 0
        if ((letGo(null, own) || followLook.asked) && own) carried.current = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, dy: 0 }
        return
      }
      if (!held || e.pointerId !== held.id) return
      // A release this listener never heard (the button let go off the page)
      // must not leave a bare mouse turning the view.
      if (!useCyberspace.getState().walking || (e.pointerType === 'mouse' && (e.buttons & 1) === 0)) { walkLookPointerDone(held.id); held = null; return }
      // One finger turns at a time: a finger holding a TERRAIN button and dragging may be turning too (terrain/holdLook.ts).
      walkLookByPointer(held.id, e.clientX - held.x, e.clientY - held.y)
      held.x = e.clientX
      held.y = e.clientY
    }
    const up = (e: PointerEvent): void => {
      if (carried.current?.id === e.pointerId) carried.current = null
      // A click with the mouse free, no drag: the mouse is captured again, as a click in GO does (terrain/TerrainView.tsx).
      if (leaveDrag.up(e.pointerId) && e.type === 'pointerup' && e.pointerType === 'mouse' && e.button === 0 && following() && lockWanted() && !mouseLocked()) recapture()
      if (held && e.pointerId === held.id) { walkLookPointerDone(held.id); held = null }
    }
    surface.addEventListener('pointerdown', down)
    // On the document, as OrbitControls listens: the drag keeps turning when
    // it passes over the HUD, until the pointer lifts. In the capture phase,
    // so no HUD handler that stops a release can strand the drag.
    const doc = surface.ownerDocument
    doc.addEventListener('pointermove', move, true)
    doc.addEventListener('pointerup', up, true)
    doc.addEventListener('pointercancel', up, true)
    return () => {
      surface.removeEventListener('pointerdown', down)
      doc.removeEventListener('pointermove', move, true)
      doc.removeEventListener('pointerup', up, true)
      doc.removeEventListener('pointercancel', up, true)
    }
  }, [surface])
  // The scene's touches and the mouse's right or Shift drag, to VIEW's fly
  // and the camera's pan (scene/ViewFly.ts).
  useFlyTouches(surface)
  // The camera as the offset reads it, gathered once so the frame allocates nothing.
  const rigCam = useMemo<RigCamera>(() => ({ position: new Vector3(), target: new Vector3(), quaternion: new Quaternion(), fov: FOV, heightPx: 1 }), [])
  // A second finger a beat after the first takes back the first finger's
  // turn (lib/cameraFollow.ts OrbitUndo; arkinox, 2026-12-03).
  const orbitUndo = useMemo(() => new OrbitUndo(), [])
  // A pinch decided late catches up over a few frames (lib/cameraFollow.ts DollyEase).
  const dollyEase = useMemo(() => new DollyEase(), [])
  const pressed = (): number => panGesture.fingers + (sceneMouse.down ? 1 : 0)
  // The frame's target, with the offset added (viewRig.apply).
  const aimAt = useMemo(() => new Vector3(), [])
  // Scratch for drag-to-steer's orbit (lib/viewFly.ts steerBy): nothing allocated per frame.
  const steerVec = useMemo(() => new Vector3(), [])
  const steerSph = useMemo(() => new Spherical(), [])

  useFrame((state, dt) => {
    // LOOK's turn round a ground vehicle undone first, as it was applied last (lib/ships/rideLook.ts); then the test
    // course's camera (scene/trackRide.ts, ?track=1 on a preview): the rig's frame is its own.
    // The size survey's picture, taken last in the frame, given back first (scene/surveyCam.ts).
    surveyCamRestore(state.camera)
    rideLookRestore(state.camera)
    trackRestore(state.camera)
    const c = controls.current
    if (!c) return
    // Your eye's camera, from behind you in VIEW (followCam.ts), then as the rig left it, before a gravity well's
    // turn of it (wellRoll.ts).
    freeGlide.restore(state.camera)
    drawn.valid = followCam.applied
    if (drawn.valid) { drawn.pos.copy(state.camera.position).sub(smooth.current); drawn.quat.copy(state.camera.quaternion) }
    followCam.restore(state.camera)
    unturnCamera(state.camera)
    unOrbitCamera(state.camera)
    unrollCamera(state.camera)
    if (following()) {
      // Two fingers dragging the scene let go of you as one does; spreading or closing, they set how far behind you the
      // camera is, and let go of you past the farthest.
      const spread = panGesture.pinching ? panGesture.spreadNow : 0
      if (panGesture.panning && panGesture.fingers === 2) letGo()
      else if (spread > 0 && pinchFrom.current) { if (!zoomFollow(pinchFrom.current / spread)) letGo() }
      pinchFrom.current = spread > 0 ? spread : null
    } else pinchFrom.current = null
    // A drag begun in the air or on a ride: lets go once you have landed if it is still held, forgotten once it is not.
    letGoLanded(carried.current !== null)
    // What the look and the follow may spend this frame: after a stall, a few
    // frames' worth, so the turn the mouse made meanwhile and the catch-up
    // to where you are go in over the next frames, not in one. The same tick
    // moves the walk's clock (walkNow), which the walk, the fall and a jump
    // read below (lib/stallDt.ts). Once a frame, first.
    const handDt = dt > 0 ? tickWalkClock() : 0
    // Drag-to-steer: a drag on a held Forward or Back fly button orbits the
    // camera about its target by the drag (lib/viewFly.ts), the way a drag on
    // open scene would. Applied before anything reads the orbit, so the frame
    // keeps the new angle; OrbitControls.update at the end derives its spherical
    // from the camera's position, so moving it here sticks.
    // Anything pressed on the scene is already turning the camera: the
    // button's drag (a resting thumb's wobble) is drained and not spent
    // (ViewFly.ts steerToSpend; arkinox, 2026-11-12).
    const drag = carried.current
    if (drag && following()) {
      // Not let go of you yet: the drag turns the camera about you (followCam.ts lookRound), as it will the free one.
      const k = (2 * Math.PI) / Math.max(1, state.size.height)
      followLook.yaw += drag.dx * k
      followLook.pitch += drag.dy * k
      drag.dx = drag.dy = 0
    }
    const steer = steerToSpend() ?? (drag && (drag.dx !== 0 || drag.dy !== 0) ? { dx: drag.dx, dy: drag.dy } : null)
    if (drag) { drag.dx = 0; drag.dy = 0 }
    if (steer) {
      steerVec.copy(c.object.position).sub(c.target)
      steerSph.setFromVector3(steerVec)
      const k = (2 * Math.PI) / Math.max(1, state.size.height)
      steerSph.theta -= steer.dx * k
      steerSph.phi = Math.max(0.02, Math.min(Math.PI - 0.02, steerSph.phi - steer.dy * k))
      steerSph.makeSafe()
      steerVec.setFromSpherical(steerSph)
      c.object.position.copy(c.target).add(steerVec)
    }
    // In flight, a turn since the last frame (OrbitControls between frames,
    // the steer above) turns the camera in place, not about the view's
    // centre out in front (ViewFly.ts pivot; arkinox, 2026-11-12). The
    // tutorial's auto-rotate is the camera's own turn, not a hand's.
    viewRig.pivot(c.object.position, c.target, smooth.current, !c.autoRotate)
    // Fluid WALK (store/walkFluid.ts) takes its frame first: a crossing moves
    // the anchor (the cursor) and can start a fall. Then GRAVITY's fall
    // (store/useWalk.ts): it can land, which moves the cursor read below.
    // Last, the walker drawn on the surface under it, wherever the fall and
    // the smooth position left it (groundFluid).
    // First of all, the ride (store/useWalk.ts tickRide): the moving
    // shards' walls go to where this frame draws them, and a walker riding
    // one goes with it, before fluid WALK and the fall read either. Its
    // moment is this frame's own reading of the world clock, the very one
    // every moving object is drawn by (scene/animMotion.ts AnimGroups reads
    // the same reading, kept for the frame): the walls and the drawn never
    // stand at two moments.
    const viewWas = useCyberspace.getState().view
    // Held while the Region Marker's size survey holds the camera (scene/surveyCam.ts): the walk steps in render cells,
    // and out at the survey's 2^x scales a step, a fall or a well's pull would go that many gibsons. Nothing moves you
    // under the card; the walk takes up again where it was once the camera is home.
    if (!surveyCam.engaged) {
      tickRide(readClock(state.clock, state.clock.elapsedTime).t)
      tickFluid()
      tickFall()
      groundFluid()
      // A footstep, if one is due: WALK under GRAVITY, on the ground, moving (store/footsteps.ts).
      footstepFrame()
    }
    // The view turned in this frame (a Mossweave face took you, a corner rolled you: store/mossCaught.ts). The camera
    // below is the new view's, so the scene must be too, in this very frame: left to React's own time it is drawn once
    // more as the old view had it, and for one frame the whole world is seen a quarter turn off, from far away (the
    // owner, 2026-12-26: "i feel like the camera freaks out because of the collision").
    if (useCyberspace.getState().view !== viewWas) flushSync(() => {})
    // So does the camera's offset from its orbit (ViewFly.ts): VIEW's fly
    // glides the view along the line of sight while the cursor waits, the
    // pan takes its frame, and a fly at rest long enough lands the cursor,
    // which moves the cursor read below.
    rigCam.position.copy(c.object.position)
    rigCam.target.copy(c.target)
    rigCam.quaternion.copy(state.camera.quaternion)
    rigCam.fov = (state.camera as { fov?: number }).fov ?? FOV
    rigCam.heightPx = state.size.height
    viewRig.before(rigCam, dt)
    // A fly glides by the offset, not the follow: no stretched glide under it.
    if (viewRig.flying) glideLeft.current = 0
    const s = useCyberspace.getState()
    // A pan's fingers drifting apart never zoom, and two fingers that have
    // not yet shown a pan or a pinch do not zoom either: a pinch, once it
    // shows, catches up with the spread (lib/viewCamera.ts PanGesture).
    const zoomWas = c.enableZoom
    c.enableZoom = !s.walking && !panGesture.panning && !panGesture.undecided
    // A finger held still in VIEW aims the tap (ViewTapLayer): the camera stands still while it slides the ghost.
    const rotate = !s.walking && !viewTapAiming()
    if (c.enableRotate !== rotate) c.enableRotate = rotate
    // A pinch decided late: its first move carries the whole spread since the
    // fingers landed, which goes in over a few frames (lib/cameraFollow.ts DollyEase).
    if (!zoomWas && c.enableZoom && panGesture.pinching) dollyEase.arm()
    else if (!panGesture.pinching) dollyEase.disarm()
    if (dollyEase.busy) {
      const d = c.object.position.distanceTo(c.target)
      const want = dollyEase.step(d, dt)
      if (d > 0 && want !== d) c.object.position.sub(c.target).multiplyScalar(want / d).add(c.target)
    }
    // Two fingers on the scene, the second a beat after the first: the first
    // finger's turn meanwhile is taken back (lib/cameraFollow.ts OrbitUndo).
    // The controls' own coast from that turn is spent first (an update with
    // no damping applies what is left of it and zeroes it), so it does not
    // go on turning under the way back.
    if (panGesture.takeUndo() && !s.walking) {
      spendCoast(c as unknown as Coasting)
      orbitUndo.begin(lastOffset.current.copy(c.object.position).sub(c.target))
    }
    if (orbitUndo.active && (s.walking || eye.current)) orbitUndo.cancel()
    orbitUndo.step(c.object.position, c.target, dt)
    lastOffset.current.copy(c.object.position).sub(c.target)
    // The turn to take back to, as it stood with no finger on the scene, and
    // the turn a finger has made since, frame by frame.
    if (panGesture.fingers === 0) orbitUndo.note(lastOffset.current)
    else orbitUndo.track(lastOffset.current)
    // The anchor, not the position: in history the scene is drawn from the
    // action being looked at, and the camera has to ride that the same way it
    // rides a commit.
    // The anchor the meshes on screen were placed against, which a landing
    // moves a commit after the store (lib/renderFrame.ts). The frame change
    // is absorbed when the scene makes it, not before.
    const drawnAnchor = committedAnchor() ?? s.anchor
    const origin = alignedOrigin(drawnAnchor, s.scaleExp)
    const cur = { anchor: s.anchor, plane: s.anchorPlane, scaleExp: s.scaleExp }
    const was = lastSeen.current
    if (was !== null && (was.anchor.x !== cur.anchor.x || was.anchor.y !== cur.anchor.y || was.anchor.z !== cur.anchor.z || was.plane !== cur.plane || was.scaleExp !== cur.scaleExp)) {
      lastChange.current = { from: was, to: cur }
    }
    lastSeen.current = cur

    // A commit re-anchors render space to the new avatar cell, so every
    // coordinate in the scene shifts at once. That is a change of frame, not
    // motion, and the camera has to absorb it in the very same frame or the
    // whole world lurches. It used to be absorbed in an effect, which runs after
    // paint: for exactly one frame the world had moved and the camera had not,
    // which measured as the entire move distance appearing and vanishing.
    //
    // It also must not be eased. Easing a frame change would slide the world
    // under a camera that is looking at something stationary.
    // The target in the drawn frame: cursorOffset works against the store's
    // anchor, so it is carried back by however far that is ahead.
    const live = s.cursorOffset()
    const lag = drawnAnchor === s.anchor ? null : originShift(alignedOrigin(s.anchor, s.scaleExp), origin, s.scaleExp, s.axes())
    let tx = live[0] + (lag ? lag[0] : 0)
    let ty = live[1] + (lag ? lag[1] : 0)
    let tz = live[2] + (lag ? lag[2] : 0)
    const at0 = tx, at1 = ty, at2 = tz
    // The centre of the cursor's own gibson as drawn: the walls behind the
    // avatar's eye are asked from the eased walker point's distance from it
    // (walkEyeRig.ts), and they stand on gibsons, not on the zoom's cells.
    const gibson = s.walking || eye.current ? itemCentre(s.cursor, alignedOrigin(s.anchor, s.scaleExp), s.scaleExp, s.axes()) : null
    const gx = gibson ? gibson[0] + (lag ? lag[0] : 0) : 0
    const gy = gibson ? gibson[1] + (lag ? lag[1] : 0) : 0
    const gz = gibson ? gibson[2] + (lag ? lag[2] : 0) : 0
    // In a fall the eye is above or below the cursor (the point the fall
    // left off from), along the fall's up, and follows that height exactly.
    const falling = s.walking && walkFall.active
    const up = falling ? renderUp(s.view, walkFallUp.axis, walkFallUp.dir) : null
    if (up) {
      const k = walkFall.offset / 2 ** s.scaleExp
      tx += up[0] * k
      ty += up[1] * k
      tz += up[2] * k
    }
    // Fluid WALK: the eye is the smooth position, off the anchor's middle by
    // walkGlide steps (one render cell each), followed exactly below.
    if (walkGlide.active) {
      const r = glideAxes(s.view)
      tx += r.x[0] * walkGlide.x + r.y[0] * walkGlide.y + r.z[0] * walkGlide.z
      ty += r.x[1] * walkGlide.x + r.y[1] * walkGlide.y + r.z[1] * walkGlide.z
      tz += r.x[2] * walkGlide.x + r.y[2] * walkGlide.y + r.z[2] * walkGlide.z
    }
    // In contact with a moving object (store/useWalk.ts, the ride): the eye is
    // the body itself, off the middle of the cursor's gibson by walkRide
    // gibsons (by cyberspace axis), and followed exactly below.
    if (s.walking && walkRide.active) {
      const r = glideAxes(s.view)
      const k = 1 / 2 ** s.scaleExp
      tx += (r.x[0] * walkRide.x + r.y[0] * walkRide.y + r.z[0] * walkRide.z) * k
      ty += (r.x[1] * walkRide.x + r.y[1] * walkRide.y + r.z[1] * walkRide.z) * k
      tz += (r.x[2] * walkRide.x + r.y[2] * walkRide.y + r.z[2] * walkRide.z) * k
    }
    // How far the render frame moved since the last frame, for the offset to
    // tell a moved frame from a moved cursor; null when there is no path (a
    // zoom, a cut, the first frame).
    let continuous: [number, number, number] | null = null
    if (prevOrigin.current && prevScale.current === s.scaleExp) {
      const shift = originShift(prevOrigin.current, origin, s.scaleExp, s.axes())
      continuous = shift
      // Your moves landing in WALK move the frame as far as you have gone since the last landing (a ship at full speed:
      // over 300 in ten seconds), and you are still where you were: carried like any other, however far. Taken for a cut,
      // it dropped how far the camera trails behind you, and your ship stood nearer for that one frame.
      const was = stood.current
      const went = s.walking && Math.abs(was.x + shift[0] - at0) < WENT_CELLS && Math.abs(was.y + shift[1] - at1) < WENT_CELLS && Math.abs(was.z + shift[2] - at2) < WENT_CELLS
      if (!went && Math.max(Math.abs(shift[0]), Math.abs(shift[1]), Math.abs(shift[2])) >= GLIDE_MAX_CELLS) {
        continuous = null
        // Too far to fly: a cut, the same one the effect above makes for a
        // chain step that far. This path is for the anchor changes that do
        // not pass through the effect, whose dependencies are the framing
        // and the explored link, not the anchor: a spectated chain arriving
        // with its head a universe from the spawn the rig framed first (a
        // traveller's hops and hyperjumps add up to 1e22 cells), or a friend
        // watched live making a hop. Shifting the camera that far and easing
        // it back was not a fly. At 1e22 a double cannot hold the 26-unit
        // orbit: the offset rounded to zero, OrbitControls clamped it to its
        // 2-unit minimum straight overhead, and the target then sailed home
        // over five seconds with the camera stuck there. That was the
        // close-up from above that greeted every spectation of a
        // well-travelled avatar.
        glideLeft.current = 0
        smooth.current.set(tx, ty, tz)
        c.object.position.copy(smooth.current).add(keptOffset())
      } else if (shift[0] !== 0 || shift[1] !== 0 || shift[2] !== 0) {
        c.object.position.x += shift[0]
        c.object.position.y += shift[1]
        c.object.position.z += shift[2]
        smooth.current.x += shift[0]
        smooth.current.y += shift[1]
        smooth.current.z += shift[2]
      }
    }

    // VIEW's RECALL (lib/cameraSnap.ts; owner, 2026-12-07: "Recall is instant, with no lerp"): a cut onto the avatar
    // this frame, the orbit's angle and distance kept, the cut a jump too far to glide gets (above). With no path
    // (continuous null) the offset below goes too, a pan or what a fly kept, at once. Nothing else asks for it, so a
    // hop's glide, a cursor step's follow and a recentre still ease.
    const snapped = takeCameraSnap()
    if (snapped) {
      continuous = null
      glideLeft.current = 0
      smooth.current.set(tx, ty, tz)
      c.object.position.copy(smooth.current).add(keptOffset())
    }

    // The camera's offset from its orbit (a pan, a fly not yet landed, or the
    // ease back from either): the camera and the follow point take its
    // change straight, locked or not, and the target comes back with it.
    aimAt.set(tx, ty, tz)
    // A zoom keeps a pan (in render cells); a cut or the first frame does not.
    viewRig.apply(aimAt, continuous, c.object.position, smooth.current, prevScale.current >= 0 && prevScale.current !== s.scaleExp)
    tx = aimAt.x
    ty = aimAt.y
    tz = aimAt.z

    // The tutorial frames its first hop (useTutorialCam frame): while it
    // asks, the view's centre is the hop's middle in the drawn frame, so the
    // start, the path and the end are all on screen as the avatar goes. When
    // it stops, the centre settles back onto the avatar over the stretched
    // follow rather than flicking there.
    const frame = s.walking ? null : useTutorialCam.getState().frame
    const shot = s.walking ? null : useTutorialCam.getState().shot
    let shotAim: { radius: number; front: Vector3 } | null = null
    let hopEnds: [number[], number[]] | null = null
    if (frame) {
      const axes = s.axes()
      const a = placeCentre(frame.from, origin, s.scaleExp, axes)
      const b = placeCentre(frame.to, origin, s.scaleExp, axes)
      hopEnds = [a, b]
      tx = (a[0] + b[0]) / 2
      ty = (a[1] + b[1]) / 2
      tz = (a[2] + b[2]) / 2
    } else if (shot) {
      // The tour's chest shot (useTutorialCam shot): the centre is the middle
      // of what it frames, held for as long as it is asked, a drag or not, so
      // the player's own orbit turns about the chest.
      frameShot.current = null
      // Coming onto the shot, the centre sails over rather than flicking (as it does coming off one).
      if (!framing.current) glideLeft.current = Math.max(glideLeft.current, FRAME_RETURN_S)
      const axes = s.axes()
      let hold = shotHold.current
      if (!hold || hold.shot !== shot || hold.ox !== origin.x || hold.oy !== origin.y || hold.oz !== origin.z || hold.scaleExp !== s.scaleExp || hold.axes !== axes) {
        const pts = shot.points.map((p) => placeCentre(p, origin, s.scaleExp, axes))
        const lo = [0, 1, 2].map((i) => Math.min(...pts.map((p) => p[i])))
        const hi = [0, 1, 2].map((i) => Math.max(...pts.map((p) => p[i])))
        const t: [number, number, number] = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2]
        const cell = 1 / Number(1n << BigInt(s.scaleExp))
        const radius = Math.max(...pts.map((p) => Math.hypot(p[0] - t[0], p[1] - t[1], p[2] - t[2]))) + shot.margin * cell
        const chest = placeCentre(shot.chest, origin, s.scaleExp, axes)
        // The chest's front: toward the avatar (the last point), as the tour stood them.
        const av = pts[pts.length - 1]
        hold = shotHold.current = { shot, ox: origin.x, oy: origin.y, oz: origin.z, scaleExp: s.scaleExp, axes, t, radius, front: new Vector3(av[0] - chest[0], av[1] - chest[1], av[2] - chest[2]) }
      }
      tx = hold.t[0]
      ty = hold.t[1]
      tz = hold.t[2]
      shotAim = hold
    } else {
      frameShot.current = null
      if (framing.current && !s.walking) glideLeft.current = Math.max(glideLeft.current, FRAME_RETURN_S)
    }
    framing.current = frame !== null || shot !== null

    // A zoom rescales every render coordinate, so there is no continuous path
    // between the old framing and the new one to ease along.
    if (prevScale.current !== s.scaleExp) {
      // The target can land somewhere new in the rescaled frame: your true
      // position from CONTINUOUS_SCALE_MIN up, the cursor's rescaled offset
      // when it is away from you. The camera carries by exactly that jump,
      // locked or not, so the orbit's distance and angle survive every zoom
      // (lib/zoomOrbit.ts; arkinox, 2026-10-01). The first frame carries it
      // too: the boot's framing (straight on, facing the black sun) is kept,
      // where the target's first move, such as a walker's feet half a cell
      // under the cursor's middle, used to tip the camera about 1.1 degrees
      // down, which MAIN's eye then kept, so the sun sat above the reticle
      // (owner, 2026-12-11).
      const [x, y, z] = carryOrbit(
        [c.object.position.x, c.object.position.y, c.object.position.z],
        [smooth.current.x, smooth.current.y, smooth.current.z],
        [tx, ty, tz],
      )
      c.object.position.set(x, y, z)
      smooth.current.set(tx, ty, tz)
    }

    prevOrigin.current = origin
    prevScale.current = s.scaleExp
    stood.current.set(at0, at1, at2)

    // Cursor movement, by contrast, IS motion, and eases. Exponential rather
    // than a fixed fraction so the rate does not change with frame rate. A
    // hyperspace fly-to stretches the time constant so the camera sails to
    // the selected stop instead of flicking.
    if (glideLeft.current > 0) glideLeft.current = Math.max(0, glideLeft.current - handDt)
    // The follow's own time constant grows with how far it has to go
    // (lib/cameraFollow.ts followTau): a step of a cell or two is crisp, a
    // jump of tens or hundreds of cells that came without a fly (a portal, a
    // far tap) glides there instead of whipping across in a third of a second.
    const tau = glideLeft.current > 0 ? GLIDE_TAU : followTau(Math.hypot(tx - smooth.current.x, ty - smooth.current.y, tz - smooth.current.z), useSpriteFollow.getState().follow !== null)
    const k = 1 - Math.exp(-handDt / tau)
    let dx = (tx - smooth.current.x) * k
    let dy = (ty - smooth.current.y) * k
    let dz = (tz - smooth.current.z) * k
    // Falling, the height is not eased: the eye is where the fall is.
    if (up) {
      if (up[0] !== 0) dx = tx - smooth.current.x
      if (up[1] !== 0) dy = ty - smooth.current.y
      if (up[2] !== 0) dz = tz - smooth.current.z
    }
    // Fluid WALK is not eased at all: the eye is the smooth position, which
    // is already smooth. A jump of the target it did not make (more than a
    // few cells in one frame) still eases.
    // Nor is the body in contact with a moving object (walkRide): it moves as smoothly as what carries it.
    // A ground vehicle round a gravity well's core (store/groundWell.ts groundWellFollows): the walk's own move this
    // frame, however far, is never a jump; eased, the point followed cut across the core and, lapping a small one fast,
    // sank toward its centre (owner, 2027-01-01: "faster = closer to center").
    const gap = Math.abs(tx - smooth.current.x) + Math.abs(ty - smooth.current.y) + Math.abs(tz - smooth.current.z)
    const moved = Math.abs(tx - lastTarget.current.x) + Math.abs(ty - lastTarget.current.y) + Math.abs(tz - lastTarget.current.z)
    if (s.walking && (walkGlide.exact || walkRide.active) && (gap < 3 || groundWellFollows(gap, moved))) {
      dx = tx - smooth.current.x
      dy = ty - smooth.current.y
      dz = tz - smooth.current.z
    }
    lastTarget.current.set(tx, ty, tz)

    // The camera moves with what it is framing, by the same eased step, which
    // keeps the orbit's angle and distance exactly (lib/cameraFollow.ts): it
    // never stands still and turns to watch the cursor.
    followBy(c.object.position, smooth.current, dx, dy, dz)

    // The step WALK eases the walker point along a straight line between
    // gibsons, which runs under a hill's crown or a stair's nosing: lifted
    // onto the ground under its footprint (store/walkFluid.ts stepFloor), so
    // the camera never drops into the ground with it. Riding (walkRide),
    // the body already stands its height over the face that carries it.
    if (s.walking && gibson && !walkGlide.exact && !walkRide.active) {
      const lead = csDirection(s.axes(), [smooth.current.x - gx, smooth.current.y - gy, smooth.current.z - gz])
      const lift = stepFloor([lead[0], lead[1], lead[2]])
      if (lift > 0) {
        // Along the walker's up: against its gravity, or cyberspace +Y with gravity off (store/walkFluid.ts groundFluid).
        const g = useWalk.getState().gravity ? walkDown() : WORLD_DOWN
        const u = renderUp(s.view, g.axis, g.dir < 0 ? 1 : -1)
        followBy(c.object.position, smooth.current, u[0] * lift, u[1] * lift, u[2] * lift)
      }
    } else stepFloor(NO_LEAD)

    // WALK: the eye glides into the avatar on the way in and back out to the
    // orbit it came from on the way out, along the line it is looking down,
    // so the view never turns. While walking it is held there every frame: a
    // drag turns the camera about its own eye (an orbit this small IS turning
    // your head), and a re-frame above is undone on the next frame.
    if (s.walking !== walkWas.current) {
      walkWas.current = s.walking
      // From the orbit's target: the walker's point, plus the eye as far as it is in.
      const from = c.object.position.distanceTo(eyeVec.copy(smooth.current).add(eyeShift.current))
      if (s.walking && eyeMix.current === 0) eyeRig.reset()
      // A stopped VIEW fly's orbit is ORBIT_MIN_DISTANCE to within rounding: a real orbit, not a collapsed one.
      if (s.walking) outTo.current = from >= ORBIT_MIN_DISTANCE - 1e-6 ? from : START_DISTANCE
      // Back out no further than the orbit may now go: BUILD left during WALK takes its far limit with it.
      const outLimit = orbitMaxDistance(!(useTv.getState().on || isBroadcast()) && useBuilder.getState().active, s.scaleExp)
      eye.current = { from, to: s.walking ? WALK_EYE : Math.min(outTo.current, outLimit), t0: performance.now(), mixFrom: eyeMix.current }
      c.enableZoom = !s.walking
      c.enableRotate = !s.walking
      clearWalkLook()
      walkLook.current = null
      const b = behind.current
      leaveShift.current.set(0, 0, 0)
      if (!s.walking && b.valid && continuous !== null) {
        // The camera let go of you: it goes on from where it stands behind you, as an orbit round you.
        c.object.position.copy(smooth.current).add(b.pos)
        eyeShift.current.copy(b.aim)
        leaveShift.current.copy(b.aim).sub(eyeVec)
        const d = Math.min(Math.max(b.distance, ORBIT_MIN_DISTANCE), outLimit)
        eye.current = { from: b.distance, to: d, t0: performance.now(), mixFrom: 1 }
        outTo.current = d
      } else if (!s.walking && drawn.valid && continuous !== null) {
        // Near a gravity well the picture was turned with you and the orbit is not: it glides from the one to the other.
        freeGlide.begin(drawn.pos, drawn.quat)
      } else if (s.walking && followRecall.asked) {
        // RECALL: you, facing as you did, and the camera back behind you from where it is, or there at once from afar.
        const f = faced.current
        if (f && f.view === s.view) walkLook.current = f.look.clone()
        const away = sideVec.copy(c.object.position).sub(aimAt.set(tx, ty, tz))
        smooth.current.set(tx, ty, tz)
        eye.current.t0 = -Infinity
        recallFrom.pos.copy(c.object.position)
        recallFrom.quat.copy(state.camera.quaternion)
        recallFrom.near = continuous !== null && away.length() <= FOLLOW_RECALL_GLIDE
        recallFrom.asked = true
      }
      if (!s.walking) b.valid = false
      followRecall.asked = false
    }
    if (eye.current) {
      const t = (performance.now() - eye.current.t0) / AVATAR_LERP_MS
      const d = eye.current.to + (eye.current.from - eye.current.to) * lerpRemaining(t)
      // In WALK the direction you look is yours alone: the one the last frame
      // ended on, which only your own turning (the controls' update below)
      // changes. Read off the camera instead, anything that moved the camera
      // between frames turned your head with it: a reframe or a cut puts the
      // camera straight on at an orbit distance, and from inside the avatar
      // that read as the view snapping to the chain's frame as a step landed
      // (arkinox, 2026-10-13).
      const along = s.walking && walkLook.current ? walkDir.copy(walkLook.current) : walkDir.copy(c.object.position).sub(smooth.current).sub(eyeShift.current)
      if (along.lengthSq() === 0) along.set(0, 0, 1)
      if (s.walking && walkLook.current) {
        // A facing asked by the scene's stager (lib/walkLook.ts faceWalkToward: the tour's green box), once, before this frame's own turning.
        const face = takeWalkFace(s.axes())
        if (face) along.set(face[0], face[1], face[2])
        // Flying, a facing asked (getting in, back in the cockpit from the work pad) points the ship, upright on the walk's up.
        if (face && shipAtt.on) {
          const ax = s.axes(), n = [0, 0, 0]
          n[ax.right.axis === 'x' ? 0 : ax.right.axis === 'y' ? 1 : 2] = -face[0] * ax.right.dir
          n[ax.up.axis === 'x' ? 0 : ax.up.axis === 'y' ? 1 : 2] = -face[1] * ax.up.dir
          n[ax.out.axis === 'x' ? 0 : ax.out.axis === 'y' ? 1 : 2] = -face[2] * ax.out.dir
          shipAttAim(n, upOf(walkDown()))
        }
        // A moving object that carries you turns your facing with it (store/useWalk.ts, the ride): about your up, in cyberspace axes.
        const turn = takeWalkTurn()
        // Flying, the whole ship turns (store/shipAttitude.ts); the line looked down follows below.
        if (turn && shipAtt.on) shipAttRotate(turn.axis, turn.rad)
        else if (turn) turnAbout(along, s.axes(), turn.axis, turn.rad)
        const [lx, ly] = takeWalkLook(handDt)
        // A ship that flies (store/shipAttitude.ts): a drag turns the ship about its own axes, no limit, nothing leveling
        // it (owner, 2026-12-31); held in a parking orbit, the orbit's turn, which stays turned (ruling 3). On foot, the look.
        const flying = shipAtt.on
        const turnBy = (yaw: number, pitch: number, dx: number, dy: number, k: number): void => {
          if (orbitLookBy(yaw, pitch)) return
          if (flying) shipTurn(yaw, pitch)
          else along.copy(orbitOffset(along, dx, dy, k))
        }
        // Under the size survey's card the look is taken and dropped: you face home as you faced (scene/surveyCam.ts).
        const surveyHeld = surveyCam.engaged
        if (!surveyHeld && (lx !== 0 || ly !== 0)) { const k = lookRadPerPx(state.size.width); turnBy(lx * k, ly * k, lx, ly, k) }
        // The stick pushed sideways behind you in VIEW, only were it to turn you (lib/followSettings.ts FOLLOW_STICK).
        const st = steerNow()
        if (st !== 0 && !surveyHeld) walkSteerBy(st * Math.abs(st) * ((FOLLOW_STEER_DEG_S * Math.PI) / 180) * handDt)
        // LOOK's drags (hud/WalkLookSphere.tsx), already in radians.
        const [rx, ry] = takeWalkLookRad(handDt)
        if (!surveyHeld && (rx !== 0 || ry !== 0)) turnBy(rx, ry, rx, ry, 1)
        // Flying, the line the rig looks down is the ship's nose, always (its camera is the ship's: scene/orbitRoll.ts).
        if (flying) {
          const ax = s.axes(), n = shipAtt.nose
          const c3 = (a: 'x' | 'y' | 'z'): number => n[a === 'x' ? 0 : a === 'y' ? 1 : 2]
          along.set(-c3(ax.right.axis) * ax.right.dir, -c3(ax.up.axis) * ax.up.dir, -c3(ax.out.axis) * ax.out.dir)
        }
      }
      // The camera looks from the avatar's eye (lib/avatarEye.ts), not its
      // origin: above the floor the walker's point is in, turned with the
      // body, pulled back short of any wall or ceiling between the walker
      // and the eye. It glides onto the eye on the way in and off it on the
      // way out, over the same beat as the distance.
      const mixTo = s.walking ? 1 : 0
      eyeMix.current = mixTo + (eye.current.mixFrom - mixTo) * lerpRemaining(t)
      walkEyeMix.value = eyeMix.current
      eyeRig.offset({
        // SET EYE's TRY WALK looks from the workshop shard's eye, unpublished (store/tryEye.ts).
        shard: tryEyeFor(s.focusPubkey()) ?? useAvatars.getState().shards[s.focusPubkey()] ?? null,
        scaleExp: s.scaleExp,
        axes: s.axes(),
        plane: s.plane,
        cursor: s.cursor,
        lead: [smooth.current.x - gx, smooth.current.y - gy, smooth.current.z - gz],
        forward: eyeFwd.copy(along).negate(),
        up: wellUp() ?? upOf(walkDown()),
        turn: wellTurn(s.axes()),
        walls: s.walking,
        // The step WALK's point stands on the ground too at a gibson's zoom (stepFloor above): reached the same way.
        stand: s.walking && (walkGlide.exact || s.scaleExp === 0) ? Number(STEP_UP_MAX) * 2 ** s.scaleExp : undefined,
        // Fluid WALK up a stair: the feet are on the step, the camera trails
        // them up (lib/walkEye.ts walkRise), never nearer their height than
        // the near plane's room, and kept out of the step in front. The
        // camera and what it looks at move together (the target, below), so
        // the way you look is unchanged.
        rise: walkRise.offset < 0 ? { offset: walkRise.offset, axis: walkRise.up.axis, dir: walkRise.up.dir } : undefined,
        now: performance.now(),
      }, eyeVec)
      eyeShift.current.copy(eyeVec).multiplyScalar(eyeMix.current)
      if (!s.walking) eyeShift.current.addScaledVector(leaveShift.current, lerpRemaining(t))
      // The body's turn for Avatar.tsx, from the same heading: your heading, never the look up or down.
      walkBody.copy(eyeRig.body)
      c.object.position.copy(smooth.current).add(eyeShift.current).addScaledVector(along.normalize(), d)
      c.minDistance = Math.min(ORBIT_MIN_DISTANCE, d * 0.5)
      if (t >= 1 && !s.walking) { eye.current = null; c.minDistance = ORBIT_MIN_DISTANCE; eyeMix.current = 0; walkEyeMix.value = 0; eyeShift.current.set(0, 0, 0) }
    }
    walkEye.copy(smooth.current)

    c.target.copy(smooth.current).add(eyeShift.current)
    // The tour's camera for this step, once, as a pinch would leave it: at
    // its distance, from its side when it has one (cyberspace x, y, z put
    // into the view's render axes, as Earth is placed), else along the line
    // the camera already looks down. Not in WALK or while the eye glides out
    // of it, whose eye owns the distance: the move waits for it (review of
    // #523). The next frame's offset is this one, so a cut keeps it too.
    const want = tourCam.take(!s.walking && !eye.current)
    if (want !== null) {
      const along = walkDir.copy(c.object.position).sub(c.target)
      if (want.dir) {
        const axes = s.axes()
        const comp = { x: want.dir[0], y: want.dir[1], z: want.dir[2] }
        along.set(comp[axes.right.axis] * axes.right.dir, comp[axes.up.axis] * axes.up.dir, comp[axes.out.axis] * axes.out.dir)
      }
      if (along.lengthSq() === 0) along.set(0, 0, 1)
      c.object.position.copy(c.target).addScaledVector(along.normalize(), Math.min(ORBIT_MAX_DISTANCE, Math.max(ORBIT_MIN_DISTANCE, want.distance)))
      lastOffset.current.copy(c.object.position).sub(c.target)
    }
    // The tutorial eases the orbit in to a close distance after a HOP onto the
    // course (feedback item 6), only when idle and only while it asks for it.
    // WALK ends the ask, and so does a finger or the mouse on the scene (the
    // player taking the camera), not the step moving on, which comes before
    // the ease is done.
    // With a side (`from`, after the first hop: behind the avatar from the
    // chest), it eases round to that side as it eases in, over the avatar's
    // shoulder. A framed hop eases the camera to its shot over HOP_FRAME_MS,
    // the time the avatar is held for it (lib/hopStage.ts holdGlide).
    const cam = useTutorialCam.getState()
    // The orbit from before a card's zoom, put back as the tutorial is skipped or paused on it (useTutorialCam
    // `restore`): out of WALK eased to as a zoom is; in WALK taken below as where leaving WALK goes back out to.
    const restoring = cam.zoom === null && !s.walking && cam.restore !== null
    const tutorialZoom = restoring ? cam.restore : cam.zoom
    // The chest shot's ease ends as the player takes the camera; its centre stays (above).
    if (cam.shot?.ease && (s.walking || pressed() > 0)) endShotEase()
    if ((tutorialZoom !== null || cam.frame !== null) && (s.walking || pressed() > 0)) {
      clearTutorialZoom()
      setTutorialFrame(null)
      if (pressed() > 0) setTutorialRestore(null)
    } else if (want === null && !eye.current) {
      if (frame !== null && hopEnds !== null) {
        let shot = frameShot.current
        if (shot === null || shot.frame !== frame) {
          const off = walkDir.copy(c.object.position).sub(c.target)
          const cur = off.length()
          const aspect = state.size.width / Math.max(1, state.size.height)
          shot = frameShot.current = {
            frame,
            t0: performance.now(),
            from: { dir: cur > 1e-4 ? off.clone().divideScalar(cur) : new Vector3(0, 0, 1), distance: Math.max(ORBIT_MIN_DISTANCE, cur) },
            to: frameHop(hopEnds[0], hopEnds[1], off, rigCam.fov, aspect),
          }
        }
        c.object.position.copy(c.target).add(easeOrbit(shot.from, shot.to, smooth01((performance.now() - shot.t0) / HOP_FRAME_MS), turnVec))
        lastOffset.current.copy(c.object.position).sub(c.target)
      } else if (shotAim !== null && cam.shot?.ease) {
        // Round to below and to the right of the chest, back to the distance
        // that fits the chest, its loot and the avatar in what the HUD leaves
        // uncovered (the BUILD framing's band, lib/coverBand.ts; the lens
        // shift centres them in it), eased; once there the ease ends and the
        // camera is the player's.
        const off = walkDir.copy(c.object.position).sub(c.target)
        const cur = off.length()
        if (cur < 1e-4) off.set(0, 0, 1)
        off.normalize()
        const { width, height, left, top } = state.size
        const covers = readCovers()
        const local = left === 0 && top === 0 ? covers : covers.map((cv) => ({ edge: cv.edge, box: { left: cv.box.left - left, top: cv.box.top - top, right: cv.box.right - left, bottom: cv.box.bottom - top } }))
        const to = { dir: chestShotDir(shotAim.front), distance: fitInBand(shotAim.radius, rigCam.fov, width, height, uncoveredBand(width, height, local)) }
        const k = 1 - Math.exp(-dt / 0.45)
        const nd = (cur < 1e-4 ? to.distance : cur) + (to.distance - (cur < 1e-4 ? to.distance : cur)) * k
        easeOrbit({ dir: off, distance: 1 }, { dir: to.dir, distance: 1 }, k, turnVec)
        c.object.position.copy(c.target).addScaledVector(turnVec.normalize(), nd)
        lastOffset.current.copy(c.object.position).sub(c.target)
        if (Math.abs(nd - to.distance) < 0.05 && turnVec.angleTo(to.dir) < 0.01) endShotEase()
      } else if (tutorialZoom !== null) {
        const off = walkDir.copy(c.object.position).sub(c.target)
        const cur = off.length()
        if (cur < 1e-4) off.set(0, 0, 1)
        off.normalize()
        const target = Math.min(ORBIT_MAX_DISTANCE, Math.max(ORBIT_MIN_DISTANCE, tutorialZoom))
        // Where the ask found the camera, so a card can put it back (useTutorialCam noteZoomFrom).
        if (!restoring && cur >= 1e-4) noteZoomFrom(cur)
        const k = 1 - Math.exp(-dt / 0.4)
        const nd = cur < 1e-4 ? target : cur + (target - cur) * k
        let turned = true
        if (cam.from && !restoring) {
          // Cyberspace x, y, z put into the view's render axes, as the tour's side is.
          const axes = s.axes()
          const comp = cam.from
          const side = liftSide(sideVec.set(comp[axes.right.axis] * axes.right.dir, comp[axes.up.axis] * axes.up.dir, comp[axes.out.axis] * axes.out.dir))
          easeOrbit({ dir: off, distance: 1 }, { dir: side, distance: 1 }, k, turnVec)
          off.copy(turnVec)
          turned = off.angleTo(side) < 0.01
        }
        c.object.position.copy(c.target).addScaledVector(off, nd)
        lastOffset.current.copy(c.object.position).sub(c.target)
        if (Math.abs(nd - target) < 0.05 && turned) {
          if (restoring) setTutorialRestore(null)
          else clearTutorialZoom()
        }
      }
    }
    // A VIEW fly brought the orbit in, and RECALL or VIEW's end asks for it
    // back (ViewFly.ts restoreOrbit; review of #690): eased out as the
    // tutorial's zoom is, and given up when anything else takes the camera
    // (WALK, a press on the scene, the tutorial's zoom, a /demo step, WALK's
    // eye) or a fly starts. In WALK it is where leaving WALK returns to.
    if (s.walking) {
      const back = viewRig.takeRestore()
      if (back !== null) outTo.current = back
      const tutorialBack = takeTutorialRestore()
      if (tutorialBack !== null) outTo.current = tutorialBack
    }
    // RECALL's cut (snapped, above) takes the orbit's way back out at once too: one frame long enough to finish it.
    if (viewRig.restoreOrbit(c.object.position, c.target, snapped ? 60 : dt, s.walking || pressed() > 0 || tutorialZoom !== null || frame !== null || cam.shot?.ease === true || want !== null || eye.current !== null)) {
      lastOffset.current.copy(c.object.position).sub(c.target)
    }
    // How far the orbit pulls back: 96 cells, or in BUILD BUILD_MAX_GIBSONS at
    // this zoom (buildZoom.ts; arkinox, 2026-11-15: "when building the
    // landscape tiles i feel like i can't zoom out far enough"). A camera left
    // outside a limit that came in under it eases in rather than jumping.
    const tvOn = useTv.getState().on || isBroadcast()
    const limit = orbitMaxDistance(!tvOn && useBuilder.getState().active && !s.walking, s.scaleExp)
    const orbit = c.object.position.distanceTo(c.target)
    c.maxDistance = stepOrbitLimit(orbit, limit, dt, c.maxDistance)
    // The near plane steps back past 96 cells, so the depth buffer keeps its
    // grain (buildZoom.ts cameraNear); set again only on a change of 5%.
    // Exactly CAMERA_NEAR again at the usual orbit, and in TV, whose shots are its own.
    const near = cameraNear(tvOn ? 0 : orbit)
    const rigCamera = state.camera as PerspectiveCamera
    if (!s.walking && rigCamera.isPerspectiveCamera && rigCamera.near !== near && (near === CAMERA_NEAR || Math.abs(rigCamera.near - near) > near * 0.05)) {
      rigCamera.near = near
      rigCamera.updateProjectionMatrix()
    }
    // The controls' own turn this frame (their damping), in place in flight too.
    viewRig.mark(c.object.position, c.target)
    c.update()
    viewRig.pivot(c.object.position, c.target, smooth.current, !c.autoRotate)
    dollyEase.mark(c.object.position.distanceTo(c.target))
    if (s.walking) (walkLook.current ??= new Vector3()).copy(c.object.position).sub(c.target).normalize()
    // Under gravity wells the camera follows the walker's up (DECK-0010 §8.12.7), turned about its point: display only.
    // A ship held in a parking orbit (scene/orbitRoll.ts): the camera turned to it, belly to the core; display only.
    if (!(s.walking && orbitCamera(state.camera, s.axes(), walkBody, handDt))) rollCamera(state.camera, smooth.current, s.axes(), walkBody, s.walking ? walkLook.current : null)
    // The view coming round onto a Mossweave face, or back (mossTurn.ts): display only, undone before the next frame.
    turnCamera(state.camera, smooth.current, performance.now())
    // VIEW behind you, last of all (followCam.ts): a picture of the frame above, nothing more.
    const b = behind.current
    const ship = useShip.getState().seated
    b.valid = false
    if (s.walking) {
      if (walkLook.current) {
        const f = (faced.current ??= { view: s.view, look: new Vector3() })
        f.view = s.view
        f.look.copy(walkLook.current)
      }
      const on = following()
      if (recallFrom.asked) {
        recallFrom.asked = false
        if (on) followCam.recall(recallFrom.near ? recallFrom.pos.sub(state.camera.position) : null, recallFrom.quat)
      }
      const body = Math.max(ship ? shipReach(ship.id) : 0, avatarReach(tryEyeFor(s.focusPubkey()) ?? useAvatars.getState().shards[s.focusPubkey()] ?? null) / 2 ** s.scaleExp)
      room.frame(s.axes(), s.plane, s.cursor, [gx, gy, gz])
      // The rear view (lib/ships/rearView.ts): seated, behind the ship, at full reverse for a moment, the camera swings
      // round in front of it; the same for every ship. Never in first person: only here, with VIEW behind you. Never with
      // the ship held by its WORK PAD (shipDrive.frozen), nor stood on the pad (not seated).
      const swing = rearSwing.frame(handDt, !!ship && atFullReverse(ship, shipFlight, shipDrive.cap), rearMaySwing(!!ship, on, shipDrive.seated && shipDrive.frozen))
      followCam.apply(state.camera, {
        on,
        dt: handDt,
        shift: continuous,
        up: orbitUp(followUp) ?? walkerUp(followUp),
        body,
        // Seated, on a screen taller than wide, the camera comes in until the ship fills about half the width, and eases
        // back on the afterburner (lib/ships/outside.ts shipViewShare). 1 on foot and on a wide screen.
        // A ground vehicle's chase camera comes in close at rest and eases back with speed instead (lib/ships/ground/ride.ts chaseStep).
        zoom: followZoom.value * (ship ? shipViewShare(ship.id, state.size.width / Math.max(1, state.size.height), Math.tan((sceneFov() * Math.PI) / 360), ship.ground?.chase?.near !== undefined ? 0 : undefined) * (ship.ground ? shipFlight.chase ?? 1 : 1) * rearShare(ship.id, swing) : 1),
        swing,
        // A ground vehicle's lean, the camera's share of it (lib/ships/ground/ride.ts camRoll).
        roll: ship ? shipFlight.camRoll ?? 0 : 0,
        // A ground vehicle's chase camera stands higher, the road open over it (lib/ships/ground/ride.ts chase).
        rise: ship?.ground ? chaseRise(ship.ground, shipFlight.fans ?? 0) : undefined,
        nearest: ship?.ground?.chase?.nearest,
        level: ship?.ground?.chase?.level,
        glide: ship?.ground?.chase?.glide,
        // Only a ship may slide into first person where it is tight (owner, 2026-12-21).
        slidesIn: ship !== null,
        free: room.free,
      })
      // A ground vehicle's chase camera widens with speed (lib/ships/ground/ride.ts chaseStep): only from behind, never
      // in the saddle, by how far along the way between them the camera is (followCam share): the lens's own angle in the
      // saddle, the chase's behind, blended on the way.
      const wide = followCam.applied && ship?.ground ? (shipFlight.chaseFov ?? 0) * followCam.share : 0
      const lens = state.camera as PerspectiveCamera
      if (lens.isPerspectiveCamera && (wide > 0.01 || chaseWidened)) {
        const want = sceneFov() + wide
        if (Math.abs(lens.fov - want) > 1e-3) { lens.fov = want; lens.updateProjectionMatrix() }
        chaseWidened = wide > 0.01
      }
      // What LOOK turns round on a ground vehicle (lib/ships/rideLook.ts): the bike's eye from behind, the head in the seat.
      rideLookAbout.valid = !!ship?.ground
      rideLookAbout.orbit = followCam.applied
      // The saddle's feel (its roll into a lean, its nod and buzz) by how near the seat the camera is: all of it there,
      // none behind, faded on the way (lib/ships/rideLook.ts seatFeel).
      rideLookAbout.seat = followCam.applied ? 1 - followCam.share : 1
      // On a gravity well the bike's own up is the well's where it rides (store/groundWell.ts), as a course's is its own
      // (scene/trackRide.ts): the saddle's bike is pitched by the look against it, never against the world's level, which
      // off the well's top swung the bike up into the eye (owner, 2027-01-01). Everywhere else, as it was.
      const wellUpOwn = !!ship?.ground && groundOnWell()
      rideLookAbout.own = wellUpOwn
      if (followCam.applied) { rideLookAbout.pivot.copy(followCam.eye); rideLookAbout.up.copy(followCam.up) }
      else if (wellUpOwn) walkerUp(rideLookAbout.up)
      else rideLookAbout.up.set(0, 1, 0).applyQuaternion(state.camera.quaternion)
      if (followCam.applied && followUp.y > 0.999) {
        b.valid = true
        b.distance = followCam.distance
        b.pos.copy(state.camera.position).sub(smooth.current)
        b.aim.set(0, 0, -1).applyQuaternion(state.camera.quaternion).multiplyScalar(b.distance).add(b.pos)
      }
    } else {
      followCam.reset()
      freeGlide.apply(state.camera, smooth.current, handDt)
    }
    if (s.walking || continuous === null) freeGlide.end()
    // The whole of you is drawn once the camera is clear of you, and only then (scene/Avatar.tsx).
    const reach = 0.6 * Math.max(ship ? shipReach(ship.id) : 0, avatarReach(useAvatars.getState().shards[s.focusPubkey()] ?? null)) + 0.25
    const was2 = useFollowView.getState().outside
    // A ground vehicle that glides between the seat and behind (lib/ships/ground/ride.ts chase.glide): seen from outside
    // from where the camera leaves the canopy (`cross`), so the parts only the seat hides switch where the glass is.
    const cross = ship?.ground?.chase?.glide?.cross
    // The size survey's camera out of you too (scene/surveyCam.ts): you are seen whole, and the tools rest till it is home.
    const outside = (followCam.applied && (cross !== undefined ? followCam.offset > cross : followCam.distance > (was2 ? reach * 0.85 : reach))) || (surveyCam.engaged && surveyCam.gibsons > (was2 ? reach * 0.85 : reach))
    const away = followCam.applied || surveyCam.engaged
    // Away from your eye as drawn: the tools, which aim through the camera, rest till it is home (store/followView.ts toolsRest).
    if (outside !== was2 || away !== useFollowView.getState().away) useFollowView.setState({ outside, away })
    const nearNow = followCam.applied ? followCam.near : near
    if (rigCamera.isPerspectiveCamera && rigCamera.near !== nearNow && (nearNow === CAMERA_NEAR || Math.abs(rigCamera.near - nearNow) > nearNow * 0.02)) {
      rigCamera.near = nearNow
      rigCamera.updateProjectionMatrix()
    }
    // The camera inside a block (no room even for the nearest): black behind everything near, where the sky would show
    // through ground that is only ever drawn from its outside.
    const rock = rockRef.current
    if (rock) {
      rock.visible = followCam.applied && room.inBlock(state.camera.position)
      if (rock.visible) rock.position.copy(state.camera.position)
    }
    // Riding the test course (scene/trackRide.ts): the ride's frame, and the camera on the course.
    trackFrame(state.camera, handDt)
    // LOOK on a ground vehicle (lib/ships/rideLook.ts): the view turned round the bike, last of the frame's camera.
    rideLookFrame(state.camera, handDt, !!useShip.getState().seated?.ground, useShip.getState().seated?.ground?.seat)
    // The Region Marker's size survey, last of all (scene/surveyCam.ts): a picture over the rig, given back first next frame.
    surveyCamApply(state.camera as PerspectiveCamera, state.size, eyePoint(state.camera))
  })

  return (
    <>
    <mesh ref={rockRef} name="follow-rock" visible={false} frustumCulled={false} renderOrder={-1000} raycast={noTap}>
      <sphereGeometry args={[ROCK_FAR, 16, 12]} />
      <meshBasicMaterial color="#000000" side={BackSide} fog={false} toneMapped={false} />
    </mesh>
    <OrbitControls
      ref={controls as never}
      makeDefault
      enablePan={false}
      minDistance={ORBIT_MIN_DISTANCE}
      maxDistance={ORBIT_MAX_DISTANCE}
      dampingFactor={0.12}
      // A hair short of straight down or up (lib/cameraFollow.ts POLE_MARGIN).
      minPolarAngle={POLE_MARGIN}
      maxPolarAngle={Math.PI - POLE_MARGIN}
      autoRotate={tutorialSpin}
      autoRotateSpeed={0.6}
    />
    </>
  )
}

/**
 * The canvas, rendered only when what it reads changes (memo): it takes no
 * props, so a render of App, which happens on every store change it reads,
 * has nothing to say to it.
 */
export const Scene = memo(function Scene(): JSX.Element {
  if (import.meta.env.DEV) { const w = window as unknown as { __sceneRenders?: number }; w.__sceneRenders = (w.__sceneRenders ?? 0) + 1 }
  // The composer's children, made once. EffectComposer rebuilds its passes
  // whenever its `children` prop is a new element, and it only removes the
  // old ones, never disposes them: each EffectPass listens to its effects,
  // which live for the session, so every old pass stayed reachable, two per
  // render of this component, with their scenes, cameras and materials
  // (measured 2026-10-13: 406 EffectMaterials kept over 200 hops).
  // Cyberspace TV's tube rides last, its pass switched off while TV is off (TvScreenEffect).
  const bloom = useMemo(() => <><WorldBloom /><TvScreenEffect /></>, [])
  return (
    <Canvas
      // Named so No HUD can leave it alone while it hides the rest of the screen (styles.css .app--nohud).
      className="scene-view"
      camera={{ fov: FOV, position: [0, 0, START_DISTANCE], near: CAMERA_NEAR, far: CAMERA_FAR }}
      // The stream draws at the capture's ratio, 1 to 1.5 (lib/tv/broadcast): a predictable picture and cost.
      // A touch screen at 1 to 1.5, as its frames allow (renderBudget.ts, frameDriver.tsx); a desktop at 1 to 2.
      dpr={isBroadcast() ? broadcastDpr() : viewDpr()}
      // high-performance: ask for the discrete GPU and against power-save
      // clocking, so a visually quiet frame still ships on time.
      // No antialias on the canvas itself: every frame is drawn by the
      // EffectComposer into its own multisampled target, and the canvas only
      // ever receives the final full-screen pass, so a multisampled default
      // framebuffer was GPU memory and resolve work spent on nothing
      // (2026-10-15; screenshots identical with and without).
      gl={{ antialias: false, powerPreference: 'high-performance' }}
      style={{ background: BG }}
      frameloop="never"
      events={sceneEvents}
      // A lost context is said in the console (lib/glContext). Shader
      // programs are compiled once, not again at every cut (lib/keepPrograms).
      // On the stream, a loss that does not come back reloads (lib/tv/broadcast).
      onCreated={({ gl, scene }) => { markSceneCanvas(gl.domElement); watchContext(gl.domElement, 'main view'); recoverLostContext(gl.domElement); keepPrograms(gl, scene); sortWithoutBoxing(gl) }}
    >
      {/* Draws the view: frameloop "never" and this, every frame or none past 60 a second when nothing moves. */}
      <FrameDriver />
      {/* Fog to pure black: the only distance cue in an otherwise empty field. */}
      <SceneFog />
      <ambientLight intensity={0.8} />
      <directionalLight position={[10, 10, 10]} intensity={1.2} />
      <Rig />
      {/* Live movement (store/liveState.ts): you, once the rig has placed your feet, and everybody else before they are drawn. */}
      <LiveSelf />
      <LiveStep />
      <HeadlampRig />
      <LensShift />
      {isPortraitBroadcast() ? <PortraitLens /> : <PortraitFovLens />}
      <CameraShare />
      <ScreenAxes />
      {/* Glow halos here keep the bloom's tag, follow the Settings switch, and are strangers' unless a shard is trusted (scene/PointBillboards.tsx). */}
      <GlowWorldCanvas><World /></GlowWorldCanvas>
      {/* Camera-pinned, so it lives outside the world group: hyperspace is a
          state, not a place. Mounts only while riding, or while Cyberspace
          TV shows a hyperjump's ride (its warp). */}
      <HyperspaceCone />
      {/*
        Bloom is what makes line geometry read as emitted light, and it is also
        by far the most expensive thing on screen: measured at 6fps with levels 9
        at full resolution against 49fps with the pass removed entirely. Halving
        its resolution and cutting the mip levels buys nearly all of that back,
        and is invisible because the effect is a blur to begin with.

        A stencil on the composer's buffers carries the shard faces' tag past
        translucent overlays (ShardMesh FACE_TAG_STENCIL) (arkinox, 2026-10-12).
        It is never resolved out of the multisampled buffer (resolveColourOnly).

        No resolutionScale: on the composer it only sizes the depth
        downsampling that a normal pass feeds, and there is no normal pass,
        so the 0.25 that stood here did nothing. The bloom's blur runs from
        half resolution down on its own (mipmapBlur).
      */}
      <WorldComposer>{bloom}</WorldComposer>
    </Canvas>
  )
})

/** The world's composer, inside the canvas so it can ask the renderer which colour buffer it can draw into (composerBudget useComposerBufferType). */
function WorldComposer({ children }: { children: JSX.Element }): JSX.Element {
  const bufferType = useComposerBufferType()
  return (
    <EffectComposer ref={resolveColourOnly} stencilBuffer multisampling={COMPOSER_SAMPLES} frameBufferType={bufferType}>
      {children}
    </EffectComposer>
  )
}

export { GRID_RADIUS }
