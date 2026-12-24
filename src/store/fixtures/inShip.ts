/**
 * inShip.ts - for tests: sit in a ship in GO with the frames running, as the page does it.
 *
 * The test's file must make the page a preview host (lib/blueprint/devGrant.ts previewHost), which is where a ship is
 * granted.
 */

import { canonicalQuaternion } from '../../lib/space'
import { SAILFIN } from '../../lib/ships/shipDef'
import { TANK } from '../../lib/ships/fuel'
import { kvGet } from '../../lib/kvStore'
import { emptyInventory, withShip } from '../../lib/terrain/terrainDb'
import { walkFacing } from '../../lib/walkEye'
import { useCyberspace } from '../useCyberspace'
import { enterShip, exitShip, setThrottle, shipParked, tickShip, useShip } from '../useShip'
import { useFollowView } from '../followView'
import { useTerrain } from '../useTerrain'
import { tickFall, useWalk } from '../useWalk'
import { resetFluid, tickFluid } from '../walkFluid'

/** The frames, 60 a second, looking along +Z (a station stands at the edge of space, with nothing behind it). Returns what stops them and gets out. */
export function flying(): () => void {
  walkFacing.forward = { x: 0, y: 0, z: 1 }
  walkFacing.right = { x: -1, y: 0, z: 0 }
  walkFacing.valid = true
  useCyberspace.setState({ view: canonicalQuaternion() })
  const timer = setInterval(() => { const now = performance.now(); tickFluid(now); tickFall(now); tickShip(now) }, 16)
  return () => {
    clearInterval(timer)
    exitShip()
    useFollowView.setState({ on: false, outside: false })
    useWalk.getState().exit()
    useTerrain.setState({ active: false, inventory: emptyInventory() })
    walkFacing.valid = false
    resetFluid()
  }
}

/** The starter ship in the chosen slot, a block in the next. */
export function owned(): void {
  const inv = withShip({ ...emptyInventory(), counts: { 5: 4 }, hotbar: [0, 5, 0, 0, 0, 0, 0, 0, 0] }, SAILFIN, 'granted')
  useTerrain.setState({ sheet: false, inventory: { ...inv, slot: 0 } })
}

/** In GO at your head, in its seat, at throttle step `step`. */
export function sit(step = 0): void {
  owned()
  useTerrain.setState({ active: true })
  if (!useCyberspace.getState().walking) useWalk.getState().enter({ noFall: true })
  if (!enterShip(SAILFIN)) throw new Error('the ship was not sat in')
  setThrottle(step)
}

/** The seat, as one word: out, at the controls at a throttle step, or parked. */
export function seat(): string {
  const s = useShip.getState()
  return s.seated === null ? 'out' : shipParked() ? 'parked' : `step ${s.step}`
}

/** What is kept in its tank, in units (store/shipFuel.ts, a granted ship's). */
export function fuel(): number {
  const kept = kvGet(`onosendai:ship-fuel-test:${useCyberspace.getState().identity.pubkey}:${SAILFIN.id}`)
  return kept === null ? TANK : (JSON.parse(kept) as { left: number }).left
}
