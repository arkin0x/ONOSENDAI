/**
 * BodyGuard.tsx - round one thing one person carries, so that a fault in it
 * takes away that thing and nothing else: not the others near you, not the
 * scene. What is drawn there comes out of somebody else's messages.
 */

import { Component, useRef, useState, type ReactNode } from 'react'
import { useFrame, type RenderCallback } from '@react-three/fiber'

export class BodyGuard extends Component<{ what: string; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError(): { failed: boolean } { return { failed: true } }
  componentDidCatch(e: unknown): void { console.error(`live movement: ${this.props.what} is not drawn`, e) }
  render(): ReactNode { return this.state.failed ? null : this.props.children }
}

/** useFrame for what stands inside a BodyGuard: a fault in a frame, which no boundary sees, is thrown to it from the next render. */
export function useBodyFrame(each: RenderCallback): void {
  const [fault, setFault] = useState<{ e: unknown } | null>(null)
  const failed = useRef(false)
  if (fault) throw fault.e
  useFrame((state, delta, frame) => {
    if (failed.current) return
    try { each(state, delta, frame) } catch (e) { failed.current = true; setFault({ e }) }
  })
}
