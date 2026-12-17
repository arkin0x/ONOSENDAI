/**
 * ProfileCodex.tsx - what a player pinned from their CODEX (terrain/BagCodex.tsx; lib/codex.ts PIN_FIELD), on their
 * profile (hud/ProfileView.tsx). A pinned landfall carries its height alone, so its place is read from the player's
 * own current chain (lib/codexPlaces.ts; read once a session for each player) and drawn on the globe as in their
 * CODEX; until it is here, or when it cannot be found, the tile shows all of cyberspace with no point. No hover words:
 * each tile's name and picture are on it.
 */

import { useEffect, useState } from 'react'
import { entryById, type CodexEntry } from '../lib/codex'
import { readLandfallPlaces } from '../lib/codexPlaces'
import { CodexArt } from './CodexArt'

/**
 * Places already read this session, by player and heights: a profile opened again draws its points at once. Only a
 * whole read is kept (the player's chain found, every request answered; otherwise it is asked again next time), and
 * only the READ_KEPT most recent, the oldest going first.
 */
const read = new Map<string, Record<number, string>>()
export const READ_KEPT = 200
export function keepPlaces(key: string, at: Record<number, string>): void {
  read.delete(key)
  read.set(key, at)
  while (read.size > READ_KEPT) read.delete(read.keys().next().value as string)
}

/** Places kept for a player and heights, if read this session. */
export function keptPlaces(key: string): Record<number, string> | undefined {
  return read.get(key)
}

/** For tests: forget the places read. */
export function forgetProfilePlaces(): void {
  read.clear()
}

export function ProfileCodex({ pubkey, pins }: { pubkey: string; pins: readonly string[] }): JSX.Element | null {
  const entries = pins.map(entryById).filter((e): e is CodexEntry => e !== null)
  const heights = entries.flatMap((e) => (e.kind === 'landfall' ? [e.height] : []))
  const key = heights.join(',')
  const whose = `${pubkey}|${key}`
  const [places, setPlaces] = useState<{ key: string; at: Record<number, string> }>({ key: '', at: {} })

  useEffect(() => {
    if (!key || read.has(whose)) return
    // Closed (or another profile) before the relay answers: the answer is kept for next time, and nothing is drawn.
    let alive = true
    readLandfallPlaces(pubkey, key.split(',').map(Number))
      .then(({ at, complete }) => { if (complete) keepPlaces(whose, at); if (alive) setPlaces({ key: whose, at }) })
      .catch(() => { /* the main relay down: the tiles keep no point, and it is asked again next time */ })
    return () => { alive = false }
  }, [pubkey, key, whose])

  if (!entries.length) return null
  const at = read.get(whose) ?? (places.key === whose ? places.at : {})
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
