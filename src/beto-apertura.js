import {
  BufferGeometry,
  DoubleSide,
  DynamicDrawUsage,
  Float32BufferAttribute,
  Mesh,
  MeshBasicMaterial,
  MathUtils,
} from 'three'

// Connected edges of the GNM OpenXR v4 wet margin, from the midline
// through the landmarks in readLipWindow to the common mouth corner.
// The opposite half of the skin uses identical topology, 6128 ids later.
const upper = [
  12282, 4580, 4627, 4624, 4630, 4634, 4637, 4639, 4622, 4618, 4616, 4667, 4666, 4568, 4569, 5156,
]
const lower = [
  12280, 4577, 4646, 4647, 4661, 4660, 4659, 4658, 4657, 4656, 4655, 4698, 4694, 4693, 5157, 5156,
]
const margin = (ids) =>
  ids
    .slice(1)
    .reverse()
    .map((id) => id + 6128)
    .concat(ids)
const top = margin(upper)
const bottom = margin(lower)
const width = top.length
const bands = 12
const { smoothstep, lerp, clamp } = MathUtils

// The upper arcade is fixed to the skull in GNM. A laugh can pull the
// corners back past the canines. Sample the front of the real crowns once
// so that the photograph still covers them in that pose. Never advance
// the film at the wet borders or near the closing lower jaw.
function upperArch(geometry) {
  const rest = geometry.attributes.gnmRest
  const { start, count } = geometry.groups[1]
  const front = new Float32Array(64)
  for (const id of geometry.index.array.subarray(start, start + count)) {
    if (id < 15609 || rest.getY(id) < 40 || rest.getY(id) > 77) continue
    const x = rest.getX(id)
    const mid = Math.round((x + 112) / 4)
    for (let i = mid - 1; i <= mid + 1; i++) {
      if (i < 0 || i >= front.length || Math.abs(4 * i - 112 - x) > 3) continue
      front[i] = Math.max(front[i], rest.getZ(id))
    }
  }
  return (x) => {
    const u = clamp((x + 112) / 4, 0, front.length - 1)
    return lerp(front[Math.floor(u)], front[Math.ceil(u)], u % 1)
  }
}

export function createAperture(geometry) {
  const face = geometry.attributes.position
  const crown = upperArch(geometry)
  const surface = new BufferGeometry()
  const points = new Float32BufferAttribute(width * (bands + 1) * 3, 3).setUsage(DynamicDrawUsage)
  const uv = new Float32BufferAttribute(points.count * 2, 2)
  const triangles = []
  for (let row = 0; row <= bands; row++) {
    for (let col = 0; col < width; col++) {
      const i = row * width + col
      uv.setXY(i, col / (width - 1), row / bands)
      if (row === bands || col === width - 1) continue
      // Each corner tapers to a single point, with no zero-area faces.
      if (col !== 0) triangles.push(i, i + width, i + 1)
      if (col !== width - 2) triangles.push(i + 1, i + width, i + width + 1)
    }
  }
  surface.setIndex(triangles)
  surface.setAttribute('position', points)
  surface.setAttribute('uv', uv)
  const mesh = new Mesh(surface, new MeshBasicMaterial({ color: 0x381619, side: DoubleSide }))
  mesh.name = 'Beto · apertura de los labios'
  mesh.frustumCulled = false
  mesh.visible = false

  function update() {
    // The lips overlap slightly at rest, including a tiny positive gap
    // near each corner. Only the central opening can unseal the film.
    mesh.visible = face.getY(upper[0]) - face.getY(lower[0]) > 0.5
    if (!mesh.visible) return
    for (let i = 0; i < width; i++) {
      const a = top[i],
        b = bottom[i]
      const x = face.getX(a),
        y = face.getY(a),
        z = face.getZ(a)
      const dx = face.getX(b) - x,
        dy = face.getY(b) - y,
        dz = face.getZ(b) - z
      const depth = Math.min(2.5, Math.max(0, -dy * 0.045))
      for (let row = 0; row <= bands; row++) {
        // Close locally when the lips meet at one side. The top and
        // bottom of the film stay just behind the wet rim, with a shallow
        // concavity between them, in front of the dental arch.
        const t = dy < 0 ? row / bands : 0.5
        const bow = 4 * t * (1 - t)
        const px = x + t * dx,
          py = y + t * dy,
          pz = z + t * dz - 0.35 - depth * bow
        const protect = smoothstep(py, 23, 42) * smoothstep(y - py, 0, 8) * smoothstep(py - y - dy, 0, 8)
        const lift = protect * Math.max(0, crown(px) + 3 - pz)
        points.setXYZ(i + row * width, px, py, pz + lift)
      }
    }
    points.needsUpdate = true
    surface.computeVertexNormals()
  }
  return { mesh, update }
}
