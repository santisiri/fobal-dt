import { createTracker } from './tracking.js'

const degrees = 180 / Math.PI
const clamp = (v, min = 0, max = 1) => (Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : 0)
const signed = (v) => clamp(v, -1, 1)
const angle = (v, max) => clamp(v * degrees, -max, max)
function ease(v) {
  const t = clamp(v)
  return t * t * (3 - 2 * t)
}

// Positive pitch lowers the chin in the tracker and in the mirror.
// Ease only the sub-degree jitter near centre. A small nod should be
// legible without asking the player to lower their eyes past the screen.
export const pitchLimit = 16
function trackerPitch(radians) {
  const value = angle(radians * 1.1, pitchLimit)
  return value * ease(Math.abs(value) / 0.8)
}

// A short lift, the main nod and a smaller follow-through. Zero velocity
// at the turning points lets this sit under speech or a smile. This curve
// only drives the rehearsal; a live nod always follows the player.
const nod = [
  [0, 0],
  [0.16, -3],
  [0.44, 13],
  [0.76, -6],
  [1, 7],
  [1.28, -1.5],
  [1.48, 0],
]
export function nodPitch(seconds) {
  for (let i = 1; i < nod.length; i++) {
    const [end, to] = nod[i]
    if (seconds > end) continue
    const [start, from] = nod[i - 1]
    return from + (to - from) * ease((seconds - start) / (end - start))
  }
  return 0
}

// The tracker already mirrors the face and subtracts the player's resting
// position. Its Left channels drive the left half of the displayed portrait.
export function liveTarget(face = {}) {
  const corners = (clamp(face.smileLeft ?? face.smile) + clamp(face.smileRight ?? face.smile)) / 2
  const grin = clamp((corners - 0.07) / 0.79)
  const gap = clamp(face.jaw) * (1 - clamp(face.mouthClose))
  // The closed-lip smile is halfway to the toothy smile. The latter already
  // carries ~0.25 aperture in HappyWan frame 51. Only extra opening drives
  // the jaw. A large vowel in the speech take reaches ~0.65 aperture.
  const smile = grin * (0.5 + 0.5 * ease((gap - 0.02) / 0.2))
  const jaw = clamp((gap - 0.012 - 0.25 * grin) / (0.64 - 0.25 * grin))
  const round = clamp((Math.max(clamp(face.pucker), clamp(face.funnel)) - 0.04) / 0.82) * (1 - grin)

  function blink(value, brow) {
    // A grin or a knitted brow narrows the eye even while the iris is
    // visible. Keep the full closure reachable, separately for each eye.
    const open = 0.14 + Math.max(0.23 * grin, -0.2 * signed(brow))
    return ease((clamp(value) - open) / (0.84 - open))
  }
  const brow = (v) => signed(v) * (v < 0 ? 1 - grin : 1)
  return {
    yaw: angle(face.yaw, 30),
    pitch: trackerPitch(face.pitch),
    roll: angle(face.roll, 12),
    smile,
    jaw,
    round,
    blinkL: blink(face.blinkLeft, face.browLeft),
    blinkR: blink(face.blinkRight, face.browRight),
    browL: brow(face.browLeft),
    browR: brow(face.browRight),
    x: signed(face.x),
    y: signed(face.y),
    approach: signed(face.approach),
  }
}

const rest = liveTarget()
const channels = Object.keys(rest)
const rates = { yaw: 29, pitch: 31, roll: 26, smile: 22, round: 47, browL: 21, browR: 21 }
function response(key, rising) {
  if (key === 'blinkL' || key === 'blinkR') return rising ? 114 : 57
  if (key === 'jaw') return rising ? 43 : 68
  return rates[key] ?? 17
}

// State transitions come from createTracker, which owns the stream, cancels
// pending starts on pagehide, and loads the detector only after start().
const messages = {
  loading: 'Activando la cámara…',
  searching: 'Mirá a la cámara con la cara de frente.',
  active: 'Siguiendo tu cara.',
  off: 'Cámara apagada.',
  error: 'No se pudo activar la cámara.',
}
export function createLiveControl(
  { onStatus = () => {}, onQuality, adaptive, glr } = {},
  makeTracker = createTracker,
) {
  let active = false
  let enhanced = Boolean(adaptive)
  let target = rest
  const current = { ...rest }
  function reset() {
    adaptive?.reset()
    glr?.reset()
  }
  function setAdaptive(value) {
    enhanced = Boolean(value && adaptive)
    reset()
    if (!enhanced) glr?.stop()
  }
  const tracker = makeTracker({
    onQuality,
    onState(state, message) {
      active = state === 'active'
      if (!active) {
        target = rest
        reset()
      }
      if (state === 'off' || state === 'error') {
        glr?.stop()
        Object.assign(current, rest)
      }
      onStatus(state, message || messages[state])
    },
    onPose(face, frame) {
      if (!active) return
      if (enhanced && frame) {
        target = adaptive.update(face, frame.landmarks, frame.aspect, frame.now, glr?.measure(face, frame))
      } else target = liveTarget(face)
    },
  })

  function sample(dtSeconds) {
    const dt = clamp(dtSeconds, 0, 0.1)
    for (const key of channels) {
      const delta = target[key] - current[key]
      const rate = active ? response(key, delta > 0) : 9
      current[key] += delta * -Math.expm1(-dt * rate)
      if (Math.abs(target[key] - current[key]) < 0.0001) current[key] = target[key]
    }
    return { ...current }
  }
  function recenter() {
    if (!active) return false
    reset()
    if (!tracker.recenter()) return false
    // recenter emits the new calibrated pose synchronously.
    Object.assign(current, target)
    return true
  }
  return { start: tracker.start, stop: tracker.stop, recenter, sample, setAdaptive }
}
