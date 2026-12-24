// A second splat field for the locker room. At a large yaw the hidden eye
// and far lip corner are guesses, so register only the visible half to GNM.
import { W, H, step } from './beto-vivo-rig.js'

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))
const smooth = (a, b, v) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)))
  return t * t * (3 - 2 * t)
}
export const profileGain = (yaw) => smooth(30, 49, Math.abs(yaw))

// The two base takes end at different effective angles on Beto's head.
// Fade by camera angle, independently of the shape of the zygomatic arch.
export const profileExposure = (yaw) => (yaw < 0 ? smooth(38, 54, -yaw) : smooth(35, 51, yaw))

// Use a broader inverse-distance kernel when projected markers converge.
// Weighting a single marker too heavily folds the far eyelid and nostril.
export function registrationKernel(yaw) {
  return 0.00045 - 0.000375 * smooth(26, 48, Math.abs(yaw))
}

// The frontal fit of GNM carries extra cheek depth for Beto's wide face.
// Roll this volume back along the far cheekbone before the silhouette
// crosses the nose. Work on the fresh animated mesh, leaving the lips,
// eyeballs, ear and the points in the throat untouched.
export function bindCheeks(geometry) {
  const { gnmRest: rest, position } = geometry.attributes
  const halves = [[], []]
  for (const i of new Set(geometry.index.array.subarray(0, geometry.groups[0].count))) {
    const x = rest.getX(i) - 9,
      y = rest.getY(i),
      z = rest.getZ(i)
    const width = Math.abs(x)
    const plane = smooth(59, 158, width) * smooth(24, 165, z)
    const pad = smooth(-26, 104, y) * (1 - smooth(135, 241, y))
    const malar = plane * pad
    const jaw = smooth(71, 152, width) * smooth(69, 186, z) * smooth(-74, 61, y) * (1 - smooth(96, 207, y))
    if (malar + jaw < 0.0001) continue
    halves[Number(x > 0)].push({ i, malar, jaw })
  }
  return (yaw, smile) => {
    const side = Math.sign(yaw)
    const rotation = Math.abs(yaw)
    const gain = smooth(9, 39, rotation)
    if (!gain) return
    const lateral = smooth(33, 54, rotation)
    const pull = gain * (1 + 0.3 * smile) * (1 - 0.24 * lateral)
    for (const { i, malar, jaw } of halves[Number(side > 0)]) {
      const inward = (15 * malar + 8 * jaw) * pull
      const back = (29 * malar + 12 * jaw) * pull
      position.setX(i, position.getX(i) - side * inward)
      position.setZ(i, position.getZ(i) - back)
    }
  }
}

// GNM OpenXR vertex indices, MediaPipe source indices, confidence.
// The mouth centre follows the two jaws together, even at full closure.
export function profileAnchors(side) {
  const right = side > 0
  return [
    [[12319], [168], 0.54],
    [right ? [7286, 7312] : [1158, 1184], right ? [468] : [473], 1],
    [[right ? 7426 : 1298], [right ? 33 : 263], 0.48],
    [[right ? 7381 : 1253], [right ? 133 : 362], 0.37],
    // The silhouette of the tip in these 1248px captures reaches its
    // maximum 10–46 pixels below MediaPipe 4. Use a conservative offset.
    [[12296], [4], 1.26, 14],
    [[right ? 9756 : 3628], [right ? 98 : 327], 0.78],
    [[12282, 12280], [13, 14], 1],
    [[right ? 11283 : 5155], [right ? 61 : 291], 0.84],
    [[12260], [199], 0.7],
    [[12346], [152], 0.27],
    [[12352], [10], 0.42],
    [[right ? 9121 : 2993], [right ? 234 : 454], 0.68],
    [[right ? 7093 : 965], [right ? 105 : 334], 0.34],
  ]
}

// Select the near cheek and the lip exposure independently. The eye
// closure itself remains on the original rig's tracked closed-lid samples.
export function profileMix({ smile = 0, jaw = 0, round = 0, photographic = false }, lipGap) {
  const grin = smooth(0.16, 0.91, smile)
  const smileTeeth = smooth(0.54, 0.98, smile)
  const rounded = smooth(0.06, 0.86, round)
  // The filmed smile already exposes teeth. Decide if the lips are
  // parted from the *projected* inner seam, then divide that exposure
  // between the grin and the vowels. Driving both from smile alone put
  // the closed take back over a syllable as the jaw opened.
  let rest, teeth, speech, mid, open
  if (photographic && Number.isFinite(lipGap)) {
    const exposure = Math.max(rounded, smooth(0, 17, lipGap))
    teeth = exposure * smileTeeth * (1 - smooth(0.53, 0.84, jaw)) * smooth(9, 27, lipGap)
    rest = 1 - exposure
    speech = exposure - teeth
    // The short vowels measure 42–46 px. The next pair is 62–107 px.
    // Stay on the short vowel until the second take can reach the
    // projected aperture without crushing the teeth.
    mid = smooth(36, 46, lipGap)
    open = smooth(58, 74, lipGap)
  } else {
    const aperture = jaw + 0.44 * smileTeeth * (1 - jaw)
    mid = smooth(0.23, 0.53, aperture)
    open = smooth(0.55, 0.86, aperture)
    const release = photographic ? 0.175 : 0.27
    speech = Math.max(
      rounded,
      smooth(0.01 + 0.59 * smileTeeth, release + (0.9 - release) * smileTeeth, jaw),
    )
    teeth = (1 - speech) * smileTeeth
    rest = (1 - speech) * (1 - smileTeeth)
  }
  const plain = speech * (1 - rounded)
  return [
    [1 - grin, rest],
    [grin, teeth],
    [0, plain * (1 - mid)],
    [0, plain * (mid - open)],
    [0, plain * open],
    [0, speech * rounded],
  ]
}

// Precompute the complex coefficients of a moving least-squares similarity
// fit. This reproduces any global translation, rotation and scale exactly.
// A finite kernel keeps nearby controls from folding the visible cheek onto
// the nose when a vertex passes behind the silhouette. Each frame updates
// the lattice from the live, projected GNM points without a second solver.
export function bindProfile({ side, face, rim, box }) {
  const [x, y, w, h] = box,
    cols = w / step + 1,
    rows = h / step + 1,
    n = cols * rows
  const anchors = profileAnchors(side).map(([, ids, c, biasY = 0]) => [
    ids.reduce((sum, id) => sum + face[id][0], 0) / ids.length,
    ids.reduce((sum, id) => sum + face[id][1], 0) / ids.length + biasY,
    c,
  ])
  const stride = anchors.length * 2
  const kernel = new Float32Array(n * stride)
  const data = new Float32Array(n * 4)
  const mask = new Float32Array(n * 3)
  const weights = new Float64Array(anchors.length)
  const [lipX, lipY] = anchors[6]
  const rx = Math.max(98, Math.abs(anchors[7][0] - lipX))
  const ry = Math.max(107, 69 + Math.abs(face[14][1] - face[13][1]) * 0.45)
  const [eyeX, eyeY] = anchors[1]
  for (let j = 0, k = 0; j < rows; j++) {
    const v = y + j * step
    for (let i = 0; i < cols; i++, k++) {
      const u = x + i * step
      const border = Math.min(u - x, x + w - u, v - y, y + h - v)
      const margin = (side > 0 ? W - u : u) - rim[j]
      const mouth = Math.hypot((u - lipX + side * 0.29 * rx) / rx, (v - lipY) / ry)
      const eye = Math.hypot((u - eyeX) / 106, (v - eyeY) / 65)
      const ridge = 1 - smooth(eyeY + 41, eyeY + 139, v)
      mask[k * 3] = smooth(0, 70, border) * smooth(4 + 21 * ridge, 33 + 86 * ridge, margin)
      mask[k * 3 + 1] = 1 - smooth(0.91, 1.55, mouth)
      mask[k * 3 + 2] = 1 - smooth(0.9, 1.5, eye)
      let sum = 0,
        mx = 0,
        my = 0
      for (let a = 0; a < anchors.length; a++) {
        const [ax, ay, c] = anchors[a]
        const m = (weights[a] = c / (5800 + (ax - u) ** 2 + (ay - v) ** 2) ** 1.57)
        sum += m
        mx += ax * m
        my += ay * m
      }
      mx /= sum
      my /= sum
      let moment = 0
      for (let a = 0; a < anchors.length; a++) {
        const [ax, ay] = anchors[a]
        moment += weights[a] * ((ax - mx) ** 2 + (ay - my) ** 2)
      }
      for (let a = 0; a < anchors.length; a++) {
        const dx = anchors[a][0] - mx,
          dy = anchors[a][1] - my
        const off = k * stride + a * 2
        kernel[off] = weights[a] * (1 / sum + (dx * (u - mx) + dy * (v - my)) / moment)
        kernel[off + 1] = (weights[a] * (dx * (v - my) - dy * (u - mx))) / moment
      }
    }
  }
  const range = { start: 0, count: w * h }
  // Sample the same displacement grid used by the splat vertex shader.
  // The lip opening in the two takes can differ substantially at full voice.
  const lipPoints = [13, 14, side > 0 ? 61 : 291].map((id) => {
    const [u, v] = face[id]
    const s = Math.max(0, Math.min(cols - 1.001, (u - x) / step))
    const t = Math.max(0, Math.min(rows - 1.001, (v - y) / step))
    const i = Math.floor(s),
      j = Math.floor(t)
    return { u, v, index: 4 * (j * cols + i), a: s - i, b: t - j }
  })
  function addLips(target, weight) {
    for (let i = 0; i < 3; i++) {
      const { u, v, index, a, b } = lipPoints[i]
      for (let k = 0; k < 2; k++) {
        const p = index + k,
          q = p + 4 * cols
        const delta =
          (1 - b) * ((1 - a) * data[p] + a * data[p + 4]) + b * ((1 - a) * data[q] + a * data[q + 4])
        target[2 * i + k] += weight * ((k ? v : u) + delta)
      }
    }
  }
  const rims = new Float32Array(6)
  // A spoken vowel can be twice as open in one take as in another.
  // Align each active cloud before accumulating colour. A correction
  // on the composited texture would move both sets of teeth together.
  function registerMouth(target, first, last) {
    rims.fill(0)
    addLips(rims, 1)
    const cx = (rims[0] + rims[2]) * 0.5
    const cy = (rims[1] + rims[3]) * 0.5
    const radius = Math.max(96, Math.abs(rims[4] - cx))
    const gap = rims[3] - rims[1]
    const shift = clamp((target[1] + target[3]) * 0.5 - cy, -26, 26)
    // Bring both incisors into the same horizontal alignment before
    // blending takes, retaining their relative overbite.
    const slide = clamp((target[0] + target[2]) * 0.5 - cx, -14, 14)
    // Follow the visible commissure too. The opposite one disappears
    // into the silhouette. Do not pull it back across the incisors.
    const pull = target.length >= 6 ? clamp(target[4] - rims[4], -0.23 * radius, 0.23 * radius) : 0
    const lift = target.length >= 6 ? clamp(target[5] - rims[5], -29, 21) : 0
    // Keep the two rows ordered and never stretch a closed mouth open.
    const delta = gap > 6 ? clamp(target[3] - target[1] - gap, -0.62 * gap, 0.3 * gap) : 0
    // Let the space between the teeth absorb the change in aperture.
    // Preserve a positive vertical slope even when closing a full grin.
    const inner = gap > 28 ? clamp(delta, -0.21 * gap, 0.24 * gap) * smooth(28, 55, gap) : 0
    for (let j = first; j <= last; j++) {
      for (let i = 0; i < cols; i++) {
        const k = 4 * (j * cols + i)
        const u = x + i * step + data[k] - cx
        const v = y + j * step + data[k + 1] - cy
        const along = (-side * u) / radius
        const corner =
          smooth(0.2, 1, along) *
          (1 - smooth(1, 1.92, along)) *
          (1 - smooth(12, 108, Math.abs(v + cy - rims[5])))
        const falloff =
          (1 - smooth(0.28, 1.05, Math.abs(u) / radius)) *
          (1 - smooth(8, 154, Math.abs(v) - Math.max(0, gap * 0.5)))
        const row = clamp(v / Math.max(12, gap), -0.5, 0.5)
        const opening = delta * row + inner * (smooth(-0.4, 0.4, row) - 0.5 - row)
        data[k] += falloff * slide + corner * pull
        data[k + 1] += falloff * (shift + opening) + corner * lift
      }
    }
  }
  function update(points, [skin, oral], blink, targetLips) {
    let first = rows,
      last = -1
    for (let j = 0, k = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++, k++) {
        const weight =
          mask[k * 3] * (skin + (oral - skin) * mask[k * 3 + 1]) * (1 - blink * mask[k * 3 + 2])
        data[4 * k + 3] = weight
        if (weight > 0.0005) {
          first = Math.min(first, j)
          last = j
        }
        let dx = 0,
          dy = 0
        for (let a = 0, m = k * stride; a < stride; a += 2, m += 2) {
          dx += kernel[m] * points[a] - kernel[m + 1] * points[a + 1]
          dy += kernel[m] * points[a + 1] + kernel[m + 1] * points[a]
        }
        data[k * 4] = dx - x - i * step
        data[k * 4 + 1] = dy - y - j * step
      }
    }
    if (targetLips && oral > 0.0005) registerMouth(targetLips, first, last)
    range.start = Math.max(0, first - 1) * step * w
    range.count = last < first ? 0 : Math.min(h, (last + 1) * step) * w - range.start
  }
  return { data, cols, rows, range, update, addLips }
}

// Invert the screen-to-photo map near a lip landmark. Damped steps avoid
// overshooting when two controls are close together on the far side.
export function locatePhoto(registration, kernel, point, seed, out) {
  let x = seed.x,
    y = seed.y
  for (let step = 0; step < 9; step++) {
    let dx = 0,
      dy = 0,
      total = 0
    for (const p of registration) {
      const weight = 1 / (1 + kernel * ((x - p.x) ** 2 + (y - p.y) ** 2)) ** 2
      dx += weight * p.z
      dy += weight * p.w
      total += weight
    }
    x += 0.75 * (point[0] - dx / total - x)
    y += 0.75 * (point[1] - dy / total - y)
  }
  return out.set(x, y)
}

// The profile field uses the same native pixel scale as the portrait.
// Place the bridge off centre to retain the visible ear on the near side.
export function profileOffset(side) {
  return [W * 0.5 + side * 276, H * 0.409]
}
