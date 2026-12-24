import { MathUtils } from 'three'

const { smoothstep } = MathUtils
const { abs, exp, sign } = Math
const bump = (d, width) => exp(-((d / width) ** 2))

// Sculpt one instance in bind space, before attaching the brows, beard and
// lashes. The GLB stores relative expression deltas. Leave the lid contact
// rings and oral seam untouched so all 34 controls still work.
export function sculptAscenso(geometry) {
  const points = geometry.attributes.position
  for (let i = 0; i < points.count; i++) {
    const x = points.getX(i) - 9,
      y = points.getY(i),
      z = points.getZ(i)
    const a = abs(x)
    const front = smoothstep(z, 95, 205)
    const lower = 1 - smoothstep(y, 5, 206)
    const jaw = lower * smoothstep(z, -115, 65) * smoothstep(a, 49, 146)
    const jowl = bump(a - 148, 58) * bump(y - 42, 92) * smoothstep(z, 52, 167)
    const cheek = bump(a - 125, 68) * bump(y - 138, 74) * front * smoothstep(a, 52, 100)
    const pad = bump(y - 211 - 0.002 * (a - 94) ** 2, 10) * bump(a - 94, 40)
    const socket = front * (1 - smoothstep(y, 216, 225))
    const nose = bump(y - 143, 33) * front * (1 - smoothstep(a, 33, 64))
    const tip = bump(y - 131, 24) * front * bump(a, 28)
    const crease = a - 57 - 0.57 * (137 - y) - 8 * bump(y - 81, 32)
    const fold = front * bump(y - 87, 57) * (4 * bump(crease - 15, 13) - 4.2 * bump(crease, 8))
    const width = 14 * jaw + socket * (8 * cheek + 6 * jowl) + 0.09 * a * nose
    const drop = 4 * jowl + 2 * cheek * socket + 4 * tip
    const depth =
      socket * (14 * cheek + 11 * jowl + 5.3 * pad) +
      3 * nose +
      3 * tip +
      fold -
      7 * front * smoothstep(y, 263, 280) * bump(y - 289, 22) * bump(a - 82, 68)
    points.setXYZ(i, x + 9 + sign(x) * width, y - drop, z + depth)
  }
  points.needsUpdate = true
  geometry.computeVertexNormals()
  geometry.computeBoundingBox()
  geometry.computeBoundingSphere()
}

// The supplied 554 px portrait is sampled in the undeformed face. Register
// eyes, nostrils and lips separately. The portrait ends before the temples
// and under the chin, where the original side UVs carry the skin instead.
export const ascensoPigment = /* glsl */ `
  {
    float ax=abs(p.x);
    float lower=1.-smoothstep(70.,240.,p.y);
    float upper=smoothstep(272.,344.,p.y);
    float cheekX=p.x-6.*lower;
    float noseMap=furrow(p.y-139.,61.) * (1.-smoothstep(32.,76.,ax));
    float mouthMap=furrow(p.y-50.,23.) * (1.-smoothstep(62.,94.,abs(cheekX)));
    float u=280.+cheekX*(.55-.039*lower-.04*noseMap+.061*mouthMap);
    u-=.122*side*max(0.,ax-142.);
    // Blend the portrait's slight tilt continuously across the bridge.
    float bridgeZone=smoothstep(91.,111.,p.y)*(1.-smoothstep(217.,242.,p.y));
    float tilt=mix(side,2.*smoothstep(-38.,38.,p.x)-1.,bridgeZone);
    float v=184.5+(246.-p.y)*.505-1.81*tilt*(1.-lower);
    v+=1.9*lower + .083*max(0.,46.-p.y) - .08*max(0.,p.y-269.);
    v+=.006*cheekX*lower-3.8*mouthMap;

    // Skip the photographed eyes and teeth. Keep the tear duct, orbital
    // folds and the natural lower lid colouring around the rotating eye.
    float orbitX=ax-91.;
    float rim=(1.-smoothstep(34.,54.,abs(orbitX)))*furrow(p.y-246.,31.);
    float arch=sqrt(max(0.,1.-orbitX*orbitX/2040.));
    float baseline=184.5-1.85*side;
    bool above=p.y>240.+.005*orbitX*orbitX;
    float edge=above?min(v,baseline-10.*arch-2.):max(v,baseline+9.*arch+1.);
    v=mix(v,edge,rim);
    float lipMask=(1.-smoothstep(56.,82.,abs(cheekX)))*(1.-smoothstep(5.,19.,abs(p.y-46.)));
    v=mix(v,p.y>46.?min(v,280.):max(v,289.),lipMask);
    // Keep the original registration outside the bridge, especially where
    // the moustache meets the philtrum.
    v-=4.4*furrow(p.y-122.,31.)*noseMap*(1.-bridgeZone);
    vec2 refUv=vec2(u,v)/554.;
    vec3 ref=texture2D(ascensoPhoto,refUv).rgb;
    vec3 low=texture2D(ascensoPhoto,refUv,2.15).rgb;
    float zone=smoothstep(77.,181.,p.z)*(1.-smoothstep(181.,222.,ax))*
        (1.-smoothstep(387.,429.,p.y))*smoothstep(-104.,-69.,p.y);
    zone*=1.-smoothstep(144.,201.,ax)*upper;
    float brow=furrow(ax-92.,63.)*furrow(p.y-284.,17.);
    float candado=(1.-smoothstep(92.,128.,abs(cheekX)))*(1.-smoothstep(80.,117.,p.y));
    vec3 tone=vec3(.651,.59,.56);
    vec3 base=low*tone;
    vec3 photoSkin=base+(ref-low)*(.62-.3*candado);
    vec3 grain=clamp(diffuseColor.rgb-soft,vec3(-.055),vec3(.055));
    photoSkin+=grain*(.65-.48*candado);
    float a=abs(cheekX);
    vec3 shadow=vec3(1.);
    if(p.z>228. && a<69. && p.y>91. && p.y<165.) {
      // The portrait's nostrils are at different heights. Wrap skin from
      // the bridge around the tip so the baked shadows miss the septum.
      float nasal=smoothstep(228.,248.,p.z)*bridgeZone*
        (1.-smoothstep(136.,165.,p.y))*(1.-smoothstep(45.,69.,a));
      vec2 bridge=vec2(280.+.42*cheekX,230.+.32*(p.z-316.)+.16*(p.y-135.));
      vec3 alar=textureLod(ascensoPhoto,bridge/554.,log2(max(1.,.84*pixel))).rgb;
      alar*=tone*vec3(1.,.95,.955);
      base=mix(base,alar,nasal);
      photoSkin=mix(photoSkin,alar+.44*grain,nasal);

      // The vestibules slope back towards the wings. Anchor the darker
      // upper walls and the shallow lower rims in the neutral mesh.
      float wingX=abs(p.x-4.7)-30.;
      float height=p.y-125.-.18*wingX+.017*wingX*wingX-.8*side;
      vec3 opening=vec3(wingX,height,p.z-275.+.6*wingX);
      float depth=length(opening/vec3(18.5-.65*side,10.6,16.5));
      float hollow=(1.-smoothstep(.25,1.16,depth))*(.56+.44*smoothstep(-12.,2.,height));
      float recess=furrow(p.y-107.-.009*a*a,7.)*furrow(a,44.);
      float groove=furrow(a-51.+.009*(p.y-133.)*(p.y-133.),4.)*furrow(p.y-132.,22.);
      shadow=exp(-hollow*vec3(3.45,4.,4.2)-nasal*(1.5*recess+.49*groove));
    }
    // Let the fibres supply glints over a soft, pepper-grey root shadow.
    float ends=smoothstep(59.,83.,a)*(1.-smoothstep(89.,112.,a))*
      smoothstep(-71.,-36.,p.y)*(1.-smoothstep(55.,87.,p.y));
    float chinHair=(1.-smoothstep(79.,110.,a))*(1.-smoothstep(-9.,19.,p.y));
    float whisker=(1.-smoothstep(83.,108.,a))*smoothstep(56.,74.,p.y+.16*a)*
      (1.-smoothstep(91.,111.,p.y+.003*a*a));
    vec3 roots=mix(vec3(.132,.099,.09),vec3(.075,.05,.047),max(whisker,ends));
    photoSkin=mix(photoSkin,roots,.52*max(whisker,max(ends,chinHair)));
    photoSkin=mix(photoSkin,vec3(.116,.055,.034),.34*brow);
    float blend=zone*(.94-.34*lipMask-.23*rim);
    diffuseColor.rgb=mix(diffuseColor.rgb,max(photoSkin,vec3(.006)),blend);
    soft=mix(soft,base,blend);
    diffuseColor.rgb*=shadow;
    soft*=shadow;
    float rimLight=smoothstep(10.,129.,p.z)*(1.-smoothstep(140.,214.,p.z))*
                   (1.-smoothstep(154.,208.,p.y))*smoothstep(-99.,-31.,p.y);
    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.261,.122,.084),.66*rimLight);
  }
`

// The deep folds persist when the face relaxes. Follow the brow and
// orbicular muscles without drawing a second eyebrow on the forehead.
export const ascensoFolds = /* glsl */ `
  {
    float x=abs(p.x);
    float arch=p.y-213.-.0038*lidX*lidX;
    float pouch=faceFront*furrow(lidX,45.)*(1.-smoothstep(224.,237.,p.y));
    float over=faceFront*furrow(lidX,47.)*furrow(p.y-266.+.002*lidX*lidX,6.);
    float lines=furrow(arch,2.)+.46*furrow(arch+8.+.08*lidX,1.6);
    detail.x+=pouch*(1.27*furrow(arch-7.,6.)-1.13*lines)+1.15*over*(1.-blink);
    detail.y+=pouch*.103*lines + .085*over*(1.-blink);
    float y=p.y-346.-.001*x*x+2.*sin(.063*x+side);
    float forehead=faceFront*furrow(x,126.)*(furrow(y,1.57)+.69*furrow(y-19.+.038*p.x,1.43));
    detail.x-=forehead*(.42+.54*tension.x);
    detail.y+=forehead*.067;
  }
`
