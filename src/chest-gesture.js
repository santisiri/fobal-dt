// The camera sees an unmirrored image. Use cheek width as a ruler, in
// height units, so moving the chair does not change the size of a knock.
const clamp = (x, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, x))
const blend = (a, b, u) => a + (b - a) * u
const finite = (p) => p && Number.isFinite(p.x) && Number.isFinite(p.y)
const smooth = (x) => clamp(x) ** 2 * (3 - 2 * clamp(x))

function measure(points, frame, label) {
  if (points?.length !== 21 || !points.every(finite)) return null
  const { cx, chin, width, aspect } = frame
  const unit = aspect / width
  const x = (i) => (cx - points[i].x) * unit
  const y = (i) => (points[i].y - chin) / width
  const z = (i) => (points[i].z ?? 0) * unit
  const distance = (a, b) => Math.hypot(x(a) - x(b), y(a) - y(b))
  const size = (distance(0, 5) + distance(0, 9) + distance(0, 17) + distance(5, 17)) / 4
  const tipX = x(8),
    tipY = y(8)
  // An upright palm raised toward the lens is a wave, even when the
  // camera is wide enough to see it in front of the shirt.
  if (y(0) - tipY > 0.38 && Math.abs(x(0) - tipX) < 0.52 * (y(0) - tipY)) return null
  // The index can extend past the sternum when tapping with a flat hand.
  // Accept the knuckles in the target too, but never a hand at the mouth.
  const palmX = (x(5) + x(9) + x(13)) / 3,
    palmY = (y(5) + y(9) + y(13)) / 3
  if (
    !(
      size > 0.18 &&
      size < 1.22 &&
      tipY > 0.025 &&
      tipY < 1.68 &&
      palmY > 0.16 &&
      palmY < 1.92 &&
      y(0) > 0.12 &&
      Math.abs(palmX) < 1.13 &&
      (Math.abs(tipX) < 0.64 || Math.abs(palmX) < 0.53) &&
      points[8].y < 1.025
    )
  )
    return null

  // Handedness labels assume a mirrored feed. The wrist is usually a
  // stronger cue, even if the end of the index crosses the centre line.
  const forearm = x(0) - 0.34 * tipX
  const side =
    Math.abs(forearm) > 0.13
      ? forearm < 0
        ? 'left'
        : 'right'
      : label?.categoryName === 'Right'
        ? 'left'
        : 'right'
  const sign = side === 'right' ? 1 : -1
  // A tilted palm or a fist can also be in front of the pendant. Check
  // which way the palm faces from the wrist and the row of knuckles.
  // A hand seen edge-on is ambiguous, so keep it eligible for a knock.
  const normal = (x(0) - x(9)) * (y(17) - y(5)) + (y(0) - y(9)) * (x(5) - x(17))
  if (sign * normal < -0.45 * distance(0, 9) * distance(5, 17)) return null
  const down = 0.8 * tipY + 0.2 * palmY
  const inward = -sign * (0.45 * tipX + 0.4 * palmX + 0.15 * x(0))
  // z is wrist-relative, not a distance to the person's chest. A curling
  // finger changes its depth relative to the knuckle, a flat hand moving
  // away from the lens changes its apparent size.
  const flex = (z(8) - z(5)) * 0.78 + (z(12) - z(9)) * 0.22
  if (!Number.isFinite(flex)) return null
  const range = Math.log(size)
  const projected = Math.log(size * width)
  const score = Math.abs(tipX) + 0.65 * Math.abs(tipY - 0.62)
  return {
    side,
    tipX,
    tipY,
    down,
    inward,
    flex,
    range,
    projected,
    score,
    rawX: points[8].x * aspect,
    rawY: points[8].y,
    width,
    lift: clamp(1.07 - 0.88 * Math.max(0, score - 0.58), 0.29, 1),
  }
}

export function readChest(result, face, aspect, prefer) {
  if (!finite(face?.[152]) || !finite(face[234]) || !finite(face[454]) || !(aspect > 0)) return {}
  const a = face[234],
    b = face[454]
  const width = aspect * Math.hypot(b.x - a.x, (b.z ?? 0) - (a.z ?? 0))
  if (!(width > 0.045 && width < 1.5)) return {}
  const frame = { cx: (a.x + b.x) / 2, chin: face[152].y, width, aspect }
  let best
  for (const [i, points] of (result?.landmarks ?? []).entries()) {
    const hand = measure(points, frame, result.handedness?.[i]?.[0])
    if (!hand) continue
    if (hand.side === prefer) hand.score -= 0.65
    if (!best || hand.score < best.score) best = hand
  }
  return { hand: best, cropped: (1 - frame.chin) / width < 0.78 }
}

// Thresholds in face widths (down and bend) and log palm size (push).
// Hand-landmark depth is noisier than the image plane. Calibrate the
// three separately so a shaky depth estimate cannot mask a small tap.
const defaults = [0.047, 0.124, 0.048]
const minimum = [0.024, 0.064, 0.024]
const maximum = [0.077, 0.165, 0.075]
function validLevels(values) {
  return (
    Array.isArray(values) &&
    values.length === 3 &&
    values.every((n, i) => Number.isFinite(n) && n >= minimum[i] && n <= maximum[i])
  )
}

function restingLevels(frames) {
  // The palm can still be arriving when the arm first appears. Wait for
  // a short, steady interval, then use its movement as the noise floor.
  const range = (key, trim = 0) => {
    const samples = frames.map((h) => h[key]).sort((a, b) => a - b)
    return samples.at(-1 - trim) - samples[trim]
  }
  const width = frames.at(-1).width
  const travel = (trim) => Math.hypot(range('rawY', trim), range('rawX', trim)) / width
  if (travel(0) > 0.078 || range('inward') > 0.15 || range('down') > 0.13) return null
  // Discard the end of the approach and isolated spikes before measuring
  // tremor. Don't teach the detector that bringing the hand up is noise.
  const trim = Math.floor(frames.length * 0.15)
  const noise = [
    travel(trim),
    range('flex', trim),
    Math.min(range('range', trim), range('projected', trim)),
  ]
  return noise.map((v, i) => clamp(v * 1.35, minimum[i], maximum[i]))
}

// Look for the change of direction of a short stroke. Each peak consumes
// its history. A hand at rest never starts a second strike on a timer.
function stroke(history, now, levels, lastPeak) {
  let strongest = 0,
    best = 0,
    peak = null
  const [pressDown, bendFinger, pressIn] = levels
  for (let i = 0; i < history.length - 1; i++) {
    const a = history[i]
    if (now.t - a.t > 0.42) continue
    for (let j = i + 1; j < history.length; j++) {
      const b = history[j]
      // A rebound just after a hit can remain in the window when the
      // hand stops. Compare peak times, not the time it took to confirm.
      if (b.t - lastPeak < 0.205) continue
      const duration = b.t - a.t
      if (duration < 0.047 || duration > 0.295 || now.t - b.t > 0.195) continue
      const vertical = b.down - a.down
      const inward = b.inward - a.inward
      const motion = Math.hypot(b.rawX - a.rawX, b.rawY - a.rawY) / a.width
      const back = b.down - now.down,
        out = b.inward - now.inward
      const flex = b.flex - a.flex
      // Leaning the head forward with a still hand only changes the
      // face-relative size, not the size projected on the image.
      const shrink = Math.min(a.range - b.range, a.projected - b.projected)
      if (Math.abs(vertical) > 0.34 || Math.abs(inward) > 0.45 || motion > 0.49) continue
      const down = Math.min(vertical + 0.6 * clamp(inward, -0.12, 0.23), motion * 1.45)
      const pointing = vertical > 0.009 && down >= pressDown
      // The depth estimate often settles as the hand pulls OUT of the
      // previous contact. Don't interpret that settling as a new push.
      const retracting = vertical < -0.045 || inward < -0.055
      const curling = !retracting && motion < 0.24 && Math.abs(vertical) < 0.2
      const pressing = !retracting && motion < 0.17 && Math.abs(inward) < 0.15
      const stopped =
        pointing &&
        inward > 0.075 &&
        vertical > 0.034 &&
        duration < 0.23 &&
        now.t - b.t > 0.028 &&
        Math.abs(back) < 0.012 &&
        Math.abs(out) < 0.021
      if (j === history.length - 1) {
        strongest = Math.max(
          strongest,
          motion > 0.018 && vertical > 0 ? down / pressDown : 0,
          curling ? flex / bendFinger : 0,
          pressing ? shrink / pressIn : 0,
        )
        continue
      }
      // A small stroke still needs a reversal, even when the player
      // chooses the most sensitive setting. Ignore a single depth spike.
      const reversal =
        back + 0.55 * out > Math.min(0.016, pressDown * 0.36) && (back > 0.006 || out > 0.021)
      const depthSupport =
        (j > i + 1 && history[j - 1].flex - a.flex > flex * 0.28) || now.flex - a.flex > flex * 0.28
      const amplitudes = [
        pointing && (stopped || reversal) ? down : 0,
        curling &&
        b.flex - now.flex > Math.min(0.05, Math.max(0.036, flex * 0.5)) &&
        (depthSupport || flex >= 0.165)
          ? flex
          : 0,
        pressing && Math.min(now.range - b.range, now.projected - b.projected) > pressIn * 0.41
          ? shrink
          : 0,
      ]
      const strength = Math.max(
        amplitudes[0] / pressDown,
        amplitudes[1] / bendFinger,
        amplitudes[2] / pressIn,
      )
      if (strength >= 1 && strength > best) {
        best = strength
        peak = { t: b.t, amplitudes }
      }
    }
  }
  return { peak, aim: smooth((strongest - 0.32) / 0.8) * 0.66 }
}

export function createChestGesture(onImpact, { saved, onCalibrated } = {}) {
  let levels = validLevels(saved) ? saved : defaults
  let calibration, completeUntil
  let history, side, count, lastSeen, lastDelivery, lastSample, lastPeak, refused, target, cropped
  let lift, strike, x, y, impact, rendered
  function reset() {
    history = []
    side = null
    count = 0
    lastSeen = lastDelivery = lastSample = lastPeak = impact = rendered = -Infinity
    refused = cropped = false
    lift = strike = x = y = 0
    target = null
    calibration = null
    completeUntil = -Infinity
  }
  reset()
  function calibrate() {
    reset()
    calibration = { still: [], first: null, noise: null }
  }

  // Capture time determines rhythm. Delivery time determines when to fade
  // out the hand, so a slower camera does not make the sleeve flicker.
  function sample(result, face, aspect, time, received = time) {
    if (!(time > lastSample)) return
    const gap = time - lastSample
    lastSample = time
    const reading = readChest(result, face, aspect, side)
    cropped = reading.cropped
    const hand = reading.hand
    if (!hand) {
      if (time - lastSeen > 0.145) history = []
      return
    }
    if (time - lastSeen > 0.22 || hand.side !== side) {
      if (side && time - lastSeen < 0.18) return
      history = []
      if (time - lastSeen > 0.76 || hand.side !== side) {
        count = 0
        refused = false
        if (calibration) calibration = { still: [], first: null, noise: null }
        completeUntil = -Infinity
      }
      side = hand.side
    }
    lastSeen = time
    lastDelivery = received
    const prev = history.at(-1)
    const alpha = 1 - Math.exp(-gap * 39)
    if (prev) {
      for (const k of ['down', 'inward', 'flex', 'range', 'projected', 'rawX', 'rawY'])
        hand[k] = blend(prev[k], hand[k], alpha)
    }
    hand.t = time
    history.push(hand)
    while (history.length > 16 || history[0].t < time - 0.43) history.shift()
    if (calibration && !calibration.noise) {
      const { still } = calibration
      if (gap > 0.2) still.length = 0
      still.push(hand)
      while (time - still[0].t > 0.63) still.shift()
      if (still.length >= 5 && time - still[0].t >= 0.44) {
        calibration.noise = restingLevels(still)
        if (calibration.noise) history = [hand]
      }
    }
    const measuring = calibration && !calibration.noise
    const { peak, aim } = measuring
      ? { aim: 0 }
      : stroke(history, hand, calibration?.noise ?? levels, lastPeak)
    target = {
      lift: hand.lift,
      x: clamp(hand.tipX * 125, -70, 70),
      y: clamp((0.57 - hand.tipY) * 125, -70, 70),
      aim,
    }
    if (peak) {
      lastPeak = peak.t
      history = [hand]
      if (count < 2) {
        if (calibration) {
          if (!calibration.first) {
            calibration.first = peak.amplitudes
            // Once we have seen a real tap, only keep the extra sensitivity
            // on channels that carried that gesture. Others still work at
            // their regular threshold if the second tap changes direction.
            calibration.noise = calibration.noise.map((n, i) =>
              peak.amplitudes[i] >= n ? n : Math.max(n, defaults[i]),
            )
          } else {
            // Keep a margin below the softer of the two real taps. For
            // unused cues keep the normal setting or the measured floor.
            levels = peak.amplitudes.map((n, i) => {
              const soft = Math.min(n, calibration.first[i])
              return Math.max(calibration.noise[i], soft ? Math.min(defaults[i], soft * 0.68) : defaults[i])
            })
            calibration = null
            completeUntil = received + 3
            onCalibrated?.(levels)
          }
        }
        count++
        // Audio, pendant and index all start on the same rendered frame.
        impact = null
      } else refused = true
    }
  }
  function render(time) {
    const dt = clamp(time - rendered, 0, 0.08)
    rendered = time
    const lost = time - lastDelivery
    const visible = !!target && lost < 0.21
    if (impact === null) {
      impact = visible ? time : -Infinity
      if (visible) onImpact(count)
    }
    const age = time - impact
    const contact = 1 - smooth((age - 0.057) / 0.14)
    const reach = visible ? target.lift : 0
    lift = blend(lift, reach, 1 - Math.exp(-dt * (visible ? 23 : 14)))
    strike = blend(strike, visible && count < 2 ? target.aim : 0, 1 - Math.exp(-dt * 29))
    if (visible) {
      x = blend(x, target.x, 1 - Math.exp(-dt * 19))
      y = blend(y, target.y, 1 - Math.exp(-dt * 19))
    }
    if (lost > 0.76) {
      side = null
      count = 0
      refused = false
    }
    const hand =
      lift > 0.012 || contact > 0
        ? {
            side,
            lift: Math.max(lift, contact),
            strike: Math.max(strike, contact),
            beat: count || 1,
            offsetX: x,
            offsetY: y,
          }
        : null
    const tuning = calibration ? (calibration.noise ? 'tap' : 'rest') : time < completeUntil ? 'done' : null
    return { hand, age, count, refused, cropped, visible, tuning }
  }
  return { sample, render, reset, calibrate }
}
