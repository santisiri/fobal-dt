import * as THREE from 'three'

const { smoothstep, lerp } = THREE.MathUtils
const { hypot, abs, cos, sin, atan2 } = Math
// OpenXR has a continuous surface down to the base of the throat. Unfold
// those rings around the upper spine rather than ending the jaw abruptly
// on the separate cylinder used by the previous character.
export function bindNeck(throat, face, fitted = false) {
  const { geometry, material } = throat
  const position = geometry.attributes.position
  const under = new THREE.MeshStandardMaterial({ color: 0x774a3b, roughness: 0.78 })
  const geo = face.geometry,
    rest = geo.attributes.gnmRest
  const vertices = []
  for (const id of new Set(geo.index.array.subarray(0, geo.groups[0].count))) {
    const x = rest.getX(id) - 9,
      y = rest.getY(id),
      z = rest.getZ(id)
    const front = smoothstep(z, 0, 187)
    const start = 89 - 147 * front
    if (y >= start || z >= 183 || geo.attributes.gnmRegion.getY(id)) continue
    const angle = atan2(x, z * (1 + 0.31 * (1 - smoothstep(y, -93, 39))))
    const f = 1 - smoothstep(y, -116, start)
    const down = 1 - smoothstep(y, -122, -34)
    const height = y - 88 * down * (1 - smoothstep(z, 81, 180))
    const neck = 1 - smoothstep(y, -117, -88)
    const radius = 179 + 16 * smoothstep(y, -32, 91) - 8 * neck
    // Leave clearance for links resting on the clavicles. Anchor the
    // oblique muscle to the mastoid above and the sternum below.
    const band = fitted ? smoothstep(height, -209, -112) * (1 - smoothstep(height, -68, 38)) : 0
    const collar = band * smoothstep(abs(angle), 0.44, 1.3)
    const tilt = 0.54 + 0.88 * smoothstep(height, -170, 53)
    const muscle = fitted
      ? Math.exp(-(((abs(angle) - tilt) / 0.24) ** 2)) *
        smoothstep(height, -198, -130) *
        (1 - smoothstep(height, 16, 97))
      : 0
    const clearance = collar * (8 - 5 * smoothstep(abs(angle), 1.02, 1.55))
    const width = radius + 2 * Math.exp(-(((abs(angle) - 1.45) / 0.24) ** 2)) - clearance
    const depth = lerp(radius + 3, radius - 23, smoothstep(z, -5, 80))
    const extend = 1 - smoothstep(z, 89, 183)
    const u = width * sin(angle),
      v = depth * cos(angle)
    vertices.push({
      i: id * 3,
      f: f * extend,
      height,
      x: u,
      z: v,
      radius: hypot(u, v),
      muscle,
      align: smoothstep(f * extend, 0.0, 0.51),
    })
  }
  let active = false
  const target = new THREE.Vector3()
  const local = new THREE.Matrix4()
  const turn = new THREE.Quaternion()
  const root = new THREE.Vector3()
  const scales = new THREE.Vector3()
  const amount = new THREE.Quaternion()
  const pivot = new THREE.Vector3(9, 149, 0)
  const centre = new THREE.Vector3()
  function deform() {
    if (!active) return
    // Keep the original trunk inside the articulated surface. Below
    // the chain it continues inside the zipped jacket.
    for (let i = 0; i < position.count; i++) {
      const h = position.getY(i)
      const r = 1 - 0.49 * smoothstep(h, -192, -96)
      position.setXYZ(i, 6 + (position.getX(i) - 6) * r, h, position.getZ(i) * r)
    }
  }
  function update() {
    if (!active) return
    face.updateWorldMatrix(true, false)
    local.copy(face.matrixWorld).invert().multiply(throat.parent.matrixWorld)
    local.decompose(root, turn, scales)
    centre.copy(pivot).applyMatrix4(local).sub(pivot)
    const live = geo.attributes.position.array
    for (const { i, f, height, x, z, radius: d, align, muscle } of vertices) {
      // Twist about the spine. The upper part can still open with the jaw.
      // The lower ring is fixed in shoulder space even during a nod.
      amount.identity().slerp(turn, f)
      const R = hypot(live[i] - 9, live[i + 2])
      const tension = muscle * (1.6 - 5.8 * Math.sign(x) * turn.y)
      const ratio = (0.5 * (R + d + hypot(R - d, 17)) + tension) / d
      target.set(
        lerp(live[i] - 9, x * ratio, align),
        lerp(live[i + 1], height, f) - 149,
        lerp(live[i + 2], z * ratio, align),
      )
      target.applyQuaternion(amount).add(pivot).addScaledVector(centre, f)
      target.toArray(live, i)
    }
  }
  return {
    deform,
    update,
    setEnabled: (on) => {
      active = on
      throat.material = on ? under : material
    },
  }
}

// Below the ear use the neck's own pigment and pores. The side of the
// jaw casts a broad penumbra which narrows as it meets the chin.
export const nape = /* glsl */ `
  float below=1.-smoothstep(2.,77.,hy);
  float mastoid=below*(1.-smoothstep(21.,118.,p.z));
  float throat=1.-smoothstep(-87.,-29.,hy);
  float neckMix=max(mastoid,throat*(1.-smoothstep(142.,211.,p.z)));
  float retraction=furrow(hy+10.+.52*(p.z-61.),24.)*furrow(p.z-70.,85.);
  float depthArc=hy-86.*(1.-smoothstep(-122.,-34.,hy))*(1.-smoothstep(81.,180.,p.z));
  vec2 throatChart=vec2(.5+.209*side*angle,.30-.0025*depthArc+.00114*p.z);
  vec4 napeDetail=texture2D(complexionMap,throatChart)-vec4(128./255.);
  vec3 sides=vec3(.309,.145,.091)*(1.-.43*hinge-.13*rear-.32*retraction);
  float tuck=furrow(hy+66.+.32*(p.z-90.),26.)*smoothstep(-20.,83.,p.z);
  float second=furrow(depthArc+122.+12.*sin(3.4*angle),4.);
  sides*=1.-.33*throat*smoothstep(-23.,88.,p.z)-.32*tuck-.066*second;
  sides*=1.-.21*(1.-smoothstep(-119.,-94.,hy));
  sides*=1.+.40*napeDetail.a-.82*napeDetail.r+.29*napeDetail.g;
  diffuseColor.rgb=mix(diffuseColor.rgb,sides,neckMix)*(1.-.19*retraction);
  detail.x=mix(detail.x,.24*napeDetail.a-.12*second,neckMix);
`
