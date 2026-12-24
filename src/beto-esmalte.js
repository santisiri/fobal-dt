import { DataTexture, LinearFilter } from 'three'
import { toothSamples } from './beto-esmalte-ref.js'

// Posterior crowns need separate samples for the buccal and biting
// surfaces. Reject a damaged atlas before enabling the close-up.
export function molarMap(input) {
  if (!(input instanceof ArrayBuffer) || input.byteLength !== 16 + 80 * 800 * 4) return null
  const header = new DataView(input)
  const data = new Uint8Array(input, 16)
  const hash = data.reduce((h, n) => Math.imul(h ^ n, 16777619) >>> 0, 2166136261)
  if (![0x31524c4d, 80, 800, hash].every((n, i) => header.getUint32(4 * i, true) === n)) return null
  const atlas = new DataTexture(data, 80, 800)
  atlas.magFilter = atlas.minFilter = LinearFilter
  atlas.needsUpdate = true
  return atlas
}

export function enamelField(input) {
  let atlas
  if (input instanceof ArrayBuffer && input.byteLength === 16 + 64 * 576 * 4) {
    const header = new DataView(input)
    const data = new Uint8Array(input, 16)
    const hash = data.reduce((x, n) => Math.imul(x ^ n, 16777619) >>> 0, 2166136261)
    if ([0x314c4d45, 64, 576, hash].every((n, i) => header.getUint32(4 * i, true) === n))
      atlas = new DataTexture(data, 64, 576)
  }
  atlas ??= new DataTexture(
    Uint8Array.from(atob(toothSamples), (ch) => ch.charCodeAt(0)),
    28,
    30 * 8,
  )
  atlas.magFilter = atlas.minFilter = LinearFilter
  atlas.needsUpdate = true
  return atlas
}

// Each tooth has its own normalised tangent, distance from the tip,
// coverage and signed ordinal. Keep all fine detail in unposed coordinates.
export const crownCommon = /* glsl */ `
  uniform bool oralMacro;
  varying vec4 dental;
  varying vec2 enamelSurface;
  // Mesial-distal groove and branches between the cusp pairs. The same
  // crown coordinates drive shallow wear in the mesh and in transmission.
  float fissure(vec2 p, float phase) {
    float trunk=p.y+.075*sin(phase+5.*p.x)+.033*sin(12.*p.x-phase);
    float branch=p.x-.12*phase+.09*sin(8.*p.y+phase);
    vec2 f=vec2(trunk,branch)*vec2(8.3,10.);
    return max(exp(-f.x*f.x-2.8*p.x*p.x),.82*exp(-f.y*f.y-4.3*p.y*p.y));
  }
`
export const crownShape = /* glsl */ `
  dental=crownFrame;
  enamelSurface=crownSurface;
  if (oralMacro) {
    float incisor=1.-smoothstep(1.1,3.4,abs(dental.w));
    float canine=1.-smoothstep(.4,.99,abs(abs(dental.w)-3.));
    float smile=smoothstep(88.,117.,lipWindow[2].x-lipWindow[0].x)*
                smoothstep(62.,75.,lipWindow[1].y);
    if (tissue.y>.5) {
      // Keep air between the central incisors and the tongue. The tongue
      // retracts at the start of a broad smile, unless explicitly extended.
      float tucked=1.-smoothstep(224.,250.,transformed.z);
      transformed.y-=tucked*smile*smoothstep(165.,222.,bite.z)*2.1;
      transformed.x+=smile*tucked*(bite.x-14.)*.12;
      transformed.z-=smile*tucked*1.8;
    } else {
      // Shorter worn cusps, rounder incisal corners and subtly staggered
      // cutting edges. Never shift the teeth out through a closed mouth.
      float crownHeight=dental.y;
      float crownMask=dental.z*smoothstep(183.,239.,bite.z);
      float tipWear=1.-smoothstep(1.,13.,crownHeight);
      float crownTilt=dental.x*sin(dental.w*7.29+1.23);
      float abrasion=.41*crownTilt+.47*sin(dental.w*4.54)+.15*sin(bite.x*.76+.51);
      float shape=.88*abrasion+2.64*canine-.57*incisor;
      transformed.y+=crownMask*tipWear*mix(shape,-shape*.5,tissue.z);
      transformed.xz+=crownMask*vec2(arch.y,-arch.x)*(-.09*flank+.14*crownTilt);
      transformed.x-=.115*(bite.x-14.)*smoothstep(174.,235.,bite.z);
      float reveal=smile*smoothstep(165.,239.,bite.z);
      transformed.y+=reveal*mix(3.35,5.85,tissue.z);
      if(oralFine) {
        float age=sin(9.22*dental.w+tissue.z*4.1);
        float posterior=smoothstep(3.,4.,abs(dental.w));
        float polish=1.-smoothstep(1.,8.,crownHeight);
        float contact=smoothstep(.65,.95,dental.z);
        float valley=fissure(vec2(dental.x,crownSurface.x),age);
        // Wear at the anterior cutting edges makes the exposed lower
        // incisors less bulbous during the open vowel.
        float bevel=.29*age+.15*sin(dental.x*5.+age*4.);
        float flatten=incisor*tissue.z*(.54-.71*abs(dental.x)+.38*age*dental.x);
        float wear=mix(bevel+flatten,1.56*valley+.52*bevel-.39,posterior);
        transformed.y+=mix(1.,-1.,tissue.z)*contact*polish*wear;
      }
    }
  }
`

export const crownLight = /* glsl */ `
  if (oralMacro && tissue.y<.5) {
    float u=dental.x;
    float h=dental.y;
    float ordinal=dental.w;
    float toothNo=abs(ordinal);
    float corner=smoothstep(.46,1.03,abs(u));
    float root=smoothstep(9.,25.,h+5.*corner);
    float wear=sin(ordinal*4.54)*.52+sin(u*5.1+ordinal)*.29;
    float blade=oralBell((h-.8-wear)*.24);
    float scallop=dental.z+.045*sin(u*3.+ordinal*.7)+.032*sin(bite.x*.29);
    // A contact can expose the narrow gum papilla below the apparent
    // root. Soften its point through the overlying translucent enamel.
    float papilla=mix(smoothstep(55.,70.,bite.y),1.-smoothstep(20.,34.,bite.y),below);
    float porcelain=smoothstep(.19,.76,scallop);
    float contact=smoothstep(.24,.88,abs(tissue.w));
    float sideWall=1.-max(0.,dot(v,normal));
    float canine=oralBell((toothNo-3.)*1.27);
    float crease=oralBell((scallop-.37)*7.);
    float centre=smoothstep(185.,256.,bite.z);
    float seed=sin(ordinal*9.22+below*4.1);
    float flankShadow=1.-.37*contact-.19*sideWall;
    float glossAngle=.09*seed+.08*sin(h*.16+ordinal);
    float stria=oralNoise(vec3(u*8.+ordinal,h*.077,bite.z*.19))-.5;
    float ripples=sin(u*41.+seed*17.+sin(h*.23))*.55+.45*sin(h*4.4+seed*2.+u);
    float fine=clarity*((grain-.5)*.066+.075*stria+.008*ripples);
    // The thin enamel edge picks up the dark interior in transmission.
    vec3 dentin=mix(vec3(.815,.666,.465),vec3(.584,.335,.171),root);
    // Measured pigment and mobile reflections occupy separate channels.
    // Reuse the two visible lower incisors for obscured mandibular crowns.
    float tile=mix(clamp(ordinal+(ordinal<0.?3.:2.),0.,5.),ordinal<0.?6.:7.,below);
    float crownLength=mix(mix(26.5,21.,oralBell((toothNo-2.)*3.)),10.,below);
    vec2 st=vec2(.50+.48*u,(h-.56)/crownLength);
    vec2 atlasSize=vec2(textureSize(toothField,0));
    vec2 tileSize=atlasSize/vec2(1.,8.);
    vec2 atlasOrigin=vec2(.5,.5+tileSize.y*floor(tile+.5));
    vec2 uvField=(atlasOrigin+(tileSize-1.)*clamp(st,0.,1.))/atlasSize;
    vec3 measured=pow(texture2D(toothField,uvField).rgb,vec3(2.2));
    float confidence=1.-smoothstep(3.,5.4,toothNo);
    dentin=mix(dentin,measured*1.03,.9*confidence);
    dentin*=vec3(1.,1.-.071*canine,1.-.093*canine);
    // A worn edge is thinner between the dentin lobes. The cavity behind
    // it desaturates the last millimetre and transmits a cool rim of light.
    float fingers=.35*sin(u*10.+seed)+.46*sin(u*7.-ordinal);
    float thin=1.-smoothstep(.6,3.9+fingers+wear,h);
    dentin=mix(dentin,vec3(.365,.34,.316),.40*blade+.33*thin);
    dentin+=vec3(.04,.049,.056)*oralBell((h-.67-.17*fingers)*1.97);
    dentin*=1.-.06*blade*fingers;
    dentin*=1.+fine+.036*seed;
    dentin*=mix(vec3(1.),vec3(.78,.58,.42),corner*.76+contact*.18);
    dentin*=1.-.09*oralBell((u+.38+seed*.17)*5.)*blade;
    // Soft shadow from the lips, inset molars and the opposing crown.
    float aperture=smoothstep(3.,34.,gap);
    float shade=mix(lip.y-oralPoint.y,oralPoint.y-lip.z,below);
    float rimReach=.42+.58*smoothstep(-3.,13.+.25*d,shade);
    float tunnel=smoothstep(43.,94.,abs(bite.x-14.));
    float depthRoll=(.10+.90*centre)*(1.-.42*tunnel);
    float visibility=(.16+.84*aperture)*(.53+.47*bounce)*rimReach*depthRoll;
    visibility*=1.+.24*below*aperture;
    float angle=.73+.27*max(0.,dot(normal,normalize(vec3(-.29,.36,.88))));
    float silhouette=.75+.25*(1.-sideWall);
    vec3 enamel=dentin*flankShadow*angle*silhouette;
    // Refraction broadens the reflected window into one soft return
    // backed by a thin broken highlight on the wet facial surface.
    vec2 r=reflected.xy+vec2(.107*stria,.031*ripples)*clarity;
    vec2 pane=r-vec2(-.31+glossAngle,.28);
    float window=oralBell(pane.x*4.)*oralBell(pane.y*2.34);
    float strip=oralBell((pane.x-.014)*14.)*oralBell((pane.y-.055)*4.8);
    float glint=oralBell((pane.x+.024)*28.)*oralBell((pane.y+.021)*15.);
    float softbox=oralBell((r.y-.11)*8.)*oralBell((r.x-.48)*3.6);
    vec2 swept=st+.084*vec2(r.x+.4*u,r.y-.12)+.010*vec2(stria,ripples);
    vec2 shineUV=(atlasOrigin+(tileSize-1.)*clamp(swept,0.,1.))/atlasSize;
    float moisture=texture2D(toothField,shineUV).a;
    float gloss=.071*window+.21*strip+.57*glint+.074*softbox;
    gloss+=(.51*moisture+1.31*moisture*moisture)*confidence*(.69+.35*window);
    vec2 reflection=abs(pane*vec2(1.,.59)+.015*vec2(ripples,stria));
    float paneEdge=max(reflection.x,reflection.y);
    gloss+=.19*(1.-smoothstep(.070,.107,paneEdge))*smoothstep(.007,.018,reflection.x);
    gloss*=.56+.44*smoothstep(-.6,.6,stria+.75);
    enamel+=vec3(.98,.98,1.)*gloss*(1.-.45*root)+.16*wet;
    vec3 gingiva=mix(vec3(.29,.09,.068),vec3(.507,.191,.157),smoothstep(.03,.59,scallop));
    gingiva*=1.+.17*(grain-.5)*clarity+.09*stria-.12*corner;
    gingiva+=vec3(.07,.033,.027)*papilla*oralBell((scallop-.14)*6.);
    gingiva=mix(gingiva,vec3(.44,.274,.153),.68*(1.-papilla));
    gingiva+=vec3(.09,.058,.046)*window+.09*wet;
    float meniscus=oralBell((scallop-.35-.02*stria)*23.);
    gingiva+=vec3(.39,.34,.29)*meniscus*(.39+window)*smoothstep(.35,.72,grain);
    if(oralFine) {
      float posterior=smoothstep(3.,4.,toothNo);
      float incisal=below*(1.-posterior);
      float axial=clamp(h/max(6.,enamelSurface.y),0.,1.);
      float cheek=enamelSurface.x;
      float back=1.-smoothstep(-.8,.1,cheek);
      float cheekFacing=smoothstep(-.1,.76,cheek);
      float occlusal=1.-smoothstep(.05,.36,axial);
      float ridge=fissure(vec2(u,cheek),seed)*occlusal*posterior;
      float lateral=u*sign(ordinal);
      float tilt=.043*seed+.043*lateral;
      float column=clamp(.50+.445*lateral+tilt*axial,.0,1.);
      // Each posterior field starts at the cusp. The reference only
      // shows the upper third of the lower crowns above the wet lip.
      float band=mix(clamp(toothNo-4.,0.,3.),clamp(toothNo,4.,6.),below);
      float tileNo=toothNo<3.5?9.:floor(band+.5);
      vec2 coord=vec2(column,axial*mix(1.08,2.56,below)-.32*axial*incisal);
      coord.y+=.052*(1.-cheek)+tilt;
      vec2 pixel=vec2(1./80.,1./800.);
      vec2 baseTile=vec2(.5,tileNo*80.+.5);
      vec4 pigment=texture2D(molarField,(baseTile+79.*clamp(coord,0.,1.))*pixel);
      vec2 drift=.096*vec2(r.x+.12*seed,r.y-.07)+.013*vec2(stria,ripples);
      vec2 highlight=coord+drift;
      float drop=texture2D(molarField,(baseTile+79.*clamp(highlight,0.,1.))*pixel).a;
      // The field ends at the corners of each crown. Keep the moving
      // highlight inside its photographed region on an oblique view.
      vec2 end=abs(highlight-.5);
      drop*=1.-smoothstep(.42,.51,max(end.x,end.y));
      vec2 dome=clamp(vec2(column,.68-.68*cheek),0.,1.);
      vec3 palatal=texture2D(molarField,(vec2(.5,560.5)+79.*dome)*pixel).rgb;
      vec3 lateralTone=pow(pigment.rgb,vec3(2.2));
      // Correct illumination falloff already present in the photograph.
      // Retain its local pigment, chips and hairline stains.
      lateralTone*=1.+.22*smoothstep(4.,6.,toothNo)+.41*smoothstep(6.,7.,toothNo);
      // Restore the ivory base colour under reflected window light.
      // Otherwise premolars repeat the white specular in diffuse shadow.
      vec3 ivory=vec3(.83,.56,.33)*(.91+.09*seed-.19*axial);
      lateralTone=mix(lateralTone,ivory,.23+.17*pigment.a);
      vec3 body=mix(dentin,lateralTone,mix(.24*incisal,.92,posterior));
      vec3 rear=mix(body,pow(palatal,vec3(2.2)),.51*back);
      body=mix(body,rear,posterior*occlusal);
      body*=mix(vec3(1.),vec3(.56,.34,.19),ridge);
      body*=1.+.071*stria+.083*(grain-.5)*clarity;
      float girdle=smoothstep(.56,.98,abs(u));
      float throat=mix(1.,.63,back)*(1.-.35*girdle);
      float relief=1.-.21*contact-.17*sideWall;
      vec3 detail=body*relief*throat*angle;
      // Small damp returns move across the face of the crown. Highlights
      // break over the grooves rather than spanning the crevices.
      float water=drop*(.34+.94*drop)*(.41+.65*window);
      float sideSpec=(.19*gloss+.12*wet.r+water)*(1.-.84*ridge);
      sideSpec*=1.-.69*girdle;
      detail+=vec3(1.,.93,.83)*sideSpec*(.14+.86*cheekFacing);
      detail*=vec3(1.08,.994,.91);
      enamel=mix(enamel,detail,posterior+.58*incisal);
      enamel*=1.-.33*girdle-.11*back;
      // The central lower teeth were lit like the upper ones despite
      // being behind the lower lip. Let its moving edge dim the neck.
      float wetLip=smoothstep(-4.,14.+.15*d,oralPoint.y-lip.z);
      float shadeBelow=(.73+.27*wetLip)*(1.-.18*smoothstep(.16,.59,axial));
      visibility*=mix(1.,shadeBelow,below);
      // Let the lateral faces catch light through an oblique opening.
      // Deep molars stay progressively darker, but retain warm bounce.
      float exposed=(.17+.83*aperture)*rimReach*(.42+.58*bounce);
      float decay=exp(-.019*max(0.,225.-bite.z));
      float escape=exposed*(.068+.76*decay)*(.86+.14*cheekFacing);
      // The lingual sides of the lower molars lie in the tongue's
      // cast shadow. Only soft reddish bounce reaches their back edges.
      float innerShade=below*(1.-smoothstep(127.,194.,bite.z));
      escape*=1.-.95*innerShade;
      visibility=mix(visibility,escape,posterior);
      // Light grazing the richer dentine on the inner cusps leaks onto
      // the palatal side. The opening is the only source of illumination.
      float inner=posterior*(1.-cheekFacing)*(.38+.62*occlusal)*aperture;
      enamel+=inner*pow(palatal,vec3(2.2))*.53;
      enamel+=inner*vec3(.29,.23,.17)*(1.-ridge)*(.19*window+.37*drop);
      // Warm multi-bounce return from cheek and gingiva. It is broader
      // than a specular highlight and falls off through the arcade.
      enamel+=posterior*vec3(.083,.036,.015)*(.62+.38*cheekFacing)*(1.-.53*girdle);
      // Upper cusps are normally in the shadow of the upper lip. When
      // he calls, warm light from the tongue reaches their biting faces.
      // Attenuate in the fissures and between crowns, keeping the distal
      // faces distinct even at a steep camera angle.
      float roof=(1.-below)*posterior*smoothstep(.16,.93,aperture);
      float slope=oralBell((cheek+.32+.15*u)*1.63);
      float lowCusp=roof*occlusal*(.13+.87*slope);
      float returnLight=(.51+.49*max(0.,-normal.y))*(1.-.79*ridge)*(1.-.72*girdle);
      enamel+=lowCusp*returnLight*(vec3(.21,.104,.047)+1.21*pow(palatal,vec3(2.2)));
      float film=oralBell((r.y+.41+.035*seed)*6.8)*oralBell((r.x-.23)*2.7);
      enamel+=vec3(.82,.69,.58)*lowCusp*returnLight*(.27*film+.24*drop);
      visibility*=1.-roof*(.28*ridge+.17*girdle);
      visibility*=1.-.22*posterior*back*(1.-occlusal);
      float smileRim=incisal*smoothstep(11.,28.,lip.z)*(1.-smoothstep(.04,.37,axial));
      enamel+=vec3(.136,.072,.031)*smileRim;
      float lowerEdge=oralBell((axial-.071)*18.);
      float nick=oralBell((lateral+.23-.19*seed)*7.);
      enamel+=incisal*lowerEdge*vec3(.083,.085,.079)*(.34+nick);
      enamel*=1.+incisal*(.075*stria-.09*nick*blade+.011*ripples+.10*(grain-.5)*clarity);
      enamel*=1.-.13*oralBell((axial-.93+.16*girdle)*7.);
      // The gumline follows the mild arch of the crown. Irregularity is
      // kept in rest coordinates to avoid swimming when laughing.
      vec2 localGum=vec2(.48+.43*lateral,(.64-scallop)*1.21);
      vec4 tissueSample=texture2D(molarField,(vec2(.5,640.5)+79.*clamp(localGum,0.,1.))*pixel);
      vec3 gumTint=pow(tissueSample.rgb,vec3(2.2));
      gingiva=mix(gingiva,gumTint,.48);
      gingiva*=1.+.21*stria+.25*(grain-.5)*clarity;
      gingiva+=vec3(.78,.65,.59)*tissueSample.a*(.37+.65*window);
      float line=scallop+.043*stria+.044*(grain-.5)*clarity;
      porcelain=smoothstep(.18,.69,line);
      crease=oralBell((line-.39)*9.);
      gingiva*=1.-.14*crease;
      gingiva+=vec3(.17,.11,.09)*oralBell((line-.25)*28.)*(.13+window);
      visibility*=1.-.72*innerShade*(1.-posterior);
    }
    vec3 toothLight=mix(gingiva,enamel,porcelain);
    toothLight*=1.-.16*crease;
    toothLight+=vec3(.134,.105,.09)*oralBell((scallop-.52)*14.)*window;
    outgoingLight=toothLight*visibility*vec3(1.15,1.06,1.01)+vec3(.004,.001,.0007);
  }
`
