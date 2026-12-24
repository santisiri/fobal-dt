import { MathUtils } from 'three'
import { liveTarget } from './beto-vivo-control.js'

const { clamp, lerp, smoothstep } = MathUtils
const unit = (v) => (Number.isFinite(v) ? clamp(v, 0, 1) : 0)

// Even the smallest photographic O has a visible aperture. Transfer the
// rounding from the closed lip surface to that take as the seal releases.
function vowelWeight(pose) {
  const gap = unit(pose.jaw) * (1 - unit(pose.mouthClose))
  return smoothstep(gap, 0.02, 0.095)
}

export function sealedPucker(pose = {}) {
  const purse = smoothstep(unit(pose.pucker), 0.22, 0.88) * unit(pose.lipNarrow)
  return purse * (1 - vowelWeight(pose))
}

// In the photographic rig the first half of the smile lifts the
// corners with closed lips. Only the toothy takes above that point
// supply part of the opening measured by the tracker.
export function mouthDrive(pose = {}) {
  const v = liveTarget(pose)
  v.round *= vowelWeight(pose)
  if (v.smile > 0) {
    const speech = liveTarget({ jaw: pose.jaw, mouthClose: pose.mouthClose }).jaw
    // Delay the transition from the closed smile to exposed incisors
    // until there is room for them. Full exposure at a tracker gap ~0.25.
    v.smile = Math.min(v.smile, 0.5 + 0.5 * smoothstep(speech, 0.045, 0.37))
    // Preserve vowels on a partial smile. On a broad grin subtract the
    // aperture already present in the photograph only once.
    v.jaw = lerp(speech, v.jaw, smoothstep(v.smile, 0.52, 0.98))
  }
  // Reserve the shout for a deliberate wide opening.
  v.jaw *= 0.765 + 0.235 * smoothstep(v.jaw, 0.48, 1)
  return v
}
