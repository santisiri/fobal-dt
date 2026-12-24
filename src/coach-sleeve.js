import * as THREE from 'three'

const { cos, exp, PI, sin } = Math
const { smoothstep } = THREE.MathUtils
const ridge = (x, width) => exp(-((x / width) ** 2))

// Wrist frame: fingers point up +Y, back of hand faces +Z. Turn the
// elastic over the edge so the inside remains visible when the wrist bends.
// [distance towards the elbow, half width, half depth, shade, rib height]
const cuff = [
  [52, 58, 41, 0.12, 0],
  [4, 66, 47, 0.22, 0],
  [-9, 70, 49, 0.43, 0],
  [-12, 72, 51, 0.59, 0],
  [-13, 76, 55, 0.83, 0.15],
  [-11, 80, 59, 1.02, 0.6],
  [-7, 81, 60, 0.85, 1],
  [-4, 80, 59, 0.57, 0.8],
  [-1, 81, 60, 0.85, 1],
  [16, 82, 61, 0.86, 1],
  [38, 85, 64, 0.85, 1],
  [46, 87, 66, 0.75, 0.9],
  [49, 86, 65, 0.51, 0.5],
  [52, 88, 67, 0.85, 0.35],
  [56, 88, 68, 0.51, 0.12],
  [58, 87, 67, 0.32, 0],
]

// The gold piping runs along the outer forearm. Let it follow the gathers
// and twist around the wrist as the palm turns in against the jacket.
function seam(d) {
  return 0.69 + 0.31 * smoothstep(d, 56, 603) + 0.025 * sin(d * 0.027)
}

function shell(d, a) {
  const arm = smoothstep(d, 68, 490)
  const puff = smoothstep(d, 58, 94)
  const gathers = 0.5 * sin(12 * a + d * 0.019) + 0.31 * sin(21 * a - d * 0.032) + 0.19 * sin(7 * a)
  // Short axial gathers at the elastic flatten into broad diagonal folds.
  const pinch = ridge(d - 84, 53) * gathers
  const wrinkle = ridge(d - 135 - 33 * sin(a + 0.2), 13) + 0.72 * ridge(d - 209 + 37 * sin(a), 19)
  const elbow = ridge(d - 525, 110) * sin(d * 0.073 - 2.6 * sin(a + 0.4))
  const join = ridge(a - seam(d), 0.066)
  const fold = puff * (17 * pinch - 11 * wrinkle + 6 * sin(5 * a - d * 0.012) + 9 * elbow - 3 * join)
  const x = (88 + 20 * puff + 33 * arm + fold) * sin(a) - 13 * arm
  const z = (68 + 24 * puff + 38 * arm + fold) * cos(a) + 9 * arm
  const shade = (0.38 + 0.62 * puff) * (1 + 0.21 * pinch - 0.24 * wrinkle - 0.38 * join)
  return [x, -d + 4 * cos(2 * a + 0.4) * (1 - arm), z, shade]
}

// Use an unbroken strip from the elastic all the way to the shoulder.
// Signed distance from the braid is in fabric coordinates, so both the
// highlight and its shadow follow the cloth around a bent elbow.
function tracksuit(photo) {
  const material = new THREE.MeshLambertMaterial({ map: photo, vertexColors: true })
  material.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'attribute vec3 piping; varying vec3 tape;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
     #include <begin_vertex>
     tape=piping;
   `,
      )
    shader.fragmentShader =
      'varying vec3 tape;\n' +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `
   #include <color_fragment>
   // A narrow stitched inset finishes the shoulder panel. The gold
   // trim ends in the cross seam at the back of the elbow.
   float stitch=min(abs(tape.z-606.),abs(tape.z-1010.));
   diffuseColor.rgb*=1.-.47*exp(-stitch*stitch*.035)+.28*exp(-pow(abs(stitch-7.),2.)*.24);
   float edge=abs(tape.x);
   float aa=clamp(fwidth(tape.x),.4,6.);
   float cord=1.-smoothstep(3.6-aa*.5,3.6+aa*.5,edge);
   float sheen=.70+.3*exp(-.23*(tape.x+1.)*(tape.x+1.));
   diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.82,.415,.048)*sheen,cord*smoothstep(.5,.94,tape.y)*(1.-smoothstep(603.,609.,tape.z)));
   `,
      )
  }
  return material
}

export function createSleeve(photo) {
  const segments = 96
  const sections = [],
    profile = [],
    colors = [],
    uvs = [],
    piping = [],
    triangles = []
  function ring(part, t, d, sample) {
    const start = profile.length / 3
    sections.push({ part, t, d, start })
    for (let i = 0; i < segments; i++) {
      const a = (2 * PI * i) / segments - PI
      const [x, y, z, shade] = sample(a)
      profile.push(x, y + d, z)
      colors.push(shade, shade, shade)
      uvs.push((408 + 114 * sin(a)) / 1254, 1 - (945 + Math.min(d, 1260) * 0.22) / 1254)
      piping.push(
        135 * sin(a - seam(d)),
        part === 0 ? 0 : cos(a - seam(d)),
        d + 10 * sin(2 * a) * smoothstep(d, 320, 520),
      )
      if (start) {
        const b = start + i,
          c = start + ((i + 1) % segments)
        triangles.push(b - segments, b, c - segments, c - segments, b, c)
      }
    }
  }
  for (const [d, w, h, shade, knit] of cuff) {
    ring(0, 0, d, (a) => {
      const rib = knit * cos(40 * a + 0.014 * d)
      return [
        (w + 1.15 * rib) * sin(a),
        -d + 4 * cos(2 * a + 0.4) * smoothstep(d, 0, 58),
        (h + 1.15 * rib) * cos(a),
        shade * (1 + 0.28 * rib),
      ]
    })
  }
  // Reserve the last section of the forearm for the rolling elbow.
  for (let d = 61; d <= 373; d += d < 175 ? 6 : 11) ring(1, (d - 61) / 312, d, (a) => shell(d, a))
  for (let i = 0; i <= 24; i++) {
    const t = i / 24,
      d = 382 + 341 * t
    ring(2, t, d, (a) => shell(d, a))
  }
  for (let i = 1; i <= 32; i++) {
    const t = i / 32,
      d = 723 + 455 * t
    ring(3, t, d, (a) => {
      const [x, y, z, shade] = shell(d, a)
      const bulge = 1 + 0.18 * smoothstep(t, 0, 0.61)
      const cap = Math.sqrt(1 - smoothstep(t, 0.69, 1))
      const crease = ridge(t - 0.3 + 0.1 * sin(a * 2), 0.033) + 0.6 * ridge(t - 0.17 - 0.1 * sin(a), 0.036)
      const width = (bulge - 0.08 * crease) * cap
      return [x * width, y, z * width, shade * (1.27 - 0.35 * crease + 0.12 * sin(6 * a - 8 * t))]
    })
  }
  const geometry = new THREE.BufferGeometry()
  const positions = new THREE.BufferAttribute(new Float32Array(profile.length), 3)
  positions.setUsage(THREE.DynamicDrawUsage)
  geometry.setAttribute('position', positions)
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geometry.setAttribute('piping', new THREE.Float32BufferAttribute(piping, 3))
  geometry.setIndex(triangles)
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1700)
  geometry.computeVertexNormals()
  geometry.attributes.normal.setUsage(THREE.DynamicDrawUsage)
  const mesh = new THREE.Mesh(geometry, tracksuit(photo))
  mesh.name = 'Manga y puño del DT'
  mesh.castShadow = mesh.receiveShadow = true
  const down = new THREE.Vector3(0, -1, 0)
  const inv = new THREE.Matrix4(),
    elbow = new THREE.Vector3(),
    shoulder = new THREE.Vector3()
  const fore = new THREE.Vector3(),
    upper = new THREE.Vector3(),
    axis = new THREE.Vector3(),
    out = new THREE.Vector3()
  const first = new THREE.Quaternion(),
    bend = new THREE.Quaternion(),
    q = new THREE.Quaternion()
  const x = new THREE.Vector3(),
    y = new THREE.Vector3(),
    z = new THREE.Vector3(),
    origin = new THREE.Vector3(),
    radial = new THREE.Vector3()
  function fit(wrist, arm) {
    wrist.updateMatrix()
    inv.copy(wrist.matrix).invert()
    elbow.copy(arm.elbow).applyMatrix4(inv)
    shoulder.copy(arm.shoulder).applyMatrix4(inv)
    const length = elbow.length(),
      bicep = upper.subVectors(shoulder, elbow).length()
    upper.normalize()
    fore.copy(elbow).normalize()
    axis.crossVectors(fore, upper).normalize()
    out.crossVectors(fore, axis)
    first.setFromUnitVectors(down, fore)
    // Trim both straight segments by the same amount. A circular fillet
    // is tangent to both bones and keeps the elbow closed at full flexion.
    const angle = fore.angleTo(upper),
      slope = Math.tan(angle * 0.5)
    const cut = Math.min(length * 0.49, bicep * 0.48, 136 * slope)
    const radius = cut / Math.max(0.00001, slope)
    const padding = radius * (1 / cos(angle * 0.5) - 1)
    const cloth = 1 / wrist.scale.y
    const inside = Math.min(1, radius / (166 * cloth))
    for (const { part, t, d, start } of sections) {
      let bulge = 0
      if (part < 2) {
        const reach = part === 0 ? d : 61 + (length - cut - 69) * t
        const follow = 0.4 + 0.6 * smoothstep(reach, -40, 138)
        q.identity().slerp(first, follow)
        radial.copy(out)
        origin.copy(down).lerp(fore, follow).multiplyScalar(reach)
        // Keep the hidden inner turn of the cuff sewn to the wrist.
        if (!start) {
          q.identity()
          origin.copy(down).multiplyScalar(d)
        }
      } else {
        const theta = part === 2 ? angle * t : angle
        bend.setFromAxisAngle(axis, theta)
        q.multiplyQuaternions(bend, first)
        radial.copy(out).applyQuaternion(bend)
        if (part === 2) {
          origin
            .copy(elbow)
            .addScaledVector(fore, -cut + radius * sin(theta))
            .addScaledVector(out, radius * (cos(theta) - 1))
          bulge = padding * 0.72 * sin(PI * t) ** 2
        } else origin.copy(elbow).addScaledVector(upper, cut + (bicep - cut) * t)
      }
      x.set(1, 0, 0).applyQuaternion(q)
      y.set(0, 1, 0).applyQuaternion(q)
      z.set(0, 0, 1).applyQuaternion(q)
      // Pinch the inside of the elbow before the fabric turns, and
      // keep its outer padding clear of that tight inner radius.
      const width = 1 + (cloth - 1) * smoothstep(d, 138, 596)
      x.multiplyScalar(width)
      z.multiplyScalar(width)
      const pinch = (1 - inside) * smoothstep(d, 210, 382) * (1 - smoothstep(d, 723, 900))
      const across = x.dot(radial),
        depth = z.dot(radial)
      const buf = positions.array
      for (let i = start * 3, end = i + segments * 3; i < end; i += 3) {
        const a = profile[i],
          b = profile[i + 1],
          c = profile[i + 2]
        const r = across * a + depth * c
        const offset = r < 0 ? -r * pinch : (r * bulge) / (140 * cloth)
        buf[i] = origin.x + a * x.x + b * y.x + c * z.x + radial.x * offset
        buf[i + 1] = origin.y + a * x.y + b * y.y + c * z.y + radial.y * offset
        buf[i + 2] = origin.z + a * x.z + b * y.z + c * z.z + radial.z * offset
      }
    }
    positions.needsUpdate = true
    geometry.computeVertexNormals()
  }
  return { mesh, fit }
}
