import { listenToAssistant } from './coach-listening.js'

// Sample by time instead of advancing random state on each rendered frame.
// The same fixation is visible after a seek and at different refresh rates.
const { sin, floor, min, max, abs } = Math
const unit = (x) => min(1, max(0, x))
function ease(x) {
  const u = unit(x)
  return u * u * (3 - 2 * u)
}
function beat(t, start, rise, hold, release) {
  const age = t - start
  return ease(age / rise) * ease((rise + hold + release - age) / release)
}

function variation(index, channel) {
  let n = Math.imul(index + 1, 0x9e3779b1) + Math.imul(channel, 0x85ebca6b)
  n = Math.imul(n ^ (n >>> 16), 0x7feb352d)
  n = Math.imul(n ^ (n >>> 15), 0x846ca68b)
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296
}

function fixation(index, axis) {
  if (index < 0) return 0
  // Most targets are near the reflection. Occasionally look further to
  // one side, then reacquire the face in the mirror.
  const reach = variation(index, 0) ** 2
  const radius = axis === 1 ? 0.09 + 0.23 * reach : 0.055 + 0.12 * reach
  return radius * (2 * variation(index, axis) - 1)
}

// Each shift has a brief overshoot and a smaller correction. The eyes share
// targets and timing so they keep binocular alignment throughout the turn.
function look(t, axis) {
  const i = floor(t)
  const age = t - i - 0.13 - 0.51 * variation(i, 3)
  const arrival = ease(age / (0.049 + 0.029 * variation(i, 4)))
  const correction = ease((age - 0.139) / 0.052)
  const from = fixation(i - 1, axis)
  return from + (fixation(i, axis) - from) * (1.1 * arrival - 0.1 * correction)
}

function idleBlink(time) {
  if (time < 0) return 0
  const i = floor(time / 3.8)
  const t = time - 3.8 * i
  const start = 0.69 + 2.27 * variation(i, 5)
  const first = beat(t, start, 0.065, 0.044, 0.118 + 0.037 * variation(i, 6))
  const second = variation(i, 7) < 0.12 ? 0.83 * beat(t, start + 0.365, 0.057, 0.027, 0.121) : 0
  return first + second
}

export function coachMotion(p, time, sway, walk, tracked, rehearsing = false, listening) {
  if (!sway) return { ...p, pupil: 1 }
  const demo = rehearsing && !tracked
  const t = demo ? time % 12 : time
  const scale = sway * (demo ? ease(t / 0.28) * ease((12 - t) / 0.45) : 1)
  const pupil = 1 + scale * (0.035 * sin(t * 1.65) + 0.021 * sin(t * 2.67 + 0.7 * sin(t * 0.96)))
  // A camera owns every measured channel, even when the demo is open.
  if (tracked) return { ...p, pupil }
  if (listening) {
    const { elapsed, dialogue, aside } = listening
    const pose = listenToAssistant(p, elapsed, walk, dialogue, aside)
    if (elapsed > 9) {
      pose.blinkLeft = max(pose.blinkLeft, idleBlink(elapsed - 9))
      pose.blinkRight = max(pose.blinkRight, idleBlink(elapsed - 9.009))
    }
    return { ...pose, pupil }
  }

  // A small brow lift when listening, a gathered brow and lower lids when
  // concentrating. During the line, leave room for the scripted smile.
  const i = floor(t / 4.7)
  const age = t - 4.7 * i - 0.48 - 1.58 * variation(i, 8)
  const attend = demo
    ? beat(t, 0.33, 0.2, 0.38, 0.52) + beat(t, 5.17, 0.13, 0.26, 0.54) + beat(t, 8.16, 0.24, 0.29, 0.53)
    : beat(age, 0, 0.19, 0.08 + 0.33 * variation(i, 9), 0.51) * (0.34 + 0.66 * variation(i, 10))
  const focus = demo
    ? beat(t, 1.57, 0.28, 0.18, 0.52) + beat(t, 4.22, 0.37, 0.21, 0.39) + beat(t, 9.86, 0.47, 0.49, 0.73)
    : beat(age, 0.72 + 0.34 * variation(i, 11), 0.32, 0.23, 0.76) * (0.43 + 0.57 * variation(i, 12))
  // Exchange the leading side between beats, never halfway through one.
  const lead = demo ? t > 3 && t < 7 : variation(i, 13) < 0.5
  const side = lead ? -1 : 1
  const idle = 1 - (p.intent ?? 0)
  const strength = scale * (1 - walk) * idle
  const gaze = strength * (1 - (p.steer ?? 0)) * (demo ? 0.43 : 1) * (1 - ease(abs(p.gazeX) * 1.9))
  const pose = {
    ...p,
    pupil: pupil + 0.034 * attend * strength,
    gazeX: max(-1, min(1, p.gazeX + gaze * (look(t, 1) + 0.012 * sin(3.2 * t + sin(t * 2.3))))),
    gazeY: max(-1, min(1, p.gazeY + gaze * (look(t, 2) + 0.009 * sin(4.3 * t)))),
    browInner: unit(p.browInner + strength * 0.064 * focus),
  }
  // Between long stretches of quiet, redirect a listening gesture toward
  // the room, or let attention drift down. Do not replay the opening.
  if (!demo && gaze > 0 && t >= 10 && variation(i, 14) > 0.32) {
    const down = variation(i, 15) > 0.5
    const hold = 0.84 + 0.73 * variation(i, 16)
    const eyes = gaze * beat(age, -0.12, 0.088, hold, 0.094)
    const head = gaze * beat(age, 0.13, 0.51, hold - 0.44, 0.68)
    pose.gazeX += eyes * (side * (down ? 0.24 : 0.64) - pose.gazeX)
    pose.gazeY += eyes * ((down ? 0.68 : 0.02) - pose.gazeY)
    pose.yaw = (p.yaw ?? 0) + side * (down ? 0.05 : 0.139) * head
    pose.pitch = (p.pitch ?? 0) + (down ? 0.106 : -0.022) * head
    pose.roll = (p.roll ?? 0) + side * 0.032 * head
  }
  for (const suffix of ['Left', 'Right']) {
    const right = suffix === 'Right'
    const bias = right ? side : -side
    const lift = (0.146 + 0.063 * bias) * attend - (0.14 - 0.031 * bias) * focus
    const brow = p['brow' + suffix]
    pose['brow' + suffix] = brow + strength * lift * (1 - abs(brow))
    pose['squint' + suffix] = unit(p['squint' + suffix] + strength * (0.174 - 0.036 * bias) * focus)
    // Demo blinks already have asymmetric timing. Preserve those closures.
    if (!demo)
      pose['blink' + suffix] = max(p['blink' + suffix], sway * idle * idleBlink(t - (right ? 0.009 : 0)))
  }
  return pose
}
