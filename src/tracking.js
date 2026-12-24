import { createBodyCamera, createHandCamera } from './hand-camera.js'
import { browHeights, separateBrows } from './brow-tracking.js'
import { createTongueTracking } from './tongue-tracking.js'
import { faceApproach, faceSpan } from './beto-distance.js'

const limit = (value, min = -1, max = 1) => Math.min(max, Math.max(min, value))

async function loadLandmarker() {
  // No camera code, model or WASM is downloaded until the player opts in.
  const { FilesetResolver, FaceLandmarker } = await import('@mediapipe/tasks-vision')
  const root = new URL(import.meta.env.BASE_URL + 'mediapipe', document.baseURI).href
  const files = await FilesetResolver.forVisionTasks(root)
  const model = await FaceLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: root + '/face_landmarker.task', delegate: 'CPU' },
    runningMode: 'VIDEO',
    numFaces: 1,
    minFaceDetectionConfidence: 0.6,
    minFacePresenceConfidence: 0.6,
    minTrackingConfidence: 0.55,
    outputFacialTransformationMatrixes: true,
    outputFaceBlendshapes: true,
  })
  return { model, files, root }
}

function axis(value, gain) {
  const offset = Math.abs(value) - 0.04
  return offset <= 0 ? 0 : Math.sign(value) * limit(offset * gain, 0)
}

const smile = (score) => limit((score - 0.025) * 1.64, 0)
const brow = (inner, outer, down) => limit((inner * 0.82 + outer * 0.64 - down * 1.35) * 1.65)
// Both signals lift the lower lid. Some cameras return almost no cheek
// signal, so take the stronger measurement instead of adding the two.
const squint = (eye, cheek) => limit(Math.max((eye - 0.08) * 1.8, (cheek - 0.045) * 1.3), 0)

// MediaPipe sees the unflipped video. The subject's left is screen left
// in a mirror. Looking right moves the left eye inward and the right outward.
function mirrorChannels(scores, yaw = 0) {
  const get = (key) => scores[key] ?? 0
  const pair = (key) => (get(key + 'Left') + get(key + 'Right')) * 0.5
  // The nose can hide part of the far iris. Prefer the near eye on a
  // turn, and let a fully open eye take over during a one-sided wink.
  const turn = limit((Math.abs(yaw) - 0.19) / 0.51, 0)
  const left = 0.5 + 0.36 * Math.sign(yaw) * turn * turn * (3 - 2 * turn)
  const visible = (side) => limit((0.34 - get('eyeBlink' + side)) / 0.21, 0)
  const l = left * visible('Left'),
    r = (1 - left) * visible('Right')
  const combine = (a, b) => (l * a + r * b) / Math.max(0.04, l + r)
  const horizontal = combine(
    get('eyeLookInLeft') - get('eyeLookOutLeft'),
    get('eyeLookOutRight') - get('eyeLookInRight'),
  )
  const vertical = combine(
    get('eyeLookDownLeft') - get('eyeLookUpLeft'),
    get('eyeLookDownRight') - get('eyeLookUpRight'),
  )
  return {
    gazeX: axis(horizontal, 2.1),
    gazeY: axis(vertical, 1.9),
    tongueOut: limit(get('tongueOut'), 0),
    browInner: limit((get('browInnerUp') - 0.045) * 1.48, 0),
    smileLeft: smile(get('mouthSmileLeft')),
    smileRight: smile(get('mouthSmileRight')),
    browLeft: brow(get('browInnerUp'), get('browOuterUpLeft'), get('browDownLeft')),
    browRight: brow(get('browInnerUp'), get('browOuterUpRight'), get('browDownRight')),
    squintLeft: squint(get('eyeSquintLeft'), get('cheekSquintLeft')),
    squintRight: squint(get('eyeSquintRight'), get('cheekSquintRight')),
    pucker: limit((get('mouthPucker') - 0.06) * 1.5, 0),
    funnel: limit((get('mouthFunnel') - 0.035) * 1.75, 0),
    upperLip: limit((pair('mouthUpperUp') - 0.023) * 1.9, 0),
    lowerLip: limit((pair('mouthLowerDown') - 0.012) * 2.2, 0),
    stretch: limit((pair('mouthStretch') - 0.02) * 1.75, 0),
    press: limit((pair('mouthPress') - 0.105) * 1.7, 0),
    rollLower: limit((get('mouthRollLower') - 0.1) * 1.65, 0),
    rollUpper: limit((get('mouthRollUpper') - 0.115) * 1.36, 0),
    frownLeft: limit((get('mouthFrownLeft') - 0.04) * 2, 0),
    frownRight: limit((get('mouthFrownRight') - 0.04) * 2, 0),
    mouthX: axis(get('mouthRight') - get('mouthLeft'), 1.7),
    jawX: axis(get('jawRight') - get('jawLeft'), 2),
    noseSneer: limit((Math.max(get('noseSneerLeft'), get('noseSneerRight')) - 0.04) * 1.65, 0),
    cheekPuff: limit((get('cheekPuff') - 0.05) * 1.75, 0),
    mouthClose: limit((get('mouthClose') - 0.025) * 1.5, 0),
  }
}

export const additionalPose = Object.freeze(mirrorChannels({}))

// A person can move the jaw behind sealed lips. The visible aperture
// controls lip contact separately from the rotation of the lower teeth.
export function expressionScores(scores, gap, yaw = 0) {
  const pair = (key) => ((scores[key + 'Left'] ?? 0) + (scores[key + 'Right'] ?? 0)) * 0.5
  const jaw = limit(((scores.jawOpen ?? 0) - 0.024) * 2.85, 0) ** 0.84
  const channels = mirrorChannels(scores, yaw)
  let opening = jaw
  if (Number.isFinite(gap)) {
    const aperture = limit((gap - 0.0045) * 7.15, 0)
    const contact = limit(1 - (gap - 0.005) / 0.014, 0)
    // Keep expressive openings but avoid saturation halfway through a vowel.
    opening = 0.75 * aperture + 0.25 * jaw
    channels.mouthClose = Math.max(contact * limit(jaw * 8, 0), channels.mouthClose * contact)
    channels.press *= contact
    channels.upperLip *= 1 - contact
    channels.lowerLip *= 1 - contact
    channels.funnel *= 1 - contact
  }
  return {
    ...channels,
    blinkLeft: limit(((scores.eyeBlinkLeft ?? 0) - 0.085) * 1.63, 0),
    blinkRight: limit(((scores.eyeBlinkRight ?? 0) - 0.085) * 1.63, 0),
    jaw: opening,
    smile: smile(pair('mouthSmile')),
    brow: brow(scores.browInnerUp ?? 0, pair('browOuterUp'), pair('browDown')),
    wide: limit((pair('eyeWide') - 0.025) * 2.65, 0),
  }
}

// Subtract only a bounded resting bias. A half-closed eye or a smile at
// startup must not become a permanent offset once the player relaxes.
export function calibratedExpression(face, center) {
  const result = { ...face }
  const relative = (key, bound) => face[key] - limit(center[key], -bound, bound)
  for (const key of ['gazeX', 'gazeY']) {
    result[key] = axis(relative(key, 0.48), 1.05)
  }
  result.browInner = limit(relative('browInner', 0.24), 0)
  // Some speakers barely register a "stretch" or lip raise despite a
  // measurable spread of the corners. Use head-relative distances to fill
  // in that motion, fading the correction on strongly oblique views.
  if (center.lipSpan && center.philtrum && face.jaw > 0.015) {
    const frontal = limit(1 - (Math.abs(face.yaw - center.yaw) - 0.25) * 2.5, 0)
    const active = frontal * limit((face.jaw - 0.015) * 6, 0) * (1 - face.mouthClose)
    const width = face.lipSpan / center.lipSpan - 1
    const raised = limit((center.philtrum - face.philtrum - 0.006) * 15, 0)
    result.stretch = Math.max(face.stretch, active * limit((width - 0.025) * 3.8, 0))
    result.upperLip = Math.max(face.upperLip, active * raised * 0.67)
    const narrow = limit((-width - 0.04) * 2.45, 0)
    result.pucker = face.pucker * (1 - 0.42 * active) + 0.42 * active * narrow
    result.lowerLip = Math.max(face.lowerLip, active * result.stretch * 0.55)
    result.jaw = Math.max(0, face.jaw - 0.14 * (result.upperLip - face.upperLip))
  }
  const browBias = face.archLeft && center.archLeft ? 1 : 0.43
  for (const suffix of ['Left', 'Right']) {
    const browKey = 'brow' + suffix,
      squint = 'squint' + suffix,
      blink = 'blink' + suffix
    result[browKey] = axis(relative(browKey, browBias), 0.97)
    // Keep the cheek still across small tracking fluctuations at rest.
    result[squint] = limit((relative(squint, 0.55) - 0.045) * 1.2, 0)
    result[blink] = limit(relative(blink, 0.105) * 1.55, 0)
    result['smile' + suffix] = limit(relative('smile' + suffix, 0.14), 0)
  }
  // Looking down can score as a very strong pucker behind a lip seal.
  // A deliberate purse draws the corners together in head space. Leave
  // that gesture and open vowels alone, even with the chin fully down.
  if (center.lipSpan > 0 && face.lipSpan > 0) {
    result.lipNarrow = limit((0.95 - face.lipSpan / center.lipSpan) / 0.1, 0)
    if (face.lipGap < 0.02 && face.pitch > center.pitch) {
      const down = limit((face.pitch - center.pitch - 0.06) / 0.16, 0)
      const contact = limit((0.02 - face.lipGap) / 0.014, 0)
      result.pucker *= 1 - down * contact * (1 - result.lipNarrow)
    }
  }
  // On a nod the detector sometimes reports a closed smile while the
  // mouth is actually narrower and both corners are still at rest.
  // Preserve unilateral lifts and deliberate closed-lip smiles.
  if (face.lipGap < 0.02 && center.lipSpan > 0 && Number.isFinite(center.cornerLeft + center.cornerRight)) {
    const tilt = limit((Math.abs(face.pitch - center.pitch) - 0.04) / 0.1, 0)
    const rise = Math.max(face.cornerLeft - center.cornerLeft, face.cornerRight - center.cornerRight)
    const lift = limit((rise - 0.012 * tilt) / 0.016, 0)
    const spread = limit((face.lipSpan / center.lipSpan - 1) / 0.05, 0)
    const deliberate = limit((Math.max(face.smileLeft, face.smileRight) - 0.52) / 0.25, 0)
    const uncertain = tilt * (1 - face.lipGap / 0.02) * (1 - Math.max(lift, spread, deliberate))
    result.smileLeft *= 1 - uncertain
    result.smileRight *= 1 - uncertain
    result.smile *= 1 - uncertain
  }
  separateBrows(result, face, center)
  return result
}

// Separate time constants keep cheek and brow motion softer than lip
// contact. Slow down near fixation, move quickly on intentional saccades,
// and hold the gaze through the false "look down" signal during a blink.
export function followPose(current, target, dt, quickHead = false, velocity = null) {
  // Only a calibrated camera can measure narrowing. Keep it optional
  // so frame tracks recorded without this channel still replay as-is.
  if ('lipNarrow' in target || 'lipNarrow' in current) current.lipNarrow ??= 0
  // Share one rate across the three axes so a quick turn carries the nod
  // with it. Preserve the usual damping for sub-degree camera noise.
  let headRate = 13
  if (quickHead) {
    const error = Math.hypot(
      (target.yaw ?? 0) - (current.yaw ?? 0),
      (target.pitch ?? 0) - (current.pitch ?? 0),
      (target.roll ?? 0) - (current.roll ?? 0),
    )
    const t = limit(((error * 180) / Math.PI - 1) / 5, 0)
    headRate += 17 * t * t * (3 - 2 * t)
  }
  // During a blink the detector also reports a brief surge in squint.
  // Hold back only *new* cheek tension on that side while the lids close
  // and reopen. A smile in progress can persist or relax independently.
  const left = Math.max(current.blinkLeft ?? 0, target.blinkLeft ?? 0)
  const right = Math.max(current.blinkRight ?? 0, target.blinkRight ?? 0)
  for (const key in current) {
    const aim = target[key] ?? 0
    const distance = aim - current[key]
    let rate = 13
    if (key === 'yaw' || key === 'pitch' || key === 'roll') {
      if (velocity) {
        // Exact critically damped response between camera samples. Keep
        // moving smoothly on 60/120 Hz displays even if the camera is
        // delivering 24 Hz. Drop velocity away from a reversed target
        // and bound it to the remaining distance to avoid overshoot.
        const omega = 23 + (headRate - 13) * 1.25
        const decay = Math.exp(-omega * dt)
        const limit = omega * distance
        const speed = Math.max(Math.min(0, limit), Math.min(Math.max(0, limit), velocity[key] ?? 0))
        const slope = (speed - limit) * dt
        current[key] = aim + (slope - distance) * decay
        velocity[key] = (speed - omega * slope) * decay
        continue
      }
      rate = headRate
    } else if (key === 'gazeX' || key === 'gazeY') {
      const openEye = Math.min(target.blinkLeft ?? 0, target.blinkRight ?? 0)
      if (openEye > 0.23) continue
      rate = Math.abs(distance) > 0.12 ? 38 : 10
    } else if (key.startsWith('blink')) {
      rate = distance > 0 ? 67 : 39
    } else if (key.startsWith('squint')) {
      const closure = key === 'squintLeft' ? left : right
      rate = distance > 0 ? 11 / (1 + (12 * closure) ** 2) : 15
    } else if (key === 'tongueOut') {
      rate = distance > 0 ? 16 : 24
    } else if (articulation.has(key)) {
      rate = key === 'jaw' ? (distance < 0 ? 51 : 35) : 44
      // A measured lip seal can last only a single camera frame on a
      // bilabial consonant. Close promptly without speeding up vowels.
      const sealing = (key === 'jaw' && distance < 0) || (key === 'mouthClose' && distance > 0)
      if (sealing && target.lipGap < 0.01) {
        rate += 44 * (1 - target.lipGap / 0.01)
      }
    } else if (key in additionalPose || key === 'wide' || key === 'smile' || key === 'brow') {
      rate = 17
    }
    current[key] += distance * (1 - Math.exp(-dt * rate))
  }
}
const articulation = new Set([
  'jaw',
  'jawX',
  'mouthX',
  'pucker',
  'lipNarrow',
  'funnel',
  'mouthClose',
  'upperLip',
  'lowerLip',
  'rollUpper',
  'rollLower',
  'stretch',
  'press',
])

// X and Z are measured in image widths, Y in image heights. Normalize by
// the distance between the outer corners of the eyes, independent of zoom.
export function mouthProportions(points, aspect) {
  const distance = (a, b) =>
    Math.hypot(
      (points[a].x - points[b].x) * aspect,
      points[a].y - points[b].y,
      (points[a].z - points[b].z) * aspect,
    )
  const eyes = Math.max(0.02, distance(33, 263))
  return { lipSpan: distance(61, 291) / eyes, philtrum: distance(1, 13) / eyes }
}

// The camera sees a moving, sometimes recentered head. Project three
// inner-lip pairs onto its local down axis, in units of face height.
// Keep the sign until after averaging: crossed edges indicate contact.
export function mouthView(points, aspect) {
  if (!(aspect > 0) || ![33, 263, 10, 152, 61, 291, 13, 14].every((i) => points?.[i])) return null
  const delta = (a, b) => [a.x - b.x, (a.y - b.y) / aspect, a.z - b.z]
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
  const x = delta(points[263], points[33])
  const span = Math.hypot(...x)
  if (!(span > 0.02)) return null
  const y = delta(points[152], points[10])
  const skew = dot(y, x) / (span * span)
  const down = y.map((v, i) => v - skew * x[i])
  const height = Math.hypot(...down)
  if (!(height > 0.02)) return null
  const vertical = (a, b) => dot(delta(points[a], points[b]), down) / height
  const gap = vertical(14, 13)
  const heading = -x[2] / span
  let opening = gap
  if (points[317] && points[312] && points[87] && points[82]) {
    const side = 0.22 * limit(heading / 0.75)
    opening = 0.5 * gap + (0.25 + side) * vertical(317, 312) + (0.25 - side) * vertical(87, 82)
  }
  // The jaw carries the lower lip. Anchor lifts mostly to the upper one
  // so that a large vowel alone cannot pull both corners into a grin.
  const cornerLeft = (vertical(13, 291) + 0.16 * gap) / span
  const cornerRight = (vertical(13, 61) + 0.16 * gap) / span
  if (!Number.isFinite(opening + cornerLeft + cornerRight)) return null
  return { lipGap: Math.max(0, opening / height), mouthHeading: heading, cornerLeft, cornerRight }
}

export function readFace(result, aspect) {
  const face = result.faceLandmarks[0]
  const m = result.facialTransformationMatrixes[0]?.data
  if (!face || !m || !m.every(Number.isFinite)) return null

  // The cheek midpoint moves less than the nose as the player turns.
  const x = 1 - (face[234].x + face[454].x) / 2
  const y = (face[234].y + face[454].y) / 2
  if (!(x > 0 && x < 1 && y > 0 && y < 1)) return null

  const scores = {}
  for (const { categoryName, score } of result.faceBlendshapes[0]?.categories ?? []) {
    scores[categoryName] = score
  }
  // Column-major YXZ, mirrored for a player facing the camera. Angles are
  // positive when turning right, looking down or tilting clockwise on screen.
  const yaw = Math.atan2(-m[8], m[10])
  const mouth = mouthView(face, aspect)
  return {
    x,
    y,
    span: faceSpan(face, aspect),
    yaw,
    pitch: Math.asin(limit(-m[9])),
    roll: Math.atan2(m[1], m[5]),
    ...browHeights(face, aspect),
    ...mouthProportions(face, aspect),
    ...mouth,
    ...expressionScores(scores, mouth?.lipGap, yaw),
  }
}

// A profile can be the requested head origin. In that case collect
// expression references when the player faces the lens again.
function nearRest(face, center) {
  if (Math.abs(center.yaw) >= 0.38) return Math.hypot(face.yaw, face.pitch, face.roll) < 0.19
  return (
    Math.abs(face.yaw) < 0.38 &&
    Math.hypot(face.yaw - center.yaw, face.pitch - center.pitch, face.roll - center.roll) < 0.12
  )
}

// Recenter the head immediately, even mid-sentence. Until the first
// relaxed sample, keep the expression offsets at zero.
export function samplePose(session) {
  const face = session.face
  const center = (session.center ??= {
    ...additionalPose,
    blinkLeft: 0,
    blinkRight: 0,
    x: face.x,
    y: face.y,
    span: face.span,
    yaw: face.yaw,
    pitch: face.pitch,
    roll: face.roll,
  })
  const count = (session.neutralCount ??= 0)
  if (
    count < 5 &&
    Math.max(face.blinkLeft, face.blinkRight) < 0.22 &&
    face.jaw < 0.12 &&
    Math.max(face.smile, face.pucker, face.funnel) < 0.26 &&
    nearRest(face, center)
  ) {
    for (const key of [
      'gazeX',
      'gazeY',
      'blinkLeft',
      'blinkRight',
      'browLeft',
      'browRight',
      'browInner',
      'archLeft',
      'archRight',
      'squintLeft',
      'squintRight',
      'smileLeft',
      'smileRight',
      'lipSpan',
      'philtrum',
      'cornerLeft',
      'cornerRight',
    ]) {
      if (Number.isFinite(face[key])) {
        center[key] ??= face[key]
        center[key] += (face[key] - center[key]) / (count + 1)
      }
    }
    session.neutralCount = count + 1
  }
  return {
    ...calibratedExpression(face, center),
    x: limit((face.x - center.x) * 4),
    y: limit((face.y - center.y) * 4),
    approach: faceApproach(face, center, !!session.landmarks),
    yaw: limit(face.yaw - center.yaw, -0.85, 0.85),
    pitch: limit(face.pitch - center.pitch, -0.65, 0.65),
    roll: limit(face.roll - center.roll, -0.75, 0.75),
  }
}

function cameraError(error) {
  switch (error.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'Habilitá la cámara en los permisos del navegador.'
    case 'NotFoundError':
      return 'No encontramos una cámara conectada.'
    case 'NotReadableError':
      return 'La cámara está ocupada. Cerrá otras apps y volvé a probar.'
    default:
      return 'No se pudo iniciar el seguimiento facial.'
  }
}

export function createTracker({
  onState,
  onPose,
  onHands,
  onHandStatus,
  wantsHands = () => true,
  onBody,
  onBodyStatus,
  wantsBody = () => true,
}) {
  let session
  let state = 'off'

  function notify(next, detail = '') {
    if (state === next) return
    state = next
    onState(next, detail)
  }

  function release() {
    const current = session
    session = null
    if (current) {
      window.removeEventListener('pagehide', stop)
      cancelAnimationFrame(current.frame)
      current.video.srcObject?.getTracks().forEach((track) => track.stop())
      current.video.srcObject = null
      current.hands?.close()
      current.body?.close()
      current.model?.close()
    }
  }

  function stop() {
    release()
    notify('off')
  }

  function recenter() {
    if (!session?.face) return false
    session.hands?.invalidate()
    session.body?.invalidate()
    session.landmarks = null
    session.prioritizeHandsUntil = 0
    session.center = null
    session.neutralCount = 0
    onPose(samplePose(session))
    return true
  }

  async function start() {
    if (session) return
    if (!navigator.mediaDevices?.getUserMedia) {
      notify('error', 'Para usar la cámara, abrí el juego en HTTPS o localhost.')
      return
    }
    const video = document.createElement('video')
    const current = { video, lastSample: -Infinity, lastSeen: -Infinity, lastTime: -1 }
    const tongue = createTongueTracking()
    session = current
    window.addEventListener('pagehide', stop)
    notify('loading', 'Activando la cámara…')

    function fail(message) {
      if (session !== current) return
      release()
      notify('error', message)
    }

    function deliverHands(...sample) {
      // The assistant may have entered between the capture and the reply.
      if (session !== current || !wantsHands()) return
      const [hands, , , timestamp] = sample
      const now = performance.now()
      if (hands && now - timestamp * 1000 > 75) current.prioritizeHandsUntil = now + 450
      onHands(...sample)
    }

    function deliverBody(...sample) {
      if (session === current && wantsBody()) onBody(...sample)
    }

    function sample(now) {
      if (session !== current) return
      current.frame = requestAnimationFrame(sample)
      if (current.hands && !wantsHands()) {
        current.hands.close()
        current.hands = null
      }
      if (current.body && !wantsBody()) {
        current.body.close()
        current.body = null
      }
      // Budget up to 30 samples/s for quick consonants. Back off if the
      // previous synchronous inference took more than half a frame.
      const priority = now < current.prioritizeHandsUntil
      if (now - current.lastSample < (current.interval ?? 32)) {
        // On a slow device, use the frames between face inferences for
        // fast strokes. Never reuse the chin after a dropout or recenter.
        if (priority && current.hands && video.readyState >= 2 && video.currentTime !== current.handTime) {
          current.hands.sample(video, current.landmarks, now)
          current.handTime = video.currentTime
        }
        return
      }
      if (video.readyState >= 2 && video.currentTime !== current.lastTime) {
        current.lastSample = now
        current.lastTime = video.currentTime
        let result
        try {
          const started = performance.now()
          result = current.model.detectForVideo(video, now)
          current.face = readFace(result, video.videoWidth / video.videoHeight)
          if (current.face) {
            const observed = tongue(video, result.faceLandmarks[0], current.face, now)
            current.face.tongueOut = Math.max(current.face.tongueOut, observed)
          }
          current.interval = limit((performance.now() - started) * 2.25, 32, 66)
        } catch {
          fail('Se interrumpió el seguimiento facial.')
          return
        }
        // Seeing a hand in front of the lens does not require a visible
        // face. The medal still needs a recent, visible chin.
        const face = current.face ? result.faceLandmarks[0] : null
        current.landmarks = face
        if (session === current && onHands && wantsHands()) {
          current.hands ??= createHandCamera(current.files, current.root, deliverHands, onHandStatus)
          if (current.handTime !== video.currentTime) current.hands.sample(video, face, now)
          current.handTime = video.currentTime
        }
        if (
          session === current &&
          onBody &&
          wantsBody() &&
          (!priority || now - (current.bodyTime ?? -Infinity) >= 138)
        ) {
          current.body ??= createBodyCamera(current.files, current.root, deliverBody, onBodyStatus)
          current.bodyTime = now
          current.body.sample(video, face, now)
        }
        if (current.face) {
          current.lastSeen = now
          notify('active')
          const pose = samplePose(current)
          onPose(pose, {
            // Keep the original measurement for photographic views beyond
            // the articulated neck's 0.85 rad stop. Same calibrated origin.
            profileYaw: limit(current.face.yaw - current.center.yaw, -1.4, 1.4),
            landmarks: face,
            matrix: result.facialTransformationMatrixes[0].data,
            aspect: video.videoWidth / video.videoHeight,
            now,
            video,
          })
          return
        }
      }
      // A repeated video frame has no new information about the face.
      // Software rendering can take longer than the normal loss window.
      // Keep the controls stable during a duplicate, but still time out
      // a stalled stream. A new frame with no face uses the short window.
      const timeout = current.face ? 2500 : 400
      if (now - current.lastSeen > timeout) {
        current.face = null
        notify('searching', 'Mirá a la cámara con la cara de frente.')
      }
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      })
      // Permission dialogs and model initialization can both outlive the scene.
      if (session !== current) {
        stream.getTracks().forEach((track) => track.stop())
        return
      }
      stream.getVideoTracks()[0].onended = () => fail('Se desconectó la cámara.')
      video.muted = true
      video.playsInline = true
      video.srcObject = stream
      await video.play()
      if (session !== current) return
      const { model, files, root } = await loadLandmarker()
      if (session !== current) {
        model.close()
        return
      }
      current.model = model
      current.files = files
      current.root = root
      notify('searching', 'Mirá a la cámara con la cara de frente.')
      current.frame = requestAnimationFrame(sample)
    } catch (error) {
      fail(cameraError(error))
    }
  }

  return { start, stop, recenter }
}
