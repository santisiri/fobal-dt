import { MathUtils } from 'three'

const { clamp, smoothstep } = MathUtils

// Order follows profileAnchors. Only the visible corner is reliable.
// The last sample is the brow, 80 native pixels above the near eye.
const toLeft = [0, 2, 10, 12, 3, 14, 4, 8, 17, 5, 6, 16, 2]
const toRight = [0, 1, 9, 11, 3, 13, 4, 7, 17, 5, 6, 15, 1]
export function projectProfile(points, yaw, jaw, out) {
  const ids = yaw > 0 ? toRight : toLeft
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i]
    out[2 * i] = points[id][0]
    out[2 * i + 1] =
      points[id][1] + (i === 12 ? -80 : id === 4 ? 35 * jaw : id === 17 || id === 5 ? 40 * jaw : 0)
  }
}

// Register each corner to the neutral sweep *before* adding the movement
// measured in the expression. One global similarity transform fits the
// width but misses the curve of the lips, especially with a raised chin.
export function lipCorners(points, neutral, landmark, fit, corners, bias) {
  const c = Math.cos(fit.angle)
  const s = Math.sin(fit.angle)
  for (let i = 0; i < 2; i++) {
    const rest = neutral[i ? 3 : 0]
    const posed = landmark(i ? 291 : 61)
    const x = points[7 + i][0] - points[4][0]
    const y = points[7 + i][1] - points[4][1]
    const u = (rest[0] - fit.x) * fit.scale
    const v = (rest[1] - fit.y) * fit.height
    // The far corner can be behind the tip of the nose. Never invert
    // the UV map in an attempt to fit a landmark on that hidden side.
    const visible = smoothstep((i ? 1 : -1) * x, 18, 82)
    let dx = clamp(x - (c * u - s * v), -21, 21) * visible
    const dy = clamp(y - (s * u + c * v), -24, 24) * visible
    const a = (posed[0] - fit.x) * fit.scale
    const b = (posed[1] - fit.y) * fit.height
    // A three-quarter take briefly stretches the near corner beyond
    // the whiskers. Ease the last part of that excursion with the skin.
    const sign = i ? 1 : -1
    const pull = sign * (c * a - s * b + dx - x)
    const beyond = Math.max(0, pull - 0.24 * Math.abs(x))
    dx -= sign * visible * (beyond - 10 * Math.tanh(beyond / 10))
    bias.setComponent(2 * i, dx)
    bias.setComponent(2 * i + 1, dy)
    corners[i].set(c * a - s * b + dx, s * a + c * b + dy, x, y)
  }
}

// Keep the skin and the whiskers attached to the corners. The sweeping
// film is the material being displaced. The splats already move in their
// own coordinate system, so evaluate them at the displaced location.
export const mouthSkin = `
uniform vec4 corners[2], rims, acting, lip;
varying vec2 oralPoint;
vec2 mouthSkinDelta(vec2 d){
  vec4 corner=d.x<0.?corners[0]:corners[1];
  float span=max(58.,abs(corner.z));
  float t=clamp(abs(d.x)/span,0.,1.);
  vec2 motion=corner.xy-corner.zw;
  float arc=corner.w*t*t;
  float cap=1.-smoothstep(span,span+137.,abs(d.x));
  float distance=d.y-arc;
  float lower=smoothstep(-47.,51.,distance);
  float fall=1.-smoothstep(12.,mix(128.,183.,lower),abs(distance));
  vec2 center=mix(rims.xy,rims.zw,lower);
  vec2 drive=mix(center,motion,smoothstep(0.,1.12,t));
  // Once the distant corner goes behind the nose it no longer pulls
  // the outline of the cheek up with the visible smile.
  float farCorner=1.-smoothstep(36.,98.,abs(corner.z));
  drive*=1.-farCorner*smoothstep(.1,.93,t);
  return clamp(drive,vec2(-54.,-57.),vec2(54.,68.))*cap*fall*.9*acting.x;
}
`

export const mouthEnvelope = `
uniform vec4 corners[2], rims, bias;
uniform vec2 lipDepth;
varying vec2 oralPoint;
// Follow the curved opening, including the resting seam as it moves.
// The upper and lower boundaries meet at the filmed corner. Never
// repaint a fixed oval of moustache, chin or cheek around a small vowel.
float mouthEnvelope(vec2 d,vec4 corner,vec2 mid){
  float width=max(40.,abs(corner.x-mid.x));
  float t=abs(d.x-mid.x)/width;
  float curve=min(t*t,1.);
  float top=mix(min(rims.y,rims.w),corner.y,curve);
  float bottom=mix(max(rims.y,rims.w),corner.y,curve);
  float y=max(0.,max(top-d.y,d.y-bottom));
  float x=max(0.,(t-1.)*width);
  // The lower vermilion can be twice as deep on a rounded vowel.
  // Preserve its outside edge while tapering into the corner stubble.
  float depth=mix(lipDepth.x,lipDepth.y,smoothstep(top-4.,bottom+4.,d.y));
  float rim=mix(depth,16.,curve);
  return 1.-smoothstep(rim,rim+28.,length(vec2(x,y)));
}
`
