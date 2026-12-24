import { mirrorDemo } from './mirror-demo.js'
import { createCabala } from './cabala.js'

// The in-game selector and both contact sheets use the same 30 Hz frames.
export const turnMoments = [
  [6, 'De frente al espejo'],
  [40, 'Gira hacia la puerta'],
  [106, 'Grita «¡Muchachos!»'],
  [144, 'Frunce el ceño'],
  [241, 'Se larga a reír'],
  [283, 'Mira hacia el vestuario'],
]
export const imageMoments = [
  ...turnMoments,
  [20, 'Guiño y media sonrisa'],
  [59, 'Duda y levanta una ceja'],
  [169, 'Redondea la «o» de «hoy»'],
  [201, 'Se sorprende'],
  [258, 'Sonríe de costado'],
  [314, 'Cierra los ojos en silencio'],
  [325, 'Baja la mirada'],
  [345, 'Angustia antes de salir'],
].sort((a, b) => a[0] - b[0])

// One set of landmarks and time codes for the game and the HD stills.
export const macroShots = {
  dientes: { name: 'Dientes al reír', frame: 241, focus: 'boca', zoom: 4.5 },
  parpados: { name: 'Párpados cerrados', frame: 314, focus: 'ojos', zoom: 3.8 },
  puerta: { name: 'Perfil hacia la puerta', frame: 40, focus: 'pelo', zoom: 3.1 },
  plantel: { name: 'Perfil hacia el plantel', frame: 283, focus: 'pelo', zoom: 3.1 },
}

export const fineShots = {
  grito: { name: 'Boca al gritar', frame: 106, focus: 'boca', zoom: 4.6 },
  molares: { name: 'Molares al reír', frame: 256, focus: 'boca', zoom: 5 },
  'oreja-puerta': { name: 'Oreja al mirar la puerta', frame: 40, focus: 'orejas', zoom: 4 },
  'oreja-plantel': { name: 'Oreja al mirar al plantel', frame: 283, focus: 'orejas', zoom: 4 },
}

// Match the mirror rig's yaw gain. Pitch is positive looking down, while
// the inspection slider shows a positive angle when lifting the chin.
export const headDegrees = { yaw: (1.15 * 180) / Math.PI, pitch: -180 / Math.PI }

// Change only the paused view. Resuming still picks up from the
// original performance at exactly the same frame.
function mouthShot(name, turn, lift, shot = fineShots.grito) {
  return {
    ...shot,
    name,
    zoom: 5,
    yaw: turn / headDegrees.yaw,
    pitch: lift / headDegrees.pitch,
  }
}
export const vaultShots = {
  paladar: mouthShot('Paladar al levantar el mentón', 0, 22),
  'boveda-izq': mouthShot('Grito hacia la izquierda', -47, 18),
  'boveda-der': mouthShot('Grito hacia la derecha', 47, 18),
}
export const integralShots = {
  lengua: mouthShot('Lengua al gritar', 0, -9),
  encias: mouthShot('Encías al reír', -21, 14, macroShots.dientes),
}

// Keep one scale and the actor's natural neck angles across the face study.
// This also keeps a resumed rehearsal within a few degrees of the still.
function faceShot(name, frame, turn, lift) {
  return {
    name,
    frame,
    focus: 'rostro',
    zoom: 1.4,
    yaw: turn / headDegrees.yaw,
    pitch: lift / headDegrees.pitch,
  }
}
export const volumeShots = {
  rostro: faceShot('Rostro de frente', 6, 0, 0),
  'giro-izq': faceShot('Giro a la izquierda', 40, -50, -3),
  'giro-der': faceShot('Giro a la derecha', 283, 50, 3),
  'sonrisa-volumen': faceShot('Rostro al sonreír', 241, 0, 4),
  'ceno-volumen': faceShot('Ceño fruncido', 144, -6, -4),
  'grito-volumen': faceShot('Rostro al gritar', 106, -40, 9),
}

// Each pair holds the very same performance frame, lens and chin angle.
// Only the yaw changes. The two sides therefore keep their own asymmetry.
const profilePairs = [
  ['sonrisa', 'Carcajada', 241, 69, 4],
  ['grito', 'Grito', 106, 72, 9],
  ['ceno', 'Ceño fruncido', 144, 55, -4],
  ['cierre', 'Ojos cerrados', 314, 59, -2],
  ['sorpresa', 'Sorpresa', 201, 64, 6],
  ['vocal', 'La «o» de «hoy»', 169, 46, 4],
  ['preocupacion', 'Preocupación', 345, 45, -5],
  ['picardia', 'Sonrisa pícara', 267, 47, 3],
]
export const freeShots = Object.fromEntries(
  profilePairs.flatMap(([id, name, frame, turn, lift]) => [
    [id + '-izq', faceShot(name + ' · izquierda', frame, -turn, lift)],
    [id + '-der', faceShot(name + ' · derecha', frame, turn, lift)],
  ]),
)

// A continuous 12 s take for the Libre comparison. The eyes find the
// addressee first. Keep the jaw, lids and the timing of «Vamos, muchachos.
// Hoy se puede» from the original take, for both clouds and the film.
export const profileTake = [
  freeShots['grito-der'],
  freeShots['ceno-der'],
  freeShots['vocal-izq'],
  freeShots['sorpresa-izq'],
  freeShots['sonrisa-izq'],
  freeShots['picardia-izq'],
  freeShots['cierre-der'],
  freeShots['preocupacion-der'],
]
const marks = [
  volumeShots.rostro,
  volumeShots['giro-izq'],
  faceShot('', 62, -25, 1),
  ...profileTake,
  faceShot('', 220, -33, 1),
  faceShot('', 360, 0, 0),
].sort((a, b) => a.frame - b.frame)

// Gaze is in mirror space. Move the fixation to the displayed side even
// when inspecting the side opposite to the one performed in the take.
export function profileGaze(yaw) {
  return Math.max(-1, Math.min(1, 1.12 * yaw))
}

function profileActing(p, frame) {
  const next = marks.findIndex((s) => s.frame >= frame)
  if (next <= 0) return
  const a = marks[next - 1],
    b = marks[next]
  const duration = b.frame - a.frame
  // Arrive a few frames early to let the rig settle at each marked pose.
  const arc = rise((frame - a.frame) / (duration - 6))
  const eyes = rise((frame - a.frame) / (duration - 10))
  p.yaw = a.yaw + arc * (b.yaw - a.yaw)
  p.pitch = a.pitch + arc * (b.pitch - a.pitch)
  p.gazeX = profileGaze(a.yaw + eyes * (b.yaw - a.yaw))
  p.x = 0.17 * p.yaw
}

function rise(x) {
  const u = Math.max(0, Math.min(1, x))
  return u * u * (3 - 2 * u)
}

// Close study of the two side views. The eyes find the player just before
// the neck turns. The first call and the laugh occur at almost full yaw.
export function rehearsalProfiles(time) {
  const t = time % 12
  const p = betoRehearsal(t, true, true, true, true)
  const turn = (s) =>
    -52 * (rise((s - 0.54) / 1.1) - rise((s - 4.06) / 1.3)) +
    53 * (rise((s - 5.66) / 1.52) - rise((s - 9.82) / 1.53))
  const radians = Math.PI / (180 * 1.15)
  p.yaw = turn(t) * radians
  p.gazeX = profileGaze(turn(t + 0.19) * radians) * 0.66
  p.x = 0.062 * p.yaw
  p.pitch *= 0.64
  p.roll *= 0.54
  return p
}

// Both versions of Beto use the same timing, including when sampling a still.
export function betoRehearsal(
  time,
  profiles = false,
  nine = false,
  image = false,
  fine = false,
  free = false,
) {
  const t = time % 12
  const p = mirrorDemo(t, true)
  // Take the two turns almost to the neck limit (0.96 rad after the rig's
  // 1.15 gain), with the same eye lead and hold on both sides of the A/B.
  if (profiles) p.yaw *= 1.09
  const beat = (start, peak, hold, end) =>
    rise((t - start) / (peak - start)) * rise((end - t) / (end - hold))

  // Replace the first blink with a one-sided smile. The cheek leads
  // the eyelid, then the corner of the mouth relaxes as the head turns.
  if (image && t > 0.2 && t < 1.14) {
    const cheek = beat(0.2, 0.55, 0.73, 1.14)
    const wink = beat(0.49, 0.59, 0.71, 0.9)
    p.blinkLeft = 0
    p.blinkRight = 0.98 * wink
    p.smileLeft += 0.07 * cheek
    p.smileRight += 0.94 * cheek
    p.stretch += 0.18 * cheek
    p.jaw += 0.13 * cheek
    p.noseSneer += 0.26 * cheek
    p.squintRight += (0.78 - p.squintRight) * cheek
    p.browRight -= 0.36 * wink
    p.browLeft += (0.18 - p.browLeft) * wink
  }

  // A sideways check on the way back from the door. The gaze settles
  // first, then one eyebrow challenges the reflection before «vamos».
  if (image && t > 1.51 && t < 2.34) {
    const glance = beat(1.51, 1.64, 1.89, 2.11)
    const doubt = beat(1.62, 1.86, 2.01, 2.34)
    p.gazeX += 0.31 * glance
    p.browRight += (0.97 - p.browRight) * doubt
    p.browLeft += (-0.63 - p.browLeft) * doubt
    p.blinkLeft += 0.37 * doubt
    p.squintLeft += 0.53 * doubt
    p.roll += 0.069 * doubt
    p.noseSneer += 0.08 * doubt
    p.press += (0.48 - p.press) * doubt
    p.mouthClose += (0.9 - p.mouthClose) * doubt
    p.jaw += (0.01 - p.jaw) * doubt
  }

  // Project the stressed vowel in «muchachos» across the pitch. The chin
  // leads the jaw, while the eyes hold on the players under the brow.
  if (t > 3.07 && t < 4.17) {
    const call = beat(3.07, 3.46, 3.59, 4.17)
    const vowel = beat(3.34, 3.51, 3.55, 3.71)
    p.pitch -= 0.173 * call
    p.yaw += 0.093 * call
    p.gazeY -= 0.135 * call
    p.browRight -= 0.51 * call
    p.browLeft -= 0.36 * call
    p.squintLeft += 0.22 * call
    p.squintRight += 0.24 * call
    p.jaw += 0.057 * vowel
    p.upperLip += 0.13 * vowel
    p.lowerLip -= 0.19 * vowel
  }

  // The 9-photo comparison calls across the room to the viewer's left.
  // Look first, hold through the vowel, then return in time for the frown.
  if (nine && t > 2.54 && t < 4.31) {
    const look = beat(2.54, 2.68, 3.71, 4.02)
    const turn = beat(2.7, 3.35, 3.78, 4.31)
    const shout = beat(3.34, 3.5, 3.56, 3.71)
    p.gazeX += (-0.83 - p.gazeX) * look
    p.yaw += (-0.63 - p.yaw) * turn
    p.x -= 0.1 * turn
    p.approach -= 0.06 * turn
    p.pitch -= 0.038 * turn
    p.browLeft -= 0.15 * turn
    p.jaw += 0.16 * shout
    p.stretch += 0.08 * shout
  }

  // In the silence between lines the brows draw together first. The lips
  // release before the cheeks, leaving the first vowel of «hoy» intact.
  if (t > 4.2 && t < 5.28) {
    const knit = beat(4.2, 4.62, 4.84, 5.28)
    const seal = beat(4.34, 4.69, 4.84, 5.12)
    p.browLeft -= 0.65 * knit
    p.browRight -= 0.92 * knit
    p.browInner *= 1 - 0.91 * knit
    p.squintLeft += 0.2 * knit
    p.squintRight += 0.39 * knit
    p.gazeY *= 1 - 0.73 * knit
    p.pitch -= 0.067 * knit
    p.noseSneer += 0.38 * seal
    p.frownLeft += 0.31 * seal
    p.frownRight += 0.36 * seal
    p.press += (0.86 - p.press) * seal
    p.mouthClose = 0.93 * seal
  }

  // Hold the rounded vowel in «hoy» through the jaw opening. Release
  // before /s/ so the lips can pull back again for the next syllable.
  if (image && t > 5.3 && t < 5.88) {
    const lips = beat(5.3, 5.51, 5.68, 5.84)
    const vowel = beat(5.39, 5.55, 5.69, 5.88)
    p.funnel += (0.81 - p.funnel) * lips
    p.pucker += (0.96 - p.pucker) * lips
    p.stretch *= 1 - lips
    p.jaw += (0.2 - p.jaw) * vowel
    p.lowerLip += 0.09 * vowel
  }

  // Surprise in «puede». Eyes widen before the chin recoils. Let the
  // jaw return to the spoken line on its own, ahead of the laugh.
  if (image && t > 6.23 && t < 7.24) {
    const eyes = beat(6.23, 6.42, 6.74, 7.13)
    const arch = beat(6.29, 6.54, 6.77, 7.24)
    const jaw = beat(6.47, 6.62, 6.73, 6.91)
    p.wide += (0.94 - p.wide) * eyes
    p.squintRight *= 1 - eyes
    p.browLeft += (0.95 - p.browLeft) * arch
    p.browRight += (1 - p.browRight) * arch
    p.browInner += (0.54 - p.browInner) * arch
    p.pitch -= 0.16 * arch
    p.approach -= 0.14 * arch
    p.smileLeft *= 1 - arch
    p.smileRight *= 1 - arch
    p.jaw += (0.32 - p.jaw) * jaw
    p.stretch *= 1 - jaw
  }

  // Raise the cheeks before the blink at 7.49. The eyelids squeeze over
  // that lift, then open in time for the glance toward the squad.
  if (t > 7.23 && t < 8.94) {
    const lift = beat(7.23, 7.58, 8.14, 8.94)
    const squeeze = beat(7.68, 7.95, 8.09, 8.32)
    const laugh = beat(7.53, 7.98, 8.08, 8.37)
    const breath = beat(8.21, 8.42, 8.46, 8.76)
    p.smileLeft += (0.94 - p.smileLeft) * lift
    p.smileRight += (0.98 - p.smileRight) * lift
    p.squintLeft += (0.88 - p.squintLeft) * lift
    p.squintRight += (0.94 - p.squintRight) * lift
    p.blinkLeft += (1 - p.blinkLeft) * 0.69 * squeeze
    p.blinkRight += (1 - p.blinkRight) * 0.74 * squeeze
    p.noseSneer += 0.16 * lift
    p.jaw += 0.31 * laugh + 0.15 * breath
    p.stretch += 0.14 * lift
    p.lowerLip += 0.1 * laugh
    p.pitch -= 0.072 * laugh + 0.026 * breath
    p.approach -= 0.08 * laugh
  }
  // In the close-up comparison both sides get a second, lateral laugh.
  // The eyes lead the turn, the jaw drops on the second breath, then the
  // pose meets the regular turn towards the squad without a camera cut.
  if (fine && t > 8.01 && t < 9.22) {
    const look = beat(8.01, 8.26, 8.55, 9.1)
    const turn = beat(8.08, 8.47, 8.57, 9.22)
    const laugh = beat(8.18, 8.42, 8.55, 8.93)
    p.gazeX += (0.76 - p.gazeX) * look
    p.yaw += (0.53 - p.yaw) * turn
    p.pitch -= 0.093 * laugh
    p.jaw += (0.54 - p.jaw) * laugh
    p.stretch += 0.16 * laugh
    p.smileLeft += (0.98 - p.smileLeft) * laugh
    p.smileRight += (0.91 - p.smileRight) * laugh
    p.upperLip += 0.21 * laugh
  }
  // Prolong the last natural blink through the first part of the nod.
  if (image && t > 10.16 && t < 10.8) {
    const quiet = beat(10.16, 10.26, 10.51, 10.77)
    p.blinkLeft = Math.max(p.blinkLeft, quiet)
    p.blinkRight = Math.max(p.blinkRight, beat(10.17, 10.27, 10.52, 10.78))
    p.mouthClose += 0.82 * quiet
    p.press += 0.21 * quiet
  }
  // A short look of anguish upon returning to the mirror. The corners
  // fall a beat after the inner brows lift, then release before the loop.
  if (image && t > 10.84) {
    const worry = beat(10.84, 11.23, 11.56, 11.97)
    const lips = beat(10.98, 11.31, 11.61, 11.99)
    p.browInner += worry
    p.browLeft -= 0.34 * worry
    p.browRight -= 0.31 * worry
    p.frownLeft += 0.97 * lips
    p.frownRight += 0.98 * lips
    p.mouthClose += 0.91 * lips
    p.press += 0.74 * lips
    p.gazeY += 0.17 * worry
    p.pitch += 0.061 * worry
  }
  if (free) profileActing(p, t * 30)
  return p
}

// A controlled 12 s camera input for comparing full turns during speech.
// The eye leads the neck and the chin accents the syllables independently.
const diagonalTurns = [
  [0, 0],
  [0.48, 0],
  [1.65, -32],
  [2.38, -45],
  [3.5, -51],
  [3.8, -50],
  [4.73, 24],
  [5.56, 47],
  [6.26, 52],
  [7.28, 31],
  [8.2, -39],
  [8.66, -50],
  [9.83, 51],
  [10.42, 46],
  [11.72, 0],
  [12, 0],
]
const diagonalNods = [
  [0, 0],
  [0.74, 2],
  [1.72, 7],
  [2.4, -12],
  [2.82, 3],
  [3.04, -2],
  [3.53, 13],
  [4.18, 0],
  [4.86, -5],
  [5.38, 9],
  [5.69, 11],
  [6.15, -4],
  [6.33, 2],
  [6.71, -13],
  [7.14, 4],
  [7.68, 0],
  [8.05, 9],
  [8.57, -10],
  [9.13, 1],
  [9.76, 8],
  [10.19, 3],
  [10.73, -13],
  [11.28, 2],
  [12, 0],
]
function interpolate(keys, t) {
  for (let i = 1; i < keys.length; i++) {
    const [end, b] = keys[i]
    if (t > end) continue
    const [start, a] = keys[i - 1]
    return a + (b - a) * rise((t - start) / (end - start))
  }
  return keys.at(-1)[1]
}

export function diagonalRehearsal(time) {
  const t = time % 12
  const p = betoRehearsal(t, true, true, true, true)
  p.yaw = interpolate(diagonalTurns, t) / headDegrees.yaw
  p.pitch = interpolate(diagonalNods, t) / headDegrees.pitch
  p.gazeX = profileGaze(interpolate(diagonalTurns, t + 0.135) / headDegrees.yaw) * 0.7
  p.gazeY = (0.68 * interpolate(diagonalNods, t + 0.075)) / headDegrees.pitch
  p.x = 0.055 * p.yaw
  p.approach *= 0.34
  p.roll *= 0.42
  return p
}

// The eyes lead the turn. The shoulders finish it after the neck and
// settle for the two taps. Every sample is independent for timeline seeks.
const headTurn = [
  [0, 0],
  [0.96, 0],
  [1.88, -16],
  [2.22, -13],
  [3.31, -37],
  [3.88, -35],
  [4.82, 3],
  [5.45, -3],
  [6.55, -2],
  [7.18, 2],
  [8.29, 29],
  [9.33, 38],
  [9.91, 31],
  [10.91, -5],
  [11.75, 0],
  [12, 0],
]
const chinLift = [
  [0, 0],
  [1.1, 3],
  [1.8, 0],
  [2.47, -5],
  [3.49, 18],
  [4.1, 6],
  [4.78, -1],
  [5.37, 0],
  [5.82, -13],
  [6.1, -7],
  [6.38, -14],
  [6.98, 2],
  [7.76, 6],
  [8.43, 16],
  [9.16, 8],
  [9.5, 11],
  [10.36, -5],
  [11.14, 2],
  [12, 0],
]
export function bodyRehearsal(time, raisedProfiles = false) {
  const t = time % 12
  const p = betoRehearsal(t, true, true, true, true)
  // The same shoulders, voice, smile and taps can be compared with the
  // head near the two ends of the filmed arc. Let the eyes lead as usual.
  const hold = (at, start, end) => rise((at - start) / 0.88) * rise((end - at) / 0.75)
  const left = (at) => hold(at, 2.34, 4.51)
  const right = (at) => hold(at, 7.31, 9.84)
  const turn = (at) => interpolate(headTurn, Math.max(0, at))
  const lift = (at) => interpolate(chinLift, Math.max(0, at))
  const heading = (at) => {
    const y = turn(at)
    const extra = raisedProfiles ? (-55 - y) * left(at) + (55 - y) * right(at) : 0
    return (y + extra) / headDegrees.yaw
  }
  const nod = (at) => (lift(at) + (raisedProfiles ? 2 * left(at) + 4 * right(at) : 0)) / headDegrees.pitch
  p.yaw = heading(t)
  p.pitch = nod(t)
  p.roll *= 0.55
  p.gazeX = profileGaze(heading(t + 0.15)) * 0.65
  p.gazeY = 0.62 * nod(t + 0.09)
  p.x = p.y = 0
  p.approach *= 0.3
  const down = rise((t - 5.18) / 0.47) * rise((6.94 - t) / 0.43)
  p.gazeY += 0.55 * down
  for (const channel of ['jaw', 'smileLeft', 'smileRight', 'pucker', 'funnel']) p[channel] *= 1 - down
  const yaw = (turn(t - 0.27) / headDegrees.yaw) * 0.52
  const body = {
    weight: 1,
    yaw,
    pitch: (lift(t - 0.13) / headDegrees.pitch) * 0.23,
    roll: yaw * 0.17,
    x: 0.11 * yaw,
    y: 0.026 * down,
  }
  const ritual = createCabala(() => {})
  ritual.play(t)
  return { pose: p, body, hand: ritual.hand(t), age: ritual.age(t) }
}
