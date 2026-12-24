// A silent beat before the team talk. Angles here describe targets in the
// mirror, not rotations relative to the nose. The eyes can stay on a mark
// while the chin catches up. All cues use scene time, including after pause.
export const silentDuration = 10
export const medalTaps = [5.89, 6.45]

function rise(t, a, b) {
  const x = Math.min(1, Math.max(0, (t - a) / (b - a)))
  return x * x * (3 - 2 * x)
}

// Small corrective steps are deliberate. Hold each landing long enough
// to read it, particularly the aborted look back up at the reflection.
const opening = [
  // start, travel time, horizontal and vertical fixation
  [0.28, 0.055, 0.074, 0.024],
  [0.76, 0.092, -0.99, -0.085],
  [0.94, 0.048, -0.91, -0.053],
  [1.68, 0.065, -0.86, 0.086],
  [2.14, 0.081, -0.19, 0.12],
  [2.49, 0.072, -0.83, -0.02],
  [2.99, 0.092, 0.036, 0.012],
]
const reflection = [
  [7.07, 0.092, -0.054, 0.086],
  [7.29, 0.052, -0.027, 0.021],
  [8.43, 0.052, 0.048, 0.009],
  [9.66, 0.06, 0, 0],
]
const marks = [
  ...opening,
  [3.78, 0.093, 0.51, 0.72],
  [4.37, 0.062, 0.65, 0.8],
  [5.01, 0.079, 0.19, 0.39],
  [5.38, 0.082, 0.36, 0.96],
  [6.12, 0.067, 0.12, 0.89],
  ...reflection,
]
// Funes keeps watching the source of the shout as he shakes his head.
// His next fixation is low and centred on the medal in the mirror.
const funesMarks = [
  ...opening,
  [3.74, 0.076, 0.53, -0.12],
  [3.94, 0.047, 0.46, -0.084],
  [4.68, 0.082, 0.08, 0.023],
  [5.14, 0.098, -0.04, 0.99],
  [5.45, 0.054, 0.014, 0.93],
  ...reflection,
]

function fixation(t, targets) {
  let x = 0,
    y = 0
  for (const [start, travel, u, v] of targets) {
    if (t < start) break
    const f = rise(t, start, start + travel)
    x += f * (u - x)
    y += f * (v - y)
  }
  return { gazeX: x, gazeY: y }
}

function blink(t, ascenso) {
  // No blink over the first glance, the double take or the return to eye
  // contact. A slower closure punctuates the pause before the decision.
  const close = (a, b, c, d) => rise(t, a, b) * (1 - rise(t, c, d))
  const pause = ascenso ? close(6.52, 6.61, 6.71, 6.93) : close(6.43, 6.525, 6.66, 6.89)
  return close(3.42, 3.489, 3.53, 3.675) + pause + close(9.3, 9.37, 9.41, 9.54)
}

function funes(pose, beat) {
  // The jaw locks slightly off centre. He holds the air in his cheeks
  // for an instant, then lets it out through his nose with his lips shut.
  const bristle = beat(3.62, 3.81, 3.88, 4.1)
  const scowl = beat(3.79, 4.08, 4.49, 5.31)
  const clench = beat(3.7, 3.99, 4.28, 4.73)
  const snort = beat(4.14, 4.39, 4.45, 4.68)
  const release = beat(4.39, 4.6, 4.67, 5.04)
  const no =
    0.16 * beat(3.87, 4.09, 4.12, 4.4) -
    0.132 * beat(4.12, 4.4, 4.41, 4.69) +
    0.081 * beat(4.41, 4.69, 4.73, 5.13)

  // Lead the pitch filter in followPose so the chin lands on the two
  // taps. The second is firmer, followed by a slow blink and a breath.
  const tap = (impact, lead) => {
    const peak = impact - lead
    return beat(peak - 0.164, peak, peak, peak + 0.25)
  }
  const count = 0.81 * tap(medalTaps[0], 0.068) + tap(medalTaps[1], 0.065)
  const confidence = beat(7.95, 8.38, 8.71, 9.43)
  return {
    ...pose,
    yaw: pose.yaw + no,
    pitch: pose.pitch - 0.038 * bristle + 0.055 * clench + 0.057 * release + 0.102 * count,
    roll: pose.roll - 0.036 * scowl + 0.18 * no + 0.042 * confidence,
    y: pose.y + 0.023 * count,
    approach: pose.approach + 0.13 * scowl - 0.067 * release,
    wide: pose.wide + 0.26 * bristle,
    browLeft: pose.browLeft - 0.85 * scowl - 0.28 * count + 0.42 * confidence,
    browRight: pose.browRight - 0.69 * scowl - 0.21 * count,
    squintLeft: pose.squintLeft + 0.39 * scowl + 0.19 * release,
    squintRight: pose.squintRight + 0.31 * scowl + 0.13 * release,
    noseSneer: 0.37 * scowl + 0.21 * release,
    cheekPuff: 0.36 * snort,
    jawX: -0.17 * clench,
    press: pose.press + 0.83 * clench + 0.48 * release + 0.25 * count,
    frownLeft: pose.frownLeft + 0.37 * scowl,
    frownRight: pose.frownRight + 0.19 * scowl,
    mouthX: pose.mouthX - 0.11 * clench + 0.095 * confidence,
  }
}

export function silentMirror(time, ascenso = false) {
  const t = time % silentDuration
  const beat = (a, b, c, d) => rise(t, a, b) * (1 - rise(t, c, d))

  // Something at the door. The second look is almost entirely in the eyes.
  const alert = beat(0.8, 1.04, 1.21, 1.83)
  const turn = beat(0.99, 1.61, 2.08, 3.58)
  const check = beat(2.51, 2.74, 2.88, 3.35)
  const listen = beat(1.36, 1.96, 2.23, 3.25)
  // On the second glance, one brow hangs back while the opposite eye
  // narrows. The half-smile arrives after the eyes, then disappears.
  const disbelief = ascenso ? beat(1.82, 2.19, 2.67, 3.31) : 0
  const smirk = ascenso ? beat(2.24, 2.73, 2.86, 3.43) : 0

  // Break eye contact, start to come back, then think better of it.
  const doubt = ascenso ? 0 : beat(3.13, 3.96, 4.78, 5.78)
  const away = ascenso ? 0 : beat(3.98, 4.68, 5.02, 6.79)
  const hesitate = ascenso ? 0 : beat(5.04, 5.27, 5.36, 5.71)
  const inward = ascenso ? beat(5.29, 5.71, 7.47, 8.37) : beat(5.45, 6.19, 7.47, 8.37)
  const tighten = ascenso
    ? 0.55 * beat(5.24, 5.56, 6.39, 6.88)
    : beat(3.38, 4.24, 4.96, 5.38) + beat(5.44, 5.83, 6.22, 6.93)

  // Find the reflection under lowered brows. Let the tension leave the
  // mouth before the cheeks lift, and finish with one small, decisive nod.
  const resolve = beat(6.83, 7.51, 8.34, 9.45)
  const soften = beat(7.91, 8.61, 8.83, 9.93)
  const nod = ascenso ? 0 : beat(8.66, 8.93, 8.967, 9.32)
  const breath = ascenso ? beat(6.53, 7.23, 7.37, 8.68) : beat(5.99, 6.98, 7.26, 8.68)
  const pose = {
    intent: 1,
    ...fixation(t, ascenso ? funesMarks : marks),
    yaw: -0.338 * turn - 0.057 * check + 0.162 * away + 0.042 * inward,
    pitch:
      -0.048 * alert +
      0.046 * listen +
      0.139 * away -
      0.055 * hesitate +
      0.181 * inward -
      0.041 * resolve +
      0.104 * nod,
    roll: 0.063 * listen - 0.066 * doubt - 0.031 * inward + 0.021 * soften + 0.067 * disbelief,
    x: -0.11 * turn + 0.063 * away,
    y: 0.059 * inward - 0.067 * breath,
    approach: 0.12 * listen - 0.07 * away + 0.21 * resolve,
    blinkLeft: blink(t, ascenso),
    blinkRight: blink(t - 0.009, ascenso),
    wide: 0.38 * alert + 0.15 * check + 0.12 * hesitate,
    browInner: 0.14 * alert + 0.57 * doubt + 0.33 * hesitate + 0.21 * inward,
    browLeft:
      0.46 * alert +
      0.38 * listen -
      0.23 * check -
      0.46 * doubt -
      0.19 * inward -
      0.31 * resolve +
      0.12 * soften +
      0.43 * disbelief,
    browRight:
      0.28 * alert -
      0.27 * listen +
      0.15 * check +
      0.41 * doubt +
      0.26 * hesitate -
      0.34 * inward -
      0.25 * resolve -
      0.26 * disbelief,
    squintLeft: 0.23 * listen + 0.19 * doubt + 0.16 * inward + 0.22 * resolve + 0.17 * soften,
    squintRight:
      0.34 * listen +
      0.19 * check +
      0.09 * doubt +
      0.22 * inward +
      0.17 * resolve +
      0.23 * soften +
      0.26 * disbelief,
    press: 0.21 * check + 0.61 * tighten + 0.19 * resolve,
    rollLower: 0.18 * tighten,
    frownLeft: 0.38 * doubt + 0.14 * inward,
    frownRight: 0.18 * doubt + 0.26 * inward,
    mouthX: -0.14 * doubt + 0.064 * tighten + 0.044 * soften + 0.19 * smirk,
    smileRight: (ascenso ? 0.56 : 0.43) * soften + 0.38 * smirk,
    smileLeft: 0.23 * beat(8.11, 8.77, 8.96, 9.77),
  }
  return ascenso ? funes(pose, beat) : pose
}
