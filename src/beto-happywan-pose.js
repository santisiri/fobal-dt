// Inclusive ranges in the 24 Hz HappyWan take, not the 30 Hz rehearsal.
// Use the open-eye field during the two recorded blinks. For a lowered chin the return
// pass keeps his eyes open longer than the downward pass at 140–172.
const left = [[14, 64]]
const nod = [
  [79, 108],
  [183, 218],
]
const right = [[223, 268]]
export const happyPoseRanges = [...left, ...nod, ...right]
export function recordedBlink(frame) {
  if ((frame >= 21 && frame <= 26) || (frame >= 232 && frame <= 238)) return 1
  if ([20, 27].includes(frame)) return 0.5
  return 0
}

const front = 64
function samples(track, ranges, axis) {
  const rows = []
  for (const [start, end] of ranges) {
    for (let i = start; i <= end; i++) {
      const row = track[i]
      if (row?.frame !== i || !Number.isFinite(row[axis]))
        throw new RangeError('Registro de HappyWan incompleto')
      rows.push(row)
    }
  }
  return rows
}

// The film crosses the mirror three times, with slightly different
// lighting and posture each time. Hold a single neutral frame at rest.
function nearest(rows, axis, angle, previous) {
  if (Math.abs(angle) < (previous?.frame === front ? 0.85 : 0.45)) return front
  let best,
    distance = Infinity
  for (const row of rows) {
    const error = Math.abs(angle - row[axis])
    if (error < distance) {
      best = row
      distance = error
    }
  }
  // Hysteresis in degrees also protects the wider gaps across a blink.
  if (previous && previous !== best && previous.frame !== front) {
    const gap = Math.abs(previous[axis] - best[axis])
    if (Math.abs(angle - previous[axis]) < distance + Math.min(1, gap * 0.38)) return previous.frame
  }
  return best.frame
}

// The screen yaw in the tracker has a smaller range than the filmed
// silhouette. Its near-profile nose lies ~550 px off the mirror centre.
export const reliefGrid = { x: 78, y: 104 }
export const reliefYaw = (yaw) => yaw * ((1.32 * Math.PI) / 180)

// The two videos were shot at different distances. Fit the unexpressed
// lip seam, so the real change in width and opening of each expression
// survives registration. At grazing angles the hidden corner is unstable.
export function mouthFit(points, [left, upper, lower, right]) {
  const [a, b] = [points[7], points[8]]
  const dx = b[0] - a[0],
    dy = b[1] - a[1]
  const x = right[0] - left[0],
    y = right[1] - left[1]
  const angle = Math.atan2(dy, dx) - Math.atan2(y, x)
  const scale = clamp(Math.hypot(dx, dy) / Math.hypot(x, y), 0.56, 1.04)
  const height = clamp(0.825 + 0.16 * (scale - 0.825), 0.8, 0.86)
  return {
    x: (upper[0] + lower[0]) * 0.5,
    y: (upper[1] + lower[1]) * 0.5,
    scale,
    height,
    angle: clamp(angle, -0.105, 0.105),
  }
}
const clamp = (v, a, b) => Math.max(a, Math.min(b, v))

function rise(x) {
  const t = Math.max(0, Math.min(1, x))
  return t * t * (3 - 2 * t)
}

// Camera and slider both reach this point in control degrees. Keep unit
// response at rest, then smoothly compress the nod. The relief rotates
// 1.22° down or 1.4° up per source degree, so the full -20…+21 input
// produces about -9.6…+9.2° of rotation about the ears.
export function nodSourcePitch(pitch) {
  const scale = pitch < 0 ? 13 : 9.6
  return pitch / (1 + Math.abs(pitch) / scale)
}

// In the mirror take the photograph from the level turn at every pitch.
// The separate filmed nod moves the actor's torso and changes his gaze.
// Switching to it near centre makes the face drop as yaw crosses zero.
// The depth field and splats carry the nod independently of this lookup.
export const portraitReference = () => 0

export const reliefPitch = (pitch) => pitch * (((pitch > 0 ? 1.4 : 1.22) * Math.PI) / 180)

// Displacements on the midpoint grid are shared by both directions. Each
// edge connects two frames on the same calibrated branch of the take.
export function createHappyFlow(bytes, track, meta) {
  const header = 32
  const size = (reliefGrid.x + 1) * (reliefGrid.y + 1) * 2
  const source = Array.from(bytes.subarray(0, header), (v) => v.toString(16).padStart(2, '0')).join('')
  if (meta.source !== source || (bytes.length - header) % (4 + size))
    throw Error('El movimiento no corresponde a esta toma')
  const table = { yaw: [], pitch: [] }
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const isNod = (id) => id > front && id < 223
  for (let i = header; i < bytes.length; i += 4 + size) {
    const a = data.getUint16(i, true)
    const b = data.getUint16(i + 2, true)
    const axis = isNod(a) || isNod(b) ? 'pitch' : 'yaw'
    const path = table[axis]
    const from = a === front ? 0 : track[a]?.[axis]
    const to = b === front ? 0 : track[b]?.[axis]
    if (
      !meta.frames.includes(a) ||
      !meta.frames.includes(b) ||
      !(to > from) ||
      (path.length && path.at(-1).b !== a)
    )
      throw Error('Intervalo de movimiento inválido')
    path.push({ a, b, from, to, delta: new Int8Array(bytes.buffer, bytes.byteOffset + i + 4, size) })
  }
  for (const path of Object.values(table))
    if (!path.some((edge) => edge.a === front)) throw Error('Falta el frente de la toma')
  return (axis, angle, previous) => {
    const path = table[axis]
    const edge = path.find((edge) => edge.to >= angle) ?? path.at(-1)
    const t = Math.max(0, Math.min(1, (angle - edge.from) / (edge.to - edge.from)))
    // Hold the decoder on the nearer sample through small fluctuations.
    // UVs and the actual surface keep moving even inside this dead band.
    const reverse = t > (previous === edge.a ? 0.57 : previous === edge.b ? 0.43 : 0.5)
    return {
      frame: reverse ? edge.b : edge.a,
      mate: reverse ? edge.a : edge.b,
      weight: reverse ? 1 - t : t,
      direction: reverse ? -1 : 1,
      edge,
    }
  }
}

// Keep the physical pose separate from the photographic reference. Near
// frontal, take the filmed nod. Gradually bring the *reference* through
// neutral before selecting the horizontal take. The actor keeps both
// angles throughout. The depth surface supplies the missing rotation.
export function createHappyPose(track, referencePitch = (pitch) => pitch, flow) {
  const horizontal = samples(track, [...left, ...right], 'yaw')
  const vertical = samples(track, nod, 'pitch')
  const angles = { yaw: 0, pitch: 0 }
  let frame, previousAxis
  function select(yaw, pitch, dt = 1 / 60) {
    if (!Number.isFinite(yaw) || !Number.isFinite(pitch) || !(dt > 0)) return frame ?? front
    const step = frame == null ? Infinity : dt * 360
    const advance = (now, goal) => now + Math.max(-step, Math.min(step, goal - now))
    angles.yaw = advance(angles.yaw, Math.min(55, Math.max(-55, yaw)))
    angles.pitch = advance(angles.pitch, Math.min(21, Math.max(-20, pitch)))
    const x = angles.yaw
    const y = referencePitch(angles.pitch)
    // At a deep nod keep the real foreshortening of the nose and crown
    // for a wider arc about centre. A tiny pitch never steals a turn.
    // With the chin raised the filmed nod changes the underside of the
    // nose over ~200 px. Spread its exit and the pickup of the turn over
    // a wider arc. Neither branch changes the requested physical pose.
    const up = rise((y - 5) / 9)
    const span = (4.5 + 7.5 * rise((Math.abs(y) - 6) / 13)) * rise((Math.abs(y) - 2.5) / 3.5) + 2 * up
    const hold = 0.42 - 0.26 * up
    const nod = Math.abs(x) < span
    const axis = nod ? 'pitch' : 'yaw'
    const angle = nod
      ? y * rise((Math.abs(y) - 2.5) / 2.5) * (1 - rise((Math.abs(x) / span - hold) / (1 - hold)))
      : span
        ? x * rise((Math.abs(x) - span) / (Math.min(8, span) + 8 * up))
        : x
    const previous = dt < 1 && previousAxis === axis ? track[frame] : null
    select.interval = flow?.(axis, angle, previous?.frame)
    frame = select.interval?.frame ?? nearest(nod ? vertical : horizontal, axis, angle, previous)
    previousAxis = axis
    return frame
  }
  select.angles = angles
  return select
}
