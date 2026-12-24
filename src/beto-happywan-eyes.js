import { DataTexture, LinearFilter, RedFormat, Vector4, MathUtils } from 'three'

const { clamp, smoothstep } = MathUtils

// The two open exposures bracketing each filmed blink share an atlas
// with their closed lid. The actor's eyes lead the turn during the blink.
const before = [231, 19]
const after = [240, 29]
const samples = [234, 23, ...before, ...after]
const width = 1248
const top = 568
const height = 176
export function filmedEyes(meta, sheets, detail, track) {
  const { columns, rows, frames } = meta
  const cells = samples.map((frame) => frames.indexOf(frame))
  const sheet = (index) => sheets[Math.floor(cells[index] / (columns * rows))]
  if (cells.includes(-1) || cells.some((_, i) => sheet(i) !== sheet(i % 2)))
    throw Error('Faltan las parejas de ojos de HappyWan')

  // Retain only six narrow strips from the existing HD pack. No extra
  // requests, video seeks or decompression on a wink.
  const strips = new Uint8Array(width * height * samples.length).fill(128)
  const texture = new DataTexture(strips, width, height * samples.length, RedFormat)
  texture.minFilter = texture.magFilter = LinearFilter
  texture.needsUpdate = true
  detail.ready.then((ok) => {
    if (!ok) return
    const slot = detail.slot()
    for (const [i, frame] of samples.entries()) {
      if (!slot.update(frame)) continue
      const pixels = slot.texture.image.data
      strips.set(pixels.subarray(top * width, (top + height) * width), i * width * height)
    }
    texture.needsUpdate = true
  })
  // Calibrate both irises in their own canthus coordinates. At profile
  // the same screen distance spans very different fractions of each eye.
  const orbits = [],
    pupils = []
  for (const frame of [...before, ...after]) {
    const q = track[frame].points
    const pair = []
    for (const [a, b, iris] of [
      [9, 11, 1],
      [12, 10, 2],
    ]) {
      const [cx, cy, scale, tilt] = eyeFrame(q[a], q[b])
      const dx = q[iris][0] - cx
      orbits.push(new Vector4(cx, cy, scale, tilt))
      pair.push(dx / scale, q[iris][1] - cy - tilt * dx)
    }
    pupils.push(new Vector4(...pair))
  }
  return {
    openOrbits: { value: orbits },
    openPupils: { value: pupils },
    frontalEyes: { value: sheet(0) },
    lateralEyes: { value: sheet(1) },
    eyeDetail: { value: texture },
    eyeCells: {
      value: cells.map(
        (cell) => new Vector4(cell % columns, Math.floor(cell / columns) % rows, columns, rows),
      ),
    },
  }
}

// Normalise the aperture in the coordinate system of the two canthi.
// The far eye may reverse order as the nose occludes it.
export function eyeFrame(a, b) {
  const span = b[0] - a[0]
  return [
    (a[0] + b[0]) / 2,
    (a[1] + b[1]) / 2,
    clamp(span / 142, 0.34, 1.09),
    clamp((b[1] - a[1]) / Math.max(35, span), -0.18, 0.18),
  ]
}

// Use the continuous heading even when the decoder changes which frame
// is primary. A reversal retraces exactly the same pupil trajectory.
export function eyeRecovery(track, yaw) {
  const side = yaw < 0 ? 1 : 0
  const a = before[side],
    b = after[side]
  const start = track[a].yaw,
    end = track[b].yaw
  const restore = smoothstep(yaw, start, track[a + 1].yaw) * (1 - smoothstep(yaw, track[b - 1].yaw, end))
  return { restore, phase: smoothstep(yaw, start, end) }
}

export function eyeMotion(v, pose, yaw, recorded, lids, gaze, brow, phase = 0) {
  const left = 1 - smoothstep(-yaw, 39, 46)
  const right = 1 - smoothstep(yaw, 41, 48)
  const turn = smoothstep(Math.abs(yaw), 26, 46)
  // Depth controls coverage, never the height of a moving upper lid.
  // Otherwise a shut eye opens again just as it disappears behind the nose.
  lids.set(v.blinkL, v.blinkR, recorded, turn)
  const focus = 1 - 0.86 * turn
  gaze.set(
    clamp(pose.gazeX || 0, -1, 1) * 18 * focus,
    clamp(pose.gazeY || 0, -1, 1) * 8 * focus,
    left,
    right,
  )
  brow.set(v.browL * left, v.browR * right, phase, Math.sign(yaw))
}

export const eyeShader = `
uniform vec4 eyeCells[${samples.length}], orbit[2], lids, gaze, cheek[2], brow;
uniform vec4 openOrbits[8], openPupils[4];
uniform sampler2D frontalEyes, lateralEyes, eyeDetail;
vec3 filmedEye(int i,vec2 pos){
  vec4 tile=eyeCells[i];
  vec2 uv=(tile.xy+pos/size)/tile.zw;
  vec3 base=(i%2==0)?texture2D(frontalEyes,uv).rgb:texture2D(lateralEyes,uv).rgb;
  float row=clamp(pos.y-${top}.,.5,${height}.-.5);
  vec2 hd=vec2(pos.x/size.x,(float(i)+row/${height}.)/${samples.length}.);
  return base+(texture2D(eyeDetail,hd).r-128./255.);
}
vec3 openEye(int sampleId,int eye,vec2 d){
  vec4 fit=openOrbits[sampleId*2+eye];
  float x=fit.z*d.x;
  return filmedEye(2+sampleId,fit.xy+vec2(x,d.y+fit.w*x));
}
vec2 pupil(int id,int eye){
  return eye==0?openPupils[id].xy:openPupils[id].zw;
}
// The iris moves inside the photographed opening. The lashes, creases
// and catchlight never dissolve to another character on a sideways look.
vec2 glance(vec2 p){
  if(dot(gaze.xy,gaze.xy)<.001)return vec2(0.);
  for(int i=0;i<2;i++){
    vec2 center=cheek[i].zw;
    // During a filmed blink the tracked iris sits on the closed lid.
    // Apply live gaze around the reconstructed pupil instead.
    if(lids.z>.001){
      int a=brow.w<0.?1:0;
      vec2 iris=mix(pupil(a,i),pupil(a+2,i),brow.z);
      float x=orbit[i].z*iris.x;
      center=mix(center,orbit[i].xy+vec2(x,iris.y+x*orbit[i].w),lids.z);
    }
    vec2 d=p-center;
    vec2 shift=gaze.xy*vec2(orbit[i].z,1.)*gaze[i+2]*(1.-lids[i]);
    float r=length((d-.5*shift)/vec2(63.*orbit[i].z,24.));
    if(r<1.3)return (1.-smoothstep(.51,1.3,r))*shift;
  }
  return vec2(0.);
}
vec3 eyelids(vec3 rgb,vec2 p){
  for(int i=0;i<2;i++){
    float close=lids[i];
    float restore=lids.z*gaze[i+2];
    if(close+restore<.001)continue;
    vec2 d=p-orbit[i].xy;
    d=vec2(d.x/orbit[i].z,d.y-d.x*orbit[i].w);
    float side=i==0?1.:-1.;
    // The lash line curves towards the outer corner. The visible eye
    // at profile is foreshortened with the edge nearest the nose high.
    float x=d.x*side;
    float radius=length(vec2((x+8.)/102.,(d.y+8.+.05*x)/50.));
    float border=1.-smoothstep(.86,1.29,radius);
    if(side!=brow.w)border*=1.-smoothstep(.13,.66,lids.w)*smoothstep(22.,79.,x);
    if(border<.001)continue;
    if(restore>.001 && close<.999){
      vec2 u=p-glance(p)-orbit[i].xy;
      u=vec2(u.x/orbit[i].z,u.y-u.x*orbit[i].w);
      int a=brow.w<0.?1:0;
      vec2 first=pupil(a,i);
      vec2 last=pupil(a+2,i);
      vec2 center=mix(first,last,brow.z);
      vec2 dist=abs(u-center);
      // Align the two pupils before blending. Release the displacement
      // at the corners so that the surrounding lid stays attached.
      float iris=(1.-smoothstep(24.,96.,dist.x))*(1.-smoothstep(15.,50.,dist.y));
      vec3 opened=mix(openEye(a,i,u+(first-center)*iris),
                      openEye(a+2,i,u+(last-center)*iris),brow.z);
      rgb=mix(rgb,opened,restore*border);
    }
    if(close<.001)continue;
    // Slide the upper lid over the stationary pupil. The lower lashes
    // only meet it at the end. Never crossfade a whole open iris away.
    float arch=1.-smoothstep(.0,1.06,abs((x+8.)/89.));
    float travel=(1.-close)*(8.+31.*arch);
    float y=d.y+travel;
    float edge=y+(.065+.13*lids.w)*x;
    float seal=smoothstep(.66,.98,close);
    float reveal=1.-smoothstep(4.+seal*9.,12.+seal*39.,edge);
    float weight=gaze[i+2]*border*smoothstep(.0,.29,close)*mix(reveal,1.,seal);
    vec2 front=i==0 ? vec2(560.+d.x*1.04,673.-.074*d.x+y)
                    : vec2(859.+d.x*.92,669.+.04*d.x+y);
    vec3 lid=filmedEye(0,front);
    if(lids.w>.001 && side==brow.w){
      vec2 lateral=vec2(365.-.72*x,670.+y+.04*x);
      lid=mix(lid,filmedEye(1,lateral),lids.w);
    }
    rgb=mix(rgb,lid,weight);
  }
  return rgb;
}
`
