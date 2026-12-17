/**
 * swarm-pod-icon.entry.ts - the page side of scripts/swarm-pod-icon.mjs: draws the Swarm Pod's hotbar picture
 * (src/assets/swarm-pod.png) from the stick's own model (src/terrain/swarmJoystick.ts), under the held view's lights
 * (terrain/HeldLaunchPanel.tsx LaunchPanelLights), on nothing. Its head fills the picture: the red cover shut, the
 * yellow light lit, the red button, the striped trigger under it; the grip leaves by the lower edge, as the
 * Compiler's handle does in its picture. Drawn four times over and brought down, so its edges are smooth at 34px.
 * Served by the dev server as /scripts/swarm-pod-icon.entry.ts; nothing in the app loads it.
 */
import * as THREE from 'three'
import { makeJoystick } from '../src/terrain/swarmJoystick'
import { newLook } from '../src/lib/swarm/joystickLook'

const q = new URLSearchParams(location.search)
const num = (k: string, d: number): number => (q.has(k) ? Number(q.get(k)) : d)
/** The picture's side, px, as the Compiler's head is; and how many times over it is drawn. */
const SIZE = num('size', 192), OVER = 4
/** How it is turned to the eye (degrees), what point of the model is the picture's middle, and how far the eye is. */
const YAW = num('yaw', 52), PITCH = num('pitch', 34), ROLL = num('roll', 8)
const AT: [number, number, number] = [num('ax', 0.03), num('ay', 1.6), num('az', 0.08)]
const FAR = num('far', 2.95)

const big = SIZE * OVER
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, premultipliedAlpha: false, preserveDrawingBuffer: true })
renderer.setClearColor(0x000000, 0)
renderer.setSize(big, big)
const scene = new THREE.Scene()
scene.add(new THREE.AmbientLight('#ffffff', 0.7))
const key = new THREE.DirectionalLight('#ffffff', 2.4); key.position.set(1.5, 3, 2.5); scene.add(key)
const rim = new THREE.DirectionalLight('#8fb4ff', 0.9); rim.position.set(-2, -1, 1); scene.add(rim)
const cam = new THREE.PerspectiveCamera(30, 1, 0.05, 40)
const joy = makeJoystick()
// At rest (the cover shut, the button up), with the warning light lit so its yellow reads.
const look = newLook()
look.warn = 1
joy.apply(look)
const D = Math.PI / 180
const turn = new THREE.Group()
turn.rotation.set(PITCH * D, Math.PI + YAW * D, -ROLL * D, 'ZXY')
joy.model.position.set(-AT[0], -AT[1], -AT[2])
turn.add(joy.model)
turn.position.set(0, 0, -FAR)
scene.add(turn)
renderer.render(scene, cam)

// Brought down by halves, so every pixel of the big drawing counts.
let from: HTMLCanvasElement = renderer.domElement
for (let s = big / 2; s >= SIZE; s /= 2) {
  const c = document.createElement('canvas')
  c.width = c.height = s
  const g = c.getContext('2d')!
  g.imageSmoothingEnabled = true
  g.imageSmoothingQuality = 'high'
  g.drawImage(from, 0, 0, s, s)
  from = c
}
;(window as unknown as { __icon: string }).__icon = from.toDataURL('image/png')
