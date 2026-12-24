import { mouthView } from './tracking.js'
import { liveTarget } from './beto-vivo-control.js'

const unit = (v) => Math.min(1, Math.max(0, v))
const mix = (a, b, t) => a + t * (b - a)
function ramp(a, b, x) {
  const t = unit((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}

// The video is unmirrored. Left in the portrait is the actor's left.
// Normalizing each aperture by its own 3D width avoids a wink on a turn.
export function eyeRatios(points, aspect) {
  if (!points?.[386] || !(aspect > 0) || !Number.isFinite(aspect)) return null
  function distance(i, j) {
    const a = points[i],
      b = points[j]
    if (!a || !b) return NaN
    return Math.hypot(a.x - b.x, (a.y - b.y) / aspect, a.z - b.z)
  }
  const eyes = [distance(386, 374) / distance(362, 263), distance(159, 145) / distance(33, 133)]
  return eyes.every((x) => x >= 0 && x < 1) ? eyes : null
}

function refineLids(p, face, eyes, open, left, right, calibrated) {
  const turn = ramp(0.2, 0.46, Math.abs(face.yaw))
  const near = face.yaw >= 0 ? 0 : 1
  const far = 1 - near
  const lids = [p[left], p[right]]
  const gap = eyes.map((x, i) => x / open[i])
  const smile = unit(Math.max(face.smileLeft ?? 0, face.smileRight ?? 0))
  for (let i = 0; i < 2; i++) {
    // A smile can lift the lower lid even though the pupil remains visible.
    // Preserve clear one-sided closures on both the near and the far side.
    const closed = 1 - ramp(0.42 - 0.09 * smile, 0.76 - 0.13 * smile, gap[i])
    const credible = ramp(0.27, 0.58, lids[i])
    const evidence = Math.max(1 - ramp(0.21, 0.37, gap[i]), closed * credible)
    lids[i] = mix(lids[i], evidence, 0.18 + 0.79 * turn)
    // Reject isolated blink scores when the measured eye remains open.
    // Looking down at the screen with a raised chin needs a wider guard.
    // Test each aperture independently so even a one-frame wink survives.
    if (calibrated) {
      const lift = ramp(0.14, 0.34, -face.pitch)
      const ceiling = 1 - ramp(mix(0.62, 0.38, lift), 0.95, gap[i])
      lids[i] -= (1 - turn) * Math.max(0, lids[i] - ceiling)
    }
  }
  const together = 1 - ramp(0.64, 0.96, gap[far])
  const sync = lids[near] > lids[far] ? together : ramp(0.24, 0.52, gap[far])
  lids[far] = mix(lids[far], lids[near], turn * sync)
  ;[p[left], p[right]] = lids
}

function refineScene(p, face, points, aspect) {
  const view = Number.isFinite(p.lipGap) ? p : mouthView(points, aspect)
  // GLR runs asynchronously. A measured seal takes precedence over a
  // delayed, still open vowel, even with zero jaw rotation at rest.
  if (view && Number.isFinite(face.jaw) && p.jaw > face.jaw) {
    p.jaw = mix(face.jaw, p.jaw, ramp(0.0045, 0.018, view.lipGap))
  }
  const heading = view?.mouthHeading ?? Math.sin(p.yaw ?? 0)
  const hidden = ramp(0.43, 0.88, Math.abs(heading))
  const near = heading >= 0 ? 'Left' : 'Right'
  const far = near === 'Left' ? 'Right' : 'Left'
  // Keep the independent wink solver. Only attenuate a far-side estimate
  // as the bridge and the cheek occlude it.
  for (const key of ['brow', 'squint', 'frown', 'smile']) {
    const a = key + near,
      b = key + far
    if (hidden && Number.isFinite(p[a]) && Number.isFinite(p[b])) p[b] = mix(p[b], p[a], hidden)
  }
  if (!Number.isFinite(p.smileLeft) || !Number.isFinite(p.smileRight)) return
  const gap = (p.jaw ?? 0) * (1 - (p.mouthClose ?? 0))
  const rounded = Math.max(p.pucker ?? 0, p.funnel ?? 0)
  let corrected = false
  for (const side of [near, far]) {
    const key = 'smile' + side
    if (!p[key]) continue
    const knit = Math.max(0, -(p['brow' + side] ?? 0))
    const strain = Math.max(p['frown' + side] ?? 0, knit * (0.62 + 0.38 * (p.noseSneer ?? 0)))
    const conflict = Math.max(ramp(0.11, 0.35, gap), ramp(0.17, 0.55, rounded), ramp(0.18, 0.6, strain))
    if (!conflict) continue
    const lift = view ? mix(view['corner' + side], view['corner' + near], side === far ? hidden : 0) : 0
    const up = view ? ramp(-0.017, 0.022, lift) : 0
    const cheek = (p['squint' + side] ?? 0) * (1 - (p['blink' + side] ?? 0))
    const grin = Math.max(up, ramp(0.21, 0.42, p.upperLip ?? 0), ramp(0.16, 0.43, cheek))
    // A vowel without usable facial landmarks is ambiguous. Keep the
    // detector's smile unless other measured actions contradict it.
    const trust = view ? 1 : ramp(0.16, 0.54, Math.max(rounded, strain))
    const reduction = 0.91 * trust * conflict * (1 - grin)
    p[key] *= 1 - reduction
    corrected ||= reduction > 0
  }
  if ((corrected || hidden) && Number.isFinite(p.smile)) p.smile = (p.smileLeft + p.smileRight) * 0.5
}

export function createAdaptiveTarget({ scene = false } = {}) {
  const [left, right] = scene ? ['blinkLeft', 'blinkRight'] : ['blinkL', 'blinkR']
  let last, previous, open, samples
  function reset() {
    last = previous = null
    open = [0.29, 0.29]
    samples = 0
  }
  reset()
  function update(face, points, aspect, now, glr) {
    if (last != null && (now - last > 400 || now <= last)) reset()
    const dt = (now - last) / 1000
    // Keep the complete set of calibrated channels for the articulated head.
    // Its renderer maps to the photographic controls only after followPose.
    const p = scene ? { ...face } : liveTarget(face)
    const eyes = eyeRatios(points, aspect)
    if (eyes) {
      if (
        Math.abs(face.yaw) < 0.18 &&
        Math.abs(face.pitch) < 0.16 &&
        Math.max(p[left], p[right], p.smile) < 0.15 &&
        eyes.every((x) => x > 0.14 && x < 0.5)
      ) {
        samples++
        open = open.map((v, i) => mix(v, eyes[i], 1 / Math.min(samples, 32)))
      }
      refineLids(p, face, eyes, open, left, right, scene && samples >= 3)
    }
    if (glr) glr.correct(p, face, now, scene)
    last = now
    if (scene) {
      refineScene(p, face, points, aspect)
      return p
    }
    // Local deadband damping, released on a real motion. Keep speech and
    // blinks on the fast path even while the slower GLR pass is running.
    if (previous) {
      for (const k of ['yaw', 'roll', 'pitch', 'x', 'y', 'approach']) {
        const diff = Math.abs(p[k] - previous[k]) * (k === 'x' || k === 'y' || k === 'approach' ? 46 : 1)
        const alpha = 1 - Math.exp(-dt * (8 + 95 * ramp(0.35, 2.4, diff)))
        p[k] = mix(previous[k], p[k], alpha)
      }
    }
    previous = p
    return p
  }
  return { update, reset }
}
