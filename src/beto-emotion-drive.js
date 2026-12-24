// The offline solve and WebGL use exactly the same continuous controls.
// They represent muscle actions; there is no camera emotion classifier.
export const fitGrid = { x: 224, y: 376, width: 200, height: 224, step: 4, sigma: 0.67 }
export const fieldAngles = [-48, 0, 48]
export const fieldNames = ['knit', 'droop', 'grin', 'lift', 'speech']
const unit = (x) => Math.max(0, Math.min(1, Number.isFinite(x) ? x : 0))
const dead = (x, min = 0.06) => unit((x - min) / (1 - min))
export function muscleDrive(p, yaw = 0, out = new Float32Array(5)) {
  // Give the visible side priority gradually through a three-quarter turn.
  const l = 0.5 + 0.5 * Math.max(-1, Math.min(1, yaw / 44)),
    r = 1 - l
  const pair = (key, fallback = 0) => (p[key + 'Left'] ?? fallback) * l + (p[key + 'Right'] ?? fallback) * r
  const inner = dead(p.browInner)
  const brows = pair('brow', p.brow ?? 0)
  const frown = dead(pair('frown'))
  const grin = dead(pair('smile', p.smile ?? 0))
  const wide = dead(p.wide)
  out[0] = unit(Math.max(dead(-brows), 0.68 * dead(p.noseSneer)) * (1 - inner * 0.85) * (1 - 0.8 * grin))
  out[1] = unit(Math.max(frown, inner * (1 - dead(brows))) * (1 - grin) * (1 - 0.78 * wide))
  out[2] = grin
  out[3] = unit(Math.max(dead(brows), wide * 0.93) * (1 - 0.77 * out[1]))
  out[4] = dead((p.jaw ?? 0) * (1 - unit(p.mouthClose)), 0.028)
  return out
}
