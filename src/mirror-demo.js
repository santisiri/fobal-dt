// Silent rehearsal for ?espejo=demo. A pose is a function of scene time, so
// seeking, pausing and slow frames all produce the same 12-second performance.
const closed = { jaw: 0, press: 0.52, mouthClose: 0.77, rollLower: 0.1 }
const round = { jaw: 0.33, funnel: 0.45, pucker: 0.18, lowerLip: 0.15 }
const narrow = { jaw: 0.16, funnel: 0.28, pucker: 0.46 }
const hiss = { jaw: 0.082, stretch: 0.23, upperLip: 0.18, lowerLip: 0.12 }
const ch = { jaw: 0.11, upperLip: 0.14, funnel: 0.21, pucker: 0.15 }
const openE = { jaw: 0.29, stretch: 0.32, upperLip: 0.23, lowerLip: 0.18 }

// The jaw and lips have separate arcs. Keep lip contact through the /b/,
// /m/ and /p/ closures, shaping the next vowel before the jaw fully opens.
const phrase = [
  [0, {}],
  [1.46, {}],
  [1.93, { jaw: 0.095, lowerLip: 0.065 }],
  // «Vamos»
  [2.06, closed],
  [2.14, closed],
  [2.32, { jaw: 0.58, lowerLip: 0.25, upperLip: 0.17, stretch: 0.1 }],
  [2.46, closed],
  [2.53, { ...closed, pucker: 0.09 }],
  [2.69, round],
  [2.86, hiss],
  // «Muchachos»
  [3.02, closed],
  [3.1, { ...closed, pucker: 0.15 }],
  [3.23, narrow],
  [3.34, ch],
  [3.53, { jaw: 0.62, lowerLip: 0.28, upperLip: 0.13, stretch: 0.15 }],
  [3.71, ch],
  [3.84, { ...round, jaw: 0.27 }],
  [3.99, hiss],
  [4.2, {}],
  [4.57, { press: 0.24, rollLower: 0.13 }],
  [5.14, {}],
  // «Hoy se»
  [5.39, { jaw: 0.11, pucker: 0.15 }],
  [5.62, { ...round, jaw: 0.41, funnel: 0.55 }],
  [5.83, { jaw: 0.16, stretch: 0.4, upperLip: 0.12 }],
  [5.95, hiss],
  [6.1, { ...openE, jaw: 0.23 }],
  // «Puede»
  [6.22, { ...closed, press: 0.67 }],
  [6.31, { ...closed, pucker: 0.13 }],
  [6.41, narrow],
  [6.63, { ...openE, jaw: 0.4 }],
  [6.8, { jaw: 0.13, upperLip: 0.12, rollLower: 0.05 }],
  [6.97, openE],
  [7.23, {}],
  [12, {}],
]

function ease(x) {
  const u = Math.max(0, Math.min(1, x))
  return u * u * (3 - 2 * u)
}

function articulate(t) {
  const next = phrase.findIndex(([at]) => at > t)
  const [start, a] = phrase[next - 1]
  const [end, b] = phrase[next]
  const mix = ease((t - start) / (end - start))
  const pose = {
    jaw: 0,
    funnel: 0,
    pucker: 0,
    upperLip: 0,
    lowerLip: 0,
    stretch: 0,
    press: 0,
    rollLower: 0,
    mouthClose: 0,
  }
  for (const key in a) pose[key] = (1 - mix) * a[key]
  for (const key in b) pose[key] = (pose[key] ?? 0) + mix * b[key]
  return pose
}

// The upper lids close quickly, hold briefly and reopen more slowly.
function blink(t) {
  for (const start of [0.57, 4.36, 7.49, 10.18]) {
    const s = t - start
    if (s >= 0 && s < 0.23) return ease(s / 0.065) * ease((0.23 - s) / 0.12)
  }
  return 0
}

export function mirrorDemo(time, closeUp = false) {
  const t = time % 12
  const beat = (a, b, c, d) => ease((t - a) / (b - a)) * ease((d - t) / (d - c))
  // Look towards the door, find the reflection again, rehearse the first
  // line and glance down before the second. The eyes lead each head turn.
  const door = closeUp ? beat(0.45, 1.14, 1.44, 2.21) : beat(0.48, 1.13, 1.24, 1.96)
  const gather = beat(1.41, 2.17, 2.39, 3.01)
  const call = beat(3.13, 3.49, 3.55, 4.23)
  const doubt = beat(4.18, 4.74, 4.95, 5.49)
  const today = beat(5.07, 5.51, 5.69, 6.32)
  const stress = beat(6.23, 6.6, 6.71, 7.38)
  // The corners draw back a little on the stressed syllables. Hold the
  // breath behind closed lips for the /p/, then release it into the vowel.
  const rally = beat(3.16, 3.56, 3.62, 4.17)
  const resolve = beat(5.59, 6.01, 6.08, 6.31) + beat(6.39, 6.65, 6.76, 7.44)
  const pressure = beat(6.16, 6.25, 6.29, 6.42)

  // A brief, private grin after the line. The right corner leads. The
  // cheeks lift into the lower lids a little later, and stay raised as
  // the lips meet again and the coach turns towards the squad.
  const right = beat(6.83, 7.76, 8.15, 10.35)
  const left = beat(7.02, 7.92, 8.22, 9.89)
  const cheeks = beat(7.21, 8.02, 8.37, 9.99)
  const grin = beat(7.29, 7.92, 8.13, 8.87)
  const turn = closeUp ? beat(8.32, 9.19, 9.68, 10.76) : beat(8.32, 9.12, 9.44, 10.76)
  const glance = closeUp ? beat(0.29, 0.39, 1.31, 1.46) : beat(0.29, 0.39, 1.09, 1.21)
  const squad = closeUp ? beat(8.12, 8.23, 9.49, 9.64) : beat(8.12, 8.23, 9.26, 9.4)
  const aside = beat(4.08, 4.17, 4.79, 4.88)
  // A small challenge in the mirror before the smile reaches the cheek.
  const arch = beat(7.09, 7.38, 7.61, 8.17)
  const nod = beat(10.38, 10.79, 10.85, 11.41)
  const lips = articulate(t)
  return {
    ...lips,
    jaw: lips.jaw + 0.135 * grin,
    upperLip: lips.upperLip + 0.27 * grin,
    lowerLip: lips.lowerLip + 0.06 * grin,
    yaw: (closeUp ? -0.73 : -0.41) * door + 0.06 * call - 0.09 * doubt + (closeUp ? 0.76 : 0.46) * turn,
    pitch:
      0.052 * door -
      0.049 * gather +
      0.045 * call +
      0.136 * doubt -
      0.07 * today +
      0.072 * stress -
      0.05 * turn +
      0.29 * nod,
    roll: 0.051 * door - 0.04 * call + 0.045 * doubt - 0.05 * right + 0.027 * turn,
    x: -0.15 * door + 0.16 * turn,
    approach: 0.17 * beat(1.32, 2.33, 4.13, 4.97) + 0.26 * beat(5.05, 6.56, 8.02, 9.01),
    gazeX:
      -(closeUp ? 0.88 : 0.69) * glance +
      0.08 * beat(2.68, 2.74, 3.29, 3.36) -
      0.28 * aside +
      (closeUp ? 0.91 : 0.72) * squad,
    gazeY: 0.75 * beat(4.1, 4.19, 5, 5.12) - 0.07 * squad + 0.93 * beat(10.35, 10.72, 10.86, 11.36),
    blinkLeft: blink(t),
    blinkRight: blink(t - 0.009),
    browInner: 0.17 * gather + 0.3 * doubt + 0.11 * today,
    browLeft: 0.32 * door + 0.42 * gather + 0.21 * call - 0.24 * doubt + 0.45 * today + 0.16 * left,
    browRight:
      0.15 * gather + 0.33 * call + 0.14 * doubt + 0.24 * today - 0.19 * stress + 0.12 * turn + 0.72 * arch,
    wide: 0.14 * gather + 0.2 * today,
    squintLeft: 0.26 * doubt + 0.12 * rally + 0.44 * cheeks + 0.15 * nod,
    squintRight: 0.16 * door + 0.21 * stress + 0.5 * cheeks + 0.09 * nod,
    smileLeft: 0.14 * rally + 0.16 * resolve + 0.55 * left + 0.23 * grin,
    smileRight: 0.21 * rally + 0.22 * resolve + 0.66 * right + 0.21 * grin,
    cheekPuff: 0.12 * pressure,
    noseSneer: 0.08 * call + 0.1 * stress + 0.12 * grin,
    frownLeft: 0.29 * doubt,
    frownRight: 0.12 * doubt,
    jawX: -0.053 * call + 0.04 * stress,
    mouthX: -0.07 * doubt + 0.05 * right,
  }
}
