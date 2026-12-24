import * as THREE from 'three'
import { buildHairCloud } from './beto-pelo-gaussianas.js'
import { hairPigment } from './beto-pelo-pigmento.js'

const { sin, cos, abs, max, min, PI } = Math
const { smoothstep, lerp, clamp } = THREE.MathUtils
const width = 448,
  height = 512

// The two profile charts are calibrated in the same head coordinates as
// the Gaussian centres. The green channel contains low-pass pigment,
// blue is a signed local orientation. Never wrap the two ears together.
export function sideMap(bytes) {
  if (bytes?.byteLength !== width * height * 8) return null
  const map = new THREE.DataTexture(bytes, width, height * 2)
  map.magFilter = THREE.LinearFilter
  map.minFilter = THREE.LinearMipmapLinearFilter
  map.generateMipmaps = true
  map.anisotropy = 4
  map.needsUpdate = true
  return map
}

export const templeShader = /* glsl */ `
  if (templeDetail) {
    vec2 grid=vec2(190.-headPoint.z,565.-headPoint.y);
    float fit=smoothstep(96.,181.,abs(headPoint.x-9.));
    fit*=smoothstep(2.,20.,min(min(grid.x,448.-grid.x),min(grid.y,512.-grid.y)));
    vec4 ref=texture2D(sideField,vec2(grid.x,grid.y+512.*step(9.,headPoint.x))/vec2(448.,1024.));
    float filament=ref.r-ref.g;
    float local=clamp(ref.r+.38*filament,.024,.66);
    vec3 dye=vec3(1.10,.984,.972)*(.0016+1.14*pow(local,2.2));
    float angle=(ref.b-.502)*3.269;
    vec3 shaft=templeY*cos(angle)+templeZ*sin(angle);
    float sheen=dot(shaft,normalize(K+V))+.063;
    vec3 gloss=vec3(.009,.008,.007)*exp(-34.*sheen*sheen)*key;
    vec3 result=dye*light+gloss;
    gl_FragColor.rgb=mix(gl_FragColor.rgb,result,fit*ref.a*.93);
  }
`

// Rasterise the union of the GNM scalp and the groom into a small
// orthographic depth atlas per side, once at load. Bilinear fetches let
// a long lock follow the volume above the ear instead of cutting into it.
function surface(shell, head, side) {
  const stride = width / 4
  const field = new Float32Array((stride * height) / 4)
  for (const geo of [head.geometry, shell.geometry]) {
    const p = geo.attributes.gnmRest ?? geo.attributes.position
    const count = geo.groups[0]?.count ?? geo.index.count
    for (let i = 0; i < count; i += 3) {
      const a = geo.index.getX(i),
        b = geo.index.getX(i + 1),
        c = geo.index.getX(i + 2)
      const r = side * (p.getX(a) - 9),
        s = side * (p.getX(b) - 9),
        t = side * (p.getX(c) - 9)
      if (max(r, s, t) < 88) continue
      const u = (190 - p.getZ(a)) / 4,
        v = (565 - p.getY(a)) / 4
      const bx = (p.getZ(a) - p.getZ(b)) / 4,
        by = (p.getY(a) - p.getY(b)) / 4
      const cx = (p.getZ(a) - p.getZ(c)) / 4,
        cy = (p.getY(a) - p.getY(c)) / 4
      const det = bx * cy - by * cx
      if (abs(det) < 0.00001) continue
      const endX = min(stride - 1, u + max(0, bx, cx)),
        endY = min(height / 4 - 1, v + max(0, by, cy))
      for (let y = max(0, Math.ceil(v + min(0, by, cy))); y <= endY; y++)
        for (let x = max(0, Math.ceil(u + min(0, bx, cx))); x <= endX; x++) {
          const f = ((x - u) * cy - (y - v) * cx) / det,
            g = ((y - v) * bx - (x - u) * by) / det
          if (min(f, g, 1 - f - g) < -0.0001) continue
          const radius = r + (s - r) * f + (t - r) * g
          // Reject the ear helix as a scalp point.
          if (geo === head.geometry && radius > 225 && y > 75) continue
          const at = y * stride + x
          field[at] = max(field[at], radius)
        }
    }
  }
  return (y, z) => {
    const u = clamp((190 - z) * 0.25, 0, stride - 1.001),
      v = clamp((565 - y) * 0.25, 0, height / 4 - 1.001)
    const i = Math.floor(v) * stride + Math.floor(u)
    const top = lerp(field[i], field[i + 1], u % 1)
    const bottom = lerp(field[i + stride], field[i + stride + 1], u % 1)
    return lerp(top, bottom, v % 1)
  }
}

export function growTemples(shell, head, chart, inspect) {
  const palette = Object.fromEntries(
    Object.entries(hairPigment).map(([zone, hex]) => [zone, hex.map((c) => new THREE.Color(c))]),
  )
  let seed = 77113
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  const jitter = () => 2 * random() - 1
  // Main waves run behind the ear and below the lifted forelock. Add
  // shorter groups in front of the ear and at the receding hairline.
  // Place the last, finest, unpigmented strands over the broad shadows.
  const regions = [
    {
      zone: 'back',
      groups: 143,
      grey: 0.15,
      angle: 0.32,
      curl: 0.48,
      drift: 0.43,
      seed: () => [361 + 144 * random(), -45 + 125 * jitter()],
      length: () => 102 + 106 * random(),
    },
    {
      zone: 'nape',
      groups: 49,
      grey: 0.07,
      angle: -0.36,
      curl: 0.36,
      drift: 0.65,
      seed: () => [171 + 142 * random(), -158 + 33 * jitter()],
      length: (y) => min(y - 62, 103 + 62 * random()),
    },
    {
      zone: 'temple',
      groups: 101,
      grey: 0.39,
      angle: 0.48,
      curl: 0.29,
      drift: 0.89,
      seed: () => {
        const y = 291 + 135 * random()
        return [y, 91 + (y - 300) * 0.34 + 30 * jitter()]
      },
      length: (y) => min(y - 163, 78 + 92 * random()),
    },
    {
      zone: 'ear',
      groups: 56,
      grey: 0.17,
      angle: 0.18,
      curl: 0.36,
      drift: 0.38,
      seed: () => [283 + 52 * random(), -35 + 74 * jitter()],
      length: (y) => max(33, y - 221) + 12 * jitter(),
    },
    {
      zone: 'wave',
      groups: 72,
      grey: 0.16,
      angle: 0.96,
      curl: 0.57,
      drift: 0.29,
      seed: () => [414 + 73 * random(), 40 + 92 * jitter()],
      length: () => 138 + 88 * random(),
    },
    {
      zone: 'sideburn',
      groups: 47,
      grey: 0.21,
      angle: 0.31,
      curl: 0.28,
      drift: 1.18,
      seed: () => [243 + 51 * random(), 86 + 25 * jitter()],
      length: (y) => y - 153 - 16 * random(),
    },
    {
      zone: 'hairline',
      groups: 66,
      grey: 0.28,
      angle: 0.91,
      curl: 0.31,
      drift: 0.67,
      seed: () => {
        const y = 274 + 139 * random()
        return [y, 134 + (y - 274) * 0.37 + 9 * jitter()]
      },
      length: () => 62 + 62 * random(),
    },
  ]
  const groups = regions.reduce((total, row) => total + row.groups, 0)
  const steps = 15,
    hairs = 5
  const capacity = 2 * groups * steps * hairs * 4
  const centre = new Float32Array(capacity),
    axis = new Float32Array(capacity),
    pigment = new Float32Array(capacity)
  let cursor = 0
  const from = new THREE.Vector3(),
    to = new THREE.Vector3(),
    d = new THREE.Vector3()
  for (const side of [-1, 1]) {
    const radius = surface(shell, head, side)
    for (const row of regions)
      for (let g = 0; g < row.groups; g++) {
        const [y, z] = row.seed()
        if (radius(y, z) < 105) continue
        const temple = row.zone === 'temple',
          nape = row.zone === 'nape',
          ear = row.zone === 'ear'
        const edge = row.zone === 'hairline' || row.zone === 'sideburn'
        const zone = temple || edge ? 'temple' : nape ? 'nape' : 'side'
        const base = row.angle + (temple ? side * 0.095 : 0)
        const span = row.length(y)
        const wave = PI * jitter(),
          phase = 2 * PI * random()
        const lift = 4 + 8 * random(),
          spread = 3 + 6 * random()
        const silver = row.grey + 0.13 * jitter()
        const guide = []
        let yy = y,
          zz = z,
          heading = base
        for (let i = 0; i <= steps; i++) {
          const u = i / steps
          guide.push([yy, zz])
          const x = Math.round(190 - zz),
            v = Math.round(565 - yy)
          const cell = 4 * (x + width * (v + (side > 0 ? height : 0)))
          const valid = x >= 0 && x < width && v >= 0 && v < height
          const confidence = valid ? chart[cell + 3] / 255 : 0
          const tilt = confidence ? (chart[cell + 2] - 128) / 78 : 0
          const intent = base + row.curl * sin(7 * u + wave) - row.drift * u * u
          heading = lerp(heading, lerp(intent, tilt, 0.59 * confidence), 0.38)
          yy -= (span / steps) * cos(heading)
          zz -= (span / steps) * sin(heading)
        }
        for (let k = 0; k < hairs; k++) {
          const mass = k === 0,
            loose = k === 4 && random() < 0.12
          const bright = !mass && random() < silver
          const tone = bright ? 7 + Math.floor(3 * random()) : Math.floor((mass ? 3 : 6) * random())
          const color = palette[zone][tone]
          const widthHair = mass ? (edge ? 0.61 : 1.04) + random() * 0.85 : 0.088 + 0.112 * random()
          const strength = mass ? (edge ? 0.61 : 0.72) : bright ? 1.62 : 1.52
          const dy = spread * jitter(),
            dz = spread * jitter(),
            drift = 8 * jitter()
          const ph = phase + 0.54 * jitter()
          const liftHair = lift + (mass ? -3 : loose ? 11 : 3 + jitter() * 4) + (ear ? 9 : 0)
          for (let i = 0; i <= steps; i++) {
            const u = i / steps,
              arch = sin(u * PI)
            const rise = guide[i][0] + dy + u * drift
            const depth =
              guide[i][1] + dz + arch * (5 * sin(ph + u * 7) + 1.7 * sin(2 * ph + u * 13)) + drift * u
            const r = radius(rise, depth)
            if (r < 95) break
            // Tips in front of the upper helix curl out over the ear.
            // Taper off in either direction before reaching the face.
            const helix = ear ? smoothstep(depth, -115, -78) * (1 - smoothstep(depth, -31, 16)) : 0
            const dr = arch * (liftHair + 3.1 * sin(4.7 * u + ph)) + 0.8 + (ear ? 14 + 29 * helix : 2) * u
            to.set(9 + side * (r + dr), rise, depth)
            if (i) {
              d.subVectors(to, from)
              if (d.lengthSq() > 28 * 28 || d.lengthSq() < 0.09) break
              centre[cursor] = (from.x + to.x) * 0.5
              centre[cursor + 1] = (from.y + to.y) * 0.5
              centre[cursor + 2] = (from.z + to.z) * 0.5
              centre[cursor + 3] = u * u * (nape ? 0.13 : loose ? 0.89 : 0.38)
              d.multiplyScalar(0.57).toArray(axis, cursor)
              axis[cursor + 3] = widthHair * (1 - 0.68 * u ** 5)
              color.toArray(pigment, cursor)
              pigment[cursor + 3] = strength * (0.08 + 0.92 * arch)
              cursor += 4
            }
            from.copy(to)
          }
        }
      }
  }
  return buildHairCloud(
    shell,
    shell.getObjectByName('Mechones'),
    inspect,
    centre,
    axis,
    pigment,
    cursor,
    true,
  )
}
