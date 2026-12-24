import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

// The chain passes over the lip of the tracksuit and follows the uneven
// chest panels. Sample the actual fabric once, in jacket coordinates.
function drape(cloth, side) {
  const probe = new THREE.Raycaster(undefined, new THREE.Vector3(0, 0, -1))
  const path = []
  for (const [distance, y] of [
    [0, -257],
    [17, -251],
    [39, -243],
    [69, -226],
    [95, -202],
    [116, -177],
    [133, -148],
    [147, -125],
  ]) {
    const x = 14 + side * distance
    probe.ray.origin.set(x, y, 420)
    const surface = probe.intersectObject(cloth, false)[0].point
    // Leave the radius of one twisted link between its axis and the cloth.
    surface.z += 4.8
    path.push(surface)
  }
  // Turn back over the collar and disappear behind the sides of the neck.
  for (const [x, y, z] of [
    [155, -111, 143],
    [157, -99, 127],
    [159, -86, 95],
    [173, -67, 57],
    [183, -49, 14],
    [174, -34, -32],
    [155, -28, -66],
  ]) {
    path.push(new THREE.Vector3(6 + side * x, y, z))
  }
  return new THREE.CatmullRomCurve3(path)
}

// Stretch only the straight portion of an oval link to keep the wire round.
function makeLink(pitch) {
  const link = new THREE.TorusGeometry(2.83, 1.21, 6, 14)
  const p = link.attributes.position
  for (let j = 0; j < p.count; j++) {
    const x = p.getX(j)
    p.setX(j, x + Math.sign(x) * (pitch / 2 + 1.21 - 2.83))
  }
  return link
}

// The origin is the link holding the bail. Turn a solid blank with a rolled
// edge, then add a darkened stamp for Atlético Sur's founding year.
function makeMedal(gold) {
  const profile = [
    [0, -7.6],
    [10.8, -7.6],
    [13, -6.8],
    [14.5, -4.6],
    [14.5, 3.6],
    [13.9, 5],
    [12.9, 5.8],
    [12.1, 5.4],
    [11.6, 4.1],
    [10.8, 4.1],
    [10.5, 4.8],
    [10, 4.8],
    [9.6, 4],
    [0, 4],
  ].map(([r, z]) => new THREE.Vector2(r, z))
  const disc = new THREE.LatheGeometry(profile, 56).rotateX(Math.PI / 2)
  const bail = new THREE.TorusGeometry(4.25, 1.4, 8, 24)
    .scale(1, 1.75, 1)
    .rotateX(-0.33)
    .translate(0, 21, -6)
  function stamp(points) {
    const stroke = new THREE.CatmullRomCurve3(points.map(([x, y]) => new THREE.Vector3(x, y, 4)))
    return new THREE.TubeGeometry(stroke, 32, 1.14, 8, false)
  }
  const three = stamp([
    [-7.8, 3.4],
    [-6.2, 5.1],
    [-3.2, 5.2],
    [-1.6, 3.5],
    [-2, 1.4],
    [-4.8, 0.2],
    [-2, -0.8],
    [-1.4, -3.2],
    [-3.5, -5.3],
    [-6.3, -5],
    [-8, -3.4],
  ])
  const two = stamp([
    [1.4, 3],
    [2.6, 4.9],
    [5.2, 5.4],
    [7.5, 4.1],
    [7.7, 1.9],
    [5.9, -0.3],
    [2.4, -3.1],
    [1.6, -5],
    [3.3, -5.1],
    [8, -5.1],
  ])
  const geometry = mergeGeometries([disc, bail, three, two]).translate(0, -30, 9)
  const color = new THREE.BufferAttribute(
    new Float32Array(geometry.attributes.position.count * 3).fill(1),
    3,
  )
  for (let i = disc.attributes.position.count + bail.attributes.position.count; i < color.count; i++) {
    color.setXYZ(i, 0.09, 0.046, 0.026)
  }
  geometry.setAttribute('color', color)
  const material = gold.clone()
  material.vertexColors = true
  const medal = new THREE.Mesh(geometry, material)
  medal.name = 'Medalla del 32'
  medal.position.set(14, -257, 221)
  medal.castShadow = medal.receiveShadow = true
  return medal
}

// A tap displaces the pendant sideways and briefly lifts it off the cloth.
// Evaluate from elapsed time so a second tap, replay or pause needs no timer.
export function moveMedal(chain, age, side) {
  const medal = chain?.getObjectByName('Medalla del 32')
  if (!medal) return
  const swing =
    age > 0 && age < 0.76 ? (side === 'left' ? -1 : 1) * Math.exp(-6.9 * age) * Math.sin(20.67 * age) : 0
  const lift = swing * swing
  medal.rotation.set(-0.24 * lift, 0.36 * swing, 0.43 * swing, 'ZXY')
  medal.material.roughness = chain.material.roughness - 0.18 * lift
  medal.material.emissiveIntensity = chain.material.emissiveIntensity + 1.3 * lift
}

export function createChain(cloth) {
  const parts = []
  const links = { 8: makeLink(8), 16: makeLink(16) }
  for (const side of [-1, 1]) {
    const path = drape(cloth, side)
    const length = path.getLength()
    let distance = 0
    for (let i = 0; distance < length; i++) {
      // Alternate three short links with one longer one. Each wire passes
      // inside its neighbours, which lie on a different slant.
      const pitch = i % 4 === 2 ? 16 : 8
      const t = Math.min(1, (distance + pitch / 2) / length)
      const center = path.getPointAt(t)
      const axis = path.getTangentAt(t)
      const slant = (i % 2 ? -1.07 : 0.26) + 0.12 * Math.sin(i * 2.3 + side)
      const across = new THREE.Vector3(center.x / 245, 0.14, 1)
        .cross(axis)
        .normalize()
        .applyAxisAngle(axis, slant)
      const basis = new THREE.Matrix4().makeBasis(
        axis,
        across,
        new THREE.Vector3().crossVectors(axis, across),
      )
      const link = new THREE.BufferGeometry().copy(links[pitch])
      parts.push(link.applyMatrix4(basis.setPosition(center)))
      distance += pitch
    }
  }

  const gold = new THREE.MeshStandardMaterial({
    color: 0xffcf78,
    roughness: 0.32,
    metalness: 0.54,
    emissive: 0x70400b,
    emissiveIntensity: 0.21,
  })
  const chain = new THREE.Mesh(mergeGeometries(parts), gold)
  chain.name = 'Cadena y medalla'
  chain.castShadow = chain.receiveShadow = true
  chain.add(makeMedal(gold))
  return chain
}
