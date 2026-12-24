import { BufferGeometry, Float32BufferAttribute, DynamicDrawUsage } from 'three'

// The 32 crowns are connected through the gingiva. Flood just the enamel
// region of the original mesh. Each crown gets an axis along its own
// dental arch and a height measured from its cutting edge, independent of
// jaw motion. The signed ordinal runs from ±1 at centre to ±8 at the back.
function crownFrames(source, original, rings) {
  const { gnmRest: p, color } = source.attributes
  const enamel = original.map((id) => color.getY(id) >= 0.58 * color.getX(id))
  const owner = new Array(original.length)
  const arches = [[], []]
  for (const [i, id] of original.entries()) {
    if (!enamel[i] || owner[i]) continue
    const crown = { vertices: [i], x: 0, z: 0 }
    owner[i] = crown
    const lower = id < 14676
    for (const j of crown.vertices) {
      crown.x += p.getX(original[j])
      crown.z += p.getZ(original[j])
      for (const k of rings[j])
        if (enamel[k] && !owner[k]) {
          owner[k] = crown
          crown.vertices.push(k)
        }
    }
    crown.x /= crown.vertices.length
    crown.z /= crown.vertices.length
    arches[Number(lower)].push(crown)
  }
  for (const [lower, arch] of arches.entries()) {
    // Angles avoid ambiguous left/right order at the rear molars.
    const angle = (c) => Math.atan2(c.x - 14, c.z - 110)
    arch.sort((a, b) => angle(a) - angle(b))
    for (const [i, c] of arch.entries()) {
      const left = arch[Math.max(0, i - 1)],
        right = arch[Math.min(arch.length - 1, i + 1)]
      const a = Math.atan2(right.z - left.z, right.x - left.x)
      const tangent = (id) => Math.cos(a) * p.getX(id) + Math.sin(a) * p.getZ(id)
      // The buccal axis turns with the arch. A fissure on the top of a
      // molar must stay between cusps as the coach turns his head.
      const buccal = (id) => -Math.sin(a) * p.getX(id) + Math.cos(a) * p.getZ(id)
      const height = (id) => (lower ? -p.getY(id) : p.getY(id))
      const ids = c.vertices.map((j) => original[j])
      const xs = ids.map(tangent)
      const zs = ids.map(buccal)
      const min = Math.min(...xs),
        max = Math.max(...xs),
        inside = Math.min(...zs),
        outside = Math.max(...zs)
      const tip = Math.min(...ids.map(height))
      const length = Math.max(...ids.map(height)) - tip
      const ordinal = i < 8 ? i - 8 : i - 7
      c.sample = (id) => [
        (2 * tangent(id) - min - max) / Math.max(1, max - min),
        height(id) - tip,
        ordinal,
        (2 * buccal(id) - inside - outside) / Math.max(1, outside - inside),
        length,
      ]
    }
  }
  return { owner, enamel }
}

// One Loop subdivision step on the oral group only. Store a sparse stencil
// once. The face, its splat anchors, and the tracked jaw remain unchanged.
export function softArch(source) {
  const previous = source.attributes.crownFrame
  const { start, count } = previous ? { start: 0, count: source.index.count } : source.groups[1]
  const triangles = source.index.array.subarray(start, start + count)
  const original = [...new Set(triangles)]
  const index = new Map(original.map((id, i) => [id, i]))
  const rings = original.map(() => new Set())
  const edges = new Map(),
    split = []
  const edge = (a, b, c) => {
    rings[a].add(b)
    rings[b].add(a)
    const k = Math.min(a, b) * original.length + Math.max(a, b)
    if (!edges.has(k)) edges.set(k, { a, b, opposite: [], id: original.length + edges.size })
    const e = edges.get(k)
    e.opposite.push(c)
    return e.id
  }
  for (let i = 0; i < triangles.length; i += 3) {
    const a = index.get(triangles[i]),
      b = index.get(triangles[i + 1]),
      c = index.get(triangles[i + 2])
    // The extra macro step is limited to the dental arches. The tongue
    // already has sufficient density for the broad surface of the dorsum.
    if (previous && source.attributes.oralKind.getX(triangles[i])) {
      split.push(a, b, c)
      continue
    }
    const ab = edge(a, b, c),
      bc = edge(b, c, a),
      ca = edge(c, a, b)
    split.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca)
  }
  const indices = [],
    weights = [],
    rows = [0],
    kinds = []
  function add(i, w) {
    indices.push(3 * original[i])
    weights.push(w)
  }
  function end(i) {
    rows.push(weights.length)
    const id = original[i]
    if (previous) kinds.push(source.attributes.oralKind.getX(id), source.attributes.oralKind.getY(id))
    else kinds.push(Number(id >= 14676 && id < 15609), Number(id < 14676))
  }
  for (const [i, ring] of rings.entries()) {
    const beta = !ring.size ? 0 : ring.size === 3 ? 3 / 16 : 3 / (8 * ring.size)
    add(i, 1 - beta * ring.size)
    for (const j of ring) add(j, beta)
    end(i)
  }
  for (const { a, b, opposite } of edges.values()) {
    const half = opposite.length === 2 ? 3 / 8 : 1 / 2
    add(a, half)
    add(b, half)
    if (opposite.length === 2) for (const j of opposite) add(j, 1 / 8)
    end(a)
  }
  const geo = new BufferGeometry()
  geo.setIndex(split)
  geo.setAttribute('oralKind', new Float32BufferAttribute(kinds, 2))
  const offsets = Uint32Array.from(rows),
    ids = Uint32Array.from(indices),
    factors = Float32Array.from(weights)
  // Vertices on the upper arch never move relative to the skull. A few
  // contiguous runs cover both the lower jaw and the tongue in each pass.
  const full = [0, offsets.length - 1]
  const moving = []
  let active = false
  for (let i = 0; i < offsets.length - 1; i++) {
    const mobile = Boolean(kinds[2 * i] || kinds[2 * i + 1])
    if (mobile !== active) moving.push(i)
    active = mobile
  }
  if (active) moving.push(offsets.length - 1)
  function channel(name, dynamic = false) {
    const input = source.attributes[name].array
    const dst = new Float32BufferAttribute((rows.length - 1) * 3, 3)
    if (dynamic) dst.setUsage(DynamicDrawUsage)
    geo.setAttribute(name, dst)
    const data = dst.array
    // Upper jaw positions and normals are rigid in head space. The first
    // draw uploads those too, subsequent frames only update moving tissue.
    // The initial stencil may be built before GNM computes oral normals.
    // Don't cache the neutral zero normals during shader warm-up.
    const upper = 3 * original.findIndex((_, i) => !kinds[2 * i] && !kinds[2 * i + 1])
    let initialized = false
    const update = () => {
      const runs = initialized ? moving : full
      dst.clearUpdateRanges()
      for (let r = 0; r < runs.length; r += 2) {
        const from = runs[r],
          to = runs[r + 1]
        if (initialized && runs.length <= 20) dst.addUpdateRange(from * 3, (to - from) * 3)
        for (let i = from; i < to; i++) {
          let x = 0,
            y = 0,
            z = 0
          for (let k = offsets[i]; k < offsets[i + 1]; k++) {
            const j = ids[k],
              w = factors[k]
            x += w * input[j]
            y += w * input[j + 1]
            z += w * input[j + 2]
          }
          data[i * 3] = x
          data[i * 3 + 1] = y
          data[i * 3 + 2] = z
        }
      }
      initialized = name !== 'normal' || Math.hypot(data[upper], data[upper + 1], data[upper + 2]) > 0.01
      dst.needsUpdate = true
    }
    update()
    return update
  }
  channel('gnmRest')
  channel('color')
  // Extend each chart a short distance into the gum. Preserve a continuous
  // enamel fraction through the subdivision stencil instead of thresholding
  // a per-vertex tint, which leaves a jagged gum line at high magnification.
  const atlas = new Float32BufferAttribute((rows.length - 1) * 4, 4)
  const surface = new Float32BufferAttribute((rows.length - 1) * 2, 2)
  if (previous) {
    const prior = source.attributes.crownSurface
    // Preserve the crown index at chart boundaries. Blending the ID here
    // would put a bright streak of the adjacent incisor across the gum.
    for (let i = 0; i < offsets.length - 1; i++) {
      let u = 0,
        v = 0,
        depth = 0,
        length = 0,
        amount = 0,
        ordinal = 0,
        best = 0
      for (let k = offsets[i]; k < offsets[i + 1]; k++) {
        const j = ids[k] / 3,
          w = factors[k],
          part = w * previous.getZ(j)
        if (part > best) {
          ordinal = previous.getW(j)
          best = part
        }
        u += w * previous.getX(j)
        v += w * previous.getY(j)
        depth += w * prior.getX(j)
        length += w * prior.getY(j)
        amount += part
      }
      atlas.setXYZW(i, u, v, amount, ordinal)
      surface.setXY(i, depth, length)
    }
  } else {
    const { owner, enamel } = crownFrames(source, original, rings)
    const localIndex = ids.map((id) => index.get(id / 3))
    for (let i = 0; i < offsets.length - 1; i++) {
      let amount = 0,
        major = 0,
        crown
      for (let k = offsets[i]; k < offsets[i + 1]; k++) {
        const j = localIndex[k]
        if (!enamel[j]) continue
        amount += factors[k]
        if (factors[k] > major) {
          major = factors[k]
          crown = owner[j]
        }
      }
      if (!crown) continue
      let u = 0,
        v = 0,
        depth = 0,
        length = 0,
        ordinal
      for (let k = offsets[i]; k < offsets[i + 1]; k++) {
        const point = crown.sample(ids[k] / 3)
        u += factors[k] * point[0]
        v += factors[k] * point[1]
        ordinal = point[2]
        depth += factors[k] * point[3]
        length += factors[k] * point[4]
      }
      atlas.setXYZW(i, u, v, amount, ordinal)
      surface.setXY(i, depth, length)
    }
  }
  geo.setAttribute('crownFrame', atlas)
  geo.setAttribute('crownSurface', surface)
  const positions = channel('position', true),
    normals = channel('normal', true)
  return {
    geometry: geo,
    update() {
      positions()
      normals()
    },
  }
}
