/**
 * hover-entrants-models.entry.ts: APSIS and NOCTURNE as the game builds them (their body.ts), alone over a plain track, for
 * scripts/hover-entrants-models.mjs. Served by the dev server and never part of the app.
 */
import { THREE } from '../src/lib/ships/hornet/kit'
import * as apsis from '../src/lib/ships/apsis/body'
import * as nocturne from '../src/lib/ships/nocturne/body'
import * as undertow from '../src/lib/ships/undertow/body'
import { APSIS_LOOK } from '../src/lib/ships/apsis/look'
import { NOCTURNE_LOOK } from '../src/lib/ships/nocturne/look'
import { UNDERTOW_EYE } from '../src/lib/ships/undertow/look'

const W = window as any
const canvas = document.getElementById('view') as HTMLCanvasElement
const gl = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true })
gl.setPixelRatio(1); gl.setSize(canvas.width, canvas.height, false); gl.setClearColor(0x05060a, 1)
const scene = new THREE.Scene()
// a track to float over: dark, with lane lines
const tc = document.createElement('canvas'); tc.width = tc.height = 512
const tx = tc.getContext('2d')!; tx.fillStyle = '#1b2030'; tx.fillRect(0, 0, 512, 512); tx.fillStyle = '#39445c'; tx.fillRect(0, 0, 512, 6); tx.fillRect(0, 0, 6, 512); tx.fillStyle = '#f3d57a'; tx.fillRect(250, 0, 12, 256)
const tt = new THREE.CanvasTexture(tc); tt.wrapS = tt.wrapT = THREE.RepeatWrapping; tt.repeat.set(12, 12); tt.colorSpace = THREE.SRGBColorSpace
const floor = new THREE.Mesh(new THREE.PlaneGeometry(96, 96), new THREE.MeshBasicMaterial({ map: tt })); floor.rotation.x = -Math.PI / 2; scene.add(floor)
scene.add(new THREE.HemisphereLight(0xffffff, 0x202028, 0.6))
const mods: any = { apsis: [apsis.buildBody, APSIS_LOOK.eye], nocturne: [nocturne.buildBody, NOCTURNE_LOOK.eye], undertow: [undertow.buildUndertowBody, UNDERTOW_EYE] }
let cur: any = null
const cam = new THREE.PerspectiveCamera(40, canvas.width / canvas.height, 0.05, 400)
const REST = { brakeL: 0, brakeR: 0, squeeze: 0, accel: 0, speed: 0, top: 256, lip: 0, lipSide: 0, clock: 0 }
W.stats = (id: string, mode: string) => {
  const b = mods[id][0]({ lite: mode === 'lite', seat: mode === 'seat' })
  let tris = 0, draws = 0; const box = new THREE.Box3()
  b.group.updateMatrixWorld(true)
  b.group.traverse((o: any) => { if (!o.isMesh) return; draws++; const g = o.geometry; tris += (g.index ? g.index.count : g.getAttribute('position').count) / 3; if (o.material.depthWrite && !o.material.transparent) box.expandByObject(o) })
  b.dispose()
  return { id, mode, tris: Math.round(tris), draws, min: box.min.toArray().map((n: number) => +n.toFixed(2)), max: box.max.toArray().map((n: number) => +n.toFixed(2)) }
}
W.shot = (id: string, mode: string, camAt: number[], look: number[], fov: number, state: any, frames = 1) => {
  if (cur) { scene.remove(cur.group); cur.dispose() }
  cur = mods[id][0]({ lite: mode === 'lite', seat: mode === 'seat' })
  scene.add(cur.group)
  floor.visible = state.floor !== false
  const eye = mods[id][1]
  if (mode === 'seat') { cam.position.set(eye[0], eye[1], eye[2]); cam.lookAt(eye[0] + (state.yaw ?? 0), eye[1] - (state.down ?? 0.28), eye[2] - 1) }
  else { cam.position.set(camAt[0], camAt[1], camAt[2]); cam.lookAt(look[0], look[1], look[2]) }
  cam.fov = fov; cam.updateProjectionMatrix()
  for (let i = 0; i < frames; i++) { cur.live({ ...REST, ...state, clock: (state.clock ?? 10) + i * (1 / 30) }); }
  gl.render(scene, cam)
  return canvas.toDataURL('image/png')
}
W.__ready = true
