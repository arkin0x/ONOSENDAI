/**
 * MirrorOut.tsx - what is drawn inside it never shows in a gravity well's reflection (owner, 2026-12-26: "remove
 * protocol visualization reflections from wells"): the protocol's own pictures (the chain trail, the hX boxes and
 * walls, the chunk outlines and walls, the cursor, the region boxes, the terrain dots and the like) stay in the view
 * you look at and are left out of the mirror's (scene/wellMirror.ts keepOutOfMirror: hidden only while a face of the
 * reflection is drawn, each put back as it was). A plain group: it moves and turns nothing.
 */

import { useEffect, useRef, type ReactNode } from 'react'
import type { Group } from 'three'
import { keepOutOfMirror } from './wellMirror'

export function MirrorOut({ children, name }: { children: ReactNode; name?: string }): JSX.Element {
  const group = useRef<Group>(null)
  useEffect(() => (group.current ? keepOutOfMirror(group.current) : undefined), [])
  return <group ref={group} name={name}>{children}</group>
}
