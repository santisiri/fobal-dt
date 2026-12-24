// Web adaptation of the GLR decoder in Ibrahim Boona's GNM Adaptive 0.1.1.
// Fit only the rigid head here. The photograph already defines Beto's identity.
import { anchors } from './beto-gnm-anchors.js'

const clip = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x))
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const norm = (a) => Math.sqrt(dot(a, a))
const normalized = (a) => a.map((v) => v / norm(a))
const unwarp = (x) => (Math.abs(x) <= 1 ? x : Math.sign(x) / Math.max(0.02, 2 - Math.abs(x)))

// Two weighted least-squares projections sharing a 4x4 normal matrix.
// A second fit discounts points inconsistent with the rigid cheek/nose plane.
function projection(points, initial) {
  const normal = Array.from({ length: 4 }, () => new Float64Array(6))
  let total = 0,
    error = 0,
    count = 0
  for (const [id, x, y, z] of anchors) {
    const p = points[id]
    if (p.sigma > 0.033) continue
    const row = [x, y, z, 1, p.x, p.y]
    let w = 1 / (1 + (p.sigma / 0.009) ** 2)
    if (initial) {
      const residual = Math.hypot(
        p.x - dot(row, initial.u) - initial.u[3],
        p.y - dot(row, initial.v) - initial.v[3],
      )
      w /= 1 + (residual / (0.55 * initial.scale)) ** 2
      error += w * residual ** 2
    }
    for (let i = 0; i < 4; i++) for (let j = 0; j < 6; j++) normal[i][j] += w * row[i] * row[j]
    total += w
    count++
  }
  if (count < 18 || total < 5) return null
  for (let k = 0; k < 4; k++) {
    const pivot = normal[k][k]
    if (pivot < 1e-6) return null
    for (let j = k; j < 6; j++) normal[k][j] /= pivot
    for (let i = 0; i < 4; i++) {
      if (i === k) continue
      const c = normal[i][k]
      for (let j = k; j < 6; j++) normal[i][j] -= c * normal[k][j]
    }
  }
  const u = normal.map((r) => r[4]),
    v = normal.map((r) => r[5])
  const scale = (norm(u) + norm(v)) * 0.5
  if (!(scale > 0.025 && scale < 0.24) || Math.abs(norm(u) - norm(v)) > 0.45 * scale) return null
  const rms = Math.sqrt(error / total) / scale
  if (rms > 0.68) return null
  return { u, v, scale, rms }
}

export function decodeGLR(q) {
  if (q?.length !== 2187 || !q.every(Number.isFinite)) return null
  const separation = q[510] - q[1623]
  if (!(separation > 0.12 && separation < 1.35 && q[5] < -4.7 && Math.abs(q[3]) < 1 && Math.abs(q[4]) < 1))
    return null
  const points = Array.from({ length: 729 }, (_, i) => ({
    x: unwarp(q[3 * i]),
    y: -unwarp(q[3 * i + 1]),
    sigma: 0.5 * Math.exp(0.5 * q[3 * i + 2]),
  }))
  const initial = projection(points)
  const fit = initial && projection(points, initial)
  if (!fit) return null
  const { u, v, scale, rms } = fit
  const right = normalized(u.slice(0, 3))
  const up = normalized(v.slice(0, 3).map((x, i) => x - dot(v, right) * right[i]))
  const forwardZ = right[0] * up[1] - right[1] * up[0]
  if (!(forwardZ > 0.28)) return null
  const yaw = Math.atan2(-right[2], forwardZ),
    pitch = Math.asin(-up[2]),
    roll = Math.atan2(up[0], up[1])
  // Measure in the image's projected vertical axis, including roll and nod.
  const vertical = Math.hypot(right[1], up[1])
  function aperture(a, b) {
    const top = points[a],
      bottom = points[b]
    if (Math.max(top.sigma, bottom.sigma) > 0.022) return null
    return Math.max(
      0,
      ((top.x - bottom.x) * right[1] + (top.y - bottom.y) * up[1]) / (scale * vertical ** 2),
    )
  }
  return {
    yaw,
    pitch,
    roll,
    confidence: clip(1 - (rms - 0.18) / 0.5),
    eyes: [aperture(170, 179), aperture(541, 550)],
    mouth: aperture(226, 233),
  }
}
