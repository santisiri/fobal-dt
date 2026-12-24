import {
  BufferAttribute,
  DataTexture,
  LinearFilter,
  MathUtils,
  Matrix4,
  Mesh,
  PlaneGeometry,
  RedFormat,
  ShaderMaterial,
  TextureLoader,
  Vector2,
  Vector3,
  Vector4,
} from 'three'
import { inflateSync } from 'three/addons/libs/fflate.module.js'
import { profileExposure } from './beto-extremos.js'
import {
  createHappyFlow,
  createHappyPose,
  happyPoseRanges,
  mouthFit,
  nodSourcePitch,
  portraitReference,
  reliefGrid,
  reliefPitch,
  reliefYaw,
} from './beto-happywan-pose.js'
import { createHappyDetail, happyDetailShader } from './beto-happywan-hd.js'
import { eyeFrame, eyeMotion, eyeRecovery, eyeShader, filmedEyes } from './beto-happywan-eyes.js'
import { lipCorners, mouthSkin, mouthEnvelope } from './beto-happywan-mouth.js'
import { mouthDrive, sealedPucker } from './beto-mouth-drive.js'
import { attachFit, decodeFit, fitCode, fitVertex, fitFragment } from './beto-emotion-fit.js'
import { bindCloud, loadCloud } from './beto-cloud.js'
import { cloudInputs, readMoments } from './beto-cloud-glsl.js'

const { clamp, smoothstep, radToDeg, degToRad } = MathUtils

// Both sides of the dissolve receive the same light in jacket space.
// Keep the contact shadow on the binding even when the shoulders move
// in the opposite direction to the chin.
const collarLight = `
float collarLight(vec2 point){
 float x=point.x-6.;
 float side=min(1.,abs(x)/215.);
 float zip=exp(-.0017*(x-9.)*(x-9.));
 float stand=smoothstep(118.,198.,abs(x));
 float rim=-150.+108.*pow(side,2.7)-28.*zip+35.*stand;
 float gap=point.y-rim;
 return 1.-.37*stand*(1.-smoothstep(-18.,49.,gap))
          -.105*(1.-smoothstep(-16.,91.,gap))
          -.105*(1.-smoothstep(-9.,21.,gap))-.045*side*side;
}
`

const vertexShader = `
#ifdef CLOUD_MAP
varying vec3 rigPosition;
varying vec2 gridPoint;
#endif
varying vec2 st, adjacent, jacketPoint;
varying float neckBlend;
uniform mat4 collarFit, toJacket;
attribute vec2 depths, flow;
attribute vec4 smileA, smileB;
varying float smileLight;
uniform vec2 interval;
uniform vec4 motion, turn;
uniform vec2 chin;
uniform vec4 cheek[2], contraction, orbit[2], brow, lids, gaze;
uniform vec4 tension[2], affect;
uniform float purse;
${fitCode}
${fitVertex}
${mouthSkin}
float muscle(vec2 d){
 return exp(-dot(d,d));
}
void main(){
 // The relief grid is fixed in between the two measured surfaces.
 // Follow each material point back to each exposure independently.
 vec2 grid=vec2(uv.x,1.-uv.y);
 vec2 delta=interval.y*flow/(3.*vec2(1248.,1664.));
 st=grid-interval.x*delta;
 adjacent=grid+(1.-interval.x)*delta;
 float relief=mix(depths.x,depths.y,interval.x);
 // The photographed contour determines the full silhouette. The collar
 // turns with the spine, but the neck absorbs most of the head tilt.
 vec2 pos=(uv-.5)*vec2(624.,832.);
 pos.y+=173.;
 vec2 root=pos;
 float skull=smoothstep(-160.,95.,pos.y);
 // The Gaussian take already moves the lip seam and teeth. Only transfer
 // the residual tension into the cheeks and the tip of the chin here.
 vec2 px=grid*vec2(1248.,1664.);
 vec2 jaw=px-chin+vec2(0.,52.);
 float beard=1.-smoothstep(.73,1.45,length(jaw/vec2(294.,188.)));
 float lowered=smoothstep(.0,.15,-motion.z);
 float tissue=measuredSkin();
 float push=tissue;
 // Move the same material point with its observed change in relief.
 // Keep projection small because the cheek rig carries the broad smile.
 pos.x+=.105*tissue*sin(turn.x);
 pos.y+=.13*tissue*sin(turn.y);
 // Signed displacements in quarter pixels and log exposure measured in
 // the same smile. Interpolate the light with the geometry of the sweep.
 vec4 flex=mix(smileA,smileB,interval.x);
 float strength=mix(contraction.x,contraction.y,.5+.5*flex.w);
 pos.xy+=flex.xy*vec2(.125,-.125)*strength;
 smileLight=flex.z*strength/255.;
 for(int i=0;i<2;i++){
   float grin=contraction[i];
   float blink=lids[i]*gaze[i+2];
   float speech=contraction.z*(1.-grin)*gaze[i+2];
   vec4 local=tension[i];
   if(grin+blink+abs(brow[i])+speech+dot(local,vec4(1.))+affect.x<.001)continue;
   float side=i==0 ? -1. : 1.;
   vec2 eye=px-orbit[i].xy;
   eye=vec2(eye.x/orbit[i].z,eye.y-eye.x*orbit[i].w);
   // The brow slides with the forehead. The lower eyelid rises with
   // the cheek while the outer corner creases, leaving the pupil free.
   float arch=muscle((eye+vec2(0.,96.))/vec2(131.,67.))*smoothstep(19.,69.,-eye.y);
   float lowerLid=muscle((eye-vec2(side*15.,32.))/vec2(107.,47.))*smoothstep(-9.,23.,eye.y);
   float crease=muscle((eye-vec2(side*91.,13.))/vec2(58.,44.));
   float upperLid=muscle((eye+vec2(0.,31.))/vec2(98.,43.))*smoothstep(8.,33.,-eye.y);
   float wink=max(0.,blink-lids[1-i]);
   pos.y+=arch*(12.*brow[i]-2.5*blink-4.5*grin-4.*wink);
   pos.y+=lowerLid*(5.4*grin+1.7*blink+3.*wink)+2.4*grin*crease-2.7*grin*upperLid;
   pos.x+=side*(2.9*grin*crease+arch*2.4*min(brow[i],0.));
   // Keep the inner brow independent of the tail. A lifted centre
   // and a drooping tail describe a different look from surprise.
   float medial=1.-smoothstep(-92.,45.,side*eye.x);
   float knit=max(0.,-brow[i])*(1.-affect.x);
   float worry=affect.x*gaze[i+2];
   float archLift=worry*(24.*medial-9.)-knit*(14.*medial-4.);
   pos.y+=arch*archLift;
   pos.x-=side*arch*(3.7*knit+1.9*worry)*medial;
   // Eye narrowing accompanies anger and effort even without a smile.
   // The upper lid opens on alarm, but a real blink takes precedence.
   pos.y+=lowerLid*4.5*local.x+upperLid*(5.8*local.y-3.7*local.x);
   float bridge=muscle((eye+vec2(side*110.,72.))/vec2(37.,70.));
   smileLight-=bridge*(.15*knit+.045*worry)+.065*crease*local.x;
   // Pull the near cheek with the nose and depress the lip corner
   // around the moving aperture. The hidden half fades behind the nose.
   vec2 corner=px-cheek[i].xy;
   float cornerPull=muscle(corner/vec2(76.,79.));
   float flare=muscle((corner+vec2(side*46.,134.))/vec2(66.,81.));
   pos.y+=9.*flare*local.z-13.5*cornerPull*local.w;
   pos.x+=side*(4.6*flare*local.z+1.7*cornerPull*local.w);
   smileLight-=.076*flare*local.z+.07*cornerPull*local.w;
   push+=6.*flare*local.z;
   vec2 malar=px-cheek[i].zw-vec2(side*47.,124.);
   float lift=muscle(malar/vec2(142.,113.))*grin*smoothstep(27.,88.,eye.y);
   pos.xy+=vec2(side*1.1,1.9)*lift;
   push+=17.*lift;
   // In the spoken take the cheek yields above the corner as the
   // lower jaw drops. Rounded vowels also pull the skin inward.
   vec2 buccal=px-cheek[i].xy-vec2(side*93.,-55.);
   float yieldCheek=speech*muscle(buccal/vec2(127.,139.));
   pos.xy-=vec2(side*(1.4+3.*contraction.w),5.8)*yieldCheek;
   push-=5.*yieldCheek;
 }
 oralPoint=px;
 if(affect.y>.001){
   vec2 seam=px-affect.zw;
   pos.y+=.11*seam.y*affect.y*muscle(seam/vec2(135.,59.));
 }
 // A closed pucker contracts the same piece of skin. Retain the
 // photographed seal until an actual vowel takes over the aperture.
 if(purse>.001){
   vec2 seam=px-affect.zw;
   float strength=purse*muscle(seam/vec2(156.,75.));
   pos.x+=strength*(6.*sin(turn.x)-.112*seam.x);
   push+=12.*strength;
 }
 if(acting.x>.001){
   vec2 delta=mouthSkinDelta(px-lip.xy);
   oralPoint+=delta;
   pos.xy+=vec2(.5,-.5)*delta;
 }
 float opening=contraction.z*muscle((px-chin)/vec2(219.,122.))*smoothstep(-162.,-36.,px.y-chin.y);
 pos.y-=22.*opening;
 push-=12.*opening;

 // Pivot at ear height, in source pixels. Transform the measured surface
 // to head space, nod about its own left-right axis, then turn it back
 // towards the requested heading. The texture, matte, lips and lids are
 // all bound to the same vertices and move through the same perspective.
 float dz=0.;
 if(abs(turn.y)+abs(turn.z)+abs(turn.w)>.00001){
   // The unobserved side of the jaw and the temples are a much
   // shallower surface than the falloff at the depth map boundary.
   float slope=.18*smoothstep(.0,.21,abs(turn.y));
   float z=mix(relief*560.,385.,slope);
   float diagonal=smoothstep(.025,.19,turn.y)*smoothstep(.01,.13,abs(turn.x+turn.z));
   // Stabilize the temple depth on both strokes of the nod. Keep the
   // measured profile depth and leave the level turn untouched.
   float frontalNod=smoothstep(.02,.145,abs(motion.z))*(1.-smoothstep(.37,.78,abs(turn.x+turn.z)));
   float flank=smoothstep(96.,465.,abs(pos.x*2.-sin(turn.x)*315.));
   float shell=mix(relief*560.,385.,.18)-185.;
   float safeDepth=185.+.5*(shell+sqrt(shell*shell+74.*74.));
   // Brow, nose and jaw depths in source pixels from the nod (64 to 96).
   float midline=331.+190.*smoothstep(615.,807.,px.y)-73.*smoothstep(824.,1180.,px.y);
   z=mix(z,mix(safeDepth,mix(midline,66.,flank),.69),frontalNod);
   vec3 v=vec3(pos.x*2.,(pos.y-184.)*2.,z+push);
   vec2 axis=vec2(cos(turn.x),sin(turn.x));
   vec2 local=mat2(axis.x,axis.y,-axis.y,axis.x)*v.xz;
   vec2 nod=vec2(cos(turn.y),sin(turn.y));
   vec2 lifted=mat2(nod.x,-nod.y,nod.y,nod.x)*vec2(v.y,local.y);
   vec2 dst=vec2(cos(turn.x+turn.z),sin(turn.x+turn.z));
   vec2 end=mat2(dst.x,-dst.y,dst.y,dst.x)*vec2(local.x,lifted.y);
   end.x-=17.*frontalNod*sin(turn.z)*flank;
   // Keep the underside of the chin with the jaw. The base of the
   // neck stays seated between the collar and the chain.
   float head=smoothstep(-247.,42.,pos.y);
   float mandible=max(head,beard*lowered);
   mandible=mix(mandible,smoothstep(-310.,23.,pos.y),diagonal);
   float lift=lifted.x-v.y+turn.w;
   // The highest visible hair is a rolling contour, not a fixed point
   // on the forehead. The nod track measures under 30 pixels of travel
   // there, even at full extension. Keep the sideways rotation intact.
   float crown=(1.-smoothstep(94.,526.,px.y-.00065*v.x*v.x))*axis.x*axis.x;
   // Preserve the lateral arc of the hair as the head rises. Damping
   // the full turn here would squeeze the far temple into the brow.
   float roll=nod.y*axis.y*v.x+(nod.x-1.)*axis.y*axis.y*v.y;
   float cap=(1.-smoothstep(5.,580.,px.y-.00015*v.x*v.x))*axis.x*axis.x;
   float vertical=-115.*turn.y*turn.y;
   lift=mix(mix(lift,vertical,crown),mix(lift,roll+vertical,cap),diagonal);
   pos.x+=.5*(end.x-v.x)*head;
   pos.y+=.5*lift*mandible;
   dz=(end.y-v.z)*.16*head;
 }
 // Re-evaluate the tilt pivot after nodding. Using the original height
 // here folds the jaw into the collar on a diagonal with a shoulder dip.
 float tilt=motion.x*smoothstep(-255.,90.,pos.y);
 vec2 p=mat2(cos(tilt),sin(tilt),-sin(tilt),cos(tilt))*(pos-vec2(0.,149.))+vec2(0.,149.);
 p.x+=skull*motion.y;
 p.y-=42.*(1.-smoothstep(-206.,-12.,pos.y))*(1.-beard*lowered);
 // Real depth against the jacket, chain, raised fingers and mirror.
 float depth=mix(139.,183.,skull)-smoothstep(100.,278.,abs(p.x))*88.;
 // The jaw can pass in front of the collar and gold chain during a
 // descending turn. Protect the photographed beard, not the neck behind it.
 depth+=dz+.15*push;
 depth=mix(depth,max(depth,201.),beard*lowered);
 // Only the part below the jaw follows the measured torso. At the zip
 // it is in jacket space, even when the head faces the camera straight on.
 float under=1.-smoothstep(-183.,45.,pos.y);
 // When the chin lifts during a turn, the bottom of the photographed
 // throat should not inherit that same arc inside the zip. Anchor it
 // in the undeformed frame, with a smooth transition up to the hyoid.
 float seat=.83*smoothstep(.025,.23,turn.y)*smoothstep(.1,.49,abs(sin(turn.x+turn.z)));
 under=mix(under,1.-smoothstep(-188.,15.,root.y),seat);
 float chinGuard=beard*(1.-smoothstep(6.,106.,px.y-chin.y));
 float join=under*(1.-chinGuard);
 vec4 face=vec4(p,depth,1.);
 root.y-=42.*(1.-smoothstep(-206.,-12.,root.y));
 vec2 anchor=mix(p,root,seat);
 // Tuck the nape inside the raised side of the jacket. Only the base
 // moves back behind the lining, leaving the jaw free above the zip.
 float tuck=smoothstep(15.,126.,-anchor.y);
 float rear=-anchor.x*sin(turn.x+turn.z);
 float nape=smoothstep(42.,165.,rear);
 // Carry the receding flank down and behind the lining even when
 // nodding forward. The roll pivot and front of the jaw stay free.
 float enter=smoothstep(5.,82.,rear)*smoothstep(-30.,93.,-anchor.y);
 anchor.x*=1.-.14*nape*tuck-.147*enter;
 anchor.y-=26.*enter;
 float neckDepth=140.-.00175*anchor.x*anchor.x-12.*tuck-74.*enter;
 vec4 base=collarFit*vec4(anchor,neckDepth,1.);
 vec4 seated=mix(face,base,join);
 neckBlend=join;
 jacketPoint=(toJacket*seated).xy;
 #ifdef CLOUD_MAP
 rigPosition=seated.xyz;
 gridPoint=grid;
 gl_Position=vec4(2.*grid.x-1.,1.-2.*uv.y,0.,1.);
 #else
 gl_Position=projectionMatrix*modelViewMatrix*seated;
 #endif
}`

const fragmentShader = `
#ifdef CLOUD_RESOLVE
${cloudInputs}
// The Gaussian pass reconstructs these material coordinates per pixel.
#undef varying
#define varying
#endif
${happyDetailShader}
${collarLight}
${fitCode}
${fitFragment}
varying vec2 st, adjacent, jacketPoint;
varying float neckBlend;
uniform vec2 interval;
uniform sampler2D image, matte, nextImage, nextMatte, expression;
uniform vec4 region, nextRegion, motion, acting, lip;
uniform vec4 seamFit;
uniform vec3 archDepth[2];
varying float smileLight;

uniform float profile;
const vec2 size=vec2(1248.,1664.);
${eyeShader}
${mouthEnvelope}
vec3 field(vec2 p){
  return texture2D(expression,vec2(p.x/size.x,1.-p.y/size.y)).rgb;
}
vec3 articulate(vec3 rgb){
  vec2 p=oralPoint;
  vec2 delta=p-lip.xy;
  vec2 mid=.5*(rims.xy+rims.zw);
  bool left=delta.x<mid.x;
  vec4 corner=left?corners[0]:corners[1];
  float w=mouthEnvelope(delta,corner,mid);
  vec2 adjust=(left?bias.xy:bias.zw)*smoothstep(.08,.98,abs(delta.x-mid.x)/max(49.,abs(corner.x-mid.x)));
  if(w<.001)return rgb;
  // One performance supplies both rows at every heading. The filmed
  // silhouette already hides the far corner. Foreshorten the exposed
  // arc between the lips, leaving the near corner and beard in place.
  vec2 registered=delta-adjust;
  float shade=0.;
  if(profile>.001){
    float gap=rims.w-rims.y;
    float row=(delta.y-rims.y)/max(1.,gap);
    float axis=mix(rims.x,rims.z,clamp(row,0.,1.));
    float outer=motion.w*(delta.x-axis);
    float open=smoothstep(5.,28.,gap);
    float band=1.-smoothstep(.34,1.14,abs(row-.5));
    // Native sweep pixels. The right-facing take exposes more enamel.
    float distal=profile*open*band*smoothstep(-102.,24.,outer);
    registered.x+=motion.w*distal*(motion.w>0.?14.:8.);
    // Follow each moving row in its own frame. Light falls off towards
    // the corner, behind the far incisors and where the lips touch enamel.
    vec3 arc=mix(archDepth[0],archDepth[1],smoothstep(.25,.75,row));
    float x=motion.w*(registered.x-axis);
    float back=smoothstep(.32,1.09,-x/arc.x);
    float hidden=smoothstep(-.04,1.,x/arc.y);
    float contact=smoothstep(.26,.6,abs(row-.5));
    shade=profile*open*band*(.17*back+.26*hidden*arc.z+.14*contact);
  }
  vec3 action=field(lip.zw+mat2(seamFit.z,-seamFit.w,seamFit.w,seamFit.z)*registered/seamFit.xy);
  float enamel=smoothstep(.21,.48,action.g)*(1.-smoothstep(.125,.216,action.r-action.g));
  action*=1.-shade*enamel*vec3(.87,1.,1.11);
  // The speaking take has a redder upper lip and a brighter lower lip
  // than the sweep. Match those two bands without tinting enamel or
  // darkening the cavity behind it.
  float pigment=smoothstep(.12,.26,action.r-action.g);
  float upper=1.-smoothstep(2.,17.,abs(delta.y-rims.y+12.));
  float lower=1.-smoothstep(5.,24.,abs(delta.y-rims.w-15.));
  float centerLip=1.-smoothstep(.45,.97,abs(delta.x-mid.x)/max(36.,abs(corner.x-mid.x)));
  action+=centerLip*pigment*(upper*vec3(-.034,.012,.016)-lower*vec3(.03,.046,.042));
  return mix(rgb,action,acting.x*w);
}
// Darkness and coverage together pick out the actual hair and jaw.
// A bare cut-out would leave a bright triangle just under the nape.
float occluder(sampler2D photo,sampler2D mask,vec4 area,vec2 at){
 at=clamp(at,vec2(.001),vec2(.999));
 float value=texture2D(photo,area.xy+area.zw*at).g;
 return texture2D(mask,at).r*(1.-smoothstep(.12,.50,value));
}
float occlusion(sampler2D photo,sampler2D mask,vec4 area,vec2 at){
 float shade=0.;
 for(int i=0;i<5;i++){
   float r=float(i)+.5;
   vec2 q=at-vec2(0.,r*14.)/size;
   vec2 dx=vec2(r*5.,0.)/size;
   shade+=occluder(photo,mask,area,q+dx)+occluder(photo,mask,area,q-dx);
 }
 return shade*.1;
}
void main(){
 #ifdef CLOUD_RESOLVE
 ${readMoments}
 #endif
 vec2 at=clamp(st,vec2(.001),vec2(.999));
 vec2 p=mix(st,adjacent,interval.x)*size;
 float alpha=texture2D(matte,at).r;
 if(p.y>=1595.) discard;
 vec2 other=clamp(adjacent,vec2(.001),vec2(.999));
 float blend=smoothstep(.0,1.,interval.x);
 float cover=blend>.0 ? texture2D(nextMatte,other).r : 0.;
 alpha=mix(alpha,cover,blend);
 float shadow=0.;
 if(alpha<.999 && p.y>1030. && abs(jacketPoint.x)<201. && jacketPoint.y<62.){
   shadow=occlusion(image,matte,region,at);
   if(blend>.0)shadow=mix(shadow,occlusion(nextImage,nextMatte,nextRegion,other),blend);
   // Only the original silhouette casts a shadow. The later dissolve
   // into the throat must not project the cut of the source garment.
   shadow*=(1.-alpha)*.41*smoothstep(1030.,1110.,p.y)*(1.-smoothstep(161.,201.,abs(jacketPoint.x)))
            *(1.-smoothstep(16.,62.,jacketPoint.y));
 }
 if(alpha<.004){
   if(shadow<.004)discard;
   gl_FragColor=vec4(0.,0.,0.,shadow);
   return;
 }
 if(acting.w>.5){
   vec2 shift=glance(p)/size;
   at-=shift;
   other-=shift;
 }
 vec3 rgb=texture2D(image,region.xy+region.zw*at).rgb;
 rgb=happyDetail(rgb,at,happyResidual,hasDetail.x);
 // Blend corresponding points only, using coverage at the hairline
 // and the far ear so that background pixels cannot bleed into them.
 if(blend>.0){
   vec3 b=texture2D(nextImage,nextRegion.xy+nextRegion.zw*other).rgb;
   b=happyDetail(b,other,nextResidual,hasDetail.y);
   rgb=mix(rgb,b,blend*cover/alpha);
 }
 // Only the hairline has grey studio spill. The soft edge at the
 // throat is clean skin, with both source collars masked before mixing.
 float spill=.61*(1.-alpha)*(1.-smoothstep(1140.,1260.,p.y));
 rgb=max(vec3(0.),(rgb-vec3(.518,.506,.506)*spill)/(1.-spill));
 #ifdef CLOUD_RESOLVE
 // The projected exposure restores high frequencies over the cloud's
 // view-dependent color. Reject disagreement at moving features.
 vec3 chroma=materialPoint.rgb-rgb;
 float confidence=(1.-smoothstep(.07,.30,length(chroma)))*alpha;
 rgb+=confidence*(.46*chroma-.34*dot(chroma,vec3(.24,.62,.14)));
 #endif
 // The real jacket and chain occlude the throat by depth.
 alpha*=1.-smoothstep(1310.,1520.,p.y)*neckBlend;
 alpha*=1.-smoothstep(1545.,1595.,p.y);
 alpha*=smoothstep(0.,5.,min(p.x,size.x-p.x));
 if(alpha<.004)discard;
 float contact=smoothstep(128.,187.,abs(jacketPoint.x-6.))*(1.-smoothstep(-13.,52.,jacketPoint.y));
 rgb*=mix(1.,collarLight(jacketPoint),max(neckBlend,contact));
 float shade=smileLight+tissueLight();
 if(abs(shade)>.0001)rgb*=exp(shade*vec3(.84,1.,1.05));
 if(acting.w>.5)rgb=eyelids(rgb,p);
 if(acting.x>.001)rgb=articulate(rgb);
 if(shadow>0.){
   float opacity=alpha+shadow;
   rgb*=alpha/opacity;
   alpha=opacity;
 }
 gl_FragColor=vec4(rgb,alpha);
}`

// Frame 108 exposes a broad, unobstructed throat with the chin raised.
// Unwrap the front and each flank separately from the jacket's motion.
export const throatFrame = 108
export function throatUV(x, y, z) {
  const angle = Math.atan2(x - 6, z + 28)
  const side = clamp(0.73 * (angle / 1.89) + 0.27 * ((x - 6) / 184), -1, 1)
  const row = clamp(-y, -35, 190)
  const u = 671 + 208 * side
  // Follow the curved area between chin and zip. Leave a margin for
  // the exposure kernel and keep v increasing even at either ear.
  const v = 1191 + 1.61 * row - 95 * side * side - 97 * smoothstep(row + 51 * side * side, 83, 230)
  return [u / 1248, v / 1664]
}

// This is an opaque depth surface for the chain and both sides of the zip.
export function createHappyNeck(throat, sheets, meta, detail) {
  const { columns, rows, frames } = meta
  const index = frames.indexOf(throatFrame)
  const cell = index % (columns * rows)
  // The body loft has only two rings between the chain and the ear.
  // Interpolate before tapering so a bend doesn't leave straight facets
  // across the enlarged silhouette. Original rings stay at the same height.
  const loft = throat.geometry.attributes.position
  let stride = 1
  while (loft.getY(stride) === loft.getY(0)) stride++
  const steps = 4
  const geo = new PlaneGeometry(1, 1, stride - 1, (loft.count / stride - 1) * steps)
  const { position, uv } = geo.attributes
  const point = new Vector3()
  const next = new Vector3()
  for (let i = 0; i < position.count; i++) {
    const ring = Math.floor(i / stride) / steps
    const from = Math.floor(ring) * stride + (i % stride)
    const to = Math.ceil(ring) * stride + (i % stride)
    point.fromBufferAttribute(loft, from).lerp(next.fromBufferAttribute(loft, to), ring % 1)
    const y = point.y
    const taper = 1 - 0.31 * smoothstep(y, -58, 114)
    // Keep the front behind the feathered film even over the two
    // tendons. The sides still meet the chain at the back of the zip.
    const x = 6 + (point.x - 6) * taper
    const depth = point.z * taper
    const z = depth - 15 - 39 * smoothstep(depth, 8, 135)
    position.setXYZ(i, x, y, z)
    uv.setXY(i, ...throatUV(x, y, z))
  }
  geo.computeVertexNormals()
  // Keep a fixed patch of the filmed throat in jacket space. During
  // counter-rotation it becomes visible between the moving jaw and zip.
  // A dedicated slot keeps pores still while the head changes frames.
  const pores = detail.slot()
  const ready = { value: 0 }
  detail.ready.then((ok) => {
    if (ok && pores.update(throatFrame)) ready.value = 1
  })
  const neck = new Mesh(
    geo,
    new ShaderMaterial({
      uniforms: {
        skin: { value: sheets[Math.floor(index / (columns * rows))] },
        pores: { value: pores.texture },
        ready,
        facing: { value: new Vector3() },
        tile: { value: new Vector4(cell % columns, Math.floor(cell / columns), columns, rows) },
      },
      vertexShader: `
      uniform sampler2D skin;
      uniform vec4 tile;
      uniform vec3 facing;
      varying vec3 exposure;
      varying float recess, underEar, lift;
      varying vec2 rest, at, grain;
      void main(){
        rest=position.xy;
        at=uv;
        recess=position.z;
        // Arc length, not projected width, sets the scale of the finest
        // skin detail. Use the same 2 master pixels per unit as the film.
        grain=vec2(310.*atan(position.x-6.,position.z+28.),-2.*position.y);
        // Estimate only the slowly varying light of the upturned take.
        // Interpolate it across the rings of the throat. Pores, stubble
        // and folds are still sampled at fragment resolution below.
        vec2 stepUV=vec2(11.,10.)/vec2(1248.,1664.);
        exposure=vec3(0.);
        for(int i=-1;i<=1;i++){
          for(int j=-1;j<=1;j++)
            exposure+=texture2D(skin,(tile.xy+uv+vec2(i,j)*stepUV)/tile.zw).rgb;
        }
        exposure/=9.;
        // When the chin lifts in a shallow turn, the photographed ear
        // retreats inside the rigid outline of the neck. Curve that flank
        // inward above the last link of the chain. Keep the UVs at rest.
        float side=sign(facing.x);
        float turn=abs(facing.x);
        lift=smoothstep(.12,.31,facing.y)*smoothstep(.03,.17,turn)
            *(1.-smoothstep(.32,.61,turn));
        underEar=lift*smoothstep(35.,132.,-side*(rest.x-6.));
        float bend=smoothstep(-34.,58.,rest.y)*(1.-smoothstep(31.,145.,rest.y));
        vec3 seated=position;
        seated.x+=side*30.*bend*underEar;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(seated,1.);
      }`,
      fragmentShader: `
      uniform sampler2D skin, pores;
      uniform float ready;
      uniform vec3 facing;
      uniform vec4 tile;
      varying vec3 exposure;
      varying float recess, underEar, lift;
      varying vec2 rest, at, grain;
      ${collarLight}
      void main(){
        vec3 tone=texture2D(skin,(tile.xy+at)/tile.zw).rgb;
        tone+=ready*(texture2D(pores,at).r-128./255.);
        float flank=smoothstep(25.,130.,abs(rest.x-6.));
        vec3 diffuse=mix(vec3(.794,.54,.435),exposure,.13);
        tone=diffuse+(tone-exposure)*mix(.96,.66,flank);
        // The unwrapped colour compresses near the edges of the filmed
        // collar. Restore the missing frequency from the same HD plane,
        // folding only the zero-mean residual inside the exposed throat.
        vec2 fold=1.-abs(2.*fract(grain/vec2(700.,360.)+.25)-1.);
        vec2 micro=(vec2(490.,1150.)+fold*vec2(350.,180.))/vec2(1248.,1664.);
        tone+=ready*(texture2D(pores,micro).r-128./255.)*1.17;
        float dx=(rest.x-6.-148.*facing.x)/96.;
        float jaw=exp(-dx*dx)*smoothstep(-209.,-40.,rest.y-46.*facing.y);
        float shade=1.-.23*jaw-.065*flank;
        // At a high three-quarter view the receding side can extend
        // beyond the edge of the photographed hair shadow.
        float nape=smoothstep(39.,131.,-(rest.x-6.)*facing.x);
        nape*=smoothstep(-133.,-21.,rest.y)*(1.-smoothstep(-64.,82.,recess));
        nape=max(nape,.65*underEar*smoothstep(-85.,80.,rest.y));
        shade*=1.-.55*nape;
        // The receding skin behind the chain falls into the dark lining.
        // Keep the front of the throat clear of this contact shadow.
        float rim=smoothstep(102.,175.,abs(rest.x-6.))*(1.-smoothstep(-21.,100.,recess));
        float lining=1.-smoothstep(-117.,-7.,rest.y);
        shade*=1.-lift*rim*(.24+.49*lining);
        gl_FragColor=vec4(tone*shade*collarLight(rest),1.);
      }`,
    }),
  )
  neck.name = 'Beto · cuello bajo la mandíbula'
  // The jacket already has a continuous lining from the nape to the zip.
  neck.visible = false
  return neck
}

// The same measured channels can come from the live tracker or from a
// registered performance. Never infer a mood from the head angle itself.
export function facialTension(pose, v, mouth, contraction, gaze, tension, affect) {
  const signal = (value) => smoothstep(value || 0, 0.08, 0.94)
  affect.set(signal(pose.browInner), signal(pose.press) * (1 - smoothstep(v.jaw, 0, 0.19)), ...mouth)
  for (let i = 0; i < 2; i++) {
    const exposed = gaze.getComponent(i + 2)
    const blink = i === 0 ? v.blinkL : v.blinkR
    const grin = contraction.getComponent(i)
    const narrow = signal(i === 0 ? pose.squintLeft : pose.squintRight)
    const frown = signal(i === 0 ? pose.frownLeft : pose.frownRight)
    tension[i]
      .set(
        narrow * (1 - grin) * (1 - blink),
        signal(pose.wide) * (1 - blink) * (1 - narrow),
        signal(pose.noseSneer),
        frown * (1 - grin) * (1 - 0.7 * v.jaw),
      )
      .multiplyScalar(exposed)
  }
}

export function decodeCheeks(bytes, meta) {
  const start = 32 + 2 * meta.frames.length
  const count = (reliefGrid.x + 1) * (reliefGrid.y + 1) * 4 * meta.frames.length
  if (bytes.length !== start + count) return null
  const source = Array.from(bytes.subarray(0, 32), (n) => n.toString(16).padStart(2, '0')).join('')
  if (
    source !== meta.source ||
    meta.frames.some((id, i) => id !== (bytes[32 + 2 * i] | (bytes[33 + 2 * i] << 8)))
  )
    return null
  return new Int8Array(bytes.buffer, bytes.byteOffset + start, count)
}

export async function loadHappy(renderer) {
  const dir = import.meta.env.BASE_URL + 'art/beto-happywan/'
  const meta = await fetch(dir + 'registro.json').then((r) => r.json())
  if (
    meta.version !== 1 ||
    meta.sheets.length !== 4 ||
    meta.columns !== 8 ||
    meta.rows !== 6 ||
    meta.alphaWidth !== 936 ||
    meta.alphaHeight !== 1248 ||
    meta.offsets.length !== 290 ||
    !happyPoseRanges.every(([a, b]) =>
      Array.from({ length: b - a + 1 }, (_, i) => a + i).every((n) => meta.frames.includes(n)),
    )
  )
    throw Error('Registro del recorte de Beto incompatible')
  const loader = new TextureLoader(),
    sheets = []
  let packets, depths, flow, smiles, fit, cloud
  try {
    const binary = async (file) => new Uint8Array(await fetch(dir + file).then((r) => r.arrayBuffer()))
    const [mattes, surface, cheeks, motion, trained, volume] = await Promise.all([
      binary('silueta.bin'),
      binary('relieve.bin'),
      binary('mejillas.bin')
        .then((bytes) => decodeCheeks(inflateSync(bytes), meta))
        .catch(() => null),
      binary('flujo.bin')
        .then(inflateSync)
        .catch(() => null),
      new URLSearchParams(location.search).get('ajuste') === '0'
        ? null
        : binary('actuaciones.bin')
            .then((bytes) => decodeFit(inflateSync(bytes), meta))
            .catch(() => null),
      loadCloud(renderer, dir, meta.source),
    ])
    packets = mattes
    depths = inflateSync(surface)
    flow = motion
    smiles = cheeks
    fit = trained
    cloud = volume
    if (depths.length !== meta.frames.length * (reliefGrid.x + 1) * (reliefGrid.y + 1))
      throw Error('El relieve no coincide con las vistas de Beto')
    if (packets.length !== meta.offsets.at(-1) || !meta.offsets.every((n, i, a) => !i || n > a[i - 1]))
      throw Error('La silueta de Beto está incompleta')
    if (crypto.subtle) {
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', packets))
      if (Array.from(digest, (x) => x.toString(16).padStart(2, '0')).join('') !== meta.mask)
        throw Error('El recorte no corresponde a la toma')
    }
    for (let i = 0; i < meta.sheets.length; i++) {
      const map = await loader.loadAsync(dir + 'giro-' + i + '.jpg')
      sheets.push(map)
      if (map.image.width !== meta.columns * meta.width || map.image.height !== meta.rows * meta.height)
        throw Error('Faltan posiciones del espejo')
      map.flipY = false
      map.generateMipmaps = false
      map.minFilter = map.magFilter = LinearFilter
    }
  } catch (error) {
    sheets.forEach((sheet) => sheet.dispose())
    throw error
  }
  return (sweep, field, canvas, rig) => {
    if (sweep.meta.sha256 !== meta.source) return null
    return bindHappy(sweep, field, canvas, meta, packets, sheets, depths, flow, smiles, fit, cloud, rig)
  }
}

function bindHappy(
  { meta: { track, fps }, movie },
  field,
  canvas,
  meta,
  packets,
  sheets,
  depths,
  flow,
  smiles,
  fit,
  cloud,
  rig,
) {
  const { alphaWidth, alphaHeight, offsets, frames, columns, rows } = meta
  let lookup
  if (flow) {
    try {
      lookup = createHappyFlow(flow, track, meta)
    } catch (e) {
      console.warn('Interpolación de HappyWan desactivada', e)
    }
  }
  const select = createHappyPose(track, portraitReference, lookup)
  const orbit = [new Vector4(), new Vector4()]
  const corners = [new Vector4(), new Vector4()]
  const cheek = [new Vector4(), new Vector4()]
  const contraction = new Vector4(0, 0, 0, 0)
  const tension = [new Vector4(), new Vector4()]
  const affect = new Vector4()
  const region = new Vector4(),
    nextRegion = new Vector4(),
    motion = new Vector4(),
    acting = new Vector4()
  const lip = new Vector4(),
    gaze = new Vector4(),
    lids = new Vector4(),
    brow = new Vector4()
  const detail = createHappyDetail(meta, canvas)
  function layer() {
    const pixels = new Uint8Array(alphaWidth * alphaHeight)
    const mask = new DataTexture(pixels, alphaWidth, alphaHeight, RedFormat)
    mask.minFilter = mask.magFilter = LinearFilter
    const hd = detail.slot()
    return {
      frame: -1,
      bind(frame, film, region, image, matte, residual) {
        if (this.frame !== frame) {
          inflateSync(packets.subarray(offsets[frame], offsets[frame + 1]), { out: pixels })
          mask.needsUpdate = true
          this.frame = frame
        }
        matte.value = mask
        residual.value = hd.texture
        if (film) {
          image.value = film.texture
          region.set(0, 0, 1, 1)
          return false
        }
        const i = frames.indexOf(frame)
        const cell = i % (columns * rows)
        image.value = sheets[Math.floor(i / (columns * rows))]
        region.set((cell % columns) / columns, Math.floor(cell / columns) / rows, 1 / columns, 1 / rows)
        return hd.update(frame)
      },
    }
  }
  let primary = layer(),
    secondary = layer()
  const interval = new Vector2(),
    hasDetail = new Vector2()
  const turn = new Vector4()
  const uniforms = {
    collarFit: { value: new Matrix4() },
    toJacket: { value: new Matrix4() },
    happyResidual: { value: null },
    nextResidual: { value: null },
    hasDetail: { value: hasDetail },
    interval: { value: interval },
    turn: { value: turn },
    chin: { value: new Vector2() },
    cheek: { value: cheek },
    contraction: { value: contraction },
    tension: { value: tension },
    affect: { value: affect },
    purse: { value: 0 },
    matte: { value: null },
    nextMatte: { value: null },
    nextImage: { value: null },
    nextRegion: { value: nextRegion },
    image: { value: null },
    expression: { value: field.texture },
    region: { value: region },
    motion: { value: motion },
    acting: { value: acting },
    lip: { value: lip },
    seamFit: { value: new Vector4() },
    corners: { value: corners },
    bias: { value: new Vector4() },
    rims: { value: new Vector4() },
    lipDepth: { value: new Vector2() },
    ...filmedEyes(meta, sheets, detail, track),
    orbit: { value: orbit },
    lids: { value: lids },
    gaze: { value: gaze },
    brow: { value: brow },
    profile: { value: 0 },
    archDepth: { value: [new Vector3(), new Vector3()] },
  }
  const material = new ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms,
    transparent: true,
    depthWrite: false,
  })
  const surface = new PlaneGeometry(624, 832, reliefGrid.x, reliefGrid.y)
  const size = surface.attributes.position.count
  const tissue = attachFit(surface, uniforms, fit, canvas.dataset)
  const relief = new BufferAttribute(new Uint8Array(size * 2), 2, true)
  const flowField = new BufferAttribute(new Int8Array(size * 2), 2)
  surface.setAttribute('depths', relief)
  surface.setAttribute('flow', flowField)
  const smileA = new BufferAttribute(new Int8Array(size * 4), 4)
  const smileB = new BufferAttribute(new Int8Array(size * 4), 4)
  surface.setAttribute('smileA', smileA)
  surface.setAttribute('smileB', smileB)
  const mesh = new Mesh(surface, material)
  mesh.name = 'Beto · toma directa de HappyWan'
  mesh.renderOrder = 4
  mesh.visible = false
  mesh.frustumCulled = false
  // Lower the head in spine space, leaving the jacket anchor at y=0.
  // The blend absorbs the shorter distance without scaling the face.
  mesh.position.set(8, -27, 0)
  const offset = new Matrix4().makeTranslation(mesh.position.x, 0, 0)
  let neck
  function attachNeck(throat, jacket) {
    neck = createHappyNeck(throat, sheets, meta, detail)
    jacket.add(neck)
  }
  const data = canvas.dataset
  data.cloud = 'off'
  const volume = cloud && bindCloud(cloud, mesh, rig, data)
  data.happyFlow = lookup ? 'ready' : 'off'
  const source = { points: track[0].points.map(() => [0, 0]) }
  let reliefFrame = -1,
    reliefMate = -1,
    lastEdge,
    previous,
    pose,
    elapsed = 0,
    request = -1,
    stable = 0,
    raw = false,
    old = ''
  function setEnabled(value) {
    mesh.visible = value
    if (neck) neck.visible = value
    data.happy = value ? 'activo' : 'off'
    movie.pause()
    previous = undefined
    old = ''
  }
  function update(p, yaw, pitch, t, spine, jacket) {
    pose = p
    mesh.quaternion.copy(spine.quaternion).invert()
    mesh.updateMatrix()
    jacket.updateMatrix()
    uniforms.collarFit.value.copy(mesh.matrix).invert().multiply(jacket.matrix).multiply(offset)
    uniforms.toJacket.value.copy(jacket.matrix).invert().multiply(mesh.matrix)
    const dt = previous == null || t < previous ? 1 : clamp(t - previous, 0, 0.1)
    previous = t
    elapsed += dt
    const seconds = data.barrido
    raw = seconds != null
    const manual = select(radToDeg(yaw), -radToDeg(pitch), raw || data.sweepPaused === 'true' ? 1 : dt)
    const target = raw ? clamp(Math.floor(Number(seconds) * fps + 0.00001), 0, track.length - 1) : manual
    if (target !== request) {
      stable = elapsed
      request = target
    }
    // A moving head uses random-access HD. Leave the decoder free
    // until the held still can be replaced with its exact RGB sample.
    const full = raw || data.sweepPaused === 'true' || elapsed - stable > 0.075
    const filmed = movie.at(
      raw ? Number(seconds) : full ? target / fps : null,
      !raw || data.sweepPaused === 'true',
    )
    const frame = filmed?.row.frame ?? manual
    const pair = !raw && select.interval
    const mate = pair ? pair.mate : frame
    const weight = pair ? pair.weight : 0
    if (frame !== primary.frame && (frame === secondary.frame || mate === primary.frame)) {
      const swap = primary
      primary = secondary
      secondary = swap
    }
    const hd = primary.bind(frame, filmed, region, uniforms.image, uniforms.matte, uniforms.happyResidual)
    const nextHD =
      weight > 0 &&
      secondary.bind(mate, null, nextRegion, uniforms.nextImage, uniforms.nextMatte, uniforms.nextResidual)
    if (weight === 0) {
      uniforms.nextImage.value = uniforms.image.value
      uniforms.nextMatte.value = uniforms.matte.value
      uniforms.nextResidual.value = uniforms.happyResidual.value
    }
    hasDetail.set(+hd, +nextHD)
    interval.set(weight, pair ? pair.direction : 0)
    data.happyResolution = filmed ? 'video' : hd && (weight === 0 || nextHD) ? 'hd' : 'base'
    // Register the live expression once, on the same intermediate surface
    // as the photograph. A change of decoder frame must not move the eyes
    // or either lip independently of the surrounding skin.
    const a = track[frame],
      b = track[mate]
    source.yaw = MathUtils.lerp(a.yaw, b.yaw, weight)
    source.pitch = MathUtils.lerp(a.pitch, b.pitch, weight)
    for (let i = 0; i < source.points.length; i++) {
      source.points[i][0] = MathUtils.lerp(a.points[i][0], b.points[i][0], weight)
      source.points[i][1] = MathUtils.lerp(a.points[i][1], b.points[i][1], weight)
    }
    const { yaw: x, pitch: y } = raw ? source : select.angles
    const targetPitch = raw ? 0 : nodSourcePitch(y)
    const lift = raw ? degToRad(y) : reliefPitch(targetPitch)
    if (neck) {
      // Project the moving jaw into the same space as the shadow receiver.
      const heading = reliefYaw(x)
      neck.material.uniforms.facing.value
        .set(Math.sin(heading) * Math.cos(lift), Math.sin(lift), Math.cos(heading) * Math.cos(lift))
        .transformDirection(uniforms.toJacket.value)
    }
    data.happyYaw = x.toFixed(3)
    data.happyPitch = y.toFixed(3)
    data.happyRenderPitch = radToDeg(lift).toFixed(3)
    data.happyTick = String(Math.round(t * 30))
    data.happySmile = raw ? '0' : clamp(((p.smileLeft || 0) + (p.smileRight || 0)) * 0.5, 0, 1).toFixed(3)
    data.happyVoice = raw ? '0' : clamp(p.jaw || 0, 0, 1).toFixed(3)
    uniforms.chin.value.fromArray(source.points[5])
    if (raw) turn.set(0, 0, 0, 0)
    else {
      if (reliefFrame !== frame || reliefMate !== mate) {
        const a = frames.indexOf(frame) * size
        const b = frames.indexOf(mate) * size
        tissue.bind(a, b)
        for (let k = 0; k < size; k++) {
          relief.array[2 * k] = depths[a + k]
          relief.array[2 * k + 1] = depths[b + k]
        }
        if (smiles) {
          smileA.array.set(smiles.subarray(4 * a, 4 * (a + size)))
          smileB.array.set(smiles.subarray(4 * b, 4 * (b + size)))
          smileA.needsUpdate = smileB.needsUpdate = true
        }
        relief.needsUpdate = true
        reliefFrame = frame
        reliefMate = mate
      }
      if (pair && pair.edge !== lastEdge) {
        flowField.array.set(pair.edge.delta)
        flowField.needsUpdate = true
        lastEdge = pair.edge
      }
      const nod = (id) => id > 64 && id < 223
      const heading = reliefYaw(MathUtils.lerp(nod(frame) ? 0 : a.yaw, nod(mate) ? 0 : b.yaw, weight))
      const filmedPitch = MathUtils.lerp(nod(frame) ? a.pitch : 0, nod(mate) ? b.pitch : 0, weight)
      // Separate the filmed translation from rotation around the ears.
      // The actor leans forward as he nods, but the close-up is anchored
      // to the collar. Subtract only the translation already in the take.
      const measured = filmedPitch * (filmedPitch > 0 ? 2 : 8.4)
      const slide = targetPitch * (targetPitch > 0 ? 0.45 : -1.65)
      turn.set(heading, lift - reliefPitch(filmedPitch), reliefYaw(x) - heading, slide - measured)
    }
    data.happy = filmed ? 'video' : 'angular'
    data.happyFrame = String(frame)
    data.sweepSource = 'happywan'
    const tilt = raw ? 0 : clamp(-p.roll - degToRad(MathUtils.lerp(a.roll, b.roll, weight)), -0.38, 0.38)
    motion.set(tilt, -115 * Math.sin(tilt), degToRad(targetPitch), Math.sign(source.yaw))
  }
  function expression() {
    const { yaw, pitch, points: q } = source
    tissue.set(pose, yaw, raw)
    acting.set(0, 0, 0, 0)
    contraction.set(0, 0, 0, 0)
    uniforms.purse.value = raw ? 0 : sealedPucker(pose)
    if (raw) {
      lids.set(0, 0, 0, 0)
      brow.set(0, 0, 0, 0)
      affect.set(0, 0, 0, 0)
      for (const row of tension) row.set(0, 0, 0, 0)
      return
    }
    const v = mouthDrive(pose)
    const weight = Math.max(
      smoothstep(v.jaw, 0.022, 0.167),
      smoothstep(v.smile, 0.022, 0.31),
      smoothstep(v.round, 0.025, 0.29),
    )
    const left = 1 - smoothstep(-yaw, 28, 43),
      right = 1 - smoothstep(yaw, 28, 43)
    // Near/far visibility is in the photographed frame, even when the
    // wearer holds a profile with a slider while facing the webcam.
    cheek[0].set(...q[7], ...q[1])
    cheek[1].set(...q[8], ...q[2])
    const strength = 1 - 0.06 * smoothstep(v.smile, 0.64, 1)
    contraction.set(
      smoothstep(pose.smileLeft ?? pose.smile ?? 0, 0.07, 0.91) * left * strength,
      smoothstep(pose.smileRight ?? pose.smile ?? 0, 0.07, 0.91) * right * strength,
      v.jaw,
      v.round,
    )
    orbit[0].fromArray(eyeFrame(q[9], q[11]))
    orbit[1].fromArray(eyeFrame(q[12], q[10]))
    const { restore, phase } = eyeRecovery(track, yaw)
    eyeMotion(v, pose, yaw, restore, lids, gaze, brow, phase)
    facialTension(pose, v, q[4], contraction, gaze, tension, affect)
    acting.w = +(lids.x + lids.y + restore + Math.abs(gaze.x) + Math.abs(gaze.y) > 0.001)
    if (weight < 0.001) return
    v.x = v.y = v.approach = v.roll = 0
    v.yaw = yaw
    v.pitch = clamp(-pitch, -16, 16)
    v.photographic = 1
    acting.set(weight, v.jaw, v.smile, acting.w)
    uniforms.profile.value = profileExposure(yaw)
    // Eye motion now lives on the filmed lids. It shouldn't cause a
    // new mouth draw or change the selected splats while speaking.
    v.blinkL = v.blinkR = v.browL = v.browR = 0
    const key = [yaw, pitch, ...Object.values(v)].map((x) => x.toFixed(3)).join()
    if (key === old) return
    old = key
    field.draw(v)
    const fit = mouthFit(q, field.neutralMouth)
    const c = Math.cos(fit.angle),
      s = Math.sin(fit.angle)
    lip.set(...q[4], fit.x, fit.y)
    uniforms.seamFit.value.set(fit.scale, fit.height, c, s)
    lipCorners(q, field.neutralMouth, field.landmark, fit, corners, uniforms.bias.value)
    for (let i = 0; i < 2; i++) {
      const at = field.landmark(13 + i)
      const dx = (at[0] - fit.x) * fit.scale,
        dy = (at[1] - fit.y) * fit.height
      const u = c * dx - s * dy
      const h = s * dx + c * dy
      if (uniforms.profile.value > 0) {
        // Width of each half in sweep pixels and depth behind the
        // incisors in units of 100 native landmark pixels.
        const left = field.landmark(i ? 88 : 80)
        const right = field.landmark(i ? 318 : 310)
        const near = yaw > 0 ? left : right
        const far = yaw > 0 ? right : left
        uniforms.archDepth.value[i].set(
          clamp(Math.abs(near[0] - at[0]) * fit.scale, 45, 115),
          clamp(Math.abs(far[0] - at[0]) * fit.scale, 21, 58),
          clamp((at[2] - far[2]) / 100, 0.65, 1.15),
        )
      }
      uniforms.rims.value.setComponent(2 * i, u).setComponent(2 * i + 1, h)
      const edge = field.landmark(i ? 17 : 0)
      const depth = s * (edge[0] - at[0]) * fit.scale + c * (edge[1] - at[1]) * fit.height
      uniforms.lipDepth.value.setComponent(i, clamp(Math.abs(depth), 19, 45))
    }
  }
  function render(renderer, camera) {
    expression()
    volume?.render(renderer, camera, raw)
  }
  return {
    mesh,
    attachNeck,
    setEnabled,
    update,
    render,
    get deform() {
      return !!volume && !raw && data.skipCloud !== 'true'
    },
  }
}
