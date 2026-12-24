import {
  Matrix4,
  Vector2,
  Vector3,
  Vector4,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  SphereGeometry,
} from 'three'
import { createLiveGPU } from './beto-vivo-gpu.js'
import { liveTarget } from './beto-vivo-control.js'
import { createStrandGroom } from './beto-hebras.js'
import { loadHair } from './beto-pelo.js'
import { earMap } from './beto-orejas.js'
import { loadNape, bindNape, napeVertex, napeFragment } from './beto-nuca.js'
import { bindNeck } from './beto-perfil.js'
import { W, H } from './beto-vivo-rig.js'
import { createVisibility, captureFragment, captureVertex, capturePosition } from './beto-profundidad.js'
import { createAperture } from './beto-apertura.js'
import { loadPhonation, bindPhonation, videoMouth } from './beto-fonacion.js'
import { loadSweep, bindSweep, sweepVertex, sweepPosition, sweepFragment } from './beto-barrido.js'
import {
  bindProfile,
  profileAnchors,
  profileGain,
  profileExposure,
  profileMix,
  profileOffset,
  registrationKernel,
  bindCheeks,
  locatePhoto,
} from './beto-extremos.js'

// Landmarks on the actual OpenXR head and the corresponding measurements
// in a resolved HappyWan view. The nose bridge, not a pupil, holds the frame.
// Average the two lips so the mapping stays regular when their order flips.
const anchors = [
  [[12319], [168]],
  [[7286, 7310], [468]],
  [[1158, 1182], [473]],
  [[12296], [4]],
  [
    [12282, 12280],
    [13, 14],
  ],
  [[12346], [152]],
  [[12352], [10]],
  [[11283], [61]],
  [[5155], [291]],
]
const project = `
${captureFragment}
${videoMouth}
uniform vec4 registration[9];
uniform vec4 viewToHead;
uniform sampler2D appearance;
uniform sampler2D oblique;
uniform vec4 profileMap;
uniform float kernel;
uniform vec4 orbitAxis;
uniform vec2 nearEye;
uniform vec2 bite;
uniform vec2 dental;
uniform vec4 lipMap[3];
uniform float vivoWeight;
uniform float tongueOut;
uniform vec4 eyeMotion;
uniform vec4 pupils;
uniform vec2 bounds[37];
uniform sampler2D pinnaAtlas;
uniform bool pinnaReady;
vec3 peripheralSkin(vec3 base,vec3 q,vec3 n){
  float side=abs(q.x-9.);
  float nape=(1.-smoothstep(0.,91.,q.y))*(1.-smoothstep(72.,177.,q.z));
  float light=.86+.12*dot(n,vec3(-.64,.55,.54));
  float grain=fract(sin(dot(floor(q*1.41),vec3(48.7,79.3,17.6)))*7621.7)-.5;
  vec3 warm=vec3(.67,.429,.334)*light;
  float temple=smoothstep(317.,398.,q.y)*smoothstep(109.,173.,q.z);
  float shadow=1.-.33*smoothstep(347.,434.,q.y);
  base=mix(base,mix(base,warm,.64)*shadow,temple);
  float jaw=smoothstep(116.,164.,side)*(1.-smoothstep(181.,219.,side))*smoothstep(-27.,63.,q.z);
  base=mix(base,warm,.56*jaw);
  // Soften the shadow of the lower jaw into the neck. Small horizontal
  // folds follow the cervical rings in bind space as the player nods.
  float throat=1.-smoothstep(-85.,-25.,q.y);
  float crease=q.y+.22*(q.z-68.)+.0012*side*side;
  float falloff=1.-.23*exp(-pow(abs(crease+67.)/48.,2.));
  float tendon=exp(-pow(abs(side-109.+.36*crease)/19.,2.));
  float folds=sin(.34*crease+.04*q.x)*.016+.012*cos(.49*crease);
  float bounce=.96+.10*throat+.07*tendon+.065*n.z+folds;
  vec3 neckTone=vec3(.674,.431,.338)*bounce*falloff*(.90+.18*dot(n,vec3(-.64,.46,.54)));
  base=mix(base,neckTone,.71*max(nape,throat*(1.-smoothstep(124.,183.,q.z))));
  base+=(.034*grain)*max(jaw,nape);
  if(pinnaReady && side>185. && q.y>36. && q.y<270. && q.z<74.) {
    float arc=40.+.48*(side-214.)-.88*q.z;
    vec2 st=vec2(arc,250.-q.y)/vec2(150.,200.);
    float f=smoothstep(194.,211.,side)*mix(1.,smoothstep(216.,231.,side),smoothstep(71.,123.,arc));
    f*=smoothstep(0.,.09,min(min(st.x,1.-st.x),min(st.y,1.-st.y)));
    vec4 map=texture2D(pinnaAtlas,vec2(st.x,.5*(st.y+float(q.x<9.))));
    vec3 observed=map.r*vec3(1.2,.895,.766)+vec3(.015,-.018,-.023);
    observed+=vec3(.268,-.138,-.172)*(map.g-.502);
    observed*=1.+clamp(.56*(map.b-.502),-.19,.19);
    base=mix(base,observed*(light+.05),map.a*f*.87);
  }
  return base;
}
vec2 toPhoto(vec2 p) {
  // Local inverse-distance registration. Loose points on the side inherit
  // the nearest well observed displacement, including under foreshortening.
  vec3 sum = vec3(0.);
  for (int i=0;i<9;i++) {
    vec2 d=p-registration[i].xy;
    float r=1./(1.+dot(d,d)*kernel);
    sum+=vec3(registration[i].zw,1.)*r*r;
  }
  return p+sum.xy/sum.z;
}
vec3 projectSplats(vec3 base, vec3 local, vec3 normalV, float surface) {
  if (vivoWeight<.001) return base;
  float seenBase=visibleSurface(depthBase,0.,captureGain.x);
  float seenSide=visibleSurface(depthSide,1.,captureGain.y);
  if(inspectDepth){
    float dim=dot(base,vec3(.21,.72,.07))*.45;
    return vec3(dim)+vec3(1.-seenBase,.0,1.-seenSide);
  }
  vec2 p=(gl_FragCoord.xy-viewToHead.xy)*viewToHead.zw;
  // Both exposures meet at the same moving lip edges. Geometry follows
  // the whole arc of the turn. The high contrast enamel changes faster.
  float exposure=profileMap.z;
  vec2 shift=vec2(0.);
  vec2 lining=vec2(0.);
  if(exposure>.001) {
    vec2 top=lipMap[0].xy+exposure*lipMap[0].zw;
    vec2 bottom=lipMap[1].xy+exposure*lipMap[1].zw;
    vec2 corner=lipMap[2].xy+exposure*lipMap[2].zw;
    vec2 middle=(top+bottom)*.5;
    vec2 lateral=corner-middle;
    float across=clamp(dot(p-middle,lateral)/max(5000.,dot(lateral,lateral)),0.,1.);
    vec2 gap=bottom-top;
    float height=clamp(.5+dot(p-middle-across*lateral,gap)/max(1600.,dot(gap,gap)),0.,1.);
    vec2 edges=mix(lipMap[0].zw,lipMap[1].zw,height);
    vec2 oral=(p-middle-.27*lateral)/vec2(223.,122.+.46*length(gap));
    float mouth=1.-smoothstep(.68,1.86,dot(oral,oral));
    shift=mix(edges+bite,lipMap[2].zw,across)*mouth;
    // At the visible corner the dental arch recedes behind the cheek.
    // Register the tooth row within the opening, separately from the lip
    // rim. The two open-vowel takes have different amounts of tongue.
    float farSide=dot(p-middle,orbitAxis.xy);
    float row=height*(1.-across)+.5*across;
    float cavity=mix(dental.x,dental.y,row);
    vec2 down=vec2(-orbitAxis.y,orbitAxis.x)*profileMap.w;
    float inside=1.-smoothstep(0.,.85,across);
    float depth=smoothstep(0.,20.,dental.x);
    float retreat=depth*inside*(profileMap.w>0.?29.:22.)*(1.-.64*smoothstep(.6,1.,row));
    // Ease the remaining offset out over the full beard, keeping the
    // texture monotonic below the lip even in the widest open vowel.
    float chin=smoothstep(0.,95.,dot(p-middle,down));
    vec2 jaw=oral*vec2(.88,.65);
    float lower=1.-smoothstep(.40,1.80,dot(jaw,jaw));
    lining=down*cavity*mix(mouth,lower,chin)-orbitAxis.xy*retreat*mouth;
    float enamel=1.-smoothstep(9.,64.,farSide);
    exposure=mix(exposure,smoothstep(.25,.75,exposure),mouth*enamel);
  }
  vec2 xy=toPhoto(p-profileMap.z*shift);
  // On the hidden side the bridge comes in front of the eye. Fit the
  // projected socket along the rolled eye line, without sliding the
  // whole image or stretching the far iris onto the temple.
  if(orbitAxis.w>.001){
    vec4 e=orbitAxis.x>0.?registration[2]:registration[1];
    vec2 axis=orbitAxis.xy;
    vec2 d=p-e.xy;
    float height=dot(d,vec2(-axis.y,axis.x));
    float reach=dot(e.xy-registration[0].xy,axis);
    float x=dot(d,axis);
    float gate=smoothstep(.06,.82,(reach+x)/max(16.,reach));
    gate*=1.-smoothstep(38.,104.,abs(height));
    float extra=(orbitAxis.z-1.)*min(x,25.);
    xy=mix(xy,p+e.zw+axis*extra,gate*orbitAxis.w);
  }
  vec2 margin=min(xy,vec2(${W}.,${H}.)-xy);
  float coverage=smoothstep(6.,92.,min(margin.x,margin.y));
  float detail=1.;
  if(surface>.5){
    base=peripheralSkin(base,local,normalV);
    // Keep the 3D temples, ears, throat and hairline on grazing angles.
    // The source ends at the beard, so feather under the chin in rest space.
    float side=abs(local.x-9.);
    float depth=smoothstep(70.,174.,local.z);
    float extent=1.-smoothstep(165.,221.,side);
    float brow=1.-smoothstep(374.-.0014*side*side,439.-.0019*side*side,local.y);
    float jaw=smoothstep(-100.,-42.,local.y+.002*side*side);
    jaw*=mix(1.,smoothstep(-87.,54.,local.y-.001*side*side),profileMap.z*smoothstep(87.,171.,side));
    float oral=(1.-smoothstep(86.,122.,side))*(1.-smoothstep(46.,74.,abs(local.y-47.)))*smoothstep(62.,106.,local.z);
    coverage*=max(oral,depth*extent*brow*jaw);
    detail=smoothstep(138.,184.,local.y)*(1.-smoothstep(202.,235.,local.y));
    detail=max(detail,smoothstep(265.,306.,local.y));
    detail=max(detail,smoothstep(114.,158.,side));
  } else detail=0.;
  if(coverage<.001&&profileMap.z<.001)return base;
  // Follow fixation only inside the eye opening. Do not move eyelid texture.
  vec2 eye=xy.x<.5*(pupils.x+pupils.z)?pupils.xy:pupils.zw;
  float openEye=xy.x<.5*(pupils.x+pupils.z)?eyeMotion.z:eyeMotion.w;
  vec2 look=(xy-eye)/vec2(58.,22.);
  xy-=eyeMotion.xy*openEye*(1.-smoothstep(.14,1.4,dot(look,look)));
  vec3 rgb=texture2D(appearance,vec2(xy.x/${W}.,1.-xy.y/${H}.)).rgb;
  // Suppress the neutral grey studio surround where a profile exits the
  // photographed field. Preserve grey within the goatee and the eyes.
  float row=clamp(xy.y/40.,0.,35.999);
  vec2 rim=mix(bounds[int(row)],bounds[int(row)+1],fract(row));
  float dist=min(xy.x-rim.x,rim.y-xy.x);
  float spill=(1.-smoothstep(.04,.15,rgb.r-rgb.b))*(1.-smoothstep(26.,85.,dist));
  coverage*=smoothstep(3.,35.,dist)*(1.-spill);
  // Exclude the photographed fringe from the far temple. The separate
  // strands define the hairline here, including during a nod.
  float turn=registration[0].x+registration[0].z-624.;
  float above=(turn<0.?pupils.y:pupils.w)-xy.y;
  float farDist=turn<0.?xy.x-rim.x:rim.y-xy.x;
  float band=72.+.22*clamp(above-150.,0.,160.)+25.*(1.-smoothstep(206.,310.,abs(turn)));
  float temple=smoothstep(105.,205.,abs(turn))*smoothstep(119.,148.,above)*(1.-smoothstep(band,band+27.,farDist));
  float skin=smoothstep(.40,.72,rgb.r)*smoothstep(.09,.27,rgb.r-rgb.b);
  coverage*=1.-temple*(1.-skin);
  float light=dot(normalV,vec3(-.64,.55,.54));
  float fill=dot(normalV,vec3(.84,.16,.52));
  vec3 tone=vec3(.912,.893,.88)+.105*light*vec3(1.,.79,.55)+.056*fill*vec3(.46,.79,1.);
  rgb*=mix(vec3(.948,.927,.915),tone,detail);
  vec3 result=mix(base,rgb,coverage*vivoWeight*seenBase*(1.-.10*detail));
  if(profileMap.z<.001)return speak(result,p,seenSide);
  // The additional field is already in projected GNM coordinates. It
  // covers the visible cheek and the front of the face, never the ear,
  // the opposite eyelid, the neck, or the edge of the hair.
  vec2 off=p+profileMap.xy+(1.-profileMap.z)*shift+lining;
  // Keep both pupils and the articulated lid margins on the same gaze
  // track. Pick up the oblique crow's feet outside the opening.
  vec2 eyeDelta=off-nearEye;
  vec2 orbit=vec2(dot(eyeDelta,orbitAxis.xy),dot(eyeDelta,vec2(-orbitAxis.y,orbitAxis.x)))/vec2(93.,46.);
  vec2 uv=off/vec2(${W}.,${H}.);
  vec4 observation=texture2D(oblique,vec2(uv.x,1.-uv.y));
  float weight=exposure*observation.a*seenSide*smoothstep(.73,2.04,dot(orbit,orbit));
  if(surface>.5) {
    float side=(local.x-9.)*profileMap.w;
    float near=1.-smoothstep(22.,80.,side);
    near=mix(near,1.,1.-smoothstep(47.,94.,abs(local.y-43.)));
    float height=local.y+.0015*side*side;
    // Follow the angle of the mandible. A horizontal falloff reveals
    // the edge of the source crop in the neck, especially on turns.
    float lateral=smoothstep(62.,162.,abs(side));
    float cervical=smoothstep(-112.+91.*lateral,-28.+124.*lateral,local.y);
    float tissue=cervical*(1.-smoothstep(355.,419.,height));
    float jaw=smoothstep(19.,120.,local.z)*(1.-smoothstep(168.,221.,abs(side)));
    float brow=1.-.65*smoothstep(251.,376.,local.y)*(1.-smoothstep(46.,133.,abs(side)));
    weight*=near*tissue*jaw*brow;
  }
  observation.rgb*=mix(vec3(.948,.927,.915),tone,detail);
  return speak(mix(result,observation.rgb,weight*vivoWeight),p,seenSide);
}
`

function materialLayer(material, uniforms, skin, oral = false) {
  const compile = material.onBeforeCompile,
    cache = material.customProgramCacheKey()
  material.customProgramCacheKey = () => cache + '-gnm-splats-' + Number(skin)
  material.onBeforeCompile = function (shader, renderer) {
    compile.call(this, shader, renderer)
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader =
      captureVertex +
      (skin ? sweepVertex + napeVertex : '') +
      shader.vertexShader.replace(
        /void main\s*\(\s*\)\s*\{/,
        (head) => head + capturePosition + (skin ? sweepPosition : ''),
      )
    const name = 'varying vec3 headRest;\n'
    if (skin) {
      shader.vertexShader =
        name +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\nheadRest = gnmRest; twoProfiles = nucaUv; underJaw = throatUv;',
        )
    }
    const inputs = skin ? 'headRest,normalize(normal),1.' : 'vec3(9.),vec3(0.,0.,1.),0.'
    // The captured frames do not include a protruding tongue. Retain that
    // articulated part of GNM when it passes the incisors.
    const sample = 'projectSplats(gl_FragColor.rgb,' + inputs + ')'
    const composite = oral
      ? 'mix(' + sample + ',gl_FragColor.rgb,wetTongue*smoothstep(234.,271.,exposureDepth)*tongueOut)'
      : sample
    shader.fragmentShader =
      (skin ? name + sweepFragment + napeFragment : '') +
      project +
      shader.fragmentShader.replace(
        '#include <colorspace_fragment>',
        '#include <colorspace_fragment>\ngl_FragColor.rgb=' +
          composite +
          ';' +
          (skin
            ? `
        if(!inspectDepth && vivoWeight>.001 && sweepParam.x>.001){
          vec2 point=(gl_FragCoord.xy-viewToHead.xy)*viewToHead.zw;
          float facing=smoothstep(.08,.4,normalize(normal).z);
          gl_FragColor.rgb=sweepPaint(gl_FragColor.rgb,headRest,point,facing*visibleSurface(depthSweep,2.,1.));
        }
        if(!inspectDepth && vivoWeight>.001)
          gl_FragColor.rgb=napeSkin(gl_FragColor.rgb,headRest,normalize(normal));`
            : ''),
      )
  }
  material.needsUpdate = true
}

function boundaries(outline, limits) {
  for (let side = 0; side < 2; side++) {
    let i = side
    for (let j = 0; j < limits.length; j++) {
      const y = j * 40
      while (i + 4 < outline.length && outline[i + 2][1] < y) i += 2
      const a = outline[i],
        b = outline[i + 2]
      limits[j].setComponent(
        side,
        MathUtils.lerp(a[0], b[0], MathUtils.clamp((y - a[1]) / Math.max(1, b[1] - a[1]), 0, 1)),
      )
    }
  }
}

export async function preparePortrait({ renderer, progress, happy = false }) {
  const depthMode = new URLSearchParams(location.search).get('profundidad')
  const [field, fitHair, pinna, hairFit, video, sweepAsset, napeAsset, direct] = await Promise.all([
    createLiveGPU(null, progress, renderer, {
      directory: import.meta.env.BASE_URL + 'art/beto-extremos/',
      bind: bindProfile,
    }),
    loadHair('macro'),
    fetch(import.meta.env.BASE_URL + 'art/beto-orejas.bin')
      .then((r) => r.arrayBuffer())
      .then(earMap)
      .catch(() => null),
    null,
    depthMode === '0'
      ? null
      : loadPhonation().catch((error) => {
          console.warn('Se conservan las tomas originales de la boca.', error)
          return null
        }),
    loadSweep(renderer, new URLSearchParams(location.search), happy).catch((error) => {
      console.warn('Se conserva el registro de perfiles previo al barrido.', error)
      return null
    }),
    new URLSearchParams(location.search).get('nuca') === '0'
      ? null
      : loadNape().catch((error) => {
          console.warn('Se conserva la textura original de las orejas y del cuello.', error)
          return null
        }),
    happy
      ? import('./beto-happywan.js')
          .then((m) => m.loadHappy(renderer))
          .catch((error) => {
            console.warn('No se pudo cargar la silueta de HappyWan. Se conserva GNM.', error)
            return null
          })
      : null,
  ])
  return (root, shell, throat) => {
    const [face, l, r] = root.children
    // Back the gaps around the teeth with a curved lining inside the jaw.
    // Its forward surface stays behind the lips as they part. It writes real
    // depth and is fed by the same splat field as the incisors and gums.
    const lining = new Mesh(new SphereGeometry(1, 32, 16), new MeshBasicMaterial({ color: 0x381619 }))
    lining.name = 'Beto · interior de las mejillas'
    root.add(lining)
    const aperture = createAperture(face.geometry)
    root.add(aperture.mesh)
    const voice = bindPhonation(video, face.geometry.attributes.position)
    const sweep = bindSweep(sweepAsset, face.geometry.attributes.position, renderer.domElement)
    const take = sweepAsset?.movie && direct?.(sweepAsset, field, renderer.domElement, face.geometry)
    const nape = bindNape(napeAsset, face.geometry, renderer.domElement)
    const visibility = createVisibility([face, l, r, lining, aperture.mesh], depthMode, !!sweepAsset)
    renderer.domElement.dataset.phonation = String(video?.meta.frames.length ?? 0)
    const neck = bindNeck(throat, face, nape.enabled)
    const paintHair = fitHair(shell, face)
    const guides = createStrandGroom(shell)
    const strands = hairFit && createStrandGroom(shell, hairFit)
    let trained = Boolean(strands)
    guides.setUndercoat(trained)
    renderer.domElement.dataset.hair = hairFit ? 'spaghetti' : 'guias'
    const bounds = Array.from({ length: 37 }, () => new Vector2())
    const registration = anchors.map(() => new Vector4())
    const view = new Vector4(),
      eyeMotion = new Vector4(),
      pupils = new Vector4()
    const uniforms = {
      ...visibility.uniforms,
      ...voice.uniforms,
      ...sweep.uniforms,
      ...nape.uniforms,
      registration: { value: registration },
      viewToHead: { value: view },
      appearance: { value: field.texture },
      oblique: { value: field.profile?.texture ?? null },
      profileMap: { value: new Vector4(0, 0, 0, 0) },
      kernel: { value: 0.00045 },
      orbitAxis: { value: new Vector4() },
      nearEye: { value: new Vector2() },
      bite: { value: new Vector2() },
      dental: { value: new Vector2() },
      lipMap: { value: [new Vector4(), new Vector4(), new Vector4()] },
      vivoWeight: { value: 1 },
      tongueOut: { value: 0 },
      eyeMotion: { value: eyeMotion },
      pupils: { value: pupils },
      bounds: { value: bounds },
      pinnaAtlas: { value: pinna },
      pinnaReady: { value: !!pinna },
    }
    materialLayer(face.material[0], uniforms, true)
    materialLayer(face.material[1], uniforms, false, true)
    for (const part of [l, r, lining, aperture.mesh]) materialLayer(part.material, uniforms, false)
    let active = false,
      pose,
      previous = ''
    function setHairFit(enabled) {
      trained = enabled
      guides.setUndercoat(trained)
      strands.setEnabled(active && trained)
      renderer.domElement.dataset.hair = enabled ? 'spaghetti' : 'guias'
    }
    function setEnabled(value) {
      active = !!value
      previous = lastProjection = ''
      if (!active) sweep.pause()
      lining.visible = active
      if (!active) aperture.mesh.visible = false
      paintHair(active ? 'macro' : false)
      neck.setEnabled(active)
      guides.setEnabled(active)
      strands?.setEnabled(active && trained)
      uniforms.vivoWeight.value = Number(active)
      for (const accessory of face.children) accessory.visible = !active
      return active ? 'vivo' : false
    }
    function update(p, yaw, pitch, dt) {
      if (!active) return
      guides.update(yaw, pitch, dt)
      strands?.update(yaw, pitch, dt)
      pose = liveTarget(p)
      uniforms.tongueOut.value = MathUtils.smoothstep(p.tongueOut ?? 0, 0.08, 0.54)
      eyeMotion.set((p.gazeX || 0) * 9, (p.gazeY || 0) * 6, 1 - pose.blinkL, 1 - pose.blinkR)
      // Motion in the room acts on the actual skeleton, never twice in the atlas.
      pose.x = pose.y = pose.approach = pose.roll = 0
    }
    const size = new Vector2(),
      m = new Matrix4(),
      matrix = new Matrix4()
    const pt = new Vector3(),
      v = new Vector3(),
      q = new Vector3()
    const position = face.geometry.attributes.position
    const shapeCheeks = bindCheeks(face.geometry)
    const profiles = [-1, 1].map((side) => ({
      points: profileAnchors(side),
      offset: profileOffset(side),
    }))
    const projected = new Float32Array(profiles[0].points.length * 2)
    const lip = new Vector2()
    let lastProjection = ''
    function drawProfile(yaw, rate) {
      const map = uniforms.profileMap.value
      map.z = field.profile ? profileExposure(yaw) : 0
      uniforms.kernel.value = registrationKernel(yaw)
      const farEye = registration[yaw > 0 ? 2 : 1],
        bridge = registration[0]
      const a = MathUtils.degToRad(-pose.roll)
      const ax = Math.sign(yaw) * Math.cos(a),
        ay = Math.sign(yaw) * Math.sin(a)
      const gap = (farEye.x - bridge.x) * ax + (farEye.y - bridge.y) * ay
      const apparent = gap + (farEye.z - bridge.z) * ax + (farEye.w - bridge.w) * ay
      uniforms.orbitAxis.value.set(
        ax,
        ay,
        MathUtils.clamp(apparent / Math.max(16, gap), 1, 2.4),
        profileGain(yaw),
      )
      if (map.z < 0.001) return
      const side = Math.sign(yaw)
      const { points, offset } = profiles[side > 0 ? 1 : 0]
      map.w = side
      map.x = offset[0] - registration[0].x
      map.y = offset[1] - registration[0].y
      for (const [i, [ids]] of points.entries()) {
        pt.set(0, 0, 0)
        for (const id of ids) pt.add(v.fromBufferAttribute(position, id))
        pt.multiplyScalar(1 / ids.length).applyMatrix4(matrix)
        projected[i * 2] = map.x + pt.x * view.x * rate
        projected[i * 2 + 1] = map.y - pt.y * view.y * rate
      }
      uniforms.nearEye.value.fromArray(projected, 2)
      const roll = MathUtils.degToRad(pose.roll)
      const grin =
        MathUtils.smoothstep(pose.smile, 0.5, 0.93) * (1 - MathUtils.smoothstep(pose.jaw, 0.69, 0.94))
      const height = (side > 0 ? 35 : 21) * grin
      uniforms.bite.value.set(Math.sin(roll) * height, Math.cos(roll) * height)
      // The lips hide the far corner in the most oblique takes. Map
      // that end of the exposure to the visible edge of the GNM mouth
      // so the previous dental row never leaks through behind it.
      const far = registration[side > 0 ? 8 : 7]
      const distal = MathUtils.clamp(side * (map.x + far.x - projected[12]), 0, 60)
      projected[12] +=
        side * distal * (0.15 + Math.max(0.48 * pose.smile, 0.66 * pose.jaw) * (1 - pose.round))
      const blink = side > 0 ? pose.blinkL : pose.blinkR
      const projection = [side, pose.smile, pose.jaw, pose.round, blink, ...projected].join(',')
      if (projection !== lastProjection) {
        const mix = profileMix(pose)
        const vowel = mix[4][1],
          round = mix[5][1]
        // Residual offsets at the incisor edges in native atlas pixels.
        // The open right take shows much more lower gum than the left.
        uniforms.dental.value.set(
          (side > 0 ? 31 : 20) * vowel,
          side > 0 ? 90 * vowel + 31 * round : 29 * vowel,
        )
        field.profile.draw(side, projected, mix, MathUtils.smoothstep(blink, 0.01, 0.46))
        lastProjection = projection
      }
      const lips = field.profile.lips
      for (const [i, id] of [13, 14, side > 0 ? 61 : 291].entries()) {
        const seed = registration[i < 2 ? 4 : side > 0 ? 7 : 8]
        locatePhoto(registration, uniforms.kernel.value, field.landmark(id), seed, lip)
        uniforms.lipMap.value[i].set(
          lip.x,
          lip.y,
          MathUtils.clamp(lips[2 * i] - map.x - lip.x, -54, 54),
          MathUtils.clamp(lips[2 * i + 1] - map.y - lip.y, -48, 48),
        )
      }
    }
    function render(renderer, camera) {
      if (take?.mesh.visible) return take.render(renderer, camera)
      if (!active || !pose) return
      camera.updateMatrixWorld()
      face.updateWorldMatrix(true, false)
      m.multiplyMatrices(camera.matrixWorldInverse, face.matrixWorld)
      matrix.multiplyMatrices(camera.projectionMatrix, m)
      const a = m.elements
      const scale = Math.hypot(a[0], a[1], a[2])
      const yaw = (Math.atan2(a[8], a[10]) * 180) / Math.PI
      const pitch = (Math.asin(MathUtils.clamp(-a[9] / scale, -1, 1)) * 180) / Math.PI
      const roll = Math.atan2(a[1], a[5])
      pose.yaw = MathUtils.clamp(yaw, -30, 30)
      pose.pitch = MathUtils.clamp(pitch, -16, 16)
      pose.roll = (roll * 180) / Math.PI
      const now = Object.values(pose)
        .map((x) => x.toFixed(3))
        .join(',')
      if (now !== previous) {
        field.draw(pose)
        boundaries(field.outline, bounds)
        previous = now
      }
      renderer.getDrawingBufferSize(size)
      const z = -q.fromBufferAttribute(position, 12319).applyMatrix4(m).z
      const rate = (1.94 * 2 * z) / (size.y * camera.projectionMatrix.elements[5] * scale)
      view.set(size.x * 0.5, size.y * 0.5, rate, -rate)
      for (const [i, [ids, photo]] of anchors.entries()) {
        pt.set(0, 0, 0)
        for (const id of ids) pt.add(v.fromBufferAttribute(position, id))
        pt.multiplyScalar(1 / ids.length).applyMatrix4(matrix)
        const x = pt.x * view.x * rate,
          y = -pt.y * view.y * rate
        let u = 0,
          w = 0
        for (const id of photo) {
          const measured = field.landmark(id)
          u += measured[0] / photo.length
          w += measured[1] / photo.length
        }
        if (i === 1 || i === 2) {
          pupils.setComponent((i - 1) * 2, u)
          pupils.setComponent((i - 1) * 2 + 1, w)
        }
        registration[i].set(x, y, u - x, w - y)
      }
      drawProfile(yaw, rate)
      voice.update(pose, yaw, matrix, view, rate, field)
      nape.update(yaw, pitch, pose.jaw)
      const sourceView = sweep.update(pose, yaw, pitch, matrix, view, rate)
      visibility.draw(
        renderer,
        yaw,
        pitch,
        Math.max(uniforms.profileMap.value.z, uniforms.voiceBlend.value.w),
        sourceView,
      )
    }
    function finishNeck() {
      if (!active) return
      const upper = position.getY(12282),
        lower = position.getY(12280)
      lining.position.set((position.getX(11283) + position.getX(5155)) * 0.5, (upper + lower) * 0.5, 184)
      lining.scale.set(93, 46 + Math.max(0, upper - lower) * 0.41, 44)
      neck.update()
      nape.fit?.()
      const current = face.matrixWorld.elements
      const yaw = (Math.atan2(current[8], current[10]) * 180) / Math.PI
      shapeCheeks(yaw, pose.smile)
      if (depthMode !== '0' && uniforms.tongueOut.value < 0.01) aperture.update()
      else aperture.mesh.visible = false
      return true
    }
    return { render, update, setEnabled, neck, finishNeck, take, setHairFit: strands ? setHairFit : null }
  }
}
