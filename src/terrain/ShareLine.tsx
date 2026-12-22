/**
 * ShareLine.tsx - the bag's ADVANCED tab (terrain/TerrainView.tsx
 * InventorySheet): where sharing your blocks stands (store/terrainShare.ts),
 * in plain words, then this device's builder key and the button that retires
 * it, asked twice. The Crew is its own tab (CrewPanel.tsx).
 *
 * What retiring does, as the code does it (lib/terrain/builderKey.ts
 * retireStored, store/terrainShare.ts retireDeviceKey; DECK-0009 §4, #927):
 * this device signs your block layers with a key of its own, so building
 * never asks your signer. Retiring makes a new key here at once; the
 * retirement and the new key ride on your next move. Once that move is on
 * the relay, every layer the old key ever signed stops counting for everyone
 * (lib/terrain/layerReader.ts), and this device shares your blocks again
 * under the new key. Your blocks on this device stay; your other devices'
 * keys are not touched.
 */

import { useEffect, useState } from 'react'
import { Cloud, CloudUpload, HardDrive, KeyRound } from 'lucide-react'
import { retireDeviceKey, useShare } from '../store/terrainShare'

/** How long the second tap of RETIRE is waited for, ms. */
const CONFIRM_MS = 4000

/** Said when the key could not be read or the change not stored: nothing was retired. */
export const RETIRE_FAILED = 'Could not retire the key. Try again.'

export function ShareLine(): JSX.Element {
  const { state, words } = useShare()
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!asking) return
    const t = window.setTimeout(() => setAsking(false), CONFIRM_MS)
    return () => clearTimeout(t)
  }, [asking])
  const Icon = state === 'shared' ? Cloud : state === 'sharing' ? CloudUpload : HardDrive
  const retire = (): void => {
    // A tap while one is under way joins it.
    if (busy) return
    setFailed(false)
    if (!asking) { setAsking(true); return }
    setAsking(false)
    setBusy(true)
    void retireDeviceKey().then((ok) => { setBusy(false); setFailed(!ok) })
  }
  return (
    <div className="terrain-adv">
      <p className="terrain-sheet__foot terrain-share" data-share={state} role="status">
        <Icon size={13} strokeWidth={2} aria-hidden />
        <span className="terrain-share__words">{words}</span>
      </p>
      <h3 className="terrain-adv__head"><KeyRound size={13} strokeWidth={2} aria-hidden />THIS DEVICE'S BUILDER KEY</h3>
      <p className="terrain-adv__text">
        This device signs the blocks you place with a key of its own, so building never asks your signer.
      </p>
      <p className="terrain-adv__text">
        Retiring it makes a new key here at once. Once your next move is on the relay, everything the old key signed
        stops counting for everyone, and this device shares your blocks again under the new key. Your blocks stay on
        this device, and your other devices' keys are not touched.
      </p>
      <p className="terrain-adv__text">
        Others may not see your blocks until your next move is confirmed and they go out again (which may wait for a
        newer release).
      </p>
      <p className="terrain-adv__text">
        Only needed if this device's data may have been copied, for example a backup or a computer someone else uses.
      </p>
      <button
        type="button"
        className={`crew-btn terrain-adv__retire${asking ? ' crew-btn--danger' : ''}`}
        onClick={retire}
        aria-label={busy ? 'Retiring this device\'s builder key' : asking ? 'Tap again to retire this device\'s builder key' : 'Retire this device\'s builder key'}
      >
        {busy ? 'RETIRING IT' : asking ? 'TAP AGAIN TO RETIRE IT' : 'RETIRE THIS DEVICE\'S BUILDER KEY'}
      </button>
      <p className="terrain-adv__text terrain-adv__said" role="status">{failed ? RETIRE_FAILED : ''}</p>
    </div>
  )
}
