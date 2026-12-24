import { Float32BufferAttribute, Mesh, MeshBasicMaterial, SphereGeometry } from 'three'
import { lipField, lipRelief } from './beto-labios.js'
import { oralTones } from './beto-labios-ref.js'
import { softArch } from './beto-arcada.js'
import { crownCommon, crownLight, crownShape, enamelField, molarMap } from './beto-esmalte.js'
import { bindVault, palateMap, tongueLight, tongueShape, vaultVertex } from './beto-paladar.js'
import { oralCloud, oralResolve, oralTeeth, posteriorShape } from './beto-boveda.js'

// The landmarks are the inner wet margins of the GNM OpenXR v4 lips.
// Each top/bottom pair is sampled in the deformed face, before its draw.
const topLip = [10765, 12282, 4637]
const bottomLip = [10787, 12280, 4659]
export function readLipWindow(position, target) {
  const a = position.array
  for (let i = 0; i < 3; ++i) {
    const top = 3 * topLip[i]
    const bottom = 3 * bottomLip[i]
    const k = 4 * i
    target[k] = (a[top] + a[bottom]) * 0.5
    target[k + 1] = a[top + 1]
    target[k + 2] = a[bottom + 1]
    target[k + 3] = (a[top + 2] + a[bottom + 2]) * 0.5
  }
  return target
}

// The rounded /o/ panel shows the corners meeting before the centre.
// Contract about the live wet margin, so a sideways or partly open mouth
// keeps its own centre. GNM restores the rest pose before each update.
export function bindRoundedLips(geometry) {
  const { position, gnmRest: rest } = geometry.attributes
  const lips = new Float32Array(12)
  const sites = []
  const ease = (x) => {
    const f = Math.min(1, Math.max(0, x))
    return f * f * (3 - 2 * f)
  }
  // Only the skin group moves. The incisors and tongue are independent.
  for (const id of new Set(geometry.index.array.subarray(0, geometry.groups[0].count))) {
    const x = Math.abs(rest.getX(id) - 15)
    const y = Math.abs(rest.getY(id) - 48)
    const support = ease((rest.getZ(id) - 205) / 45) * ease((109 - x) / 49) * ease((51 - y) / 35)
    if (!support) continue
    const side = ease((x - 20) / 44)
    sites.push({
      i: 3 * id,
      narrow: support * (0.41 - 0.06 * side) * (0.55 + 0.45 * ease((30 - y) / 21)),
      close: support * (0.34 + 0.56 * side) * ease((34 - y) / 24),
      project: support * (10 - 7 * side),
    })
  }
  return (pose) => {
    const intensity = ease(((pose.pucker || 0) + 0.35 * (pose.funnel || 0) - 0.21) / 0.98)
    if (!intensity) return
    readLipWindow(position, lips)
    const gap = lips[5] - lips[6]
    const weight = intensity * (1 - ease((gap - 45) / 32))
    const seal = weight * ease(gap / 18)
    const mid = (lips[5] + lips[6]) * 0.5
    const xyz = position.array
    for (const { i, narrow, close, project } of sites) {
      xyz[i] += (lips[4] - xyz[i]) * narrow * weight
      xyz[i + 1] += (mid - xyz[i + 1]) * close * seal
      xyz[i + 2] += project * weight
    }
  }
}

const common = /* glsl */ `
  varying vec3 bite, oralPoint;
  varying vec4 tissue;
`

const model = (detail, cloud = false) => /* glsl */ `
  // The two dental arches and the tongue each have their own vertex
  // ranges in beto-gnm.bin. Tooth boundaries come from the GNM region
  // tint and blend through the attachment to the gingiva.
  bite = gnmRest;
  vec2 arch = normalize(vec2((bite.x-14.)*.011,clamp((bite.z-182.)*.013,.18,1.)));
  float flank = dot(normal.xz,vec2(arch.y,-arch.x));
  vec2 kind = ${detail ? 'oralKind' : 'vec2(float(gl_VertexID>=14676 && gl_VertexID<15609),float(gl_VertexID<14676))'};
  tissue = vec4(step(.58*color.r,color.g),kind,flank);
  // Small asymmetric wear of incisal edges and a fuller contact point.
  // Keep the arch's displacement below one model unit (~0.35 mm).
  float tip = 1.-smoothstep(1.,9.,abs(bite.y-44.));
  float near = tissue.x*smoothstep(194.,248.,bite.z);
  transformed.xz += near*.58*flank*vec2(arch.y,-arch.x);
  transformed.y += near*tip*(.34*sin(.48*bite.x)+.29*sin(.13*bite.x+.7));
  ${detail ? mouthShape : ''}
  ${detail ? crownShape : ''}
  ${cloud ? posteriorShape : ''}
  ${detail ? tongueShape : ''}
  oralPoint = transformed;
`

const helpers = /* glsl */ `
  uniform vec4 lipWindow[3];
  float oralBell(float x){ return exp(-x*x); }
  float fleck(vec3 p) {
    p = fract(p * vec3(.1031,.1030,.0973));
    p += dot(p, p.yxz+33.33);
    return fract((p.x+p.y)*p.z);
  }
  float oralNoise(vec3 p) {
    vec3 a = floor(p), b = fract(p);
    b = b*b*(3.-2.*b);
    vec3 e=vec3(0.,1.,0.);
    return mix(mix(mix(fleck(a),fleck(a+e.yxx),b.x),mix(fleck(a+e.xyx),fleck(a+e.yyx),b.x),b.y),
      mix(mix(fleck(a+e.xxy),fleck(a+e.yxy),b.x),mix(fleck(a+e.xyy),fleck(a+e.yyy),b.x),b.y),b.z);
  }
`

const light = /* glsl */ `
  // Soft penumbra from each lip and progressive occlusion of the cheek
  // side of the arch. The tongue gradually crosses this aperture.
  vec4 mid = lipWindow[1];
  vec4 side = oralPoint.x > mid.x ? lipWindow[2] : lipWindow[0];
  float x = abs(oralPoint.x-mid.x)/max(12.,abs(side.x-mid.x));
  vec4 lip = mix(mid,side,min(x*x,1.));
  float depth = lip.w-oralPoint.z;
  float gap = max(0.,lip.y-lip.z);
  float d = max(0.,depth);
  float recess = smoothstep(0.,80.,d);
  float upper = smoothstep(-1.-.24*d,18.+.48*d,lip.y-oralPoint.y);
  float lower = smoothstep(-4.-.15*d,9.+.32*d,oralPoint.y-lip.z);
  float open = smoothstep(0.,23.+.38*d,gap);
  float penumbra = open*(.28+.72*upper)*(.4+.6*lower);
  float bounce = (.22+.78*penumbra)*(1.-.77*recess)*(1.-.81*smoothstep(.73,1.56,x));
  float below = tissue.z;
  float tooth = smoothstep(.12,.82,tissue.x);
  vec3 v=normalize(vViewPosition);
  vec3 reflected = reflect(-v,normal);
  vec3 matte=reflectedLight.directDiffuse+reflectedLight.indirectDiffuse;
  vec3 wet=reflectedLight.directSpecular+reflectedLight.indirectSpecular;
  float grain = oralNoise(.77*bite);
  float clarity = 1.-smoothstep(1.05,3.4,length(fwidth(bite)));
  if(tissue.y>.5) {
    // Longitudinal groove, papillae and a broken highlight across the
    // dorsum. All detail lives on the resting tongue, also when extended.
    float outLip=smoothstep(-21.,30.,-depth);
    float centre=bite.x-14.4+.79*sin(.19*bite.z);
    float ridge=oralBell(centre*.37)*smoothstep(36.,49.,bite.y);
    float mottling=oralNoise(bite*.173)-.5;
    float pores=(grain-.5)*clarity;
    float fleshy=(1.-.32*ridge+.37*pores+.17*mottling);
    float pearl=smoothstep(.52,.83,grain)*clarity;
    float tip = smoothstep(192.,231.,bite.z);
    float scatter = mix(.22+.91*bounce,1.,outLip);
    outgoingLight = (matte*vec3(1.08,.89,.96)+vec3(.026,.004,.006)*tip)*fleshy*scatter;
    float sheen = oralBell((reflected.y-.29)*2.8)*oralBell((reflected.x+.29)*1.37);
    outgoingLight+=scatter*(wet*.42+vec3(1.,.88,.83)*(.025+.13*pearl)*(.1+sheen))*tip;
  } else {
    // Ivory at the root with a cool, faintly translucent incisal edge.
    // Darken each interproximal turn using local arch normals.
    float h = mix(bite.y-44.5,43.5-bite.y,below);
    float edge=oralBell(h*.25);
    float neck=smoothstep(9.,26.,h);
    float ax=abs(bite.x-14.);
    float front = smoothstep(199.,255.,bite.z);
    float grazing=1.-max(0.,dot(normal,v));
    float streak=.5+sin(.82*bite.x+.13*bite.y+.6*sin(.32*bite.z))*.5;
    float textureGrain = clarity*(.026*(grain-.5)+.027*(streak-.5));
    float flank=abs(tissue.w);
    float contact=smoothstep(.25,.84,flank);
    float canine=oralBell((ax-52.)*.061);
    vec3 tint=mix(vec3(1.04,1.035,1.03),vec3(.98,.85,.70),neck);
    tint+=edge*vec3(-.13,-.065,.062)+textureGrain;
    tint-=contact*vec3(.07,.18,.26)+canine*vec3(.01,.06,.12);
    float translucency=(1.-.38*grazing*grazing)*(1.-.31*neck)*(1.-.52*contact);
    float strip=oralBell((reflected.y-.32)*11.)*oralBell((reflected.x+.36)*2.2);
    float rim=oralBell((reflected.y+.15)*14.)*oralBell((reflected.x-.50)*2.7);
    vec3 gloss=vec3(.98,.96,.90)*(.16*strip+.07*rim)*(.65+.54*streak);
    vec3 enamel=matte*tint*1.26*translucency+front*(gloss+.18*wet+vec3(.008,.007,.007));
    float scallop=oralBell((h+4.*contact-24.)*.33);
    vec3 gum=matte*vec3(1.19,1.04,1.05)+front*(.08*wet+vec3(.025,.006,.006));
    gum*=1.+.074*(grain-.5)*clarity+.16*scallop;
    enamel=mix(enamel,gum,.46*smoothstep(15.,27.,h+6.*contact)*front);
    outgoingLight=mix(gum,enamel,tooth)*bounce;
  }
`

const dentalHeader =
  crownCommon +
  'attribute vec4 crownFrame;attribute vec2 crownSurface;attribute vec2 oralKind;uniform bool oralDetail,oralFine;uniform vec4 lipWindow[3];\n'

export function oralMaterial(source, geometry, detail = null, macro = { value: false }, enamel, extra) {
  const oral = source.clone()
  const field = detail && enamelField(enamel)
  const cloud = extra?.cloud
  const lips = extra?.lips ?? new Float32Array(12)
  oral.customProgramCacheKey = () =>
    cloud ? 'beto-oral-cloud-v1' : detail ? 'beto-gaussian-mouth-detail-v1' : 'beto-gaussian-mouth-v2'
  oral.onBeforeRender = () => readLipWindow(geometry.attributes.position, lips)
  oral.onBeforeCompile = (shader) => {
    shader.uniforms.lipWindow = { value: lips }
    if (detail) {
      shader.uniforms.oralDetail = detail
      shader.uniforms.oralMacro = macro
      shader.uniforms.toothField = { value: field }
      shader.uniforms.oralFine = extra?.enabled ?? { value: false }
      shader.uniforms.molarField = { value: extra?.molars ?? null }
      shader.uniforms.oralField = { value: extra?.palate ?? null }
      if (cloud) Object.assign(shader.uniforms, cloud.uniforms)
    }
    shader.vertexShader =
      (detail ? dentalHeader : '') +
      (cloud ? 'uniform bool cloudActive,oralIntegral;\n' : '') +
      'attribute vec3 gnmRest;\n' +
      common +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n' + model(detail, cloud),
      )
    shader.fragmentShader =
      (detail
        ? crownCommon +
          'uniform sampler2D toothField,molarField,oralField; uniform bool oralDetail,oralFine;\n'
        : '') +
      common +
      helpers +
      (cloud ? oralResolve : '') +
      shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        light +
          (detail ? mouthLight + crownLight + tongueLight : '') +
          (cloud ? oralTeeth : '') +
          '#include <opaque_fragment>',
      )
  }
  return oral
}

// GNM's dental arches are open at the back. Occlude the separate neck
// behind them, including the slit beside the tongue seen in three-quarter
// views. This is wholly inside the head, behind the visible tongue tip.
export function oralCavity(face) {
  const cavity = new SphereGeometry(1, 28, 16)
  const p = cavity.attributes.position
  const colors = []
  for (let i = 0; i < p.count; ++i) {
    const rise = Math.max(0, p.getZ(i)) ** 3
    const bounce = rise * (0.85 - 0.48 * p.getY(i))
    colors.push(0.0017 + 0.0057 * bounce, 0.00062 + 0.0013 * bounce, 0.00085 + 0.00153 * bounce)
  }
  cavity.setAttribute('color', new Float32BufferAttribute(colors, 3))
  const lining = new Mesh(cavity, new MeshBasicMaterial({ vertexColors: true }))
  lining.name = 'Beto · Cavidad oral'
  lining.position.set(15, 29, 151)
  lining.scale.set(112, 72, 51)
  lining.visible = false
  face.add(lining)
  return lining
}

// Sample colours in the interior are measured in sRGB. Three shades
// dental and lingual geometry in scene-linear space before tone mapping.
function linearTone(tone) {
  const values = tone.map((n) => {
    const v = n / 255
    return (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4).toFixed(6)
  })
  return 'vec3(' + values.join(',') + ')'
}

const mouthShape = /* glsl */ `
  if (oralDetail) {
    float opening=max(0.,lipWindow[1].y-lipWindow[1].z);
    if(tissue.y>.5) {
      // Lift the dorsum during an open vowel or laugh, tapering the motion
      // before the tongue reaches the teeth or the player sticks it out.
      float effort=smoothstep(16.,62.,opening);
      float dome=exp(-.5*pow(abs(bite.x-14.)/32.,2.))*smoothstep(163.,212.,bite.z);
      float freeTip=1.-smoothstep(224.,247.,transformed.z);
      transformed.y+=effort*dome*freeTip*(4.+5.*smoothstep(25.,47.,bite.y));
      transformed.x+=effort*freeTip*(bite.x-14.)*.16;
    } else {
      // Fill the triangular gaps at the contact points of the incisors.
      float front=smoothstep(212.,255.,bite.z);
      transformed.xz+=tissue.x*front*.72*flank*vec2(arch.y,-arch.x);
    }
  }
`
const mouthLight = /* glsl */ `
  if (oralDetail) {
    // Same field of Gaussian highlights at all poses. Coordinates are in
    // relaxed tissue space and survive jaw rotation and tongue extension.
    vec2 uv=vec2(bite.x,bite.z-.72*bite.y);
    float resolved=1.-smoothstep(.63,2.29,max(fwidth(uv.x),fwidth(uv.y)));
    if(tissue.y>.5){
      vec2 cell=uv*.62;
      float papillae=0.,points=0.;
      for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){
        vec2 id=floor(cell)+vec2(float(i),float(j));
        vec2 offset=vec2(fleck(vec3(id,3.)),fleck(vec3(id,9.)));
        vec2 dp=cell-id-.095-.81*offset;
        vec2 dist=dp/vec2(.15+.12*offset.x,.18+.12*offset.y);
        float bump=exp(-.5*dot(dist,dist));
        papillae+=bump*(.2+offset.y);
        points+=bump*bump*smoothstep(.55,.96,offset.x);
      }
      float root=smoothstep(162.,226.,bite.z);
      float groove=oralBell((bite.x-14.+1.2*sin(bite.z*.13))*.276)*smoothstep(31.,46.,bite.y);
      float lit=smoothstep(-.26,.88,dot(normal,normalize(vec3(-.22,.93,.57))));
      float extended=smoothstep(-14.,25.,-depth);
      float reveal=mix(smoothstep(18.,66.,gap),1.,extended);
      float shade=(.22+.78*lit)*(.26+.74*root)*(1.-.42*groove);
      vec3 flesh=mix(${linearTone(oralTones.shade)},${linearTone(oralTones.tongue)},shade);
      flesh*=1.+.36*resolved*(papillae-.21)+.19*(grain-.5);
      float wetBand=oralBell((reflected.y-.45)*1.6)*oralBell((reflected.x+.19)*1.45);
      outgoingLight=mix(outgoingLight,flesh*(.64+.36*bounce),.76*reveal);
      outgoingLight+=vec3(.86,.69,.67)*root*reveal*resolved*points*(.042+.18*wetBand);
      float tucked=smoothstep(27.,41.,bite.y)*smoothstep(-.28,.4,normal.y);
      outgoingLight*=mix(.115+.885*tucked,1.,extended);
      outgoingLight+=vec3(.011,.0017,.0023)*root*(1.-tucked)*reveal;
      outgoingLight*=1.-.35*oralBell((bite.z-210.)*.074);
      if(oralMacro) {
        // Shadow beyond the arch, and a narrow broken line of moisture
        // on the tip where the papillae catch the same overhead softbox.
        float broad=oralBell((bite.z-227.)*.068);
        float occlusion=smoothstep(193.,232.,bite.z);
        float channel=oralBell((bite.x-14.+sin(.21*bite.z))*.071);
        float shadow=1.-smoothstep(201.,235.,bite.z);
        float high=oralBell((bite.x-14.)*.024);
        float vessel=oralNoise(vec3(bite.x*.086,bite.y*.158,bite.z*.09))-.5;
        outgoingLight*=mix(.27,1.07,occlusion)*(1.-.36*channel*shadow)*vec3(1.13,.92,.86);
        outgoingLight*=1.+.36*vessel-.36*shadow*high;
        outgoingLight+=vec3(.033,.006,.004)*broad*reveal*tucked;
        outgoingLight+=vec3(.34,.19,.17)*points*resolved*broad*reveal*tucked*(.47+.72*wetBand);
      }
    } else if (!oralMacro) {
      // Compute lobe positions along the arch instead of the screen. The
      // broad root, translucent incisal lip and fine glints stay separate.
      float h=mix(bite.y-44.5,43.5-bite.y,below);
      float front=smoothstep(191.,254.,bite.z);
      float sideWall=smoothstep(.18,.95,abs(tissue.w));
      float diameter=mix(24.,14.8,below);
      float archDistance=(bite.x-14.)*(1.+.0036*max(0.,256.-bite.z));
      float crown=archDistance/diameter;
      float jitter=fleck(vec3(floor(crown),below,.41));
      float local=fract(crown)-.5;
      float ridge=oralBell((local-.088*jitter)*5.31);
      float glint=oralBell((local+.17+.07*jitter)*16.)*oralBell((h-9.-5.*jitter)*.19);
      float lamp=oralBell((reflected.x+.21)*2.7)*oralBell((reflected.y-.34)*3.);
      float root=smoothstep(6.,23.,h);
      vec3 ivory=mix(${linearTone(oralTones.enamel)},${linearTone(oralTones.root)},root);
      float shade=(1.-.47*sideWall)*(.88+.113*ridge+.087*jitter);
      shade*=.44+.56*max(0.,dot(normal,v));
      shade*=.4+.6*front;
      float reach=(.38+.62*bounce)*(.33+.67*smoothstep(6.,53.,gap));
      ivory*=shade*reach;
      ivory+=vec3(.96,.95,.92)*front*reach*(.32*glint+.06*ridge)*(.44+.56*lamp);
      float speck=oralBell((local+.15+.081*jitter)*26.)*oralBell((h-12.-5.*jitter)*.56);
      ivory+=vec3(.96,.94,.91)*front*reach*speck*(.18+.46*lamp)*(.69+.66*jitter);
      ivory*=1.+.054*(grain-.5)*resolved;
      outgoingLight=mix(outgoingLight,ivory,.58*tooth);
      outgoingLight+=vec3(.058,.019,.015)*(1.-tooth)*reach*front;
      // Upper lip casts a soft shadow over the roots. Fade from the
      // canines toward the cheek so molars sit back inside the opening.
      float tunnel=smoothstep(43.,87.,abs(bite.x-14.));
      float rimShadow=mix(lip.y-oralPoint.y,oralPoint.y-lip.z,below);
      outgoingLight*=.64+.36*smoothstep(-2.,11.+.25*d,rimShadow);
      outgoingLight*=1.-.42*tunnel;
      outgoingLight*=.16+.84*smoothstep(186.,234.,bite.z);
    }
  }
`

export function bindMouthDetail(
  face,
  oral,
  portrait,
  macro,
  enamel,
  extra,
  cavity = face.getObjectByName('Beto · Cavidad oral'),
  projection,
) {
  const enabled = { value: false }
  portrait.material.uniforms.lipField = { value: lipField() }
  portrait.material.uniforms.lipRelief = { value: lipRelief(macro) }
  const arch = softArch(face.geometry)
  let crownArch
  const teeth = { value: false }
  const fine = {
    enabled: { value: false },
    lips: new Float32Array(12),
    palate: palateMap(extra?.paladar),
    molars: molarMap(extra?.molares),
  }
  function attachCloud(shell) {
    if (!projection || !extra?.boveda) return
    crownArch = softArch(arch.geometry)
    const dental =
      dentalHeader +
      'uniform bool cloudActive,oralIntegral; attribute vec3 gnmRest;\n' +
      common +
      'void main(){vec3 transformed=position;\n' +
      model(true, true) +
      '\nstoreSite(transformed);}'
    fine.cloud = oralCloud(
      face,
      crownArch.geometry,
      shell,
      extra.boveda,
      fine.lips,
      projection,
      dental,
      '#define STORE_SITES\n' + vaultVertex,
      extra.integral,
    )
    return fine.cloud
  }
  const vault =
    cavity && fine.palate && fine.molars && bindVault(cavity, fine.lips, fine.palate, attachCloud)
  const lining = oralMaterial(oral, face.geometry, enabled, teeth, enamel, fine)
  const inside = new Mesh(arch.geometry, lining)
  inside.name = 'Beto · Detalle dental y lingual'
  inside.frustumCulled = false
  inside.visible = false
  face.add(inside)
  const upload = portrait.upload
  portrait.upload = () => {
    upload()
    if (enabled.value) {
      if (fine.cloud) readLipWindow(face.geometry.attributes.position, fine.lips)
      arch.update()
      if (teeth.value) crownArch.update()
    }
  }
  const original = cavity?.material.color.clone()
  function setMouth(value, highResolution = false, finest = false, cloud = false, integral = false) {
    enabled.value = Boolean(value)
    teeth.value = enabled.value && Boolean(highResolution)
    fine.enabled.value = teeth.value && Boolean(finest) && Boolean(vault)
    fine.cloud?.select(fine.enabled.value && cloud, integral)
    if (vault) vault(fine.enabled.value)
    if (teeth.value) crownArch ??= softArch(arch.geometry)
    inside.geometry = teeth.value ? crownArch.geometry : arch.geometry
    inside.visible = enabled.value && !(integral && fine.cloud?.hasIntegral && cloud && fine.enabled.value)
    oral.visible = !enabled.value
    if (original && !fine.enabled.value) {
      cavity.material.color.copy(original)
      if (enabled.value) {
        const [r, g, b] = oralTones.wall
        cavity.material.color.setRGB(1 + r / 28, 1 + g / 28, 1 + b / 28)
      }
    }
  }
  setMouth.hasFine = Boolean(vault)
  setMouth.hasIntegral = Boolean(fine.cloud?.hasIntegral)
  setMouth.cloud = fine.cloud
  return setMouth
}
