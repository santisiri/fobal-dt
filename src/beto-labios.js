import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RedFormat } from 'three'
import { lipSamples } from './beto-labios-ref.js'

// Samples from the open vowel. RGB contains the pigment of each lip and
// alpha measures the sharp highlights along the wet border.
export function wetField(input) {
  if (!(input instanceof ArrayBuffer) || input.byteLength !== 16 + 896 * 256 * 4) return null
  const data = new Uint8Array(input, 16)
  const header = new DataView(input)
  const hash = data.reduce((v, n) => Math.imul(v ^ n, 16777619) >>> 0, 2166136261)
  if (![0x3150494c, 896, 256, hash].every((v, i) => header.getUint32(4 * i, true) === v)) return null
  const map = new DataTexture(data, 896, 256)
  map.magFilter = LinearFilter
  map.minFilter = LinearMipmapLinearFilter
  map.generateMipmaps = true
  map.anisotropy = 4
  map.needsUpdate = true
  return map
}

// The matte comes from the difference of two Gaussian reconstructions
// fitted to the close-up. A missing file leaves the neutral field intact.
export function lipRelief(input) {
  let data = null
  if (input instanceof ArrayBuffer && input.byteLength === 48020) {
    const header = new DataView(input)
    const bytes = new Uint8Array(input, 20)
    const hash = bytes.reduce((x, n) => Math.imul(x ^ n, 16777619) >>> 0, 2166136261)
    if ([0x50494c42, 1, 480, 100, hash].every((v, i) => header.getUint32(i * 4, true) === v)) data = bytes
  }
  const map = data
    ? new DataTexture(data, 480, 100, RedFormat)
    : new DataTexture(new Uint8Array([128]), 1, 1, RedFormat)
  map.generateMipmaps = true
  map.magFilter = LinearFilter
  map.minFilter = LinearMipmapLinearFilter
  map.needsUpdate = true
  return map
}

// Compact the 2,304 panel samples once into a filtered material field.
// Each Gaussian has a narrow horizontal axis and a longer axis along
// the local folds. Normalise within a single lip so the seam never bleeds.
export function lipField() {
  const source = atob(lipSamples)
  const width = 384,
    height = 128
  const field = new Float32Array(width * height * 4)
  for (let i = 0; i < 96 * 24; i++) {
    const x = (i % 96) * 4 + 1.5
    const half = i >= 1152 ? 64 : 0
    const y = (Math.floor(i / 96) % 12) * 4 + half + 9.5
    const slope = 0.18 * Math.sin(x * 0.17 + 2 * half) + (x - 192) * (half ? -0.001 : 0.001)
    for (let v = Math.max(half, Math.floor(y - 13)); v <= Math.min(half + 63, y + 13); v++) {
      const bend = x + slope * (v - y)
      const row = ((v - y) / 4.15) ** 2
      for (let u = Math.max(0, Math.floor(bend - 8)); u <= Math.min(width - 1, bend + 8); u++) {
        const j = 4 * (u + width * v)
        const w = Math.exp(-0.5 * (row + ((u - bend) / 2.32) ** 2))
        for (let c = 0; c < 3; ++c) field[j + c] += w * source.charCodeAt(i * 3 + c)
        field[j + 3] += w
      }
    }
  }
  const data = new Uint8ClampedArray(field.length)
  for (let i = 0; i < field.length; i += 4) {
    for (let c = 0; c < 3; c++) data[i + c] = field[i + c] / field[i + 3]
    data[i + 3] = 255
  }
  const map = new DataTexture(new Uint8Array(data.buffer), width, height)
  map.generateMipmaps = true
  map.magFilter = LinearFilter
  map.minFilter = LinearMipmapLinearFilter
  map.needsUpdate = true
  return map
}

// Interpolate the deformed splat's inverse tangent map in neutral space.
// Extra furrows travel with the tissue even during a unilateral smile.
export const mouthVertex = /* glsl */ `
  vermilion=vec4(0.);
  wetSite=vec4(0.);
  if (macroSkin && jaw<96. && abs(h-48.)<43. && z>216.) {
    float span = site.x-15.;
    float across = site.y-48.2+.00094*span*span;
    float dome = smoothstep(254.,280.,z+.0049*jaw*jaw);
    float facingLip = dome*(1.-smoothstep(53.,75.,jaw));
    float ridge = 1.-smoothstep(14.,26.,abs(mouth)+.0011*jaw*jaw);
    float fold = facingLip*ridge;
    vermilion=vec4(span,across,fold,clamp(.73+.16*key+.11*fill,.39,1.));
    // The upper lip rolls inward under the moustache. Thin the coloured
    // band near the corners and warm the lower lip's transition into skin.
    rgb*=1.-.097*fold*bell(mouth-5.,5.);
    rgb+=vec3(.035,-.009,-.025)*fold*bell(mouth+12.,9.);
    tissue.xy*=1.-.78*fold;
    glisten+=fold*bell(mouth+8.,5.)*(.05*lobe+.036*fresh);
    if(fineSkin && jaw<84. && abs(mouth)<28.) {
      // The upper and lower lip touch and even cross in the neutral rig.
      // Use the signed GNM region, not screen Y, to unroll each lobe.
      float signLip=0.;
      vec3 weights=vec3(1.-bary.x-bary.y,bary);
      for (int i=0;i<3;i++) {
        int id=int(anchors[i]);
        signLip+=weights[i]*texelFetch(neutral,ivec2(id%128,id/128),0).a;
      }
      float corner=smoothstep(30.,77.,abs(span));
      float edgeDepth=site.z-275.7+.0062*span*span;
      float depthWidth=signLip*(across-1.)+.66*edgeDepth;
      float stretch=mix(18.,24.,step(signLip,0.))*(1.-.63*corner);
      float border=depthWidth/stretch;
      float wetEdge=bell(border-.10,.30);
      float shine=.29+.60*lobe+.57*fresh+.23*(1.-facing);
      wetSite=vec4(border,signLip,edgeDepth,shine);
      float open=smoothstep(.095,.75,call+.32*smile);
      float cheek=smoothstep(40.,68.,jaw)*(1.-smoothstep(72.,84.,jaw))*bell(mouth,7.);
      rgb=mix(rgb,vec3(.338,.148,.136)*(.88+.24*key),open*cheek*.56);
      glisten+=.023*wetEdge*open*shine;
    }
  }
`

export const mouthCommon = /* glsl */ `
  uniform sampler2D wetField;
  varying vec4 wetSite;
  uniform sampler2D lipField, lipRelief;
  uniform sampler2D foldMap;
  uniform bool hasFolds;
  uniform vec4 expressionL,expressionR;
  float lipBell(vec2 p){ return exp(-.5*dot(p,p)); }
`
export const mouthAccum = /* glsl */ `
  vec2 siteUV=vermilion.xy;
  vec2 dxLip=dFdx(siteUV),dyLip=dFdy(siteUV);
  vec2 wetRate=vec2(dFdx(wetSite.x),dFdy(wetSite.x));
  float lipScale=1.-smoothstep(.94,2.6,abs(dxLip.x)+abs(dyLip.x));
  if (macroSkin && vermilion.z>.003) {
    float a=abs(siteUV.x);
    float slope=.19*sin(.42*siteUV.x)+.0034*siteUV.x;
    float y=siteUV.y;
    float s=siteUV.x+.32*sin(.32*y+.41*siteUV.x)+.15*grain.a;
    float d=abs(y);
    float under=1.-step(0.,y);
    vec2 domain=vec2(clamp(.5+s/132.,.006,.994),.078125+.34375*clamp(d/17.,0.,1.)+.5*under);
    // Gradients of the unfolded chart avoid crossing the upper/lower
    // boundary when the lips come together or turn to profile.
    vec2 rate=vec2(1./132.,sign(y)*.34375/17.);
    vec3 observation=textureGrad(lipField,domain,dxLip*rate,dyLip*rate).rgb*vermilion.w;
    float lengthLip=21.+4.*under;
    vec2 coord=vec2(clamp(.5+siteUV.x/117.,.002,.998),clamp(d/lengthLip,.054,.95)*.5+.5*under);
    vec2 macroRate=vec2(1./117.,sign(y)*.5/lengthLip);
    float creases=textureGrad(lipRelief,coord,dxLip*macroRate,dyLip*macroRate).r-128./255.;
    creases*=smoothstep(.65,2.5,d)*(1.-smoothstep(lengthLip-4.,lengthLip,d));
    float seal=lipBell(vec2(0.,d/2.65));
    float film=lipBell(vec2(a/43.,(y+8.4)/4.1));
    float strength=vermilion.z;
    vec3 shade=mix(dye.rgb,dye.a*observation,.56*strength*(1.-.67*seal));
    // Elliptical grooves and a glint down the opposite bank. The axes
    // fan as the mouth rolls outward and compress on the receding side.
    float lane=(s-.18*y*slope+.44*sin(.33*y+.47*s)+.29*sin(.58*s+.22*y))*.287;
    float flute=0.;
    float glints=0.;
    for(int j=-1;j<=1;j++) {
      float idx=floor(lane)+float(j);
      float seed=fract(sin(idx*7.691+13.1)*247.33);
      float mid=fract(sin(idx*3.51+13.)*341.82);
      float dx=3.48*(lane-idx-.09-.82*seed);
      float dy=y-25.*(mid-.5);
      vec2 r=vec2(dx-(.26-.42*mid)*dy,.11*dy);
      vec2 shape=vec2(.19+.31*seed,.27+.43*mid);
      flute+=(.6+.42*seed)*(lipBell(r/shape)-.53*lipBell((r+vec2(.59,0.))/shape));
      glints+=lipBell((r-vec2(.51,-.08))/vec2(.34,.14));
    }
    shade*=1.-strength*(.23*seal+.106*flute*lipScale);
    shade+=dye.a*strength*creases*vec3(.29,.32,.28)*vermilion.w;
    reflectance+=strength*film*max(0.,creases-.12)*vec3(.138,.11,.10);
    reflectance+=strength*film*lipScale*vec3(.15,.11,.105)*
       (glints+.39*max(0.,fine.w-.06));
    if(closeup && hasFolds){
      // The wet margin rolls toward the teeth during a smile. Unfold
      // the two lips independently so their colour never crosses the gap.
      vec4 movement=mix(expressionL,expressionR,smoothstep(-15.,15.,s));
      float stretch=smoothstep(.1,.83,movement.x+.34*movement.w);
      float span=mix(15.,19.,under)*(1.-.32*smoothstep(29.,72.,a));
      vec2 coordSmile=vec2(clamp(.5+siteUV.x/121.,.011,.989),
        (under+clamp(d/span,.051,.949))*.1875);
      vec2 rateSmile=vec2(1./121.,sign(y)*.1875/span);
      vec2 fold=textureGrad(foldMap,coordSmile,dxLip*rateSmile,dyLip*rateSmile).rg-128./255.;
      float keep=strength*smoothstep(.8,3.1,d)*(1.-smoothstep(49.,60.,a))*(1.-smoothstep(.78,1.,d/span));
      float change=keep*mix(.13,.67,stretch);
      float wet=clamp(.38*fold.x+.43*fold.y,-.13,.19);
      float rim=lipBell(vec2(a/47.,(d-4.7)/3.4));
      shade+=dye.a*change*(vec3(.046,.010,.0)+wet*vec3(.87,.98,1.03))*vermilion.w;
      reflectance+=change*(.46+.54*under)*vec3(1.,.86,.83)*(.023*rim+max(0.,wet-.048)*(.34+1.14*rim));
    }
    if(fineSkin && abs(wetSite.y)>.04) {
      vec4 effort=mix(expressionL,expressionR,smoothstep(-15.,15.,s));
      float opening=smoothstep(.08,.73,effort.w+.41*effort.x);
      float sideBand=smoothstep(44.,69.,a);
      float border=wetSite.x;
      float face=smoothstep(-10.,1.,wetSite.z)*(1.-smoothstep(.67,1.18,border));
      float amount=face*smoothstep(.04,.71,abs(wetSite.y))*(1.-smoothstep(66.,77.,a))*opening;
      float upper=step(0.,wetSite.y);
      vec2 uv=vec2(.5+siteUV.x/150.,.5*(1.-upper+clamp(border,.027,.97)));
      vec4 sampleLip=textureGrad(wetField,uv,vec2(dxLip.x/150.,wetRate.x*.5),vec2(dyLip.x/150.,wetRate.y*.5));
      float edge=lipBell(vec2((border-.10)/.21,0.));
      float shadeEdge=mix(.57,1.,smoothstep(-.32,.33,border));
      vec3 lip=sampleLip.rgb*shadeEdge*(.36+.70*vermilion.w);
      float mixLip=amount*(.55+.24*edge+.11*sideBand);
      shade=mix(shade,dye.a*lip,mixLip);
      reflectance=reflectance*(1.-.61*mixLip)+vec3(1.,.89,.83)*amount*wetSite.w*
        (sampleLip.a*(.52+.41*edge)+.043*edge);
    }
    gl_FragColor=vec4(shade*(1.+variation*chart.z)+dye.a*reflectance,dye.a)*w;
    return;
  }
`
