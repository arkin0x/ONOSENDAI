/**
 * useSpeakeasySource.ts - the source a component reads spatial content from:
 * the active speakeasy's relay, or null for normal cyberspace (SPEAKEASY MODE,
 * lib/speakeasyRoute.ts). A read that names it among its effect's deps is
 * asked again of the new source on entering one, switching, or EXIT.
 *
 * Plain state and an effect, not the store's own hook: the hooks that read
 * it are also run under the tests' stand-in for React.
 */
import { useEffect, useState } from 'react'
import { onSpeakeasySwitch } from '../lib/speakeasyRoute'
import { activeSpeakeasy } from '../store/speakeasyMode'

export function useSpeakeasySource(): string | null {
  const [room, setRoom] = useState<string | null>(() => activeSpeakeasy()?.relay ?? null)
  useEffect(() => onSpeakeasySwitch((a) => setRoom(a?.relay ?? null)), [])
  return room
}
