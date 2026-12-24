import * as THREE from 'three'

// Volumen uses the same ordered set of Image sites as Integral. Offsets are
// learned in head space. Never index a new field with a different set of sites.
export async function volumeRecords(input, skin, gestures, free = false) {
  if (![input, skin, gestures].every((b) => b instanceof ArrayBuffer) || input.byteLength < 32) return null
  const [magic, version, count, topology, stride, a, b, c] = new Uint32Array(input, 0, 8)
  if (
    magic !== (free ? 0x3142494c : 0x314c4f56) ||
    version !== 2 ||
    stride !== (free ? 48 : 28) ||
    count !== 247890 ||
    topology !== 950487919 ||
    input.byteLength !== 32 + count * stride ||
    skin.byteLength !== 24 + 20 * count ||
    gestures.byteLength !== 4 * count ||
    !globalThis.crypto?.subtle
  )
    return null
  const data = new Int8Array(input, 32)
  const stamp = async (bytes) =>
    new DataView(await globalThis.crypto.subtle.digest('SHA-256', bytes)).getUint32(0, true)
  const [sa, sb, sc] = await Promise.all([skin, gestures, data].map(stamp))
  if (sa !== a || sb !== b || sc !== c || data.includes(-128)) return null
  return data
}

export function cheekDetail(input) {
  if (!(input instanceof ArrayBuffer) || input.byteLength !== 16 + 320 * 368 * 8) return null
  const [magic, w, h, digest] = new Uint32Array(input, 0, 4)
  const data = new Uint8Array(input, 16)
  if (
    magic !== 0x314c4650 ||
    w !== 320 ||
    h !== 368 ||
    digest !== data.reduce((a, b) => Math.imul(a ^ b, 16777619) >>> 0, 2166136261)
  )
    return null
  const texture = new THREE.DataTexture(data, w, 2 * h)
  texture.generateMipmaps = true
  texture.magFilter = THREE.LinearFilter
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.anisotropy = 4
  texture.needsUpdate = true
  return texture
}

export function bindVolume(pass, portrait, { volumen, mandibular, libre, video }) {
  const { geometry, material, display } = portrait
  // Allocate no additional texture or sampler for Volumen players.
  function asTexture(values, channels) {
    const rows = Math.ceil(geometry.instanceCount / 256)
    const pixels = new Uint8Array(256 * rows * channels * 4)
    for (let i = 0; i < values.length; i++) pixels[i] = values[i] + 128
    const texture = new THREE.DataTexture(pixels, 256 * channels, rows)
    texture.needsUpdate = true
    return texture
  }
  const field = asTexture(volumen, 7)
  const freeField = libre ? asTexture(libre, 12) : null
  const videoField = libre && video ? asTexture(video, 12) : null
  if (freeField) {
    material.defines.FREE_FIELD = 1
    material.uniforms.freeActive = { value: false }
  }
  material.uniforms.volumeField = { value: field }
  const active = { value: false }
  material.uniforms.volumeActive = active
  display.material.uniforms.volumeActive = active
  material.defines.GAUSSIAN_VOLUME = 1
  const cheek = cheekDetail(mandibular)
  if (cheek) {
    material.defines.PROFILE_GRAIN = 1
    material.uniforms.cheekField = { value: cheek }
  }
  display.material.defines.GAUSSIAN_VOLUME = 1
  // Same projected ellipses in both passes. The first pass only establishes
  // local visibility. Leave room for the tails of nearby lobes in the second.
  const depth = new THREE.Mesh(
    geometry,
    new THREE.ShaderMaterial({
      defines: { ...material.defines, VOLUME_DEPTH: 1 },
      uniforms: material.uniforms,
      vertexShader: material.vertexShader,
      fragmentShader: `
      varying vec2 distanceToCentre;
      void main(){
        if(dot(distanceToCentre,distanceToCentre)>4.0) discard;
        gl_FragColor=vec4(0.);
      }`,
      colorWrite: false,
      depthWrite: true,
      depthTest: true,
    }),
  )
  depth.name = 'Beto · Profundidad de gaussianas'
  depth.matrixAutoUpdate = false
  depth.frustumCulled = false
  depth.visible = false
  pass.add(depth)
  return {
    depth,
    select(enabled, { free, video }) {
      if (freeField) {
        // Both 48-channel fields use the same sampler in the depth and color
        // passes. Switch the texture without recompiling or touching the pose.
        material.uniforms.freeActive.value = Boolean(enabled && free)
        material.uniforms.volumeField.value = enabled && free ? (video ? videoField : freeField) : field
      }
      depth.visible = active.value = Boolean(enabled)
    },
  }
}

export const volumeAttributes = /* glsl */ `
  #ifdef PROFILE_GRAIN
    varying vec4 cheekSite;
  #endif
  #ifdef GAUSSIAN_VOLUME
    uniform sampler2D volumeField;
    uniform bool volumeActive;
    vec4 volumePose,volSpin,volColor;
    #ifdef FREE_FIELD
      uniform bool freeActive;
      float profileExpression,freeOpacity;
      vec4 freeRim;
    #endif
    vec4 volumeRead(int channel){
      int channels=7;
      #ifdef FREE_FIELD
        if(freeActive) channels=12;
      #endif
      ivec2 texel=ivec2((gl_InstanceID%256)*channels+channel,gl_InstanceID/256);
      return (texelFetch(volumeField,texel,0)*255.-128.)/127.;
    }
    void poseVolume(inout vec4 centre,inout vec3 u,inout vec3 v, vec3 e, vec3 f){
      vec4 volRest=volumeRead(0);
      volSpin=volumeRead(1);
      volColor=volumeRead(6);
      vec3 pos=fetchAt(neutral,anchors.x)*(1.-bary.x-bary.y)
              +fetchAt(neutral,anchors.y)*bary.x+fetchAt(neutral,anchors.z)*bary.y;
      float side=smoothstep(-17.,17.,pos.x-9.);
      vec4 expression=mix(expressionL,expressionR,side);
      // Use the same lid support for depth, displacement and tint.
      vec4 ctrl=gestureAt(pos);
      volumePose=volumeRead(2)*expression.x+volumeRead(3)*expression.y+
                 volumeRead(4)*ctrl.x+volumeRead(5)*ctrl.y;
      vec3 shift=10.*volRest.xyz+5.*volumePose.xyz;
      float stretch=1.;
      vec3 spin=volSpin.xyz*.13;
      float scale=exp(.15*volRest.a);
      #ifdef FREE_FIELD
        if(freeActive){
          // The position depends only on the pose. The view response is
          // photometric, so orbiting never shifts the cheek in head space.
          volumePose+=volumeRead(7)*ctrl.z+volumeRead(8)*ctrl.w;
          shift=12.*volRest.xyz+7.*volumePose.xyz;
          spin=volSpin.xyz*.16;
          scale=exp(.20*volRest.a);
          vec4 extra=volumeRead(10);
          freeRim=volumeRead(11);
          stretch=exp(.14*extra.z);
          freeOpacity=exp(.28*extra.w);
          profileExpression=dot(volumeRead(9),vec4(expression.xy,ctrl.xy))+dot(extra.xy,ctrl.zw);
        }
      #endif
      centre.xyz+=mat3(modelViewMatrix)*shift;
      // Rotate in the same head frame as the fit. Evaluate the cross product
      // before the model-view transform to preserve handedness in the mirror.
      mat3 m=mat3(modelViewMatrix);
      u=(u+m*cross(spin,e*axes.x+f*axes.y))*scale*stretch;
      v=(v+m*cross(spin,e*axes.z+f*axes.w))*scale/stretch;
    }
  #endif
`

// Evaluate these coordinates at the conditional mean in each footprint.
// They remain at the same skin site as the jaw opens or turns.
export const cheekSite = /* glsl */ `
  #ifdef PROFILE_GRAIN
    cheekSite=vec4(0.);
    if(volumeActive){
      float rightSide=step(0.,side);
      float r=abs(site.x-9.);
      float py=562.-.044*r-.924*site.y-.12*site.z;
      float px=286.+.453*r+.082*site.y-.812*site.z;
      vec2 coords=(vec2(px,py)-vec2(130.,338.))/vec2(320.,368.);
      float valid=smoothstep(.0,.07,min(min(coords.x,1.-coords.x),min(coords.y,1.-coords.y)));
      float open=smoothstep(68.,133.,r)*(1.-smoothstep(197.,252.,site.z));
      float strength=open*valid*(1.-smoothstep(187.,225.,site.y));
      float underside=smoothstep(-97.,37.,site.y+.18*(site.z-98.));
      strength*=smoothstep(-28.,135.,site.z)*(.31+.69*underside);
      #ifdef FREE_FIELD
        // In Libre most of the side shading comes from the radiance of
        // the fitted cloud. Retain sparse high frequency whisker detail.
        if(freeActive) strength*=.52;
      #endif
      float jawLight=.69+.17*max(key,0.)+.10*facing+.04*yaw;
      float crease=bell(site.y+46.+.21*(site.z-151.),33.);
      cheekSite=vec4(coords.x,.5*(coords.y+1.-rightSide),strength,jawLight*(1.-.15*crease));
    }
  #endif
`
export const cheekPixel = /* glsl */ `
  #ifdef PROFILE_GRAIN
    vec2 jawDx=dFdx(cheekSite.xy),jawDy=dFdy(cheekSite.xy);
    if(cheekSite.z>.001){
      vec4 sampleJaw=textureGrad(cheekField,cheekSite.xy,jawDx*.81,jawDy*.81);
      float present=sampleJaw.a*cheekSite.z;
      float pigment=sampleJaw.g-128./255.;
      float roots=sampleJaw.b-128./255.;
      vec3 diffuse=sampleJaw.r*vec3(1.19,.936,.843)+vec3(.169,-.088,-.091)*pigment;
      lobeColor=mix(lobeColor,dye.a*diffuse*cheekSite.w,present*.48);
      lobeColor+=present*roots*vec3(.255,.26,.26)*dye.a;
    }
  #endif
`
