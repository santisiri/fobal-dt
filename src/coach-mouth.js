import * as THREE from 'three'
import { createTongue, extensionJaw, hingeAngle } from './coach-tongue.js'

const { sin, cos, abs, pow, sign, max, min } = Math
const { smoothstep } = THREE.MathUtils

function volume(color, x, y, z, w, h, d, segments = 36) {
  const m = new THREE.Mesh(
    new THREE.SphereGeometry(1, segments, (segments * 2) / 3),
    new THREE.MeshLambertMaterial({ color }),
  )
  m.position.set(x, y, z)
  m.scale.set(w, h, d)
  return m
}

// Crown sections run from the biting edge towards the gum. The central
// incisors are flatter and broader, the canines turn away from the light.
// A whole arch shares one draw call. Bring the back teeth into shadow.
function arch(upper) {
  const geometry = new THREE.BufferGeometry()
  const positions = [],
    colors = [],
    indices = []
  const axis = upper ? 1 : -1
  const sections = [
    [0, 0.69, 0.21],
    [0.038, 0.9, 0.54],
    [0.15, 1, 0.86],
    [0.42, 1, 1],
    [0.76, 0.92, 0.94],
    [1, 0.8, 0.72],
  ]
  const segments = 16
  for (const side of [-1, 1]) {
    let x = 0
    for (const [k, width] of (upper ? [20, 16, 16, 14, 13] : [14.5, 14, 14, 13, 12]).entries()) {
      const center = (x + width / 2) * side
      const angle = center * 0.015 + [0.025, -0.044, 0.05, 0, 0][k]
      const base = (upper ? 39.5 : 38) + axis * ([0, 2.9, 1.1, 2.2, 3][k] + side * 0.46)
      const height = upper ? 25 : 21
      const depth = (upper ? 232 : 219) - 0.009 * center * center
      const first = positions.length / 3
      for (const [s, [fraction, r, d]] of sections.entries()) {
        for (let i = 0; i < segments; i++) {
          const a = (i * Math.PI * 2) / segments
          const across = sign(sin(a)) * pow(abs(sin(a)), k < 2 ? 0.64 : 0.82)
          const forward = sign(cos(a)) * pow(abs(cos(a)), 0.73)
          const dx = across * (width + 0.95) * 0.5 * r
          const dz = forward * d * 6.7 - 2 * (1 - fraction)
          const dy = axis * (height * fraction + across * across * (k === 2 ? 3.5 : 0.83) * (1 - fraction))
          positions.push(
            15 + center + dx * cos(angle) + dz * sin(angle),
            base + dy + dx * 0.052 * side,
            depth - dx * sin(angle) + dz * cos(angle),
          )
          const edge = 1 - 0.17 * abs(across) ** 4
          // The shadow of the lip crosses several teeth in one continuous
          // gradient. Keep the canines visible behind the raised corners.
          const lateral = smoothstep(abs(center + dx * cos(angle)), 9, 84)
          const gum = smoothstep(fraction, 0.08, 0.91)
          const shade = (1 - 0.94 * lateral) * edge * (1 - 0.84 * gum) * (0.83 + 0.17 * forward)
          colors.push(shade, shade * (0.92 - 0.12 * fraction), shade * (0.82 - 0.17 * fraction))
          if (!s) continue
          const p = first + (s - 1) * segments + i,
            q = first + (s - 1) * segments + ((i + 1) % segments)
          if (upper) indices.push(p, q, p + segments, p + segments, q, q + segments)
          else indices.push(q, p, p + segments, q, p + segments, q + segments)
        }
      }
      for (let i = 1; i < segments - 1; i++) {
        if (upper) indices.push(first, first + i + 1, first + i)
        else indices.push(first, first + i, first + i + 1)
      }
      x += width
    }
  }
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  // Inside the mouth, only diffuse room light reaches the back crowns.
  return new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ vertexColors: true }))
}

export function createMouth(head, tongueLight = 1) {
  const jaw = new THREE.Group(),
    mandible = new THREE.Group()
  jaw.name = 'Mandíbula'
  jaw.position.set(15, 165, 30)
  mandible.position.copy(jaw.position).negate()
  jaw.add(mandible)
  const top = arch(true),
    bottom = arch(false)
  const moveTongue = createTongue(mandible)
  mandible.add(bottom, volume(0x1d0807, 15, 14, 166, 70, 16, 46))
  // The cup extends behind both corners of the lips. At steep camera
  // angles the far cheek must occlude the beard on the outside of the face.
  const cavity = volume(0x39191b, 15, 24, 187, 99, 67, 52, 60)
  cavity.name = 'Interior de la boca'
  cavity.material.side = THREE.BackSide
  // The paired arches of the soft palate frame the throat. Extend only
  // the back wall so the far cheek still closes the mouth in profile.
  const wall = cavity.geometry.attributes.position
  const tint = []
  for (let i = 0; i < wall.count; i++) {
    const x = wall.getX(i),
      y = wall.getY(i),
      back = -wall.getZ(i)
    const arch =
      Math.exp(-(((abs(x) - 0.46 + y * 0.25 + y * y * 0.13) / 0.125) ** 2)) *
      smoothstep(back, 0.22, 0.8) *
      (1 - smoothstep(abs(y), 0.38, 0.8))
    const light = 0.21 + 0.56 * (1 - smoothstep(back, 0, 1)) + 0.48 * arch
    tint.push(light, light, light)
    wall.setZ(i, -back - 0.47 * smoothstep(back, 0, 1) + 0.14 * arch)
  }
  cavity.geometry.computeVertexNormals()
  cavity.geometry.setAttribute('color', new THREE.Float32BufferAttribute(tint, 3))
  cavity.material.vertexColors = true
  head.add(jaw, top, volume(0x301414, 15, 63, 165, 73, 19, 61), cavity)

  return function articulate(p, weight) {
    // A visible tongue can fool the lip tracker into reading a seal.
    // Clear the upper and lower teeth before the blade advances.
    const out = Number.isFinite(p.tongueOut) ? min(1, max(0, p.tongueOut)) : 0
    const part = smoothstep(out, 0.02, 0.26)
    const opening = p.jaw + (extensionJaw - p.jaw) * part
    const press = p.press * (1 - part)
    const close = max(
      p.mouthClose * (1 - part),
      smoothstep(press, 0.32, 0.66) * (1 - smoothstep(opening, 0.04, 0.23)),
    )
    const pucker = p.pucker * (1 - part)
    const funnel = p.funnel * (1 - part)
    const rounded = min(1, pucker + funnel * 0.83)
    const free = (1 - close) * (1 - 0.55 * press)
    const smile = 0.5 * (p.smileLeft + p.smileRight)
    const roundRoom = 1 - 0.61 * smile
    const spread = p.stretch * (1 - rounded) * (1 - part)
    const aperture = opening * free
    // A closed smile raises both lips. Only a visible opening lets the
    // centre of the upper lip lift independently and expose the incisors.
    const reveal = smoothstep(aperture, 0.015, 0.16) * smile
    const upperLip = free * min(1, p.upperLip + 0.16 * opening + 0.57 * reveal) * (1 - rounded * 0.75)
    const lowerLip = free * min(1, 0.51 * part * smile + p.lowerLip * (1 - part) + 0.1 * opening)
    const rollLower = min(p.rollLower * (1 - part), aperture * 6 + 0.04)
    // A spread vowel exposes the lower incisors without an equal descent
    // of the jaw. One full lip depression key travels 13 units, compared
    // with 65 at the hinge. Redistribute the motion without changing the gap.
    const release =
      min((1 - lowerLip) / 5, aperture * 0.47, 1 - opening, 0.46 * (p.lowerLip + spread)) *
      (1 - rounded) *
      (1 - part)
    const hinge = opening - release
    // Keep the jaw hinge in sync with the Blender key. A lip seal can
    // interrupt a vowel without pulling the incisors back up in one frame.
    const jawX = p.jawX * (1 - 0.73 * part)
    jaw.rotation.x = hinge * hingeAngle
    jaw.position.x = 15 + jawX * 25
    weight('jaw', hinge)
    weight('seal', hinge * close)
    weight('press', press)
    weight('upperLip', upperLip)
    weight('lowerLip', lowerLip + release * 5)
    weight('rollLower', rollLower)
    weight('rollUpper', min(p.rollUpper, aperture * 5 + 0.02))
    weight('stretch', spread)
    weight('pucker', pucker * roundRoom * (1 - 0.34 * funnel))
    weight('funnel', funnel * roundRoom * free * (1 - 0.36 * pucker))
    weight('jawX', jawX)
    weight('mouthX', p.mouthX * (1 - 0.38 * rounded) * (1 - 0.7 * part))

    const exposure = smoothstep(aperture + upperLip * 0.32 + spread * 0.07, 0.01, 0.26)
    const light = (0.19 + 0.81 * exposure) * (1 - 0.59 * rounded)
    top.material.color.setRGB(0.394 * light, 0.348 * light, 0.316 * light)
    bottom.material.color.setRGB(0.202 * light, 0.152 * light, 0.125 * light)
    moveTongue(aperture, hinge, spread, rounded, upperLip, rollLower, exposure * tongueLight, out, p.tongue)
    // Drive the surrounding tissue from the articulated lips, after contact
    // and rounding have limited the excursions of the two lip margins.
    return { aperture, close, spread, upperLip, rounded }
  }
}
