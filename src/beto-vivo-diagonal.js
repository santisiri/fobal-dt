// The corner views share the actor's yaw direction with the two profile
// takes. Positive pitch lowers the chin. Keep the same order offline and
// at runtime when indexing the mouth samples by aperture.
const expressions = ['reposo', 'sonrisa', 'dental', 'vocal', 'abierta', 'redonda']
const view = ([name, yaw, pitch]) => ({
  clip: name.toLowerCase(),
  yaw,
  pitch,
  keys: expressions.map((gesture) => gesture + name),
})
export const diagonalViews = [
  ['IzquierdaAlta', -30, -16],
  ['IzquierdaBaja', -30, 16],
  ['DerechaAlta', 30, -16],
  ['DerechaBaja', 30, 16],
].map(view)
// Keep the less oblique performances on the way into the turn. The new
// samples contribute only when both the turn and the bow are present.
export const lowProfiles = [
  ['GiroIzquierdo', -30, 16],
  ['GiroDerecho', 30, 16],
].map(view)

const clamp = (n, r) => Math.max(-r, Math.min(r, n))
const landmarks = [10, 168, 33, 263, 4, 61, 291, 13, 199, 152]

// Fit a captured face to the predicted profile. The actor can lean or
// drift in the video. Estimate that translation independently from the
// local motion of the lids, cheek and mouth.
export function fitDiagonal(face, guides, target, yaw) {
  const observed = guides.map((n) => face[n])
  const anchors = landmarks.map((n) => guides.indexOf(n))
  const offset = (j, d) => observed[j][d] - target[j][d]
  const shift = [0, 1].map((d) => {
    const values = anchors.map((j) => offset(j, d)).sort((a, b) => a - b)
    return (values[4] + values[5]) * 0.5
  })
  // Only bind the photographed facial surface. The hair and ear
  // contour of a level profile are not landmarks in a tilted take.
  const source = target.map(([x, y, z], j) =>
    j < observed.length ? [observed[j][0], observed[j][1], 435 - observed[j][2], 1] : [x, y, z, 0],
  )
  // Protect the far cheek. Its tracked features can lie on the
  // background when they pass behind the nose in a three-quarter view.
  const correction = source.map(([x, y], j) => {
    if (j >= guides.length) return [0, 0]
    const distance = yaw < 0 ? target[j][0] : 1248 - target[j][0]
    const visibility = Math.min(1, Math.max(0, (distance - 75) / 125))
    return [
      clamp(x - target[j][0] - shift[0], 28) * visibility,
      clamp(y - target[j][1] - shift[1], 36) * visibility,
    ]
  })
  // Never drive aperture from a smile or a rest frame. Speech has its
  // own motion curve and must stay continuous when changing references.
  for (const [hi, lo] of [
    [80, 88],
    [81, 178],
    [82, 87],
    [13, 14],
    [312, 317],
    [311, 402],
    [310, 318],
  ]) {
    const a = correction[guides.indexOf(hi)],
      b = correction[guides.indexOf(lo)]
    a[1] = b[1] = (a[1] + b[1]) * 0.5
  }
  return { source, correction }
}
