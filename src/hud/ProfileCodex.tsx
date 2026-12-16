/**
 * ProfileCodex.tsx - what a player pinned from their CODEX (terrain/BagCodex.tsx; lib/codex.ts PIN_FIELD), on their
 * profile (hud/ProfileView.tsx). A pinned landfall carries its height alone, so its place is read from the player's
 * own chain (lib/codexPlaces.ts) and drawn on the globe as in their CODEX; until it is here, or when it cannot be
 * found, the tile shows all of cyberspace with no point. No hover words: each tile's name and picture are on it.
 */

import { useEffect, useState } from 'react'
import { entryById, type CodexEntry } from '../lib/codex'
import { readLandfallPlaces } from '../lib/codexPlaces'
import { CodexArt } from './CodexArt'

export function ProfileCodex({ pubkey, pins }: { pubkey: string; pins: readonly string[] }): JSX.Element | null {
  const entries = pins.map(entryById).filter((e): e is CodexEntry => e !== null)
  const heights = entries.flatMap((e) => (e.kind === 'landfall' ? [e.height] : []))
  const key = heights.join(',')
  const [places, setPlaces] = useState<{ key: string; at: Record<number, string> }>({ key: '', at: {} })

  useEffect(() => {
    if (!key) return
    let alive = true
    readLandfallPlaces(pubkey, key.split(',').map(Number))
      .then((at) => { if (alive) setPlaces({ key: `${pubkey}|${key}`, at }) })
      .catch(() => { /* the main relay down: the tiles keep no point */ })
    return () => { alive = false }
  }, [pubkey, key])

  if (!entries.length) return null
  const at = places.key === `${pubkey}|${key}` ? places.at : {}
  return (
    <section className="profilev__codex" aria-label="Codex">
      <h3 className="profilev__codex-head">CODEX</h3>
      <ul className="codex__grid profilev__codex-grid">
        {entries.map((entry) => (
          <li key={entry.id} className="codex__tile">
            <span className="codex__hit">
              <CodexArt entry={entry} found coordHex={entry.kind === 'landfall' ? at[entry.height] ?? null : null} />
              <span className="codex__name">{entry.name}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}
