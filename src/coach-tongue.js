import * as THREE from 'three'

const { sin, cos, PI, max, exp } = Math
const { smoothstep, clamp, lerp } = THREE.MathUtils
export const extensionJaw = 0.61
export const hingeAngle = 0.292

// Keep the fine relief in the tongue's rest coordinates. Mipmaps let the
// highlights merge into a soft sheen at the distance of the mirror.
function papillae() {
  const size = 128
  const samples = new Uint8Array(size * size * 4)
  let seed = 317
  for (let i = 0; i < samples.length; i += 4) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    const relief = seed >>> 24
    const blotch = relief > 217 ? 14 : 0
    samples[i] = 204 + Math.floor(relief * 0.18)
    samples[i + 1] = samples[i] - blotch
    samples[i + 2] = samples[i] - blotch
    samples[i + 3] = 255
  }
  const map = new THREE.DataTexture(samples, size, size)
  map.generateMipmaps = true
  map.minFilter = THREE.LinearMipmapLinearFilter
  map.magFilter = THREE.LinearFilter
  map.needsUpdate = true
  return map
}

// Build transverse rings from the root to the rounded tip. The dorsal
// groove runs between the lateral ridges and softens near the tip. Give
// the blade and the body independent targets with matching normals.
function anatomy() {
  const rings = 34,
    sides = 40
  const base = [],
    arch = [],
    curl = [],
    root = [],
    raised = [],
    peek = [],
    reach = [],
    colors = [],
    uv = [],
    indices = []
  const clear = [
    [raised, 178],
    [peek, 270],
    [reach, 302],
  ]
  const axis = extensionJaw * hingeAngle
  const elevation = cos(axis),
    depthShift = sin(axis)
  for (let j = 0; j <= rings; j++) {
    const t = (PI * j) / rings
    const s = (1 - cos(t)) / 2
    const radius = j === rings ? 0 : sin(t)
    const width = 59 * radius ** 0.81 * (1 + 0.13 * cos(t))
    const count = j === 0 || j === rings ? 1 : sides
    const first = base.length / 3
    for (let i = 0; i < count; i++) {
      const a = (2 * PI * i) / sides
      const u = sin(a),
        v = cos(a)
      const x = u * width
      const z = 110 + 94 * s
      const furrow = exp(-((x * 0.13 + 0.31 * sin(7 * s)) ** 2)) * max(0, v) * radius
      const y = 18 + 12 * s + 19 * v * radius ** 0.72 - 2.3 * furrow + 0.026 * x
      const blade = smoothstep(s, 0.42, 1)
      const height = 1 - 0.00019 * x * x
      base.push(x, y, z)
      arch.push(x, y + 5.1 * height * radius, z + 2.2 * radius ** 2)
      curl.push(x * (1 - 0.06 * blade), y + 11.5 * height * blade, z + 3.5 * blade)
      // The rear dorsum remains near the throat while the lower jaw
      // descends. Round its shoulders down into the floor of the mouth.
      const anchor = radius * (1 - smoothstep(s, 0.24, 0.76)) * height
      root.push(x * (1 + 0.11 * anchor), y + 25 * anchor, z + 23 * anchor)
      // The blade first clears the lower incisors, then slides through
      // the aperture. Only the part beyond the wet lip turns down. Sculpt
      // in skull coordinates and undo the hinge at the extended pose.
      const narrow = smoothstep(s, 0.12, 0.52)
      const cross = (1 - smoothstep(s, 0.81, 1)) ** 0.29
      const bladeX = x * (1 - narrow * (0.35 - 0.19 * smoothstep(s, 0.57, 0.89)))
      for (const [target, length] of clear) {
        const depth = 100 + s * (length - 100)
        const q = clamp((depth - 232) / 76, 0, 1)
        const turn = q * q * (1.4 - 0.4 * q)
        const high = 21.8 - 47 * turn + v * cross * (11.2 - 4.2 * turn) - 2.2 * furrow + 0.026 * bladeX
        const forward = depth + (12 * v * cross - 4.5 * furrow) * smoothstep(depth, 233, 297)
        const raise = 165 + (high - 165) * elevation + (forward - 30) * depthShift
        const advance = 30 + (forward - 30) * elevation - (high - 165) * depthShift
        target.push(bladeX, lerp(y, raise, narrow), lerp(z, advance, narrow))
      }
      uv.push(0.5 + x / 128, t / PI)
      const light =
        (0.072 + 0.41 * smoothstep(s, 0.14, 0.76) + 0.5 * smoothstep(s, 0.56, 0.98)) *
        (1 - 0.57 * u * u) *
        (1 - 0.32 * furrow)
      colors.push(light, light * (0.88 + 0.12 * s), light)
      const p = first + i,
        q = first + ((i + 1) % sides)
      if (j === 1) indices.push(0, p, q)
      else if (j > 1 && j < rings) indices.push(p - sides, p, q, q, q - sides, p - sides)
    }
    if (j === rings) {
      for (let i = 0; i < sides; i++)
        indices.push(first - sides + i, first, first - sides + ((i + 1) % sides))
    }
  }
  const shape = (vertices) => {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3))
    geometry.setIndex(indices)
    geometry.computeVertexNormals()
    return geometry
  }
  const geometry = shape(base)
  const targets = [shape(arch), shape(curl), shape(root), shape(raised), shape(peek), shape(reach)]
  for (const key of ['position', 'normal'])
    geometry.morphAttributes[key] = targets.map((g) => g.attributes[key])
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  return geometry
}

export function createTongue(mandible) {
  const texture = papillae()
  const material = new THREE.MeshPhongMaterial({
    vertexColors: true,
    map: texture,
    bumpMap: texture,
    bumpScale: 1.3,
    shininess: 34,
  })
  const tongue = new THREE.Mesh(anatomy(), material)
  tongue.name = 'Lengua'
  tongue.position.x = 15
  mandible.add(tongue)
  const flesh = new THREE.Color(0xad5657)
  const wet = new THREE.Color(0x503b38)
  return function update(
    aperture,
    hinge,
    spread,
    rounded,
    upperLip,
    rollLower,
    exposure,
    out,
    contact = 0,
  ) {
    // Infer an articulatory pose from the measured lips. Front vowels
    // raise the body, while rounding withdraws the blade behind the teeth.
    const room = smoothstep(hinge, 0.04, 0.37)
    const front = clamp(1.1 * spread + 0.82 * rollLower + 0.24 * upperLip, 0, 1)
    const lift = room * (1 - 0.58 * rounded)
    const up = smoothstep(out, 0.04, 0.28)
    const advance = smoothstep(out, 0.28, 0.62)
    const extend = smoothstep(out, 0.62, 1)
    const weights = tongue.morphTargetInfluences
    weights[0] = lift * (0.88 + 0.12 * front) * (1 - up)
    // For a spoken L, T or D the blade lifts behind the incisors without
    // pushing the tongue through the lips or overriding the jaw hinge.
    const tap = clamp(contact, 0, 1) * smoothstep(aperture, 0.012, 0.096)
    weights[1] = lerp(lift * (0.38 + 0.62 * front), 1, tap) * (1 - up)
    weights[2] = hinge * smoothstep(hinge, 0, 0.87) * (1 - up)
    weights[3] = up - advance
    weights[4] = advance - extend
    weights[5] = extend
    tongue.position.z = -10 * rounded * (1 - up)
    const light = exposure * (1 - 0.32 * rounded) * (0.65 + 0.35 * room) + 0.025 * advance
    material.color.copy(flesh).multiplyScalar(0.2 + 0.8 * light)
    material.specular
      .copy(wet)
      .multiplyScalar(light * smoothstep(aperture, 0.1, 0.48) * (1 - 0.78 * smoothstep(hinge, 0.62, 1)))
  }
}
