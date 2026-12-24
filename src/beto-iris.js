import { DataTexture, LinearFilter, LinearMipmapLinearFilter } from 'three'
import { irisRef } from './beto-iris-ref.js'

// The first ring of exterior skin surrounding the GNM v4 socket. Both rows
// run from the tear duct to the temple. The mirrored side has the same order.
export const upper = [
  605, 1274, 1275, 1276, 1156, 1157, 1158, 1159, 1160, 1163, 1171, 1168, 1167, 1293, 1297,
]
export const lower = [
  622, 1044, 1045, 1052, 1053, 1184, 1183, 1182, 1181, 1179, 1180, 1301, 1299, 1300, 1298,
]
const rows = [...upper, ...lower]

// GNM neutral coordinates measured on the two margin rows above. These
// values move with the splat anchors through blinks and sideways glances.
export const detailLids = /* glsl */ `
  {
    float outerCorner=eye-2.;
    float vx=abs(outerCorner);
    float lidSide=front*(1.-smoothstep(31.,43.,vx));
    float rimTop=h-253.31+.01065*outerCorner*outerCorner+.29*sin(.43*eye+side);
    float rimBottom=230.12+.00604*(eye-5.)*(eye-5.)-h+.23*sin(.55*eye+.35*side);
    float lidTear=bell(eye+27.,7.7)*bell(h-237.7,6.)*front;
    float lidRoot=lidSide*bell(rimTop-.24,2.9);
    float lidRoll=lidSide*bell(rimBottom-.72,2.64);
    float lidArcLight=lidSide*bell(rimTop-4.2,3.1)*(1.-.54*blink);
    float hood=lidSide*bell(rimTop-10.8-.060*outerCorner,2.)*(1.-.56*blink);
    float crease=lidSide*bell(rimBottom-6.7+.046*eye,1.35);
    float scatter=lidSide*bell(rimBottom-5.,7.3);
    float steam=bell(rimBottom-.64,1.20)*lidSide*(1.-.56*blink);
    float moist=.48+.52*bell(eye-11.*side,9.);
    float rootHeight=282.+8.4*sin(2.82*clamp((a-33.)/122.,0.,1.))-5.*smoothstep(118.,158.,a);
    float underBrow=front*bell(h-rootHeight,9.9)*smoothstep(29.,50.,a)*(1.-smoothstep(123.,164.,a));
    rgb*=1.-.65*lidRoot+.065*hood-.18*crease-.21*underBrow;
    // The upper fold stretches out during a slow blink. Diffuse light
    // across that band without lightening the line where the lashes meet.
    float closed=lidSide*blink*smoothstep(2.,7.,rimTop)*(1.-smoothstep(14.,22.,rimTop));
    rgb=mix(rgb,vec3(.684,.458,.373)*(.89+.16*max(0.,key)),.45*closed);
    rgb+=vec3(.047,.024,.013)*lidArcLight;
    rgb+=vec3(.031,-.011,-.009)*scatter+vec3(.031,.003,.006)*lidRoll;
    rgb+=vec3(.052,.013,.011)*lidTear;
    glisten+=.048*steam*moist+.027*lidTear;
    chart.z*=1.+1.17*scatter+.89*lidArcLight+.72*underBrow;
  }
`

// In the neutral GNM face a narrow band of upper-lid skin expands over the
// pupil in a blink. Sample fine pigment from the adjacent temple instead
// of stretching the few rows in the open portrait along this entire path.
export const lidSkin = /* glsl */ `
  {
    float extent = smoothstep(156.,206.,p.z)*smoothstep(-38.,-22.,lidX)*
                   (1.-smoothstep(26.,42.,lidX))*(1.-smoothstep(.12,.82,gnmTissue.b));
    float a = lidX-1.8;
    float upper = p.y-253.45+.0121*a*a;
    float lower = 230.3+.0052*a*a-p.y;
    float lidBand = extent*smoothstep(-3.,.6,upper)*(1.-smoothstep(6.,18.,upper));
    float rimBand = extent*furrow(lower-1.35,2.4);
    float bunched = extent*furrow(lower-6.5+.04*a,1.8);
    float contact = extent*furrow(upper-.4,1.81);
    float fold = extent*furrow(upper-9.8-.079*a+.0022*a*a,1.58)*(1.-.84*blink);
    vec2 texel = grainUV + vec2(.056*side,-.072-.0021*upper);
    float stipple = texture2D(betoGrain,texel).r-128./255.;
    vec3 warm = vec3(.239,.100,.067)*(1.+.77*stipple)*(.79+.26*blink);
    diffuseColor.rgb=mix(diffuseColor.rgb,warm,lidBand*(.36+.59*blink));
    diffuseColor.rgb*=1.-.38*contact-.18*fold-.13*bunched;
    diffuseColor.rgb+=vec3(.063,.022,.020)*rimBand;
    detail.x+=lidBand*stipple*.66-.42*fold-.23*bunched+.17*rimBand;
    wetZone+=.54*rimBand+.13*contact;
  }
`

function followLids(eye) {
  const { uniforms } = eye.material
  const points = new Float32Array(rows.length * 3)
  uniforms.lidContour = { value: points }
  uniforms.liveContour = { value: false }
  const position = eye.parent?.children.find((obj) => obj.geometry?.attributes.gnmRest)?.geometry.attributes
    .position
  if (position?.count !== 17821) return
  const offset = uniforms.side.value < 0 ? 6128 : 0
  const { x, y, z } = eye.position
  // Sample in the same frame as the skin. Lids move with the rig but
  // remain in head space while each eyeball follows the fixation target.
  const before = eye.onBeforeRender
  eye.onBeforeRender = function (...args) {
    before.apply(this, args)
    if (!uniforms.gaussianIris.value) return
    for (let i = 0; i < rows.length; i++) {
      const j = rows[i] + offset
      points[3 * i] = (position.getX(j) - x) / 44.1
      points[3 * i + 1] = (position.getY(j) - y) / 44.1
      points[3 * i + 2] = (position.getZ(j) - z) / 44.1
    }
    uniforms.liveContour.value = true
  }
}

// The GNM eye is smaller than the original gaze rig. At the limits of
// counterrotation, ease the optical axis back toward the open part of the
// socket. Keep the same frame for refraction, limbus and reflected lamps.
const opticalAxis = /* glsl */ `
    socketRay=eyeToHead*eyeRay;
    if (gaussianIris) {
      vec3 cameraInHead = eyeToHead*normalize(-modelViewMatrix[3].xyz*normalMatrix);
      vec2 counter = eyeToHead[2].xy;
      vec2 follow = smoothstep(vec2(.14,.095),vec2(.66,.32),abs(cameraInHead.xy));
      vec2 returnToRest = follow*smoothstep(vec2(.001),vec2(.048),cameraInHead.xy*counter);
      float descent = detailIris ? .021 + (.015-.147*smoothstep(.33,.96,lids.z)) *
                                                    (1.-smoothstep(.17,.52,abs(counter.y))) : .021;
      vec3 z=normalize(vec3(-returnToRest*counter*vec2(.58,.72)-vec2(0.,descent),1.));
      vec3 x=normalize(vec3(z.z,0.,-z.x));
      mat3 opticalToEye=mat3(x,cross(z,x),z);
      globe=globe*opticalToEye;
      eyeRay=eyeRay*opticalToEye;
      viewAxis=normalize(normalMatrix*z);
    }
    `

const contour = /* glsl */ `
  uniform bool gaussianIris, liveContour, portraitIris;
  uniform bool detailIris;
  uniform sampler2D irisSamples;
  uniform mat3 eyeToHead;
  varying vec3 socketRay;
  uniform vec3 lidContour[${rows.length}];

  // Distance to the lid margin projected along this fragment's view ray.
  // Keep some depth separation so a folded-away corner cannot cast a
  // second highlight across the cornea as the coach turns in profile.
  float lidGap(int start, vec3 pos, vec3 V) {
    vec3 d = lidContour[start]-pos;
    vec3 a = d-.78*dot(d,V)*V;
    float dist2=1.;
    for (int i=1; i<${upper.length}; i++){
      d=lidContour[start+i]-pos;
      vec3 b=d-.78*dot(d,V)*V;
      vec3 dir=b-a;
      vec3 diff=a-dir*clamp(dot(a,dir)/max(.000001,dot(dir,dir)),0.,1.);
      dist2=min(dist2,dot(diff,diff));
      a=b;
    }
    return sqrt(dist2);
  }

  // Evaluate the nine neighbouring anisotropic Gaussians that contribute
  // to this refracted ray. Each eye has 2,048 pigment coefficients in
  // polar coordinates. Unwrap across the seam, never between eyes.
  vec3 irisField(vec2 p, float direction, float width) {
    ivec2 nearest = ivec2(floor(p+.5));
    vec4 sum=vec4(0.);
    float blur=min(.45,width*width*165.);
    for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++) {
      ivec2 id=nearest+ivec2(i,j);
      ivec2 address=ivec2(id.x & 127,clamp(id.y,0,15)+(direction>0.?16:0));
      vec3 value=texelFetch(irisSamples,address,0).rgb;
      vec2 d=p-vec2(id);
      d.x += .13*d.y*(value.r-.35);
      vec2 variance=vec2(.15,.309)+blur;
      float w=exp(-.5*dot(d,d/variance));
      sum+=w*vec4(value,1.);
    }
    return sum.rgb/sum.a;
  }
`

const margins = /* glsl */ `
    if (gaussianIris) {
      pupil *= detailIris ? .523 : .89;
      if(liveContour) {
        vec3 viewInHead = normalize(socketRay);
        top=h.y+lidGap(0,h,viewInHead);
        bottom=h.y-lidGap(${upper.length},h,viewInHead);
      } else {
        float arc = x-.073+.067*squint;
        bottom = -.346+.121*squint+(.222-.08*squint)*arc*arc;
        top = .165-.626*blink+.226*wide-.027*squint-(.453-.37*blink)*x*x;
        top -= .052*clamp(normalize(socketRay).y,-.4,.4);
      }
    }
    `

const stroma = /* glsl */ `
    if(gaussianIris){
      // Lighter hazel stroma behind the raised pupillary frill. Foreshorten
      // the recess seen through the cornea on the far side of the iris.
      vec2 oblique = ray.xy/max(.3,-ray.z);
      float inner = 1.-smoothstep(.16,.72,span);
      float falloff = smoothstep(.48,.98,span);
      float crypt = noise(flow*10.4+span*4.1+side*3.6);
      float frill = glint(span-.29-.21*(bands-.5)-.07*(crypt-.5),.081);
      vec3 edge = vec3(.046,.041,.035)*(.58+.42*bands);
      iris *= vec3(.93,1.09,1.28);
      iris += vec3(.021,.014,.006)*frill*(.45+.75*fibers);
      iris += edge*falloff*(.43+.37*crescent);
      iris *= 1.+.33*dot(oblique,radial)*(inner-falloff);
      iris *= 1.-.25*glint(r-pupil,.036);
      // Soft occlusion from the upper lashes and pink diffuse return
      // from the inner lid. Maintain brightness in the lower sclera.
      shadow = (.14+.86*smoothstep(.002,.31,upperGap))*
               (.59+.41*smoothstep(.005,.096,lowerGap));
      float socketShade=smoothstep(.06,.39,normalize(socketRay).y);
      white *= vec3(1.17,1.13,1.10)*(.93+.16*tint)*(1.-.48*socketShade);
      if(portraitIris){
        white*=vec3(1.26,1.25,1.21);
        iris*=vec3(1.19,1.14,1.09);
        shadow=mix(shadow,1.,.125*smoothstep(.018,.16,upperGap));
      }
      float capillary = n.y+.04*sin(n.x*16.+side)+.11*(tint-.5);
      float detail=glint(capillary+.12,.007)+.72*glint(capillary-.083,.006);
      white *= 1.-vec3(.016,.196,.17)*detail*smoothstep(.31,.56,abs(n.x));
      white += vec3(.049,.011,.008)*glint(lowerGap,.062);
    }
    `

// The pupil edge is independent of the photographed pigment. The radial
// coordinate shrinks as the pupil dilates. Fine fibres are synthesized
// only above the resolution of the two ~130-pixel source irises.
const detailField = /* glsl */ `
    if(detailIris) {
      float rho=clamp((r-pupil)/max(.1,.361-pupil),0.,1.);
      float phase=atan(uv.y,uv.x+.000001);
      float winding=(bands-.5)*.59*rho+.12*(fibers-.5);
      vec2 q=vec2(phase*20.371833+winding,16.11*rho-.23);
      vec3 reference=irisField(q,side,aa);
      vec3 pigmentRGB=pow((reference+.055)/1.055,vec3(2.4));
      float taper=1.-smoothstep(.006,.021,aa);
      float rind=glint(rho-.32-.16*(bands-.5)-.094*(fibers-.5),.058);
      float radialThread=noise(flow*98.+vec2(side*7.2,rho*4.)+fibers);
      float crypts=noise(flow*9.6+vec2(side*4.7,rho*2.2)+.46*fibers);
      float relief=1.+.27*(crypts-.5)+taper*((fibers-.5)*.26+(fine-.5)*.36)+
                   (1.-smoothstep(.004,.014,aa))*(radialThread-.5)*.42;
      vec3 tissuePigment=pigmentRGB*vec3(1.14,1.15,1.17)*relief;
      tissuePigment+=vec3(.017,.009,.003)*rind*(.38+.62*fibers);
      float outerLimbus=.36+.017*(bands-.5)+.012*taper*(fibers-.5);
      float border=glint(r-outerLimbus+.022,.026);
      tissuePigment*=1.-.48*border;
      tissuePigment*=.87+.24*crescent;
      tissuePigment+=vec3(.009,.009,.008)*glint(r-outerLimbus+.046,.051)*crescent;
      float pupilFringe=r-pupil+.006*taper*(fibers-.5);
      iris=mix(vec3(.0018,.00072,.00054),tissuePigment,
            smoothstep(-.005-aa,.009+aa,pupilFringe));
      rim=(1.-smoothstep(outerLimbus-.012-aa,outerLimbus+.014+aa,r))*
          smoothstep(.85,.889,point.z)*smoothstep(0.,.005,d);

      // Keep the soft blood return at both ends of the opening, with the
      // vein tree attached to the globe rather than the reflected light.
      float t=abs(x-.046);
      float blush=smoothstep(.37,.75,t);
      float scleraDepth=smoothstep(.03,.71,dot(n,toCamera));
      float arc=n.y+.059*sin(9.*n.x+side)+.12*(tint-.5);
      float veinlets=glint(arc+.135,.006)+.73*glint(arc+.13+.24*(abs(n.x)-.62),.004);
      float branch=n.x+.039*sin(8.*n.y+side)+.057*(noise(n.xy*29.)-.5);
      veinlets+=.77*glint(abs(branch)-.469-.17*n.y,.005)+.46*glint(abs(branch)-.47+.19*n.y,.004);
      vec3 sclera=mix(vec3(.485,.413,.362),vec3(.29,.15,.125),blush);
      sclera*=.6+.4*scleraDepth;
      sclera*=1.-vec3(.061,.40,.39)*veinlets*smoothstep(.32,.55,abs(n.x));
      sclera*=.93+.10*tint+.052*noise(n.xy*81.);
      white=mix(white,sclera,.82);
      white*=1.-.38*glint(r-outerLimbus-.005,.024);
      white+=vec3(.057,-.007,-.013)*glint(lowerGap,.048);
      shadow=(.065+.935*smoothstep(.002,.284,upperGap))*
             (.44+.56*smoothstep(.008,.119,lowerGap));
      shadow*=1.-.12*blush;
    }
`

const film = /* glsl */ `
    if (gaussianIris) {
      // A subdued return from below the mirror remains as the upper lid
      // eclipses the ceiling light. Keep it in the room's reflection frame.
      float nod = smoothstep(.048,.218,normalize(socketRay).y);
      vec2 low = spec.xy-vec2(-.198,-.407);
      low.y -= .11*low.x;
      float reflected = .228*strip(low,vec2(.084,.036))+.091*glint(length(low),.087);
      eye += shine*nod*vec3(.94,.963,1.)*reflected;

      float grazing = 1.-max(0.,dot(V,highlightN));
      float skylight = glint(spec.y-.21,.23)*smoothstep(-.21,.46,spec.z);
      float grating = .31+.69*smoothstep(.017,.067,abs(fract(5.*spec.x)-.5));
      float reflectedWall=glint(abs(spec.x)-.51,.21)*glint(spec.y-.083,.108);
      eye += visible*(.46+.54*corneal)*vec3(.72,.825,1.)*
          (.014*skylight*grating+.024*reflectedWall+grazing*grazing*.039);

      // Broken wet contact line and the crescent of reflected light
      // adjacent to the tear duct.
      if(portraitIris){
        eye+=visible*vec3(.031,.034,.04)*glint(spec.y-.14,.09)*glint(spec.x,.55);
      }
      float bead = glint(x+.436+.014*side,.047)+.52*glint(x-.267,.066);
      float flux=glint(lowerGap-.022-.005*wet,.011+.006*wet);
      float tearLine=flux*(.18+.62*noise(vec2(x*27.,side))+.33*bead);
      eye += openLid*(1.+.64*wet)*vec3(.103,.094,.089)*(tearLine+.18*pool);
      eye += openLid*shadow*rim*crescent*glint(span-.67,.189)
           *vec3(.030,.023,.014)*(.43+.57*bands);
      float cornerFold = smoothstep(.32,.66,nasal);
      eye *= 1.-vec3(.48,.62,.65)*cornerFold;
      eye *= 1.-.82*(1.-smoothstep(.033,.162,upperGap+lowerGap));
    }
    `

// Geometric reflection of the dressing-room panels on the tear film.
// Pane divisions, dust and glare remain in room space as the eyes scan.
const detailFilm = /* glsl */ `
    if(detailIris) {
      float fade=visible*smoothstep(.006,.047,lowerGap);
      float edgeFade=smoothstep(.032,.146,upperGap+lowerGap);
      float glazing=fade*(.09+.91*corneal)*smoothstep(.012,.36,spec.z);
      vec2 pane=spec.xy*vec2(.607,-2.35)+vec2(.505+.01*side,.884);
      pane.y+=.21*pane.x*(pane.x-1.);
      float panes=texture2D(irisSamples,pane).a*(1.-smoothstep(.47,.59,abs(pane.y-.5)));
      float hazy=.034*glint(length((pane-.5)*vec2(1.,.55)),.375);
      float shoulder=glint(spec.y-.201,.259)*smoothstep(-.10,.30,spec.z);
      float fresnel=1.-max(0.,dot(V,highlightN));
      float grid=.4+.6*smoothstep(.017,.071,abs(fract(4.75*spec.x)-.5));
      vec3 reflections=vec3(.77,.838,.94)*(hazy+.016*shoulder*grid);
      reflections+=vec3(.76,.82,.9)*(.71*panes*panes+.29*panes+.42*sidelight);
      reflections+=vec3(.037,.044,.057)*fresnel*fresnel;

      // Curve the moist line into the medial canthus. Its small specular
      // peaks follow the live lid contour even through an oblique blink.
      float medial=glint(nasal-.56,.10);
      float filmEdge=lowerGap-.028-.007*wet-.007*medial+.002*sin(x*18.+side);
      float lineSpec=glint(filmEdge,.008+.007*wet+.005*medial);
      float returnLight=glint(x+.391*side,.053)+.56*glint(x-.12*side,.084);
      float breakup=.086+.47*noise(vec2(46.*x,side))+.94*returnLight;
      vec3 lacrimal=vec3(.29,.268,.269)*lineSpec*breakup*(1.+wet*.67);
      lacrimal+=vec3(.42,.37,.35)*glint(lowerGap-.067,.013)*medial*noise(vec2(64.*x,side));
      vec3 wetBase=transmitted;
      float tissueFold=.72+.24*noise(vec2(27.*nasal,12.*h.y))-.19*glint(nasal-.54+.1*h.y,.022);
      wetBase=mix(wetBase,vec3(.244,.061,.050)*(.66+.34*shadow)*tissueFold,
                  smoothstep(.41,.63,nasal)*.88);
      float contact=smoothstep(.063,.15,upperGap)*(1.-smoothstep(.008,.046,lowerGap));
      wetBase=mix(wetBase,vec3(.52,.216,.175)*(.82+.18*tint),.89*contact);
      wetBase*=1.-.38*glint(upperGap-.016,.036);
      eye=wetBase*(.24+.76*edgeFade);
      eye+=glazing*reflections*(1.+.26*wet);
      eye+=openLid*edgeFade*lacrimal;
    }
`

function sampleMap() {
  const bytes = Uint8Array.from(atob(irisRef), (char) => char.charCodeAt(0))
  const map = new DataTexture(bytes, 128, 32)
  map.magFilter = LinearFilter
  map.minFilter = LinearMipmapLinearFilter
  map.generateMipmaps = true
  map.needsUpdate = true
  return map
}

// Install once after fitCoachEyes. A uniform switch keeps the same WebGL
// program when comparing the two GNM versions, even mid-blink.
export function fitGaussianEyes(eyes) {
  const switches = []
  let samples
  for (const eye of eyes) {
    const { material } = eye
    const { uniforms, fragmentShader } = material
    if (!uniforms.gaussianIris) {
      const gaps = 'float upperGap ='
      const eyeColor = 'vec3 eye = mix(white,iris,rim)'
      const output = 'gl_FragColor ='
      if (![gaps, eyeColor, 'float meniscus =', output].every((part) => fragmentShader.includes(part)))
        continue
      uniforms.gaussianIris = { value: false }
      uniforms.portraitIris = { value: false }
      uniforms.detailIris = { value: false }
      uniforms.irisSamples = { value: (samples ??= sampleMap()) }
      followLids(eye)
      material.vertexShader =
        'uniform bool gaussianIris, detailIris; uniform vec3 lids; varying vec3 socketRay;\n' +
        material.vertexShader.replace('gl_Position =', opticalAxis + 'gl_Position =')
      material.fragmentShader =
        contour +
        fragmentShader
          .replace(gaps, margins + gaps)
          .replace(eyeColor, stroma + detailField + eyeColor)
          .replace('vec3 V = normalize(viewRay);', 'vec3 transmitted=eye; vec3 V = normalize(viewRay);')
          .replace(output, film + detailFilm + output)
      material.needsUpdate = true
    }
    switches.push(uniforms)
  }
  return function setIris(enabled) {
    for (const u of switches) {
      u.gaussianIris.value = Boolean(enabled)
      u.portraitIris.value = enabled === 'retrato' || enabled === 'detalle'
      u.detailIris.value = enabled === 'detalle'
    }
  }
}
