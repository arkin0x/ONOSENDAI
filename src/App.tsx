import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { BlueprintTool } from './hud/blueprint/BlueprintTool'
import { useBlueprints } from './store/useBlueprints'
import { startCompilerGrant } from './lib/blueprint/gameBlueprint'
import { startLadder } from './store/useLadder'
import { startFeats } from './store/useFeats'
import { startCodexFinds } from './store/codexFinds'
import { startSpriteWatch } from './store/spriteWatch'
import { startSeekTraveller } from './scene/sprites/seekTraveller'
import { NextChip } from './hud/NextChip'
import { TargetChip } from './hud/TargetChip'
import { useRevealClass, useRevealState, watchNewcomer } from './newcomer/useNewcomer'
import { rootVeil } from './newcomer/reveal'
import { BitReadout } from './hud/BitReadout'
import { CrashNote } from './hud/CrashNote'
import { ChainExplorer } from './hud/ChainExplorer'
import { LiveChip } from './hud/LiveSwitch'
import { NoticeLine, useNotices } from './hud/NoticeLine'
import { HyperspaceBar, HyperspaceViewBar, RideBarLine } from './hud/HyperspaceBar'
import { PaidRideAsk } from './hud/PaidRideAsk'
import { InstrumentStack, useStatusRowHeight } from './hud/InstrumentStack'
import { BlockHyperspaceLine, LineScrubber } from './hud/LineScrubber'
import { SpectateBar } from './hud/SpectateBar'
import { Workshop } from './workshop/Workshop'
import { DeployBar } from './hud/DeployBar'
import { StashModals } from './hud/StashModals'
import { ThumbHost } from './scene/ThumbStage'
import { PublicShardModal, SecretModal } from './hud/SecretModal'
import { FocusBar } from './hud/FocusBar'
import { CodexBackButton } from './hud/CodexBackButton'
import { BuildBar } from './hud/BuildBar'
import { ChipFold, useChipFoldPhase, useChipStops } from './hud/ChipFold'
import { RoomChip } from './hud/RoomChip'
import { ChunkLockChip } from './terrain/ChunkLockChip'
import { useChipsFolded, useChipsFoldOffered } from './store/chipsFold'
import { watchNearbyOpen } from './store/nearbyNew'
import { useReducedMotion } from './hooks/useReducedMotion'
import { ActionModal } from './hud/ActionModal'
import { NotificationsModal, NotificationsToast, useNotificationsLoop } from './hud/Notifications'
import { AgentTalkHost } from './hud/AgentTalk'
import { useAgentDmWatch } from './hooks/useAgentDmWatch'
import { NearbyChip } from './hud/NearbyChip'
import { ShardOfferLine, useShardOfferWatch } from './hud/ShardOfferChip'
import { useShardOffer } from './hud/shardOffer'
import { useSpriteOfferWatch } from './hud/SpriteOfferChip'
import { useSpriteOffer } from './hud/spriteOffer'
import { SpriteModal } from './hud/SpriteModal'
import { SkullModal } from './hud/SkullCard'
import { MutedChip, NowPlayingChip, SoundChip } from './hud/NowPlaying'
import { watchNearbyReturn } from './lib/nearbyReturn'
import { watchDoorReturn } from './lib/doorReturn'
import { startCoordRoute, watchCoordRouteHistory } from './store/useCoordRoute'
import { startGlyphRoute } from './store/useCairns'
import { watchPortals } from './store/usePortals'
import { PortalChip } from './hud/PortalChip'
import { DemoCoach } from './hud/DemoCoach'
import { TutorialCoach } from './hud/TutorialCoach'
import { useTutorial, useTutorialHidesFlares, watchFirstArrival } from './store/useTutorial'
import { watchArrivalMode } from './store/arrivalMode'
import { startModes } from './store/modeOrder'
import { watchLastRing } from './store/padMode'
import { watchStartMode } from './store/startMode'
import { watchMelodyStart } from './store/melodyStart'
import { startMelodySync } from './store/melodySync'
import { useOldPadHeld, watchMainOrView } from './store/mainOrView'
// The tutorial's staged things and the waits on them (registered on load; stages only while it runs).
import './tutorial/director'
// The Earth route's waits: a stop picked, BOARD, RIDE.
import './tutorial/earthRoute'
import './tutorial/buildRoute'
import './tutorial/terrainRoute'
// The tour's pieces for MAIN and VIEW: its waits, homes, VIEW aim and the box's facing.
import './tutorial/mainView'
// The Straylight route's OPEN STRAYLIGHT CAFE: the invite in a new tab.
import './tutorial/straylight'
// The final card's DUNGEON, when games are on for this device.
import './tutorial/dungeon'
import { GameView } from './game/GameView'
import { useGuard } from './hooks/useCover'
import { InventorySheet, TerrainView } from './terrain/TerrainView'
import { ViewHotbar } from './terrain/Hotbar'
import { VoidsirenAtLock } from './terrain/voidsiren/VoidsirenHand'
import { SlotPulse } from './terrain/SlotPulse'
import { useViewBag } from './terrain/TerrainDock'
import { useTerrain } from './store/useTerrain'
import { useWorkshop } from './store/useWorkshop'
import { useGame } from './store/useGame'
import { GameChip } from './hud/GameChip'
import { TvScreen } from './hud/TvScreen'
import { isTvPath, useTv } from './store/useTv'
import { isBroadcast, reloadBroadcast } from './lib/tv/broadcast'
import { parseDemoRoute } from './lib/demoRoute'
import { startWorkshopRoute } from './lib/workshopRoute'
import { restoreAfterUnfinishedTour, useDemo } from './store/useDemo'
import { FailureLine } from './hud/FailureLine'
import { ToastChip } from './hud/ToastChip'
import './store/saidFailure'
import { BlueprintUnlockExamine, BlueprintUnlockLine, useBlueprintUnlockWatch } from './hud/BlueprintUnlockChip'
import { PinnedBlueprint } from './hud/blueprint/PinnedBlueprint'
import { SignerStuckChip, SignerUiHost } from './hud/SignerControls'
import { TutorialToast } from './hud/TutorialToast'
import { watchTutorialToast } from './tutorial/toast'
import { watchDeployToast } from './store/deployToast'
import { StarredPlaceCard } from './hud/StarredPlaceCard'
import { LootDetail } from './hud/LootDetail'
import { NearbyLootModal } from './hud/NearbyLootModal'
import { CloudApproval, CreditedModal, InvoiceModal, PaidModal } from './hud/InvoiceModal'
import { HosakaOffer } from './hud/HosakaOffer'
import { HopHoldPanel } from './hud/HopHoldPanel'
import { ChainConflictPrompt } from './hud/ChainConflict'
import { ChainStatusModal, ChainStatusNotice } from './hud/ChainStatus'
import { ChainStoreTrial } from './hud/ChainStoreTrial'
import { BrokenChainChip, BrokenChainModal } from './hud/BrokenChain'
import { VersionChip } from './hud/VersionChip'
import { startVersionGate, useVersionGate } from './lib/versionGate'
import { HosakaPulse } from './hud/HosakaPulse'
import { RideDock, RidePad } from './hud/RideDock'
import { padShows, rideScreenNow, useRideScreen } from './store/rideScreen'
import { useOfferView } from './store/useOffer'
import { useDiscovery } from './hooks/useDiscovery'
import { Hud } from './hud/Hud'
import { KeyLockGate } from './hud/KeyLock'
import { Targets } from './hud/Targets'
import { WatchedWellMarks } from './hud/WatchedWellMarks'
import { PersonModal } from './hud/PersonModal'
import { ProfileView } from './hud/ProfileView'
import { ProfileModal } from './hud/ProfileModal'
import { useProfileView } from './store/useProfileView'
import { TouchControls } from './hud/TouchControls'
import { RegionChip } from './hud/RegionChip'
import { useRegion } from './store/useRegion'
import { WalkLookSphere } from './hud/WalkLookSphere'
import { WalkMouseLock } from './hud/WalkMouseLock'
import { recaptureOnTap } from './hooks/useMouseLock'
import { ViewFlyButtons } from './hud/ViewFlyButtons'
import { ScanControls } from './hud/ScanControls'
import { SyncWarning } from './hud/SyncWarning'
import { RouteOverlay } from './hud/RouteOverlay'
import { CursorReadout } from './hud/CursorReadout'
import { ViewMenu } from './hud/ViewMenu'
import { MenuButton } from './hud/MenuButton'
import { Compass3D } from './scene/Compass3D'
import { useInVehicle, VehicleExit } from './hud/VehicleHud'
import { RightShipButton } from './hud/RightShipButton'
import { RecentreButton } from './hud/RecentreButton'
import { PlaneChip } from './hud/PlaneChip'
import { PresenceChip } from './hud/PresenceChip'
import { FlareChip, useFlaresLoop } from './hud/FlareChip'
import { AuroraChip, useAurorasLoop } from './hud/AuroraChip'
import { MarkerLine, useMarkersLoop } from './hud/MarkerChip'
import { useGravityWells } from './store/useGravityWells'
import { startPresence } from './store/usePresence'
import { startLiveState } from './store/liveState'
import { hydrateRoster } from './store/useRoster'
import { ChatDock } from './hud/ChatDock'
import { useChatFeed } from './hooks/useChatFeed'
import { setQuietUnfold, useChat } from './store/useChat'
import { watchConnectivity, watchTabReturn } from './lib/relay'
import { Scene } from './scene/Scene'
import { useCanvasTap } from './hooks/useCanvasTap'
import { useViewDock, viewDockNow, viewSceneTap } from './hooks/useViewTouch'
import { setMenuCovering, useKeyboard } from './hooks/useKeyboard'
import { useModalUp } from './hooks/useEscape'
import { useProofListener } from './hooks/useProofListener'
import { useIsMobile } from './hooks/useIsMobile'
import { useMenuIsOpen, useMenuOpen } from './hooks/useMenuOpen'
import { armMenuSlide } from './hooks/useMenuInset'
import { useTargets } from './hooks/useTargets'
import { startCalibration } from './lib/calibration'
import { startPublisher } from './lib/publisher'
import { startSelfSync } from './lib/selfSync'
import { startMutes } from './store/useMutes'
import { startHidesSync } from './store/hidesSyncLive'
import { startMiningStats } from './store/miningStatsLive'
import { startInventorySync } from './store/inventorySyncLive'
import { startStarredChunks } from './store/starredChunksLive'
import { startPlayerSync } from './store/playerSyncLive'
import { startDesignsSync } from './store/designsSync'
import { startSavedMelodies } from './store/savedMelodiesLive'
import { SavedChunks } from './terrain/SavedChunks'
import { watchBlockedSpectation } from './lib/spectator'
import { startTracker } from './lib/tracker'
import { useCyberspace } from './store/useCyberspace'
import { useHyperspace } from './store/useHyperspace'
import { useSecrets, watchFocus } from './store/useSecrets'
import { useInventory } from './store/useInventory'
import { useShardFolders } from './store/useShardFolders'
import { startPersonalLists } from './store/personalStart'
import { useFound } from './store/useFound'
import { watchComeBack } from './store/comeBack'
import { watchMyAvatar } from './store/useAvatars'
import { setSyncPriority } from './lib/hyperspace/anchors'

/** How long after the panels open the anchor sync goes full tilt. */
const SYNC_PRIORITY_DELAY_MS = 1500
import { useShards } from './store/useShards'
import { useBuilder } from './store/useBuilder'
import { useNoHud, useXorBits } from './store/hudSwitches'
import { hiddenIn, hidesAny, useHideChoice } from './store/avatarHide'
import { fingerInput } from './hooks/useFingerInput'
import { badNoticeUp, chatHeldNext, holdHud, noHudApplies, useMenuReveal, useNoHudKeys, useNoHudTouches } from './hud/noHud'
import { withoutFlares, withoutHidden } from './lib/targets'
import { CHAT_COVERS_PAD, linkChatAndPad, tapScene, usePad } from './store/usePad'

/** A stable empty list for a step that keeps no chips, so the selector never churns. */
const EMPTY_KEEP: ReadonlyArray<'nearby' | 'chain'> = []

export default function App(): JSX.Element {
  // Landing on /tv, the first render is already TV's alone, as it will be
  // once TV starts (in the effect below): the panels would mount for one
  // render and ask the relays for megabytes (every bag, the avatars) ahead
  // of TV's first question, on the same sockets.
  const [tvLanding, setTvLanding] = useState(() => isTvPath(window.location.pathname))
  // Reactions and comments that tag you: the first page per identity, then a poll.
  useNotificationsLoop()
  // Beacon flares: everyone's of the last ten minutes, and each newly lit as a notice (hud/FlareChip.tsx).
  useFlaresLoop()
  // Auroras over the room you stand in (hud/AuroraChip.tsx, store/useAuroras.ts).
  useAurorasLoop()
  // The Region Markers of the room you stand in, and yours synced (hud/MarkerChip.tsx): nothing while the Marker is off.
  useMarkersLoop()
  // New private messages from your agents, for the dot on AGENTS and the
  // toast; only while you have an agent (arkinox, 2026-10-11).
  useAgentDmWatch()
  // The keyboard is unconditional. The on-screen controls are a second way in,
  // not a replacement: both call the same store actions, so WASD and the pad
  // cannot drift apart, and nothing about having a pointer takes the keys away.
  useKeyboard()
  useProofListener()
  // The chain drains to the relay from here on, whenever Live is on, and the
  // targets' positions are kept current.
  useEffect(() => { startVersionGate(); startPublisher(); startTracker(); startPresence(); startLiveState(); startSelfSync(); startMutes(); startHidesSync(); startMiningStats(); startStarredChunks(); startSavedMelodies(); startInventorySync(); startFeats(); watchBlockedSpectation(); startCalibration(); void useCyberspace.getState().initSigner(); useHyperspace.getState().startSync(); watchMyAvatar(); void useSecrets.getState().load(); void useInventory.getState().load(); void useBlueprints.getState().load(); void import('./lib/blueprint/smashRun').then((m) => m.startSmashes(), () => { /* asked again when the app next opens */ }); startCompilerGrant(); startLadder(); startSpriteWatch(); startCodexFinds(); startPlayerSync(); startDesignsSync(); void useShardFolders.getState().load(); void useFound.getState().load(); watchComeBack(); startPersonalLists(); watchFocus(); watchNearbyReturn(); watchDoorReturn(); watchNearbyOpen() }, [])
  // onosendai.tech/C/<hex>: a place or a region to open on, and Back and
  // Forward over the ones the View box opens (store/useCoordRoute.ts).
  useEffect(() => {
    const stop = startCoordRoute()
    const unwatch = watchCoordRouteHistory()
    return () => { stop(); unwatch() }
  }, [])
  // ?traveller on a preview build: the view is taken to one passing (scene/sprites/seekTraveller.ts).
  useEffect(() => { startSeekTraveller() }, [])
  // PREVIEW ONLY: the Mossweave test course laid where you stand, on a page opened with ?mosscourse=1 (lib/materials/mossCourse.ts). Nothing elsewhere.
  useEffect(() => { void import('./lib/materials/mossCourse').then((m) => m.startMossCourse(), () => { /* no course this visit */ }) }, [])
  // PREVIEW ONLY: the blocks lab, every material as a block and the Brawler built of them, laid where you stand on a page opened with ?blocklab=1 (lib/materials/blockLab.ts).
  useEffect(() => { void import('./lib/materials/blockLab').then((m) => m.startBlockLab(), () => { /* no lab this visit */ }) }, [])
  // onosendai.tech/G/<hex>: a cairn's glyphs, looked up in the View panel's
  // GLYPHS (store/useCairns.ts); the address goes back to the root.
  useEffect(() => { startGlyphRoute() }, [])
  // onosendai.tech/demo (or /demo/<step>): the guided tour (store/useDemo.ts).
  useEffect(() => {
    const step = parseDemoRoute(window.location.pathname)
    if (step !== null) useDemo.getState().start(step || undefined)
    else restoreAfterUnfinishedTour()
    // Back off /demo while the tour runs leaves it, as EXIT does; Forward
    // onto a /demo entry starts it again, as loading that address would.
    const onPop = (): void => {
      const at = parseDemoRoute(window.location.pathname)
      const d = useDemo.getState()
      if (at === null && d.active) d.exit()
      else if (at !== null && !d.active) d.start(at || undefined)
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])
  // The first-arrival tutorial (store/useTutorial.ts): with this device's
  // switch on (tutorial/gate.ts, on by default since 2026-11-13), a
  // brand-new identity gets the tutorial and a player who left one
  // unfinished resumes it.
  // The newcomer view (newcomer/useNewcomer.ts): a first arrival's run makes
  // it a newcomer, each step it reaches brings in its part of the screen, and
  // a finish or a skip ends it. Before the tutorial's watcher, so it hears the
  // run start.
  useEffect(() => watchNewcomer(), [])
  useEffect(() => watchFirstArrival(), [])
  // ?mode=view or ?mode=region on arrival: the mode wins over the first
  // arrival on that load, never over a run already going (store/arrivalMode.ts).
  useEffect(() => watchArrivalMode(), [])
  // MODES (store/modeOrder.ts): the player's list follows the identity, the
  // dim mode button remembers the last ring mode, and the app starts in the
  // list's Default Mode on a plain load (store/startMode.ts).
  useEffect(() => { startModes() }, [])
  useEffect(() => watchLastRing(), [])
  useEffect(() => watchStartMode(), [])
  // ?melody=1, on previews only: a melody chest where you stand, its card up (store/melodyStart.ts).
  useEffect(() => watchMelodyStart(), [])
  // Your melodies to your other devices, hours after a lock is made (store/melodySync.ts).
  useEffect(() => startMelodySync(), [])
  // Past the tour the old HOP is never left standing empty: MAIN, or VIEW where a flow set the cursor (store/mainOrView.ts).
  useEffect(() => watchMainOrView(), [])
  // The tutorial toast for a returning player who has not finished it (tutorial/toast.ts).
  useEffect(() => watchTutorialToast(), [])
  // How a hide is going, in the toast rather than on the deploy bar's button (store/deployToast.ts).
  useEffect(() => watchDeployToast(), [])
  // Portals around you: ENTER when you step into one (store/usePortals.ts).
  useEffect(() => watchPortals(), [])
  // onosendai.tech/tv: Cyberspace TV (store/useTv.ts). Back off /tv turns
  // it off, Forward onto /tv turns it on, as loading that address would.
  useEffect(() => {
    // An address TV cannot open now (BUILD, a deploy, the tour) is put
    // back to /, so it never says /tv over a scene that is not TV.
    const open = (): void => {
      if (useTv.getState().start()) return
      // The stream waits and tries again (lib/tv/broadcast); it never leaves /tv.
      if (isBroadcast()) { reloadBroadcast(); return }
      try { window.history.replaceState(null, '', '/') } catch { /* no history here */ }
    }
    if (isTvPath(window.location.pathname)) open()
    setTvLanding(false)
    const onPop = (): void => {
      const at = isTvPath(window.location.pathname)
      const tv = useTv.getState()
      if (!at && tv.on) tv.stop()
      else if (at && !tv.on) open()
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])
  // onosendai.tech/workshop: the shard workshop, as OPEN WORKSHOP opens it (lib/workshopRoute.ts).
  useEffect(() => startWorkshopRoute(), [])
  // The feeds that watch other people, the loot and the anchors are reissued
  // when the tab returns from a real absence or the network comes back; a
  // socket that died while the tab was away looks open and delivers nothing.
  useEffect(() => watchConnectivity(), [])
  // The Avatars list kept on this device is read now, so the menu opens on
  // it; the relays are asked when the panel first mounts (useRoster).
  useEffect(() => { void hydrateRoster() }, [])
  // A cloud job paid or computing when the tab last closed is picked up here,
  // if the chain head is still the one it was bound to. Also fetches the caps.
  useEffect(() => { void useCyberspace.getState().resumeCloudJob() }, [])
  // Cubes from a staged hop whose move landed before they finished: the
  // ticket outlives the tab, so a phone put away mid job collects on return.
  useEffect(() => { void useCyberspace.getState().collectCloudKeys() }, [])
  // Back from the wallet: a phone suspends the tab while another app is up,
  // so the invoice poll's timer is still counting when the tab returns. Ask
  // HOSAKA at once instead of waiting the interval out; harmless otherwise.
  // After a real absence (not a focus: an extension's DENY gives the focus
  // back), a relay whose AUTH failed while the signer was away signs in
  // again, and the lists it refused read again once it does (useLoot).
  useEffect(() => watchTabReturn(() => {
    const s = useCyberspace.getState()
    s.wakeSigner()
    s.checkCloudPayment()
  }), [])

  const isMobile = useIsMobile()
  // Spectating locks the panels: they describe you, and the scene is not about
  // you right now. The bar carries what matters and the way out.
  const spectating = useCyberspace((s) => s.spectate !== null)

  // Panels start open on a desktop and closed on a phone, and after that the
  // hamburger owns it on both. It used to be derived from the breakpoint, which
  // was necessary while the hamburger only existed on mobile: a stored `false`
  // would have stranded a desktop HUD with no control to bring it back. With
  // the hamburger on both, open or closed is kept across a refresh, and the
  // default above is only for a first visit (hooks/useMenuOpen.ts).
  const [panelsOpen, setPanelsOpen] = useMenuOpen(!isMobile)
  // The HUD slides inside the menu's columns as it opens and closes on a
  // wide screen, but not as the page loads with it open (hooks/useMenuInset).
  useEffect(armMenuSlide, [])
  // The newcomer view keeps the menu, and each part below, out of sight until
  // the tour reaches it (newcomer/reveal.ts); outside it everything shows.
  const veil = useRevealClass()
  const veiledParts = rootVeil(useRevealState())
  const shows = (id: Parameters<typeof veil>[0]): boolean => veil(id) !== ' nc-veiled'
  const showPanels = panelsOpen && !spectating && shows('menu')
  // M opens and shuts the menu only where the hamburger can (hooks/useMenuOpen.ts toggleMenuOpen).
  const menuToggleable = !spectating && shows('menu')
  useEffect(() => { useMenuIsOpen.setState({ toggleable: menuToggleable }) }, [menuToggleable])

  // Reading a hidden thing owns the screen: the top-aligned modal sits where
  // the instrument stack lives, so the stack stands aside and the hamburger
  // folds instead of layering underneath it. This is also what closes the
  // panels when a Stash row opens your own thing: the wire record that did
  // it on a phone is part of this card now (arkinox, 2026-10-20).
  const secretOpen = useShards((s) => s.selectedSecret !== null)
  useEffect(() => { if (secretOpen) setPanelsOpen(false) }, [secretOpen])
  // Deploying is the same kind of thing: the bar sits at the top, the panels
  // close at once so the scene is clear to choose a place, and the
  // instruments and compass stay out of the way until it is placed or dropped.
  const deploying = useShards((s) => s.pending !== null)
  useEffect(() => { if (deploying) setPanelsOpen(false) }, [deploying])
  // VIEW from the position panel or a target: on a phone the panels cover the
  // scene, so the view they asked for closes them; RETURN is on the bar.
  const driving = useCyberspace((s) => s.focus?.drive === true)
  const stationView = useHyperspace((s) => s.viewOwned)
  // The line scrubber open (H, the view menu's HYPERSPACE): it shows while the chips are folded too.
  const scrubOpen = useHyperspace((s) => s.scrubHeight !== null)
  // A region tapped in the Secrets list is the same kind of asking: the panels
  // are what you were reading, and the region is what you asked to see.
  const viewingSecret = useSecrets((s) => s.focused !== null)
  // Any view that begins, driven or not: VIEW on a Nearby Loot row while
  // spectating ends the spectation, and the panels hidden behind it would
  // come straight back over the thing just asked for.
  const viewing = useCyberspace((s) => s.focus !== null)
  // BUILD from the Stash panel, even from a view already driven: the scene is
  // where building happens, so on a phone the panels fold away.
  const building = useBuilder((s) => s.active)
  // WALK, and TERRAIN which walks under it: first person, no pending move to cost (XOR BITS steps aside).
  const walkingNow = useCyberspace((s) => s.walking)
  const touring = useDemo((s) => s.active)
  // The first-arrival tutorial hides the top-left chips to cut clutter, save
  // the few a step teaches with by name (feedback item 3). They all come back
  // when it is exited or finished.
  const tutorialActive = useTutorial((s) => s.active)
  const tutorialKeep = useTutorial((s) => (s.active ? (s.script.steps[s.index]?.keepChips ?? EMPTY_KEEP) : EMPTY_KEEP))
  const keepsChip = (name: 'nearby' | 'chain'): boolean => !tutorialActive || tutorialKeep.includes(name)
  // A newer deploy that refuses moves or saves (lib/versionGate.ts): its bar shows even in the tutorial.
  const versionBlocked = useVersionGate((s) => s.verdict === 'blocked' || s.savesBlocked)
  // Region mode (store/useRegion.ts) clears the stack under its chip the same way.
  const regionOn = useRegion((s) => s.active)
  // The arrow chip under the stack puts every chip away, unmounted, and
  // brings them back (hud/ChipFold.tsx; owner, 2026-11-26), kept per
  // identity (store/chipsFold.ts). Not in the tutorial or the /demo tour,
  // which teach with chips by name: there they all show, and no arrow.
  const foldOffered = useChipsFoldOffered()
  const chipsFolded = useChipsFolded() && foldOffered
  const chipPhase = useChipFoldPhase(chipsFolded, useReducedMotion())
  // XOR BITS, off unless turned on in Settings > Interface (owner, 2026-12-03; store/hudSwitches.ts).
  const xorBitsOn = useXorBits()
  // The question bubble lives in the menu; on a phone the menu covers the
  // scene, so starting the tour from it closes it. Only on the start:
  // opening the menu during the tour (its menu step) leaves it open.
  useEffect(() => { if (touring && isMobile) setPanelsOpen(false) }, [touring, isMobile])
  useEffect(() => { if ((driving || stationView || viewingSecret || viewing || building) && isMobile) setPanelsOpen(false) }, [driving, stationView, viewingSecret, viewing, building, isMobile])
  // A second VIEW (or RECENT) into a view already driven, as in BUILD mode
  // where VIEW is how the build cursor jumps: none of the flags above change,
  // so the fold above does not fire again and the menu stayed over the place
  // just asked for. A driven view's focus is replaced on every VIEW; with the
  // menu covering the scene nothing else can replace it (the pad and the keys
  // stand down), so a new one is always a VIEW from the panels.
  const drivenFocus = useCyberspace((s) => (s.focus?.drive ? s.focus : null))
  useEffect(() => { if (drivenFocus && isMobile) setPanelsOpen(false) }, [drivenFocus, isMobile])

  // Only a phone has to choose between reading the panels and driving. On a
  // desktop there is room for both at once.
  const menuCrowded = isMobile && showPanels
  // TERRAIN's compass has the chunk you are in at its centre, your cell a red dot in it (scene/Compass3D).
  const terrainOn = useTerrain((s) => s.active)
  // The BAG, in MAIN or in a VIEW opened from MAIN (terrain/Hotbar.tsx ViewHotbar), at every size: nothing of the HUD
  // shows behind it but the hotbar (owner, 2026-12-05). What is drawn over the scene steps aside (crowded) and comes
  // back when it closes; the pad, the rows and the hotbar stay mounted, hidden in place (styles.css .app--bag), so
  // nothing moves.
  // Opened anywhere else (the menu's ITEMS past a VIEW of a far place, the newcomer's modes), it stands in a room of its
  // own (bagAlone), so the menu's ITEMS buttons always open it and no mode is changed to show it.
  const viewBag = useViewBag()
  const sheetOpen = useTerrain((s) => s.sheet)
  // Mid-ride the bag is in GO's layer, as in GO (hud/RideDock.tsx).
  const rideScreen = useRideScreen()
  const rideHome = rideScreen === 'home'
  const bagAlone = sheetOpen && !terrainOn && !viewBag && !rideHome
  const bagOpen = sheetOpen && (terrainOn || viewBag || rideHome || bagAlone)
  const crowded = menuCrowded || bagOpen
  // The menu, the workshop, a game, the tour (/demo) or TV starting puts the bag away, so it never comes back over them.
  const workshopOpen = useWorkshop((s) => s.open)
  const inGame = useGame((s) => !!s.session)
  const tvOn = useTv((s) => s.on)
  const coveredByMore = showPanels || workshopOpen || inGame || touring || tvOn
  useEffect(() => { if (coveredByMore && useTerrain.getState().sheet) useTerrain.getState().setSheet(false) }, [coveredByMore])
  // The keys stand down with the pad while the menu covers the scene.
  useEffect(() => { setMenuCovering(crowded) }, [crowded])

  // While the HOSAKA offer card is up it has the screen to itself: the panels,
  // instruments, compass and pad step aside until the cursor comes back
  // within reach, NOT NOW, or the menu opens.
  // Kept here as a flag that OfferWatch sets: the offer is worked out from the
  // cursor, and reading it here re-rendered the whole app (every chip, panel
  // and modal host) on every WALK press and every landing (arkinox,
  // 2026-10-30: walking stuttered).
  const [offerUp, setOfferUp] = useState(false)
  // The compass and the plane letter on it go out of the way together.
  // Riding a vehicle (the Cyber Hornet, a hovercraft racer; hud/VehicleHud.tsx): no compass, LOOK stands in its place.
  const vehicleOn = useInVehicle() && terrainOn
  const compassHidden = crowded || offerUp || deploying || !shows('compass') || vehicleOn

  // Escape closes the menu after any modal and before any chip (arkinox,
  // 2026-10-01: "ESC should exit modals, then exit menu, then close ui
  // overlay chips"). On a desktop too, where the panels start open beside
  // the scene: one order everywhere, and the hamburger puts them back. Only
  // while they are on screen, so the HOSAKA card standing them aside, or
  // spectating locking them, leaves Escape for what is showing instead. The menu button keeps it (hud/MenuButton.tsx).

  // The anchor backfill runs full tilt while the panels are open (the sync
  // numbers are being watched) and breathes between batches while they are
  // closed, so playing in the scene gets the frames. Full tilt starts a
  // moment after the panels open, not with them: on a phone the batches
  // (index merges, signature checks) landed in the very frames the menu was
  // trying to paint and the open took over a second.
  useEffect(() => {
    if (!showPanels) { setSyncPriority(false); return }
    const t = window.setTimeout(() => setSyncPriority(true), SYNC_PRIORITY_DELAY_MS)
    return () => window.clearTimeout(t)
  }, [showPanels])

  const padOpen = usePad((s) => s.open)
  // Read again on every change of the query (a phone turned on its side), not once per render.
  const [chatCoversNow, setChatCoversNow] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.(CHAT_COVERS_PAD).matches)
  useEffect(() => {
    const mq = typeof window !== 'undefined' ? window.matchMedia?.(CHAT_COVERS_PAD) : undefined
    if (!mq) return
    const on = (): void => setChatCoversNow(mq.matches)
    on()
    mq.addEventListener?.('change', on)
    return () => mq.removeEventListener?.('change', on)
  }, [])
  // The open chat dock where it covers the controls' column (usePad CHAT_COVERS_PAD): no CONTROLS chip over it.
  const chatHasColumn = useChat((s) => s.open) && chatCoversNow
  // On a phone the open chat dock runs through the controls' column, so the
  // two take turns there: whichever was opened last wins (usePad).
  useEffect(() => linkChatAndPad(() => window.matchMedia(CHAT_COVERS_PAD).matches), [])
  const [viewMenuOpen, setViewMenuOpen] = useState(false)
  // The pad no longer depends on being at your own head. Off-head it empties
  // its movement cells and keeps its scale ones (TouchControls), because scale
  // is the one axis that still means something while viewing or spectating.
  // Hidden, not unmounted, while a modal is up: the pad hovered over every
  // modal (arkinox, 2026-10-10), but it also owns the SWITCH TO LIVE
  // confirmation, which is a modal itself. Unmounting the pad when that card
  // opened took the card with it, and LIVE could not be reached (arkinox,
  // the same evening: "the local button is stuck"). The card portals to the
  // body, so a hidden pad still shows it; the pad's open state is kept, so
  // it is back the moment the last modal closes.
  const modalUp = useModalUp()
  // The gravity well's placing card (hud/WellPlaceCard.tsx) sits where the pad's JUMP and stick are on a phone: the pad
  // waits while the card is on screen, and only then.
  const wellPlacing = useGravityWells((s) => s.cardShown)
  // Past the tour the old pad never shows: not while MAIN or VIEW is about to open (a load, a switch, MAIN closing into
  // HOP), and so not when the menu closes over it either (store/mainOrView.ts oldPadHeld; owner, 2026-12-05).
  const oldPadHeld = useOldPadHeld()
  // Mid-ride past the tour the screen keeps the HUD you rode from (hud/RideDock.tsx, store/rideScreen.ts): no old pad and
  // no CONTROLS chip; VIEW over the ride draws VIEW's row as any VIEW does.
  const showPad = padShows({ open: padOpen, menuCrowded, held: oldPadHeld, ride: rideScreen })
  // No HUD on (below), hidden or back for a moment: read by the scene tap, which then never folds the controls.
  const noHudOnRef = useRef(false)

  const onSceneTap = useCallback(() => {
    // WALK on a desktop: a tap on open scene takes the mouse again for looking (hooks/useMouseLock.ts), and folds nothing.
    if (recaptureOnTap()) return
    // A tap while the view menu is up dismisses that first, so one gesture never
    // has two meanings.
    if (viewMenuOpen) { setViewMenuOpen(false); return }
    // VIEW with a finger: a tap puts the cursor where it landed (lib/viewTap.ts), and folds nothing. No shard or other
    // thing claimed the click, so the cell the tap pointed at is the cursor's (scene/ViewTapLayer.tsx).
    // VIEW with a mouse: a click puts the cursor where it pointed, as a finger's tap (owner, 2026-12-18), and still folds
    // the CHAT where it covers the pad; one that pointed nowhere goes on as before (hooks/useViewTouch.ts viewSceneTap).
    if (viewSceneTap()) return
    // While the tutorial runs the controls stay out, so a stray tap never
    // folds them and COMMIT is always there to press (feedback item 5).
    if (useTutorial.getState().active && usePad.getState().open) return
    // Under No HUD the stick, JUMP and DOWN are unseen but live (hud/noHud.ts): a tap on the scene leaves them where
    // the finger expects them, rather than fold them away out of sight, while the HUD is back for a moment too (review
    // of #1220). It still folds the chat where the chat covers them (usePad tapScene, as a mouse's click).
    if (noHudOnRef.current) { tapScene(true); return }
    // With the chat open over the controls, this folds the chat (usePad). A click from a mouse or trackpad folds
    // nothing else: the controls stay out (usePad tapScene; owner, 2026-12-07). The last input decides, read live, so a
    // touch laptop or an iPad used with its trackpad counts as a mouse until a finger lands (hooks/useFingerInput.ts).
    // VIEW's row folds for nothing either, a finger's tap included (a tap there that placed no cursor: a placing
    // session's, a region's, a spectation's): folded, VIEW fell back to the old layout, its star and ROUTE over CHAT
    // (owner, 2026-12-09, the touch part of item 25).
    // Nor does the HUD during a ride (hud/RideDock.tsx), as GO's never does.
    tapScene(!fingerInput() || viewDockNow() || rideScreenNow() !== 'off')
  }, [viewMenuOpen])
  // VIEW's row is always out: folded by anything while VIEW is up (or VIEW opened with them folded in a mode that still
  // folds), the controls come back, unless the chat is open over them on a phone, which hands them back as it folds
  // (usePad linkChatAndPad).
  const viewDockUp = useViewDock()
  const chatOpenNow = useChat((s) => s.open)
  useEffect(() => {
    if (!(viewDockUp || rideHome) || padOpen) return
    if (chatOpenNow && window.matchMedia?.(CHAT_COVERS_PAD).matches) return
    usePad.getState().setOpen(true)
  }, [viewDockUp, rideHome, padOpen, chatOpenNow])
  // Cyberspace TV has the screen to itself: the panels, chips, pad and
  // modals are about you, and the picture is not. A tap on the picture
  // does nothing (it used to fold the hidden pad: review of #370).
  const tv = useTv((s) => s.on)
  useCanvasTap(onSceneTap, !crowded && !tv)
  // A tap on a shard offers its card on the OPEN chip; any other tap on the scene, a switch of mode, identity or TV takes
  // that away (hud/shardOffer.ts, hud/ShardOfferChip.tsx).
  useShardOfferWatch()
  // A sprite's offer on the same line goes the same ways (hud/spriteOffer.ts, hud/SpriteOfferChip.tsx).
  useSpriteOfferWatch()
  // A blueprint seen without its chip is let go, and Y closes the bag the chip opened (hud/BlueprintUnlockChip.tsx).
  useBlueprintUnlockWatch()
  const spriteOffered = useSpriteOffer((s) => s.offer !== null)
  const shardOffered = useShardOffer((s) => s.offer !== null) || spriteOffered
  // A target marker on the screen's edge stands clear of the chips, the compass while it shows, and the menu button (hooks/useCover useGuard).
  const chipsGuard = useGuard()
  // The status row's real height for the panels it opens (it wraps on a narrow phone; hud/InstrumentStack.tsx).
  const rowHeight = useStatusRowHeight()
  const chipsRef = useCallback((el: HTMLElement | null) => { chipsGuard(el); rowHeight(el) }, [chipsGuard, rowHeight])
  const compassGuard = useGuard(!compassHidden)
  const menuGuard = useGuard()
  // Settings > Interface > No HUD (hud/noHud.ts; owner, 2026-12-03): with the
  // menu closed, the 3D view alone, the menu button shown for a few seconds
  // by a key, the whole HUD by a tap in the menu button's corner. Every part
  // of the screen below but the view, the menu button, a dialog and the
  // unseen live controls (.hudpad) is hidden by styles.css (.app--nohud), so
  // nothing is unmounted and all of it is back the moment the menu opens. On
  // a phone too, away from your head as at it (owner, 2026-12-10, item #50).
  const chipStops = useChipStops()
  const noticeUp = useNotices((s) => badNoticeUp(s.items))
  const noHudNow = noHudApplies({
    on: useNoHud(),
    menuOpen: showPanels,
    menuReachable: menuToggleable,
    guided: tutorialActive || touring,
    task: building || deploying || secretOpen || offerUp,
    elsewhere: workshopOpen || inGame || tv || tvLanding,
    // A chip that stops you or a red notice: hidden, a phone could never see it (the open menu covers the chips). The
    // OPEN chip a tap on a shard shows too: the HUD comes back with it, so the shard's card is one tap away, and goes
    // again once the chip is gone (hud/ShardOfferChip.tsx).
    waiting: chipStops || noticeUp || shardOffered,
  })
  useNoHudKeys(noHudNow)
  const menuShown = useMenuReveal((s) => s.shown)
  // The whole HUD back for a few seconds (a tap where the menu button sits; hud/noHud.ts revealHud): the screen as if
  // No HUD were off, each touch of it starting the time again.
  const hudBack = useMenuReveal((s) => s.all)
  useNoHudTouches(noHudNow && hudBack)
  const noHudHides = noHudNow && !hudBack
  useLayoutEffect(() => { noHudOnRef.current = noHudNow })
  // An open bag or view menu holds the whole HUD back while No HUD is on, and it goes a few seconds after it closes
  // (hud/noHud.ts holdHud; review of #1220): nothing in use vanishes from under you. The chat only while it is the
  // player's: opened under No HUD (it never opens itself then, store/useChat.ts quietUnfold) or focused, so other
  // players speaking never bring the HUD back.
  const chatOpen = useChat((s) => s.open)
  const [chatHeld, setChatHeld] = useState(false)
  const chatWasOpen = useRef(chatOpen)
  useEffect(() => {
    setChatHeld((held) => chatHeldNext({ wasOpen: chatWasOpen.current, open: chatOpen, noHudOn: noHudNow, held }))
    chatWasOpen.current = chatOpen
  }, [chatOpen, noHudNow])
  const [chatFocused, setChatFocused] = useState(false)
  useEffect(() => {
    if (!noHudNow) { setChatFocused(false); return }
    const read = (): void => setChatFocused(!!(document.activeElement as HTMLElement | null)?.closest?.('.chatdock'))
    read()
    document.addEventListener('focusin', read)
    document.addEventListener('focusout', read)
    return () => { document.removeEventListener('focusin', read); document.removeEventListener('focusout', read) }
  }, [noHudNow])
  useEffect(() => { setQuietUnfold(() => noHudOnRef.current); return () => setQuietUnfold(() => false) }, [])
  const hudInUse = sheetOpen || viewMenuOpen || (chatOpen && (chatHeld || chatFocused))
  useEffect(() => { if (noHudNow) holdHud(hudInUse) }, [noHudNow, hudInUse])
  // "You can still move" (owner, ruling B): with a finger, the controls are out whenever No HUD is on, so the unseen
  // stick, JUMP and DOWN are always there; a pad folded before No HUD took over comes back. Not while the chat has the
  // controls' column (usePad), where closing the chat brings them back.
  useEffect(() => {
    if (noHudNow && !padOpen && !chatOpen && fingerInput()) usePad.getState().setOpen(true)
  }, [noHudNow, padOpen, chatOpen])

  if (tv || tvLanding) {
    return (
      <div className="app">
        <WorldScans />
        <SceneGuard />
        <TvScreen />
      </div>
    )
  }

  return (
    <div className={`app${bagOpen ? ' app--bag' : ''}${vehicleOn ? ' app--vehicle' : ''}${noHudHides ? ' app--nohud' : ''}${noHudHides && menuShown ? ' app--nohud-shown' : ''}`} data-veil={veiledParts}>
      <WorldScans />
      <OfferWatch hidden={crowded || secretOpen} onChange={setOfferUp} />
      {/* A 3D view that cannot start (no WebGL 2 context on an old iPad, say)
          shows why, over the rest of the screen, instead of a black page. */}
      <SceneGuard />
      {!crowded && !offerUp && <TargetsHere />}
      {/* Over each wild well you watch, its code (hud/WatchedWellMarks.tsx), under the panels as the markers are. */}
      {!crowded && !offerUp && <WatchedWellMarks />}
      {!crowded && !secretOpen && !offerUp && !deploying && (
        <div ref={chipsRef} className={`instruments instruments--${chipPhase}`}>
          {/* Grouped, not ordered by hand (InstrumentStack.tsx): chips with a
              RETURN on top, what is true right now in the middle, toasts at
              the bottom (arkinox, 2026-10-14). */}
          {/* Folded, only the status row, its notices and the toasts go (owner, 2026-12-03: "if the fold arrow is folded,
              the entire BUILD interface is hidden - I think it needs to be shown no matter what"; PROPOSAL-v2.1
              decision 2). The return group, the working bars of a mode (BUILD's, a view's RETURN, region's), stays. */}
          <InstrumentStack folded={chipPhase === 'hidden'} groups={{
            // The status row, one line at the top (owner, 2026-12-03: the decluttered phone): the chain chip, which
            // carries LOCAL / LIVE as a dot and opens the explorer under the row, then NEARBY and who is here, each a
            // small count chip. During the tutorial only the chips a step names (feedback item 3), and MUTE ALL's way back while it is on.
            row: tutorialActive
              ? (keepsChip('chain') ? <ChainExplorer quiet beside={<>{keepsChip('nearby') ? <NearbyChip /> : null}<MutedChip /></>} /> : <div className="statusrow"><LiveChip />{keepsChip('nearby') ? <NearbyChip /> : null}<MutedChip /></div>)
              : <>
                {/* The Region Marker's own line, above the row, only while a name shows: otherwise nothing, and the row keeps its place at the top (hud/MarkerChip.tsx). */}
                <MarkerLine />
                {/* NOW PLAYING after the counts, so its coming and going moves no chip before it (owner, 2026-12-06: one row,
                    one size); a flare's chip after it, so a flare coming and going never moves NOW PLAYING (review of #1250). */}
                {/* Unpublished work is not said in the /demo tour or on TV (quiet; owner item 24), nor in the tutorial above. */}
                <ChainExplorer quiet={touring || tvOn} beside={<><NearbyChip /><PresenceChip /><NowPlayingChip /><FlareChip /><AuroraChip /></>} />
                {/* What needs you, one notice at a time under the row, +N for the rest (hud/NoticeLine.tsx). */}
                <NoticeLine />
              </>,
            return: <>
              {/* Out of the vehicle you ride: a chip with the others (hud/VehicleHud.tsx; owner, 2027-01-02). */}
              {vehicleOn && <VehicleExit />}
              <HyperspaceViewBar />
              <FocusBar />
              {/* Back to the CODEX from what one of its rows showed (hud/CodexBackButton.tsx). */}
              <CodexBackButton />
              {/* BUILD mode, where the free view's bar would be: it rides that view. */}
              <BuildBar />
              {/* Region mode's readout, under RETURN (hud/RegionChip.tsx):
                  null unless region mode is on (arkinox, 2026-11-11). */}
              <RegionChip />
              {/* Folded, the line scrubber the player opened (H, the view menu's HYPERSPACE) still shows, here,
                  with its Escape; unfolded it is drawn in its place among the statuses below. */}
              {chipPhase === 'hidden' && scrubOpen && !building && !touring && !regionOn && <LineScrubber />}
            </>,
            // Under the row, one line each, what needs you now: the notices.
            status: tutorialActive ? <>
              {/* During the tutorial only what is needed shows (feedback item
                  3): RELOAD TO MOVE (or TO SAVE), a broken chain and a game you are in,
                  which each stop you. */}
              {versionBlocked && <VersionChip />}
              <BrokenChainChip stopsOnly />
              <GameChip />
            </> : <>
              {/* A newer deploy, first of all when it requires a RELOAD to move (lib/versionGate.ts). */}
              <VersionChip />
              {/* A broken chain first: nothing else moves you until you respawn.
                  It stays in BUILD mode too; building is not moving. */}
              <BrokenChainChip />
              {/* Your head is inside a game ONOSENDAI plays, off screen: tap to go back in (DECK-0002 §7). */}
              <GameChip />
              {/* A portal near you, its USE (Y), or the RETURN PORTAL offer after arriving (store/usePortals.ts). */}
              <PortalChip />
              {/* The room you stand in, if you opened it: SHOW breathes its outline again (hud/RoomChip.tsx). */}
              <RoomChip />
              {/* TERRAIN's STAY IN THIS CHUNK on: CHUNK LOCK, with UNLOCK (J) (terrain/ChunkLockChip.tsx). */}
              <ChunkLockChip />
              {/* Publishing paused, a conflict waiting for a choice, or LIVE with nothing reachable: said on the notice
                  line under the row (it stood under the LIVE switch on the pad, which moved into the chain chip). */}
              <ChainStatusNotice />
              {/* BUILD mode keeps the stack to what building needs (arkinox,
                  2026-10-08): the line and XOR BITS step aside and come back
                  on exit. Region mode does the same (arkinox, 2026-11-11). */}
              {/* Not during the /demo tour (arkinox, 2026-10-15). The chip is a notice now: HYPERSPACE READY for a
                  few seconds when the line turns ready, a destination while one is set, and the scrubber while open
                  (it opens from the compass's view menu too). */}
              {!building && !touring && !regionOn && <LineScrubber />}
              {/* The tour's. Past it a ride is said under the arrow: RideBarLine below. */}
              <HyperspaceBar />
              {/* XOR BITS is the cost of a pending move: TERRAIN and WALK have none (owner, 2026-12-03). Off unless
                  turned on in Settings > Interface (store/hudSwitches.ts xorBits). */}
              {xorBitsOn && !building && !regionOn && !walkingNow && <BitReadout />}
              {/* Under XOR BITS while anything is unread (arkinox, 2026-09-28). */}
              <NotificationsToast />
              {/* Hidden audio held back until a tap (DECK-0007); what is playing is a count chip in the row above. */}
              <SoundChip />
            </>,
            toast: <>
              {/* A remote signer that let a move run out of time: LOG OUT or PAIR AGAIN from here (SignerControls.tsx). */}
              <SignerStuckChip />
              <ToastChip />
              {/* Haven't finished the tutorial yet? START or LATER (tutorial/toast.ts). */}
              <TutorialToast />
            </>,
          }} />
          {/* Under the last chip, or alone in the corner while they are away. */}
          {/* NEXT, the milestone ladder's goal, on the arrow's row, left of it, the arrow's size (hud/NextChip.tsx; owner,
              2026-12-19: "I want the next chip to sit left of the fold chip"). It slides away with the chips when they
              fold, and keeps its room, unseen, in BUILD, region mode and a game, so the arrow never moves for them. */}
          {foldOffered && (
            <div className="foldrow">
              {chipPhase !== 'hidden' && <NextChip />}
              <ChipFold phase={chipPhase} folded={chipsFolded} />
              {/* The HUD target's chip, right of the arrow, while a target is set: a tap takes it off (hud/TargetChip.tsx;
                  owner, 2026-12-28). Nothing after it, so its coming and going moves nothing; it fades with the chips. */}
              {chipPhase !== 'hidden' && <TargetChip />}
            </div>
          )}
          {/* A ride of yours: how far it is, or RIDE PAID, with its ways out (hud/HyperspaceBar.tsx). Folded or not. */}
          <RideBarLine />
          {/* OPEN and a shard's name after a tap on it (hud/ShardOfferChip.tsx): the stack's last line, under the arrow,
              folded or not, where its coming and going moves nothing. */}
          <ShardOfferLine />
          {/* HYPERSPACE for a block tapped in the scene, while it is selected (owner item 54, 2026-12-10): the stack's
              foot, as the OPEN chip, so its coming and going moves nothing (hud/LineScrubber.tsx BlockHyperspaceLine).
              Where the line scrubber is drawn: not in BUILD, the /demo tour, region mode or the tutorial. */}
          {!building && !touring && !regionOn && !tutorialActive && <BlockHyperspaceLine />}
          {/* A ride, a paid move or a key that did not happen. Folded or not, and it moves nothing (hud/FailureLine.tsx). */}
          <FailureLine />
          {/* A blueprint just earned: its picture, its name and OPEN, until opened or put away (hud/BlueprintUnlockChip.tsx).
              The stack's very last line, under the arrow and both lines above, folded or not: its coming and going
              moves no chip, arrow or line (owner rule: no layout jumps). */}
          <BlueprintUnlockLine />
        </div>
      )}
      {/* While placing, the stack steps aside for the scene, all but its toast:
          how the hide is going is said there, not on the bar's button (owner,
          2026-11-29; store/deployToast.ts). */}
      {!crowded && !secretOpen && !offerUp && deploying && (
        <div className="instruments instruments--shown">
          <ToastChip />
          <FailureLine />
        </div>
      )}
      {showPanels && !offerUp && <CrashNote where="the menu"><Hud menuOpen={menuCrowded} /></CrashNote>}
      <SpectateBar />
      {/* Hidden, never unmounted, while out of the way: each mount is a new WebGL context (scene/Compass3D). */}
      {/* The compass, the plane letter on its corner (styles.css .compassdock). */}
      <div ref={compassGuard} className="compassdock">
        {/* No HUD hides it too, so it draws nothing while out of sight (hud/noHud.ts). */}
        <Compass3D chunk={terrainOn} hidden={compassHidden || noHudHides} onTap={() => setViewMenuOpen((open) => !open)} />
        {/* D or I, the plane, on the compass's corner, out of the way with it (hud/PlaneChip). */}
        <PlaneChip hidden={compassHidden || noHudHides} />
      </div>
      {/* Back to the default view while a pan holds it off the cursor: under the compass, in the view menu's place (hud/RecentreButton). */}
      {/* Not riding a vehicle: its camera is the seat's or behind, no pan to undo, and LOOK stands where the compass was. */}
      {!crowded && !offerUp && !modalUp && !viewMenuOpen && !vehicleOn && <RecentreButton high={compassHidden} />}
      {/* RIGHT SHIP / LOCK UPRIGHT: in a ship, at the controls only (never the cursor's free VIEW), under the compass, faded in and
          out in place; RECENTER above goes under it should both ever be up (hud/RightShipButton, hud/CompassChip). */}
      <RightShipButton hidden={crowded || offerUp || modalUp || viewMenuOpen || compassHidden || noHudHides} />
      {/* Not while spectating: the spectate bar owns the bottom of the screen,
          and on a foldable's wide screen the folded CHAT chip sat on top of
          it. You cannot speak from someone else's head anyway. */}
      {!crowded && !offerUp && !deploying && !secretOpen && !spectating && shows('chat') && <ChatDock />}
      {!crowded && !offerUp && !deploying && viewMenuOpen && <ViewMenu onClose={() => setViewMenuOpen(false)} />}
      {/* Under No HUD unseen, and only the stick, JUMP and DOWN (GRAVITY) and VIEW's fly still take a finger (styles.css .hudpad). */}
      <div className="hudpad" hidden={modalUp || wellPlacing}>
        {showPad && !offerUp && <TouchControls />}
        {/* Not while placing: the deploy bar docks in this same corner
            (arkinox, 2026-10-12), and placing moves no avatar, so there is
            no route to show. */}
        {shows('route') && showPad && !offerUp && !deploying && <RouteOverlay />}
        {/* VIEW's cursor readout beside the cursor: DISTANCE, OPS, K and LCA while it is off your avatar; not while the bag, the
            phone's menu or the view menu is open (hud/CursorReadout.tsx). */}
        {showPad && !offerUp && !deploying && <CursorReadout hidden={viewMenuOpen || crowded} />}
        {/* WALK's look ball, in the bottom right over JUMP and DOWN
            (WalkLookSphere.tsx). It folds away with the pad, which a tap on
            the scene folds; not while the menu covers the scene or while placing. */}
        {!crowded && !offerUp && !deploying && <WalkLookSphere />}
        {/* GO's MOVE, JUMP and DOWN at rest during a ride (RideDock.tsx). */}
        {!crowded && !offerUp && !deploying && <RidePad />}
        {/* VIEW's fly, forward and back, in the dock above the menu button
            (ViewFlyButtons.tsx). */}
        {!crowded && !offerUp && !deploying && <ViewFlyButtons />}
        {/* SCAN's height and SCAN button, on VIEW's row in the hotbar's band (ScanControls.tsx). */}
        {!crowded && !offerUp && !deploying && <ScanControls />}
      </div>
      {/* Off-head too: tapping a block hides the pad like any scene tap, and
          without this there was no way to bring it back while viewing. Not
          while the open chat has the controls' column (usePad): folding the
          chat brings them back, and the chip sat over the bottom row's right
          end (owner, 2026-12-03: "a controls chip pops up in the right corner
          over things. That shouldn't be there"). */}
      {!crowded && !padOpen && !offerUp && !modalUp && !chatHasColumn && rideScreen === 'off' && (
        <button
          className="chip touchhint"
          onContextMenu={(e) => e.preventDefault()}
          onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); usePad.getState().setOpen(true) }}
          aria-label="Show controls"
        >CONTROLS</button>
      )}
      {/* The /demo tour's caption panel, only while the tour runs. Each coach
          has its own boundary: a caption that throws leaves the world drawn. */}
      <Guard where="the tour" onClose={() => useDemo.getState().exit()}><DemoCoach /></Guard>
      {/* The first-arrival tutorial's caption panel, only while it runs. CLOSE
          puts the run away (LATER), so the controls it hides come back. */}
      <Guard where="the tutorial" onClose={() => useTutorial.getState().pause()}><TutorialCoach /></Guard>
      {/* WALK's lag, centered over everything and touching nothing. */}
      <SyncWarning />
      {menuCrowded && <div className="mobile-overlay" />}
      <Workshop />
      {/* In-game mode: the game's world over everything, while you play one (DECK-0002 §2.3). */}
      <GameView />
      {/* TERRAIN's controls over the scene while it is on (store/useTerrain.ts); its blocks are drawn in the scene (scene/TerrainLayer.tsx). */}
      {/* Hidden under the open menu on a phone, as WALK's pad is (crowded); the carried block stays under everything. */}
      <TerrainView covered={menuCrowded} />
      {/* GO's HUD during a ride, in GO's own places (hud/RideDock.tsx). */}
      <RideDock covered={menuCrowded} />
      {/* The hotbar stays in a VIEW opened from MAIN: a typed slot places at the cursor (terrain/Hotbar.tsx ViewHotbar). */}
      {!menuCrowded && <ViewHotbar />}
      {/* The Voidsiren OPEN brings up at a chest or a door that opens to a melody, outside GO (in GO it comes from the hand, terrain/TerrainView.tsx). */}
      <VoidsirenAtLock covered={menuCrowded} />
      {/* The outline that closes in on a hotbar slot as it takes something (terrain/SlotPulse.tsx), over whichever bar is drawn. */}
      <SlotPulse />
      {/* The bag anywhere MAIN and VIEW's hotbar are not (bagAlone above): the same card, in a room of its own. */}
      {bagAlone && !menuCrowded && <div className="terrain-bagroom terrain-bagroom--alone"><InventorySheet /></div>}
      {/* WALK captures the mouse on a desktop, as TERRAIN does, with no cross: only a calm line that fades (WalkMouseLock.tsx). */}
      <WalkMouseLock />
      {/* The one hidden canvas that draws every list's shard pictures, there only while it has some to draw. */}
      <ThumbHost />
      {/* Docked in the lower left, a gap short of the pad while the pad is on
          screen (arkinox, 2026-10-12). */}
      <DeployBar pad={showPad && !offerUp && !modalUp} />
      {/* One boundary for the record and its neighbors: a crash in one modal
          shows its error where the modal was, and the scene stays up. */}
      <CrashNote where="a modal" closesCard>
        <StashModals />
        <BlueprintTool />
        {/* LOG OUT's confirm and PAIR AGAIN's QR, from the Identity panel or the chip. */}
        <SignerUiHost />
        {/* EXAMINE opened from the NEW BLUEPRINT chip, over the bag (hud/BlueprintUnlockChip.tsx). */}
        <BlueprintUnlockExamine />
        {/* The pinned blueprint's EXAMINE, shown and hidden with ` or the button left of BAG (hud/blueprint/PinnedBlueprint.tsx). */}
        <PinnedBlueprint />
        <SecretModal />
        <PublicShardModal />
        <ActionModal />
        <NotificationsModal />
        <AgentTalkHost />
        <LootDetail />
        <NearbyLootModal />
        <StarredPlaceCard />
        {/* A sprite's card, from its chip after a tap on it in the scene (hud/SpriteModal.tsx). */}
        <SpriteModal />
        {/* A skull's card, from a tap on it in the scene (hud/SkullCard.tsx). */}
        <SkullModal />
        {/* SAVED CHUNKS: the chunks you starred, each one's card and where it is (terrain/SavedChunks.tsx). */}
        <SavedChunks />
        <PersonModal />
        {/* Last, so a profile opened from any card above sits over it. */}
        <ProfileView />
        <ProfileEditor />
      </CrashNote>
      {/* HOP HERE's panel while it is held in VIEW (store/hopHold.ts). */}
      <HopHoldPanel />
      <HosakaOffer hidden={crowded || secretOpen} />
      {/* While the panels are open the job is on screen in Cloud compute; the pulse is for when it is not. */}
      {!showPanels && <HosakaPulse />}
      <CloudApproval />
      <InvoiceModal />
      <PaidModal />
      <CreditedModal />
      {/* A held chain that met a chain on the relays: up until answered, over everything. */}
      <ChainConflictPrompt />
      <PaidRideAsk />
      {/* The explanation behind the chain status strip under the LIVE/LOCAL switch. */}
      <ChainStatusModal />
      <ChainStoreTrial />
      {/* Which action broke your chain, why, and RESPAWN behind its warning. */}
      <BrokenChainModal />
      {/* A brought key that needs its password, over everything: nothing signs until it is answered (hud/KeyLock.tsx). */}
      <KeyLockGate />
      {/* The menu button, its ✕ while the menu is open (hud/MenuButton.tsx): in the bottom-left corner on its own plate
          where the open menu covers the scene, in the row's MENU slot where the row stays beside it. */}
      <MenuButton
        open={showPanels}
        panelsOpen={panelsOpen}
        setPanelsOpen={setPanelsOpen}
        covering={menuCrowded}
        terrainOn={terrainOn || rideHome}
        noHudNow={noHudHides}
        offerUp={offerUp}
        spectating={spectating}
        veil={veil('menu')}
        guard={menuGuard}
      />
    </div>
  )
}

/**
 * A boundary of its own for one part of the screen (hud/CrashNote), except on
 * the 24/7 stream: there every crash goes on to TvStandby (boot.tsx,
 * lib/tv/standby.ts), which stands by and reloads, because nobody can tap a
 * crash note on a stream. Fixed for the page, so it never remounts anything.
 */
function Guard({ where, closable, onClose, children }: { where: string; closable?: boolean; onClose?: () => void; children: ReactNode }): JSX.Element {
  return isBroadcast() ? <>{children}</> : <CrashNote where={where} closable={closable} onClose={onClose}>{children}</CrashNote>
}

/** The 3D view in its boundary, RELOAD only: closing would ask the browser for the same WebGL context again (README "Browsers"). */
function SceneGuard(): JSX.Element {
  return <Guard where="the 3D view" closable={false}><Scene /></Guard>
}

/**
 * The scans that follow where you are (hidden shards near you, the chat's
 * neighbours). Their own component, so a move re-renders this and not the
 * app: both read the anchor, which changes with every step.
 */
function WorldScans(): null {
  // The background scan for hidden shards near where you are looking.
  useDiscovery()
  useChatFeed()
  return null
}

/**
 * The targets' markers, positioned from where you stand; read here so a move
 * re-renders only them. An avatar hidden in the sector chip has none, unless
 * it is a target (lib/targets.ts withoutHidden, store/avatarHide.ts).
 */
function TargetsHere(): JSX.Element {
  const targets = useTargets()
  const hide = useHideChoice()
  // No beacon flare markers, nor their taps, during the first-arrival tutorial (review of #1250).
  const tutorial = useTutorialHidesFlares()
  const shown = useMemo(() => {
    const t = withoutHidden(targets, (pk) => hiddenIn(hide, pk), hidesAny(hide))
    return tutorial ? withoutFlares(t) : t
  }, [targets, hide, tutorial])
  return <Targets targets={shown} />
}

/**
 * Whether the HOSAKA offer card is up, handed to the app only when it
 * changes. Laid out before paint, so the panels step aside in the same frame
 * the card appears.
 */
function OfferWatch({ hidden, onChange }: { hidden: boolean; onChange: (up: boolean) => void }): null {
  const up = useOfferView(hidden) !== null
  useLayoutEffect(() => { onChange(up) }, [up, onChange])
  return null
}

/** Your own profile's editor, from the Identity panel's PROFILE or a profile's EDIT PROFILE (useProfileView). */
function ProfileEditor(): JSX.Element | null {
  const editing = useProfileView((s) => s.editing)
  return editing ? <ProfileModal onClose={() => useProfileView.getState().stopEditing()} /> : null
}
