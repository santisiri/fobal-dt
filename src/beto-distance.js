// Normalized MediaPipe x and z use frame widths, y uses frame heights.
// Average rigid transverse spans. A nod, a tilted head or a moving jaw
// should not look like a step towards the glass.
export function faceSpan(points, aspect) {
  function width(i, j) {
    const a = points[i],
      b = points[j]
    return Math.hypot(a.x - b.x, (a.y - b.y) / aspect, a.z - b.z)
  }
  return (width(234, 454) + width(127, 356) + width(162, 389) + width(33, 263)) / 4
}

// Keep the signed [-1, 1] channel used by gaze and Lens Studio. Render
// the relative apparent size, with a quiet zone for landmark noise and
// a soft stop before Beto reaches the glass or the wall behind him.
const gain = 2.2
export function faceApproach(face, center, webcam) {
  if (!(center.span > 0 && face.span > 0)) return 0
  let delta = face.span / center.span - 1
  if (webcam) {
    // On a turn the far temple is inferred. Allow more uncertainty there,
    // holding the last distance (even in a close-up) until motion exceeds
    // the band. Replacing the calibration also clears this history.
    const turn = Math.min(1, Math.abs(face.yaw) / 0.85)
    const band = (0.004 + 0.056 * turn ** 2) * (1 + delta)
    delta = Math.max(delta - band, Math.min(delta + band, center.lastOffset ?? 0))
    center.lastOffset = delta
  }
  return Math.max(-1, Math.min(1, delta * gain))
}

export function mirrorScale(approach = 0) {
  const delta = Math.max(0, Math.abs(approach) / gain - 0.02)
  const range = approach > 0 ? 0.42 : 0.21
  return 1 + Math.sign(approach) * range * Math.tanh(delta / range)
}
