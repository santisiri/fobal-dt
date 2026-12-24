import * as THREE from 'three'
import { hairPigment } from './beto-pelo-pigmento.js'

// Each sample represents an axially symmetric 3D Gaussian. Project the
// principal axis through the perspective Jacobian and retain the circular
// cross-section even when the hair points directly at the viewer. The
// pixel filter conserves integrated density at the finest silver tips.
const vertex = /* glsl */ `
  #include <colorspace_pars_fragment>
  uniform vec2 resolution,lag;
  uniform float footprint;
  uniform bool templeDetail,displaySRGB;
  attribute vec4 centre,axis,pigment;
  varying vec2 ellipse;
  varying vec4 dye;
  void main(){
    vec3 p=centre.xyz;
    vec3 offset=vec3(-lag.x*p.z,lag.y*p.z,lag.x*p.x-lag.y*(p.y-302.));
    vec4 mv=modelViewMatrix*vec4(p+centre.w*offset,1.);
    vec3 N=normalize(normalMatrix*vec3(p.x-9.,p.y-302.,p.z));
    // Keep the flyaways past the silhouette. Only the far side of
    // the opaque skull can be skipped before projecting the covariance.
    if(dot(N,-mv.xyz)<-.66*length(mv.xyz)){
      gl_Position=vec4(2.,2.,2.,1.);
      return;
    }
    vec4 clip=projectionMatrix*mv;
    vec3 tangent=mat3(modelViewMatrix)*axis.xyz;
    float scale=.5*resolution.y*projectionMatrix[1][1]/clip.w;
    vec2 projected=scale*(tangent.xy+tangent.z*mv.xy/clip.w);
    float major=length(projected);
    vec2 u=major>.00001?projected/major:vec2(1.,0.);
    vec2 v=vec2(-u.y,u.x);
    float minor=scale*axis.w*length(modelViewMatrix[0].xyz);
    vec2 src=vec2(length(vec2(major,minor)),minor)*footprint;
    vec2 sigma=sqrt(src*src+.1369);
    // The optical axis moves at high magnification. Skip highlights for
    // any complete ellipse outside the cropped projection, including tips.
    vec2 bound=5.35*(abs(u)*sigma.x+abs(v)*sigma.y)/resolution;
    if(any(greaterThan(abs(clip.xy),clip.w*(vec2(1.)+bound)))){
      gl_Position=vec4(2.,2.,2.,1.);
      return;
    }
    float integral=src.x*src.y/(sigma.x*sigma.y);
    ellipse=position.xy*2.67;
    vec2 shift=mat2(u,v)*(ellipse*sigma);
    // Preserve depth along the footprint where it intersects the forehead.
    mv.z+=ellipse.x*footprint*tangent.z*major*footprint/sigma.x;
    gl_Position=projectionMatrix*mv;
    gl_Position.xy=(clip.xy/clip.w+2.*shift/resolution)*gl_Position.w;
    vec3 V=normalize(-mv.xyz),T=normalize(tangent);
    vec3 K=normalize(vec3(-.78,1.,.85)),F=normalize(vec3(.92,.27,.68));
    vec3 R=normalize(vec3(-1.,.52,-.78));
    float warm=max(0.,dot(N,K)), cool=max(0.,dot(N,F)),rim=max(0.,dot(N,R));
    float s=dot(T,normalize(K+V))+.067;
    float t=dot(T,normalize(F+V))-.056;
    vec3 light=vec3(.48,.46,.46)+vec3(.69,.51,.39)*warm+vec3(.38,.48,.68)*cool;
    vec3 spec=warm*exp(-39.*s*s)*vec3(.037,.031,.026)+cool*exp(-27.*t*t)*vec3(.014,.02,.027);
    vec3 scatter=vec3(.16,.086,.034)*rim*rim;
    #ifdef TEMPLE
    // Narrow glint with a warmer displaced response. A few loose tips
    // transmit the backlight, while thicker groups absorb it.
    float shine=exp(-118.*(s+.04)*(s+.04))*warm + exp(-93.*t*t)*cool;
    vec3 lightBack=vec3(.013,.008,.006)*exp(-19.*(s-.18)*(s-.18))*warm;
    float silk=smoothstep(.012,.15,pigment.r);
    vec3 shineColor=(.007+.065*silk)*vec3(1.,.985,.982)*shine;
    vec3 tipLight=mix(.48,.99,centre.w)*scatter;
    dye=vec4(pigment.rgb*light+spec*.27+lightBack+shineColor+tipLight,pigment.a*integral);
    #else
    // Retain the base at the part. The profile has its own finer
    // contours along the sideburn, where the old dabs look too heavy.
    float side=templeDetail ? smoothstep(128.,174.,abs(p.x-9.))*(1.-smoothstep(211.,329.,p.y)) : 0.;
    dye=vec4(pigment.rgb*light+spec+scatter,pigment.a*integral*(1.-.77*side));
    #endif
    // Each lobe carries one dye. Convert the four corners rather than
    // repeatedly converting every overlapping fragment at macro scale.
    if(displaySRGB) dye=sRGBTransferOETF(dye);
  }`
const fragment = /* glsl */ `
  varying vec2 ellipse;
  varying vec4 dye;
  void main() {
    float weight=max(0.,exp(-.5*dot(ellipse,ellipse))-.0281);
    gl_FragColor=vec4(dye.rgb,1.-exp(-dye.a*weight));
  }`

const { sin, abs, PI } = Math
const { smoothstep } = THREE.MathUtils
const V = THREE.Vector3

// A follicle starts on GNM's actual neutral frontal surface. The original
// shell has a different vertex layout and is offset above the temples.
function forehead(geometry) {
  const p = geometry.attributes.gnmRest
  const rows = Array.from({ length: 24 }, () => [])
  const point = (i) => new V().fromBufferAttribute(p, geometry.index.getX(i))
  for (let j = 0; j < geometry.groups[0].count; j += 3) {
    const a = point(j),
      b = point(j + 1),
      c = point(j + 2)
    if (Math.max(a.z, b.z, c.z) < 80) continue
    const from = Math.max(0, Math.floor((Math.min(a.y, b.y, c.y) - 300) / 8))
    const to = Math.min(rows.length - 1, Math.floor((Math.max(a.y, b.y, c.y) - 300) / 8))
    for (let i = from; i <= to; i++) rows[i].push(a, b, c)
  }
  const ray = new THREE.Ray(new V(), new V(0, 0, 1)),
    hit = new V()
  return (x, y) => {
    const row = rows[Math.floor((y - 300) / 8)]
    if (!row) return null
    ray.origin.set(9 + x, y, 0)
    let z = 0
    for (let j = 0; j < row.length; j += 3)
      if (ray.intersectTriangle(row[j], row[j + 1], row[j + 2], false, hit)) z = Math.max(z, hit.z)
    return z > 90 ? new V(9 + x, y, z + 0.24) : null
  }
}

export function createHairCloud(shell, head, tufts, inspect = false) {
  const locks = shell.getObjectByName('Mechones')
  const palette = Object.fromEntries(
    Object.entries(hairPigment).map(([k, colors]) => [k, colors.map((c) => new THREE.Color(c))]),
  )
  let seed = 2590
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  const jitter = () => 2 * random() - 1
  // Allocate the instance data once, independently of the render target.
  // The upper bound adds every sampled ribbon edge, a full set of 7-segment
  // roots and room for the combed 11-segment tresses below.
  const capacity =
    Math.ceil(locks.geometry.attributes.position.count / 14) +
    Math.ceil(tufts.geometry.attributes.position.count / 16) +
    465 * 5 * 7 +
    1500 * 11
  const centre = new Float32Array(capacity * 4),
    axis = new Float32Array(capacity * 4),
    pigment = new Float32Array(capacity * 4)
  let cursor = 0
  const tangent = new V()
  function sample(a, b, width, color, density, tip) {
    tangent.subVectors(b, a)
    if (tangent.lengthSq() < 0.09) return
    centre[cursor] = (a.x + b.x) * 0.5
    centre[cursor + 1] = (a.y + b.y) * 0.5
    centre[cursor + 2] = (a.z + b.z) * 0.5
    centre[cursor + 3] = tip
    tangent.multiplyScalar(0.56).toArray(axis, cursor)
    axis[cursor + 3] = width
    color.toArray(pigment, cursor)
    pigment[cursor + 3] = density
    cursor += 4
  }

  // Lay a darker, soft mass beneath the existing fine ribbons, including
  // the sideburns and the loose ends at the nape. Strand memory is paired
  // vertices; skip discontinuities at the transition to a new strand.
  function undercoat(mesh, step) {
    const { position: p, axis: dir, freeTip: tip, fiber } = mesh.geometry.attributes
    const a = new V(),
      b = new V(),
      d = new V(),
      n = new V()
    for (let i = 0; i < p.count - 2; i += 2 * step) {
      a.fromBufferAttribute(p, i)
      b.fromBufferAttribute(p, i + 2)
      d.subVectors(b, a)
      if (d.lengthSq() > 525 || d.normalize().dot(n.fromBufferAttribute(dir, i)) < 0.8) continue
      const temple = abs(a.x - 9) > 153 && a.z > 53 && a.y < 420
      const colors = temple
        ? palette.temple
        : a.y < 220
          ? palette.nape
          : a.y < 410
            ? palette.side
            : palette.crown
      const silver = fiber.getZ(i) > 0.061
      const density = silver ? 0.54 : 0.83
      const tone = silver ? 5 + Math.floor(random() * 3) : Math.floor(random() ** 1.45 * 5)
      const width = (0.37 + fiber.getY(i) * 0.95) * (silver ? 0.68 : 1)
      sample(a, b, width, colors[tone], density, tip.getX(i))
    }
  }
  undercoat(locks, 7)
  undercoat(tufts, 8)

  const scalp = forehead(head.geometry)
  const path = new THREE.CubicBezierCurve3()
  const a = new V(),
    b = new V()
  function strand(width, tone, strength, steps, lag, root = false) {
    a.copy(path.v0)
    for (let k = 1; k <= steps; k++) {
      const t = k / steps
      path.getPoint(t, b)
      const taper = root ? 0.04 + 0.96 * smoothstep(t, 0.04, 0.69) : 0.44 + 0.56 * sin(t * PI)
      sample(a, b, width * (1 - 0.58 * t ** 4), tone, strength * taper, t * t * lag)
      a.copy(b)
    }
  }
  // Light, irregular recession at the centre, then a denser swept wave
  // to the left and the short split over the right temple. Stagger the
  // roots vertically so the hard lower lip of the cap disappears.
  for (let i = 0; i < 465; i++) {
    const x = 157 * jitter(),
      side = x > 95 ? 1 : -1
    const corner = smoothstep(abs(x), 115, 161)
    const fringe = sin(0.046 * x) + 0.5 * sin(0.127 * x) + 0.19 * sin(0.32 * x)
    const start = 428 + 0.063 * abs(x) - 43 * corner + 4.6 * fringe - 15 * random() ** 2
    const extent = 24 + 42 * random()
    const turn = side * (14 + random() * 43)
    const tuft = random()
    for (let k = 0; k < 5; k++) {
      const root = scalp(x + 4 * jitter(), start + 6 * jitter() - random() ** 5 * 13)
      if (!root) continue
      const rise = extent + 9 * jitter()
      const reach = turn + 10 * jitter()
      const arc = 8 * jitter() + 8 * sin(0.113 * x + fringe)
      path.v0.copy(root)
      path.v1.set(root.x + arc + 0.24 * reach, root.y + 9, root.z + 12)
      path.v2.set(root.x + reach * 0.41 - 0.43 * arc, root.y + rise * 0.79, root.z + 37)
      path.v3.set(root.x + reach, root.y + rise, root.z + 46 - 30 * corner)
      const silver = random() < 0.009 + 0.03 * corner
      const tone = silver ? 7 + Math.floor(random() * 3) : Math.floor(tuft * 3 + random() * 2)
      strand(0.085 + 0.13 * random(), palette.crown[tone], 0.85, 7, 0.17, true)
    }
  }

  // Cubic guide shapes in head coordinates taken from the alternating
  // waves and silver tufts of the generated frontal and profile panels.
  function lock(guide, zone, count, radius, grey, lag = 0.57) {
    const density = zone === 'temple' ? 0.65 : zone === 'crown' && count > 20 ? 1.18 : 0.93
    for (let i = 0; i < count; i++) {
      const offset = new V(jitter(), jitter(), jitter()).multiplyScalar(radius)
      const silver = random() < grey
      const tone = silver ? 7 + Math.floor(random() * 3) : Math.floor(5 * random())
      for (let j = 0; j < 4; j++) {
        const p = path['v' + j].fromArray(guide[j])
        p.addScaledVector(offset, j === 0 ? 0.56 : 1)
        p.x += radius * jitter() * 0.55
        p.y += radius * jitter() * 0.45
        p.z += radius * jitter() * 0.42
      }
      strand(0.11 + 0.19 * random(), palette[zone][tone], density, 11, lag)
    }
  }
  lock(
    [
      [112, 447, 230],
      [60, 467, 285],
      [-55, 560, 237],
      [-133, 522, 228],
    ],
    'crown',
    115,
    14,
    0.21,
  )
  lock(
    [
      [100, 452, 238],
      [8, 466, 306],
      [-84, 549, 239],
      [-168, 473, 196],
    ],
    'crown',
    105,
    12,
    0.14,
  )
  lock(
    [
      [78, 445, 246],
      [-19, 494, 282],
      [-26, 508, 284],
      [-116, 475, 255],
    ],
    'crown',
    107,
    9,
    0.22,
  )
  lock(
    [
      [2, 443, 238],
      [-68, 413, 261],
      [-80, 496, 276],
      [-163, 476, 199],
    ],
    'crown',
    79,
    8,
    0.24,
  )
  lock(
    [
      [125, 454, 209],
      [149, 401, 228],
      [115, 378, 246],
      [88, 391, 241],
    ],
    'crown',
    11,
    10,
    0.09,
    0.88,
  )
  for (const s of [-1, 1]) {
    const mirror = (rows) => rows.map(([x, y, z]) => [9 + s * x, y, z])
    lock(
      mirror([
        [159, 389, 171],
        [182, 344, 174],
        [226, 345, 123],
        [227, 238, 76],
      ]),
      'temple',
      101,
      13,
      0.33,
    )
    lock(
      mirror([
        [172, 362, 152],
        [218, 315, 150],
        [226, 340, 80],
        [214, 227, 99],
      ]),
      'temple',
      86,
      13,
      0.31,
    )
    lock(
      mirror([
        [126, 454, 210],
        [195, 419, 197],
        [221, 346, 121],
        [220, 286, 114],
      ]),
      'side',
      115,
      15,
      0.18,
    )
    lock(
      mirror([
        [210, 435, 86],
        [279, 353, 53],
        [212, 305, -24],
        [235, 250, -64],
      ]),
      'side',
      83,
      14,
      0.22,
    )
    lock(
      mirror([
        [214, 314, 102],
        [198, 255, 122],
        [218, 232, 111],
        [207, 175, 90],
      ]),
      'side',
      51,
      9,
      0.15,
    )
    lock(
      mirror([
        [213, 263, -80],
        [218, 146, -161],
        [176, 66, -139],
        [173, 63, -64],
      ]),
      'nape',
      86,
      19,
      0.18,
      0.09,
    )
  }

  return buildHairCloud(shell, locks, inspect, centre, axis, pigment, cursor)
}

export function buildHairCloud(shell, locks, inspect, centre, axis, pigment, cursor, temporal = false) {
  const geometry = new THREE.InstancedBufferGeometry()
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], 3),
  )
  geometry.setIndex([0, 1, 2, 2, 1, 3])
  if (cursor > centre.length) throw Error('La nube de pelo superó la cantidad de fibras prevista.')
  for (const [name, data] of Object.entries({ centre, axis, pigment }))
    geometry.setAttribute(name, new THREE.InstancedBufferAttribute(data.subarray(0, cursor), 4))
  geometry.instanceCount = cursor / 4
  const resolution = new THREE.Vector2()
  const material = new THREE.ShaderMaterial({
    defines: temporal ? { TEMPLE: 1 } : {},
    uniforms: {
      resolution: { value: resolution },
      displaySRGB: { value: true },
      lag: locks.material.uniforms.lag,
      templeDetail: { value: false },
      footprint: { value: inspect ? 0.245 : 1 },
    },
    vertexShader: vertex,
    fragmentShader: fragment,
    transparent: true,
    depthWrite: false,
  })
  material.onBeforeRender = (renderer) => {
    renderer.getDrawingBufferSize(resolution)
    material.uniforms.displaySRGB.value =
      !renderer.getRenderTarget() && renderer.outputColorSpace === THREE.SRGBColorSpace
  }
  const mesh = new THREE.Mesh(geometry, material)
  mesh.name = temporal ? 'Beto · gaussianas de las sienes' : 'Beto · gaussianas de pelo'
  mesh.renderOrder = temporal ? 1 : -1
  mesh.frustumCulled = false
  mesh.raycast = () => {}
  shell.add(mesh)
  return mesh
}
