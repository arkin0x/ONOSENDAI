/**
 * walkstick-check.entry.tsx: the page side of scripts/walkstick-check.mjs: the walk stick (hud/WalkStick.tsx) with the
 * game's own styles, on an empty scene, so it runs at a phone's own speed. `__raise(on)` is what raising the Voidsiren
 * does to the page (terrain/voidsiren/voidsiren.css). Nothing in the app loads it.
 */
import { useState } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { WalkStickHome, WalkStickZone } from '../src/hud/WalkStick'
import '../src/styles.css'
import '../src/terrain/voidsiren/voidsiren.css'

const W = window as unknown as Record<string, unknown>

function Page(): JSX.Element {
  const [held, setHeld] = useState(false), [up, setUp] = useState(false), [holds, setHolds] = useState(false)
  W.__raise = (on: boolean) => flushSync(() => setUp(on))
  W.__hold = (on: boolean) => flushSync(() => setHolds(on))
  return (
    <div className="app">
      <div className="hudpad">
        <div className="touchpad touchpad--mode-walk touchpad--terrain"><span className="walkstick-slot"><WalkStickHome finger held={held} terrain /></span></div>
        <WalkStickZone terrain onHeld={setHeld} />
      </div>
      <div className="terrainview" style={{ background: 'none' }}><div className="terraindock--touch" hidden /></div>
      {holds && <div className="terrain-held terrain-held--voidsiren is-shown" />}
      {holds && up && <div className="voidsiren__play" />}
    </div>
  )
}
createRoot(document.body.appendChild(document.createElement('div'))).render(<Page />)
