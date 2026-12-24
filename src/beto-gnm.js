// GNM Head v4, OpenXR variant, Google. Apache 2.0, see public/gnm-LICENSE.txt.
// scripts/beto-gnm.py packs the template, regions, pivots and expression basis.
// Identity fitting and the expression retarget below are specific to Beto.
import * as THREE from 'three'
import { readBetoGnm } from './beto-gnm-data.js'
import { bindV4Landmarks } from './beto-gnm-projection.js'
import { createBrows } from './coach-brows.js'
import { createBeard } from './coach-beard.js'
import { createLashes } from './coach-lashes.js'
import { createEye } from './coach-eyes.js'
import { fitCoachEyes } from './beto-optics.js'

const { smoothstep, clamp } = THREE.MathUtils
const { abs, exp, max, min, sign } = Math
const bell = (d, width) => exp(-((d / width) ** 2))
const SKIN = 1,
  LIP = 4 | 8,
  SOCK = 16,
  TONGUE = 32,
  TEETH = 64,
  DENTAL = 128 | 256
const CORNEA = 1024,
  LEFT_EYE = 2048,
  SOCKET = 8192

export async function loadBetoGnm(gaussians = false) {
  const [res, createSkin] = await Promise.all([
    fetch(import.meta.env.BASE_URL + 'art/beto-gnm.bin'),
    gaussians ? import('./beto-splats.js').then((m) => m.loadGaussianSkin(gaussians)) : null,
  ])
  if (!res.ok) throw Error('No se pudo cargar la geometría de Beto.')
  return decodeBetoGnm(await res.arrayBuffer(), createSkin)
}

export function decodeBetoGnm(buffer, createSkin) {
  const data = readBetoGnm(buffer)
  bindV4Landmarks(data)
  return (face, eyes) => createBeto(data, face, eyes, createSkin)
}

// Register both eye centres in the same coordinate space as the original
// gaze rig. Broaden the cheek pads and mandible, round the nose, then turn
// the rear neck inside the collar. Preserve the lip seam and lid margins.
function fitHead({ template, masks, joints }) {
  const rest = new Float32Array(template.length)
  const uv = [],
    rgb = [],
    regions = [],
    squeezeLip = []
  const originY = (joints[7] + joints[10]) * 500
  const originZ = (joints[8] + joints[11]) * 500
  for (let i = 0; i < masks.length; i++) {
    const k = 3 * i
    const x = template[k] * 1000,
      y = template[k + 1] * 1000,
      z = template[k + 2] * 1000
    const a = abs(x),
      mask = masks[i]
    const front = smoothstep(z, 55, 96)
    const lower = 1 - smoothstep(y, 238, 303)
    const cheek = bell(a - 45, 22) * bell(y - 255, 29) * front
    const muzzle = bell(x, 28) * bell(y - 266, 22) * smoothstep(z, 115, 142)
    const taper = (1 - smoothstep(y, 178, 236)) * (1 - smoothstep(z, 44, 92))
    let X = x * (2.94 - 0.13 * smoothstep(a, 56, 91) + 0.16 * lower) + 6 * lower * front
    X += sign(x) * (8 * cheek + 6 * bell(y - 224, 33) * bell(a - 49, 22)) + x * 0.12 * muzzle
    const Y = 246 + (y - originY) * 2.8 - 2 * muzzle
    let Z = 180.5 + (z - originZ) * 2.94 + 50 * (1 - smoothstep(z, -60, 3))
    Z += 10 * cheek + 4 * muzzle + 13 * smoothstep(y, 320, 351) * smoothstep(z, 10, 110)
    Z += 25 * bell(y - 270, 46) * smoothstep(a, 61, 80)
    X *= 1 - 0.58 * taper
    Z *= 1 - 0.71 * taper
    rest[k] = 9 + X
    rest[k + 1] = Y
    rest[k + 2] = Z
    // Sample outside the eyes in the neutral atlas, even when the lid shuts.
    const dx = abs(X) - 91,
      arch = Math.sqrt(max(0, 1 - (dx / 41) ** 2))
    const rim = (1 - smoothstep(abs(dx), 36, 49)) * (1 - smoothstep(abs(Y - 245), 15, 38)) * front
    const row = 627 - Y
    const clear =
      Y > 241 ? min(row, 382 - 17 * arch - 1.5 * sign(x)) : max(row, 384 + 12 * arch - 1.5 * sign(x))
    uv.push(clamp(636 + X, 384, 885) / 1254, clamp(row + rim * (clear - row), 1, 708) / 1254)
    // Roll the exposed red lip inward when the mouth is firmly pressed.
    // Distribute the compression over nearby skin and leave the seam fixed.
    const seam = y - 232.54 + 0.0028 * a * a
    if (mask & SKIN && abs(seam) < 21 && a < 36 && z > 116) {
      const roll = bell(seam, 12) * bell(a, 22) * smoothstep(z, 116, 133)
      squeezeLip.push(k, -1.22 * seam * roll, -5.6 * roll)
    }
    const lip = mask & LIP ? 1 : 0
    const inside = mask & SOCK ? 1 : 0
    regions.push(lip, inside, mask & SOCKET ? 1 : 0)
    if (mask & (DENTAL | TONGUE)) {
      const tooth = mask & TEETH
      const incisor = mask & 256 ? smoothstep(y, 222, 230) : 1 - smoothstep(y, 232, 241)
      const shade =
        (0.05 + 0.76 * smoothstep(z, 101, 127)) *
        (1 - 0.56 * smoothstep(a, 10, 26)) *
        (mask & 256 ? 0.55 : 1) *
        (tooth ? 0.43 + 0.57 * incisor : 1)
      const color = tooth
        ? [0.6, 0.51, 0.398]
        : mask & TONGUE
          ? [0.44, 0.105, 0.109]
          : [0.128, 0.028, 0.031]
      rgb.push(...color.map((v) => v * shade))
    } else {
      const shade = (1 - 0.65 * taper) * (1 - 0.48 * (1 - smoothstep(Y, -102, -43)))
      rgb.push(shade, shade, shade)
    }
  }
  return { rest, uv, rgb, regions, squeezeLip }
}

function skinMaterial(source) {
  const skin = source.clone()
  skin.onBeforeRender = source.onBeforeRender
  skin.customProgramCacheKey = () => 'beto-gnm-skin-v4'
  skin.onBeforeCompile = (shader, renderer) => {
    source.onBeforeCompile(shader, renderer)
    shader.vertexShader =
      'attribute vec3 gnmRest, gnmRegion; varying vec3 gnmTissue;\n' +
      shader.vertexShader.replace('bindPoint = position;', 'bindPoint = gnmRest; gnmTissue = gnmRegion;')
    shader.fragmentShader =
      'varying vec3 gnmTissue;\n' +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
       diffuseColor.rgb=mix(diffuseColor.rgb, vec3(.29,.084,.066),.37*gnmTissue.r);
       diffuseColor.rgb=mix(diffuseColor.rgb, vec3(.014,.0021,.0025),smoothstep(.02,.86,gnmTissue.g));
       diffuseColor.rgb*=1.-.67*gnmTissue.b;`,
      )
    // Fine crow's feet gather on the lifted cheek, following the outer
    // canthus. Let the skin relax between a laugh and a blink.
    shader.fragmentShader = shader.fragmentShader
      .replace(
        'detail.x+=lidRelief;',
        `
      detail.x+=lidRelief;
      {
        float radial=abs(p.x)-127.;
        float fan=smoothstep(86.,166.,p.z)*smoothstep(-6.,9.,radial)*(1.-smoothstep(26.,56.,radial));
        float height=p.y-241.+.0027*radial*radial+1.1*sin(.15*radial+side);
        float crinkle=fan*muscle.y*(.24+.76*muscle.x)*(
          .68*furrow(height-.33*radial-4.,1.52)
          +furrow(height-.09*radial+2.,1.48)
          +.89*furrow(height+.24*radial+5.,1.37)
          +.76*furrow(height+.56*radial+9.,1.66));
        float gather=faceFront*tension.y*furrow(abs(p.x)-13.-.14*(p.y-287.),3.6)*furrow(p.y-291.,29.);
        float pouch=faceFront*muscle.x*furrow(lidX-4.,43.)*furrow(p.y-208.-.006*lidX*lidX,2.34);
        detail.x-=1.29*crinkle+1.8*gather+pouch;
        detail.y+=.37*crinkle+.22*gather+.19*pouch;
      }
    `,
      )
      .replace(
        '#include <opaque_fragment>',
        `
      // Shield the interior of the nose and mouth from the locker-room rim light.
      float nasalWall=furrow(abs(p.x-4.)-27.,16.)*furrow(p.y-123.,10.)*
        smoothstep(222.,254.,p.z)*(1.-smoothstep(273.,301.,p.z));
      outgoingLight*=1.-.96*nasalWall;
      outgoingLight*=1.-.93*smoothstep(.1,.87,gnmTissue.g);
      #include <opaque_fragment>
    `,
      )
  }
  return skin
}

// Eye globes still use the game's corneal refraction and fixation targets.
// Fit each exterior to its own GNM joint. Keep the tear duct on the face.
function globe(data, side, indices) {
  const joint = side > 0 ? 6 : 9
  const points = [],
    normals = [],
    faces = [],
    local = new Map()
  for (const id of indices) {
    if (!local.has(id)) {
      local.set(id, local.size)
      const v = new THREE.Vector3().fromArray(data.template, id * 3)
      v.sub(new THREE.Vector3().fromArray(data.joints, joint)).normalize()
      normals.push(...v.toArray())
      points.push(...v.multiplyScalar(44.1).toArray())
    }
    faces.push(local.get(id))
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3))
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  geometry.setIndex(faces)
  return createEye(side, 1, geometry)
}

function createBeto(data, original, sourceEyes, createSkin) {
  const { masks, triangles, template, shapes } = data
  const { rest, uv, rgb, regions, squeezeLip } = fitHead(data)
  const outer = [],
    mouth = [],
    sockets = [[], []],
    roots = []
  for (let i = 0; i < triangles.length; i += 3) {
    const a = triangles[i],
      b = triangles[i + 1],
      c = triangles[i + 2]
    const kind = masks[a]
    if (kind & SKIN) {
      // The game already has a neck which follows the shoulders.
      if (max(template[3 * a + 1], template[3 * b + 1], template[3 * c + 1]) < 0.174) continue
      outer.push(a, b, c)
      if (!((kind | masks[b] | masks[c]) & (SOCK | LIP | SOCKET))) roots.push(a, b, c)
    } else if (kind & (DENTAL | TONGUE)) mouth.push(a, b, c)
    else if (kind & CORNEA) sockets[kind & LEFT_EYE ? 1 : 0].push(a, b, c)
  }

  const geometry = new THREE.BufferGeometry()
  const point = new THREE.BufferAttribute(rest.slice(), 3).setUsage(THREE.DynamicDrawUsage)
  geometry.setAttribute('position', point)
  geometry.setAttribute('gnmRest', new THREE.BufferAttribute(rest, 3))
  // Reuse the two sparse OpenXR displacements for the unrolled lid chart.
  if (createSkin) {
    geometry.userData.lidTravel = [shapes.get('eyes_closed_l'), shapes.get('eyes_closed_r')]
    // OpenXR labels the two lip surfaces separately even where their
    // neutral coordinates cross. Keep that sign as they roll outward.
    geometry.userData.lipSide = Int8Array.from(masks, (m) => (m & 4 ? 1 : m & 8 ? -1 : 0))
  }
  geometry.setAttribute('gnmRegion', new THREE.Float32BufferAttribute(regions, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(rgb, 3))
  geometry.setIndex(roots)
  geometry.computeVertexNormals()
  // Fade specular light inside the oral cavity. Illumination reaches
  // the tongue tip as it passes the incisors, independently of the jaw.
  const enamel = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.54 })
  enamel.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'varying float exposureDepth;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nexposureDepth = position.z;',
      )
    shader.fragmentShader =
      'varying float exposureDepth;\n' +
      shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `
        float reach=smoothstep(248.,294.,exposureDepth);
        outgoingLight=mix(outgoingLight,reflectedLight.directDiffuse+reflectedLight.indirectDiffuse,.91-.75*reach);
        outgoingLight*=.77+.67*reach;
        float wetTongue = smoothstep(.09,.25,diffuseColor.r-1.28*diffuseColor.g);
        outgoingLight+=wetTongue*(.55+.45*reach)*vec3(.054,.013,.016);
        #include <opaque_fragment>
      `,
      )
  }
  const face = new THREE.Mesh(geometry, [skinMaterial(original.material), enamel])
  face.name = 'Beto · GNM OpenXR v4'
  face.morphTargetInfluences = []
  face.castShadow = face.receiveShadow = true
  const beard = createBeard(face, true)
  const brows = createBrows(face, true)
  const lashes = createLashes(face, (_, side, upper) => {
    const buckets = new Map()
    const close = shapes.get(side > 0 ? 'eyes_closed_l' : 'eyes_closed_r')
    for (let k = 0; k < close.length; k += 4) {
      const i = close[k],
        x = (rest[3 * i] - 9) * side,
        y = rest[3 * i + 1],
        z = rest[3 * i + 2]
      if (masks[i] & SOCKET || x < 56 || x > 131 || z < 198 || abs(y - 246) > 21) continue
      if (upper ? y < 247 || close[k + 2] > -800 : y > 239 || close[k + 2] < 30) continue
      const bucket = Math.floor(x / 5.5),
        prev = buckets.get(bucket)
      const score = (upper ? -y : y) + 0.4 * z
      if (!prev || score > prev.score) buckets.set(bucket, { i, x, score, point: new THREE.Vector3() })
    }
    return Array.from(buckets.values()).sort((a, b) => a.x - b.x)
  })
  geometry.setIndex(outer.concat(mouth))
  geometry.addGroup(0, outer.length, 0)
  geometry.addGroup(outer.length, mouth.length, 1)
  const eyes = sockets.map((indices, i) => globe(data, i ? 1 : -1, indices))
  fitCoachEyes(eyes)
  for (let i = 0; i < 2; i++) {
    for (const key of ['optics']) eyes[i].material.uniforms[key] = sourceEyes[i].material.uniforms[key]
  }
  const root = new THREE.Group()
  root.name = 'Rostro de Beto · GNM'
  root.add(face, ...eyes)
  const w = (name) => original.morphTargetInfluences[original.morphTargetDictionary[name]]
  const xyz = point.array
  const gaussians = createSkin?.(face, eyes)
  // The OpenXR tightener also lifts the cheek. When the lids meet, relax
  // only their own part of that shape. Cache the blend in rest space so
  // the cheek does not follow the blink through a sustained smile.
  const peripheral = gaussians?.hasImage
    ? Float32Array.from(masks, (_, i) => {
        const dx = (abs(rest[3 * i] - 9) - 93) / 44
        const dy = (rest[3 * i + 1] - 242) / 21
        return smoothstep(dx * dx + dy * dy, 0.48, 1.96)
      })
    : null
  function apply(name, weight, cheekWeight = weight) {
    if (!(max(weight, cheekWeight) > 0.0001)) return
    const values = shapes.get(name)
    const base = 0.002 * min(1, weight)
    const delta = 0.002 * min(1, cheekWeight) - base
    for (let k = 0; k < values.length; k += 4) {
      const j = values[k] * 3
      const gain = delta ? base + delta * peripheral[values[k]] : base
      xyz[j] += values[k + 1] * gain * 2.94
      xyz[j + 1] += values[k + 2] * gain * 2.8
      xyz[j + 2] += values[k + 3] * gain * 2.94
    }
  }
  function update(p, orbits, finishSurface) {
    xyz.set(rest)
    apply('jaw_drop', 0.83 * w('jaw'))
    apply('lips_toward', 0.75 * w('seal'))
    apply('chin_raiser_b', 0.4 * w('mentalis'))
    apply('chin_raiser_t', 0.29 * w('mentalis'))
    apply('jaw_sideways_left', w('jawX'))
    apply('jaw_sideways_right', -w('jawX'))
    apply('mouth_left', w('mouthX'))
    apply('mouth_right', -w('mouthX'))
    const tongue = p.tongueOut || 0
    // Advance the tongue just behind the lower incisors on open vowels.
    const vowel = smoothstep(w('jaw') - w('seal'), 0.14, 0.57) * (1 - w('funnel')) * (1 - w('pucker'))
    apply('tongue_out', tongue + 0.085 * vowel * (1 - tongue))
    const speechLift = 0.155 * (p.tongue || 0) + 0.08 * w('stretch') + 0.117 * vowel
    apply('tongue_up', speechLift * (1 - tongue))
    apply('tongue_down', 0.19 * smoothstep(tongue, 0.57, 1))
    // OpenXR left/right are anatomical. Tracking and the old DT use the
    // mirrored on-screen direction, including unilateral brow and lip cues.
    for (let i = 0; i < 2; i++) {
      const side = i ? '_l' : '_r',
        suffix = i ? 'Right' : 'Left'
      const eye = eyes[i],
        originalEye = sourceEyes[i]
      eye.quaternion.copy(originalEye.quaternion)
      eye.rotateX(0.052)
      eye.updateMatrix()
      eye.material.uniforms.eyeToHead.value.setFromMatrix4(eye.matrix)
      const blink = w('blink' + suffix),
        smile = w('smile' + suffix)
      const raised = w('browUp' + suffix),
        knit = w('browDown' + suffix)
      const squint = w('squint' + suffix),
        cheek = w('cheekRaise' + suffix)
      const squeeze = smoothstep(smile, 0.33, 0.93) * smoothstep(cheek, 0.42, 0.96)
      const close = blink - 0.74 * squeeze * blink * (1 - blink)
      const wide = w('wide' + suffix) + 0.27 * (1 - blink) * (1 - squint)
      eye.material.uniforms.lids.value.set(close, squint, wide)
      apply('eyes_closed' + side, close)
      const tension = peripheral && orbits ? orbits[i].z : squint
      apply('lid_tightener' + side, 0.55 * squint, 0.55 * tension)
      apply('upper_lid_raiser' + side, wide)
      apply('outer_brow_raiser' + side, raised)
      apply('inner_brow_raiser' + side, 0.49 * raised + 0.72 * w('browInner'))
      apply('brow_lowerer' + side, 1.08 * knit)
      apply('cheek_raiser' + side, 0.56 * cheek + 0.12 * smile)
      apply('cheek_puff' + side, 0.78 * w('cheekPuff'))
      apply('nose_wrinkler' + side, 0.62 * w('noseSneer'))
      apply('lip_corner_puller' + side, 0.94 * smile)
      apply('lip_corner_depressor' + side, 0.84 * w('frown' + suffix))
      apply('dimpler' + side, 0.13 * smile)
      apply('lip_pressor' + side, w('press'))
      apply('lip_tightener' + side, 0.21 * w('press'))
      apply('lip_stretcher' + side, 0.6 * w('stretch'))
      apply('lip_pucker' + side, 0.82 * w('pucker'))
      apply('lip_funneler' + side + 'b', 0.79 * w('funnel'))
      apply('lip_funneler' + side + 't', 0.79 * w('funnel'))
      apply('lip_suck' + side + 'b', 0.59 * w('rollLower'))
      apply('lip_suck' + side + 't', 0.59 * w('rollUpper'))
      apply('upper_lip_raiser' + side, (0.78 - 0.15 * smile) * w('upperLip'))
      apply('lower_lip_depressor' + side, 0.64 * w('lowerLip'))
    }
    const press = w('press') * (1 - smoothstep(w('jaw'), 0.03, 0.28))
    if (press > 0)
      for (let k = 0; k < squeezeLip.length; k += 3) {
        const j = squeezeLip[k]
        xyz[j + 1] += squeezeLip[k + 1] * press
        xyz[j + 2] += squeezeLip[k + 2] * press
      }
    gaussians?.update?.(p)
    // Finish the cervical deformation before rebuilding the normal field.
    // A full photographic pass supplies its own brows, lashes and beard.
    const photographed = finishSurface?.()
    point.needsUpdate = true
    geometry.computeVertexNormals()
    if (photographed) return
    brows()
    lashes(w('blinkLeft'), w('blinkRight'))
    beard()
  }
  return { root, update, gaussians }
}
