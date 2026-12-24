// Shared surface binding and GPU projection for two different paths.
// The legacy path shades a mesh. Retrato resolves radiance from the cloud.
import * as THREE from 'three'
import { bindMouthDetail, bindRoundedLips, oralCavity, oralMaterial } from './beto-boca.js'
import { fitGaussianEyes, lidSkin } from './beto-iris.js'
import { bindNeck, nape } from './beto-perfil.js'
import { betoLayers, betoVersions } from './beto-versions.js'
import { reliefField, foldField } from './beto-relieve.js'
import { wetField } from './beto-labios.js'
import { bindVolume, volumeRecords } from './beto-volumen.js'

export async function loadGaussianSkin(mode) {
  // Detalle adds material layers to the same Image fit. Both sides of the
  // comparison share its colour, pose response and triangle registration.
  const { profiles, nine, image, detail, macro, fine, vault, integral, volume, free, video } =
    betoLayers(mode)
  const portrait = betoVersions[detail ? 'imagen' : mode]
  const base = betoVersions[portrait?.base]
  const closeups = ['orejas', 'molares', 'paladar', 'comisuras']
  if (vault) closeups.push('boveda')
  if (integral) closeups.push('integral')
  if (volume) closeups.push('volumen', 'mandibular')
  if (free) closeups.push('libre')
  if (video) closeups.push('video')
  async function binary(file) {
    const response = await fetch(import.meta.env.BASE_URL + 'art/' + file)
    if (!response.ok) throw Error('No se pudo cargar la piel de Beto.')
    return response.arrayBuffer()
  }
  const [
    source,
    relief,
    cloud,
    direct,
    fit,
    angularBase,
    gestures,
    micro,
    lipSamples,
    lidSamples,
    folds,
    enamel,
    extra,
  ] = await Promise.all([
    base ? null : binary('beto-gs.bin'),
    base ? null : binary('beto-poro.bin'),
    portrait && binary((base ?? portrait).file),
    portrait && import('./beto-directo.js'),
    base ? binary(portrait.file).catch(() => null) : null,
    image ? binary(betoVersions.perfiles.file) : null,
    image ? binary(portrait.gestures).catch(() => null) : null,
    detail ? binary('beto-relieve.bin').catch(() => null) : null,
    detail ? binary('beto-labios.bin').catch(() => null) : null,
    macro ? binary('beto-cierre.bin').catch(() => null) : null,
    macro ? binary('beto-pliegues.bin').catch(() => null) : null,
    macro ? binary('beto-esmalte.bin').catch(() => null) : null,
    fine
      ? Promise.all(
          closeups.map(async (name) => [name, await binary('beto-' + name + '.bin').catch(() => null)]),
        ).then(Object.fromEntries)
      : null,
  ])
  if (volume) extra.volumen = await volumeRecords(extra.volumen, fit, gestures).catch(() => null)
  if (free) extra.libre = await volumeRecords(extra.libre, fit, gestures, true).catch(() => null)
  if (video) extra.video = await volumeRecords(extra.video, fit, gestures, true).catch(() => null)
  const inspect = image && new URLSearchParams(globalThis.location?.search).get('nube')
  return (face, eyes) => {
    const result = createGaussianSkin(
      face,
      eyes,
      source,
      relief,
      direct?.createPortrait,
      cloud,
      fit,
      profiles,
      nine,
      angularBase,
      gestures,
      detail ? { micro, lipSamples, macro, lidSamples, folds, enamel, extra } : null,
    )
    if (inspect === '1' || inspect === 'boca') result.inspectFootprints(true, inspect === 'boca')
    return result
  }
}

// Bind the skin pack to this exact ordered skin triangulation. The mouth
// has its own vertex indices, depth proxy and registration in Bóveda.
export function topologyId(geometry) {
  const index = geometry.index.array
  let hash = 2166136261
  for (let i = 0; i < geometry.groups[0].count; i++) hash = Math.imul(hash ^ index[i], 16777619)
  return hash >>> 0
}

export function decodeSkin(source, geometry, portrait = false) {
  const fail = () => {
    throw Error('Ajuste gaussiano incompatible con la cara de Beto.')
  }
  if (source.byteLength < 24) fail()
  const [magic, version, count, vertices, triangles, hash] = new Uint32Array(source, 0, 6)
  if (
    magic !== 0x53474246 ||
    version !== (portrait ? 2 : 1) ||
    vertices !== geometry.attributes.position.count ||
    triangles * 3 !== geometry.groups[0].count ||
    hash !== topologyId(geometry) ||
    count === 0 ||
    source.byteLength !== 24 + count * (portrait ? 20 : 16)
  )
    fail()
  const anchors = new Uint16Array(count * 3),
    bary = new Uint8Array(count * 2)
  const axes = new Float32Array(count * 4),
    pigment = new Uint8Array(count * 4)
  const u8 = new Uint8Array(source, 24),
    u16 = new Uint16Array(source, 24)
  const idx = geometry.index.array
  let size = 0
  for (let i = 0; i < count; i++) {
    const tri = u16[8 * i]
    if (tri >= triangles || u8[16 * i + 2] + u8[16 * i + 3] > 255) fail()
    for (let j = 0; j < 3; j++) {
      const id = idx[tri * 3 + j]
      anchors[i * 3 + j] = id
      size = Math.max(size, id + 1)
    }
    bary[2 * i] = u8[16 * i + 2]
    bary[2 * i + 1] = u8[16 * i + 3]
    const k = i * 4
    for (let j = 0; j < 4; j++) {
      axes[k + j] = THREE.DataUtils.fromHalfFloat(u16[8 * i + 2 + j])
      pigment[k + j] = u8[16 * i + 12 + j]
    }
    const det = axes[k] * axes[k + 3] - axes[k + 1] * axes[k + 2]
    if (!(det > 0 && Number.isFinite(det))) fail()
  }
  const response = portrait ? new Uint8Array(source, 24 + 16 * count) : null
  return { count, size, anchors, bary, axes, pigment, response }
}

const vertex = (direct = '') => /* glsl */ `
  uniform sampler2D animated;
  uniform vec2 extent;
  uniform float scaleDensity;
  attribute vec3 anchors;
  attribute vec2 bary;
  attribute vec4 axes, pigment;
  varying vec4 dye;
  varying vec2 distanceToCentre;
  ${direct}
  vec3 pointAt(float id){
    int i=int(id);
    #ifdef ORAL_CLOUD
    return texelFetch(animated,ivec2(i%256,i/256),0).xyz+vec3(14.,32.,166.);
    #else
    return texelFetch(animated,ivec2(i%128,i/128),0).xyz;
    #endif
  }
  // Jacobian of perspective division, xy in pixels, z in NDC.
  vec3 projectAxis(vec3 d, vec3 ndc, float w) {
    vec4 v=projectionMatrix*vec4(d,0.);
    return (v.xyz-ndc*v.w)*(vec3(.5*extent,1.)/w);
  }
  void main(){
    vec3 a=pointAt(anchors.x);
    vec3 e=pointAt(anchors.y)-a, f=pointAt(anchors.z)-a;
    vec4 centre=modelViewMatrix*vec4(a+e*bary.x+f*bary.y,1.);
    vec3 u=mat3(modelViewMatrix)*(axes.x*e+axes.y*f);
    vec3 v=mat3(modelViewMatrix)*(axes.z*e+axes.w*f);
    #ifdef GAUSSIAN_VOLUME
    if(volumeActive) poseVolume(centre,u,v,e,f);
    #endif
    vec3 n=cross(u,v);
    float area=length(n);
    n/=max(area,.000001);
    float facing=dot(normalize(-centre.xyz),n);
    #if defined(PORTRAIT) || defined(ORAL_CLOUD)
      const float cut=-.09;
    #else
      const float cut=.018;
    #endif
    if(facing < cut || area<.00001){
      gl_Position=vec4(2.,2.,2.,1.);
      return;
    }
    // A thin third axis prevents discontinuities on a grazing cheek.
    // Translate the centre slightly above its depth proxy, not toward
    // the camera along a fixed world direction.
    #ifdef ORAL_CLOUD
    float units=length(modelViewMatrix[0].xyz);
    centre.xyz+=n*(.076*units+.058*sqrt(area));
    centre.z+=units*.094;
    float thickness=.19;
    #elif defined(PORTRAIT)
    float units=length(modelViewMatrix[0].xyz);
    float thickness=.29;
    #ifdef GAUSSIAN_VOLUME
    if(volumeActive){
      // At a contour the normal axis carries the overlap between lobes.
      float graze=1.-smoothstep(.07,.54,facing);
      thickness=.32+.23*graze;
      #ifdef FREE_FIELD
        if(freeActive) thickness*=exp(.42*freeRim.w);
      #endif
      u*=1.065;v*=1.065;
    }else
    #endif
    {
      centre.xyz+=n*(units*(.55+response.w-128./255.)+.085*sqrt(area));
      centre.z+=units*.21;
    }
    #else
    centre.xyz+=n*(.35*length(modelViewMatrix[0].xyz)+.10*sqrt(area));
    float thickness=.14;
    #endif
    vec4 clip=projectionMatrix*centre;
    vec3 ndc=clip.xyz/clip.w;
    vec3 du=projectAxis(u,ndc,clip.w), dv=projectAxis(v,ndc,clip.w);
    vec3 dn=projectAxis(n*(thickness*sqrt(area)),ndc,clip.w);
    vec3 x=vec3(du.x,dv.x,dn.x), y=vec3(du.y,dv.y,dn.y);
    vec3 z=vec3(du.z,dv.z,dn.z);
    // Screen covariance J R S² Rᵀ Jᵀ plus a reconstruction filter.
    float xx=dot(x,x), xy=dot(x,y), yy=dot(y,y);
    float mass=max(.000001,xx*yy-xy*xy);
    xx+=.148; yy+=.148;
    float det=xx*yy-xy*xy;
    float l=sqrt(xx);
    mat2 lower=mat2(l,xy/l,0.,sqrt(det)/l);
    distanceToCentre=position.xy*5.65;
    vec2 dp=lower*distanceToCentre;
    #if defined(PORTRAIT) || defined(ORAL_CLOUD)
    // Cull the entire quad before reconstructing its local appearance.
    // Twice the diagonal of the 2.825-sigma box bounds either NDC axis.
    if(any(greaterThan(abs(ndc.xy),vec2(1.)+8.1*sqrt(vec2(xx,yy))/extent))) {
      gl_Position=vec4(2.,2.,2.,1.);
      return;
    }
    // Optional diagnostic. Keep the exact instances, visibility and colour.
    // Narrow their projected footprints so the gaps become visible.
    #ifdef ORAL_CLOUD
    dp*=footprint;
    #else
    if(imageSkin) dp*=footprint;
    #endif
    #endif
    // Conditional mean depth of the ellipsoid at dp. In particular the
    // near side of the nose correctly occludes a splat on the far cheek.
    vec2 grad=mat2(yy,-xy,-xy,xx)*vec2(dot(x,z),dot(y,z))/det;
    gl_Position=clip+vec4(dp*2./extent,dot(dp,grad),0.)*clip.w;
    #ifdef GAUSSIAN_VOLUME
    // Only bias depth. Otherwise the two footprints drift apart off-axis.
    if(volumeActive){
      #ifdef VOLUME_DEPTH
      float dz=-.22*units;
      #else
      float dz=1.42*units+1.19*sqrt(area);
      #endif
      gl_Position.z+=(projectionMatrix[2].z-ndc.z*projectionMatrix[2].w)*dz;
    }
    #endif
    #ifndef VOLUME_DEPTH
    #if defined(PORTRAIT) || defined(ORAL_CLOUD)
      // Conditional expectation of each local tangent coordinate at this
      // pixel. The pore field is carried by each footprint during a blink.
      vec2 mean=mat2(yy,-xy,-xy,xx)*dp/det;
      vec2 local=vec2(dot(du.xy,mean),dot(dv.xy,mean));
      #ifdef ORAL_CLOUD
      vec3 radiance=interior(centre.xyz,n,local,a+e*bary.x+f*bary.y);
      #else
      vec3 radiance=expose(centre.xyz,local);
      #endif
      dye=vec4(radiance,1.)*(pigment.a*sqrt(mass/det)*scaleDensity*smoothstep(cut,.087,facing));
      #ifdef FREE_FIELD
        if(volumeActive && freeActive) dye*=freeOpacity;
      #endif
    #else
      dye=vec4(pigment.rgb,1.)*(pigment.a*sqrt(mass/det)*scaleDensity*smoothstep(cut,.17,facing));
    #endif
    #endif
  }`
const fragment = /* glsl */ `
  varying vec4 dye;
  varying vec2 distanceToCentre;
  void main(){
    float r2=dot(distanceToCentre,distanceToCentre);
    gl_FragColor=dye*max(0.,exp(-.5*r2)-.0185);
  }`

// Resolve the normalized material field *before* the skin lighting pass.
// Keep real shadows, wrinkles and the wet line on the moving eyelids.
const resolve = /* glsl */ `
  vec4 field=texture2D(betoPigment,gl_FragCoord.xy/gsViewport);
  vec3 measured=clamp(field.rgb/max(.0001,field.a),0.,1.);
  float trust=gsEnabled*smoothstep(.025,.61,field.a/gsDensity);
  float ax=abs(p.x), hy=p.y;
  float cheekWidth=abs(p.x-6.);
  float gsHairline=(1.-smoothstep(381.,422.,hy))*(1.-smoothstep(162.,200.,ax)*smoothstep(259.,375.,hy));
  float pinnaWeight=ear*smoothstep(182.,211.,ax)*(1.-smoothstep(2.,24.,p.z));
  float wrap=(1.-smoothstep(106.,201.,p.z))*(1.-smoothstep(158.,238.,hy));
  float back=(1.-smoothstep(42.,146.,p.z))*(1.-smoothstep(45.,79.,hy));
  float hairProtection=(1.-smoothstep(.11,.9,hairShade))*gsHairline;
  trust*=max(pinnaWeight,hairProtection)*smoothstep(-117.,-77.,hy)*
          max(max(pinnaWeight,wrap),smoothstep(-14.,64.,p.z));
  float orbitCore=(1.-smoothstep(33.,50.,abs(lidX)))*(1.-smoothstep(12.,26.,abs(hy-242.)));
  float nostril=(1.-smoothstep(36.,63.,cheekWidth))*(1.-smoothstep(7.,21.,abs(hy-122.)));
  float mouthEdge=(1.-smoothstep(69.,92.,cheekWidth))*(1.-smoothstep(2.,9.,abs(hy-47.)));
  trust*=1.-max(.97*orbitCore,max(.89*nostril,.88*mouthEdge));
  trust*=(1.-smoothstep(.015,.32,gnmTissue.g+gnmTissue.b))*(1.-.42*gnmTissue.r);
  float whiskers=(1.-smoothstep(84.,121.,cheekWidth))*(1.-smoothstep(77.,108.,hy));
  float influence=trust*mix(.92-.26*whiskers,.995,max(back,pinnaWeight));
  vec3 base=pow(measured,vec3(2.2))*vec3(.663,.626,.622);
  // Recover the signed band below the projected Gaussian footprint.
  // Both coordinates are anchored to the unposed face. Mipmapping filters
  // small marks progressively as the camera withdraws or a cheek turns.
  float arcLength=p.x+side*max(0.,200.-p.z)*.74*smoothstep(123.,193.,ax);
  vec2 grainUV=vec2(768.+2.*arcLength,864.-2.*hy)/vec2(1536.,1088.);
  float poresFine=(texture2D(betoGrain,grainUV,-.32).r-128./255.);
  float inChart=1.-smoothstep(332.,382.,abs(arcLength));
  float strength=trust*(1.-pinnaWeight)*inChart*(1.-.57*whiskers);
  float ridgeMask=smoothstep(-.25,.3,poresFine);
  skinRoughness-=strength*(.025+.104*ridgeMask-.029*nose);
  detail.x+=poresFine*strength*1.05;
  base*=1.+vec3(1.05)*poresFine*(1.-pinnaWeight)*inChart;
  base*=1.+.113*orbit;
  base*=vec3(1.)+vec3(.067,-.027,-.031)*detail.z;
  base*=1.-min(.63,.96*detail.y);
  // Retain the shadow *under* the ear and the fine grain across the jaw
  // even at grazing angles where the depth pass rejects an ellipse.
  float hinge=furrow(hy-78.+.12*p.z,14.)*furrow(p.z+21.,33.);
  float rear=(1.-smoothstep(-126.,50.,p.z))*(1.-smoothstep(112.,217.,hy));
  float lowerJaw=smoothstep(134.,193.,p.z)*(1.-smoothstep(-61.,44.,hy));
  float angleShade=.19*lowerJaw+.24*hinge+.21*rear;
  float submental=(1.-smoothstep(127.,201.,p.z))*(1.-smoothstep(-75.,18.,hy))*(1.-smoothstep(-10.,37.,hy));
  float fallback=max(max(back,submental),pinnaWeight);
  diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.32,.152,.10),fallback);
  vec2 earUV=vec2(.5+.0013*side*(256.-p.z+.47*(ax-210.)),.46+.00183*(hy-140.));
  vec4 auricleGrain=texture2D(complexionMap,earUV)-vec4(128./255.);
  float fine=auricleGrain.a;
  float outer=max(pinnaWeight,wrap);
  detail.x+=outer*(.51+.37*pinnaWeight)*fine;
  skinRoughness+=outer*(.12*fine-.056*pinnaWeight);
  flesh=max(flesh,.87*outer);
  diffuseColor.rgb=mix(diffuseColor.rgb,base,influence)*
    (1.-angleShade-.34*submental+.29*outer*fine);
  ${nape}
  ${lidSkin}
  // Finer contact gradients on the tragus, just below the lobe and
  // where the ear turns back into the hair. All positions are at rest.
  float root=furrow(p.z-5.-.0017*(hy-157.)*(hy-157.),6.2)*furrow(hy-142.,55.);
  float tube=furrow(p.z+18.,15.)*furrow(hy-164.,18.);
  float contactEdge=furrow(p.z+19.,37.)*furrow(hy-113.+.6*p.z,10.);
  float earShadow=pinnaWeight*(.24*root+.32*tube+.086*contactEdge);
  diffuseColor.rgb*=1.-earShadow+(.6*fine-.27*auricleGrain.r)*pinnaWeight;
  detail.x-=1.52*earShadow;
  // A slight veil of short pale hairs at the grazing edge of the cheek.
  float nap=smoothstep(84.,144.,ax)*smoothstep(-18.,59.,hy)*
    (1.-smoothstep(203.,265.,hy))*(1.-hairShade)*(1.-pinnaWeight);

  // The inner edge is a separate, mobile mucosa. Fine radial ridges are
  // narrowest at the corners and follow the lip through every vowel.
  float margin=hy-47.+.0012*cheekWidth*cheekWidth;
  float roll=1.-smoothstep(10.,23.,abs(margin));
  float redLip=roll*(1.-smoothstep(56.,84.,cheekWidth))*smoothstep(225.,265.,p.z);
  float column=(p.x-6.)*(1.+.0035*margin)+.92*sin(.29*p.x+.076*hy);
  float flutes=sin(1.53*column+sin(.77*column))+.51*sin(2.1*column+.12*hy+.78);
  float sharp=1.-smoothstep(.83,2.03,fwidth(column));
  float groove=sharp*flutes*.066+.72*poresFine;
  detail.x+=redLip*.72*groove;
  wetZone+=redLip*(.49+groove);
  float film=furrow(margin+6.,5.25);
  diffuseColor.rgb*=1.+redLip*(vec3(.036,.054,.028)+groove+.08*film);
  // Suppress the bright inner wall where a light grazes the septum.
  float vestibule=furrow(cheekWidth-23.,13.)*furrow(hy-121.,8.)*
      smoothstep(208.,242.,p.z)*(1.-smoothstep(267.,288.,p.z));
  diffuseColor.rgb*=1.-.9*vestibule;
  `

function coat(source, target, viewport, density, enabled, relief) {
  if (relief.byteLength !== 1536 * 1088) throw Error('Relieve de Beto incompleto.')
  const grain = new THREE.DataTexture(new Uint8Array(relief), 1536, 1088, THREE.RedFormat)
  grain.generateMipmaps = true
  grain.minFilter = THREE.LinearMipmapLinearFilter
  grain.magFilter = THREE.LinearFilter
  grain.needsUpdate = true
  const material = source.clone()
  material.onBeforeRender = source.onBeforeRender
  material.customProgramCacheKey = () => 'beto-gaussian-skin-v2'
  material.onBeforeCompile = (shader, renderer) => {
    source.onBeforeCompile(shader, renderer)
    shader.uniforms.betoPigment = { value: target.texture }
    shader.uniforms.betoGrain = { value: grain }
    shader.uniforms.gsViewport = { value: viewport }
    shader.uniforms.gsDensity = density
    shader.uniforms.gsEnabled = enabled
    shader.fragmentShader =
      'uniform sampler2D betoPigment,betoGrain; uniform vec2 gsViewport; uniform float gsDensity,gsEnabled;\n' +
      shader.fragmentShader
        .replace('#include <roughnessmap_fragment>', resolve + '\n#include <roughnessmap_fragment>')
        .replace(
          '#include <opaque_fragment>',
          `
        float peach=1.-max(0.,dot(dermisNormal,normalize(vViewPosition)));
        float rim=peach*peach*nap*(1.+.47*fine);
        outgoingLight+=rim*(.082*outgoingLight+vec3(.013,.008,.005));
        float insideLip=(1.-smoothstep(58.,78.,cheekWidth))*furrow(hy-47.,12.)*
          smoothstep(157.,216.,p.z)*(1.-smoothstep(241.,268.,p.z));
        outgoingLight*=1.-max(.84*vestibule,.91*insideLip);
        #include <opaque_fragment>
      `,
        )
  }
  return material
}

function buildGeometry({ count, anchors, bary, axes, pigment, response }) {
  const geometry = new THREE.InstancedBufferGeometry()
  const quad = new THREE.PlaneGeometry(1, 1)
  geometry.setAttribute('position', quad.attributes.position)
  geometry.setIndex(quad.index)
  for (const [key, array, channels, normalized] of [
    ['anchors', anchors, 3, false],
    ['bary', bary, 2, true],
    ['axes', axes, 4, false],
    ['pigment', pigment, 4, true],
    ['response', response, 4, true],
  ])
    if (array) geometry.setAttribute(key, new THREE.InstancedBufferAttribute(array, channels, normalized))
  geometry.instanceCount = count
  return geometry
}

// The GPU fit may change radiance and covariance, never the triangle or
// barycentric anchor packed into the first four bytes of each record.
function sameBinding(cloud, candidate, count, profiles) {
  if (!candidate || candidate.byteLength !== cloud.byteLength) return false
  const base = new Uint32Array(cloud)
  const other = new Uint32Array(candidate)
  const tail = 6 + count * 4
  for (let i = 0; i < 6; i++) if (base[i] !== other[i]) return false
  for (let i = 0; i < count; i++) {
    if (base[6 + 4 * i] !== other[6 + 4 * i]) return false
    // From Perfiles onwards response.w is a shared depth mask.
    if (profiles && base[tail + i] >>> 24 !== other[tail + i] >>> 24) return false
  }
  return true
}

function bindTraining(mesh, geometry, cloud, gpu, profiles) {
  if (!sameBinding(cloud, gpu, geometry.instanceCount, profiles)) return null
  let fit
  try {
    fit = decodeSkin(gpu, mesh, true)
  } catch (error) {
    console.warn(error)
    return null
  }
  const pairs = ['axes', 'pigment', 'response'].map((name) => {
    const original = geometry.getAttribute(name)
    return [name, original, new THREE.InstancedBufferAttribute(fit[name], 4, original.normalized)]
  })
  return (active) => {
    for (const [key, a, b] of pairs) geometry.setAttribute(key, active ? b : a)
  }
}

export function createGaussianSkin(
  face,
  eyes,
  source,
  relief,
  createPortrait,
  cloud,
  gpu,
  profiles = false,
  nine = false,
  angularBase = null,
  gestures = null,
  detail = null,
) {
  const legacy = source && decodeSkin(source, face.geometry)
  const direct = createPortrait ? decodeSkin(cloud, face.geometry, true) : null
  const geometry = buildGeometry(legacy ?? direct)
  const size = Math.max(legacy?.size ?? 0, direct?.size ?? 0)
  const positions = new Float32Array(128 * Math.ceil(size / 128) * 4)
  const animated = new THREE.DataTexture(
    positions,
    128,
    positions.length / (128 * 4),
    THREE.RGBAFormat,
    THREE.FloatType,
  )
  const view = new THREE.Vector2()
  const density = { value: 1 },
    enabled = { value: 0 }
  const splats = new THREE.Mesh(
    geometry,
    new THREE.ShaderMaterial({
      uniforms: { animated: { value: animated }, extent: { value: view }, scaleDensity: density },
      vertexShader: vertex(),
      fragmentShader: fragment,
      transparent: true,
      depthTest: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
      blendEquation: THREE.AddEquation,
    }),
  )
  splats.name = 'Beto · Gaussianas de piel'
  // Keep a separate geometry identity. The previous main shadow pass may
  // have cached face.geometry under this frame number in WebGLObjects.
  // Reuse its buffers but force the depth draw to see this frame's version.
  const proxy = new THREE.BufferGeometry()
  proxy.setIndex(face.geometry.index)
  proxy.setAttribute('position', face.geometry.attributes.position)
  const depth = new THREE.Mesh(proxy, new THREE.MeshBasicMaterial({ colorWrite: false }))
  const pass = new THREE.Scene()
  for (const mesh of [depth, splats]) {
    mesh.frustumCulled = false
    mesh.matrixAutoUpdate = false
    pass.add(mesh)
  }
  const target = new THREE.WebGLRenderTarget(1, 1, {
    type: THREE.HalfFloatType,
    depthBuffer: true,
    magFilter: THREE.NearestFilter,
    minFilter: THREE.NearestFilter,
  })
  target.texture.name = 'Beto · Acumulación gaussiana'
  const legacyMaterial = splats.material
  const portrait =
    direct &&
    createPortrait(face, legacy ? buildGeometry(direct) : geometry, legacyMaterial, target, vertex)
  if (angularBase) {
    // The left side still renders Nueve against the original short-range
    // lobe from Perfiles. Keep just that tail in its own fixed GPU buffer.
    if (!nine || !profiles || !sameBinding(cloud, angularBase, direct.count, true))
      throw Error('Referencia angular incompatible con las nueve fotos de Beto.')
    const response = new Uint8Array(angularBase.slice(24 + 16 * direct.count))
    portrait.geometry.setAttribute('baseResponse', new THREE.InstancedBufferAttribute(response, 4, true))
  }
  const validGestures =
    angularBase && gestures instanceof ArrayBuffer && gestures.byteLength === 4 * direct.count
  if (portrait) {
    // Older shaders ignore this channel. Alias an existing attribute to
    // avoid an extra buffer and fetch on those versions.
    const gesture = validGestures
      ? new THREE.InstancedBufferAttribute(new Uint8Array(gestures), 4, true)
      : portrait.geometry.getAttribute('response')
    portrait.geometry.setAttribute('gesture', gesture)
  }
  const selectFit =
    portrait && (!angularBase || validGestures)
      ? bindTraining(face.geometry, portrait.geometry, cloud, gpu, profiles)
      : null
  const fitMode = angularBase ? 'imagen' : nine ? 'nueve' : profiles ? 'perfiles' : 'entrenado'
  const baseMode = betoVersions[fitMode].base
  const original = face.material[0]
  const skin = legacy && coat(original, target, view, density, enabled, relief)
  const mouth = face.material[1]
  const oral = oralMaterial(mouth, face.geometry)
  const lining = oralCavity(face)
  // Keep the motion identical across the two sides of the Image comparison.
  const roundLips = validGestures && selectFit ? bindRoundedLips(face.geometry) : null
  const hasDetail = Boolean(detail && validGestures && selectFit)
  const hasMacro = hasDetail && Boolean(detail.macro)
  if (hasMacro) {
    portrait.setLidSamples(detail.lidSamples)
    const folds = foldField(detail.folds)
    portrait.material.uniforms.foldMap = { value: folds }
    portrait.material.uniforms.hasFolds = { value: Boolean(folds) }
  }
  const setMouth = hasDetail
    ? bindMouthDetail(face, oral, portrait, detail.lipSamples, detail.enamel, detail.extra, lining, {
        buildGeometry,
        vertex,
        fragment,
      })
    : null
  const ears = hasMacro && detail.extra && portrait.setEarSamples(detail.extra.orejas)
  if (hasMacro && detail.extra) portrait.material.uniforms.wetField.value = wetField(detail.extra.comisuras)
  const hasFine = Boolean(ears && setMouth?.hasFine && portrait.material.uniforms.wetField.value)
  const hasVault = Boolean(hasFine && setMouth.cloud)
  const hasIntegral = Boolean(hasVault && setMouth.hasIntegral)
  const volume = hasIntegral && detail.extra.volumen ? bindVolume(pass, portrait, detail.extra) : null
  const hasVolume = Boolean(volume)
  const hasFree = Boolean(hasVolume && detail.extra.libre)
  const hasVideo = Boolean(hasFree && detail.extra.video)
  if (hasDetail) {
    const map = reliefField(detail.micro)
    portrait.material.uniforms.microField.value = map
    portrait.material.uniforms.hasMicro.value = Boolean(map)
  }
  const whiskers = face.getObjectByName('Barba y bigote')
  const setIris = fitGaussianEyes(eyes)
  function setEnabled(value) {
    enabled.value = value ? 1 : 0
    const active = Boolean(portrait && value && (!legacy || value !== true))
    if (active) {
      if (value === 'video' && !hasVideo) value = 'libre'
      if (value === 'libre' && !hasFree) value = 'volumen'
      if (value === 'volumen' && !hasVolume) value = 'integral'
      if (value === 'integral' && !hasIntegral) value = 'boveda'
      if (value === 'boveda' && !hasVault) value = 'fino'
      if (value === 'fino' && !hasFine) value = 'macro'
      const zoomed = (hasMacro && betoLayers(value).macro) || (hasDetail && value === 'detalle')
      if (!zoomed) value = value === fitMode && selectFit ? fitMode : baseMode
      selectFit?.(zoomed || value === fitMode)
    }
    const layers = betoLayers(value)
    volume?.select(active && layers.volume, layers)
    depth.visible = !volume?.depth.visible
    portrait?.setProfiles?.(layers.profiles)
    portrait?.setNine?.(layers.nine)
    portrait?.setImage?.(layers.image)
    if (hasDetail) {
      portrait.material.uniforms.integralLight.value = layers.integral
      portrait.material.uniforms.macroSkin.value = layers.detail
      portrait.material.uniforms.closeup.value = layers.macro
      if (hasFine) portrait.material.uniforms.fineSkin.value = layers.fine
      setMouth(layers.detail, layers.macro, layers.fine, layers.vault, layers.integral)
      if (whiskers) {
        whiskers.material.uniforms.macroBeard.value = layers.detail
        whiskers.material.uniforms.closeup.value = layers.macro
      }
    }
    if (portrait) portrait.display.visible = active
    splats.geometry = active ? portrait.geometry : geometry
    splats.material = active ? portrait.material : legacyMaterial
    proxy.setDrawRange(0, active ? face.geometry.groups[0].count : Infinity)
    face.material[0] = active ? portrait.hidden : value ? skin : original
    face.material[1] = value ? oral : mouth
    lining.visible = Boolean(value) && !layers.integral
    setIris(layers.detail ? 'detalle' : active ? 'retrato' : value)
    return value
  }
  const clear = new THREE.Color()
  let checked = false
  function render(renderer, camera) {
    if (!enabled.value) return
    if (!checked) {
      if (
        !renderer.extensions.has('EXT_color_buffer_float') &&
        !renderer.extensions.has('EXT_color_buffer_half_float')
      ) {
        target.texture.type = THREE.UnsignedByteType
        density.value = 0.076
      }
      checked = true
    }
    renderer.getDrawingBufferSize(view)
    target.setSize(view.x, view.y)
    face.updateWorldMatrix(true, false)
    depth.matrix.copy(face.matrixWorld)
    if (volume) volume.depth.matrix.copy(face.matrixWorld)
    splats.matrix.copy(face.matrixWorld)
    const live = face.geometry.attributes.position.array
    for (let i = 0; i < size; i++) {
      positions[4 * i] = live[3 * i]
      positions[4 * i + 1] = live[3 * i + 1]
      positions[4 * i + 2] = live[3 * i + 2]
    }
    if (portrait?.display.visible) portrait.upload()
    animated.needsUpdate = true
    const prev = renderer.getRenderTarget()
    renderer.getClearColor(clear)
    const alpha = renderer.getClearAlpha()
    try {
      renderer.setRenderTarget(target)
      renderer.setClearColor(0, 0)
      renderer.render(pass, camera)
      setMouth?.cloud?.render(renderer, camera, view)
    } finally {
      renderer.setRenderTarget(prev)
      renderer.setClearColor(clear, alpha)
    }
  }
  let neck
  return {
    render,
    setEnabled,
    hasTrained: Boolean(profiles || selectFit),
    hasProfiles: Boolean(nine || (profiles && selectFit)),
    hasNine: Boolean(angularBase || (nine && selectFit)),
    hasImage: Boolean(angularBase && selectFit),
    hasDetail,
    hasMacro,
    hasFine,
    hasVault,
    hasIntegral,
    hasVolume,
    hasFree,
    hasVideo,
    inspectFootprints(enabled, mouthOnly = false) {
      portrait?.inspectFootprints?.(enabled && !mouthOnly)
      setMouth?.cloud?.inspect(enabled)
    },
    get count() {
      return splats.geometry.instanceCount
    },
    neck: (mesh) => (neck = bindNeck(mesh, face)),
    update: (pose) => {
      neck?.update()
      roundLips?.(pose)
      if (portrait?.display.visible) portrait.pose(pose)
    },
  }
}
