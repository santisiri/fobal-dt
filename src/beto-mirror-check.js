import { headDegrees } from './beto-rehearsal.js'

function ramp(start, end, value) {
  const t = Math.max(0, Math.min(1, (value - start) / (end - start)))
  return t * t * (3 - 2 * t)
}

// A degree on the photographed turn is not a degree of head rotation.
// Fit the two sides separately to the horizontal path of the nose tip
// around the ear pivot. The passes have different perspective and speed.
// Undo the coach rig's 1.15 multiplier only on the live camera path.
export function portraitCameraPose(pose, profileYaw = pose.yaw) {
  // Ease out of the limited GLR correction only as the user approaches
  // the skeleton's stop. Ordinary turns keep their existing calibration.
  const heading = pose.yaw + (profileYaw - pose.yaw) * ramp(0.74, 0.85, Math.abs(profileYaw))
  const d = (heading * 180) / Math.PI
  const radius = d < 0 ? 20 : 34
  const yaw = Math.min(55, Math.max(-55, d * (0.67 + 0.33 / (1 + (d / radius) ** 2)))) / headDegrees.yaw
  // The relief shader rotates 1.22° down or 1.4° up per source degree.
  // The soft stop at the end of a deep nod remains common to the slider.
  // At a fixed raised profile the landmark fit follows the opening
  // mandible down by about 3° on a wide vowel. Only return that motion
  // when the camera already sees a lift, never on a level or lowered head.
  const gap = (pose.jaw ?? 0) * (1 - (pose.mouthClose ?? 0))
  const vowel = ramp(0.16, 0.65, gap) * ramp(0.48, 1.04, Math.abs(heading))
  const compensation = (3 / headDegrees.pitch) * vowel * ramp(0.025, 0.1, -pose.pitch)
  const pitch = pose.pitch / (pose.pitch > 0 ? 1.22 : 1.4) + compensation
  return { ...pose, yaw, pitch: Math.min(20 / -headDegrees.pitch, Math.max(21 / headDegrees.pitch, pitch)) }
}

// Score ordinary real-life nods and turns, independently of the manual
// controls' range. 17° from centre and a 5° nod on either side.
const diagonalAt = (sign) => {
  const pose = portraitCameraPose({ yaw: (sign * 17 * Math.PI) / 180, pitch: (-sign * 5 * Math.PI) / 180 })
  return { turn: Math.abs(pose.yaw * headDegrees.yaw), nod: Math.abs(pose.pitch * headDegrees.pitch) }
}
const leftDown = diagonalAt(-1)
const rightUp = diagonalAt(1)
// The live yaw curve is asymmetric. Score the same camera turn on
// both sides, then display the corresponding whole degrees of Caruso.
const mouthAt = (sign) => {
  const pose = portraitCameraPose({ yaw: (sign * Math.PI) / 4, pitch: 0 })
  return Math.round(Math.abs(pose.yaw * headDegrees.yaw))
}
const mouthTurns = [mouthAt(-1), mouthAt(1)]

// The wide mirror also checks the shoulders and chin. In close-up only
// the rendered turn and mouth matter. Keep two peaks, never video frames.
export function createProfileCheck({ mouthOnly = false } = {}) {
  // Two fresh camera samples can straddle a slow GPU frame. The
  // freshness check below still excludes stale or repeated observations.
  const maxInterval = mouthOnly ? 350 : 160
  let peak, side, first, last
  function pause() {
    side = 0
    last = -Infinity
  }
  function reset() {
    pause()
    peak = [0, 0]
  }
  reset()
  function observe(ms, data, free, sample, closed = 0, shoulders) {
    if (!free || data.happy === 'off' || (!mouthOnly && !shoulders)) {
      pause()
      if (!free) return 'Tocá ↺ para volver a la cámara.'
      if (data.happy === 'off') return 'Elegí HappyWan para la prueba.'
      return 'Dejá los dos hombros a la vista.'
    }
    const yaw = +data.happyYaw
    const pitch = mouthOnly ? 0 : +data.happyPitch
    if (!Number.isFinite(yaw + pitch + sample) || ms - sample > 150 || sample < last) {
      pause()
      return 'Mirá a la cámara con la cara de frente.'
    }
    const turn = yaw < 0 ? -1 : 1
    const threshold = mouthOnly ? mouthTurns[Number(turn > 0)] : 26
    const raised = pitch >= 6
    const smile = +data.happySmile >= (mouthOnly ? 0.26 : 0.3)
    const active = +data.happyVoice * (1 - closed) >= 0.12 || smile
    if ((!mouthOnly && !raised) || !active || Math.abs(yaw) < threshold) pause()
    else if (sample > last) {
      if (side !== turn || sample - last > maxInterval) {
        side = turn
        first = sample
      }
      last = sample
      const i = turn > 0 ? 1 : 0
      if (sample - first >= 95) peak[i] = Math.max(peak[i], Math.round(Math.abs(yaw)))
    }
    const count = Number(!!peak[0]) + Number(!!peak[1])
    if (mouthOnly) {
      const gesture = smile ? 'Sonrisa' : active ? 'Boca abierta' : 'En reposo'
      const live = count + '/2 · ' + Math.trunc(yaw) + '° · ' + gesture + ' · '
      if (count === 2) return live + peak[0] + '° izq. y ' + peak[1] + '° der.'
      if (!peak[Number(turn > 0)] && Math.abs(yaw) >= threshold)
        return live + (active ? 'Mantené el gesto.' : 'Hablá o sonreí.')
      if (count) {
        const next = peak[0] ? 1 : 0
        return live + 'Girá ' + mouthTurns[next] + '° a la ' + (next ? 'derecha.' : 'izquierda.')
      }
      if (Math.abs(yaw) < 8) return live + 'Girá al hablar o sonreír.'
      return live + 'Llegá a ' + threshold + '° al hablar o sonreír.'
    }
    if (count === 2)
      return '2/2 · Hombros y gesto · Giro de Caruso ' + peak[0] + '° izq. y ' + peak[1] + '° der.'
    const angle = Math.round(Math.abs(yaw))
    let action = 'Girá a la ' + (peak[0] ? 'derecha' : 'izquierda') + ' y levantá el mentón.'
    if (!peak[Number(turn > 0)] && angle >= 8) {
      const live = angle + '° ' + (turn > 0 ? 'der.' : 'izq.') + ' · '
      if (Math.abs(yaw) < threshold) action = live + 'Girá un poco más.'
      else if (!raised) action = live + 'Levantá el mentón.'
      else action = live + (active ? 'Mantené el gesto.' : 'Hablá o sonreí así.')
    }
    return count + '/2 · ' + action
  }
  return { observe, pause, reset }
}

// Optional exercise for the live portrait. Only transient angles, counts
// and timestamps are held in this page. No microphone, frames or storage.
export function createMirrorCheck() {
  const directions = ['Izquierda y arriba', 'Izquierda y abajo', 'Derecha y arriba', 'Derecha y abajo']
  let seen, fast, from, previous, previousYaw, voice, sector, entered, firstSample, detail, frames
  function pause() {
    previous = null
    voice = -Infinity
    sector = -1
  }
  function reset() {
    seen = new Set()
    fast = new Set()
    detail = frames = 0
    from = null
    pause()
  }
  reset()
  function observe(ms, data, free = true, sample = ms, mouthClose = 0) {
    if (!free || data.happy === 'off') {
      pause()
      return !free ? 'Tocá ↺ para volver al seguimiento.' : 'Elegí HappyWan para la prueba.'
    }
    const yaw = Number(data.happyYaw),
      pitch = Number(data.happyPitch)
    if (!Number.isFinite(yaw + pitch)) return ''
    if (previous != null && ms - previous > 180) pause()
    from ??= ms
    const turn = yaw < 0 ? leftDown.turn : rightUp.turn
    const nod = pitch < 0 ? leftDown.nod : rightUp.nod
    const dt = ms - previous
    if (previous != null && dt > 0 && Math.abs(yaw - previousYaw) * 1000 >= 60 * dt) {
      if (Math.abs(yaw) > turn * 0.7 && (yaw - previousYaw) * yaw > 0) fast.add(Math.sign(yaw))
      frames++
      if (data.happyResolution === 'video' || data.happyResolution === 'hd') detail++
    }
    previous = ms
    previousYaw = yaw
    if (+data.happyVoice * (1 - mouthClose) >= 0.12 || +data.happySmile >= 0.26) voice = sample
    const next =
      Math.abs(yaw) >= turn && Math.abs(pitch) >= nod ? (yaw > 0 ? 2 : 0) + (pitch < 0 ? 1 : 0) : -1
    if (sector !== next) {
      sector = next
      entered = ms
      firstSample = sample
    }
    // Several renders of a single camera sample are still one observation.
    if (next >= 0 && sample > firstSample && ms - entered >= 48 && ms - voice <= 140) seen.add(next)
    if (ms - from < 1800 && !seen.size) return 'Mirá de frente. Centrá si hace falta.'
    if (seen.size < 4) {
      const index = directions.findIndex((_, i) => !seen.has(i))
      if (sector >= 0 && !seen.has(sector) && ms - voice > 140)
        return seen.size + '/4 · Hablá o sonreí en esa posición.'
      const onSide = index < 2 ? yaw <= -turn : yaw >= turn
      if (onSide && Math.abs(pitch) < nod)
        return seen.size + '/4 · ' + (index % 2 ? 'Bajá' : 'Subí') + ' el mentón al hablar o sonreír.'
      return seen.size + '/4 · ' + directions[index] + ' al hablar o sonreír.'
    }
    if (fast.size < 2) return '4/4 · Girá rápido a la ' + (fast.has(-1) ? 'derecha.' : 'izquierda.')
    return '4/4 diagonales · Giros rápidos en HD ' + Math.round((detail / frames) * 100) + '%'
  }
  return { observe, pause, reset }
}
