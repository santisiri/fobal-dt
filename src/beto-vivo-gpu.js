import {
  WebGLRenderer,
  WebGLRenderTarget,
  DataTexture,
  RGBAFormat,
  Scene,
  OrthographicCamera,
  RawShaderMaterial,
  Points,
  Mesh,
  BufferGeometry,
  BufferAttribute,
  PlaneGeometry,
  GLSL3,
  FloatType,
  HalfFloatType,
  NearestFilter,
  LinearFilter,
  CustomBlending,
  AddEquation,
  OneFactor,
  Color,
} from 'three'
import { gunzipSync } from 'three/addons/libs/fflate.module.js'
import { createRig, W, H, keys, step } from './beto-vivo-rig.js'

const root = import.meta.env.BASE_URL + 'art/beto-vivo/'
const head = `
precision highp float;
precision highp int;
precision highp sampler2D;
`
const vertexShader =
  head +
  `
in vec4 position;
uniform sampler2D lattice;
uniform vec4 region;
uniform vec2 extent;
uniform float spacing;
uniform bool inspect;
flat out vec2 centre;
flat out vec4 signal;
flat out vec3 conic;
vec4 sampleGrid(vec2 uv){
 #ifdef MANUAL_LINEAR
  // The grid stores offsets and visibility. Stepping between nodes
  // would leave a crack at every cell boundary on half-float devices.
  ivec2 size=textureSize(lattice,0);
  vec2 at=clamp(uv*vec2(size)-.5,vec2(0),vec2(size-1));
  ivec2 lo=ivec2(floor(at)),hi=min(lo+1,size-1);
  vec2 f=fract(at);
  return mix(mix(texelFetch(lattice,lo,0),texelFetch(lattice,ivec2(hi.x,lo.y),0),f.x),
             mix(texelFetch(lattice,ivec2(lo.x,hi.y),0),texelFetch(lattice,hi,0),f.x),f.y);
 #else
  return texture(lattice,uv);
 #endif
}
void main(){
 int i=gl_VertexID;
 ivec2 pixel=ivec2(i%int(region.z),i/int(region.z));
 vec2 local=vec2(pixel)+.5;
 vec2 pitch=vec2(1.)/vec2(textureSize(lattice,0));
 vec2 tex=(local/spacing+.5)*pitch;
 vec4 node=sampleGrid(tex);
 if(node.w<.001 || (inspect && ((uint(i)*747796405u+2891336453u)>>28u)!=0u)){
   gl_Position=vec4(2.,2.,0.,1.);gl_PointSize=1.;return;
 }
 vec2 pos=local+region.xy+node.xy;
 centre=vec2(pos.x,extent.y-pos.y);
 gl_Position=vec4(centre/extent*2.-1.,0.,1.);
 // Shape follows the local projected area of the moving surface. Limit
 // edge-on contraction to the optical footprint of the native samples.
 vec3 tangent=(sampleGrid(tex+vec2(pitch.x,0)).xyz-node.xyz)/spacing+vec3(1,0,0);
 vec3 bitan=(sampleGrid(tex+vec2(0,pitch.y)).xyz-node.xyz)/spacing+vec3(0,1,0);
 vec3 normal=normalize(cross(tangent,bitan)+vec3(0,0,.0001));
 vec2 extra=normal.xy*.094;
 float aa=dot(vec2(tangent.x,bitan.x),vec2(tangent.x,bitan.x));
 float bb=dot(vec2(tangent.y,bitan.y),vec2(tangent.y,bitan.y));
 float ab=tangent.x*tangent.y+bitan.x*bitan.y;
 // For frontal identity the isotropic tangent radii are exactly 0.47.
 float nonrigid=clamp(length(node.xy)*.15,0.,1.);
 float xx=.2209*clamp(aa,.84,3.)+nonrigid*(.026+extra.x*extra.x);
 float yy=.2209*clamp(bb,.84,3.)+nonrigid*(.026+extra.y*extra.y);
 float xy=.2209*clamp(ab,-.44,.44);
 if(inspect){xx+=.44;yy+=.44;}
 float det=xx*yy-xy*xy;
 conic=vec3(yy,2.*xy,xx)/det;
 gl_PointSize=max(4.,ceil(3.65*sqrt(max(xx,yy)/.2209)));
 uvec4 code=uvec4(position);
 uint word=code.x|(code.y<<8u)|(code.z<<16u)|(code.w<<24u);
 vec3 coefficients=vec3(uvec3(word,word>>10u,word>>20u)&1023u)*.75-256.;
 signal=vec4(coefficients/255.,node.w);
}`
const fragmentShader =
  head +
  `
flat in vec2 centre;
flat in vec4 signal;
flat in vec3 conic;
out vec4 frag;
void main(){
 vec2 d=gl_FragCoord.xy-centre;
 float r=dot(conic,vec3(d.x*d.x,d.x*d.y,d.y*d.y));
 if(r>15.65)discard;
 float weight=exp(-.5*r)*signal.w;
 frag=vec4(signal.rgb*weight,weight);
}`
const screenShader =
  head +
  `
uniform sampler2D field;
uniform bool inspect;
uniform bool profile;
out vec4 frag;
void main(){
 ivec2 at=ivec2(gl_FragCoord.xy);
 vec4 s=texelFetch(field,at,0);
 vec3 ink=vec3(.025,.048,.079);
 if(!profile && !inspect && s.a<.00003){
  for(int i=1;i<=4;i++){
   s+=texelFetch(field,at+ivec2(i,0),0)+texelFetch(field,at-ivec2(i,0),0)
    +texelFetch(field,at+ivec2(0,i),0)+texelFetch(field,at-ivec2(0,i),0);
   if(s.a>.0001)break;
  }
 }
 vec3 rgb=s.a>0.?s.rgb/s.a:ink;
 if(inspect)rgb=mix(ink,rgb,min(1.,s.a*1.9));
 // At the profile boundary the other field is still visible behind
 // this one. Preserve its coverage instead of filling the studio grey.
 frag=vec4(clamp(rgb,0.,1.),profile?smoothstep(.062,.86,s.a):1.);
}`

async function coefficients(name, meta, directory) {
  const response = await fetch(directory + name + '.bin')
  if (!response.ok) throw Error('No llegó el gesto ' + name + '.')
  const bytes = new Uint8Array(await response.arrayBuffer())
  if (bytes.length !== meta.bytes) throw Error('Descarga incompleta de ' + name + '.')
  const data = gunzipSync(bytes)
  if (data.length !== meta.box[2] * meta.box[3] * 4) throw Error('Faltan gaussianas de ' + name + '.')
  if (crypto.subtle) {
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', data))
    if (Array.from(hash, (n) => n.toString(16).padStart(2, '0')).join('') !== meta.hash)
      throw Error('Datos incompatibles de ' + name + '.')
  }
  return data
}

export async function createLiveGPU(canvas, progress = () => {}, sharedRenderer = null, profiles = null) {
  const manifest = await (await fetch(root + 'registro.json')).json()
  if (manifest.width !== W || manifest.height !== H || manifest.sigma !== 0.47)
    throw Error('Registro de Caruso incompatible.')
  const renderer =
    sharedRenderer ??
    new WebGLRenderer({
      canvas,
      antialias: false,
      alpha: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
    })
  if (!sharedRenderer) {
    renderer.setSize(W, H, false)
    renderer.setClearColor(0, 0)
  }
  const gl = renderer.getContext()
  if (!sharedRenderer) gl.disable(gl.DITHER)
  const full = !!gl.getExtension('EXT_color_buffer_float')
  if (!full && !gl.getExtension('EXT_color_buffer_half_float'))
    throw Error('El navegador necesita WebGL 2 con acumulación en punto flotante.')
  const fp32 = full && !!gl.getExtension('EXT_float_blend')
  const linear = !!gl.getExtension('OES_texture_float_linear')
  const target = new WebGLRenderTarget(W, H, {
    type: fp32 ? FloatType : HalfFloatType,
    depthBuffer: false,
    stencilBuffer: false,
    minFilter: NearestFilter,
    magFilter: NearestFilter,
    generateMipmaps: false,
  })
  const scene = new Scene(),
    screen = new Scene(),
    camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1)
  const rig = createRig(manifest)
  // In the locker room the resolved splats stay on the GPU. The GNM
  // material reads them during the main camera pass with normal depth tests.
  const resolved =
    sharedRenderer &&
    new WebGLRenderTarget(W, H, {
      depthBuffer: false,
      stencilBuffer: false,
      minFilter: LinearFilter,
      magFilter: LinearFilter,
    })
  const clear = new Color()
  const inspect = { value: false }
  const finish = new RawShaderMaterial({
    glslVersion: GLSL3,
    vertexShader: 'precision highp float; in vec3 position; void main(){gl_Position=vec4(position,1.);}',
    fragmentShader: screenShader,
    uniforms: { field: { value: target.texture }, inspect },
    depthTest: false,
    depthWrite: false,
  })
  const plane = new Mesh(new PlaneGeometry(2, 2), finish)
  plane.frustumCulled = false
  screen.add(plane)
  async function buildCloud(key, meta, binding, i, group, directory) {
    const bytes = await coefficients(key, meta, directory)
    const lattice = new DataTexture(binding.data, binding.cols, binding.rows, RGBAFormat, FloatType)
    lattice.minFilter = lattice.magFilter = linear ? LinearFilter : NearestFilter
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(bytes, 4, false))
    const mat = new RawShaderMaterial({
      glslVersion: GLSL3,
      defines: linear ? {} : { MANUAL_LINEAR: 1 },
      vertexShader,
      fragmentShader,
      uniforms: {
        extent: { value: [W, H] },
        region: { value: meta.box },
        spacing: { value: step },
        lattice: { value: lattice },
        inspect,
      },
      transparent: true,
      blending: CustomBlending,
      blendEquation: AddEquation,
      blendSrc: OneFactor,
      blendDst: OneFactor,
      depthTest: false,
      depthWrite: false,
    })
    const cloud = new Points(geometry, mat)
    cloud.frustumCulled = false
    cloud.renderOrder = i
    group.add(cloud)
    return { cloud, lattice, binding }
  }
  let done = 0
  const extra =
    profiles && sharedRenderer
      ? await fetch(profiles.directory + 'registro.json')
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null)
      : null
  const entries = Object.entries(extra?.poses ?? {})
  const total = keys.length + entries.length
  const report = (value) => {
    progress(++done, total)
    return value
  }
  const sideScene = new Scene()
  const [clouds, oblique] = await Promise.all([
    Promise.all(
      keys.map((key, i) =>
        buildCloud(key, manifest.poses[key], rig.bindings[i], i, scene, root).then(report),
      ),
    ),
    Promise.all(
      entries.map(([key, meta], i) =>
        buildCloud(key, meta, profiles.bind(meta), i, sideScene, profiles.directory).then(report),
      ),
    ),
  ])
  const sideView = oblique.length ? resolved.clone() : null
  const profile = { value: false }
  finish.uniforms.profile = profile
  function activate({ cloud, lattice, binding }, visible) {
    cloud.visible = visible
    if (visible) {
      const { start, count } = binding.range
      cloud.geometry.setDrawRange(start, count)
      lattice.needsUpdate = true
    }
  }
  function renderField(group, output) {
    profile.value = group === sideScene
    const old = renderer.getRenderTarget()
    const alpha = renderer.getClearAlpha()
    renderer.getClearColor(clear)
    const shadows = renderer.shadowMap.enabled
    try {
      renderer.shadowMap.enabled = false
      renderer.setClearColor(0, 0)
      renderer.setRenderTarget(target)
      renderer.render(group, camera)
      renderer.setRenderTarget(output)
      renderer.render(screen, camera)
    } finally {
      renderer.setRenderTarget(old)
      renderer.setClearColor(clear, alpha)
      renderer.shadowMap.enabled = shadows
    }
  }
  function draw(input, dots = false) {
    const visible = rig.pose(input)
    inspect.value = dots
    for (const [i, obj] of clouds.entries()) activate(obj, visible[i] > 0.0005)
    renderField(scene, resolved)
  }
  const lips = new Float32Array(6)
  function drawProfile(side, points, mix, blink, targetLips) {
    lips.fill(0)
    for (const [i, obj] of oblique.entries()) {
      const { side: direction, gesture } = entries[i][1]
      const pair = mix[gesture]
      const active = direction === side && Math.max(...pair) > 0.0005
      if (active) {
        obj.binding.update(points, pair, blink, targetLips)
        if (pair[1] > 0) obj.binding.addLips(lips, pair[1])
      }
      activate(obj, active)
    }
    renderField(sideScene, sideView)
  }
  function dispose() {
    for (const { cloud, lattice } of [...clouds, ...oblique]) {
      cloud.material.dispose()
      cloud.geometry.dispose()
      lattice.dispose()
    }
    finish.dispose()
    plane.geometry.dispose()
    target.dispose()
    resolved?.dispose()
    sideView?.dispose()
    if (!sharedRenderer) renderer.dispose()
  }
  return {
    draw,
    dispose,
    fp32,
    texture: resolved?.texture,
    landmark: rig.landmark,
    neutralMouth: rig.neutralMouth,
    outline: rig.outline,
    profile: sideView ? { draw: drawProfile, texture: sideView.texture, lips } : null,
  }
}
