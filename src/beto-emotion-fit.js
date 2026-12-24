import { BufferAttribute, DataArrayTexture, LinearFilter, Vector4 } from 'three'
import { reliefGrid } from './beto-happywan-pose.js'
import { fitGrid as g, muscleDrive } from './beto-emotion-drive.js'

const count = (reliefGrid.x + 1) * (reliefGrid.y + 1)
export function decodeFit(bytes, meta) {
  const start = 40 + 2 * meta.frames.length
  const uvSize = meta.frames.length * 3 * count
  const stride = g.width * g.height * 4
  if (bytes.length !== start + 2 * uvSize + 9 * stride || bytes.byteOffset % 2) return null
  const header = new DataView(bytes.buffer, bytes.byteOffset, start)
  if (
    header.getUint32(0) !== 0x42463031 ||
    header.getUint16(4, true) !== g.width ||
    header.getUint16(6, true) !== g.height
  )
    return null
  if (meta.frames.some((n, i) => header.getUint16(40 + 2 * i, true) !== n)) return null
  const hash = Array.from(bytes.subarray(8, 40), (n) => n.toString(16).padStart(2, '0')).join('')
  if (hash !== meta.source) return null
  return {
    coords: new Uint16Array(bytes.buffer, bytes.byteOffset + start, uvSize),
    coef: bytes.subarray(start + 2 * uvSize),
  }
}
export function attachFit(surface, uniforms, fit, data) {
  const first = new BufferAttribute(new Uint16Array(3 * count), 3)
  const second = new BufferAttribute(new Uint16Array(3 * count), 3)
  surface.setAttribute('skinA', first)
  surface.setAttribute('skinB', second)
  const map = fit
    ? new DataArrayTexture(fit.coef, g.width, g.height, 9)
    : new DataArrayTexture(new Uint8Array(4), 1, 1, 1)
  map.magFilter = map.minFilter = LinearFilter
  map.needsUpdate = true
  const drive = new Vector4(0, 0, 0, 0),
    angle = new Vector4(0, 0, 0, 0)
  uniforms.splats = { value: map }
  uniforms.muscles = { value: drive }
  uniforms.viewMix = { value: angle }
  const weights = new Float32Array(5)
  data.happyFit = fit ? 'ready' : 'off'
  data.happyDrive = '0'
  return {
    bind(a, b) {
      if (!fit) return
      first.array.set(fit.coords.subarray(3 * a, 3 * (a + count)))
      second.array.set(fit.coords.subarray(3 * b, 3 * (b + count)))
      first.needsUpdate = second.needsUpdate = true
    },
    set(pose, yaw, raw) {
      if (!fit) return
      if (raw || data.skipFit === 'true') weights.fill(0)
      else muscleDrive(pose, yaw, weights)
      drive.fromArray(weights)
      const intensity = Math.max(...weights)
      angle.set(yaw, weights[4], intensity, 0)
      data.happyDrive = intensity.toFixed(3)
    },
  }
}

// A normalized sum of 4x4 Gaussian neighbours per direction. Fold each
// pair of adjacent weights into one hardware bilinear fetch. These are
// signed light and depth coefficients, not photos of the expressions.
export const fitCode = `
uniform highp sampler2DArray splats;
uniform vec4 muscles, viewMix;
varying vec3 attached;
const vec2 dims=vec2(${g.width}.,${g.height}.);
vec3 weights1D(float u){
  vec4 d=vec4(-1.,0.,1.,2.)-u;
  vec4 w=max(vec4(0.),exp(-${0.5 / g.sigma ** 2}*d*d)-vec4(${Math.exp(-2 / g.sigma ** 2)}));
  vec2 halfs=w.xz+w.yw;
  return vec3(w.yw/max(halfs,vec2(.00001)),halfs.y/(halfs.x+halfs.y));
}
vec4 splatLayer(vec4 q,vec2 t,float layer){
  vec4 a=mix(texture(splats,vec3(q.xy,layer)),texture(splats,vec3(q.zy,layer)),t.x);
  vec4 b=mix(texture(splats,vec3(q.xw,layer)),texture(splats,vec3(q.zw,layer)),t.x);
  return (mix(a,b,t.y)*255.-128.)/127.;
}
float muscleField(vec2 p,bool depth){
  vec2 cell=(p-vec2(${g.x}.,${g.y}.))/${g.step}.;
  vec2 f=fract(cell);
  vec3 x=weights1D(f.x),y=weights1D(f.y);
  vec4 q=(floor(cell).xyxy+vec4(-.5,-.5,1.5,1.5)+vec4(x.x,y.x,x.y,y.y))/dims.xyxy;
  float side=viewMix.x<0.?0.:6.;
  float band=depth?1.:0.;
  float h=smoothstep(0.,48.,abs(viewMix.x));
  vec2 t=vec2(x.z,y.z);
  vec4 color=mix(splatLayer(q,t,3.+band),splatLayer(q,t,side+band),h);
  float v=dot(color,muscles);
  if(viewMix.y>.001){
    vec2 voice=mix(splatLayer(q,t,5.).xy,splatLayer(q,t,side+2.).xy,h);
    v+=viewMix.y*(depth?voice.y:voice.x);
  }
  return v*(depth?32.:.44);
}
`
export const fitVertex = `
attribute vec3 skinA,skinB;
float measuredSkin(){
 attached=vec3(0.);
 if(viewMix.z<.001)return 0.;
 vec2 w=vec2(1.-interval.x,interval.x)*vec2(skinA.z,skinB.z)/65535.;
 attached=vec3((skinA.xy*w.x+skinB.xy*w.y)/32.,w.x+w.y);
 if(attached.z<.01)return 0.;
 return attached.z*clamp(muscleField(attached.xy/attached.z,true),-19.,19.);
}
`
export const fitFragment = `
float tissueLight(){
 if(viewMix.z<.001 || attached.z<.01)return 0.;
 return attached.z*clamp(muscleField(attached.xy/attached.z,false),-.24,.21);
}
`
