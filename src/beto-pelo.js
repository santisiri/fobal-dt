import * as THREE from 'three'
import { strands } from './coach-hair.js'
import { betoLayers } from './beto-versions.js'
import { createHairCloud } from './beto-pelo-gaussianas.js'
import { growTemples, sideMap, templeShader } from './beto-sienes.js'
export const hairWidth = 1408,
  hairHeight = 1152
async function readHair(name) {
  const res = await fetch(import.meta.env.BASE_URL + 'art/' + name)
  if (!res.ok) throw Error('No se pudo cargar el pelo de Beto.')
  return new Uint8Array(await res.arrayBuffer())
}
export async function loadHair(mode) {
  // Both sides of the trained comparison share the same opaque base.
  const layers = betoLayers(mode)
  if (layers.trained) {
    const [photos, temples] = await Promise.all([
      readHair('beto-peinado.bin'),
      layers.macro ? readHair('beto-sienes.bin').catch(() => null) : null,
    ])
    return (shell, head) => fitHair(shell, head, photos, null, layers.detail, temples)
  }
  const [data, photos] = await Promise.all([
    readHair('beto-pelo.bin'),
    mode === 'retrato' ? readHair('beto-peinado.bin') : null,
  ])
  return (shell, head) => fitHair(shell, head, data, photos)
}
function hairMap(data) {
  if (data.length !== hairWidth * hairHeight) throw Error('Pigmento del pelo incompleto.')
  const map = new THREE.DataTexture(data, hairWidth, hairHeight, THREE.RedFormat)
  map.generateMipmaps = true
  map.minFilter = THREE.LinearMipmapLinearFilter
  map.magFilter = THREE.LinearFilter
  map.anisotropy = 4
  map.needsUpdate = true
  return map
}
export function fitHair(shell, head, data, photos = null, detail = false, sides = null) {
  const map = hairMap(data)
  const portrait = photos && hairMap(photos)
  const oldMat = shell.material
  const sideField = detail && sideMap(sides)
  const templeDetail = { value: false }
  const local = sideField ? 'varying vec3 headPoint,templeY,templeZ;' : ''
  const mat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { pigment: { value: map }, templeDetail, sideField: { value: sideField || null } },
    vertexShader: sideField
      ? local +
        oldMat.vertexShader.replace(
          'st=uv;',
          `
      headPoint=position;
      templeY=normalize(-normalMatrix[1]);
      templeZ=normalize(-normalMatrix[2]);
      st=uv;`,
        )
      : oldMat.vertexShader,
    fragmentShader: `
 ${local}
 uniform sampler2D sideField;
 uniform bool templeDetail;
 varying vec2 fiber;
 varying vec3 n,view;
 uniform sampler2D pigment;
 void main(){
  vec3 N=normalize(n),V=normalize(view);
  vec3 K=normalize(vec3(-.78,1.,.85)),F=normalize(vec3(.92,.27,.68));
  vec3 R=normalize(vec3(-1.,.52,-.78));
  float key=max(0.,dot(N,K)),fill=max(0.,dot(N,F));
  float edge=1.-abs(dot(N,V));
  float rim=smoothstep(0.,.95,dot(N,R));
  vec2 hairUv=(fiber+vec2(8.,0.))/vec2(16.,10.5);
  float g=texture2D(pigment,hairUv,-.3).r;
  float shade=texture2D(pigment,hairUv,2.3).r;
  g=clamp(g+.24*(g-shade),.012,.83);
  vec3 light=vec3(.27,.25,.235)+vec3(.83,.65,.47)*key+vec3(.48,.58,.75)*fill;
  light+=vec3(1.,.56,.25)*rim*(.36+1.65*edge*edge);
  float occ=(.54+.46*smoothstep(.3,1.8,fiber.y))*(1.-.43*smoothstep(6.,9.,fiber.y));
  vec3 value=mix(vec3(.94,.91,.91),vec3(.97,.99,1.),smoothstep(.12,.34,g));
  gl_FragColor=vec4(light*value*occ*(.0025+g*g*.9),1.);
  ${sideField ? templeShader : ''}
  #include <colorspace_fragment>
 }`,
  })
  const tufts = finishHair(shell, head)
  const locks = shell.getObjectByName('Mechones').material.uniforms
  tufts.material.uniforms.lag = locks.lag
  tufts.visible = false
  const inspect = detail && new URLSearchParams(globalThis.location?.search).get('nube') === '1'
  const cloud = detail ? createHairCloud(shell, head, tufts, inspect) : null
  const temporal = sideField ? growTemples(shell, head, sides, inspect) : null
  const ribbons = shell.getObjectByName('Mechones')
  if (temporal) {
    cloud.material.uniforms.templeDetail = templeDetail
    // Keep the older ribbons for loose silhouettes. Reduce the painted
    // silver streak across the measured temple and nape region.
    for (const { material } of [ribbons, tufts]) {
      material.uniforms.templeDetail = templeDetail
      material.vertexShader =
        'uniform bool templeDetail;\n' +
        material.vertexShader.replace(
          'shade*=1.-silverUndercoat*temple*.71;',
          `
        shade*=1.-silverUndercoat*temple*.71;
        if(templeDetail) {
          float side=smoothstep(111.,172.,abs(position.x-9.))*(1.-smoothstep(411.,528.,position.y));
          float tip=1.-smoothstep(185.,238.,position.y);
          float clipEdge=tip*smoothstep(79.,112.,position.z);
          strip.y*=1.-side*(.68-.29*tip+.54*clipEdge);
          shade*=1.-side*.17;
        }`,
        )
    }
  }
  return (mode) => {
    const enable = Boolean(mode)
    mat.uniforms.pigment.value = mode === 'retrato' && portrait ? portrait : map
    shell.material = enable ? mat : oldMat
    const macro = mode === 'macro'
    templeDetail.value = macro && !!temporal
    if (temporal) temporal.visible = macro
    const isolated = inspect && (mode === 'detalle' || macro)
    if (cloud) {
      cloud.visible = mode === 'detalle' || macro
      ribbons.visible = !isolated
      mat.colorWrite = !isolated
    }
    tufts.visible = enable && !isolated
    locks.silverUndercoat.value = enable ? 1 : 0
  }
}

// In the GNM mesh the ear floats clear of the skull at the top. Intersect
// the closest *scalp* triangle at each tuft, not the outer rim of the ear.
function temples(head) {
  const {
    index,
    attributes: { gnmRest: p },
    groups,
  } = head.geometry
  const rows = Array.from({ length: 58 }, () => [])
  const point = (i) => new THREE.Vector3().fromBufferAttribute(p, index.getX(i))
  for (let i = 0; i < groups[0].count; i += 3) {
    const a = point(i),
      b = point(i + 1),
      c = point(i + 2)
    if (Math.abs(a.x - 9) < 95 || Math.abs(a.x - 9) > 238 || a.z > 215 || a.z < -182) continue
    const low = Math.max(0, Math.floor(Math.min(a.y, b.y, c.y) * 0.125))
    const high = Math.min(rows.length - 1, Math.floor(Math.max(a.y, b.y, c.y) * 0.125))
    for (let j = low; j <= high; j++) rows[j].push(a, b, c)
  }
  const ray = new THREE.Ray(),
    hit = new THREE.Vector3()
  return (side, y, z) => {
    const cells = rows[Math.floor(y * 0.125)]
    if (!cells) return null
    ray.origin.set(9, y, z)
    ray.direction.set(side, 0, 0)
    let radius = 0
    for (let i = 0; i < cells.length; i += 3) {
      if (ray.intersectTriangle(cells[i], cells[i + 1], cells[i + 2], false, hit)) {
        const x = side * (hit.x - 9)
        if (x < 229) radius = Math.max(x, radius)
      }
    }
    return radius > 114 ? radius : null
  }
}
const { sin, cos, PI } = Math
const { smoothstep, lerp } = THREE.MathUtils
function finishHair(shell, head) {
  const rootAt = temples(head)
  const mesh = strands(shell, null, true, ({ add, random, jitter, sample, outward }) => {
    for (const side of [-1, 1]) {
      // The fade below the temples falls in front of the ears. In the shorter
      // downy hairs, varying the length breaks up the edge of each small tuft.
      for (let i = 0; i < 420; i++) {
        const behind = i < 175
        const zone = random()
        const y0 = behind ? 251 + random() * 39 : 182 + random() * 118
        const width = smoothstep(y0, 173, 298)
        const z0 = behind ? -105 + zone * 190 : 88 + (zone - 0.5) * (54 + 43 * width) + 6 * sin(zone * 26)
        const dy = behind
          ? Math.max(18, y0 - 249 + Math.max(0, z0 + 37) * 0.35 + Math.max(0, -z0 - 54) * 0.72)
          : 20 + width * (18 + 24 * random())
        const dz = behind ? -8 + 13 * jitter() : 7 - 27 * width + 11 * jitter() + 4 * cos(zone * 27)
        const grey = 0.2 + 0.1 * width + 0.09 * sin(zone * 19)
        for (let h = 0; h < 6; h++) {
          const y = y0 + 7 * jitter()
          const z = z0 + 4 * jitter()
          const length = dy * (1 + 0.29 * jitter())
          const drop = Math.max(y - length, (behind ? 178 : 176) + 11 * jitter())
          const swept = z + dz + 6 * jitter()
          const root = rootAt(side, y, z),
            tip = rootAt(side, drop, swept)
          if (!root || !tip) continue
          const lift = 2 + width * (4 + random() * 10)
          const path = []
          const phase = 2 * PI * random()
          for (let k = 0; k <= 8; k++) {
            const t = k / 8,
              bow = sin(t * PI)
            const radius = lerp(root, tip, t) + 1.7 + lift * bow + 1.8 * sin(5 * t + phase)
            path.push(
              new THREE.Vector3(
                9 + side * radius,
                lerp(y, drop, t),
                lerp(z, swept, t) + bow * 3 * sin(6 * t + phase),
              ),
            )
          }
          add(
            path,
            random() < grey ? 0.05 + 0.16 * random() : 0.003 + random() * 0.009,
            0.41 + 0.66 * random(),
            0.12 + 0.2 * random(),
            0.24,
          )
        }
      }
      // Nape. New locks alternate the collar edge and the temple line,
      // passing behind the ear. Retain the gaps between their tapered ends.
      for (let i = 0; i < 240; i++) {
        const zone = random()
        const y0 = 150 + random() * 111
        const z0 = -134 + zone * 65
        const yEnd = Math.max(48 + random() * 43 + zone * 24, y0 - 110)
        const zEnd = z0 + 14 * zone + 12 * jitter()
        const bend = 3 + random() * 8
        for (let k = 0; k < 6; k++) {
          const y = y0 + jitter() * 9,
            z = z0 + jitter() * 6
          const dy = yEnd + jitter() * 13,
            dz = zEnd + jitter() * 4
          const radius = rootAt(side, y, z),
            end = rootAt(side, dy, dz)
          if (!radius || !end) continue
          const path = [],
            phase = 2 * PI * random()
          for (let j = 0; j <= 10; j++) {
            const t = j / 10,
              r = sin(PI * t)
            const ear = smoothstep(lerp(z, dz, t), -96, -58)
            const x = lerp(radius, end, t) + 4 + 1.8 * sin(7 * t + phase) + r * bend - 13 * ear
            path.push(
              new THREE.Vector3(
                9 + side * x,
                lerp(y, dy, t),
                lerp(z, dz, t) - r * 5 + 2 * cos(7 * t + phase),
              ),
            )
          }
          add(
            path,
            random() < 0.125 ? 0.043 + 0.056 * random() : 0.004 + 0.015 * random(),
            0.63 + 0.6 * random(),
            0.27 * random(),
            0.26,
          )
        }
      }
      // Scatter the finest transition hairs over the advancing edge.
      for (let i = 0; i < 390; i++) {
        const y = 218 + 123 * random()
        const z = 110 + (y - 218) * 0.19 + 17 * jitter() + 4 * sin(0.21 * y)
        const drop = y - 10 - 27 * random()
        const endZ = z - 6 - 9 * random()
        const radius = rootAt(side, y, z),
          end = rootAt(side, drop, endZ)
        if (!radius || !end) continue
        const path = [],
          lift = 2 + 9 * random(),
          wave = 6 * jitter()
        for (let k = 0; k <= 6; k++) {
          const t = k / 6,
            curl = sin(t * PI)
          const x = lerp(radius, end, t) + 1 + lift * curl
          path.push(
            new THREE.Vector3(
              9 + side * x,
              lerp(y, drop, t) + wave * curl,
              lerp(z, endZ, t) + 3 * sin(6 * t),
            ),
          )
        }
        add(
          path,
          random() < 0.11 ? 0.04 + 0.07 * random() : 0.003 + 0.012 * random(),
          0.22 + 0.38 * random(),
          0.21 * random(),
          0.85,
        )
      }
      // Wavy flyaways rise above the crown, separate halfway through the curve
      // and tuck back under the next lock. Shorter, darker ones behind the ear.
      for (let i = 0; i < 156; i++) {
        const u0 = side * (2.6 + 5.2 * random()),
          v0 = 0.87 + random() * 6.6
        const phase = 2 * PI * random(),
          lift = 3 + random() ** 2 * 14
        const sweep = side * (0.36 + random() * 1.24)
        for (let k = 0; k < 5; k++) {
          const path = []
          const u = u0 + 0.095 * jitter(),
            v = v0 + 0.15 * jitter()
          const rise = lift + 3.7 * jitter(),
            span = 1.1 + random() * 1.22
          for (let s = 0; s <= 12; s++) {
            const t = s / 12,
              bow = sin(t * PI)
            const d = sample(
              u + t * sweep + 0.18 * sin(5 * t + phase),
              v + span * t + 0.12 * cos(6 * t + phase),
            )
            path.push(d.addScaledVector(outward(d), rise * bow + 0.9 + 1.8 * sin(8 * t + phase)))
          }
          add(
            path,
            random() < 0.14 ? 0.055 + random() * 0.14 : 0.002 + 0.011 * random(),
            0.38 + random() * 0.46,
            0.13 + 0.6 * random(),
            0.46,
          )
        }
      }
    }
    // The receding corners are higher on GNM. A sparse layer grows
    // straight out of the skin before bending back into the main part.
    for (const side of [-1, 1])
      for (let i = 0; i < 790; i++) {
        const y = 291 + 132 * random()
        const z = 130 + 0.33 * (y - 291) + 11 * jitter() + 3 * sin(y * 0.19 + side)
        const x = rootAt(side, y, z)
        if (!x) continue
        const tip = sample(side * (6.45 - (y - 291) * 0.022 + 0.28 * jitter()), 0.78 + random() * 0.66)
        const dy = 10 * jitter() + 6 * sin(y * 0.11 + side),
          rise = 1 + random() * 5
        const path = []
        for (let j = 0; j <= 6; j++) {
          const t = j / 6,
            bow = sin(PI * t)
          path.push(
            new THREE.Vector3(
              lerp(9 + side * x, tip.x, t) + side * rise * bow,
              lerp(y, tip.y, t) + dy * bow,
              lerp(z, tip.z, t) + bow * rise,
            ),
          )
        }
        add(
          path,
          random() < 0.09 ? 0.05 + 0.04 * random() : 0.003 + 0.008 * random(),
          0.25 + 0.5 * random(),
          0.19 * random(),
          0.88,
        )
      }
  })
  mesh.name = 'Beto · mechones de las sienes'
  shell.add(mesh)
  return mesh
}
