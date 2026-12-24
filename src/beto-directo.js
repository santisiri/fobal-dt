// Volumen resolves both skin depth and colour from the fitted splats.
// Previous portraits use GNM for their depth-only pass.
// GNM also casts shadows. Only a screen resolve of
// the projected cloud writes skin colour, coverage and depth in the mirror.
import * as THREE from 'three'
import { volumeAttributes, cheekSite, cheekPixel } from './beto-volumen.js'
import { createComplexionMap } from './coach-complexion.js'
import { detailLids } from './beto-iris.js'
import { mouthVertex, mouthCommon, mouthAccum } from './beto-labios.js'
import { detailSite, detailPixel } from './beto-relieve.js'
import { earCommon, earMap, earPixel, earVertex } from './beto-orejas.js'
import { closureSite, closurePixel, lidMap, packLidTravel, animateLashes } from './beto-cierre.js'

const exposure = /* glsl */ `
  ${earCommon}
  attribute vec4 response, baseResponse, gesture;
  uniform sampler2D neutral, normals;
  uniform vec4 expressionL,expressionR;
  uniform bool profiles, nine, imageSkin, integralLight;
  uniform bool macroSkin, closeup;
  uniform vec2 aperture;
  varying vec4 lidSite;
  varying vec4 vermilion;
  varying vec4 wetSite;
  varying vec4 microSite;
  uniform float footprint;
  uniform vec4 gestureL,gestureR;
  varying vec3 chart;
  varying vec4 tissue;
  varying float glisten;
  vec3 fetchAt(sampler2D data, float id) {
    int i=int(id);
    return texelFetch(data,ivec2(i%128,i/128),0).xyz;
  }
  // The closed-eye photographs also captured unrelated changes in light
  // and pose. Localize their response in neutral head coordinates so a
  // moving lid cannot drag the mask over a different set of skin sites.
  vec4 gestureAt(vec3 p){
    vec4 ctrl=mix(gestureL,gestureR,smoothstep(-17.,17.,p.x-9.));
    vec2 orbit=vec2(abs(p.x-9.)-93.,p.y-242.)/vec2(44.,21.);
    ctrl.w*=smoothstep(157.,197.,p.z)*(1.-smoothstep(.48,1.96,dot(orbit,orbit)));
    return ctrl;
  }
  ${volumeAttributes}
  float bell(float d,float w) {d/=w;return exp(-d*d);}
  vec3 expose(vec3 centre, vec2 local) {
    vec3 A=fetchAt(neutral,anchors.x);
    vec3 E=fetchAt(neutral,anchors.y)-A,F=fetchAt(neutral,anchors.z)-A;
    vec3 p=A+E*bary.x+F*bary.y;
    vec3 site=p+E*dot(local,axes.xz)+F*dot(local,axes.yw);
    float azimuth=atan(site.x-9.,site.z);
    float angle=azimuth-.33*sign(azimuth)*max(0.,abs(azimuth)-1.25);
    vec3 N=fetchAt(normals,anchors.x)*(1.-bary.x-bary.y)+
      fetchAt(normals,anchors.y)*bary.x+fetchAt(normals,anchors.z)*bary.y;
    N=normalize(normalMatrix*N);
    vec3 V=normalize(-centre);
    vec3 viewHead=normalize(V*normalMatrix);
    float side=sign(p.x-9.),a=abs(p.x-9.),h=p.y,z=p.z;
    vec4 motion=mix(expressionL,expressionR,smoothstep(-17.,17.,p.x-9.));
    float smile=motion.x,knit=motion.y,blink=motion.z,call=motion.w;
    float yaw=smoothstep(.08,.79,side*viewHead.x);
    float turnX=0.;
    float oldYaw=0.;
    if(profiles) {
      // The calibrated photos have one viewing axis per pose. Reading
      // an individual ray here made one cheek react while still frontal.
      vec3 pivot=(modelViewMatrix*vec4(9.,154.,148.,1.)).xyz;
      vec3 gaze=normalize(-pivot*normalMatrix);
      // Stop at the strongest photographed view on each side. Beyond
      // it, allow the silhouette and occlusions to change, not the pigment.
      float observed=side<0.?.241324:.037772;
      oldYaw=smoothstep(.025,.415,min(observed,side*gaze.x));
      float wide=side<0.?.741140:.817830;
      yaw=nine ? smoothstep(.21,.84,min(wide,side*gaze.x)) : oldYaw;
      if(imageSkin) yaw=smoothstep(.07,.86,side*gaze.x);
      turnX=side*gaze.x;
    }
    vec3 basis=(response.xyz-vec3(128./255.))*.5;
    float responseLuma=dot(basis,vec3(yaw,smile,max(knit,call)));
    if(imageSkin) {
      vec4 gates=gestureAt(p);
      vec4 extra=(gesture-vec4(128./255.))*.5;
      responseLuma=dot(basis,vec3(yaw,smile,knit))+dot(extra,gates);
      responseLuma*=inversesqrt(1.+responseLuma*responseLuma*19.);
    } else if(profiles) {
      // Do not double the same crinkle on a simultaneous turn and shout.
      float outer=smoothstep(94.,160.,a);
      float mobile=smoothstep(30.,155.,z);
      float safety=mix(.088,.054,outer);
      float effort=max(knit,call*mix(.84,.57,outer));
      float laugh=smile*(1.-.58*outer*(1.-smoothstep(50.,141.,h)));
      float motionLuma=dot(basis.yz,vec2(laugh,effort));
      responseLuma=basis.x*yaw+motionLuma*mix(.20,1.,mobile);
      if(nine) {
        // The expanded field measured both high-yaw and expressive poses.
        // Follow it more closely where the two new cheek masks overlap.
        float measured=smoothstep(-35.,66.,z)*smoothstep(23.,97.,h);
        safety+=.048*yaw+.018*measured;
        responseLuma=mix(responseLuma,dot(basis,vec3(yaw,smile,max(knit,call))),.62*measured);
        responseLuma+=(oldYaw-yaw)*(baseResponse.x-128./255.)*.5;
      }
      responseLuma*=inversesqrt(1.+responseLuma*responseLuma/(safety*safety));
    }
    vec3 observed=pigment.rgb+vec3(responseLuma);
    #ifdef GAUSSIAN_VOLUME
    if(volumeActive){
      float profileWeight=smoothstep(.46,.88,turnX);
      float oblique=smoothstep(.04,.47,turnX)*(1.-smoothstep(.52,.87,turnX));
      float luma=volSpin.w*profileWeight+volColor.w*oblique+volumePose.w;
      float gain=.08;
      #ifdef FREE_FIELD
        if(freeActive){
          gain=.14;
          observed+=(.084*freeRim.rgb+vec3(.11*profileExpression))*(profileWeight+.47*oblique);
        }
      #endif
      observed+=gain*(volColor.rgb+vec3(luma));
      #ifdef FREE_FIELD
        if(freeActive){
          // The two profile lobes meet at x=9. At grazing incidence their
          // opposite exposure corrections can trace a second nose contour.
          // Keep each Gaussian's base pigment and feather the view residual
          // across the bridge. Neither depth nor the nostril mask changes.
          float bridge=(1.-smoothstep(4.,25.,a))*smoothstep(96.,132.,h)
                     *(1.-smoothstep(224.,274.,h))*smoothstep(148.,204.,z);
          observed=mix(observed,pigment.rgb,bridge*smoothstep(.27,.83,abs(turnX)));
        }
      #endif
    }
    #endif
    vec3 rgb=observed;
    float front=smoothstep(134.,217.,z);
    float jaw=abs(p.x-15.);
    float velvet=front*(1.-smoothstep(82.,116.,jaw))*(1.-smoothstep(91.,115.,h));
    float eye=a-91.,orbit=bell(eye,49.)*bell(h-246.,35.)*front;
    float nose=bell(a,57.)*bell(h-157.,55.);
    chart=vec3(.5+.279*angle,clamp((h+48.)*.002,.014,.98)+(site.y-h)*.002,
      (1.-.51*orbit-.45*velvet)*smoothstep(-114.,-32.,h));
    // Gradual side fill and grazing sheen over the measured flash exposure.
    vec3 K=normalize(vec3(-.68,1.,1.26)), FILL=normalize(vec3(.95,.32,.76));
    float key=dot(N,K), fill=dot(N,FILL), facing=max(dot(N,V),0.);
    float rim=pow(max(0.,dot(N,normalize(vec3(-.97,.38,-.29)))),2.);
    vec3 light=vec3(.618,.606,.626)+vec3(.277,.241,.213)*key+vec3(.105,.148,.203)*fill;
    light+=rim*vec3(.302,.212,.129);
    float lobe=pow(max(0.,dot(N,normalize(V+K))),26.);
    float fresh=pow(max(0.,dot(N,normalize(V+FILL))),45.);
    float sheen=(.058+.018*nose)*(lobe+.56*fresh)*(1.-.74*velvet);
    glisten=0.;
    light+=vec3(.065,.025,.004)*max(0.,-N.x)*max(0.,key+.31);
    light-=vec3(.075,.053,.022)*max(0.,N.x);
    light+=vec3(.127,.058,.019)*rim;
    float fuzz=(1.-facing)*(1.-facing)*smoothstep(92.,169.,a)*front;
    if(profiles) {
      // Reduce the second light already baked into the photographed side.
      // A soft grazing rim keeps the shadowed jaw legible during the turn.
      float curve=smoothstep(91.,174.,a)*smoothstep(-55.,89.,h);
      float wrap=curve*smoothstep(-130.,-95.,z);
      light-=vec3(.127,.058,.019)*rim;
      light-=vec3(.033,.012,.002)*max(0.,-N.x)*max(0.,key+.31);
      light+=vec3(.038,.026,.011)*max(0.,N.x);
      light=mix(light,vec3(.938,.918,.921),.09+.16*wrap);
      if(nine) {
        float measured=wrap*(.28+.72*yaw);
        light=mix(light,vec3(.909,.887,.894),measured*.20);
        chart.z*=1.-measured*.28;
      }
      sheen*=.76-.24*wrap;
      fuzz*=.52;
    }
    rgb=rgb*light+sheen+fuzz*vec3(.048,.035,.026);
    // Shadow in the nose, the lip roll and the folded upper lid. All these
    // tests use neutral coordinates, so they follow the same small piece
    // of tissue when the jaw or either eye moves independently.
    float nostril=bell(jaw-23.,14.)*bell(h-123.,9.)*smoothstep(214.,249.,z)*(1.-smoothstep(269.,296.,z));
    float cavity=bell(jaw-23.,12.)*bell(h-127.,9.)*(1.-smoothstep(277.,295.,z))*front;
    float ala=bell(jaw-46.+.17*(h-133.),4.2)*bell(h-135.,17.)*front;
    float septum=bell(jaw,41.)*bell(h-116.,8.)*front;
    rgb*=1.-.22*septum-.17*ala;
    float lip=(1.-smoothstep(62.,80.,jaw))*bell(h-47.,13.)*smoothstep(177.,244.,z);
    float recess=lip*(1.-smoothstep(248.,273.,z));
    float mouth=h-48.+.0010*jaw*jaw;
    float wet=(1.-smoothstep(52.,78.,jaw))*bell(mouth+7.,8.1)*smoothstep(254.,275.,z);
    float jawStubble=(1.-smoothstep(29.,141.,h))*smoothstep(65.,122.,a)*smoothstep(0.,120.,z);
    tissue=vec4(wet,lip,site.x+.003*mouth*(site.x-15.)+.65*sin(.29*site.x+.085*site.y),jawStubble);
    float oil=bell(a,90.)*bell(h-367.,64.);
    chart.z*=1.+.56*nose+.35*oil+.23*jawStubble;
    rgb*=1.-vec3(.103,.063,.046)*jawStubble;
    rgb+=vec3(.042,.031,.024)*wet*max(0.,key);
    rgb-=vec3(.046,.033,.032)*lip*bell(mouth,2.7);
    float socket=front*bell(eye,49.)*bell(h-241.,25.);
    rgb+=vec3(.039,.022,.017)*socket;
    float upper=h-253.+.0118*(eye-1.)*(eye-1.);
    float lower=230.6+.0052*eye*eye-h;
    float lid=front*(1.-smoothstep(29.,43.,abs(eye)));
    float contact=lid*bell(upper,1.95);
    float water=lid*bell(lower-.9,2.);
    float fold=lid*bell(upper-10.-.056*eye,2.);
    float crowd=front*smile*smoothstep(122.,143.,a)*(1.-smoothstep(164.,186.,a));
    float d=a-130., f=h-243.+.003*d*d+sin(.13*d);
    float rays=crowd*(bell(f-.3*d-3.,1.7)+bell(f+.15*d+4.,1.52)+bell(f+.51*d+9.,1.65));
    float cheekLine=jaw-84.+.42*(h-75.)+.0022*(h-75.)*(h-75.)+.75*sin(.16*h+side);
    float groove=front*bell(cheekLine,3.6)*bell(h-94.,46.);
    rgb+=.023*front*bell(cheekLine+5.,4.)*bell(h-90.,48.);
    float tension=front*knit*bell(a-13.-.13*(h-287.),3.7)*bell(h-295.,29.);
    rgb*=1.-min(.94,1.02*nostril+.63*cavity)-.78*recess;
    rgb+=vec3(.026,.012,.008)*orbit*blink;
    rgb*=1.-.084*orbit-.097*bell(eye,53.)*bell(h-277.,17.)*front;
    rgb*=1.-.18*bell(jaw-35.,24.)*bell(h-70.,8.)*front;
    float wrinkles=nine ? mix(.61,.39,yaw) : (profiles?.64:1.);
    if(imageSkin) wrinkles=.23;
    rgb*=1.-.39*contact-.21*fold*(1.-.82*blink)-wrinkles*(.21*rays+.22*tension+groove*(.087+.21*max(smile,call)));
    float lidArc=front*bell(eye,42.)*bell(lower-6.+.031*eye,2.);
    float pad=front*bell(eye,38.)*bell(lower-3.4+.031*eye,1.8);
    float bag=front*bell(eye-1.,46.)*bell(h-211.-.0061*eye*eye,2.21);
    float furrow=front*bell(eye,40.)*bell(h-201.-.0083*eye*eye,1.85);
    float browShade=front*bell(eye,65.)*bell(h-284.+.0013*eye*eye,18.);
    rgb*=1.-wrinkles*(.128*lidArc+.114*bag+.073*furrow)-.09*browShade;
    rgb+=water*vec3(.096,.046,.038)+lip*vec3(.026,.017,.021)+pad*.034;
    float fan=front*bell(a-148.,27.)*smoothstep(121.,144.,a);
    float raysRest=fan*(bell(f-.27*d-2.,1.43)+bell(f+.16*d+4.,1.5)+bell(f+.55*d+10.,1.43));
    rgb*=1.-.12*wrinkles*raysRest;
    float sidewall=bell(jaw-41.,22.)*bell(h-183.,59.)*front;
    rgb*=1.-.045*sidewall;
    rgb+=vec3(.023,.012,.014)*front*bell(a-122.,43.)*bell(h-175.,34.);
    float chin=front*bell(jaw,81.)*bell(h+50.,46.);
    float roots=front*bell(jaw-44.,53.)*bell(h-85.+.002*jaw*jaw,13.);
    rgb*=1.-.19*chin-.19*roots;
    rgb+=.06*front*bell(jaw-23.,39.)*bell(h-35.,6.)*max(0.,key);
    // Tragus, underside of the chin and short penumbra on the throat.
    float ear=smoothstep(181.,213.,a)*(1.-smoothstep(0.,26.,z));
    float hinge=bell(h-78.+.16*z,16.)*bell(z+24.,36.);
    float pinna=ear*(.27*bell(z+17.,16.)*bell(h-156.,21.)+.19*bell(z-3.,7.)*bell(h-151.,55.));
    float low=1.-smoothstep(-65.,22.,h);
    float neck=low*(1.-smoothstep(136.,216.,z));
    float tuck=bell(h+71.+.23*(z-98.),24.)*smoothstep(15.,92.,z)*(1.-smoothstep(159.,215.,z));
    float under=bell(h+28.+.42*(z-66.),24.)*bell(z-70.,78.);
    float root=smoothstep(341.,421.,h)*(1.-ear);
    float rear=1.-smoothstep(-120.,82.,z);
    chart.z*=1.-.58*ear-.28*velvet;
    float keel=ear*(.26*bell(z+15.,15.)*bell(h-164.,17.)+.13*bell(z+21.,32.)*bell(h-110.+.34*z,8.));
    float earLobe=ear*bell(h-106.,16.)*bell(z+39.,32.);
    rgb*=1.-.32*hinge-pinna-.27*neck-.26*tuck-.22*under-.34*root-.12*rear-keel;
    float cartilage=ear*bell(z+28.+.19*(h-180.),8.5)*bell(h-176.,38.);
    rgb+=vec3(.056,.039,.027)*cartilage;
    float lash=bell(eye,38.)*bell(h-252.+.0082*eye*eye,1.46)*front;
    rgb*=1.-.155*lash;
    float inner=bell(eye+36.,12.)*bell(h-237.,7.)*front;
    rgb+=vec3(.045,.017,.023)*inner;
    float wetRim=bell(lower-.89,1.11)*lid;
    rgb+=vec3(.09,.072,.063)*wetRim*(1.-.7*blink);
    rgb+=vec3(.059,.035,.017)*earLobe;
    if(profiles){
      float turn=smoothstep(.13,.83,abs(viewHead.x));
      float auricle=ear*smoothstep(60.,96.,h)*(1.-smoothstep(222.,261.,h));
      float rimSoft=bell(h-211.+.017*(z+46.)*(z+46.),7.2)*bell(z+46.,41.);
      float foldSoft=bell(z+49.-.102*(h-145.),6.8)*bell(h-168.,43.);
      float cup=bell(z+31.,21.)*bell(h-157.,32.);
      rgb*=1.+turn*auricle*(.096*rimSoft+.097*foldSoft-.19*cup);
      rgb+=auricle*vec3(.029,.004,.003)*max(rim,1.-facing);
      chart.z*=.85+auricle*.68;
      if(nine) {
        // The strip over the mirror is fixed in camera space. Its broad
        // reflection traverses the face instead of turning with the photo.
        vec3 H=normalize(V+K);
        float strip=bell(N.x-H.x,.29)*bell(N.y-H.y,.105)*smoothstep(.58,.97,dot(N,H));
        float highCheek=bell(h-182.,46.)*bell(a-114.,64.)*smoothstep(80.,191.,z);
        float film=.28+.45*oil+.54*nose+.34*highCheek+.21*orbit;
        glisten=film*(.062*strip+.035*fresh+.022*lobe)*(1.-.76*velvet);
        // Keep the fold below the cheekbone and beard roots attached to
        // their neutral sites while the measured pigment changes with yaw.
        float hollow=bell(h-106.-.29*(a-115.),60.)*bell(a-157.,49.)*smoothstep(-18.,90.,z);
        rgb*=1.-.073*hollow-.076*roots-.074*chin-.057*keel;
        rgb+=vec3(.027,.006,-.003)*highCheek;
        rgb+=auricle*vec3(.038,.012,.005)*(1.-facing+.34*rimSoft);
        float skin=smoothstep(-88.,35.,h)*(1.-.77*velvet);
        rgb+=skin*.102*(rgb-vec3(.61,.425,.349));
      }
    }
    if(imageSkin) {
      // Preserve the studio lighting in the calibrated region. On the rim
      // of the ear and the lip roll some views are occluded. Ease back
      // into the local cartilage and contact shadows on the same splats.
      float mask=smoothstep(-54.,60.,h)*(1.-smoothstep(330.,410.,h));
      float shade=1.-min(.83,.82*nostril+.43*cavity)-.81*recess;
      shade*=1.-.33*contact-.13*fold*(1.-.8*blink)-.12*lash;
      shade*=1.-.095*orbit-.085*jawStubble-.20*root-.26*under-.17*ear*bell(z+31.,21.)*bell(h-157.,32.);
      vec3 calibrated=observed*mix(light,vec3(.971,.960,.958),.24)*shade;
      calibrated+=vec3(.065,.045,.034)*water+vec3(.025,.010,.004)*wet;
      calibrated+=sheen*.48;
      float roll=front*(1.-smoothstep(56.,81.,jaw))*bell(mouth,21.);
      rgb=mix(rgb,calibrated,(.23+.68*mask)*(1.-.73*ear-.46*roll));
      if(integralLight){
        // The trained view already contains most of the soft key light.
        // A second full normal-based light hardens the cheeks on a turn.
        float visible=smoothstep(-42.,139.,z)*(1.-.89*ear);
        float support=visible*smoothstep(-107.,-11.,h)*(1.-smoothstep(332.,398.,h));
        float residual=.29+.25*orbit+.16*roll+.17*nose;
        vec3 photo=observed*mix(vec3(.932,.919,.92),light,residual)*shade;
        photo+=vec3(.067,.044,.037)*water+vec3(.024,.011,.005)*wet+.25*sheen;
        float shadow=bell(jaw-72.+.46*(h-79.),13.)*bell(h-76.,53.);
        photo*=1.-(.033+.066*max(smile,call))*shadow;
        rgb=mix(rgb,photo,.87*support*(1.-.41*roll));
        glisten*=1.-.42*support;
      }
      float seal=bell(mouth+.65*sin(.154*jaw),2.45);
      float furrows=bell(mouth+9.,8.)*(1.-smoothstep(36.,70.,jaw));
      rgb*=1.-roll*(vec3(.115,.035,.105)+.29*seal+.11*bell(mouth+15.,4.));
      rgb+=roll*furrows*vec3(.038,.031,.022)*max(0.,key);
      chart.z*=.77+.59*ear+.92*roll;
      tissue.x+=.29*roll*furrows;
      glisten=.72*glisten+.055*roll*furrows*(fresh+lobe);
    }
    if (macroSkin) ${detailLids}
    ${detailSite}
    ${closureSite}
    ${mouthVertex}
    ${earVertex}
    ${cheekSite}
    #ifdef GAUSSIAN_VOLUME
    if(volumeActive){
      // Preserve the measured light on the temples and soften the abrupt
      // shadow of the jaw where the profile blends into the neck.
      float temple=bell(h-267.,79.)*bell(a-161.,52.)*smoothstep(28.,148.,z);
      float sideFill=smoothstep(62.,139.,a)*(1.-smoothstep(21.,167.,h))*smoothstep(-164.,-59.,h);
      sideFill*=smoothstep(-93.,36.,z)*(1.-smoothstep(118.,224.,z));
      float crest=bell(h-354.,57.)*(1.-smoothstep(95.,188.,a));
      rgb+=vec3(.059,.038,.021)*temple+vec3(.098,.061,.04)*sideFill+vec3(.043,.021,.009)*crest;
      chart.z+=.68*sideFill;
      float orbitReturn=bell(h-230.,19.)*bell(eye,51.)*front;
      rgb+=vec3(.032,.023,.019)*orbitReturn;
      #ifdef FREE_FIELD
        if(freeActive){
          // The profile exposures now include the falloff across the cheek.
          // Reduce the duplicate roughness and baked-in cavity darkening.
          float visibleCheek=smoothstep(72.,129.,a)*smoothstep(-22.,83.,z)
                            *(1.-smoothstep(202.,258.,h))*smoothstep(-88.,4.,h);
          float softLight=visibleCheek*(.26+.39*yaw);
          vec3 bounce=observed*vec3(.94,.922,.91)*(.938+.062*max(0.,key));
          rgb=mix(rgb,bounce,softLight);
          chart.z*=1.-.39*visibleCheek;
        }
      #endif
    }
    #endif
    rgb*=vec3(.957,.958,.971);
    return max(rgb,vec3(.006));
  }`
const accumulate = /* glsl */ `
  ${earCommon}
  #ifdef PROFILE_GRAIN
    varying vec4 cheekSite;
    uniform sampler2D cheekField;
  #endif
  uniform sampler2D earField;
  varying vec4 dye;
  varying float glisten;
  varying vec2 distanceToCentre;
  varying vec3 chart;
  varying vec4 tissue;
  uniform sampler2D relief,pores;
  uniform sampler2D microField;
  uniform bool hasMicro;
  varying vec4 microSite;
  varying vec4 vermilion;
  uniform bool macroSkin, closeup, hasLidSamples;
  uniform sampler2D lidField;
  varying vec4 lidSite;
  ${mouthCommon}
  void main(){
    float radius=dot(distanceToCentre,distanceToCentre);
    vec4 grain=texture2D(relief,chart.xy,-.44)-vec4(128./255.);
    float w=max(0.,exp(-.5*radius)-.0185);
    vec3 variation=vec3(.23*grain.a)-grain.r*vec3(.26,.31,.33)+grain.g*vec3(.14,-.10,-.142);
    vec4 fine=texture2D(pores,chart.xy*vec2(3.74,2.36),-.57)-vec4(128./255.);
    float reliefLight=.148*fine.x+.058*fine.y-.078*fine.z;
    variation+=vec3(reliefLight+.072*fine.w+.16*tissue.w*min(fine.w,0.));
    float column=tissue.z+3.6*grain.g+.6*fine.x;
    float flute=sin(1.49*column+sin(.74*column))+.55*sin(2.2*column+.76);
    float strip=1.-smoothstep(1.,2.35,fwidth(column));
    float moisture=tissue.x*(.035*flute*strip+.49*fine.x+.86*max(0.,fine.w-.063));
    variation+=tissue.y*.039*strip*flute;
    variation+=moisture;
    vec3 reflectance=vec3(.95,.955,1.)*glisten*clamp(1.+1.5*fine.x+.8*fine.w,.12,1.82);
    ${detailPixel}
    ${closurePixel}
    ${mouthAccum}
    vec3 lobeColor=dye.rgb*(1.+variation*chart.z)+dye.a*reflectance;
    ${cheekPixel}
    ${earPixel}
    gl_FragColor=vec4(lobeColor,dye.a)*w;
  }`

// Visibility comes from the nearest splats in Volumen, a proxy in older modes.
const compose = /* glsl */ `
  uniform sampler2D field,visibility;
  #ifdef GAUSSIAN_VOLUME
    uniform bool volumeActive;
  #endif
  uniform float scaleDensity;
  void main(){
    ivec2 px=ivec2(gl_FragCoord.xy);
    vec4 s=texelFetch(field,px,0);
    float mass=s.a/scaleDensity;
    if(mass<.008) discard;
    float z=texelFetch(visibility,px,0).x;
    float alpha=smoothstep(.008,.16,mass);
    if(z>=1.){
      // A footprint straddling the silhouette can be visible beyond the
      // last triangle. Keep its fractional coverage and nearest edge depth.
      alpha=smoothstep(.24,1.72,mass);
      #ifdef GAUSSIAN_VOLUME
        if(volumeActive) alpha=smoothstep(.035,.36,mass);
      #endif
      if(alpha<.01)discard;
      for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){
        ivec2 q=clamp(px+ivec2(i,j),ivec2(0),textureSize(visibility,0)-1);
        z=min(z,texelFetch(visibility,q,0).x);
      }
      if(z>=1.) discard;
    }
    gl_FragDepth=z;
    ivec2 limit=textureSize(field,0)-1;
    vec4 surround=texelFetch(field,min(px+ivec2(1,0),limit),0)+texelFetch(field,max(px-ivec2(1,0),ivec2(0)),0)
      +texelFetch(field,min(px+ivec2(0,1),limit),0)+texelFetch(field,max(px-ivec2(0,1),ivec2(0)),0);
    vec3 rgb=s.rgb/s.a;
    vec3 detail=rgb-surround.rgb/max(.0001,surround.a);
    rgb+=clamp(.81*detail,-.033,.033);
    gl_FragColor=vec4(clamp(rgb,0.,1.),alpha);
  }`

// Fine relief below the spatial resolution of the five JPG files.
// A repeatable, band-limited tile of shallow pits and tiny ridges. Its
// derivatives provide opposed lit and shadowed edges even on a flat cheek.
function microRelief() {
  const size = 512,
    mask = size - 1
  const data = new Uint8ClampedArray(size * size * 4)
  let state = 1983
  const noise = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296
  const index = (x, y) => (x & mask) + (y & mask) * size
  const height = Float32Array.from({ length: size * size }, () => noise() - 0.5)
  for (let i = 0; i < 12700; i++) {
    const u = noise() * size,
      v = noise() * size,
      r = 0.66 + noise() * 1.36
    for (let dy = -3; dy <= 3; dy++)
      for (let dx = -3; dx <= 3; dx++) {
        const x = Math.floor(u) + dx,
          y = Math.floor(v) + dy
        const d = ((x - u) ** 2 + 0.78 * (y - v) ** 2) / (r * r)
        height[index(x, y)] += 0.43 * Math.max(0, 1 - d * 0.46) - 2.25 * Math.max(0, 1 - d) ** 2
      }
  }
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const i = index(x, y)
      const dx = height[index(x + 1, y)] - height[index(x - 1, y)]
      const dy = height[index(x, y + 1)] - height[index(x, y - 1)]
      data[4 * i] = 128 + 58 * height[i]
      data[4 * i + 1] = 128 + 45 * dx
      data[4 * i + 2] = 128 + 45 * dy
      data[4 * i + 3] = 128 + 124 * (noise() - 0.5)
    }
  const tile = new THREE.DataTexture(new Uint8Array(data.buffer), size, size)
  tile.wrapS = tile.wrapT = THREE.RepeatWrapping
  tile.magFilter = THREE.LinearFilter
  tile.minFilter = THREE.LinearMipmapLinearFilter
  tile.generateMipmaps = true
  tile.needsUpdate = true
  return tile
}

// Profile corrections in head space. Derive once from neutral landmarks.
// Keep the lid seam, lip seam and the neck ring fixed. Each pose starts
// from GNM's freshly reset buffer, so the correction never accumulates.
function fitProfile(geometry) {
  const { gnmRest: rest, position, gnmRegion: region } = geometry.attributes
  const { smoothstep: rise } = THREE.MathUtils
  const bell = (d, w) => Math.exp(-((d / w) ** 2))
  const shifts = [],
    cheekPads = []
  for (const i of new Set(geometry.index.array.subarray(0, geometry.groups[0].count))) {
    if (region.getY(i) || region.getZ(i)) continue
    const x = rest.getX(i) - 9,
      y = rest.getY(i),
      z = rest.getZ(i),
      a = Math.abs(x)
    const cheek = bell(a - 144, 49) * bell(y - 113, 86) * rise(z, 77, 195)
    const bulb = bell(y - 157, 59) * bell(x - 6, 51) * rise(z, 253, 310)
    const chin = bell(y + 78, 23) * bell(a, 97) * rise(z, 140, 216)
    const jaw = bell(y - 8, 57) * bell(a - 142, 46) * rise(z, 36, 142)
    const dx = Math.sign(x) * (4.1 * cheek + 4.4 * jaw) + 0.066 * (x - 6) * bulb
    const dy = -2.5 * cheek - 4.3 * jaw - 4.5 * chin
    const dz = 6.7 * cheek + 5.9 * jaw - 13.8 * bulb + 2.2 * chin
    if (Math.abs(dx) + Math.abs(dy) + Math.abs(dz) > 0.01) shifts.push(3 * i, dx, dy, dz)
    // The broad neutral cheek and OpenXR's smile both add volume here.
    // Retain the rise of the malar pad and temper the duplicate forward
    // displacement. The correction is symmetric and independent of camera.
    const pad =
      bell(a - 135, 59) *
      bell(y - 105, 85) *
      rise(a, 67, 112) *
      rise(z, 110, 204) *
      (1 - rise(y, 162, 215)) *
      rise(y, -24, 34)
    if (pad > 0.0005) cheekPads.push(3 * i, Math.sign(x), pad)
  }
  return (profiles, left, right) => {
    const p = position.array
    for (let j = 0; j < shifts.length; j += 4) {
      const k = shifts[j]
      p[k] += shifts[j + 1]
      p[k + 1] += shifts[j + 2]
      p[k + 2] += shifts[j + 3]
    }
    if (profiles)
      for (let j = 0; j < cheekPads.length; j += 3) {
        const k = cheekPads[j],
          side = cheekPads[j + 1],
          w = cheekPads[j + 2]
        const lift = (side < 0 ? left : right).x
        p[k] -= side * w * (4.6 + 4.1 * lift)
        p[k + 2] -= w * (17.8 + 13.7 * lift)
      }
  }
}

export function createPortrait(face, geometry, legacy, target, vertex) {
  // Alias the base attribute already uploaded for A/B. It stays constant
  // when the fitted response is swapped, without another asset or copy.
  geometry.setAttribute('baseResponse', geometry.getAttribute('response'))
  const fit = fitProfile(face.geometry)
  const { gnmRest, normal } = face.geometry.attributes
  const makeTexture = () => {
    const rows = Math.ceil(gnmRest.count / 128)
    return new THREE.DataTexture(
      new Float32Array(128 * rows * 4),
      128,
      rows,
      THREE.RGBAFormat,
      THREE.FloatType,
    )
  }
  const neutral = makeTexture(),
    normals = makeTexture()
  function pack(texture, attr) {
    const out = texture.image.data
    for (let i = 0; i < attr.count; i++) {
      out[i * 4] = attr.getX(i)
      out[i * 4 + 1] = attr.getY(i)
      out[i * 4 + 2] = attr.getZ(i)
    }
    texture.needsUpdate = true
  }
  pack(neutral, gnmRest)
  packLidTravel(face.geometry, neutral.image.data, normals.image.data)
  const lipSide = face.geometry.userData.lipSide
  if (lipSide) {
    for (let i = 0; i < lipSide.length; i++) if (lipSide[i]) neutral.image.data[i * 4 + 3] = lipSide[i]
  }
  const left = new THREE.Vector4(0, 0, 0, 0),
    right = left.clone()
  const material = new THREE.ShaderMaterial({
    defines: { PORTRAIT: 1 },
    vertexShader: vertex(exposure),
    fragmentShader: accumulate,
    uniforms: {
      ...legacy.uniforms,
      profiles: { value: false },
      nine: { value: false },
      imageSkin: { value: false },
      integralLight: { value: false },
      macroSkin: { value: false },
      closeup: { value: false },
      fineSkin: { value: false },
      wetField: { value: null },
      hasEars: { value: false },
      earField: { value: null },
      aperture: { value: new THREE.Vector2() },
      lidField: { value: null },
      hasLidSamples: { value: false },
      microField: { value: null },
      hasMicro: { value: false },
      footprint: { value: 1 },
      gestureL: { value: new THREE.Vector4() },
      gestureR: { value: new THREE.Vector4() },
      neutral: { value: neutral },
      normals: { value: normals },
      relief: { value: createComplexionMap() },
      pores: { value: microRelief() },
      expressionL: { value: left },
      expressionR: { value: right },
    },
    transparent: true,
    depthTest: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
  })
  // Keep the group eligible for the light's shadow map. Neither the colour
  // nor the depth of the main framebuffer can be written by this material.
  const hidden = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false })
  const visibility = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType)
  target.depthTexture = visibility
  const display = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      uniforms: {
        field: { value: target.texture },
        visibility: { value: visibility },
        scaleDensity: legacy.uniforms.scaleDensity,
      },
      vertexShader: 'void main(){gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader: compose,
      depthTest: true,
      depthWrite: true,
      blending: THREE.CustomBlending,
      blendSrc: THREE.SrcAlphaFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
    }),
  )
  display.name = 'Beto · Retrato de gaussianas'
  display.frustumCulled = false
  display.visible = false
  display.raycast = () => {}
  face.add(display)
  const lashes = animateLashes(face, material.uniforms.closeup)
  return {
    geometry,
    material,
    display,
    hidden,
    setEarSamples(buffer) {
      const map = earMap(buffer)
      material.uniforms.earField.value?.dispose()
      material.uniforms.earField.value = map
      material.uniforms.hasEars.value = Boolean(map)
      return Boolean(map)
    },
    setLidSamples(buffer) {
      const map = lidMap(buffer)
      material.uniforms.lidField.value?.dispose()
      material.uniforms.lidField.value = map
      material.uniforms.hasLidSamples.value = Boolean(map)
    },
    setProfiles(enabled) {
      material.uniforms.profiles.value = enabled
    },
    setNine(enabled) {
      material.uniforms.nine.value = enabled
    },
    setImage(enabled) {
      material.uniforms.imageSkin.value = enabled
    },
    inspectFootprints(enabled) {
      material.uniforms.footprint.value = enabled ? 0.245 : 1
    },
    upload: () => pack(normals, normal),
    pose(p) {
      const unit = (v) => Math.min(1, Math.max(0, v || 0))
      for (const [side, value] of [
        ['Left', left],
        ['Right', right],
      ]) {
        value.set(
          unit(0.74 * unit(p['smile' + side]) + 0.43 * unit(p['squint' + side])),
          unit(-p['brow' + side]),
          unit(p['blink' + side]),
          unit(p.jaw),
        )
        if (material.uniforms.imageSkin.value)
          material.uniforms[side === 'Left' ? 'gestureL' : 'gestureR'].value.set(
            unit(p.jaw),
            Math.max(unit(p['brow' + side]), 0.66 * unit(p.browInner)),
            Math.max(unit(p.pucker), unit(p.funnel)),
            unit(p['blink' + side]),
          )
      }
      fit(material.uniforms.profiles.value, left, right)
      // Downward glances close the eyes even without blink tracking.
      const { position } = face.geometry.attributes
      const closure = (offset) =>
        unit((22 - position.getY(1158 + offset) + position.getY(1182 + offset)) / 26)
      const aperture = material.uniforms.aperture.value.set(closure(6128), closure(0))
      lashes(aperture.x, aperture.y)
    },
  }
}
