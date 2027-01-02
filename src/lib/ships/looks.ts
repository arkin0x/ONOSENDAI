/**
 * looks.ts - where each ship kind's LOOK is wired to its flight
 * (lib/ships/flight.ts registerShipLook): its voice, its model, and whether
 * it has a cockpit of its own (drawn in the scene: scene/ShipCockpitLayer.tsx).
 *
 * The look side reads the flight in its own shape
 * (look/shipFlightState.ts); `lookState` is that shape, filled from
 * shipFlight every frame while seated, by the voice's update, which the
 * flight side calls first each frame (store/useShip.ts tickShip). The one
 * difference in meaning: the flight's yawRate is positive to the right, the
 * look's to the left.
 *
 * EVERY SHIP IS ITS OWN (owner, 2026-12-22: "unique engine noise ... unique
 * hud/layout ... unique accents and interactive lights", for every ship).
 * A kind brings, in SHIP_PARTS below: its voice (a definition on the one
 * voice graph, sound/shipVoice.ts), its cockpit with its own display and
 * lights, its hotbar picture and its toy. What they share is only what goes
 * in: the flight, in look/shipFlightState.ts. Its look from outside is its
 * entry in outside.ts, its speeds and what it runs on its entry in
 * shipDef.ts. A new ship is one entry in each and a folder of its own.
 */

import { registerShipLook, shipFlight, type ShipFlight, type ShipLook } from './flight'
import { APSIS, BRAWLER, HORNET_KINDS, NOCTURNE, SAILFIN, SHIP_KINDS, SKIFF, UNDERTOW, type ShipKind } from './shipDef'
import { buildBrawlerCockpit } from './brawler/brawlerCockpit'
import { brawlerData, loadBrawler } from './brawler/data'
import { brawlerLaunch, brawlerSeat } from './brawler/launch'
import { holdSplay, resetSplay } from './brawler/splay'
import { lastTube } from './brawler/tubeRack'
import { noteSeatLaunch } from './seatWeapon'
import { BRAWLER_SCALE, brawlerToyGeometry } from './brawler/model'
import brawlerIcon from './brawler/brawler.png'
import { BRAWLER_VOICE } from './sound/brawlerVoice'
import { buildHornetCockpit } from './hornet/hornetCockpit'
import { hornetModule, loadHornet } from './hornet/data'
import { chevronSvg } from './hornet/hud'
import { hornetColourOf } from './hornet/colour'
import { hornetKindId, type HornetColour } from './hornet/palette'
import { hornetToyGeometry } from './hornet/item'
import hornetIcon from './hornet/hornet.png'
/** Each colorway's hotbar picture, taken in the ship bay (scripts/ship-icon.mjs, INTO=src/lib/ships/hornet/paint), by its kind's id. */
const HORNET_PAINT_ICONS: Readonly<Record<string, string>> = Object.fromEntries(Object.entries(import.meta.glob<string>('./hornet/paint/*.png', { eager: true, import: 'default' })).map(([path, url]) => [path.replace(/^.*\/(\w+)\.png$/, '$1'), url]))
import { hornetSound } from './hornet/hornetVoice'
import { buildUndertowCockpit } from './undertow/undertowCockpit'
import { loadUndertow, undertowModule } from './undertow/data'
import { speedSvg } from './undertow/hud'
import { undertowToyGeometry } from './undertow/item'
import undertowIcon from './undertow/undertow.png'
import { undertowSound } from './undertow/undertowVoice'
import { buildHoverCockpit } from './hover/cockpit'
import { hoverToyGeometry } from './hover/item'
import { APSIS_CRAFT } from './apsis/craft'
import { loadApsis } from './apsis/data'
import { apsisSvg } from './apsis/hud'
import apsisIcon from './apsis/apsis.png'
import { apsisSound } from './apsis/apsisVoice'
import { NOCTURNE_CRAFT } from './nocturne/craft'
import { loadNocturne } from './nocturne/data'
import { nocturneSvg } from './nocturne/hud'
import nocturneIcon from './nocturne/nocturne.png'
import { nocturneSound } from './nocturne/nocturneVoice'
import { buildSailfinCockpit } from './sailfin/sailfinCockpit'
import { sailfinToyGeometry } from './sailfin/sailfinItem'
import sailfinIcon from './sailfin/sailfin.png'
import { SAILFIN_VOICE } from './sound/sailfinVoice'
import type { Cockpit } from './look/cockpit'
import { makeShipFlightState, type ShipFlightState } from './look/shipFlightState'
import { buildSkiffCockpit } from './skiff/skiffCockpit'
import { skiffToyGeometry } from './skiff/skiffItem'
import skiffIcon from './skiff/skiff.png'
import { FIRST_SHIP_VOICE } from './sound/firstShipVoice'
import { makeShipSound, shipSound, type ShipSound as Voice } from './sound/shipSound'
import type { ShipVoiceDef } from './sound/shipVoice'

/** What a kind of ship brings of its own. */
export interface ShipParts {
  /** Its voice: a definition on the one voice graph (sound/shipVoice.ts). */
  voice?: ShipVoiceDef
  /** Or a sound of its own altogether (the Cyber Hornet's recordings: hornet/hornetVoice.ts). */
  sound?: Voice
  /** Its cockpit, with its display and its lights. */
  cockpit: () => Cockpit
  /** The hotbar's picture, and its toy as a model made in code. */
  icon: string
  geometry: () => { positions: Float32Array; colors: Float32Array; index: number[] }
  /** A model in a chunk of its own, and where its WEAPON's LAUNCH leaves from (flight.ts ShipLook). */
  model?: ShipLook['model']
  launchFrom?: ShipLook['launchFrom']
  /** A display drawn on the screen over the scene from the seat (flight.ts ShipLook screenHud). */
  screenHud?: ShipLook['screenHud']
}

/** Each kind's own parts, by its id (lib/ships/shipDef.ts). */
export const SHIP_PARTS: Record<string, ShipParts> = {
  [SKIFF.id]: { voice: FIRST_SHIP_VOICE, cockpit: buildSkiffCockpit, icon: skiffIcon, geometry: skiffToyGeometry },
  [SAILFIN.id]: { voice: SAILFIN_VOICE, cockpit: buildSailfinCockpit, icon: sailfinIcon, geometry: sailfinToyGeometry },
  // The Brawler's model comes in a chunk of its own (brawler/data.ts).
  [BRAWLER.id]: {
    voice: BRAWLER_VOICE, cockpit: buildBrawlerCockpit, icon: brawlerIcon, geometry: brawlerToyGeometry,
    model: { load: loadBrawler, loaded: () => brawlerData() !== null },
    // Its tubes go round in a fixed order, the sides one after another; each missile slides out of its tube as it is
    // drawn, flipped up (brawler/launch.ts brawlerLaunch, brawler/tubeRack.ts, brawler/splay.ts), and flies the swarm
    // pod's own peel-back sweep the way the tube points before it turns for its target (round 9: 'sweep'). Its volley
    // spreads half again as wide as the pod's (round 9, owner: the missiles grouped too closely).
    // Its launchers flip up while LAUNCH is held (brawler/splay.ts); its missiles are drawn through the cockpit at its
    // own size over their first ship units (brawler/launch.ts brawlerSeat, scene/SwarmFx.tsx).
    launchFrom: {
      at: (eye, f, side, _shot, out, dir) => brawlerLaunch(eye, f, side, performance.now(), out, dir), lead: 'sweep', scatter: 1.6, fired: (side) => noteSeatLaunch(side, lastTube(side)),
      near: { scale: BRAWLER_SCALE, order: () => brawlerSeat.order, hand: (h) => { brawlerSeat.hand = h } },
      held: holdSplay,
      reset: resetSplay,
    },
  },
  // The Cyber Hornet: its body comes in a chunk of its own (hornet/data.ts), its engine is recordings (hornet/hornetVoice.ts,
  // the owner's pick of 2026-12-29, "Turbine"), and its display is the Chevron, on the screen (hornet/hud.ts).
  // Each colorway (shipDef.ts HORNET_KINDS) the same bike in its own color, its own picture from the bay (hornet/paint/).
  ...Object.fromEntries(HORNET_KINDS.map((k) => [k.id, hornetParts(k.paint)])),
  // UNDERTOW, the 256 class hovercraft (a preview: a kind only where shipDef.ts SHIP_KINDS has it): its body comes in a
  // chunk of its own (undertow/data.ts). On the screen from the seat only the speed's number (undertow/hud.ts; owner,
  // 2026-12-31: no speed lights on the HUD, "the nose be the speed indicator", "the numbers should still show").
  [UNDERTOW.id]: {
    sound: undertowSound, cockpit: buildUndertowCockpit, icon: undertowIcon, geometry: undertowToyGeometry,
    model: { load: loadUndertow, loaded: () => undertowModule() !== null },
    screenHud: (o) => speedSvg(o),
  },
  // APSIS and NOCTURNE, the 256 class's next two (previews with UNDERTOW): UNDERTOW's seat and outside drawn by the
  // shared hover parts (hover/cockpit.ts, hover/outside.ts), each with its own model, voice, picture and display.
  [APSIS.id]: {
    sound: apsisSound, cockpit: () => buildHoverCockpit(APSIS_CRAFT), icon: apsisIcon, geometry: () => hoverToyGeometry(APSIS_CRAFT),
    model: { load: loadApsis, loaded: () => APSIS_CRAFT.module() !== null },
    screenHud: (o) => apsisSvg(o),
  },
  [NOCTURNE.id]: {
    sound: nocturneSound, cockpit: () => buildHoverCockpit(NOCTURNE_CRAFT), icon: nocturneIcon, geometry: () => hoverToyGeometry(NOCTURNE_CRAFT),
    model: { load: loadNocturne, loaded: () => NOCTURNE_CRAFT.module() !== null },
    screenHud: (o) => nocturneSvg(o),
  },
}

/** The Cyber Hornet's parts in the color of `paint` (none: the yellow one's, hornet/colour.ts hornetColourOf). */
function hornetParts(paint: number | undefined): ShipParts {
  const colour = (): HornetColour => hornetColourOf(paint)
  return {
    sound: hornetSound, cockpit: () => buildHornetCockpit(colour()), icon: (paint ? HORNET_PAINT_ICONS[hornetKindId(paint)] : undefined) ?? hornetIcon, geometry: () => hornetToyGeometry(colour()),
    model: { load: loadHornet, loaded: () => hornetModule() !== null },
    screenHud: (o) => chevronSvg({ ...o, colour: colour() }),
  }
}

const clamp01 = (n: number): number => (Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0)

/** Fill a look's state from the flight. */
export function toLookState(out: ShipFlightState, f: ShipFlight, steps: readonly number[]): ShipFlightState {
  out.seated = f.seated
  out.step = f.step
  out.speed = f.speed
  out.speedAsked = f.asked
  out.topSpeed = f.top > 0 ? f.top : out.topSpeed
  out.burn = f.burn
  out.yawRate = -f.yawRate
  out.pitchRate = f.pitchRate
  out.strafe = f.strafe
  out.lift = f.lift
  out.steps = steps
  // Braking: the speed is over what is asked, as a share of the top speed, full at a quarter of it over.
  out.brake = out.topSpeed > 0 ? clamp01(((Math.abs(f.speed) - Math.abs(f.asked)) / out.topSpeed) * 4) : 0
  // The lean from outside: into a slide, and into a turn to that side.
  out.lean = Math.min(1, Math.max(-1, (Number.isFinite(f.strafe) ? f.strafe : 0) * 0.6 + (Number.isFinite(f.yawRate) ? f.yawRate : 0) * 0.35))
  // What it runs on (store/shipFuel.ts writes these on the flight for a ship that can run out; a ship that never does has none).
  out.fuel = clamp01(f.fuel)
  out.fuelLow = f.fuelLow === true
  out.fuelEmpty = f.fuelEmpty === true
  out.parked = f.parked === true
  out.docked = f.docked === true
  return out
}

const states = new Map<string, ShipFlightState>()
/** The flight as the ship kind `id`'s cockpit and voice read it: one object a kind, filled every frame while seated. */
export function shipLookState(id: string): ShipFlightState | null {
  return states.get(id) ?? null
}

function wire(kind: ShipKind, parts: ShipParts, sound: Voice): void {
  const state = makeShipFlightState(kind.burn)
  states.set(kind.id, state)
  registerShipLook(kind.id, {
    cockpit: true,
    buildCockpit: parts.cockpit,
    state,
    icon: parts.icon,
    geometry: parts.geometry,
    model: parts.model,
    launchFrom: parts.launchFrom,
    screenHud: parts.screenHud,
    sound: {
      enter: () => sound.enter(toLookState(state, shipFlight, kind.steps)),
      // The frame's seconds go on to the voice: the Hornet's eases ACCEL's spool and times its air by them (hornetVoice.ts).
      update: (f, dt) => sound.update(toLookState(state, f, kind.steps), dt),
      exit: () => { state.seated = false; state.speed = 0; state.burn = 0; sound.exit() },
      dispose: () => sound.dispose(),
    },
  })
}

// The Skiff's sound is the one the first ship always had (sound/shipSound.ts shipSound); every other kind's is its own.
for (const kind of SHIP_KINDS) {
  const parts = SHIP_PARTS[kind.id]
  if (parts) wire(kind, parts, kind.id === SKIFF.id ? shipSound : parts.sound ?? makeShipSound(parts.voice))
}

// A model in a chunk of its own is fetched only when wanted (review of 2026-12-29, minor 11), never for everyone: for a
// player who owns one of the kind, once the page has settled (scene/ShipCockpitLayer.tsx); on the bar in WALK, sat in
// or parked (ready.ts prepareShip); for its blueprint card's pictures (gameBlueprint.ts drawShip) and its prize toy
// (lib/blueprint/toyModel.ts toyGeometryLater), each of which waits for it.

/** The Skiff's flight as its cockpit and its voice read it. */
export const skiffLookState: ShipFlightState = shipLookState(SKIFF.id)!
