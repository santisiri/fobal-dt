import { createHair } from './coach-hair.js'
import { sculptAscenso } from './coach-ascenso.js'
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { createEye, updateEye } from './coach-eyes.js'
import { createFixation } from './coach-gaze.js'
import { createBrows } from './coach-brows.js'
import { createLashes } from './coach-lashes.js'
import { createBeard } from './coach-beard.js'
import { coachMotion } from './coach-motion.js'
import { createSkin } from './coach-skin.js'
import { createMouth } from './coach-mouth.js'
import { createJacket } from './jacket.js'
import { moveMedal } from './coach-chain.js'
import { createHand } from './coach-hand.js'
import { betoLayers } from './beto-versions.js'

const { abs, sin, cos, PI, max, min } = Math
const { clamp, smoothstep, lerp } = THREE.MathUtils
const size = 1254

// Rows of circles around the skull or the neck. The first and last column
// have distinct UVs, so the texture seam can stay behind the head.
function loft(rows, count, sample, material) {
  const p = [],
    uv = [],
    rgb = [],
    triangles = []
  rows.forEach((row, j) => {
    for (let i = 0; i <= count; i++) {
      const [x, y, z, u, v, shade] = sample(row, i / count)
      const a = p.length / 3
      if (i && j) {
        const b = a - count - 1
        triangles.push(b - 1, a - 1, a, b - 1, a, b)
      }
      p.push(x, y, z)
      uv.push(u / size, 1 - v / size)
      rgb.push(shade, shade, shade)
    }
  })
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  geo.setAttribute('color', new THREE.Float32BufferAttribute(rgb, 3))
  geo.setIndex(triangles)
  geo.computeVertexNormals()
  return new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, ...material }))
}

function neck(photo, reference) {
  // Height, width, forward and rear depth, light under the jaw. The nape
  // continues up inside the skull while the throat recedes below the chin.
  const crossSections = [
    [145, 132, 120, 179, 0.11],
    [95, 154, 125, 193, 0.1],
    [64, 158, 133, 192, 0.11],
    [35, 160, 136, 186, 0.125],
    [4, 162, 140, 181, 0.17],
    [-34, 163, 146, 176, 0.25],
    [-64, 164, 149, 172, 0.34],
    [-89, 166, 151, 168, 0.43],
    [-113, 170, 153, 164, 0.54],
    [-138, 175, 155, 162, 0.62],
    [-219, 181, 158, 158, 0.36],
    [-307, 183, 157, 157, 0.23],
  ]
  const segments = 60
  const mesh = loft(
    crossSections,
    segments,
    ([y, r, d, back, shade], t) => {
      const a = 2 * PI * t
      const tendon = abs(sin(a)) - 0.38 - 0.52 * smoothstep(y, -191, 67)
      const muscle = 11 * Math.exp(-tendon * tendon * 59) * smoothstep(cos(a), -0.04, 0.42)
      const recess = 58 * smoothstep(y, -86, 56) * max(0, cos(a))
      const z = (lerp(d, back, smoothstep(-cos(a), 0, 0.74)) + muscle) * cos(a) - recess
      const shadow = 1 - 0.55 * max(0, cos(a)) ** 2 * Math.exp(-(((y + 66) / 64) ** 2))
      const underEar = smoothstep(y, -66, 57) * (1 - smoothstep(cos(a), 0.2, 0.8))
      const v = 704 - y * 0.21 + 31 * underEar
      if (reference) {
        const radius = r + 20 * smoothstep(y, -192, -38)
        const u = 280 + 59 * sin(a)
        const row = clamp(398 - 0.203 * y - 8 * sin(a) ** 2, 383, 434)
        return [
          6 + sin(a) * (radius + muscle),
          y,
          z,
          (size * u) / 554,
          size * (1 - row / 554),
          shade * shadow * 1.24,
        ]
      }
      return [6 + sin(a) * (r + muscle), y, z, 764 + 39 * sin(a), v, shade * shadow]
    },
    { map: reference || photo, roughness: 0.78 },
  )
  mesh.name = 'Cuello del DT'
  // Twist the upper rings with the skull, keeping the base in the jacket.
  const geometry = mesh.geometry
  const position = geometry.attributes.position
  const rest = position.array.slice()
  const v = new THREE.Vector3()
  const rotation = new THREE.Euler(0, 0, 0, 'YXZ')
  const turn = new THREE.Quaternion()
  function update(yaw, pitch, roll, offset, jaw, profile) {
    const frontX = sin(yaw),
      frontZ = cos(yaw)
    // The jaw hinge sweeps backwards as the mouth opens. Compress only
    // the tissue under it, along the turned face's forward direction.
    const tuck = 44 * jaw + 22 * smoothstep(pitch, 0, 0.39)
    for (let row = 0; row < crossSections.length; row++) {
      const [y] = crossSections[row]
      const follow = smoothstep(y, -171, 109)
      const bend = smoothstep(y, -57, 127)
      const compression = tuck * smoothstep(y, -225, -136)
      rotation.set(pitch * follow * 0.61, yaw * follow * 0.88, -roll * follow * 0.62)
      turn.setFromEuler(rotation)
      for (let col = 0; col <= segments; col++) {
        const i = row * (segments + 1) + col
        v.fromArray(rest, i * 3)
        v.y -= 149
        v.applyQuaternion(turn)
        const facing = (v.x - 6) * frontX + v.z * frontZ
        const recess = compression * smoothstep(facing, 0, 150)
        v.addScaledVector(offset, bend)
        position.setXYZ(i, v.x - recess * frontX, v.y + 149, v.z - recess * frontZ)
      }
    }
    profile?.deform()
    position.needsUpdate = true
    geometry.computeVertexNormals()
  }
  return { mesh, update }
}

function ellipsoid(color, x, y, z, w, h, d) {
  const m = new THREE.Mesh(
    new THREE.SphereGeometry(1, 32, 20),
    new THREE.MeshStandardMaterial({ color, roughness: 0.75 }),
  )
  m.scale.set(w, h, d)
  m.position.set(x, y, z)
  return m
}

export async function createCoach(photo, ascenso = false, gnm = false, gaussians = false, portrait = null) {
  const root = import.meta.env.BASE_URL + 'art/'
  const [gltf, reference, hand, makeGnm, fitHair, project] = await Promise.all([
    new GLTFLoader().loadAsync(root + 'tecnico.glb'),
    ascenso ? new THREE.TextureLoader().loadAsync(root + 'tecnico-ascenso.jpg') : null,
    ascenso
      ? new GLTFLoader().loadAsync(root + 'mano.glb').catch((err) => {
          console.warn('No se pudo cargar la mano del DT.', err)
          return null
        })
      : null,
    gnm ? import('./beto-gnm.js').then((m) => m.loadBetoGnm(gaussians)) : null,
    gaussians ? import('./beto-pelo.js').then((m) => m.loadHair(gaussians)) : null,
    portrait ? import('./beto-escena.js').then((m) => m.preparePortrait(portrait)) : null,
  ])
  if (reference) {
    reference.colorSpace = THREE.SRGBColorSpace
    reference.flipY = false
  }
  return assembleCoach(gltf, photo, reference, hand, makeGnm, fitHair, project)
}

export function assembleCoach(gltf, photo, reference, hand, makeGnm, fitHair, project) {
  const face = gltf.scene.getObjectByName('Tecnico')
  const base = face.geometry
  base.userData.shapeKeys = face.morphTargetDictionary
  const ascenso = !!reference
  if (ascenso) {
    face.geometry = face.geometry.clone()
    sculptAscenso(face.geometry)
  }
  face.morphTargetInfluences.fill(0)
  const expression = new THREE.Vector4()
  const skin = createSkin(photo, expression, reference)
  face.material = skin.material
  const mesh = new THREE.Group(),
    pivot = new THREE.Group(),
    head = new THREE.Group()
  mesh.name = 'DT · Atlético Sur'
  pivot.position.set(9, 149, 0)
  head.position.copy(pivot.position).negate()
  pivot.add(head)
  const eyes = [createEye(-1), createEye(1)]
  const fixation = createFixation(eyes, pivot)
  const brows = createBrows(face, ascenso)
  const lashes = createLashes(face)
  const beard = createBeard(face, ascenso)
  const lastBlink = [-Infinity, -Infinity]
  const crown = createHair(photo, face, ascenso)
  head.add(face, crown.shell, ...eyes)
  const articulate = createMouth(head)
  for (const eye of eyes) head.add(ellipsoid(0x321b14, eye.position.x, 246, 168, 62, 44, 43))
  const prior = head.children.filter((obj) => obj !== crown.shell)
  const variant = makeGnm?.(face, eyes)
  const { mesh: throat, update: turnNeck } = neck(photo, reference)
  const mounted = project?.(variant.root, crown.shell, throat)
  const take = mounted?.take
  const profile = mounted?.neck ?? variant?.gaussians?.neck(throat)
  const setHair = variant?.gaussians && fitHair?.(crown.shell, variant.root.children[0])
  function setGnm(enabled, splats = false) {
    if (!variant) return
    if (take) {
      const filmed = enabled && splats === 'happywan'
      pivot.visible = throat.visible = !filmed
      take.setEnabled(filmed)
      if (filmed) {
        mounted.setEnabled(false)
        return 'happywan'
      }
    }
    for (const item of prior) item.visible = !enabled
    variant.root.visible = enabled
    if (mounted) return mounted.setEnabled(enabled && splats === 'vivo')
    const active = variant.gaussians?.setEnabled(enabled && splats) ?? false
    profile?.setEnabled(Boolean(active))
    const groom = betoLayers(active).macro ? 'macro' : active
    setHair?.(
      groom === 'macro' || groom === 'detalle' ? groom : typeof groom === 'string' ? 'retrato' : groom,
    )
    return active
  }
  if (variant) {
    head.add(variant.root)
    setGnm(true)
  }
  const jacket = createJacket(photo, ascenso, Boolean(take?.attachNeck))
  take?.attachNeck(throat, jacket)
  const chain = jacket.getObjectByName('Cadena y medalla')
  // Keep a handle to the source mesh before the wrist takes ownership.
  const handModel = hand?.scene.getObjectByName('ManoBeto')
  const arm = chain && hand ? createHand(hand, photo) : null
  const second = arm?.duplicate()
  const cloth = jacket.getObjectByName('Cuello, hombros y escudo CAS')
  if (arm) jacket.add(arm.wrist, second.wrist)
  // Keep the eye fixation and attached features in the pivot's local space.
  const cervical = new THREE.Group()
  cervical.add(pivot)
  const spine = new THREE.Group()
  spine.name = 'Torso de Beto'
  spine.add(cervical, throat, jacket)
  if (take) spine.add(take.mesh)
  mesh.add(spine)
  const nape = new THREE.Vector3()
  const neckRotation = new THREE.Euler(0, 0, 0, 'YXZ')
  const relative = new THREE.Quaternion()
  const spineBase = new THREE.Vector3(14, -390, 0)

  const lights = new THREE.Group()
  const lamp = (color, power, x, y, z) => {
    const light = new THREE.DirectionalLight(color, PI * power)
    light.position.set(x, y, z).multiplyScalar(950)
    // The mirror moves the light rig in depth with the coach. Keep its
    // directions constant and the shadow camera centered on the body.
    lights.add(light, light.target)
    return light
  }
  lights.add(new THREE.HemisphereLight(0xf1f5ff, 0xcab7ac, PI * 0.53))
  const keyLight = lamp(0xffe0bd, 0.51, -0.78, 1, 0.85)
  const keyDirection = keyLight.position.clone().normalize()
  let previousTime,
    lidPitch = 0,
    pupil = 1
  lamp(0xbcd9ff, 0.32, 0.92, 0.27, 0.68)
  lamp(0xffbf72, 0.92, -1, 0.52, -0.78)
  keyLight.castShadow = true
  Object.assign(keyLight.shadow.camera, {
    left: -730,
    right: 730,
    top: 730,
    bottom: -730,
    near: 240,
    far: 2600,
  })
  keyLight.shadow.camera.updateProjectionMatrix()
  keyLight.shadow.mapSize.set(1024, 1024)
  keyLight.shadow.normalBias = 1.8
  keyLight.shadow.radius = 3.5
  face.castShadow = face.receiveShadow = crown.shell.castShadow = throat.receiveShadow = true
  const keys = face.morphTargetDictionary
  const weight = (name, value) => {
    face.morphTargetInfluences[keys[name]] = value
  }
  function update(p, t, sway, walk, tracked, rehearsing = false, listening, body) {
    p = coachMotion(p, t, sway, walk, tracked, rehearsing, listening)
    let yaw = clamp(p.yaw * 1.15 + walk * 0.28, -0.96, 0.96) + sin(t * 0.83) * sway * 0.011
    let pitch = clamp(p.pitch, -0.38, 0.39) + sway * sin(t * 1.68) * 0.006
    let roll = clamp(p.roll, -0.4, 0.4) + sway * sin(t * 0.537) * 0.009
    pivot.rotation.set(pitch, yaw, -roll, 'YXZ')
    // The stage places the shoulder midpoint. Rotate about that midpoint,
    // keeping the head's measured orientation in camera space. Only the
    // difference between face and torso should twist the neck.
    const strength = body?.weight ?? 0
    spine.rotation.set(
      (body?.pitch ?? 0) * strength,
      (body?.yaw ?? 0) * strength,
      -(body?.roll ?? 0) * strength,
      'YXZ',
    )
    spine.position.copy(spineBase).applyQuaternion(spine.quaternion).negate().add(spineBase)
    cervical.quaternion.identity()
    if (strength && tracked) {
      cervical.quaternion.copy(spine.quaternion).invert()
      neckRotation.setFromQuaternion(relative.multiplyQuaternions(cervical.quaternion, pivot.quaternion))
      yaw = clamp(neckRotation.y, -1.13, 1.13)
      pitch = clamp(neckRotation.x, -0.4, 0.42)
      roll = clamp(-neckRotation.z, -0.48, 0.48)
    }
    // A nod bends the neck below the skull. About 250 units separate the
    // ear pivot and the lower chin. Counter its rearward arc as the head
    // tips down, with less travel when looking up. Roll bends at a higher
    // joint and turning clears the raised side of the collar.
    const nod = sin(pitch) * lerp(0.18, 1, smoothstep(pitch, -0.08, 0.08))
    const forward = nod * 250
    const turn = 0.6 * yaw
    const lean = sin(roll) * 155
    nape.set(
      sin(turn) * forward + cos(yaw) * lean,
      57 * nod + 26 * (1 - cos(yaw)),
      cos(turn) * forward - sin(yaw) * lean,
    )
    cervical.position
      .copy(pivot.position)
      .applyQuaternion(cervical.quaternion)
      .negate()
      .add(pivot.position)
      .add(nape)
    jacket.rotation.y = 0.17 * yaw * (1 - strength)
    jacket.rotation.z = -0.078 * roll * (1 - strength)
    jacket.position.y = sin(t * 1.68) * sway * 3.25
    if (take?.mesh.visible) {
      // The photographed jaw and nape replace the pivot and throat.
      // Keep the original torso, medal and both arms on the same spine.
      take.update(p, pivot.rotation.y, pivot.rotation.x, t, spine, jacket)
      if (!take.deform) return
    }
    const lips = articulate(p, weight)
    if (!take?.mesh.visible) turnNeck(yaw, pitch, roll, nape, face.morphTargetInfluences[keys.jaw], profile)
    skin.update(p, t, lips, weight)
    weight('noseSneer', p.noseSneer)
    weight('cheekPuff', p.cheekPuff)
    weight('browInner', p.browInner * 0.72)
    const dy = fixation.aim(p, tracked, rehearsing, walk)
    // The upper eyelid trails a vertical saccade slightly. Constriction
    // toward the key light is slower, and dilation in shade slower still.
    const dt = t - previousTime
    previousTime = t
    const continuous = dt > 0 && dt < 0.2 && sway > 0
    if (!take?.mesh.visible) {
      crown.update(yaw, pitch, continuous ? dt : 0)
      mounted?.update(p, yaw, pitch, continuous ? dt : 0)
    }
    lidPitch = continuous ? lerp(lidPitch, dy, 1 - Math.exp(-dt * 29)) : dy
    const exposure = fixation.direction.dot(keyDirection) - keyDirection.z
    const diameter = clamp(p.pupil - sway * (0.2 * exposure + 0.06 * (p.approach ?? 0)), 0.85, 1.15)
    pupil = continuous
      ? lerp(pupil, diameter, 1 - Math.exp(-dt * (diameter < pupil ? 5.2 : 2.6)))
      : diameter
    // The withdrawn look is heavy-lidded even after the chin drops. This
    // is separate from a blink so the gaze can move and no tear is reset.
    const withdrawn = tracked ? 0 : (p.intent ?? 0) * smoothstep(p.gazeY, 0.39, 0.88)
    for (const [index, suffix] of ['Left', 'Right'].entries()) {
      const orbit = skin.orbits[index]
      const blink = p['blink' + suffix]
      const squint = orbit.z * (1 - blink)
      const down = smoothstep(lidPitch, 0, 0.29)
      const up = smoothstep(-lidPitch, 0, 0.3)
      const wide =
        clamp(0.57 * p.wide + 0.18 * orbit.x + 0.46 * up + 0.24 * down, 0, 0.83) *
        (1 - squint) *
        (1 - blink)
      const rest = 0.114 * (1 - p.wide) * (1 - up) + 0.055 * orbit.y + 0.37 * down
      const lid = blink + lerp(rest, 1, 0.31 * withdrawn) * (1 - blink) * (1 - squint)
      expression.setComponent(index, lid)
      weight('blink' + suffix, lid)
      weight('squint' + suffix, squint)
      weight('wide' + suffix, wide)
      // A closing lid redistributes the tear film. Let each eye settle
      // independently after a wink. Looking down alone never wets the lid.
      if (t < lastBlink[index]) lastBlink[index] = -Infinity
      if (blink > 0.65) lastBlink[index] = t
      const wetness = (1 - blink) * Math.exp(-3.1 * (t - lastBlink[index]))
      updateEye(eyes[index], {
        ...fixation.angles[index],
        blink: lid,
        squint,
        wide,
        pupil,
        wetness,
      })
    }
    if (take?.mesh.visible) {
      // Keep the OpenXR rig live, including the jaw and individual lids.
      // Only its vertex displacements are consumed by the Gaussian pass.
      variant.update(p, skin.orbits, () => true)
      return
    }
    if (variant?.root.visible) {
      variant.update(p, skin.orbits, mounted?.finishNeck)
      return
    }
    brows()
    lashes(expression.x, expression.y)
    beard()
  }
  const inverse = new THREE.Quaternion()
  const hints = {
    left: { side: -1, direction: new THREE.Vector3(), inverse },
    right: { side: 1, direction: new THREE.Vector3(), inverse },
  }
  function armHint(body, side) {
    if (!body?.weight) return null
    const hint = hints[side],
      point = body[side]
    hint.weight = body.weight * (point?.weight ?? 0)
    hint.raised = point?.raised ?? 0
    if (point) hint.direction.copy(point).applyQuaternion(inverse).normalize()
    return hint
  }
  function ritual(age, gesture, palms, view, body) {
    moveMedal(chain, age, gesture?.side)
    if (arm) {
      const primary = gesture ? (gesture.side ?? 'right') : palms?.right ? 'right' : 'left'
      const other = primary === 'left' ? 'right' : 'left'
      if (body?.weight) inverse.multiplyQuaternions(spine.quaternion, jacket.quaternion).invert()
      const near = arm.update(gesture, age, palms?.[primary], view, armHint(body, primary))
      const far = second.update(null, Infinity, palms?.[other], view, armHint(body, other))
      cloth.morphTargetInfluences[0] = primary === 'right' ? near : far
      cloth.morphTargetInfluences[1] = primary === 'left' ? near : far
    }
  }
  return {
    mesh,
    lights,
    update,
    moveMedal: ritual,
    base,
    handModel,
    hasHappy: !!take,
    get portraitOffset() {
      return take?.mesh.visible ? -take.mesh.position.y : 0
    },
    setGnm,
    setHairFit: mounted?.setHairFit,
    hasTrained: Boolean(variant?.gaussians?.hasTrained),
    hasProfiles: Boolean(variant?.gaussians?.hasProfiles),
    hasNine: Boolean(variant?.gaussians?.hasNine),
    hasImage: Boolean(variant?.gaussians?.hasImage),
    hasDetail: Boolean(variant?.gaussians?.hasDetail),
    hasMacro: Boolean(variant?.gaussians?.hasMacro),
    hasFine: Boolean(variant?.gaussians?.hasFine),
    hasVault: Boolean(variant?.gaussians?.hasVault),
    hasIntegral: Boolean(variant?.gaussians?.hasIntegral),
    hasVolume: Boolean(variant?.gaussians?.hasVolume),
    hasFree: Boolean(variant?.gaussians?.hasFree),
    hasVideo: Boolean(variant?.gaussians?.hasVideo),
    inspectFootprints: variant?.gaussians?.inspectFootprints,
    mirrorFace: variant?.root.children[0],
    renderSkin: mounted?.render ?? variant?.gaussians?.render,
  }
}
