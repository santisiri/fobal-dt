// Pose and hand detection see the same unmirrored video. Return directions
// in mirror space (+X screen right, +Y up, +Z towards the glass).
const { atan2, hypot, abs, min, max } = Math
const clamp = (v, a = 0, b = 1) => max(a, min(b, v))
const mix = (a, b, t) => a + (b - a) * t
const valid = (p) => p && Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z ?? 0)
function visible(p) {
  if (!valid(p) || !Number.isFinite(p.visibility ?? 1)) return 0
  const margin = min(p.x, p.y, 1 - p.x, 1 - p.y)
  return clamp(margin * 28) * clamp(((p.visibility ?? 1) - 0.38) / 0.4)
}
function soft(n, noise) {
  return n * clamp((abs(n) - noise * 0.5) / (noise * 1.5))
}
function midpoint(a, b) {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: ((a.z ?? 0) + (b.z ?? 0)) / 2 }
}

function armReading(points, world, index, span, aspect) {
  const a = points[index],
    b = points[index + 2],
    c = points[index + 4]
  const weight = visible(b)
  if (!weight) return null
  const x = (a.x - b.x) / span,
    y = (a.y - b.y) / span / aspect
  const length = hypot(x, y)
  if (length > 1.58) return null
  // Pose depth can be exaggerated on a foreshortened upper arm.
  // Favour the measured image direction over the absolute depth.
  const s = world?.[index],
    e = world?.[index + 2]
  const depth = valid(s) && valid(e) ? ((s.z ?? 0) - (e.z ?? 0)) / 0.29 : ((a.z ?? 0) - (b.z ?? 0)) / span
  const z = clamp(depth, -0.46, 1.1)
  const dz = (z < -0.14 ? -1 : 1) * Math.sqrt(max(0, 0.7 ** 2 - length ** 2))
  const forward = mix(dz, z * 0.7, 0.45)
  const w = visible(c)
  const wristUp = w ? clamp(1 + (a.y - c.y) / span / aspect) : 0
  return {
    weight,
    x,
    y,
    z: forward,
    raised: max(wristUp * w, clamp((y + 0.57) * 2.15), clamp((abs(x) - 0.26) * 2.4)),
  }
}

function measure(result, face, aspect) {
  const p = result?.landmarks?.[0],
    world = result?.worldLandmarks?.[0]
  if (!p || !(aspect > 0) || !Number.isFinite(aspect)) return null
  const a = p[11],
    b = p[12]
  if (min(visible(a), visible(b)) < 0.25) return null
  const dx = a.x - b.x,
    dy = (b.y - a.y) / aspect
  const span = hypot(dx, dy)
  if (dx < 0.09 || span < 0.13 || span > 0.97) return null
  const middle = midpoint(a, b)
  const roll = atan2(dy, dx)
  const yaw = atan2((b.z ?? 0) - (a.z ?? 0), span)
  const wa = world?.[11],
    wb = world?.[12]
  const metric = valid(wa) && valid(wb)
  const turn = metric ? atan2((wb.z ?? 0) - (wa.z ?? 0), hypot(wa.x - wb.x, wa.y - wb.y)) : yaw
  const hips = min(visible(p[23]), visible(p[24]))
  let bend = null
  if (hips > 0.38) {
    const q = metric && valid(world[23]) && valid(world[24]) ? world : p
    const hip = midpoint(q[23], q[24]),
      top = midpoint(q[11], q[12])
    const height = (hip.y - top.y) / (q === p ? aspect : 1)
    if (height > 0.08) bend = atan2(hip.z - top.z, height)
  }
  // A typical webcam crops out the hips. Use the height of the upper
  // chest along the shoulder normal as a weaker secondary cue.
  const eyes = valid(p[2]) && valid(p[5]) ? midpoint(p[2], p[5]) : null
  const extent = eyes
    ? (((middle.y - eyes.y) * dx) / aspect + (middle.x - eyes.x) * dy) / (span * span)
    : null
  const ears = valid(p[7]) && valid(p[8]) ? midpoint(p[7], p[8]) : null
  const slope = ears ? atan2(middle.z - ears.z, (middle.y - ears.y) / aspect) : null
  const faceTurn = ears ? atan2((p[8].z ?? 0) - (p[7].z ?? 0), p[7].x - p[8].x) : null
  const width =
    valid(face?.[234]) && valid(face?.[454])
      ? hypot(face[234].x - face[454].x, (face[234].z ?? 0) - (face[454].z ?? 0))
      : 0
  return {
    span,
    roll,
    yaw,
    turn,
    bend,
    extent,
    slope,
    faceTurn,
    width,
    cx: middle.x,
    cy: middle.y / aspect,
    left: armReading(p, world, 11, span, aspect),
    right: armReading(p, world, 12, span, aspect),
  }
}

const channels = ['x', 'y', 'yaw', 'roll', 'pitch', 'approach']
function relative(p, center) {
  const arms = max(...['left', 'right'].map((side) => (p[side]?.raised ?? 0) * (p[side]?.weight ?? 0)))
  const roll = clamp(soft(p.roll - center.roll, 0.024), -0.42, 0.42)
  // A hand passing over a shoulder can make the depth flip. Require
  // agreement between image and metric estimates for a large turn.
  const projected = p.yaw - center.yaw,
    metric = (p.turn - center.turn) * 1.94
  const agreement = clamp(1 - abs(projected - metric) * 1.2, 0.38, 1)
  const turn = mix(projected, metric, 0.52) * (0.55 + 0.45 * agreement)
  const ratio = p.span / center.span
  const distance = center.width && p.width ? p.width / center.width : 1
  const zoom = abs(distance - 1) > 0.15 ? distance : 1
  // Pose can infer shoulder depth from a turned face. When the head
  // turns but the shoulder span barely changes, trust that depth less.
  const head = p.faceTurn !== null && center.faceTurn !== null ? p.faceTurn - center.faceTurn : 0
  const headLead = clamp((abs(head) - abs(turn) - 0.08) * 5)
  const narrower = clamp((1 - ratio / zoom - 0.02 - 0.034 * headLead) * (16 + 9 * headLead))
  const evidence = 0.32 - 0.24 * headLead + (1.01 + 0.24 * headLead) * narrower
  const occlusion = arms * (1 - 0.62 * clamp((abs(turn) - 0.41) * 3))
  const yaw = clamp(
    soft(turn, 0.06) * evidence * (1 - 0.72 * occlusion) * (1 - 0.75 * clamp(abs(roll) * 4)),
    -0.78,
    0.78,
  )
  const scale = ratio / max(0.77, Math.cos(yaw))
  const approach = clamp((mix(scale, distance, 0.26 + 0.58 * arms) - 1) * 2.45, -1, 1)
  if (p.bend !== null && center.bend === null) center.bend = p.bend
  const height = p.extent && center.extent ? center.extent - p.extent * Math.cos(yaw) : 0
  const depth = p.slope !== null && center.slope !== null ? p.slope - center.slope : height
  const receding = min(approach, 0) * (1 - clamp(max(abs(roll), abs(yaw), abs(head)) * 3))
  const lean =
    p.bend !== null
      ? p.bend - center.bend
      : (height * 0.87 + depth * (depth < 0 ? 2.2 : 1.43) + receding * 0.96) *
          (1 - 0.86 * arms) *
          (1 - 0.66 * clamp(abs(roll) * 4)) +
        0.12 * approach
  const pitch = clamp(soft(lean, 0.039), -0.23, 0.32)
  return {
    roll,
    yaw,
    pitch,
    approach,
    x: clamp(soft((center.cx - p.cx) / center.span, 0.016), -0.42, 0.42),
    y: clamp(soft((p.cy - center.cy) / center.span, 0.02) * (1 - 0.74 * arms), -0.26, 0.34),
    left: p.left,
    right: p.right,
  }
}

export function createBodyTracking() {
  let center, target, last, previous, pose, settling
  function reset() {
    target = center = null
    settling = 0
    previous = last = -Infinity
    pose = { weight: 0, left: null, right: null }
    for (const key of channels) pose[key] = 0
  }
  reset()
  function sample(result, face, aspect, time) {
    const observation = measure(result, face, aspect)
    if (!observation || !Number.isFinite(time) || time < last) return
    // The first depth sample often overshoots. Settle on the next
    // few frames, then keep the reference fixed until Centrar.
    if (!center) center = { ...observation }
    else if (
      time - last > 0.45 ||
      abs(observation.roll - center.roll) > 0.09 ||
      hypot(observation.cx - center.cx, observation.cy - center.cy) > center.span * 0.08
    ) {
      settling = 4
    } else if (settling < 4) {
      settling++
      for (const key of [
        'cx',
        'cy',
        'yaw',
        'turn',
        'roll',
        'span',
        'extent',
        'slope',
        'faceTurn',
        'width',
        'bend',
      ]) {
        if (Number.isFinite(observation[key]) && Number.isFinite(center[key])) {
          center[key] = mix(center[key], observation[key], 1 / settling)
        }
      }
    }
    target = relative(observation, center)
    last = time
  }
  function render(time) {
    if (!target) return null
    const dt = clamp(time - previous, 0, 0.085)
    previous = time
    const active = time - last < 0.31
    const rate = (n) => 1 - Math.exp(-dt * n)
    pose.weight = mix(pose.weight, active ? 1 : 0, rate(active ? 12 : 8))
    if (!active && pose.weight < 0.01) {
      target = null
      pose.weight = 0
      pose.left = pose.right = null
      return null
    }
    for (const key of channels)
      pose[key] = mix(pose[key], target[key], rate(key === 'yaw' || key === 'pitch' ? 9 : 15))
    for (const side of ['left', 'right']) {
      const arm = active ? target[side] : null
      if (arm) {
        const joint = (pose[side] ??= { ...arm, weight: 0 })
        for (const key of ['x', 'y', 'z', 'raised']) joint[key] = mix(joint[key], arm[key], rate(17))
        joint.weight = mix(joint.weight, arm.weight, rate(13))
      } else if (pose[side]) {
        pose[side].weight *= Math.exp(-dt * 10)
        if (pose[side].weight < 0.02) pose[side] = null
      }
    }
    return pose
  }
  return { sample, render, reset }
}
