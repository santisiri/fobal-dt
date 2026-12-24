const unit = (x) => Math.min(1, Math.max(0, x))
const leftArch = [283, 282, 295, 293, 334, 296]
const rightArch = [53, 52, 65, 63, 105, 66]

// MediaPipe sees the unflipped image. The subject's left arch is over
// 362–263. Average the upper and lower contours away from the glabella,
// where a single inner-brow control would otherwise lift both sides.
export function browHeights(points, aspect) {
  const a = points[33],
    b = points[263]
  if (!a || !b || !points[362] || !points[133]) return {}
  const dx = (b.x - a.x) * aspect,
    dy = b.y - a.y,
    dz = (b.z - a.z) * aspect
  const span2 = dx * dx + dy * dy + dz * dz
  if (!(span2 > 0.02 ** 2)) return {}
  function arch(inner, outer, indices) {
    let x = 0,
      y = 0,
      z = 0
    for (const i of indices) {
      const p = points[i]
      if (!p) return NaN
      x += p.x
      y += p.y
      z += p.z
    }
    // Anchor at the canthi to ignore moving eyelids. Measure perpendicular
    // to the 3D eye line, in eye spans, so roll and zoom cancel out.
    x = (x / indices.length - (inner.x + outer.x) / 2) * aspect
    y = y / indices.length - (inner.y + outer.y) / 2
    z = (z / indices.length - (inner.z + outer.z) / 2) * aspect
    const projection = (x * dx + y * dy + z * dz) / span2
    return Math.hypot(x - projection * dx, y - projection * dy, z - projection * dz) / Math.sqrt(span2)
  }
  const archLeft = arch(points[362], b, leftArch)
  const archRight = arch(points[133], a, rightArch)
  if (!(archLeft > 0 && archLeft < 0.6 && archRight > 0 && archRight < 0.6)) return {}
  return { archLeft, archRight }
}

// Compare each arch with its own resting height. A turn can disturb the
// estimated depth, and a nod can move both heights together. Require both
// a rise and a difference before isolating a single brow.
export function separateBrows(pose, face, center) {
  if (!(face.archLeft && face.archRight && center.archLeft && center.archRight)) return
  const left = face.archLeft - center.archLeft
  const right = face.archRight - center.archRight
  const yaw = Math.abs((face.yaw ?? 0) - (center.yaw ?? 0))
  const pitch = Math.abs((face.pitch ?? 0) - (center.pitch ?? 0))
  const roll = Math.abs((face.roll ?? 0) - (center.roll ?? 0))
  const motion = unit((Math.max(yaw, 1.8 * pitch, roll) - 0.055) * 4)
  const noise = 0.005 + 0.009 * motion
  const above = Math.max(left, right)
  const contrast = Math.min(above, Math.abs(left - right))
  const visibility = unit((0.74 - Math.abs(face.yaw ?? 0)) / 0.26)
  const lift = unit((contrast - noise) * 32) * visibility

  // Both arches really rising should still raise the bridge. Only damp
  // upward movement on the other side, preserving a simultaneous frown.
  const lead = left > right ? 'browLeft' : 'browRight'
  const other = left > right ? 'browRight' : 'browLeft'
  const shared = unit((Math.min(left, right) - noise) * 46)
  const isolate = unit(lift * 3) * (1 - shared)
  const trust = 1 - 0.9 * motion * (1 - Math.max(shared, lift))
  for (const side of ['Left', 'Right']) {
    const key = 'brow' + side
    const height = side === 'Left' ? left : right
    // On deeply set eyes browDown can saturate at rest. Only trust its
    // release when the arch actually moves, and let a further contraction
    // lower the brow even if the blendshape is already at its limit.
    const saturation = unit((-center[key] - 0.43) / 0.45)
    if (pose[key] > 0) pose[key] *= 1 - 0.8 * saturation * (1 - unit(height * 65))
    if (face[key] < -0.85) pose[key] = Math.min(pose[key], -unit((-height - noise) * 68) * (1 - motion))
    pose[key] *= trust
  }
  if (lift > 0) {
    pose[lead] = Math.max(pose[lead], lift)
    if (pose[other] > 0) pose[other] *= 1 - isolate
    pose.browInner *= 1 - isolate
  }
}
