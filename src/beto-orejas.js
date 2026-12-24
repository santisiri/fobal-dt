import { DataTexture, LinearFilter, LinearMipmapLinearFilter } from 'three'

// Each panel is registered to the same oblique frame on the neutral
// auricle. Both charts run from the tragus out to the free edge.
const width = 600,
  height = 800
export function earMap(input) {
  const bytes =
    input instanceof Uint8Array ? input : input instanceof ArrayBuffer ? new Uint8Array(input) : null
  if (bytes?.byteLength !== 16 + width * height * 8) return null
  const info = new DataView(bytes.buffer, bytes.byteOffset, 16)
  if (
    info.getUint32(0, true) !== 0x31524145 ||
    info.getUint32(4, true) !== width ||
    info.getUint32(8, true) !== height
  )
    return null
  const samples = bytes.subarray(16)
  let digest = 2166136261
  for (let i = 0; i < samples.length; i++) digest = Math.imul(digest ^ samples[i], 16777619)
  if (info.getUint32(12, true) !== digest >>> 0) return null
  const atlas = new DataTexture(samples, width, height * 2)
  atlas.name = 'Beto · Cartílago de las orejas'
  atlas.generateMipmaps = true
  atlas.minFilter = LinearMipmapLinearFilter
  atlas.magFilter = LinearFilter
  atlas.anisotropy = 4
  atlas.needsUpdate = true
  return atlas
}

export const earCommon = /* glsl */ `
  uniform bool fineSkin, hasEars;
  varying vec4 earSite;
  varying vec3 pinnaLight;
`

// Sample at the conditional mean of each lobe, in the tangent frame of
// the rest surface. In particular, turning, tilting or moving the jaw
// must not slide a wrinkle off its fold. Use the live, rotated normal for
// the key and transmission from the strip light behind Beto.
export const earVertex = /* glsl */ `
  earSite=vec4(0.);
  pinnaLight=vec3(0.);
  if (fineSkin && hasEars && a>174. && z<64. && z>-115. && h>36. && h<270.) {
    float rad=abs(site.x-9.);
    float arc=40.+.48*(rad-214.)-.88*site.z;
    float reach=smoothstep(194.,211.,rad);
    float behind=smoothstep(71.,123.,arc);
    reach*=mix(1.,smoothstep(216.,231.,rad),behind);
    vec2 uv=vec2(arc,250.-site.y)/vec2(150.,200.);
    reach*=smoothstep(0.,.09,min(min(uv.x,1.-uv.x),min(uv.y,1.-uv.y)));
    float soft=clamp(.52*key+.21*fill,-.41,.67);
    float shield=bell(arc-64.,22.)*bell(site.y-159.,30.);
    float helix=bell(arc-116.,16.)+bell(site.y-235.,18.);
    float thin=clamp(helix+.53*bell(site.y-94.,23.),0.,1.);
    float transmitted=thin*(.22+.32*rim+.41*(1.-facing))*(1.-shield);
    pinnaLight=vec3(.935,.932,.933)+soft*vec3(.198,.188,.193);
    pinnaLight+=vec3(.19,.028,-.012)*transmitted;
    pinnaLight*=1.-.21*shield;
    pinnaLight*=.78+.22*smoothstep(.0,.64,facing);
    pinnaLight*=1.-.21*smoothstep(212.,252.,site.y);
    float foldUnder=250.-site.y+.88*(arc-45.);
    float tip=bell(foldUnder-180.,16.)*smoothstep(43.,82.,arc);
    float rearEar=smoothstep(95.,126.,arc)*smoothstep(208.,245.,rad);
    float pad=bell(site.y-76.,11.)*bell(arc-45.,23.);
    rgb*=1.-.45*tip-.15*rearEar-.26*pad;
    glisten+=reach*.046*fresh;
    chart.z*=1.+.75*reach;
    pinnaLight+=vec3(.067,.064,.06)*(.69*lobe+.47*fresh);
    earSite=vec4(uv.x,.5*(uv.y+float(side<0.)),reach,.27+.73*yaw);
  }
`

export const earPixel = /* glsl */ `
  vec2 dxEar=dFdx(earSite.xy),dyEar=dFdy(earSite.xy);
  if(fineSkin && hasEars && earSite.z>.001) {
    vec4 tissueSample=textureGrad(earField,earSite.xy,.76*dxEar,.76*dyEar);
    float observed=earSite.z*tissueSample.a;
    float coverage=observed*(.47+.48*earSite.w);
    // The red channel carries broad incident light. B is the signed
    // fine-scale relief of that same spot, G the vascular component.
    float poresEar=tissueSample.b-128./255.;
    float flush=tissueSample.g-128./255.;
    float base=tissueSample.r;
    vec3 observedSkin=vec3(base*1.20+.015,base*.895-.018,base*.766-.023);
    observedSkin+=vec3(.268,-.138,-.172)*flush;
    observedSkin=clamp(observedSkin,vec3(.085,.037,.025),vec3(.967)) * pinnaLight;
    float rough=clamp(.47*poresEar+.113*fine.x+.069*fine.w,-.21,.17);
    vec3 local=observedSkin*(1.+rough)+max(0.,rough)*reflectance;
    lobeColor=mix(lobeColor,dye.a*local,coverage);
  }
`
