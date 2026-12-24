import * as THREE from 'three'
import { fiberDetail } from './coach-fibers.js'

const { smoothstep } = THREE.MathUtils
const { abs, sin, max, min, sign } = Math

// Growth patterns in the neutral face, in the same units as cabeza.py.
// Select by the actual skin surface, not a projection of the portrait.
function follicle(p, random) {
  const x = p.x - 15,
    a = abs(x),
    y = p.y
  const clump = sin(0.19 * x + 0.052 * y) * sin(0.28 * y - 0.12 * x)
  const swirl = sin(0.053 * x + 0.016 * y + sin(0.122 * y)) * sin(0.083 * y - 0.03 * x)
  const cheek = smoothstep(y, 49, 177)
  const skin = smoothstep(p.z, 15, 100) * (1 - smoothstep(abs(p.x - 9), 190, 212))
  const jaw = smoothstep(a - y * 0.57 + 6 * clump + 10 * swirl, 55, 117)
  const chin = 1 - smoothstep(y + 4 * clump + 4 * swirl, -46, -10)
  const below = (1 - smoothstep(a, 14, 39)) * smoothstep(y, -23, 1) * (1 - smoothstep(y, 15, 24))
  const corner = (1 - smoothstep(abs(a - 86), 5, 25)) * (1 - smoothstep(y, 55, 82))
  // Leave the wet margin free, even where the upper lip curves down at
  // the corners. Roots near this border grow shorter than those above.
  const edge = 65 - 14 * smoothstep(a, 34, 78)
  const upper =
    smoothstep(y - edge, 0, 9) *
    (1 - smoothstep(y + 0.004 * a * a, 95, 110)) *
    (1 - smoothstep(a, 77, 96)) *
    (0.62 + 0.38 * smoothstep(a, 0, 10))
  const beard = max(jaw * 0.66, chin * 0.78, below * 0.82, corner * 0.68)
  const density = skin * max(upper, beard) * (1 + 0.22 * clump + 0.15 * swirl)
  if (random() >= density) return

  const whisker = max(upper, below, corner)
  const out = sign(x) * (upper * (0.25 + 0.66 * smoothstep(a, 0, 45)) - 0.53 * jaw + 0.25 * chin)
  const sweep = out + clump * 0.44 + swirl * 0.49 + (random() - 0.5) * 1.1
  const rise = 0.35 + random() * 0.47 - 0.16 * whisker
  const length = min(
    upper > 0 ? y - edge + 3 : 16,
    (2.3 + random() * 5.8 + 6.4 * whisker) * (0.65 + 0.35 * skin) * (1 - 0.35 * cheek),
  )
  const bend = (random() - 0.5) * 0.78 + 0.21 * swirl
  const silver = random() < (0.27 + 0.12 * chin + 0.095 * clump) * (1 - 0.61 * whisker)
  const tone = silver ? 0.16 + random() * 0.24 : 0.023 + random() ** 3 * 0.053
  const width = (0.34 + 0.32 * random()) * (0.8 + 0.2 * skin) * (1 - 0.26 * cheek)
  return { sweep, rise, length, bend, tone, width }
}

// Short salt-and-pepper circle beard. The two bands beside the lips link
// the moustache to the fuller chin while leaving the cheeks clean-shaven.
function goatee(p, random) {
  const x = p.x - 15,
    a = abs(x),
    y = p.y
  if (a > 113 || y > 110 || p.z < 155) return
  const tuft = sin(0.22 * x + 0.17 * y) * sin(0.34 * y - 0.1 * x)
  const wave = sin(0.094 * x - 0.076 * y + sin(0.105 * y))
  const lateral = a + 3 * tuft + 2.4 * wave
  const wing = smoothstep(a, 28, 82)
  // Trim the upper row against the rounded lip margin. Let the whiskers
  // sweep outwards before they turn down at the corners.
  const edge = 66 - 14 * wing
  const upper =
    smoothstep(y - edge, 0, 9) *
    (1 - smoothstep(y + 0.0036 * lateral * lateral + 3 * tuft, 96, 108)) *
    (1 - smoothstep(lateral, 92, 109))
  const bridge =
    smoothstep(lateral, 74, 87) *
    (1 - smoothstep(lateral, 95, 109)) *
    smoothstep(y, -20, 6) *
    (1 - smoothstep(y, 60, 74))
  // A thinner patch directly beneath the lower lip opens into a pair of
  // recesses on either side. Keep the underside anchored around the jaw.
  const patch = 1 - smoothstep(lateral, 22, 58)
  const hollow = smoothstep(lateral, 18, 44) * (1 - smoothstep(lateral, 57, 83))
  const rim = Math.hypot(lateral, (y + 6) * 1.04)
  const chin =
    (1 - smoothstep(rim, 92, 107)) *
    smoothstep(p.z, 155, 189) *
    (1 - smoothstep(y + 14 * hollow - 4 * wave, 1, 18))
  const density = max(upper, 0.93 * bridge, chin * (0.96 - 0.34 * patch * smoothstep(y, -24, 7)))
  if (random() >= density * (0.94 + 0.18 * tuft + 0.13 * wave)) return

  const sweep =
    sign(x) * (0.67 * upper - 0.4 * bridge - 0.32 * chin * wing) +
    0.37 * tuft +
    0.28 * wave +
    0.94 * (random() - 0.5)
  const rise = 0.45 + 0.43 * random() - 0.15 * upper
  const length = min(
    upper > 0 ? y - edge + 3 : 18,
    (6.1 + 8.4 * random() + 1.4 * tuft) * (0.82 + 0.18 * chin),
  )
  const bend = (random() - 0.5) * 0.86 + 0.18 * tuft
  // The centre is noticeably whiter. Leave a darker broken outline along
  // the jaw and a little more pepper where the moustache turns down.
  const central = (1 - smoothstep(a, 33, 74)) * (1 - smoothstep(rim, 67, 95))
  const silver = random() < 0.41 + 0.29 * chin * central - 0.13 * bridge + 0.09 * wave + 0.12 * tuft
  // Shorter, finer fibres around the perimeter let the underlying
  // pigment show through, especially above the lip and beside the jaw.
  const border = max(
    smoothstep(lateral, 85, 109),
    smoothstep(y + 0.0036 * lateral * lateral, 80, 109),
    bridge * (1 - smoothstep(lateral, 75, 90)),
  )
  const tone = silver ? 0.24 + 0.34 * random() : 0.052 + 0.084 * random() ** 2
  const width = (0.36 + 0.33 * random()) * (0.93 + 0.07 * chin) * (1 - 0.52 * border)
  return { sweep, rise, length: length * (1 - 0.23 * border), bend, tone, width }
}

// Each instance stores the triangle and barycentric position of its root.
// Only vertices shared by these triangles need to be sent to the GPU. Each
// pair of texels contains the position and normal after facial deformation.
const vertex = /* glsl */ `
  uniform sampler2D surface;
  uniform vec2 viewportSize;
  uniform float thickness;
  uniform bool macroBeard;
  uniform bool closeup;
  attribute vec3 anchors, bary;
  attribute vec4 growth;
  attribute vec2 hair;
  varying vec3 shade;
  varying vec2 strand;

  vec3 sampleSkin(float id, int offset){
    int i = int(id);
    return texelFetch(surface,ivec2((i%128)*2+offset,i/128),0).xyz;
  }
  vec3 attached(int offset){
    return sampleSkin(anchors.x,offset)*bary.x+
           sampleSkin(anchors.y,offset)*bary.y+
           sampleSkin(anchors.z,offset)*bary.z;
  }
  void main(){
    vec3 root=attached(0);
    vec3 n=normalize(attached(1));
    vec3 flow=vec3(growth.x,-1.,-.23+.34*growth.w);
    vec3 tangent=normalize(flow-dot(flow,n)*n);
    vec3 bend=cross(n,tangent)*growth.w-.23*n;
    float t=position.y;
    vec3 dir=tangent+n*growth.y;
    vec3 point=root+.12*n+growth.z*t*(dir+t*bend);
    vec3 axis=normalize(dir+2.*t*bend);
    #ifdef CIRCLE_BEARD
    if (macroBeard) {
      // Per-strand phase is constant even when the underlying lip moves.
      float phase=6.283185*t+growth.x*11.+hair.x*45.;
      float amp=.068*growth.z;
      vec3 wave=cross(n,tangent)*amp;
      point+=wave*sin(3.141593*t)*sin(phase);
      axis=normalize(axis+wave*(3.141593*cos(3.141593*t)*sin(phase)+
                       6.283185*sin(3.141593*t)*cos(phase))/max(1.,growth.z));
    }
    #endif
    vec4 mv=modelViewMatrix*vec4(point,1.);
    vec3 along=mat3(modelViewMatrix)*axis;
    vec2 side=normalize(vec2(-along.y,along.x)+vec2(1.e-6));
    gl_Position=projectionMatrix*mv;
    // Widen subpixel ribbons in screen space, conserving their coverage.
    // Taper the opacity as well as the silhouette towards the tip.
    float px=.5*viewportSize.y*projectionMatrix[1][1]*length(along)/gl_Position.w;
    float width=px*hair.y*thickness*(1.-.71*t*t);
    #ifdef CIRCLE_BEARD
    width*=.59+.41*smoothstep(.0,.46,t);
    float footprint=max(1.95,width+.91);
    #else
    float footprint=max(1.55,width+.8);
    #endif
    gl_Position.xy+=side*position.x*footprint*gl_Position.w/viewportSize;
    strand=vec2(position.x,width/footprint);
    vec3 normalWorld=normalize(mat3(modelMatrix)*n);
    vec3 key=normalize(vec3(-.78,1.,.85));
    float warm=max(dot(key,normalWorld),0.);
    float cool=max(dot(normalize(vec3(.92,.27,.68)),normalWorld),0.);
    float rim=max(dot(normalize(vec3(-1.,.52,-.78)),normalWorld),0.);
    vec3 light=vec3(.24,.23,.23)+warm*vec3(.67,.50,.36)
              +cool*vec3(.31,.4,.54)+rim*vec3(.83,.45,.15);
    vec3 pigment=mix(vec3(.96,.70,.55),vec3(1.,.92,.83),smoothstep(.04,.28,hair.x));
    shade=hair.x*pigment*light*(.53+.57*t);
    #ifdef CIRCLE_BEARD
    if (macroBeard) {
      float salt=smoothstep(.17,.26,hair.x);
      float chin=1.-smoothstep(5.,57.,root.y);
      float glint=pow(max(0.,dot(normalWorld,normalize(vec3(-.4,.78,1.65)))),6.);
      shade*=mix(vec3(.50,.56,.65),vec3(1.39,1.48,1.62),salt);
      shade+=vec3(.94,.91,.87)*salt*(.074+.115*chin+.064*glint)*(.36+.8*t);
      strand.y*=1.07+.16*salt;
      if(closeup){
        float tuft=.5+.5*sin(5.81*growth.z+53.*hair.y);
        float upper=smoothstep(33.,64.,root.y);
        float sheen=dot(normalize(along),normalize(vec3(-.42,.7,1.5)));
        float glimmer=exp(-42.*sheen*sheen);
        shade*=1.-.37*upper-.22*tuft;
        shade+=vec3(.17,.15,.135)*glimmer*(.23+.77*salt)*(.27+.73*t);
        strand.y*=.93+.36*tuft;
      }
    }
    #endif
  }`

const fragment = /* glsl */ `
  uniform bool macroBeard;
  varying vec3 shade;
  varying vec2 strand;
  void main(){
    float alpha=(1.-smoothstep(.13,1.,abs(strand.x)))*min(.81,strand.y*1.3);
    if (macroBeard) alpha=exp(-3.8*strand.x*strand.x)*min(.76,strand.y*1.31);
    gl_FragColor=vec4(shade,alpha);
    #include <colorspace_fragment>
  }`

export function createBeard(face, ascenso = false) {
  const { index, attributes, morphAttributes } = face.geometry
  const grow = ascenso ? goatee : follicle
  const density = ascenso ? 0.41 : 0.17
  const ids = new Map(),
    anchors = [],
    bary = [],
    growth = [],
    hair = []
  const id = (i) => {
    if (!ids.has(i)) ids.set(i, ids.size)
    return ids.get(i)
  }
  let seed = 472
  const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296
  const triangle = new THREE.Triangle()
  const { a, b, c } = triangle,
    p = new THREE.Vector3()
  for (let i = 0; i < index.count; i += 3) {
    const ia = index.getX(i),
      ib = index.getX(i + 1),
      ic = index.getX(i + 2)
    a.fromBufferAttribute(attributes.position, ia)
    b.fromBufferAttribute(attributes.position, ib)
    c.fromBufferAttribute(attributes.position, ic)
    if (min(a.y, b.y, c.y) > (ascenso ? 110 : 206) || max(a.z, b.z, c.z) < (ascenso ? 155 : 54)) continue
    const count = Math.floor(triangle.getArea() * density + random())
    for (let j = 0; j < count; j++) {
      const u = Math.sqrt(random()),
        v = random() * u
      p.copy(a)
        .multiplyScalar(1 - u)
        .addScaledVector(b, u - v)
        .addScaledVector(c, v)
      const strand = grow(p, random)
      if (!strand) continue
      anchors.push(id(ia), id(ib), id(ic))
      bary.push(1 - u, u - v, v)
      growth.push(strand.sweep, strand.rise, strand.length, strand.bend)
      hair.push(strand.tone, strand.width)
    }
  }
  const geo = new THREE.InstancedBufferGeometry()
  // Reuse the same buffer at both resolutions. The first twelve indices
  // select only the base, middle and tip for the ordinary view.
  const segments = attributes.gnmRest ? 6 : 2
  const vertices = [],
    indices = []
  for (let i = 0; i <= segments; i++) vertices.push(-1, i / segments, 0, 1, i / segments, 0)
  function strip(step) {
    for (let i = 0; i < 2 * segments; i += step) {
      const j = i + step
      indices.push(i, i + 1, j, j, i + 1, j + 1)
    }
  }
  strip(segments)
  if (segments > 2) strip(2)
  geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3))
  geo.setIndex(indices)
  geo.setDrawRange(0, 12)
  for (const [name, values, size] of [
    ['anchors', anchors, 3],
    ['bary', bary, 3],
    ['growth', growth, 4],
    ['hair', hair, 2],
  ]) {
    // Even instances first. The first half still covers the whole beard
    // when several follicles would otherwise land on the same pixel.
    const packed = new Float32Array(values.length)
    let k = 0
    for (const start of [0, size]) {
      for (let i = start; i < values.length; i += 2 * size) {
        for (let j = 0; j < size; j++) packed[k++] = values[i + j]
      }
    }
    geo.setAttribute(name, new THREE.InstancedBufferAttribute(packed, size))
  }
  geo.instanceCount = hair.length / 2

  const rows = Math.ceil(ids.size / 128)
  const data = new Float32Array(256 * rows * 4)
  const surface = new THREE.DataTexture(data, 256, rows, THREE.RGBAFormat, THREE.FloatType)
  const viewportSize = new THREE.Vector2()
  const material = new THREE.ShaderMaterial({
    defines: ascenso ? { CIRCLE_BEARD: 1 } : {},
    uniforms: {
      surface: { value: surface },
      viewportSize: { value: viewportSize },
      thickness: { value: 1 },
      macroBeard: { value: false },
      closeup: { value: false },
    },
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
    forceSinglePass: true,
    vertexShader: vertex,
    fragmentShader: fragment,
  })
  const count = geo.instanceCount
  material.onBeforeRender = (renderer, scene, camera) => {
    const detailed = fiberDetail(renderer, camera, viewportSize)
    if (segments > 2) {
      if (material.uniforms.macroBeard.value) geo.setDrawRange(12, 6 * segments)
      else geo.setDrawRange(0, 12)
    }
    geo.instanceCount = detailed ? count : Math.ceil(count / 2)
    material.uniforms.thickness.value = detailed ? 1 : 1.52
  }
  const mesh = new THREE.Mesh(geo, material)
  mesh.name = 'Barba y bigote'
  mesh.frustumCulled = false
  face.add(mesh)
  const source = Uint32Array.from(ids.keys())
  const normal = new THREE.Vector3()
  const delta = new THREE.Vector3()
  return function update() {
    for (let i = 0; i < source.length; i++) {
      const j = source[i]
      face.getVertexPosition(j, p).toArray(data, i * 8)
      normal.fromBufferAttribute(attributes.normal, j)
      for (let k = 0; k < face.morphTargetInfluences.length; k++) {
        const w = face.morphTargetInfluences[k]
        if (w) normal.addScaledVector(delta.fromBufferAttribute(morphAttributes.normal[k], j), w)
      }
      normal.normalize().toArray(data, i * 8 + 4)
    }
    surface.needsUpdate = true
  }
}
