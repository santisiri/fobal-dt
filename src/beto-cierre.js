import * as THREE from 'three'
import { upper, lower } from './beto-iris.js'

// Closed-lid coordinates accompany the two existing vertex textures. Their
// fourth channels are invariant when the live 3D normals are updated. The
// OpenXR v4 calibration below matches apply() in beto-gnm.js.
export function packLidTravel(geometry, neutral, normals) {
  for (const shape of geometry.userData.lidTravel ?? []) {
    for (let k = 0; k < shape.length; k += 4) {
      const i = shape[k] * 4 + 3
      neutral[i] += shape[k + 2] * 0.0056
      normals[i] += shape[k + 1] * 0.00588
    }
  }
}

export function lidMap(input) {
  if (!(input instanceof ArrayBuffer) || input.byteLength !== 20 + 320 * 176 * 2) return null
  const header = new DataView(input)
  const bytes = new Uint8Array(input, 20)
  const hash = bytes.reduce((x, n) => Math.imul(x ^ n, 16777619) >>> 0, 2166136261)
  if (![0x5344494c, 1, 320, 352, hash].every((n, i) => header.getUint32(4 * i, true) === n)) return null
  const map = new THREE.DataTexture(bytes, 320, 352, THREE.RedFormat)
  map.generateMipmaps = true
  map.minFilter = THREE.LinearMipmapLinearFilter
  map.magFilter = THREE.LinearFilter
  map.anisotropy = 4
  map.needsUpdate = true
  return map
}

// Work on the unrolled OpenXR surface. A row which is only two units tall
// in the relaxed lid can grow to seven over the pupil. Carrying the chart
// in each lobe's own tangent basis preserves the wrinkles in a wink, on
// oblique views and through the entire approach to lid contact.
export const closureSite = /* glsl */ `
  lidSite=vec4(0.);
  if(closeup && z>173. && abs(eye)<52. && abs(h-248.)<44.){
    vec2 patchST=bary+vec2(dot(local,axes.xz),dot(local,axes.yw));
    vec3 w=vec3(1.-patchST.x-patchST.y,patchST);
    vec2 folded=site.xy;
    for(int i=0;i<3;i++){
      int id=int(anchors[i]);
      ivec2 pixel=ivec2(id%128,id/128);
      folded+=w[i]*vec2(texelFetch(normals,pixel,0).a,texelFetch(neutral,pixel,0).a);
    }
    float t=(folded.x-9.)*side-95.;
    float height=folded.y-224.65-.0062*(t-4.)*(t-4.);
    float shut=smoothstep(.04,.70,side<0.?aperture.x:aperture.y);
    float swath=smoothstep(175.,205.,z)*(1.-smoothstep(30.,46.,abs(eye-1.)));
    float contactY=smoothstep(234.,244.,h);
    float margin=smoothstep(-7.,.5,height)*(1.-smoothstep(27.,47.,height));
    float topBand=swath*margin*contactY;
    float cover=(.40+.60*shut)*topBand;
    float gently=bell(t-2.,27.);
    float lightFromAbove=.753+.164*max(0.,key)+.14*gently+.049*max(0.,fill);
    float crease=height-13.5+.0082*t*t-.48*sin(.19*t+side);
    float rootFall=bell(height-.4,1.78);
    float loose=bell(crease,2.24)+.32*bell(crease-3.7,5.6);
    float upperFilm=bell(height-6.3,4.9)*gently;
    vec3 tint=vec3(.723,.488,.395)*lightFromAbove;
    tint*=1.-.080*loose-.46*rootFall-.031*bell(height-.25,3.4);
    tint+=vec3(.062,.034,.022)*upperFilm;
    tint+=vec3(.037,.022,.016)*bell(crease-2.8,2.9);
    rgb=mix(rgb,tint,.935*cover);
    // Roll off the wet lower rim when the upper lid covers it. A narrow
    // penumbra follows the lashes as they rotate down to meet the cheek.
    float below=swath*(1.-contactY)*bell(lower-4.,6.1)*shut;
    rgb*=1.-.41*below;
    microSite.z*=1.-.98*cover;
    chart.z=mix(chart.z,.94,cover);
    glisten=mix(glisten,(.017+.042*fresh)*upperFilm,cover);
    // Don't clamp the four corners of a splat to a tile. Near the seam
    // those corners extrapolate beyond it and would stretch the detail.
    lidSite=vec4(t,folded.y,cover,side);
  }
`

export const closurePixel = /* glsl */ `
  if(closeup && hasLidSamples && lidSite.z>.001) {
    float layer=step(0.,lidSite.w)*.50;
    float t=lidSite.x;
    float h=lidSite.y-224.65-.0062*(t-4.)*(t-4.);
    float film=exp(-.044*(h-5.)*(h-5.)-.0012*t*t);
    vec2 uv=vec2(clamp(.5+t/80.,.02,.98),layer+clamp((42.-h)/88.,.02,.48));
    float reliefLid=texture2D(lidField,uv,-.23).r-128./255.;
    // The regular skin tile follows neutral coordinates. Its vertical
    // frequencies would smear on an unrolling lid, so rephase it here.
    vec4 poresLid=texture2D(pores,uv*vec2(1.36,1.44),-.19)-vec4(128./255.);
    float amp=lidSite.z*reliefLid*(1.+.72*film);
    variation*=1.-.93*lidSite.z;
    variation+=vec3(.99,1.11,1.16)*amp+lidSite.z*dot(poresLid,vec4(.14,.103,-.081,.058));
    reflectance*=1.+clamp(amp*4.,-.64,.78);
    reflectance+=vec3(.090,.071,.063)*max(amp,0.)*film;
    // The lash root casts onto the moving upper roll. Individual fibres
    // retain separate projected widths, including at a profile angle.
    float root=1.-smoothstep(.65,2.64,h+.20*poresLid.x);
    variation+=lidSite.z*(vec3(.042,.037,.025)*film-vec3(.33,.39,.40)*root);
  }
`

// Roots sample the same GNM ring as the optical tear line. Angular jitter
// follows small groups, with occasional gaps and short regrowing fibres.
function lashFan(face) {
  let seed = 7336
  const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296
  const roots = [],
    style = [],
    colour = []
  const { position } = face.geometry.attributes
  for (const side of [-1, 1])
    for (const top of [true, false]) {
      const row = top ? upper : lower
      const mirror = side < 0 ? 6128 : 0
      const count = top ? 126 : 47
      for (let i = 0; i < count; i++) {
        const u = (0.2 + i + 0.59 * random()) / count
        const along = (row.length - 1) * (0.043 + 0.918 * u)
        const j = Math.floor(along)
        const density = 0.19 + 0.81 * Math.sin(Math.PI * u ** 1.32)
        const length = (top ? 17.8 : 8.5) * density * (0.66 + 0.46 * random()) * (random() < 0.1 ? 0.48 : 1)
        const fan = 0.81 * (u - 0.29) + 0.14 * Math.sin(116 * u) + 0.31 * (random() - 0.5)
        const curl = (random() - 0.5) * 0.36 + 0.097 * Math.cos(54 * u)
        const radius = (top ? 0.202 : 0.125) * (0.47 + 0.53 * random())
        const grey = random() < 0.13
        const opacity = (top ? 0.9 : 0.47) * (0.68 + 0.32 * random()) * Math.sqrt(density)
        roots.push(row[j] + mirror, row[j + 1] + mirror, along - j, side)
        style.push(side * fan, length, curl, top ? radius : -radius)
        const tone = (grey ? 0.31 : 0.054) + random() * 0.093
        colour.push(tone, tone * 0.77, tone * 0.68, opacity)
      }
    }
  const geometry = new THREE.InstancedBufferGeometry()
  const positions = [],
    indices = []
  for (let k = 0; k < 7; k++) {
    positions.push(-1, k / 6, 0, 1, k / 6, 0)
    const i = k * 2
    if (k) indices.push(i - 2, i - 1, i, i, i - 1, i + 1)
  }
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setIndex(indices)
  geometry.instanceCount = roots.length / 4
  const base = new THREE.InstancedBufferAttribute(new Float32Array(roots.length), 4).setUsage(
    THREE.DynamicDrawUsage,
  )
  geometry.setAttribute('origin', base)
  geometry.setAttribute('curve', new THREE.InstancedBufferAttribute(new Float32Array(style), 4))
  geometry.setAttribute('pigment', new THREE.InstancedBufferAttribute(new Float32Array(colour), 4))
  const viewport = new THREE.Vector2()
  const material = new THREE.ShaderMaterial({
    uniforms: { viewport: { value: viewport } },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    forceSinglePass: true,
    vertexShader: /* glsl */ `
      uniform vec2 viewport;
      attribute vec4 origin,curve,pigment;
      varying vec4 shade;
      varying float across;
      void main(){
        float t=position.y,closed=origin.w;
        bool top=curve.w>0.;
        float tilt=top?-.18-.74*closed+curve.z:-.58+curve.z;
        float rise=top?.48-.18*closed:-.18;
        vec3 tangent=vec3(curve.x,tilt,top?1.-.24*closed:.74);
        vec3 bend=vec3(.46*curve.z,rise,-.12);
        vec3 P=origin.xyz+curve.y*t*(tangent+t*bend);
        P.z+=top?3.53:2.45;
        P.y+=top?1.12:-.51;
        vec4 mv=modelViewMatrix*vec4(P,1.);
        vec4 proj=projectionMatrix*mv;
        vec3 axis=mat3(modelViewMatrix)*(tangent+2.*t*bend);
        vec2 screen=axis.xy+mv.xy*axis.z/proj.w;
        vec2 normal=normalize(vec2(-screen.y,screen.x)+vec2(.00001));
        float scale=.5*viewport.y*projectionMatrix[1][1]*length(modelViewMatrix[0].xyz)/proj.w;
        float radius=scale*abs(curve.w)*(1.-.92*t*t);
        float sigma=length(vec2(.78*radius,.41));
        gl_Position=proj;
        gl_Position.xy+=normal*position.x*sigma*5.2*proj.w/viewport;
        across=position.x*2.6;
        shade=vec4(pigment.rgb*(.65+.49*t),pigment.a*.85*radius/sigma*(1.-.62*t*t));
      }`,
    fragmentShader: /* glsl */ `
      varying float across;
      varying vec4 shade;
      void main(){
        gl_FragColor=vec4(shade.rgb,shade.a*max(0.,exp(-.5*across*across)-.034));
      }`,
  })
  material.onBeforeRender = (renderer) => renderer.getDrawingBufferSize(viewport)
  const fan = new THREE.Mesh(geometry, material)
  fan.name = 'Beto · Pestañas de primer plano'
  fan.frustumCulled = false
  face.add(fan)
  const points = base.array
  return {
    fan,
    update(left, right) {
      const xyz = position.array
      for (let i = 0; i < roots.length; i += 4) {
        const a = roots[i] * 3,
          b = roots[i + 1] * 3,
          f = roots[i + 2]
        for (let j = 0; j < 3; j++) points[i + j] = xyz[a + j] + f * (xyz[b + j] - xyz[a + j])
        points[i + 3] = roots[i + 3] < 0 ? left : right
      }
      base.needsUpdate = true
    },
  }
}
export function animateLashes(face, enabled) {
  const original = face.getObjectByName('Pestañas')
  let detail
  return (left, right) => {
    if (!original) return
    original.visible = !enabled.value
    if (enabled.value && !detail) detail = lashFan(face)
    if (detail) {
      detail.fan.visible = enabled.value
      if (enabled.value) detail.update(left, right)
    }
  }
}
