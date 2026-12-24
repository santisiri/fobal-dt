import * as THREE from 'three'

// The inner rim in cabeza.py carries a distinct occlusion value. Identify
// the upper and lower rows by their direction of travel, not vertex numbers.
function lidRow(face, side, upper) {
  const { position, color } = face.geometry.attributes
  const blink = face.morphTargetDictionary[side < 0 ? 'blinkLeft' : 'blinkRight']
  const motion = face.geometry.morphAttributes.position[blink]
  const row = []
  for (let i = 0; i < position.count; i++) {
    const x = (position.getX(i) - 9) * side
    if (x < 62 || x > 134 || Math.abs(position.getY(i) - 246) > 20 || position.getZ(i) < 190) continue
    if (color.getX(i) > 0.35 || motion.getY(i) * (upper ? -1 : 1) < 1.6) continue
    row.push({ i, x, point: new THREE.Vector3() })
  }
  return row.sort((a, b) => a.x - b.x)
}

// A single batch of short tapered ribbons. Only sample the shared roots
// from the animated face, so that the tips can curl over the wet edge.
export function createLashes(face, findRow = lidRow) {
  const roots = [],
    strands = [],
    colors = [],
    triangles = []
  let seed = 317
  const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296
  const steps = 4
  for (const side of [-1, 1])
    for (const upper of [true, false]) {
      const row = findRow(face, side, upper)
      roots.push(...row)
      if (row.length < 2) continue
      const count = upper ? 82 : 37
      for (let i = 0; i < count; i++) {
        const u = (i + random()) / count
        const x = THREE.MathUtils.lerp(row[0].x, row[row.length - 1].x, u)
        const j = row.findIndex((r) => r.x >= x)
        const a = row[j - 1],
          b = row[j]
        const taper = 0.46 + 0.54 * Math.sin(Math.PI * u ** 1.27)
        const length = taper * (upper ? 12 + random() * 8 : 4 + random() * 6)
        const fan = (u - 0.24) * 0.88 + (random() - 0.5) * 0.39 + 0.083 * Math.sin(96 * u)
        const width = (upper ? 0.42 : 0.27) * (0.5 + 0.5 * random())
        const curl = (random() - 0.5) * 0.29
        const first = colors.length / 4
        strands.push({ a, b, f: (x - a.x) / (b.x - a.x), side, upper, length, fan, width, curl })
        for (let k = 0; k <= steps; k++) {
          const alpha = (upper ? 0.83 : 0.49) * (1 - 0.84 * (k / steps) ** 2)
          for (let s = 0; s < 2; s++) colors.push(0.009, 0.005, 0.003, alpha)
          const base = first + k * 2
          if (k) triangles.push(base - 2, base - 1, base, base, base - 1, base + 1)
        }
      }
    }
  const points = new THREE.BufferAttribute(new Float32Array((colors.length / 4) * 3), 3)
  points.setUsage(THREE.DynamicDrawUsage)
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', points)
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4))
  geo.setIndex(triangles)
  const lashes = new THREE.Mesh(
    geo,
    new THREE.MeshBasicMaterial({
      side: THREE.DoubleSide,
      transparent: true,
      vertexColors: true,
      depthWrite: false,
      forceSinglePass: true,
    }),
  )
  lashes.name = 'Pestañas'
  lashes.frustumCulled = false
  face.add(lashes)
  const base = new THREE.Vector3()
  return function update(left, right) {
    for (const r of roots) face.getVertexPosition(r.i, r.point)
    let n = 0
    for (const { a, b, f, side, upper, length, fan, width, curl } of strands) {
      base.lerpVectors(a.point, b.point, f)
      const shut = side < 0 ? left : right
      for (let k = 0; k <= steps; k++) {
        const t = k / steps,
          d = length * t
        const x = base.x + side * fan * d
        const y = base.y + d * (upper ? -0.23 + 0.58 * t + curl - 0.81 * shut : -0.56 - 0.25 * t + curl)
        const z = base.z + (upper ? 4.28 : 3.25) + d * (upper ? 1 - 0.25 * shut : 0.76)
        const radius = width * (1 - 0.95 * t)
        points.setXYZ(n++, x - radius, y, z)
        points.setXYZ(n++, x + radius, y, z)
      }
    }
    points.needsUpdate = true
  }
}
