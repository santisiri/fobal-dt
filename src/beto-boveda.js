import { directInterior, integralExposure, oralCoordinates, integralFragment } from './beto-integral.js'
import * as THREE from 'three'
import { decodeVault, decodeIntegral } from './beto-boveda-pack.js'

// The arch and the soft lining both deform in the vertex shader. Evaluate
// those very shaders once per vertex into a position table, including the
// cusp wear and the lip seal. The depth test and every splat then consume
// the exact same posed vertices. Nothing is read back from the GPU.
function stageSurface(table, depth, surface, vertex, uniforms, offset, animated) {
  const geometry = new THREE.BufferGeometry()
  for (const [name, attr] of Object.entries(surface.attributes)) geometry.setAttribute(name, attr)
  const points = new THREE.Points(
    geometry,
    new THREE.ShaderMaterial({
      vertexColors: !!geometry.attributes.color,
      uniforms,
      depthTest: false,
      depthWrite: false,
      vertexShader: `
      varying vec3 livePoint;
      void storeSite(vec3 p) {
        int k=gl_VertexID+${offset};
        livePoint=p-vec3(14.,32.,166.);
        gl_PointSize=1.;
        gl_Position=vec4((vec2(k%256,k/256)+.5)/128.-1.,0.,1.);
      }
      ${vertex}
    `,
      fragmentShader: 'varying vec3 livePoint; void main(){gl_FragColor=vec4(livePoint,1.);}',
    }),
  )
  points.frustumCulled = false
  table.add(points)
  const proxy = new THREE.Mesh(
    surface,
    new THREE.ShaderMaterial({
      uniforms: { animated },
      colorWrite: false,
      vertexShader: `
      uniform sampler2D animated;
      void main(){
        int k=gl_VertexID+${offset};
        vec3 p=texelFetch(animated,ivec2(k%256,k/256),0).xyz+vec3(14.,32.,166.);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
      }
    `,
      fragmentShader: 'void main(){gl_FragColor=vec4(0.);}',
    }),
  )
  proxy.frustumCulled = false
  proxy.matrixAutoUpdate = false
  depth.add(proxy)
}

// The photo's separated wet response belongs to a site, but the lamp is
// stationary in the room. Re-evaluate the return as each cusp turns.
const oralExposure = /* glsl */ `
  attribute vec4 response;
  uniform float footprint;
  vec3 interior(vec3 p,vec3 n,vec2 local,vec3 site){
    vec3 v=normalize(-p);
    vec3 r=reflect(-v,n);
    vec2 spot=(r.xy-vec2(-.29,.34))*vec2(2.65,1.91);
    vec2 fill=(r.xy-vec2(.41,-.24))*vec2(2.24,3.62);
    float shine=exp(-dot(spot,spot))+.54*exp(-dot(fill,fill));
    float film=response.y*(.10+1.17*shine)*(.6+.4*max(0.,dot(n,v)));
    // The shorter eigenvector points *down* the local image gradient.
    // Perspective filtering attenuates this term when a site is subpixel.
    vec3 pigmentAtSite=pow(pigment.rgb,vec3(2.2))*(1.-.225*local.y*response.z);
    return pigmentAtSite+film*vec3(.98,.92,.92)*mix(.83,1.24,response.x);
  }
`

export function oralCloud(
  face,
  arch,
  shell,
  bytes,
  lips,
  projection,
  dentalVertex,
  shellVertex,
  integralBytes,
) {
  const data = decodeVault(bytes, arch, shell)
  if (!data) return null
  const integral = decodeIntegral(integralBytes, arch, shell)
  const joint = { value: false }
  const options = {
    type: THREE.HalfFloatType,
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
  }
  const table = new THREE.WebGLRenderTarget(256, 256, { ...options, depthBuffer: false })
  const field = new THREE.WebGLRenderTarget(1, 1, options)
  field.texture.name = 'Beto · Gaussianas de esmalte y paladar'
  const animated = { value: table.texture }
  const points = new THREE.Scene(),
    depth = new THREE.Scene()
  const inputs = {
    lipWindow: { value: lips },
    oralDetail: { value: true },
    oralFine: { value: true },
    oralMacro: { value: true },
    cloudActive: { value: true },
    oralIntegral: joint,
  }
  stageSurface(points, depth, arch, dentalVertex, inputs, 0, animated)
  stageSurface(points, depth, shell, shellVertex, inputs, arch.attributes.position.count, animated)
  const footprint = { value: 1 },
    extent = { value: new THREE.Vector2() }
  function makeCloud(records) {
    const geom = projection.buildGeometry(records)
    if (records.orbit)
      geom.setAttribute('orbit', new THREE.InstancedBufferAttribute(records.orbit, 2, true))
    if (records.orbit) geom.setAttribute('oralSite', oralCoordinates(records, arch, shell))
    const splats = new THREE.Mesh(
      geom,
      new THREE.ShaderMaterial({
        defines: { ORAL_CLOUD: 1 },
        vertexShader: projection.vertex(records.orbit ? integralExposure : oralExposure),
        fragmentShader: records.orbit ? integralFragment : projection.fragment,
        uniforms: { animated, footprint, extent, lipWindow: inputs.lipWindow, scaleDensity: { value: 1 } },
        transparent: true,
        depthTest: true,
        depthWrite: false,
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneFactor,
      }),
    )
    splats.frustumCulled = false
    splats.matrixAutoUpdate = false
    splats.name = records.orbit ? 'Beto · Ajuste conjunto de la boca' : field.texture.name
    depth.add(splats)
    return splats
  }
  const baseline = makeCloud(data)
  const fitted = integral && makeCloud(integral)
  if (fitted) fitted.visible = false
  const crop = new THREE.Vector4()
  const display = integral && directInterior(face, field, crop, footprint)
  const pt = new THREE.Vector3()
  const projectionView = new THREE.Matrix4()
  const { position } = face.geometry.attributes
  const lipsMask = face.geometry.userData.lipSide
  const border = []
  for (let i = 0; i < lipsMask?.length; i++) if (lipsMask[i]) border.push(i)
  if (!border.length) return null
  const active = { value: false }
  let selected = false
  return {
    hasIntegral: Boolean(fitted),
    uniforms: {
      oralCloud: { value: field.texture },
      cloudCrop: { value: crop },
      cloudActive: active,
      oralIntegral: joint,
      cloudScale: footprint,
    },
    select(enabled, full = false) {
      selected = enabled
      joint.value = Boolean(enabled && full && fitted)
      baseline.visible = !joint.value
      if (fitted) fitted.visible = joint.value
      if (display) display.visible = false
      active.value = false
    },
    inspect(enabled) {
      footprint.value = enabled ? 0.24 : 1
    },
    render(renderer, camera, view) {
      const gap = Math.max(lips[5] - lips[6], lips[1] - lips[2], lips[9] - lips[10])
      active.value = selected && gap > 1
      if (display) display.visible = false
      if (!active.value) return
      // Bound the scissor by the *posed* vermilion. Three landmarks
      // alone miss the far corner in a wide laugh with the head tilted.
      projectionView
        .multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
        .multiply(face.matrixWorld)
      let x0 = view.x,
        y0 = view.y,
        x1 = 0,
        y1 = 0
      for (const i of border) {
        pt.fromBufferAttribute(position, i).applyMatrix4(projectionView)
        const px = (pt.x + 1) * view.x * 0.5,
          py = (pt.y + 1) * view.y * 0.5
        x0 = Math.min(x0, px)
        y0 = Math.min(y0, py)
        x1 = Math.max(x1, px)
        y1 = Math.max(y1, py)
      }
      x0 = Math.max(0, Math.floor(x0) - 24)
      y0 = Math.max(0, Math.floor(y0) - 24)
      x1 = Math.min(view.x, Math.ceil(x1) + 24)
      y1 = Math.min(view.y, Math.ceil(y1) + 24)
      if (x0 >= x1 || y0 >= y1) {
        active.value = false
        return
      }
      field.setSize(view.x, view.y)
      field.scissorTest = true
      field.scissor.set(x0, y0, x1 - x0, y1 - y0)
      crop.set(x0, y0, x1, y1)
      extent.value.copy(view)
      if (display) display.visible = joint.value
      for (const object of depth.children) object.matrix.copy(face.matrixWorld)
      renderer.setRenderTarget(table)
      renderer.render(points, camera)
      renderer.setRenderTarget(field)
      renderer.render(depth, camera)
    },
  }
}

// Shared normalized reconstruction. Uncovered pixels fall back to Fino.
// In inspection mode leave the gaps dark to make the footprint visible.
export const oralResolve = /* glsl */ `
  uniform sampler2D oralCloud;
  uniform vec4 cloudCrop;
  uniform bool cloudActive;
  uniform bool oralIntegral;
  uniform float cloudScale;
  vec4 fieldAtPixel(){
    vec2 uv=gl_FragCoord.xy;
    if(any(lessThan(uv,cloudCrop.xy))||any(greaterThan(uv,cloudCrop.zw)))return vec4(0.);
    vec4 mass=texelFetch(oralCloud,ivec2(uv),0);
    float coverage=smoothstep(.035,.72,mass.a);
    return vec4(mass.rgb/max(.0001,mass.a),coverage);
  }
  vec3 compositeOral(vec3 base,vec3 lit,float confidence,float weight){
    if(cloudScale<.5) return mix(base,mix(vec3(.001),lit*2.7,confidence),weight);
    return mix(base,lit,weight*confidence);
  }
  vec3 palateLight(vec3 photo,vec3 site,vec3 N,vec3 V,float opened){
    float ax=abs(site.x-14.);
    float side=smoothstep(51.,105.,ax);
    float front=smoothstep(110.,218.,site.z);
    float direct=max(0.,dot(N,normalize(vec3(-.32,.31,.85))));
    float rim=1.-max(0.,dot(N,V));
    float throat=exp(-pow(abs(site.x-14.)*.032,2.))*(1.-smoothstep(103.,135.,site.z));
    float shade=.066+.119*front+.044*direct+.013*rim;
    shade*=1.-.32*side-.47*throat;
    vec3 r=reflect(-V,N);
    float wet=exp(-18.*dot(r.xy-vec2(-.22,.29),r.xy-vec2(-.22,.29)));
    vec3 tissue=photo*vec3(1.04,.82,.76)*shade;
    tissue+=vec3(.004,.0009,.0011)+wet*vec3(.009,.004,.003)*(.22+front);
    return tissue*(.18+.82*opened);
  }
`

// Slope from the lingual tubercles toward the buccal cusps, including
// the short second groove of the broad molars. In both the position
// table and the final pass. Keep the cervical seam attached to the gums.
export const posteriorShape = /* glsl */ `
  if(oralIntegral && cloudActive){
    float pressure=smoothstep(37.,76.,lipWindow[1].y-lipWindow[1].z);
    float front=smoothstep(142.,225.,bite.z);
    if(tissue.y>.5){
      float relax=1.-smoothstep(225.,256.,transformed.z);
      float centre=exp(-.0051*(bite.x-14.)*(bite.x-14.));
      float roll=smoothstep(177.,234.,bite.z);
      float crown=smoothstep(21.,46.,bite.y);
      float contact=roll*(12.4-4.3*crown)+2.1*centre*crown;
      float back=exp(-.00112*(bite.z-182.)*(bite.z-182.));
      transformed.y-=pressure*relax*(front*(contact+2.7)+back*crown*(5.6+1.95*centre));
      transformed.x-=pressure*relax*front*.072*(bite.x-14.);
      transformed.z+=pressure*relax*roll*(3.9+1.8*crown);
    }else{
      // Reveal the cervical margin on the upper jaw and let the
      // mandibular incisors settle just behind the wet lower lip.
      transformed.y-=front*pressure*mix(4.9,6.7,tissue.z);
    }
  }
  if(cloudActive && tissue.y<.5 && abs(dental.w)>3.5){
    float u=dental.x, b=crownSurface.x;
    float m=smoothstep(4.9,6.,abs(dental.w));
    float age=sin(9.22*dental.w+4.1*tissue.z);
    float h=dental.y/max(7.,crownSurface.y);
    float base=smoothstep(.51,.94,dental.z)*(1.-smoothstep(.18,.64,h));
    float trough=u-.082*age+.076*sin(6.1*b+age);
    float slope=exp(-19.*trough*trough)*m;
    float peak=exp(-13.*pow(abs(abs(b)-.45),2.)-4.*pow(abs(abs(u)-.39*m),2.));
    float tip=.43*age+.16*sin(dental.w+10.*u)+.87*slope-.55*peak+.81*u*u;
    transformed.y+=base*mix(1.,-.83,tissue.z)*tip;
    transformed.xz+=normal.xz*base*(.5*peak-.56*slope-.62*u*u);
    // The lingual surface should bulge below the neck. Aim the cusp
    // toward the palate and gently tuck in the root above the equator.
    float lingual=(1.-tissue.z)*(1.-smoothstep(-.75,-.17,b))*smoothstep(.25,.89,dental.z);
    float bulge=exp(-23.*(h-.28)*(h-.28))*(1.-.48*u*u);
    transformed.xz+=arch*lingual*(1.55*smoothstep(.33,.71,h)-2.42*bulge);
  }
`

export const oralTeeth = /* glsl */ `
  if(cloudActive && tissue.y<.5){
    float posterior=smoothstep(3.06,3.95,abs(dental.w));
    float enamel=smoothstep(.22,.78,dental.z);
    float roof=(1.-below)*(1.-enamel)*(1.-smoothstep(211.,230.,bite.z))*
        (1.-smoothstep(73.,89.,abs(bite.x-14.)))*smoothstep(99.,117.,bite.z);
    float openMouth=smoothstep(5.,63.,mid.y-mid.z);
    vec4 sampleG=fieldAtPixel();
    if(roof>0.){
      float bleed=smoothstep(.28,.65,sampleG.g/max(.03,sampleG.r));
      vec3 reflectedGum=mix(sampleG.rgb,vec3(.24,.054,.046),bleed);
      vec3 wall=palateLight(reflectedGum,bite,normal,v,openMouth);
      wall*=1.-.22*smoothstep(.025,.6,dental.z);
      outgoingLight=compositeOral(outgoingLight,wall,sampleG.a,roof);
    }
    if(posterior>0.){
      float u=dental.x,cheek=enamelSurface.x;
      float h=dental.y/max(7.,enamelSurface.y);
      float seed=sin(9.22*dental.w+4.1*below);
      float occlusion=smoothstep(.57,.99,abs(u));
      float occlusal=1.-smoothstep(.075,.43,h);
      float fiss=fissure(vec2(u,cheek),seed)*occlusal;
      float towardTongue=1.-smoothstep(-.91,.35,cheek);
      float reach=exp(-.0195*max(0.,217.-bite.z));
      float angle=max(0.,dot(normal,normalize(vec3(-.28,.33,.92))));
      float facing=max(0.,dot(normal,v));
      float down=max(-normal.y,0.);
      float wetLip=mix(lip.y-oralPoint.y,oralPoint.y-lip.z,below);
      float transmission=.65+.35*smoothstep(-5.,18.+.21*d,wetLip);
      float exposed=mix(smoothstep(3.,33.,gap),openMouth,.74);
      float interior=(.037+.41*reach)*(.12+.88*exposed)*transmission;
      interior*=1.-.76*below*(1.-smoothstep(141.,205.,bite.z));
      float lift=.59+.23*angle+.19*facing+.13*occlusal*down;
      float shade=lift*(1.-.58*occlusion)*(1.-.43*smoothstep(.4,.98,h));
      shade*=1.-.22*towardTongue*(1.-occlusal);
      vec3 body=sampleG.rgb*vec3(1.22,1.17,1.09);
      body*=mix(vec3(1.),vec3(.45,.28,.21),fiss);
      float contact=oralBell((dental.z-.68)*5.);
      float lateral=smoothstep(.18,.86,cheek);
      float flank=oralNoise(vec3(u*7.8,h*1.9,bite.z*.13))-.5;
      float fold=oralBell((u-.13*seed+.081*sin(h*8.1))*9.8);
      float band=oralBell((h-.31-.19*abs(u)) * 6.);
      shade*=1.-.30*fold*band-.36*contact;
      shade*=1.-.27*(1.-facing)*(1.-lateral);
      body*=1.+clarity*(.15*(grain-.5)+.12*flank+.033*sin(28.*u+3.*seed));
      // Two distinct returns: a broad warm bounce from the moving tongue
      // and a narrow reflection broken by the grooves between cusps.
      vec2 r=reflected.xy+.034*vec2(seed,grain-.5);
      float streak=oralBell((r.x+.24)*5.3)*oralBell((r.y-.34)*12.);
      float rim=oralBell((r.x-.31)*7.2)*oralBell((r.y+.44)*9.2);
      float sparkle=oralBell((r.x+.28-.079*flank)*18.)*oralBell((r.y-.19)*5.);
      float high=oralBell((h-.29+.21*u*u-.19*seed)*57.)*oralBell((u+.26)*6.);
      float film=(.41*streak+.48*rim+.61*sparkle+.54*high*smoothstep(.42,.76,grain))*(1.-.91*fiss);
      body+=vec3(1.,.93,.89)*film+vec3(.094,.042,.022)*(.38+down);
      body*=1.+.31*lateral;
      body*=mix(vec3(.93,.68,.52),vec3(1.),smoothstep(.52,.94,dental.z));
      // Lingual surfaces catch a narrow return from the lower lip.
      float gloss=oralBell((r.y+.23-.17*seed+.08*flank)*10.)*oralBell((r.x+.12)*3.8);
      float spot=oralBell((r.y-.58+.038*flank)*4.3)*oralBell((r.x-.41)*21.);
      body+=vec3(1.,.95,.86)*(.47*gloss+.72*spot)*(1.-occlusion)*(1.-.9*fiss);
      body+=vec3(1.,.95,.84)*.35*smoothstep(.83,.99,grain)*clarity;
      vec3 lit=body*interior*shade+vec3(.005,.0015,.0011);
      lit=mix(lit,outgoingLight,.54*lateral);
      // Under the tongue and behind the last tooth there is little sky
      // light. Feather into the darkness where the cheek closes the arch.
      lit*=1.-.66*(1.-smoothstep(117.,150.,bite.z));
      lit*=1.-.52*below*(1.-smoothstep(141.,196.,bite.z));
      outgoingLight=compositeOral(outgoingLight,lit,sampleG.a,posterior*enamel);
      // Let the gingival papilla rise between neighbouring crowns. The
      // old enamel mask alone leaves a triangular projection on the palate.
      float lingual=(1.-below)*(1.-smoothstep(-.71,-.36,cheek));
      float neck=h+.22*u*u+.038*seed+.018*sin(6.*u+seed);
      float rear=smoothstep(5.,6.,abs(dental.w));
      float line=smoothstep(.47,.665,neck+.09*rear);
      float fade=lingual*posterior*line*smoothstep(.035,.29,dental.z);
      vec3 pink=vec3(.308,.073,.062)*(.77+.53*sampleG.r);
      vec3 gingiva=palateLight(pink,bite,normal,v,openMouth);
      float meniscus=oralBell((neck+.09*rear-.57)*25.);
      gingiva*=.92+.18*flank+.26*(grain-.5);
      gingiva+=vec3(.052,.019,.012)*meniscus*(.26+.74*streak);
      if(cloudScale>.5) outgoingLight=mix(outgoingLight,gingiva,fade);
    }
  }
`

export const oralRoof = /* glsl */ `
  if(cloudActive){
    vec4 sampleG=fieldAtPixel();
    vec3 site=vault+vec3(14.,32.,0.);
    float cover=smoothstep(-9.,6.,vault.y)*(1.-smoothstep(169.,207.,z))*
           (1.-smoothstep(82.,104.,abs(vault.x)));
    vec3 inward=normalize(smoothLining);
    vec3 tissue=palateLight(sampleG.rgb,site,inward,v,aperture);
    float arc=bell((abs(vault.x)+.47*vault.y-46.)*.096);
    float teardrop=bell((vault.x+.08*vault.y)*.125)*bell((vault.y-15.)*.075);
    float back=1.-smoothstep(132.,197.,z);
    float gorge=bell((vault.y-6.)*.035)*bell(vault.x*.025);
    tissue*=.74+.33*arch+.67*arc+.19*uvula;
    tissue*=1.-.32*back*gorge;
    tissue+=back*vec3(.083,.016,.014)*teardrop;
    float glisten=bell((vault.x+3.)*.47)*bell((vault.y-13.)*.78);
    tissue+=back*vec3(.118,.069,.059)*glisten*(.16+.84*flash);
    float rib=bell((abs(vault.x)+.52*vault.y-42.)*.32);
    tissue+=back*vec3(.041,.011,.01)*rib*bell((vault.y-27.)*.061);
    wall=compositeOral(wall,tissue/max(scatter,.01),sampleG.a,cover);
    wall*=1.-.7*cheek*(1.-smoothstep(-6.,16.,vault.y));
    // The inside of the near cheek turns away from the aperture. Carry
    // the occlusion across the silhouette of the fold behind the molars.
    float grazing=1.-smoothstep(.02,.56,dot(inward,v));
    wall=mix(wall,vec3(.008,.0019,.0017),cheek*(.27+.69*grazing));
  }
`
