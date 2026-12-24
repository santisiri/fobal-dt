// Three outputs on the registration lattice. The grid only transports
// expression controls and the jacket transform, never rasterizes the face.
export const coordinates = `
varying vec3 rigPosition;
varying vec2 st, adjacent, gridPoint, oralPoint;
varying float neckBlend, smileLight;
varying vec3 attached;
layout(location=0) out vec4 displacement;
layout(location=1) out vec4 optical;
layout(location=2) out vec4 lighting;
void main(){
  const vec2 size=vec2(1248.,1664.);
  vec2 base=(gridPoint-.5)*vec2(624.,-832.)+vec2(0.,173.);
  displacement=vec4(rigPosition.xy-base,rigPosition.z,neckBlend);
  optical=vec4((adjacent-st)*size,oralPoint-gridPoint*size);
  lighting=vec4(attached.xy/1024.,attached.z,smileLight);
}
`

// EWA projection of 3D ellipsoids. Work in the camera plane through
// z=170 in the actor's frame so that subpixel residuals fit in fp16.
export const cloudVertex = `
attribute vec4 origin;
attribute vec2 oct;
attribute vec4 indices, influence;
attribute vec3 leftLight, frontLight, rightLight;
uniform sampler2D shape, movements;
uniform vec4 shot, view;
uniform vec3 eye;
uniform vec2 shift;
uniform float exterior;
uniform vec4 turn;
uniform bool inspect;
varying vec2 kernel;
varying vec4 payload;
varying vec4 pigment;
vec3 delta(float i){
 return texelFetch(shape,ivec2(int(i)%256,int(i)/256),0).xyz;
}
vec3 rotateHead(vec3 a,vec4 axis){
 vec2 yz=mat2(axis.z,-axis.w,axis.w,axis.z)*a.yz;
 vec2 xz=mat2(axis.x,-axis.y,axis.y,axis.x)*vec2(a.x,yz.y);
 return vec3(xz.x,yz.x,xz.y);
}
void main(){
 vec3 n=vec3(oct,1.-abs(oct.x)-abs(oct.y));
 n.xy-=clamp(-n.z,0.,1.)*mix(vec2(-1.),vec2(1.),step(vec2(0.),n.xy));
 vec3 normal=rotateHead(normalize(n),view);
 vec3 local=origin.xyz/16.;
 vec3 centre=rotateHead(local,shot);
 vec3 target=rotateHead(local,view);
 // In the photographed nod the shoulders rise with the head.
 centre.xy+=shift*(1.-smoothstep(375.,710.,abs(centre.y)));
 vec2 rest=centre.xy*.5+vec2(0.,184.);
 vec2 q=(rest-vec2(0.,173.))/vec2(624.,-832.)+.5;
 bool inset=float(gl_InstanceID)>=exterior;
 if (normal.z<-.43 || (inspect && (inset || normal.z<.06)) || any(greaterThan(abs(q-.5),vec2(.54)))) {
    gl_Position=vec4(3.,3.,0.,1.);
    return;
 }
 vec4 skin=texture2D(movements,q);
 vec3 d=delta(indices.x)*influence.x+delta(indices.y)*influence.y+
        delta(indices.z)*influence.z+delta(indices.w)*influence.w;
 // Retain the relative displacement of the hidden jaw and the near cheek.
 // The filmed lip and eyelid rigs already supply most of their XY excursion.
 float lower=1.-smoothstep(-436.,-128.,local.y);
 float oral=(1.-smoothstep(90.,184.,abs(local.x)))*(1.-smoothstep(40.,125.,abs(local.y+180.)));
 float outer=smoothstep(100.,285.,abs(local.x));
 float k=(.19+.15*lower+.21*outer)*(1.-.74*oral);
 vec3 motion=rotateHead(d*vec3(k,k,.78),view);
 // In a three-quarter smile the far cheek lies on the photographed
 // silhouette. A second, independent displacement of the occluded GNM
 // corner can push an island of skin out from behind the moustache.
 float edge=smoothstep(.34,.72,abs(view.y))*smoothstep(282.,444.,sign(view.y)*centre.x);
 motion*=1.-edge*(1.-smoothstep(104.,228.,abs(local.y+129.)));
 float head=1.-skin.w;
 float nose=smoothstep(150.,500.,centre.z);
 float z=mix(skin.z, 59.+.329*target.z+motion.z,head*.66);
 vec2 projected=rest+skin.xy+head*motion.xy;
 // The jaw has an arc in depth even on a frontal mouth opening.
 projected.y+=head*.16*motion.z*sin(turn.y);
 float perspective=(eye.z-170.)/(eye.z-z);
 vec2 pos=eye.xy+(projected-eye.xy)*perspective;
 // 3D covariance = s²I + (h²−s²)nnᵀ. Project its two tangents
 // and normal thickness with the perspective Jacobian, then Cholesky.
 float r=origin.w/64.;
 float s=r*(inset?1.34:.956)*perspective;
 float h=s*mix(.62,.45,nose);
 vec2 jac=(projected-eye.xy)/(eye.z-z)*.329;
 vec2 v=normal.xy+jac*normal.z;
 vec2 diag=s*s*(vec2(1.)+jac*jac)+(h*h-s*s)*v*v+vec2(.48);
 float crossTerm=s*s*jac.x*jac.y+(h*h-s*s)*v.x*v.y;
 float L=sqrt(diag.x);
 float M=crossTerm/L;
 float N=sqrt(max(.05,diag.y-M*M));
 kernel=position.xy*2.65;
 vec2 extent=mat2(L,M,0.,N)*kernel*(inspect?.125:1.);
 vec2 clip=(pos+extent-vec2(0.,166.))/vec2(372.,510.);
 gl_Position=vec4(clip,0.,1.);
 // Order-independent soft visibility. A surface several centimetres
 // behind the front lobe contributes exponentially less optical mass.
 float opacity=(inset?.12:1.)*mix(.14,1.,smoothstep(-.36,.30,normal.z));
 float mass=opacity*exp(clamp((target.z+motion.z-355.)*.015,-8.,3.5));
 payload=vec4(rest-pos,z-170.,1.)*mass;
 float angle=turn.x+turn.z;
 vec3 color=mix(frontLight,angle<0.?leftLight:rightLight,smoothstep(0.,1.10584,abs(angle)));
 pigment=vec4(color,skin.w)*mass;
}
`
export const cloudFragment = `
varying vec2 kernel;
varying vec4 payload;
varying vec4 pigment;
layout(location=0) out vec4 opticalMass;
layout(location=1) out vec4 colorMass;
void main(){
 float r2=dot(kernel,kernel);
 if(r2>7.)discard;
 float visibility=exp(-.5*r2);
 opticalMass=payload*visibility;
 colorMass=pigment*visibility;
}`
export const screenVertex = `
varying vec2 cell;
void main(){
 cell=uv;
 vec2 at=(uv-.5)*vec2(744.,1020.)+vec2(0.,166.);
 gl_Position=projectionMatrix*modelViewMatrix*vec4(at,170.,1.);
}`
export const cloudInputs = `
varying vec2 cell;
uniform sampler2D moments, radiance, opticalMap, lightMap;
uniform mat4 toJacket, actorClip;
uniform vec3 eye;
uniform bool inspect;
uniform bool baseOnly;
`
// Defer the directional color lookup until the Gaussian optical moments
// have been normalized. Sampling HD here instead of at each sparse centre
// retains the whiskers and enamel at close range.
export const readMoments = `
 vec4 mass=texture2D(moments,cell);
 if(mass.a<.00012)discard;
 vec3 point=mass.xyz/mass.a;
 float z=point.z+170.;
 vec2 plane=(cell-.5)*vec2(744.,1020.)+vec2(0.,166.);
 vec2 projected=eye.xy+(plane-eye.xy)*((eye.z-z)/(eye.z-170.));
 vec4 seat=vec4(projected,z,1.);
 vec4 clip=actorClip*seat;
 gl_FragDepth=.5*(clip.z/clip.w)+.5;
 vec4 materialPoint=texture2D(radiance,cell)/mass.a;
 if(inspect||baseOnly){
   if(inspect && mass.a<.008) discard;
   gl_FragColor=vec4(materialPoint.rgb,1.);
   return;
 }
 vec2 grid=(plane+point.xy-vec2(0.,173.))/vec2(624.,-832.)+.5;
 if(any(greaterThan(abs(grid-.5),vec2(.5))))discard;
 vec4 flow=texture2D(opticalMap,grid);
 vec4 light=texture2D(lightMap,grid);
 st=grid-interval.x*flow.xy/size;
 adjacent=grid+(1.-interval.x)*flow.xy/size;
 oralPoint=grid*size+flow.zw;
 jacketPoint=(toJacket*seat).xy;
 neckBlend=clamp(materialPoint.a,0.,1.);
 attached=light.xyz*vec3(1024.,1024.,1.);
 smileLight=light.w;
`
