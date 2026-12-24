// Independent sparse registration for the mirror, inspired by Townbox's live
// mask (https://huggingface.co/spaces/townbox/gnm-v4-mask). The registration,
// correspondences and solver here use the game's own GNM v4 OpenXR data.
// Coordinates below refer to the *unmirrored* camera. The positive-X half
// of Google's template is the wearer's anatomical left, as in MediaPipe.
const sites = []
function region(pose, expression, rows) {
  for (const [vertex, left, right] of rows) {
    sites.push({ vertex, point: left, side: right ? 1 : 0, pose, expression })
    if (right) sites.push({ vertex: vertex + 6128, point: right, side: -1, pose, expression })
  }
}
// First column is the vertex in the unmodified OpenXR topology. The nose
// bridge and canthi carry rotation. Silhouette landmarks slide on a turn,
// and the jaw hinge must not pull the rigid head down on an open vowel.
region(1, 0.52, [
  [12319, 168],
  [12323, 6],
  [12305, 195],
  [12296, 4],
  [12287, 1],
  [12292, 2],
  [3982, 327, 98],
  [1270, 362, 133],
  [1296, 263, 33],
])
region(0.53, 0.38, [
  [12352, 10],
  [2261, 332, 103],
  [2645, 356, 127],
  [3694, 454, 234],
  [3892, 361, 132],
  [1352, 352, 123],
  [1412, 425, 205],
])
region(0.19, 0.64, [
  [709, 397, 172],
  [4231, 379, 150],
  [3570, 400, 176],
  [12346, 152],
])
region(0.24, 0.95, [
  [1330, 300, 70],
  [1544, 334, 105],
  [965, 296, 66],
  [1442, 336, 107],
])
region(0.33, 1.35, [
  [1156, 385, 158],
  [1158, 386, 159],
  [1162, 387, 160],
  [1180, 373, 144],
  [1182, 374, 145],
  [1184, 380, 153],
])
region(0.16, 1.15, [
  [12276, 0],
  [12282, 13],
  [12280, 14],
  [12270, 17],
  [5155, 291, 61],
  [4605, 269, 39],
  [4634, 311, 81],
  [4662, 308, 78],
  [4660, 402, 178],
  [4594, 405, 181],
])

const count = sites.length
const dimensions = 3 * count
const ordinate = (n) => 3 * sites.findIndex(({ point }) => point === n) + 1
const top = ordinate(10),
  chin = ordinate(152),
  upper = ordinate(13),
  lower = ordinate(14)
const clip = (x, min = 0, max = 1) => Math.max(min, Math.min(x, max))
const axes = ['yaw', 'pitch', 'roll']
const limits = [0.85, 0.65, 0.75]
let loaded

// Extract only the rows the solver needs. The mesh loader also serves
// the tracker, avoiding a second network fetch or a second model instance.
export function bindV4Landmarks({ template, shapes }) {
  const positions = new Float64Array(dimensions)
  const indices = new Int16Array(template.length / 3).fill(-1)
  sites.forEach(({ vertex }, i) => {
    indices[vertex] = 3 * i
    positions[3 * i] = 1000 * template[3 * vertex]
    positions[3 * i + 1] = 1000 * template[3 * vertex + 1] - 300
    positions[3 * i + 2] = 1000 * template[3 * vertex + 2] - 112
  })
  const basis = []
  for (const [name, values] of shapes) {
    // Tongue has its own camera signal and no external landmarks.
    if (name.startsWith('tongue_')) continue
    const delta = new Float64Array(dimensions)
    for (let j = 0; j < values.length; j += 4) {
      const k = indices[values[j]]
      if (k >= 0) for (let d = 0; d < 3; d++) delta[k + d] = values[j + d + 1] * 0.002
    }
    const ridge = name.startsWith('eyes_look')
      ? 80
      : /brow|eyes_closed|lid_tightener/.test(name)
        ? 6
        : /jaw_drop|lip_corner|upper_lip|lower_lip/.test(name)
          ? 10
          : 18
    basis.push({ name, delta, ridge })
  }
  if (basis.length !== 63) throw Error('Se esperaba la base OpenXR de GNM v4.')
  loaded = { positions, basis, pointIds: sites.map(({ point }) => point) }
  return loaded
}

// The scene pose has already applied the player's rest calibration,
// cheek occlusion and GLR. Treat it as a soft prior in OpenXR units.
function seed(p, s) {
  s.jaw_drop = 0.77 * p.jaw
  s.lips_toward = 0.85 * s.jaw_drop * p.mouthClose
  s.jaw_sideways_left = clip(-p.jawX)
  s.jaw_sideways_right = clip(p.jawX)
  s.mouth_left = clip(-p.mouthX)
  s.mouth_right = clip(p.mouthX)
  for (const side of ['Left', 'Right']) {
    const a = side === 'Left' ? '_l' : '_r'
    const blink = p['blink' + side],
      brow = p['brow' + side],
      smile = p['smile' + side],
      squint = p['squint' + side]
    s['brow_lowerer' + a] = clip(-brow)
    s['inner_brow_raiser' + a] = clip(0.49 * clip(brow) + 0.72 * p.browInner)
    s['outer_brow_raiser' + a] = clip(brow)
    s['cheek_puff' + a] = 0.78 * p.cheekPuff
    s['cheek_raiser' + a] = 0.42 * smile + 0.35 * squint
    s['eyes_closed' + a] = 0.84 * blink
    s['lid_tightener' + a] = 0.53 * squint * (1 - blink)
    s['upper_lid_raiser' + a] = p.wide * (1 - blink)
    s['lip_corner_depressor' + a] = 0.84 * p['frown' + side]
    s['lip_corner_puller' + a] = 0.94 * smile
    s['lip_funneler' + a + 'b'] = s['lip_funneler' + a + 't'] = 0.65 * p.funnel
    s['lip_pucker' + a] = 0.79 * p.pucker
    s['lip_stretcher' + a] = 0.6 * p.stretch
    s['lip_pressor' + a] = p.press
    s['lower_lip_depressor' + a] = 0.64 * p.lowerLip
    s['upper_lip_raiser' + a] = 0.7 * p.upperLip
    s['nose_wrinkler' + a] = 0.62 * p.noseSneer
    s['lip_suck' + a + 'b'] = 0.59 * p.rollLower
    s['lip_suck' + a + 't'] = 0.59 * p.rollUpper
  }
}

function angles(matrix) {
  return [
    Math.atan2(-matrix[8], matrix[10]),
    Math.asin(clip(-matrix[9], -1, 1)),
    Math.atan2(matrix[1], matrix[5]),
  ]
}

// Rotate in the same YXZ convention as tracking.readFace. The wearer
// turns right in the mirror when the actual yaw in camera space is negative.
function rotation([yaw, pitch, roll], r) {
  const y = Math.cos(yaw),
    s = Math.sin(yaw),
    p = Math.cos(pitch),
    q = Math.sin(pitch),
    c = Math.cos(roll),
    t = Math.sin(roll)
  r[0] = y * c - s * q * t
  r[1] = -y * t - s * q * c
  r[2] = -s * p
  r[3] = p * t
  r[4] = p * c
  r[5] = -q
  r[6] = s * c + y * q * t
  r[7] = -s * t + y * q * c
  r[8] = y * p
}

export function createV4Solver() {
  const rotationMatrix = new Float64Array(9)
  const residual = new Float64Array(2 * count)
  const seen = new Float64Array(count),
    weights = new Float64Array(count)
  const basis = Array.from({ length: 63 }, () => new Float64Array(2 * count))
  const offset = new Float64Array(dimensions),
    local = new Float64Array(dimensions)
  const source = new Float64Array(2 * count)
  const prior = new Float64Array(63),
    values = new Float64Array(63)
  const parameters = new Float64Array(6),
    poseStart = new Float64Array(6)
  const controls = Object.create(null)
  let samples = 0,
    origin = null

  function reset() {
    origin = null
    samples = 0
    offset.fill(0)
  }
  function solve(p, { landmarks, aspect, matrix }) {
    if (
      !loaded ||
      !matrix ||
      matrix.length !== 16 ||
      !matrix.every(Number.isFinite) ||
      !(aspect > 0 && aspect < 5)
    )
      return null
    const raw = angles(matrix)
    const model = loaded
    const f = Math.max(1, aspect)
    for (let i = 0; i < count; i++) {
      const { point } = sites[i],
        v = landmarks?.[point]
      if (!Number.isFinite(v?.x) || !Number.isFinite(v.y)) return null
      source[2 * i] = (v.x - 0.5) * aspect
      source[2 * i + 1] = 0.5 - v.y
    }
    const l = landmarks[263],
      r = landmarks[33]
    const span = Math.hypot((l.x - r.x) * aspect, l.y - r.y, (l.z - r.z) * aspect)
    if (!(span > 0.04 && span < 2)) return null
    const initialDistance = (f * 89) / span
    if (initialDistance < 90) return null
    parameters.set(raw)
    rotation(parameters, rotationMatrix)
    const R = rotationMatrix
    const a = model.positions
    const bridge = (k) =>
      R[k] * (a[0] + offset[0]) + R[k + 1] * (a[1] + offset[1]) + R[k + 2] * (a[2] + offset[2])
    const d = initialDistance - bridge(6)
    parameters[3] = (source[0] * d) / f - bridge(0)
    parameters[4] = (source[1] * d) / f - bridge(3)
    parameters[5] = initialDistance
    poseStart.set(parameters)
    for (const { name } of model.basis) controls[name] = 0
    seed(p, controls)
    for (let k = 0; k < model.basis.length; k++) {
      prior[k] = values[k] = clip(controls[model.basis[k].name] || 0)
    }

    // One damped Gauss-Newton step. Residuals are expressed in equivalent
    // millimetres at the face, independent of crop, resolution or distance.
    function step(mode) {
      const rigid = mode === 'pose',
        evaluate = mode === 'check'
      rotation(parameters, R)
      for (let k = 0; k < dimensions; k++) local[k] = model.positions[k] + offset[k]
      for (let k = 0; k < values.length; k++) {
        if (values[k] < 1e-6) continue
        const delta = model.basis[k].delta
        for (let j = 0; j < dimensions; j++) local[j] += delta[j] * values[k]
      }
      const sin = Math.sin(parameters[0]),
        cos = Math.cos(parameters[0])
      let total = 0,
        error = 0
      for (let i = 0; i < count; i++) {
        const j = 3 * i,
          u = 2 * i
        const x = local[j],
          y = local[j + 1],
          z = local[j + 2]
        const X = R[0] * x + R[1] * y + R[2] * z
        const Y = R[3] * x + R[4] * y + R[5] * z
        const Z = R[6] * x + R[7] * y + R[8] * z
        const depth = parameters[5] - Z
        const px = (X + parameters[3]) / depth,
          py = (Y + parameters[4]) / depth
        const dx = (source[u] * depth) / f - X - parameters[3],
          dy = (source[u + 1] * depth) / f - Y - parameters[4]
        const sq = dx * dx + dy * dy
        // On the occluded side the inferred jaw contour may be a cheek
        // or even a nose edge. Fade it independently of expression strength.
        const site = sites[i]
        if (mode === 'start') {
          const far = clip((-sin * site.side - 0.17) / 0.68)
          const edge = clip((Math.abs(x) - 32) / 32)
          seen[i] = (1 - 0.98 * far * far * (3 - 2 * far)) * (1 - 0.8 * edge * sin * sin)
        }
        const weight = seen[i] * (rigid ? site.pose : site.expression)
        total += weight
        error += weight * sq
        const w = Math.sqrt(weight / (1 + sq / (rigid ? 49 : 100)))
        weights[i] = w
        residual[u] = w * dx
        residual[u + 1] = w * dy
        if (evaluate || mode === 'start') continue
        if (rigid) {
          // Analytic derivatives wrt Euler yaw/pitch/roll, lateral and
          // vertical translation, and distance along the optical axis.
          basis[0][u] = w * (-Z + px * X)
          basis[0][u + 1] = w * py * X
          basis[1][u] = w * Y * (-sin + px * cos)
          basis[1][u + 1] = w * (sin * X - cos * Z + py * Y * cos)
          const dz = R[7] * x - R[6] * y
          basis[2][u] = w * (R[1] * x - R[0] * y + px * dz)
          basis[2][u + 1] = w * (R[4] * x - R[3] * y + py * dz)
          basis[3][u] = basis[4][u + 1] = w
          basis[3][u + 1] = basis[4][u] = 0
          basis[5][u] = -w * px
          basis[5][u + 1] = -w * py
        } else {
          for (let k = 0; k < values.length; k++) {
            const b = model.basis[k].delta,
              field = basis[k]
            const dx = b[j],
              dy = b[j + 1],
              dz = b[j + 2]
            const d = R[6] * dx + R[7] * dy + R[8] * dz
            field[u] = w * (R[0] * dx + R[1] * dy + R[2] * dz + px * d)
            field[u + 1] = w * (R[3] * dx + R[4] * dy + R[5] * dz + py * d)
          }
        }
      }
      if (evaluate || mode === 'start') return Math.sqrt(error / total)
      // Projected coordinate descent keeps every OpenXR coefficient in
      // [0,1]. Alternate traversal to avoid favouring either lip corner.
      const dst = rigid ? parameters : values,
        center = rigid ? poseStart : prior
      for (let pass = 0; pass < (rigid ? 6 : 3); pass++) {
        for (let c = 0; c < dst.length; c++) {
          const k = pass % 2 ? dst.length - c - 1 : c
          const row = basis[k],
            ridge = rigid ? (k < 3 ? 76 : k === 5 ? 0.013 : 0.06) : model.basis[k].ridge
          let dot = -(dst[k] - center[k]) * ridge ** 2,
            norm = ridge ** 2
          for (let j = 0; j < row.length; j++) {
            dot += row[j] * residual[j]
            norm += row[j] * row[j]
          }
          const change = dot / norm
          const max = k < 3 ? 0.14 : initialDistance * (k === 5 ? 0.45 : 0.25)
          const next = rigid
            ? clip(dst[k] + change, center[k] - max, center[k] + max)
            : clip(dst[k] + change)
          const delta = next - dst[k]
          if (Math.abs(delta) < 1e-6) continue
          dst[k] = next
          for (let j = 0; j < row.length; j++) residual[j] -= delta * row[j]
        }
      }
    }
    const initial = step('start')
    if (!(initial < 31)) return null
    step('pose')
    step('expression')
    step('pose')
    step('expression')
    const error = step('check')
    if (!(error < 11 && error <= initial + 1e-6)) return null
    const confidence = clip((11 - error) / 7)
    // Personalize the landmarks, not Beto's identity. Neutral reprojection
    // errors are lifted to the tangent plane in *object* coordinates. This
    // memory is local to the stream and cleared by Center, stop or loss.
    const relaxed = Math.max(p.jaw, p.smile, p.blinkLeft, p.blinkRight, p.pucker, p.funnel) < 0.2
    const calibrating =
      samples < 5 && Math.abs(raw[0]) < 0.24 && Math.abs(raw[1]) < 0.28 && relaxed && confidence > 0.5
    if (calibrating) {
      const rate = 0.55 / (1 + 0.5 * samples++)
      for (let i = 0; i < count; i++) {
        const w = weights[i]
        const x = residual[2 * i] / w,
          y = residual[2 * i + 1] / w
        for (let k = 0; k < 3; k++) {
          const j = 3 * i + k
          offset[j] = clip(offset[j] + rate * (R[k] * x + R[3 + k] * y), -8, 8)
        }
      }
    }
    const bias = raw.map((v, i) => parameters[i] - v)
    if (!origin || (calibrating && Math.hypot(p.yaw, p.pitch, p.roll) < 0.02)) origin = bias
    for (let k = 0; k < values.length; k++) controls[model.basis[k].name] = values[k]
    return { initial, error, confidence, bias, controls }
  }
  function update(p, frame) {
    const fit = solve(p, frame)
    if (!fit) return null
    const { controls: c, confidence: w, bias } = fit
    // Keep the geometric correction beyond the separate articulated neck
    // limit. The photo renderer consumes a wider heading on deep profiles.
    const yawShift = w * 0.68 * clip(bias[0] - origin[0], -0.072, 0.072)
    for (let j = 0; j < 3; j++) {
      const k = axes[j]
      p[k] = clip(p[k] + w * 0.68 * clip(bias[j] - origin[j], -0.072, 0.072), -limits[j], limits[j])
    }
    const revise = (key, estimate, gain, bound = 0.22, signed = false) => {
      const v = p[key]
      if (!Number.isFinite(v) || !Number.isFinite(gain) || !Number.isFinite(estimate)) return
      p[key] = clip(v + w * gain * clip(estimate - v, -bound, bound), signed ? -1 : 0, 1)
    }
    // Retarget the *visible* gap in fitted head space. Jaw rotation alone
    // would shrink vowels when the corners or upper lip are lifting.
    const gap = (1 - (p.mouthClose ?? 0)) * clip((p.jaw - 0.015) * 12)
    const slit = (local[upper] - local[lower]) / Math.max(90, local[top] - local[chin])
    const opening = 0.85 * clip((slit - 0.0045) * 7.15) + (0.15 * c.jaw_drop) / 0.77
    revise('jaw', opening, 0.61 * gap, 0.16)
    revise(
      'jawX',
      c.jaw_sideways_right - c.jaw_sideways_left,
      0.42 * clip(7 * Math.abs(p.jawX)),
      0.12,
      true,
    )
    revise('mouthX', c.mouth_right - c.mouth_left, 0.45 * clip(7 * Math.abs(p.mouthX)), 0.13, true)
    revise('pucker', (c.lip_pucker_l + c.lip_pucker_r) / 1.58, 0.4 * gap)
    revise(
      'funnel',
      (c.lip_funneler_lb + c.lip_funneler_lt + c.lip_funneler_rb + c.lip_funneler_rt) / 2.6,
      0.4 * gap,
    )
    revise('upperLip', (c.upper_lip_raiser_l + c.upper_lip_raiser_r) / 1.4, 0.47 * gap)
    revise('lowerLip', (c.lower_lip_depressor_l + c.lower_lip_depressor_r) / 1.28, 0.47 * gap)
    for (const side of ['Left', 'Right']) {
      const suffix = side === 'Left' ? '_l' : '_r'
      const visible = 1 - clip((Math.sin(parameters[0]) * (side === 'Left' ? -1 : 1) - 0.27) / 0.56)
      const blink = p['blink' + side]
      const smile = p['smile' + side]
      revise('blink' + side, c['eyes_closed' + suffix] / 0.84, 0.62 * visible * 4 * blink * (1 - blink))
      revise(
        'brow' + side,
        c['outer_brow_raiser' + suffix] - c['brow_lowerer' + suffix],
        0.56 * visible * clip(6 * Math.abs(p['brow' + side])),
        0.24,
        true,
      )
      revise('smile' + side, c['lip_corner_puller' + suffix] / 0.94, 0.53 * visible * clip(smile * 8))
      revise(
        'frown' + side,
        c['lip_corner_depressor' + suffix] / 0.84,
        0.46 * visible * clip(p['frown' + side] * 8),
      )
      revise(
        'squint' + side,
        c['lid_tightener' + suffix] / 0.53,
        0.42 * visible * (1 - blink) * clip(p['squint' + side] * 8),
      )
    }
    if (Number.isFinite(p.smileLeft + p.smileRight)) p.smile = (p.smileLeft + p.smileRight) * 0.5
    return { initial: fit.initial, error: fit.error, confidence: w, yawShift }
  }
  return { update, reset }
}
