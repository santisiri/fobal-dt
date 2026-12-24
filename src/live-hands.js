// Camera coordinates are unmirrored. Keep a track for each physical hand,
// independent of the smaller patch used to recognize the medal ritual.
const clamp = (n, a, b) => Math.max(a, Math.min(b, n))
const unit = (n) => clamp(n, 0, 1)
const mix = (a, b, t) => a + (b - a) * t
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a))
const valid = (p) => p && [p.x, p.y, p.z ?? 0].every(Number.isFinite)

function bend(p, root, aspect) {
  // Proximal vs distal phalanx. Real world points avoid interpreting a
  // straight finger pointed at the lens as a bent one.
  const a = p[root],
    b = p[root + 1],
    c = p[root + 3]
  const x = (b.x - a.x) * aspect,
    y = b.y - a.y,
    z = ((b.z ?? 0) - (a.z ?? 0)) * aspect
  const dx = (c.x - b.x) * aspect,
    dy = c.y - b.y,
    dz = ((c.z ?? 0) - (b.z ?? 0)) * aspect
  const dot = (x * dx + y * dy + z * dz) / Math.max(1e-9, Math.hypot(x, y, z) * Math.hypot(dx, dy, dz))
  const angle = Math.acos(clamp(dot, -1, 1))
  return root === 1 ? unit((angle - 0.32) / 1.13) : unit((angle - 0.51) / 1.38)
}

function palm(result, i, ref, aspect) {
  const p = result.landmarks[i]
  if (p?.length !== 21 || !p.every(valid)) return
  const wrist = p[0],
    base = p[9]
  const dx = (base.x - wrist.x) * aspect,
    dy = wrist.y - base.y
  const across = (p[17].x - p[5].x) * aspect,
    rise = p[17].y - p[5].y
  const span = Math.hypot(across, rise)
  const length = Math.hypot(dx, dy)
  if (Math.max(span, length) < 0.025) return
  const u = mix(wrist.x, base.x, 0.56),
    v = mix(wrist.y, base.y, 0.56)
  const label = result.handedness?.[i]?.[0]
  const world = result.worldLandmarks?.[i]
  const metric = world?.length === 21 && world.every(valid)
  const fingers = [1, 5, 9, 13, 17].map((j) => bend(metric ? world : p, j, metric ? 1 : aspect))
  // The grip of the thumb includes opposition across the palm.
  const thumb = Math.hypot((p[4].x - base.x) * aspect, p[4].y - base.y)
  fingers[0] = Math.max(fingers[0], unit((0.7 - thumb / Math.max(0.025, span, length * 0.65)) * 1.7))
  const angle = Math.atan2(dx, dy)
  const width = ref.width * aspect
  return {
    u,
    v,
    tag: label?.categoryName === 'Left' ? 'left' : 'right',
    confidence: label?.score ?? 0,
    x: clamp((ref.x - u) / ref.width, -2.5, 2.5),
    y: clamp((ref.y - v) / width, -2.4, 1.5),
    wristX: (ref.x - wrist.x) / ref.width,
    size: clamp(Math.max(length, span * 1.36) / width, 0.26, 1.3),
    angle: clamp(angle, -2.45, 2.45),
    tilt: clamp(Math.atan2(((wrist.z ?? 0) - (base.z ?? 0)) * aspect, length), -0.49, 0.6),
    across: across * Math.cos(angle) + rise * Math.sin(angle),
    twist: ((p[5].z ?? 0) - (p[17].z ?? 0)) * aspect,
    fingers,
  }
}

export function createLiveHands() {
  const sides = ['right', 'left']
  const tracks = new Map()
  let reference, lastFace, previous
  function reset() {
    tracks.clear()
    lastFace = previous = -Infinity
    reference = null
  }
  reset()
  function sample(result, face, aspect, time) {
    if (!(aspect > 0) || !Number.isFinite(aspect)) return
    const a = face?.[234],
      b = face?.[454]
    if (valid(a) && valid(b)) {
      const width = Math.hypot(a.x - b.x, (a.z ?? 0) - (b.z ?? 0))
      reference = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, width: clamp(width, 0.17, 0.5) }
      lastFace = time
    }
    if (!result?.landmarks?.length) return
    // A raised palm can cover the eyes for a moment or even fill the frame.
    const ref = time - lastFace < 1.2 ? reference : { x: 0.5, y: 0.43, width: 0.33 }
    const found = result.landmarks
      .slice(0, 2)
      .map((_, i) => palm(result, i, ref, aspect))
      .filter(Boolean)
    function cost(p, side) {
      const old = tracks.get(side)
      const distance =
        old && time - old.time < 0.32 ? Math.hypot(p.u - old.target.u, p.v - old.target.v) : 0.24
      const bias = (side === 'right' ? 1 : -1) * clamp(p.wristX, -1, 1)
      return distance - 0.21 * bias + (p.tag === side ? 0 : 0.23 * unit((p.confidence - 0.48) * 2))
    }
    // Solve both assignments together, so swapping detector output order
    // cannot make the two wrists jump to the same side.
    if (!found.length) return
    const [p, q] = found
    const reverse =
      cost(p, 'left') + (q ? cost(q, 'right') : 0) < cost(p, 'right') + (q ? cost(q, 'left') : 0)
    found.forEach((target, i) => {
      const side = sides[reverse ? 1 - i : i]
      const sign = side === 'right' ? 1 : -1
      const old = tracks.get(side)
      const twist = Math.atan2(target.twist, sign * target.across)
      target.turn = twist
      if (old && time - old.time < 0.48) {
        old.target = target
        old.time = time
      } else {
        tracks.set(side, {
          target,
          time,
          pose: { ...target, side, fingers: target.fingers.slice(), presence: 0 },
        })
      }
    })
  }
  function render(time) {
    const dt = clamp(time - previous, 0, 0.065)
    previous = time
    const palms = {}
    for (const [side, { target, pose, time: seen }] of tracks) {
      const age = time - seen
      if (age > 0.47) {
        tracks.delete(side)
        continue
      }
      const follow = 1 - Math.exp(-dt * 22)
      const rotate = 1 - Math.exp(-dt * 17)
      for (const key of ['x', 'y', 'size', 'tilt']) pose[key] = mix(pose[key], target[key], follow)
      pose.angle += wrap(target.angle - pose.angle) * rotate
      pose.turn += wrap(target.turn - pose.turn) * rotate
      pose.fingers.forEach((v, i) => (pose.fingers[i] = mix(v, target.fingers[i], rotate)))
      pose.presence = mix(pose.presence, age < 0.18 ? 1 : 0, 1 - Math.exp(-dt * (age < 0.18 ? 21 : 15)))
      if (pose.presence > 0.016) palms[side] = pose
    }
    return palms.left || palms.right ? palms : null
  }
  return { sample, render, reset }
}
