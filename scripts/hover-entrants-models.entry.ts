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
import { UNDERTOW_TUNE } from '../src/lib/ships/undertow/tune'
import { buildHornetBody } from '../src/lib/ships/hornet/body'
import { hornetColourNow } from '../src/lib/ships/hornet/colour'
import { HORNET_EYE, HORNET_SCALE } from '../src/lib/ships/hornet/look'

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
// The Cyber Hornet's saddle beside them (its eye as the game seats it: shipDef.ts HORNET.ground.seat), for comparison only.
const hornet = (o: any) => { const b: any = buildHornetBody(hornetColourNow(), o); if (o.seat) for (const g of b.glass) g.visible = false; return b }
// each: its build, its eye, the size the game draws it at (state.scale 'game')
const mods: any = { apsis: [apsis.buildBody, APSIS_LOOK.eye, APSIS_LOOK.scale], nocturne: [nocturne.buildBody, NOCTURNE_LOOK.eye, NOCTURNE_LOOK.scale], undertow: [undertow.buildUndertowBody, UNDERTOW_EYE, UNDERTOW_TUNE.size], hornet: [hornet, [0, HORNET_EYE[1] + 0.12, HORNET_EYE[2] - 0.25], HORNET_SCALE] }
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
/** The picture's size (the game's screens: 1440x900, 412x915). */
W.size = (w: number, h: number) => { canvas.width = w; canvas.height = h; gl.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix() }
// state.scale: the craft drawn at this size ('game': the game's own); state.dir: from the seat, the way the head looks.
W.shot = (id: string, mode: string, camAt: number[], look: number[], fov: number, state: any, frames = 1) => {
  if (cur) { scene.remove(cur.group); cur.dispose() }
  cur = mods[id][0]({ lite: mode === 'lite', seat: mode === 'seat' })
  scene.add(cur.group)
  const k = state.scale === 'game' ? mods[id][2] : state.scale ?? 1
  cur.group.scale.setScalar(mode === 'seat' ? 1 : k)
  floor.visible = state.floor !== false
  // state.sky: the game's pale sky and track in the dark study's place (glass is judged against a bright world)
  gl.setClearColor(state.sky ? 0x93a4cc : 0x05060a, 1); (floor.material as any).color.set(state.sky ? 0xb9c4e6 : 0xffffff); (floor.material as any).map = state.sky ? null : tt; (floor.material as any).needsUpdate = true
  const eye = mods[id][1]
  if (mode === 'seat') { cam.position.set(eye[0], eye[1], eye[2]); const d = state.dir ?? [state.yaw ?? 0, -(state.down ?? 0.28), -1]; cam.lookAt(eye[0] + d[0], eye[1] + d[1], eye[2] + d[2]) }
  else { cam.position.set(camAt[0], camAt[1], camAt[2]); cam.lookAt(look[0], look[1], look[2]) }
  cam.fov = fov; cam.updateProjectionMatrix()
  for (let i = 0; i < frames; i++) { cur.live?.({ ...REST, ...state, clock: (state.clock ?? 10) + i * (1 / 30) }); }
  gl.render(scene, cam)
  return canvas.toDataURL('image/png')
}
W.__ready = true
