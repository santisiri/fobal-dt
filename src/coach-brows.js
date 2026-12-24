import * as THREE from 'three'

const { sin, cos, min, max, PI } = Math
const { smoothstep } = THREE.MathUtils

// Keep the broad root shadow, but let the strands carry the fine contrast
// instead of doubling up on highlights from the frontal portrait.
export const browTint = /* glsl */ `
      {
        float x = abs(p.x);
        float height = 281.5 - .0017*(x-98.)*(x-98.) - 6.*smoothstep(134.,169.,x);
        float arch = smoothstep(24.,53.,x)*(1.-smoothstep(135.,171.,x))*
          (1.-smoothstep(9.,22.,abs(p.y-height)))*smoothstep(144.,191.,p.z);
        vec3 roots = mix(soft, diffuseColor.rgb, .33) + vec3(.018,.0078,.0039);
        diffuseColor.rgb = mix(diffuseColor.rgb,roots,.83*arch);
        // A highlight in the portrait runs along the outer ridge. Trim it
        // in colour and relief together; the lamp supplies the moving glint.
        float outer = smoothstep(104.,143.,x)*(1.-smoothstep(168.,197.,x))*
          smoothstep(248.,273.,p.y)*(1.-smoothstep(305.,337.,p.y))*smoothstep(105.,166.,p.z);
        vec3 ridge = mix(soft,diffuseColor.rgb,.17);
        ridge /= 1.+3.7*max(0.,ridge.r-.094);
        diffuseColor.rgb = mix(diffuseColor.rgb,ridge,.93*outer);
        soft = mix(soft,ridge,.88*outer);
      }
`

// Bind the follicle and a second point under the tip to the actual face.
// A lifted or knitted brow rotates the strand without stretching its length.
// All triangle lookups happen once in the neutral pose.
function browSurface(face) {
  const { index, attributes } = face.geometry
  const p = attributes.position
  const cells = new Map()
  const cell = (u) => Math.floor(u / 16)
  const vertices = new Map()
  function vertex(i) {
    if (!vertices.has(i)) vertices.set(i, new THREE.Vector3().fromBufferAttribute(p, i))
    return vertices.get(i)
  }
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i),
      b = index.getX(i + 1),
      c = index.getX(i + 2)
    if (
      max(p.getY(a), p.getY(b), p.getY(c)) < 245 ||
      min(p.getY(a), p.getY(b), p.getY(c)) > 315 ||
      max(p.getZ(a), p.getZ(b), p.getZ(c)) < 142
    )
      continue
    const tri = new THREE.Triangle(vertex(a), vertex(b), vertex(c))
    const x0 = cell(min(tri.a.x, tri.b.x, tri.c.x))
    const x1 = cell(max(tri.a.x, tri.b.x, tri.c.x))
    const y0 = cell(min(tri.a.y, tri.b.y, tri.c.y))
    const y1 = cell(max(tri.a.y, tri.b.y, tri.c.y))
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const key = y * 64 + x
        if (!cells.has(key)) cells.set(key, [])
        cells.get(key).push(tri)
      }
  }
  const ray = new THREE.Ray()
  const hit = new THREE.Vector3()
  function anchor(x, y) {
    ray.origin.set(x, y, 400)
    let z = 140,
      triangle
    for (const tri of cells.get(cell(y) * 64 + cell(x)) ?? []) {
      if (ray.intersectTriangle(tri.a, tri.b, tri.c, true, hit) && hit.z > z) {
        z = hit.z
        triangle = tri
      }
    }
    if (!triangle) return
    hit.set(x, y, z)
    return { triangle, weights: triangle.getBarycoord(hit, new THREE.Vector3()) }
  }
  return { anchor, vertices }
}

const vertex = /* glsl */ `
  uniform vec2 viewport;
  attribute vec3 root, guide;
  attribute vec4 shape;
  attribute float pigment;
  varying vec3 shade;
  varying vec2 strip;
  void main(){
    float t=position.y;
    vec3 axis=normalize(guide-root);
    vec3 n=normalize(vec3((root.x-9.)*.004,-.19,1.));
    vec3 curve=shape.y*n+shape.z*cross(n,axis);
    vec3 point=root+(.12+t*.66)*n+t*axis*shape.x+4.*t*(1.-t)*curve;
    vec3 tangent=normalize(axis*shape.x+.66*n+4.*(1.-2.*t)*curve);
    vec4 mv=modelViewMatrix*vec4(point,1.);
    vec3 along=mat3(modelViewMatrix)*tangent;
    gl_Position=projectionMatrix*mv;
    float diameter=.5*viewport.y*projectionMatrix[1][1]*length(along)*shape.w/gl_Position.w;
    float width=diameter*(.48+.52*smoothstep(0.,.32,t))*(1.-.92*t*t);
    float footprint=max(1.84,width+.91);
    vec2 side=normalize(vec2(-along.y,along.x)+vec2(1.e-6));
    gl_Position.xy+=side*position.x*footprint*gl_Position.w/viewport;
    strip=vec2(position.x,width/footprint);

    vec3 world=normalize(mat3(modelMatrix)*n);
    vec3 key=normalize(vec3(-.78,1.,.85));
    vec3 halfVector=normalize(mat3(viewMatrix)*key-normalize(mv.xyz));
    float alongLight=dot(normalize(along),halfVector);
    float warm=max(dot(world,key),0.);
    float cool=max(dot(world,normalize(vec3(.92,.27,.68))),0.);
    vec3 light=vec3(.32,.3,.29)+warm*vec3(.7,.52,.38)+cool*vec3(.37,.44,.54);
    vec3 tint=mix(vec3(1.,.64,.48),vec3(1.,.93,.83),smoothstep(.035,.21,pigment));
    shade=light*tint*pigment*(.68+.49*t)+.026*warm*exp(-31.*alongLight*alongLight);
  }
`
const fragment = /* glsl */ `
  varying vec3 shade;
  varying vec2 strip;
  void main(){
    gl_FragColor=vec4(shade,(1.-smoothstep(.06,1.,abs(strip.x)))*min(.76,strip.y*1.33));
    #include <colorspace_fragment>
  }
`

export function createBrows(face, ascenso = false) {
  const { anchor, vertices } = browSurface(face)
  const roots = [],
    guides = [],
    shape = [],
    tone = []
  let seed = 3711
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  const jitter = () => 2 * random() - 1
  // Ease the lowest follicles away from the moving upper lid. A hard
  // cutoff would leave an unnaturally straight row under the arch.
  function aboveLid(x, y) {
    const margin = 268 + 5.4 * smoothstep(x, 37, 67) - 11 * smoothstep(x, 108, 150)
    const d = y - margin
    return margin + 0.5 * (d + Math.sqrt(d * d + 17))
  }
  const point = new THREE.Vector3(),
    tip = new THREE.Vector3()
  function sample({ triangle, weights }, out) {
    return out
      .copy(triangle.a)
      .multiplyScalar(weights.x)
      .addScaledVector(triangle.b, weights.y)
      .addScaledVector(triangle.c, weights.z)
  }
  for (const side of [-1, 1]) {
    for (let i = 0; i < (ascenso ? 430 : 680); i++) {
      // Upright inner tufts, two converging rows over the arch and
      // progressively shorter, downward-swept hairs at the temple.
      const u = random() ** 1.09
      const inner = 1 - smoothstep(u, 0, 0.37)
      const tail = smoothstep(u, 0.66, 1)
      const x = 33 + 122 * u + side * 1.6 + (5 + 4 * inner) * jitter()
      const tuft = sin(0.32 * x + side) * 0.85 + sin(0.19 * x - side) * 1.3
      const row = 0.78 * jitter() + 0.58 * jitter()
      const y =
        275 +
        9 * sin(PI * u * 0.9) -
        5 * tail +
        tuft +
        side * 1.5 * (u - 0.4) +
        row * (14 - 4 * inner - 7 * tail) * (ascenso ? 0.72 : 1) +
        (ascenso ? 7 : 0)
      const angle = 0.98 * inner - 0.68 * tail - 0.36 * row + 0.075 * tuft + 0.36 * jitter()
      const length = (7.8 + 10.1 * random()) * (1 - 0.29 * tail)
      const end = x + length * cos(angle)
      const root = anchor(9 + side * x, aboveLid(x, y))
      const guide = anchor(9 + side * end, aboveLid(end, y + length * sin(angle)))
      if (!root || !guide) continue
      const span = sample(root, point).distanceTo(sample(guide, tip))
      roots.push(root)
      guides.push(guide)
      const silver = random() < 0.014 + 0.031 * tail + 0.004 * tuft
      tone.push(silver ? 0.1 + 0.18 * random() : 0.011 + 0.033 * random() ** 3)
      shape.push(
        span,
        1.0 + random() * 2.5,
        side * (1.5 * jitter() + 0.4 * inner),
        (0.31 + 0.37 * random()) * (1 - 0.19 * tail - 0.09 * inner),
      )
    }
  }

  const geo = new THREE.InstancedBufferGeometry()
  const steps = 4,
    positions = [],
    indices = []
  for (let j = 0; j <= steps; j++) {
    positions.push(-1, j / steps, 0, 1, j / steps, 0)
    const i = j * 2
    if (j) indices.push(i - 2, i - 1, i, i, i - 1, i + 1)
  }
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setIndex(indices)
  geo.instanceCount = roots.length
  const coordinates = () =>
    new THREE.InstancedBufferAttribute(new Float32Array(3 * roots.length), 3).setUsage(
      THREE.DynamicDrawUsage,
    )
  const root = coordinates(),
    guide = coordinates()
  geo.setAttribute('root', root)
  geo.setAttribute('guide', guide)
  geo.setAttribute('shape', new THREE.InstancedBufferAttribute(new Float32Array(shape), 4))
  geo.setAttribute('pigment', new THREE.InstancedBufferAttribute(new Float32Array(tone), 1))
  const viewport = new THREE.Vector2()
  const material = new THREE.ShaderMaterial({
    uniforms: { viewport: { value: viewport } },
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: false,
    forceSinglePass: true,
    vertexShader: vertex,
    fragmentShader: fragment,
  })
  material.onBeforeRender = (renderer) => renderer.getDrawingBufferSize(viewport)
  const brows = new THREE.Mesh(geo, material)
  brows.name = 'Cejas'
  brows.frustumCulled = false
  face.add(brows)
  // Only deform each shared vertex once. The renderer uploads two compact
  // attributes and draws both brows in one batch.
  const used = new Set()
  for (const {
    triangle: { a, b, c },
  } of [...roots, ...guides])
    used.add(a).add(b).add(c)
  const source = [...vertices].filter(([, v]) => used.has(v))
  return function update() {
    for (const [i, v] of source) face.getVertexPosition(i, v)
    for (let i = 0; i < roots.length; i++) {
      sample(roots[i], point).toArray(root.array, i * 3)
      sample(guides[i], point).toArray(guide.array, i * 3)
    }
    root.needsUpdate = guide.needsUpdate = true
  }
}
