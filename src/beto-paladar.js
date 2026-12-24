import {
  BufferGeometry,
  DataTexture,
  Float32BufferAttribute,
  LinearFilter,
  LinearMipmapLinearFilter,
  ShaderMaterial,
} from 'three'
import { oralResolve, oralRoof } from './beto-boveda.js'

// Two material samples in a single field. The first half follows GNM's
// tongue, the second half wraps the vault. Never project a mouth over
// the animated jaw or attach highlights to the screen.
export function palateMap(input) {
  const width = 512,
    height = 384
  const bytes = input instanceof ArrayBuffer ? new Uint8Array(input) : input
  if (!(bytes instanceof Uint8Array) || bytes.byteLength !== 16 + width * height * 4) return null
  const header = new DataView(bytes.buffer, bytes.byteOffset, 16)
  const data = bytes.subarray(16)
  const hash = data.reduce((h, v) => Math.imul(h ^ v, 16777619) >>> 0, 2166136261)
  if (![0x31544c50, width, height, hash].every((v, i) => header.getUint32(4 * i, true) === v)) return null
  const field = new DataTexture(data, width, height)
  field.magFilter = LinearFilter
  field.minFilter = LinearMipmapLinearFilter
  field.generateMipmaps = true
  field.needsUpdate = true
  return field
}

// The roof and inner cheeks form one continuous shell. Its posterior pole
// sits behind the tongue root. The opening returns along the outside of the
// molars and terminates just inside the wet lip. The opaque back
// prevents the neck behind GNM's open dental group from showing through.
export function vaultGeometry() {
  const sites = [14, 32, 104]
  const triangles = []
  const columns = 96
  const profile = [
    [5, 3, 102],
    [8, 6, 102],
    [12, 9, 102],
    [16, 11, 102],
    [20, 14, 103],
    [24, 17, 104],
    [28, 20, 104],
    [34, 23, 105],
    [39, 27, 106],
    [46, 32, 108],
    [51, 36, 110],
    [76, 48, 114],
    [96, 57, 118],
    [110, 63, 124],
    [115, 68, 137],
    [114, 69, 148],
    [111, 69, 159],
    [106, 68, 170],
    [101, 66, 180],
    [94, 64, 190],
    [85, 59, 201],
    [78, 55, 210],
    [72, 52, 217],
    [67, 49, 222],
    [64, 41, 228],
    [61, 34, 233],
  ]
  for (const [row, [w, h, z]] of profile.entries()) {
    const start = 1 + row * columns
    for (let i = 0; i < columns; i++) {
      const theta = (i * Math.PI * 2) / columns
      const x = Math.cos(theta) * w
      const y = Math.sin(theta) * h
      const wall = Math.exp(-(((Math.abs(x) - 41 + 0.41 * y) / 10) ** 2))
      const velum =
        Math.exp(-(((x + 0.11 * y) / 7.2) ** 2 + ((y - 12) / 9) ** 2)) *
        Math.min(1, Math.max(0, (y + 1.5) / 5))
      const fold = Math.max(0, 1 - w / 97) * (26 * wall + 24 * velum)
      sites.push(14 + x, 32 + y, z + fold)
      const a = start + i,
        b = start + ((i + 1) % columns)
      if (row) triangles.push(a - columns, a, b, b, b - columns, a - columns)
      else triangles.push(0, a, b)
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(sites, 3))
  geometry.setIndex(triangles)
  return geometry
}

export const vaultVertex = /* glsl */ `
  #ifdef ORAL_CLOUD
  varying vec3 smoothLining;
  #endif
  uniform vec4 lipWindow[3];
  varying vec3 vault;
  varying vec3 viewPoint;
  varying float aperture;
  void main(){
    vec3 p=position;
    vault=position-vec3(14.,32.,0.);
    vec4 mid=lipWindow[1];
    aperture=smoothstep(4.,77.,mid.y-mid.z);
    float lower=1.-smoothstep(-23.,28.,vault.y);
    float cheek=smoothstep(136.,223.,p.z);
    p.y+=lower*(.46+.54*cheek)*.53*(mid.z-23.);
    p.y+=aperture*5.*smoothstep(-3.,24.,vault.y)*(1.-cheek);
    float recess=smoothstep(116.,154.,p.z)*(1.-smoothstep(181.,216.,p.z));
    // The lower cheek tightens just beside the last mandibular molar.
    // Following the jaw here closes the gap to the inside of the lip.
    float seal=(1.-smoothstep(-14.,10.,vault.y))*smoothstep(67.,103.,abs(vault.x));
    p.x-=sign(vault.x)*recess*seal*aperture*14.;
    p.x+=cheek*.27*(mid.x-14.);
    p.z+=cheek*.36*(min(lipWindow[0].w,lipWindow[2].w)-249.);
    #ifdef STORE_SITES
      storeSite(p);
    #else
    #ifdef ORAL_CLOUD
    smoothLining=normalMatrix*normal;
    #endif
    vec4 mv=modelViewMatrix*vec4(p,1.);
    viewPoint=mv.xyz;
    gl_Position=projectionMatrix*mv;
    #endif
  }
`

const vaultFragment = /* glsl */ `
  #ifdef ORAL_CLOUD
  ${oralResolve}
  varying vec3 smoothLining;
  #endif
  uniform sampler2D oralField;
  varying vec3 vault;
  varying vec3 viewPoint;
  varying float aperture;
  float bell(float x){return exp(-x*x);}
  void main(){
    vec3 v=normalize(-viewPoint);
    vec3 n=normalize(cross(dFdx(viewPoint),dFdy(viewPoint)));
    float z=vault.z;
    float front=smoothstep(110.,222.,z);
    float roof=smoothstep(7.,51.,vault.y);
    float cheek=smoothstep(54.,94.,abs(vault.x));
    float arch=bell((abs(vault.x)-40.+.37*vault.y)/12.);
    vec2 pendant=vec2((vault.x+.12*vault.y)/6.9,(vault.y-10.4)/9.5);
    float uvula=1.-smoothstep(.68,1.19,length(pendant));
    float throat=1.-.29*bell((vault.y-4.)*.195)*bell(abs(vault.x)*.038);
    float light=dot(n,normalize(vec3(-.34,.41,.83)))*.5+.5;
    float flash=bell((reflect(-v,n).y-.32)*2.5);
    // The cheek turns away from frontal projection by the molars. Keep
    // sampling along its depth so the mucosa doesn't become a flat stripe.
    float inset=cheek*smoothstep(119.,172.,z);
    float track=sign(vault.x)*(.33+.14*smoothstep(134.,204.,z));
    vec2 st=vec2(.5+mix(vault.x/235.,track,.92*inset),.55-vault.y/76.);
    vec4 sampleM=texture2D(oralField,vec2(clamp(st.x,.03,.97),.5+.5*clamp(st.y,.04,.96)));
    float scatter=.31+.69*aperture;
    float diffuse=(.57+light*.40)*(.61+.37*front+roof*.21);
    float structure=.68+.7*arch+.14*cheek;
    vec3 wall=(pow(sampleM.rgb,vec3(2.13))+vec3(.006,.002,.001))*diffuse*structure;
    float border=smoothstep(110.,151.,z);
    float ventral=smoothstep(-6.,29.,vault.y);
    float rim=1.-smoothstep(162.,219.,z);
    float spill=bell((z-151.)/24.)*bell((vault.y-9.)/12.);
    vec3 blush=vec3(.012,.0028,.0031)*(.4+sampleM.r)*spill;
    wall=wall*throat+blush;
    vec3 velum=mix(vec3(.018,.003,.003),vec3(.070,.014,.013),
      bell(1.1*pendant.x)*bell(1.35*(pendant.y+.15))*light);
    velum+=vec3(.020,.012,.011)*bell((pendant.x+.18)*4.)*bell((pendant.y+.22)*7.);
    wall=mix(wall,velum,uvula*(1.-smoothstep(127.,148.,z)));
    float spatter=bell((z-146.)*.061)*bell((vault.y-11.)*.104);
    wall+=vec3(.021,.013,.011)*spatter*flash*bell(sin(vault.y*.63+.31*z)*3.8)*bell(sin(vault.y*.058-.24*z)*1.23);
    wall+=vec3(.23,.15,.135)*sampleM.a*flash*border*.52;
    vec3 velvet=vec3(.0055,.0014,.0017);
    wall=mix(velvet,wall,(.18+.82*rim)*(1.-border*(1.-ventral)*.90));
    float gumLine=bell((z-169.+.17*vault.y)/31.)*bell((vault.y-1.)/24.)*cheek;
    float glint=bell((reflect(-v,n).x+.18)*2.9)*flash;
    wall+=gumLine*(vec3(.018,.0027,.0035)*(.48+.69*sampleM.r)+
      vec3(.38,.30,.28)*sampleM.a*(.14+.83*glint));
    wall*=1.-.52*roof*bell((z-148.)/39.);
    #ifdef ORAL_CLOUD
    ${oralRoof}
    #endif
    // Feather the wet margin into the existing lip splats on a turn.
    float lip=1.-smoothstep(190.,229.,z);
    gl_FragColor=vec4(wall*scatter,lip);
    #include <colorspace_fragment>
  }
`

// Swap only this draw call. Legacy modes still use the original dark
// occluder with precisely its original transform and material.
export function bindVault(mesh, lips, field, bindCloud) {
  const vault = vaultGeometry()
  const cloud = bindCloud?.(vault)
  if (cloud) vault.computeVertexNormals()
  const material = new ShaderMaterial({
    defines: cloud ? { ORAL_CLOUD: 1 } : {},
    uniforms: { lipWindow: { value: lips }, oralField: { value: field }, ...cloud?.uniforms },
    transparent: true,
    fragmentShader: vaultFragment,
    vertexShader: vaultVertex,
  })
  const old = mesh.material,
    shape = mesh.geometry,
    scale = mesh.scale.clone(),
    origin = mesh.position.clone()
  return (active) => {
    mesh.material = active ? material : old
    mesh.geometry = active ? vault : shape
    if (active) {
      mesh.scale.setScalar(1)
      mesh.position.setScalar(0)
    } else {
      mesh.scale.copy(scale)
      mesh.position.copy(origin)
    }
  }
}

// During an open vowel the body settles toward the floor. Its rear
// surface should blend into the throat instead of hiding the soft palate.
// Weights are at rest so a tongue extended through the lips remains free.
export const tongueShape = /* glsl */ `
  if(oralFine && tissue.y>.5){
    float opening=lipWindow[1].y-lipWindow[1].z;
    float relax=smoothstep(36.,73.,opening)*(1.-smoothstep(234.,260.,transformed.z));
    float root=(1.-smoothstep(89.,199.,bite.z));
    float dorsum=smoothstep(27.,47.,bite.y);
    float center=exp(-.0032*(bite.x-14.)*(bite.x-14.));
    float tip=smoothstep(200.,236.,bite.z);
    float shoulder=exp(-.00092*(bite.z-183.)*(bite.z-183.));
    transformed.y-=relax*(41.*root+15.*tip+(2.65*center-3.1*shoulder)*dorsum);
    transformed.z+=relax*dorsum*smoothstep(189.,233.,bite.z)*2.;
    transformed.x+=relax*(bite.x-14.)*(.18+.14*center)*smoothstep(145.,214.,bite.z);
  }
`

export const tongueLight = /* glsl */ `
  if(oralFine && tissue.y>.5) {
    float front=smoothstep(185.,229.,bite.z);
    float openTongue=smoothstep(22.,68.,lipWindow[1].y-lipWindow[1].z);
    float extended=smoothstep(-15.,26.,-depth);
    float ridge=oralBell((bite.x-14.+sin(bite.z*.13))*.21)*smoothstep(25.,45.,bite.y);
    float facing=smoothstep(-.83,.92,dot(normal,normalize(vec3(-.32,.95,.57))));
    vec2 st=vec2(.5+(bite.x-14.)/103.,.25+(bite.z-201.-.97*(bite.y-42.))/62.);
    st.y+=.000069*(bite.x-14.)*(bite.x-14.);
    vec4 sampleT=texture2D(oralField,vec2(clamp(st.x,.009,.991),.5*clamp(st.y,.015,.985)));
    float colorFalloff=.062+.938*front;
    colorFalloff*=.36+.64*smoothstep(8.,26.,depth+oralPoint.y);
    colorFalloff*=1.-.43*smoothstep(22.,47.,abs(bite.x-14.));
    float shadow=.48+.52*facing;
    float under=smoothstep(17.,42.,bite.y);
    float lambert=shadow*mix(.16,.98,under)*(.53+.47*bounce);
    float veins=oralNoise(bite*.12)-.5;
    // The pinpoints follow the softbox as the view swings. Keep the
    // tissue fixed in rest space and filter the finest wet film at a distance.
    float pore=oralNoise(vec3(bite.x*1.56,bite.y*.97,bite.z*1.15));
    float hue=.19*veins+.25*clarity*(pore-.5);
    float contact=1.-.54*(1.-smoothstep(7.,17.,oralPoint.y))*smoothstep(192.,230.,bite.z);
    colorFalloff*=contact;
    float flesh=(1.+hue+.21*clarity*(grain-.5))*(1.-.28*ridge);
    vec3 base=(pow(sampleT.rgb,vec3(2.21))*1.02+vec3(.026,.007,.004))*flesh*lambert;
    float reflectance=oralBell((reflected.x+.24)*1.36)*oralBell((reflected.y-.39)*1.74);
    base+=vec3(1.,.91,.88)*sampleT.a*(.102+.55*reflectance)*under;
    float wetPeaks=smoothstep(.71,.94,pore)*smoothstep(.42,.78,grain);
    base+=vec3(1.,.81,.68)*wetPeaks*clarity*under*(.054+.37*reflectance);
    base*=vec3(1.09,.891,.78);
    base=base*colorFalloff+vec3(.0054,.0017,.0016);
    outgoingLight=mix(outgoingLight,base,(1.-extended)*(.86+.14*openTongue));
  }
`
