import * as THREE from 'three'
import { fiberDetail } from './coach-fibers.js'

const { abs, cos, sin, min, max, floor, PI } = Math
const { smoothstep, lerp, clamp } = THREE.MathUtils

// Sections running from the front hairline across the crown and down
// the occiput. Each row runs from the part towards one ear. Coordinates
// are lateral distance, height in the atlas, and depth in the coach mesh.
const sections = [
  [
    [0, 206, 227],
    [49, 191, 216],
    [93, 185, 196],
    [130, 192, 171],
    [151, 216, 163],
    [165, 244, 158],
    [178, 295, 146],
    [187, 358, 123],
    [196, 414, 70],
  ],
  [
    [0, 177, 270],
    [46, 166, 261],
    [92, 164, 245],
    [131, 174, 222],
    [163, 197, 202],
    [183, 235, 180],
    [199, 290, 158],
    [208, 342, 121],
    [214, 402, 53],
  ],
  [
    [0, 122, 288],
    [54, 117, 285],
    [109, 123, 264],
    [150, 143, 245],
    [186, 171, 214],
    [213, 203, 185],
    [228, 257, 148],
    [232, 326, 104],
    [224, 389, 23],
  ],
  [
    [0, 58, 232],
    [55, 60, 238],
    [110, 74, 235],
    [160, 101, 215],
    [199, 137, 195],
    [226, 188, 161],
    [248, 242, 120],
    [254, 315, 73],
    [242, 387, -14],
  ],
  [
    [0, 26, 133],
    [55, 28, 152],
    [111, 36, 152],
    [166, 69, 149],
    [210, 114, 131],
    [243, 165, 108],
    [267, 222, 70],
    [269, 295, 26],
    [252, 381, -48],
  ],
  [
    [0, 29, 21],
    [59, 33, 28],
    [117, 51, 31],
    [164, 72, 27],
    [214, 119, 18],
    [247, 164, 13],
    [270, 225, -14],
    [267, 297, -51],
    [246, 401, -85],
  ],
  [
    [0, 65, -102],
    [59, 72, -98],
    [117, 87, -108],
    [164, 111, -112],
    [210, 151, -112],
    [240, 204, -115],
    [256, 260, -119],
    [254, 333, -116],
    [212, 438, -101],
  ],
  [
    [0, 137, -213],
    [62, 139, -210],
    [120, 157, -204],
    [167, 181, -196],
    [205, 215, -190],
    [230, 273, -174],
    [235, 333, -163],
    [221, 418, -131],
    [184, 500, -89],
  ],
  [
    [0, 238, -288],
    [58, 243, -280],
    [113, 254, -266],
    [155, 282, -243],
    [192, 307, -228],
    [210, 364, -211],
    [209, 423, -184],
    [189, 498, -143],
    [161, 560, -77],
  ],
  [
    [0, 355, -299],
    [55, 355, -296],
    [101, 372, -272],
    [144, 389, -249],
    [171, 437, -229],
    [174, 485, -204],
    [175, 526, -166],
    [165, 559, -127],
    [139, 587, -76],
  ],
  [
    [0, 461, -263],
    [51, 464, -262],
    [87, 485, -248],
    [119, 506, -229],
    [144, 534, -209],
    [150, 563, -184],
    [149, 584, -150],
    [133, 598, -120],
    [120, 607, -82],
  ],
  [
    [0, 560, -211],
    [42, 565, -202],
    [70, 579, -191],
    [93, 584, -177],
    [105, 593, -164],
    [111, 597, -145],
    [110, 603, -122],
    [104, 600, -101],
    [93, 591, -88],
  ],
  [
    [0, 602, -80],
    [28, 603, -79],
    [43, 602, -78],
    [54, 601, -75],
    [68, 599, -74],
    [74, 594, -71],
    [78, 591, -69],
    [82, 586, -67],
    [87, 584, -65],
  ],
]

const across = 160,
  along = 96
function spline(a, b, c, d, t) {
  return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)))
}

// Closer cut around the ears and crown, with a recessed part to the right.
// Leave the ends at the nape and the hidden base of the hairline intact.
function shortCut(x, y, z, u, v) {
  const a = abs(u)
  const front = 1 - smoothstep(v, 3.2, 6.5)
  const roll = smoothstep(v, 0.04, 1.6)
  const top = 1 - smoothstep(a, 2.35, 5.7)
  const sweep = top * front * roll
  const curl = sin(4.4 * u + 2.3 * v) + 0.52 * sin(7 * u - 1.7 * v) + 0.25 * sin(13 * u + 3.7 * v)
  const part = Math.exp(-(((u - 2.77 + 0.1 * v) / 0.29) ** 2)) * front
  const side = smoothstep(a, 3.8, 6.9)
  const weight = roll * (1 - smoothstep(v, 5.7, 8.4))
  x *= 1 - 0.069 * roll - 0.054 * side * weight
  x += weight * (1 - top) * (2.2 * curl + 3.5 * sin(2.62 * v + u)) - sweep * (16 + 6 * sin(2 * v + 1.9 * u))
  const fringe = Math.exp(-(((u + 1.8) / 1.5) ** 2)) * (1 - smoothstep(v, 1.25, 3.6))
  y += top * (8 * fringe - 14 * (1 - roll)) + (12 * roll - 7) * part
  y += sweep * (31 + 5 * cos(3 * v)) - weight * top * (1 - front) * 13
  y -= 16 * top * Math.exp(-(((v - 6.05) / 1.03) ** 2))
  y += weight * (2.9 * curl + 3 * sin(3.2 * v + u))
  z -= sweep * (23 + 5 * sin(1.4 * v)) + weight * side * 7 * front
  z += front * (3.5 * curl * roll - 5 * part) - 3 * weight * sin(3 * u + v)
  const taper = 1 - 0.099 * smoothstep(y, 480, 587) * smoothstep(-z, 48, 118)
  return new THREE.Vector3(9 + x * taper, 627 - y, z * taper)
}

function point(u, v, ascenso) {
  const i = floor(u),
    j = floor(v)
  const axis = (k) => {
    const row = (y) => {
      const a = sections[clamp(y, 0, 12)]
      const val = (n) => a[min(8, abs(n))][k] * (k === 0 && n < 0 ? -1 : 1)
      return spline(val(i - 1), val(i), val(i + 1), val(i + 2), u - i)
    }
    return spline(row(j - 1), row(j), row(j + 1), row(j + 2), v - j)
  }
  if (ascenso) return shortCut(axis(0), axis(1), axis(2), u, v)
  const a = abs(u),
    roll = smoothstep(v, 0, 1.4),
    front = 1 - smoothstep(v, 4, 7)
  const wave = sin(3.7 * u + 0.87 * v) + 0.44 * sin(7.67 * u - 1.5 * v) + 0.28 * sin(13.12 * u + v)
  // Sweep the forelock back and off the part. Slightly different heights
  // at the temples keep the silhouette asymmetric even in a front view.
  const weight = front * roll
  const lift = 1 - smoothstep(a, 2, 7.9)
  const part = Math.exp(-(((u - 1.14) / 0.33) ** 2))
  const horizontal = weight * lift * (13 * sin(v * 1.57 + u * 0.24) - 8 * v + 8 * sin(u * 2.7))
  const curls = wave * roll * (3.9 + 3 * front) - 10 * part * weight
  const sway = (7 * sin(1.54 * v + u * 0.38) + 5 * sin(2.97 * v + u)) * (1 - lift) * weight
  const x = axis(0) * (1 - 0.069 * roll) + 9 + horizontal + (curls + 0.7 * sway) * Math.sign(u) * (1 - lift)
  const y =
    axis(1) +
    19 * weight * lift -
    curls * (0.22 + 0.58 * lift) -
    weight * lift * (8 * cos(u * 1.45) + 4 * sin(v * 2)) +
    sway
  const z = axis(2) + (curls + 3 * sin(5 * u + v)) * cos(v * 0.46)
  // At the nape the ends lie against the moving neck. Tuck the bottom
  // of the opaque layer inside its silhouette, leaving only fine tips.
  const taper = 1 - 0.099 * smoothstep(y, 480, 587) * smoothstep(-z, 48, 118)
  return new THREE.Vector3(9 + (x - 9) * taper, 627 - y, z * taper)
}

function mantle(photo, ascenso) {
  const positions = [],
    uv = [],
    groom = [],
    triangles = []
  for (let j = 0; j <= along; j++) {
    const v = (j * 12) / along
    for (let i = 0; i <= across; i++) {
      const u = (i * 16) / across - 8
      const p = point(u, v, ascenso)
      positions.push(p.x, p.y, p.z)
      const x = clamp(p.x + 627, 387, 864)
      const y = clamp(627 - p.y, 47, 375)
      // Turn the atlas back to the crown before reaching the portrait edge.
      const back = max(smoothstep(v, 2.8, 5.4), smoothstep(abs(u), 6.5, 8))
      uv.push(lerp(x, 632 + 19 * u, back) / 1254, 1 - lerp(y, 90 + 42 * sin(v * 0.83), back) / 1254)
      groom.push(u, v)
      if (i * j) {
        const d = positions.length / 3 - 1,
          b = d - across - 1
        triangles.push(b - 1, d, d - 1, b - 1, b, d)
      }
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  geo.setAttribute('groom', new THREE.Float32BufferAttribute(groom, 2))
  geo.setIndex(triangles)
  geo.computeVertexNormals()
  const mat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    defines: ascenso ? { ASCENSO: 1 } : {},
    uniforms: { atlas: { value: photo } },
    vertexShader: `
      attribute vec2 groom;
      varying vec2 fiber,st;
      varying vec3 n,view;
      void main(){
        st=uv; fiber=groom;
        n=normalMatrix*normal;
        vec4 mv=modelViewMatrix*vec4(position,1.);
        view=-mv.xyz;
        gl_Position=projectionMatrix*mv;
      }`,
    fragmentShader: `
      varying vec2 fiber,st;
      varying vec3 n,view;
      uniform sampler2D atlas;
      float hash(float x){return fract(sin(x*71.35)*4217.65);}
      float noise(float t){
        float i=floor(t),s=fract(t);
        return mix(hash(i),hash(i+1.),s*s*(3.-2.*s));
      }
      void main(){
        float u=fiber.x,v=fiber.y;
        vec3 normal=normalize(n);
        vec3 eye=normalize(view);
        float f=u+.09*sin(1.5*v+u*.62)+.030*sin(3.57*v+.98*u)+.08*v;
        #ifdef ASCENSO
          float comb=(1.-smoothstep(3.6,5.6,v))*(1.-smoothstep(3.3,5.9,abs(u)));
          f+=comb*mix(.87,-.38,smoothstep(2.32,2.85,u+.1*v))*v;
        #endif
        float tuft=noise(4.*f),grain=noise(f*12.+.12*sin(v*4.+f));
        float line=f*47.+.51*sin(4.*v+7.*f);
        float individual=mix(noise(line),.48,smoothstep(.37,1.65,fwidth(line)));
        float gloss=pow(max(0.,1.-abs(dot(normal,eye)-.61)),3.);
        float silver=smoothstep(3.6,6.9,abs(u))*(1.-smoothstep(2.,6.,v));
        vec3 base=texture2D(atlas,st).rgb;
        base=min(base,vec3(.088,.075,.062));
        float value=(.31+tuft*.78)*(.63+.69*grain)*(.5+individual*.92);
        vec3 locks=vec3(.012,.009,.009)*(.73+.9*gloss)+vec3(.038,.04,.042)*silver*grain*grain;
        vec3 hair=mix(locks,base,.52-.30*smoothstep(2.,5.,v))*value;
        float edge=pow(max(0.,1.-abs(dot(eye,normal))),3.);
        float rim=smoothstep(.05,.88,dot(normal,normalize(vec3(-1.,.73,-.35))));
        hair+=vec3(.32,.18,.084)*rim*(.23+.91*edge)*value;
        hair+=vec3(.031,.038,.051)*gloss*.38*value;
        #ifdef ASCENSO
          vec3 dark=vec3(.027,.029,.034)*(1.+.4*gloss);
          vec3 salt=vec3(.135,.136,.144)*silver*(.35+grain);
          hair=mix(hair,(dark+salt)*value,.79);
          hair+=vec3(.12,.11,.11)*rim*.29*value;
        #endif
        hair*=.51+.49*smoothstep(.0,1.13,v);
        gl_FragColor=vec4(hair,1.);
        #include <colorspace_fragment>
      }`,
  })
  const mesh = new THREE.Mesh(geo, mat)
  mesh.name = 'Cabello'
  return mesh
}

// Resolve tapered strands in screen pixels. The tangent sets the width of
// each ribbon and carries its directional highlights around a curved lock.
const vertex = /* glsl */ `
  uniform vec2 resolution;
  uniform vec2 lag;
  uniform float thickness;
  uniform float silverUndercoat;
  attribute vec3 axis;
  attribute float freeTip;
  attribute vec4 fiber;
  varying vec2 strip;
  varying vec3 shade;
  void main(){
    vec3 offset=vec3(-lag.x*position.z,lag.y*position.z,
                      lag.x*position.x-lag.y*(position.y-302.));
    vec4 eye=modelViewMatrix*vec4(position+freeTip*offset,1.);
    gl_Position=projectionMatrix*eye;
    vec3 t=mat3(modelViewMatrix)*axis;
    vec2 side=normalize(vec2(-t.y,t.x)+.000001);
    float px=.5*resolution.y*projectionMatrix[1][1]*length(t)/gl_Position.w;
    float w=px*fiber.y*thickness;
    float coverage=max(w+.83,1.68);
    gl_Position.xy+=side*fiber.x*coverage*gl_Position.w/resolution;
    strip=vec2(fiber.x,min(.86,w/coverage));
    vec3 T=normalize(t);
    vec3 N=normalize(normalMatrix*normal);
    vec3 V=normalize(-eye.xyz);
    vec3 K=normalize(vec3(-.78,1.,.85)),F=normalize(vec3(.92,.27,.68));
    vec3 R=normalize(vec3(-1.,.52,-.78));
    float warm=max(.0,dot(N,K)),cold=max(.0,dot(N,F));
    float rim=smoothstep(.12,.8,dot(N,R));
    float s=dot(T,normalize(K+V))+.1;
    float q=dot(T,normalize(F+V))-.04;
    float edge=1.-max(0.,dot(N,V));
    vec3 glints=vec3(1.,.80,.6)*warm*exp(-32.*s*s)
               +vec3(.5,.65,.9)*cold*exp(-20.*q*q);
    vec3 scatter=vec3(1.,.52,.19)*rim*(.14+.65*edge*edge);
    vec3 light=vec3(.25,.23,.22)+vec3(.81,.57,.42)*warm+vec3(.3,.37,.53)*cold;
    shade=fiber.z*light+fiber.w*(.079*glints+.34*scatter);
    // On a salt-and-pepper undercoat, ease the two original painted-in
    // streaks into a subtler highlight along the temples.
    float temple=smoothstep(136.,177.,abs(position.x-9.))*smoothstep(55.,115.,position.z)
                *smoothstep(265.,332.,position.y)*(1.-smoothstep(390.,450.,position.y));
    shade*=1.-silverUndercoat*temple*.71;
  }`
const fragment = /* glsl */ `
  varying vec2 strip;
  varying vec3 shade;
  void main(){
    gl_FragColor=vec4(shade,(1.-smoothstep(.03,1.,abs(strip.x)))*strip.y*1.14);
    #include <colorspace_fragment>
  }`

// The mantle starts inside the skull so that a turn never opens a gap
// behind a lock. Its first row cannot serve as a real follicle position.
// Intersect the neutral face once at load, indexing triangles by height
// and angle so each hair needs to check just a small patch of skin.
function scalp(face) {
  const {
    index,
    attributes: { position },
  } = face.geometry
  const points = Array.from({ length: position.count }, (_, i) =>
    new THREE.Vector3().fromBufferAttribute(position, i),
  )
  const slices = Array.from({ length: 32 * 32 }, () => [])
  const column = (arc) => 16 + floor(arc / 24)
  const columns = points.map((p) => column(230 * Math.atan2(p.x - 9, p.z)))
  for (let i = 0; i < index.count; i += 3) {
    const a = points[index.getX(i)],
      b = points[index.getX(i + 1)],
      c = points[index.getX(i + 2)]
    if (max(a.z, b.z, c.z) < 0) continue
    const from = max(7, floor(min(a.y, b.y, c.y) / 16))
    const to = min(31, floor(max(a.y, b.y, c.y) / 16))
    if (from > to) continue
    const x = columns[index.getX(i)],
      y = columns[index.getX(i + 1)],
      z = columns[index.getX(i + 2)]
    const first = max(0, min(x, y, z)),
      last = min(31, max(x, y, z))
    for (let j = from; j <= to; j++) for (let k = first; k <= last; k++) slices[j * 32 + k].push(a, b, c)
  }
  const ray = new THREE.Ray(),
    hit = new THREE.Vector3()
  return (arc, y) => {
    ray.origin.set(9, y, 0)
    ray.direction.set(sin(arc / 230), 0, cos(arc / 230))
    const triangles = slices[floor(y / 16) * 32 + column(arc)]
    let depth = 0
    for (let i = 0; i < triangles.length; i += 3) {
      if (ray.intersectTriangle(triangles[i], triangles[i + 1], triangles[i + 2], false, hit))
        depth = max(depth, hit.distanceTo(ray.origin))
    }
    return ray.at(depth, new THREE.Vector3())
  }
}

function croppedLocks(lock) {
  // A broad, loosely combed forelock, crossing the forehead from the
  // off-centre part. Shorter tips curl back along the lower edge.
  lock(
    [
      [102, 173, 198],
      [61, 172, 253],
      [12, 161, 271],
      [-56, 126, 261],
      [-132, 114, 222],
      [-189, 150, 183],
    ],
    111,
    9,
    0.066,
  )
  lock(
    [
      [72, 143, 223],
      [24, 117, 256],
      [-43, 84, 221],
      [-97, 78, 184],
      [-156, 101, 154],
    ],
    113,
    11,
    0.061,
  )
  lock(
    [
      [102, 119, 177],
      [65, 77, 185],
      [-4, 51, 154],
      [-82, 46, 115],
      [-122, 76, 113],
    ],
    83,
    10,
    0.081,
  )
  lock(
    [
      [50, 191, 236],
      [1, 187, 261],
      [-42, 179, 261],
      [-103, 146, 251],
      [-149, 134, 223],
      [-184, 157, 182],
    ],
    84,
    8,
    0.047,
  )
  lock(
    [
      [-57, 143, 224],
      [-101, 159, 253],
      [-137, 171, 234],
      [-174, 164, 218],
      [-197, 174, 182],
    ],
    58,
    7,
    0.105,
  )
  lock(
    [
      [-12, 172, 241],
      [-63, 190, 256],
      [-105, 198, 233],
      [-151, 183, 207],
      [-169, 159, 194],
    ],
    51,
    7,
    0.15,
  )
  lock(
    [
      [-15, 191, 248],
      [-39, 178, 266],
      [-86, 139, 264],
      [-116, 116, 235],
    ],
    19,
    3,
    0.49,
  )
  lock(
    [
      [108, 161, 201],
      [117, 123, 219],
      [156, 115, 174],
      [190, 157, 142],
      [219, 215, 120],
    ],
    72,
    9,
    0.052,
  )
  lock(
    [
      [121, 155, 206],
      [153, 160, 213],
      [175, 193, 191],
      [195, 228, 168],
      [221, 251, 123],
    ],
    83,
    10,
    0.065,
  )
  // A thin escaped lock at the part drops forward over the right brow.
  lock(
    [
      [107, 167, 202],
      [135, 181, 201],
      [144, 205, 196],
      [134, 230, 201],
      [94, 246, 231],
    ],
    13,
    3,
    0.11,
  )
  for (const side of [-1, 1]) {
    const mirror = (rows) => rows.map(([x, y, z]) => [side * x, y, z])
    lock(
      mirror([
        [160, 219, 159],
        [181, 236, 170],
        [198, 262, 150],
        [211, 290, 111],
        [221, 316, 74],
      ]),
      89,
      10,
      0.44,
    )
    lock(
      mirror([
        [183, 263, 130],
        [198, 268, 146],
        [215, 296, 115],
        [224, 340, 76],
        [222, 377, 41],
      ]),
      84,
      8,
      0.51,
    )
    lock(
      mirror([
        [196, 316, 94],
        [207, 332, 89],
        [226, 352, 48],
        [233, 359, -15],
        [220, 377, -79],
      ]),
      57,
      9,
      0.23,
    )
    lock(
      mirror([
        [216, 347, -81],
        [211, 393, -108],
        [185, 482, -107],
        [156, 552, -76],
      ]),
      49,
      8,
      0.105,
    )
  }
}

export function strands(shell, face, ascenso, groom) {
  const skin = groom ? null : scalp(face)
  const buffer = shell.geometry.attributes.position
  const a = new THREE.Vector3(),
    b = new THREE.Vector3(),
    c = new THREE.Vector3(),
    d = new THREE.Vector3()
  function sample(u, v) {
    const x = clamp(((u + 8) * across) / 16, 0, across - 0.0001)
    const y = clamp((v * along) / 12, 0, along - 0.0001)
    const j = floor(y) * (across + 1) + floor(x)
    a.fromBufferAttribute(buffer, j)
    b.fromBufferAttribute(buffer, j + 1)
    c.fromBufferAttribute(buffer, j + across + 1)
    d.fromBufferAttribute(buffer, j + across + 2)
    return a
      .lerp(b, x % 1)
      .lerp(c.lerp(d, x % 1), y % 1)
      .clone()
  }
  const p = [],
    axis = [],
    normal = [],
    fiber = [],
    freeTip = [],
    indices = [],
    coarse = []
  let hairIndex = 0
  let seed = 615
  const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296
  const jitter = () => 2 * random() - 1
  const slope = new THREE.Vector3(),
    n = new THREE.Vector3()
  const outward = (point) => n.set(point.x - 9, point.y - 302, point.z).normalize()
  function add(path, color, width, shine, soften = 0) {
    if (ascenso && color > 0.04) color *= 1.87
    // Each tuft contributes evenly to the smaller mesh. Skip intermediate
    // control points on small screens, retaining the exact root and tip.
    const sparse = hairIndex++ % 3 === 0
    let previous = p.length / 3
    for (let i = 0; i < path.length; i++) {
      const r = path[i]
      const t = i / (path.length - 1)
      slope.subVectors(path[min(path.length - 1, i + 1)], path[max(0, i - 1)]).normalize()
      outward(r)
      const taper = 1 - soften * (1 - smoothstep(t, 0, 0.33))
      const radius = width * taper * (0.85 + 0.15 * sin(PI * t) - 0.79 * t * t * t)
      const k = p.length / 3
      for (const side of [-1, 1]) {
        p.push(r.x, r.y, r.z)
        axis.push(slope.x, slope.y, slope.z)
        freeTip.push(t * t * smoothstep(r.y, 196, 392))
        normal.push(n.x, n.y, n.z)
        fiber.push(side, radius, color * (0.53 + 0.47 * smoothstep(t, 0, 0.22)), shine)
      }
      if (i) indices.push(k - 2, k - 1, k, k, k - 1, k + 1)
      if (sparse && i && (i % 2 === 0 || i === path.length - 1)) {
        coarse.push(previous, previous + 1, k, k, previous + 1, k + 1)
        previous = k
      }
    }
  }

  if (groom) {
    groom({ add, random, jitter, sample, outward })
    return ribbons(p, axis, freeTip, normal, fiber, indices, coarse)
  }
  // Clumps share an arc but individual hairs drift apart towards the end.
  for (let i = 0; i < (ascenso ? 407 : 455); i++) {
    const root = jitter() * 7.93,
      side = Math.sign(root)
    const v0 = i < 151 ? 0.21 + random() * 0.53 : random() ** 1.6 * 8
    const span = min(11.7 - v0, 1.8 + 3.2 * random())
    const sweep = 0.07 + 0.13 * random()
    const wave = jitter() * PI
    const fly = i % 12 === 0
    const high = (fly ? 12 + random() * 17 : 2 + random() * 9) * (ascenso ? 0.78 : 1)
    const temple = smoothstep(abs(root), 4.75, 7.4) * (1 - smoothstep(v0, 1, 5.2))
    const grey = ascenso ? 0.076 + 0.36 * temple : 0.018 + 0.21 * temple
    const flow = ascenso
      ? (root < 2.55 ? -1.6 : 0.56) *
        (1 - smoothstep(abs(root), 2.58, 5.7)) *
        (1 - smoothstep(v0, 2.3, 4.9))
      : 0
    for (let k = 0; k < (fly ? 2 : 9); k++) {
      const offset = root + jitter() * 0.21
      const drift = jitter() * 0.16
      const lift = high + jitter() * 2.8
      const end = span * (1 + 0.24 * jitter())
      const path = []
      for (let s = 0; s <= 16; s++) {
        const t = s / 16,
          v = v0 + t * end
        const u =
          offset +
          drift * t +
          sweep * sin(v * 1.53 + wave) +
          0.16 * side * sin(t * PI) +
          flow * (1 - Math.exp(-2.5 * t)) * min(end, 2.04)
        const r = sample(u, v)
        r.addScaledVector(outward(r), 0.63 + lift * sin(PI * t) + 1.42 * sin(t * 9 + wave))
        path.push(r)
      }
      const silver = random() < grey
      add(
        path,
        silver ? 0.065 + 0.17 * random() : 0.004 + 0.018 * random() ** 2,
        0.38 + 0.55 * random(),
        0.06 + 0.87 * random() ** 2,
      )
    }
  }
  // Split shorter tufts off the same irregular part, laying one side
  // across the forehead and the other down toward the temple.
  if (ascenso) {
    for (let i = 0; i < 94; i++) {
      const start = 0.27 + 4.94 * random()
      const side = i % 5 < 3 ? -1 : 1
      const arc = (side < 0 ? 0.37 : -0.37) + jitter() * 0.38
      const width = side * (1.93 + random() * 1.44)
      const height = 4 + random() * 10
      const wave = 2 * PI * random()
      for (let j = 0; j < 7; j++) {
        const phase = wave + 0.43 * jitter()
        const lift = height + 3 * jitter()
        const origin = start + 0.14 * jitter()
        const root = 2.68 - 0.12 * origin + 0.11 * jitter()
        const span = width + 0.28 * jitter()
        const bend = arc + 0.19 * jitter()
        const path = []
        for (let s = 0; s <= 13; s++) {
          const t = s / 13,
            roll = sin(PI * t)
          const u = root + t * span + 0.09 * sin(4 * t + phase)
          const v = max(0.19, origin + bend * t + 0.22 * roll + 0.16 * sin(5 * t + phase))
          const r = sample(u, v)
          r.addScaledVector(outward(r), 0.71 + lift * roll + 1.1 * sin(7 * t + phase))
          path.push(r)
        }
        add(
          path,
          random() < 0.068 ? 0.062 + 0.055 * random() : 0.004 + 0.016 * random(),
          0.37 + 0.62 * random(),
          0.21 + 0.49 * random(),
          0.49,
        )
      }
    }
  }
  // Walk across the hairline in cylindrical coordinates. The exposed
  // border faces down at the widow's peak, then forward at the temples.
  // Fine, irregular satellite hairs bridge the last few millimetres.
  for (let i = 0; i < 2060; i++) {
    const u = jitter() * 7.14
    const side = Math.sign(u)
    const r0 = sample(u, 0.32)
    const arc = 230 * Math.atan2(r0.x - 9, r0.z)
    const angle = 1.21 * smoothstep(abs(u), 2.54, 4.9)
    const wave = 3.1 * sin(4.8 * u) + 1.9 * sin(14.5 * u) + sin(28.4 * u)
    const sparse = random() ** 3
    const reach = 1.4 + wave + 7 * random() + 11 * sparse
    const root = skin(arc - side * sin(angle) * reach, r0.y - cos(angle) * reach)
    const spread =
      0.27 * jitter() +
      0.18 * side -
      0.08 +
      0.14 * sin(3.3 * u) +
      (ascenso ? (u < 2.62 ? -0.85 : 0.58) * (1 - smoothstep(abs(u), 2.6, 5.7)) : 0)
    const extension = 0.88 + random() * 0.85
    const lift = 1.8 + random() * 4.5
    const turn = (1.2 * jitter() + 0.55 * sin(4.4 * u) + 0.77 * side - 0.61) * cos(angle)
    const slope = sin(angle) * (0.7 + 1.1 * jitter() - 1.74 * smoothstep(abs(u), 4, 6.4))
    const path = []
    for (let j = 0; j <= 8; j++) {
      const t = j / 8
      const r = sample(u + spread * t, 0.34 + t * extension)
      const blend = 1 - min(1, t / 0.75)
      r.lerp(root, blend ** 2)
      const hook = (7 + reach) * sin(PI * t) * (1 - t) ** 2
      r.x += hook * turn * cos(arc / 230)
      r.z -= hook * turn * sin(arc / 230)
      r.y += hook * slope
      r.addScaledVector(outward(r), lift * sin(t * PI))
      path.push(r)
    }
    const grey = 0.026 + 0.105 * smoothstep(abs(u), 4.3, 7.1)
    add(
      path,
      random() < grey ? 0.071 + 0.063 * random() : 0.004 + 0.016 * random(),
      (0.32 + 0.54 * random()) * (1 - 0.42 * sparse),
      0.28 * random(),
      0.9,
    )
  }

  // A few separate locks curl across the hairline and tuck behind the
  // temple. Give the tips more space to fan out than the shared roots.
  function lock(guide, count, radius, grey) {
    const curve = new THREE.CatmullRomCurve3(guide.map(([x, y, z]) => new THREE.Vector3(9 + x, 627 - y, z)))
    for (let strand = 0; strand < count; strand++) {
      const offset = new THREE.Vector3(jitter(), jitter(), jitter()).multiplyScalar(radius)
      const length = 0.76 + 0.24 * random()
      const phase = random() * 2 * PI
      const tilt = jitter() * radius * (ascenso ? 1.06 : 1.7)
      const path = []
      for (let j = 0; j <= 18; j++) {
        const t = j / 18
        const r = curve.getPoint(length * t).addScaledVector(offset, 0.67 + 0.5 * t)
        if (ascenso) r.y += 7 * smoothstep(r.y, 355, 417) * (1 - smoothstep(r.y, 465, 509))
        r.x += t * tilt + 4 * cos(phase + 5 * t)
        r.y += t * t * tilt + 3 * sin(phase + 8 * t)
        r.z += 0.9 * tilt * t + 5 * sin(phase + 6 * t)
        path.push(r)
      }
      add(
        path,
        random() < grey ? 0.062 + 0.11 * random() : 0.004 + 0.015 * random(),
        0.28 + 0.75 * random(),
        0.18 + random() * 0.91,
      )
    }
  }
  if (ascenso) croppedLocks(lock)
  else {
    lock(
      [
        [8, 194, 228],
        [-30, 133, 291],
        [-83, 97, 297],
        [-132, 122, 264],
        [-165, 167, 226],
        [-196, 192, 192],
        [-228, 190, 146],
      ],
      108,
      12,
      0.034,
    )
    lock(
      [
        [-83, 129, 228],
        [-124, 146, 246],
        [-141, 194, 216],
        [-168, 225, 186],
        [-193, 244, 163],
        [-215, 242, 137],
      ],
      91,
      10,
      0.05,
    )
    lock(
      [
        [-38, 88, 260],
        [-90, 66, 254],
        [-153, 86, 246],
        [-199, 157, 214],
        [-255, 175, 137],
      ],
      52,
      15,
      0.043,
    )
    lock(
      [
        [44, 187, 223],
        [71, 124, 300],
        [123, 91, 261],
        [172, 120, 238],
        [218, 173, 179],
      ],
      54,
      11,
      0.037,
    )
    lock(
      [
        [85, 181, 201],
        [118, 161, 245],
        [157, 179, 221],
        [194, 225, 192],
        [208, 267, 168],
      ],
      91,
      13,
      0.066,
    )
    for (const side of [-1, 1]) {
      lock(
        [
          [157, 237, 161],
          [181, 264, 175],
          [212, 301, 143],
          [230, 316, 96],
          [245, 311, 45],
        ].map(([x, y, z]) => [x * side, y, z]),
        107,
        14,
        0.21,
      )
      lock(
        [
          [201, 357, 80],
          [228, 372, 38],
          [241, 364, -31],
          [238, 363, -68],
          [216, 410, -99],
        ].map(([x, y, z]) => [x * side, y, z]),
        113,
        12,
        0.15,
      )
      lock(
        [
          [209, 385, -114],
          [195, 453, -102],
          [169, 529, -94],
          [157, 562, -81],
          [141, 584, -65],
        ].map(([x, y, z]) => [x * side, y, z]),
        89,
        12,
        0.08,
      )
    }
  }
  // Sideburns taper from longer, swept hair to short stubble. Cluster
  // the silver strands in the same small tufts as their neighbours.
  for (const side of [-1, 1])
    for (let i = 0; i < 720; i++) {
      const zone = random()
      const tuft = sin(25 * zone + 0.6 * side)
      const start = 139 + random() * 156 + 37 * (1 - zone) + 9 * tuft + (ascenso ? 16 : 0)
      const fullness = smoothstep(start, 134, 295)
      const arc = 270 + (zone - 0.5) * (53 + 64 * fullness) + 7 * jitter() - 5 * sin(7 * zone)
      const length = 6 + 10 * random() + fullness * (29 + 43 * random())
      const bend = ((16 * jitter() + 11 * tuft + 8 - 24 * zone) * length) / 63
      const lift = (1.3 + fullness * 7) * (0.45 + random())
      const root = skin(arc * side, start)
      const tip = skin((arc + bend) * side, start - length)
      const path = []
      for (let j = 0; j <= 9; j++) {
        const t = j / 9
        const curl = sin(PI * t)
        const r = root.clone().lerp(tip, t)
        r.z += length * 0.084 * curl * sin(4 * t + zone * 12)
        r.x += side * (lift * curl + 1.6 * t)
        path.push(r)
      }
      add(
        path,
        random() < (ascenso ? 0.32 : 0.23) + 0.11 * tuft
          ? 0.064 + 0.12 * random()
          : 0.005 + 0.024 * random(),
        0.28 + random() * 0.38 + 0.29 * fullness,
        0.41 * random(),
        0.64,
      )
    }
  return ribbons(p, axis, freeTip, normal, fiber, indices, coarse)
}

function ribbons(p, axis, freeTip, normal, fiber, indices, coarse) {
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(p, 3))
  geometry.setAttribute('axis', new THREE.Float32BufferAttribute(axis, 3))
  geometry.setAttribute('freeTip', new THREE.Float32BufferAttribute(freeTip, 1))
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3))
  geometry.setAttribute('fiber', new THREE.Float32BufferAttribute(fiber, 4))
  geometry.setIndex(indices.concat(coarse))
  const resolution = new THREE.Vector2()
  const material = new THREE.ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
    forceSinglePass: true,
    uniforms: {
      resolution: { value: resolution },
      lag: { value: new THREE.Vector2() },
      thickness: { value: 1 },
      silverUndercoat: { value: 0 },
    },
  })
  const fineCount = indices.length,
    coarseCount = coarse.length
  material.onBeforeRender = (renderer, scene, camera) => {
    const detailed = fiberDetail(renderer, camera, resolution)
    geometry.setDrawRange(detailed ? 0 : fineCount, detailed ? fineCount : coarseCount)
    material.uniforms.thickness.value = detailed ? 1 : 1.64
  }
  const mesh = new THREE.Mesh(geometry, material)
  mesh.name = 'Mechones'
  return mesh
}

export function createHair(photo, face, ascenso = false) {
  const shell = mantle(photo, ascenso)
  const locks = strands(shell, face, ascenso)
  shell.add(locks)
  const lag = locks.material.uniforms.lag.value
  let lastYaw, lastPitch
  // Inertia only at loose tips. Decay in seconds, and reset on a pause,
  // a seek or reduced motion so a camera jump cannot pull the hair off.
  function update(yaw, pitch, dt) {
    if (dt > 0 && lastYaw !== undefined) {
      const retention = Math.exp(-dt * 17)
      const gain = ((1 - retention) * 0.009) / dt
      lag.set(lag.x * retention + gain * (yaw - lastYaw), lag.y * retention + gain * (pitch - lastPitch))
      lag.clampLength(0, 0.019)
    } else lag.set(0, 0)
    lastYaw = yaw
    lastPitch = pitch
  }
  return { shell, update }
}
