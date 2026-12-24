import * as THREE from 'three'
import { hairPigment } from './beto-pelo-pigmento.js'

// WebGL strand renderer inspired by Shramko et al., Spaghetti Splatting
// (https://arxiv.org/abs/2611.12716). Use the groom already fitted to Beto,
// with one finite Gaussian line integral per edge of a connected guide.
const vs = /* glsl */ `
  attribute vec4 root,tip,dye;
  #ifdef TRAINED_HAIR
    attribute vec3 leftColor, rightColor;
  #else
    uniform float guideStrength;
  #endif
  uniform vec2 resolution,inertia;
  varying vec3 coord;
  varying vec4 color;
  varying float extent;

  vec3 bend(vec4 knot){
    vec3 radius=knot.xyz-vec3(9.,302.,0.);
    return knot.xyz+knot.w*cross(vec3(-inertia.y,-inertia.x,0.),radius);
  }
  void main(){
    vec3 a=bend(root),b=bend(tip);
    vec4 p=modelViewMatrix*vec4(a,1.),q=modelViewMatrix*vec4(b,1.);
    vec4 A=projectionMatrix*p,B=projectionMatrix*q;
    vec2 line=.5*resolution*(B.xy/B.w-A.xy/A.w);
    float len=length(line);
    vec2 tangent=len>.00001?line/len:vec2(1.,0.);
    float px=resolution.y*projectionMatrix[1][1]/(A.w+B.w);
    float radius=px*length(modelViewMatrix[0].xyz)*dye.w;
    #ifdef TRAINED_HAIR
      // A fitted 480px kernel includes coverage of the surrounding hairs.
      // Resolve it as a finer fibre over the opaque groom at close range.
      float along=sqrt(clamp((root.w+tip.w)/.9,0.,1.));
      float taper=1.-.84*smoothstep(.58,1.,along);
      radius*=.31*taper;
    #endif
    // Add pixel variance, preserving integrated optical depth below one pixel.
    float sigma=sqrt(radius*radius+.16);
    extent=len/sigma;
    vec4 clip=position.x>0.?B:A;
    vec2 delta=(tangent*position.x+vec2(-tangent.y,tangent.x)*position.y)*3.;
    gl_Position=clip;
    gl_Position.xy+=2.*delta*sigma*clip.w/resolution;
    // Perspective compensation makes distance to the ends linear in pixels.
    coord=vec3(3.*position.xy+vec2(position.x>0.?extent:0.,0.),1.)*clip.w;
    vec3 N=normalize(normalMatrix*((a+b)*.5-vec3(9.,302.,0.)));
    vec3 T=normalize(q.xyz-p.xyz+vec3(0.,0.,.00001)),V=normalize(-p.xyz-q.xyz);
    vec3 key=normalize(vec3(-.78,1.,.85)),fill=normalize(vec3(.92,.27,.68));
    float warm=max(0.,dot(N,key)),cool=max(0.,dot(N,fill));
    float rim=max(0.,dot(N,normalize(vec3(-1.,.52,-.78))));
    float k=dot(T,normalize(key+V))+.095,f=dot(T,normalize(fill+V))-.04;
    vec3 glint=vec3(1.,.8,.62)*warm*exp(-60.*k*k)+vec3(.6,.78,1.)*cool*exp(-45.*f*f);
    vec3 light=vec3(.38,.37,.38)+vec3(.75,.6,.46)*warm+vec3(.41,.49,.68)*cool;
    vec3 scatter=vec3(.14,.079,.048)*rim*rim;
    vec3 strandColor=dye.rgb;
    #ifdef TRAINED_HAIR
      float angle=atan(modelViewMatrix[2].x,modelViewMatrix[2].z);
      strandColor=mix(dye.rgb,angle>0.?rightColor:leftColor,clamp(abs(angle)/.872665,0.,1.));
      // Compress bright outliers where the reference background grazes the silhouette.
      strandColor*=vec3(.78,.73,.72)/(1.+2.8*max(strandColor.r,max(strandColor.g,strandColor.b)));
      // Captured strand colours already carry diffuse studio light.
      light=mix(vec3(.88),light,.34);
      scatter*=.28;
    #endif
    vec3 shade=strandColor*light+(.026+.26*strandColor.r)*glint+scatter;
    float foreshortening=min(2.5,px*distance(p.xyz,q.xyz)/max(.001,len));
    color=vec4(shade,1.38*radius/sigma*foreshortening);
    #ifdef TRAINED_HAIR
      float end=sqrt(clamp((position.x>0.?tip.w:root.w)/.45,0.,1.));
      // Fade the cut ends at the hairline and let the root emerge gradually.
      color.a*=.67*(1.-.92*smoothstep(.72,1.,end))*(.24+.76*smoothstep(0.,.18,end));
    #else
      color.a*=guideStrength;
    #endif
  }
`

const fs = /* glsl */ `
  varying vec3 coord;
  varying vec4 color;
  varying float extent;
  // Approximate the normal CDF via tanh without subtracting two large exps.
  float cdf(float x) {
    x=clamp(x,-4.,4.);
    return 1./(1.+exp(-1.59576912*x*(1.+.044715*x*x)));
  }
  void main(){
    vec2 p=coord.xy/coord.z;
    // At a shared knot two half integrals add to one. Beer-Lambert alpha
    // makes adjacent optical depths additive under normal over blending.
    float mass=exp(-.5*p.y*p.y)*(cdf(p.x)-cdf(p.x-extent));
    gl_FragColor=vec4(color.rgb,1.-exp(-color.a*mass));
    #include <colorspace_fragment>
  }
`

// The mantle's groom attribute parametrizes the cut from part to temple (u)
// and forehead to nape (v). Interpolate its actual two triangles per grid cell.
function mantleSampler({ attributes: { position, groom } }) {
  let stride = 1
  while (stride < groom.count && groom.getY(stride) === groom.getY(0)) stride++
  const rows = groom.count / stride
  const { clamp } = THREE.MathUtils
  const point = new THREE.Vector3()
  return (u, v) => {
    const x = clamp(((u + 8) * (stride - 1)) / 16, 0, stride - 1.001)
    const y = clamp((v * (rows - 1)) / 12, 0, rows - 1.001)
    const i = Math.floor(y) * stride + Math.floor(x)
    const a = x % 1,
      b = y % 1
    return new THREE.Vector3()
      .fromBufferAttribute(position, i)
      .multiplyScalar(1 - Math.max(a, b))
      .addScaledVector(point.fromBufferAttribute(position, i + (a > b ? 1 : stride)), Math.abs(a - b))
      .addScaledVector(point.fromBufferAttribute(position, i + stride + 1), Math.min(a, b))
  }
}

function guides(shell) {
  const sample = mantleSampler(shell.geometry)
  const { smoothstep } = THREE.MathUtils
  const { abs, sin, PI } = Math
  let seed = 911
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  const jitter = () => 2 * random() - 1
  const steps = 14,
    groups = 216,
    count = 5
  const n = steps * groups * count
  const root = new Float32Array(n * 4),
    tip = new Float32Array(n * 4),
    dye = new Float32Array(n * 4)
  const color = new THREE.Color(),
    center = new THREE.Vector3(9, 302, 0),
    normal = new THREE.Vector3()
  let offset = 0
  for (let g = 0; g < groups; g++) {
    const side = g % 3 === 0
    const u = side ? (g % 2 === 0 ? -1 : 1) * (4.45 + random() * 2.36) : jitter() * 4.75
    const v = 0.58 + random() ** 1.44 * (side ? 4.25 : 4.52)
    const lateral = smoothstep(abs(u), 3.5, 5.4)
    const part = u + 0.1 * v > 2.65 ? 1 : -1
    const sweep =
      (1 - lateral) * part * (1.55 + random() * 1.35) * (1 - 0.63 * smoothstep(v, 2, 4.8)) +
      lateral * Math.sign(u) * (0.26 + 0.57 * random())
    const length = 0.93 + random() * 1.22
    const phase = PI * jitter()
    const rise = 2.6 + random() ** 2 * (side ? 9 : 14)
    const silver = (side ? 0.17 : 0.045) + random() ** 4 * (side ? 0.58 : 0.17)
    const colors = side ? hairPigment.temple : hairPigment.crown
    for (let h = 0; h < count; h++) {
      const startU = u + 0.08 * jitter(),
        startV = v + 0.075 * jitter()
      const du = sweep + 0.14 * jitter(),
        dv = length + 0.2 * jitter(),
        height = rise + 1.97 * jitter()
      const glint = random() < silver
      color.setHex(colors[glint ? 6 + Math.floor(random() * 4) : Math.floor(random() ** 1.45 * 5)])
      const radius = (0.14 + random() * 0.16) * (glint ? 0.85 : 1)
      const looseness = (0.47 + 0.53 * random()) * (1 - 0.48 * lateral)
      for (let k = 0; k <= steps; k++) {
        const t = k / steps,
          bow = sin(t * PI)
        const p = sample(
          startU + du * t * (1.47 - 0.47 * t) + 0.123 * bow * sin(phase + 5 * t),
          startV + dv * t + 0.122 * bow * sin(phase + 7 * t),
        )
        p.addScaledVector(
          normal.subVectors(p, center).normalize(),
          bow * (height + 1.22 * sin(phase + 7 * t)) + t * 1.7,
        )
        if (k === 0) {
          p.toArray(root, offset)
          continue
        }
        if (k > 1) root.set(tip.subarray(offset - 4, offset), offset)
        p.toArray(tip, offset)
        tip[offset + 3] = looseness * t * t
        color.toArray(dye, offset)
        dye[offset + 3] = radius * (0.88 + 0.12 * bow - 0.75 * t * t * t)
        offset += 4
      }
    }
  }
  return strandGeometry(root, tip, dye)
}

function strandGeometry(root, tip, dye) {
  const geo = new THREE.InstancedBufferGeometry()
  geo.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], 3),
  )
  geo.setIndex([0, 1, 2, 2, 1, 3])
  for (const [name, attr] of Object.entries({ root, tip, dye }))
    geo.setAttribute(name, new THREE.InstancedBufferAttribute(attr, 4))
  geo.instanceCount = root.length / 4
  return geo
}

function trainedGeometry({ fit, offsets, xyz, rgb }) {
  const n = fit.segments
  const root = new Float32Array(n * 4),
    tip = new Float32Array(n * 4),
    dye = new Float32Array(n * 4)
  const left = new Float32Array(n * 3),
    right = new Float32Array(n * 3),
    color = new THREE.Color()
  const sigma = fit.width * Math.SQRT1_2
  // Fair each curve locally without shifting roots, changing its end points
  // or joining adjacent strands. Both edges of every knot share the result.
  const knots = xyz.slice()
  for (let i = 0; i < fit.roots; i++) {
    const first = offsets[i],
      count = offsets[i + 1] - first - 1
    for (let j = 3 * (first + 1); j < 3 * (first + count); j++)
      knots[j] = 0.25 * xyz[j - 3] + 0.5 * xyz[j] + 0.25 * xyz[j + 3]
    for (let k = 0; k < count; k++) {
      const v = first + k,
        s = v - i
      root.set(knots.subarray(v * 3, v * 3 + 3), s * 4)
      tip.set(knots.subarray(v * 3 + 3, v * 3 + 6), s * 4)
      root[s * 4 + 3] = 0.45 * (k / count) ** 2
      tip[s * 4 + 3] = 0.45 * ((k + 1) / count) ** 2
      for (let camera = 0; camera < 3; camera++) {
        const off = 9 * s + 3 * camera
        color.setRGB(rgb[off] / 255, rgb[off + 1] / 255, rgb[off + 2] / 255, THREE.SRGBColorSpace)
        if (camera === 1) color.toArray(dye, s * 4)
        else color.toArray(camera === 0 ? left : right, s * 3)
      }
      dye[s * 4 + 3] = sigma
    }
  }
  const geo = strandGeometry(root, tip, dye)
  geo.setAttribute('leftColor', new THREE.InstancedBufferAttribute(left, 3))
  geo.setAttribute('rightColor', new THREE.InstancedBufferAttribute(right, 3))
  return geo
}

export function createStrandGroom(shell, fit = null) {
  const resolution = new THREE.Vector2(),
    inertia = new THREE.Vector2()
  const material = new THREE.ShaderMaterial({
    defines: fit ? { TRAINED_HAIR: 1 } : {},
    vertexShader: vs,
    fragmentShader: fs,
    transparent: true,
    depthWrite: false,
    uniforms: {
      resolution: { value: resolution },
      inertia: { value: inertia },
      guideStrength: { value: 1 },
    },
  })
  material.onBeforeRender = (renderer) => renderer.getDrawingBufferSize(resolution)
  const mesh = new THREE.Mesh(fit ? trainedGeometry(fit) : guides(shell), material)
  mesh.name = fit ? 'Beto · hebras entrenadas' : 'Beto · hebras continuas'
  mesh.frustumCulled = false
  mesh.renderOrder = fit ? 1.9 : 2
  mesh.raycast = () => {}
  shell.add(mesh)
  let lastYaw, lastPitch
  function setEnabled(value) {
    mesh.visible = Boolean(value)
    inertia.set(0, 0)
    lastYaw = undefined
  }
  function update(yaw, pitch, dt) {
    if (!mesh.visible) return
    if (dt > 0 && dt < 0.2 && lastYaw !== undefined) {
      const keep = Math.exp(-dt * 15)
      const kick = (0.013 * (1 - keep)) / dt
      inertia.set(keep * inertia.x + kick * (yaw - lastYaw), keep * inertia.y + kick * (pitch - lastPitch))
      inertia.clampLength(0, 0.024)
    } else inertia.set(0, 0)
    lastYaw = yaw
    lastPitch = pitch
  }
  function setUndercoat(enabled) {
    material.uniforms.guideStrength.value = enabled ? 0.66 : 1
  }
  return { update, setEnabled, setUndercoat }
}
