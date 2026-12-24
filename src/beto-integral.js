import * as THREE from 'three'

// Local material coordinates for contact shadows. These contain no colour,
// normal map or screen projection. The renderer never samples a lit model.
export function oralCoordinates(data, arch, shell) {
  const { gnmRest, crownFrame, oralKind, crownSurface } = arch.attributes
  const map = new Float32Array(4 * data.count)
  for (let i = 0; i < data.count; i++) {
    const base = i * 4
    const kind = data.response[base + 3]
    const u = data.bary[i * 2] / 255,
      v = data.bary[i * 2 + 1] / 255
    for (let j = 0; j < 3; j++) {
      const w = j === 0 ? 1 - u - v : j === 1 ? u : v
      const id = data.anchors[i * 3 + j]
      if (kind === 0 || kind === 4) {
        map[base] += w * crownFrame.getX(id)
        map[base + 1] += (w * crownFrame.getY(id)) / Math.max(7, crownSurface.getY(id))
        map[base + 2] += w * crownSurface.getX(id)
        map[base + 3] += w * oralKind.getY(id)
      } else {
        const point = kind === 2 ? shell.attributes.position : gnmRest
        const k = kind === 2 ? id - gnmRest.count : id
        map[base] += w * point.getX(k)
        map[base + 1] += w * point.getY(k)
        map[base + 2] += w * point.getZ(k)
      }
    }
  }
  return new THREE.InstancedBufferAttribute(map, 4)
}

// Radiance belongs to each oriented Gaussian. GNM only supplies position,
// tangent frames and visibility. No shaded arch or fallback texture is drawn.
export const integralExposure = /* glsl */ `
  attribute vec4 response;
  attribute vec2 orbit;
  attribute vec4 oralSite;
  varying float pinpoint;
  uniform float footprint;
  uniform vec4 lipWindow[3];
  float spotG(float x){return exp(-x*x);}
  vec3 interior(vec3 p,vec3 n,vec2 local,vec3 site){
    float kind=floor(response.w*255.+.5);
    vec3 eye=normalize(-p);
    float horizontal=normalize(modelViewMatrix[2].xyz).x;
    float turn=clamp(horizontal*1.74,-1.,1.);
    vec2 coefficients=(orbit*255.-128.)/1536.;
    float delta=dot(vec2(turn,abs(turn)),coefficients);
    vec3 color=clamp(pigment.rgb+delta,0.,1.);
    vec4 mid=lipWindow[1];
    float ax=abs(site.x-14.);
    float gap=mid.y-mid.z;
    float opening=smoothstep(4.,69.,gap);
    float tip=site.z-mid.w;
    float extended=smoothstep(-22.,13.,tip);
    vec3 r=reflect(-eye,n);
    vec2 lamp=(r.xy-vec2(-.21,.35))*vec2(3.1,2.4);
    vec2 fill=(r.xy-vec2(.43,-.21))*vec2(4.8,3.1);
    float wet=.16+.84*exp(-dot(lamp,lamp))+.54*exp(-dot(fill,fill));
    // Stable sub-footprint variation. The highlights are tied to the
    // measured film of individual sites, not a regular screen-space grid.
    float grain=fract(52.982*fract(dot(anchors.xy+255.*bary,vec2(.06711,.005837))));
    float film=response.y*(.22+.78*wet);
    pinpoint=0.;
    float face=max(0.,dot(eye,n));
    // The photos already have their own diffuse response. Only transport
    // the changing lip shadow and the mobile part of the wet highlight.
    float light=.29+.71*opening;
    if(kind==3.){
      float root=smoothstep(171.,226.,oralSite.z);
      float dome=smoothstep(27.,45.,oralSite.y);
      float groove=spotG((oralSite.x-14.+.94*sin(oralSite.z*.126))*.19);
      float contact=smoothstep(2.,31.,site.y-mid.z);
      float flank=smoothstep(35.,74.,ax);
      float lit=(.31+.66*root)*(.39+.61*dome)*(.52+.48*contact);
      light=mix(light*lit*(1.-.29*flank),1.,extended);
      color*=vec3(1.1,.976,.958)*(1.-.159*groove*root+.105*(grain-.5));
      color+=vec3(.21,.17,.16)*film*root;
      pinpoint=light*root*film*(.76+4.3*smoothstep(.76,.95,grain));
    }else if(kind==0. || kind==4.){
      float front=smoothstep(146.,247.,site.z);
      float lower=oralSite.w;
      float distanceLip=mix(mid.y-site.y,site.y-mid.z,lower);
      float contact=smoothstep(-5.,16.,distanceLip);
      float spill=1.-.45*smoothstep(58.,114.,ax);
      float inter=smoothstep(.48,.94,abs(oralSite.x));
      float neck=smoothstep(.53,.98,oralSite.y+.28*abs(oralSite.x));
      float shadowLip=(.57+.43*contact)*(.84+.16*face)*(1.-.24*inter-.17*neck);
      float arch=mix(.30+.66*front,.22+.78*smoothstep(169.,243.,site.z),lower);
      light=(.53+.47*opening)*arch*spill*shadowLip;
      color*=vec3(1.08,1.07,1.08);
      color*=mix(vec3(1.),vec3(.98,.85,.75),lower*.59+neck*.41);
      float band=spotG((r.y-.36+.068*(grain-.5))*9.)*spotG((r.x+.16)*2.5);
      float fleck=smoothstep(.35,.92,grain);
      color+=vec3(.48,.58,.68)*film+vec3(.105,.105,.11)*band*(.56+.52*fleck);
      // The upper gum partly embraces the inner cusp. Avoid a white
      // triangular ledge on the tooth's palatal side at an oblique view.
      if(kind==0.){
        float neckLine=oralSite.y+.23*oralSite.x*oralSite.x;
        float socket=(1.-lower)*(1.-smoothstep(-.8,-.31,oralSite.z));
        float gum=smoothstep(.37,.62,neckLine)*socket;
        color=mix(color,color*vec3(.78,.46,.42),gum);
        light=light*(.78+.22*smoothstep(181.,225.,site.z))+.092*opening;
        color+=vec3(.14,.048,.041)*gum;
      }
      pinpoint=light*film*.82;
    }else if(kind==5.){
      float front=smoothstep(160.,249.,site.z);
      float rim=spotG((oralSite.y-63.+.04*ax)*.212);
      light*=(.26+.68*front)*(.74+.3*rim);
      color+=vec3(.46,.36,.32)*film+rim*wet*vec3(.08,.064,.053);
    }else if(kind==1.){
      light*=.34+.28*smoothstep(119.,224.,site.z);
      color*=vec3(.97,.84,.82);
      color+=vec3(.31,.26,.24)*film;
    }else{
      float y=oralSite.y;
      float x=oralSite.x-14.;
      float side=abs(x);
      float a=side+.54*(y-32.)-49.+1.04*sin(.21*y+.08*x);
      float pillar=spotG(a*.091);
      float ridge=spotG((a-3.)*.35);
      float velum=spotG((x+.075*(y-40.))*.14)*spotG((y-44.)*.103);
      float soft=smoothstep(44.,83.,y);
      float throat=spotG(x*.037)*spotG((y-30.)*.078);
      // The lateral and superior photographs meet on the soft arches.
      // Roll their exposure off before the camera enters the next chart.
      float seam=smoothstep(47.,61.,side)*(1.-smoothstep(64.,85.,side));
      color=mix(color,vec3(.245,.092,.071),.82*seam);
      float edge=smoothstep(145.,232.,oralSite.z);
      float transition=smoothstep(114.,127.,oralSite.z)*(1.-smoothstep(133.,170.,oralSite.z));
      color=mix(color,vec3(.275,.109,.096),transition*.86*smoothstep(34.,48.,y));
      light*=(.84+.3*pillar-.28*smoothstep(62.,112.,side))*(1.-.34*throat);
      light*=(.5+.5*smoothstep(-14.,28.,site.y))*(1.-.58*edge);
      color+=vec3(.33,.26,.24)*film+vec3(.165,.051,.035)*velum;
      float grainFold=sin(.57*y+.27*x)*sin(.4*x-.73*y);
      color+=vec3(.104,.041,.032)*pillar+vec3(.116,.041,.035)*soft;
      color+=vec3(.13,.086,.072)*ridge*(.28+.72*wet+.31*grainFold);
      color+=vec3(.28,.139,.108)*spotG((x+.7)*.52)*spotG((y-43.)*.47);
      color*=1.+.075*grainFold+.29*(grain-.5);
      float stripe=spotG((a+.8*grainFold-2.)*.38)+.39*spotG((side-72.)*.126);
      pinpoint=light*(film+stripe*smoothstep(.78,.995,grain));
    }
    return max(vec3(.016,.006,.008),color*light);
  }
`

// The wet lobe is considerably narrower than the diffuse footprint.
// Its strength belongs to the measured site and vanishes below a pixel.
export const integralFragment = /* glsl */ `
  varying vec4 dye;
  varying vec2 distanceToCentre;
  varying float pinpoint;
  void main(){
    float d=dot(distanceToCentre,distanceToCentre);
    float w=max(0.,exp(-.5*d)-.0185);
    float resolution=1.-smoothstep(.84,2.5,length(fwidth(distanceToCentre)));
    vec3 flash=vec3(1.,.92,.91)*pinpoint*exp(-3.7*d)*resolution*dye.a;
    gl_FragColor=vec4(dye.rgb+flash,dye.a)*w;
  }`

// A single projected quad resolves normalized colour and writes depth, as
// for the rest of the portrait. The tooth and tongue meshes are never in
// the colour pass. Empty parts of the throat absorb stray light.
export function directInterior(face, field, crop, footprint) {
  const depth = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType)
  field.depthTexture = depth
  const display = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      uniforms: {
        field: { value: field.texture },
        visibility: { value: depth },
        crop: { value: crop },
        footprint,
      },
      vertexShader: `
      uniform vec4 crop;
      uniform sampler2D field;
      void main(){
        vec2 px=mix(crop.xy,crop.zw,.5+.5*position.xy);
        gl_Position=vec4(px*2./vec2(textureSize(field,0))-1.,0.,1.);
      }`,
      fragmentShader: `
      uniform sampler2D field,visibility;
      uniform float footprint;
      void main(){
        ivec2 p=ivec2(gl_FragCoord.xy);
        float z=texelFetch(visibility,p,0).x;
        if(z>=1.)discard;
        vec4 c=texelFetch(field,p,0);
        ivec2 end=textureSize(field,0)-1;
        vec4 around=texelFetch(field,min(p+ivec2(1,0),end),0)+texelFetch(field,max(p-ivec2(1,0),ivec2(0)),0)
                   +texelFetch(field,min(p+ivec2(0,1),end),0)+texelFetch(field,max(p-ivec2(0,1),ivec2(0)),0);
        vec3 rgb=c.rgb/max(.0001,c.a);
        if(footprint<.5){
          rgb=mix(vec3(.013),rgb*1.34,smoothstep(.015,.32,c.a));
        }else{
          vec3 avg=around.rgb/max(.0001,around.a);
          vec3 detail=clamp(rgb-avg,-.034,.034);
          rgb=mix(avg,rgb+.91*detail,smoothstep(.015,.31,c.a));
          rgb=mix(vec3(.064,.024,.031),rgb,smoothstep(.002,.12,c.a+.22*around.a));
        }
        gl_FragDepth=z;
        gl_FragColor=vec4(clamp(rgb,0.,1.),1.);
      }`,
      depthTest: true,
      depthWrite: true,
    }),
  )
  display.name = 'Beto · Boca de gaussianas'
  display.visible = false
  display.frustumCulled = false
  display.renderOrder = -1
  display.raycast = () => {}
  face.add(display)
  return display
}
