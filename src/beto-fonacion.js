import { LinearFilter, MathUtils, TextureLoader, Vector2, Vector3, Vector4 } from 'three'

// Random-access video texture. Frame order during play is controlled by
// the live mouth, not the MP4 clock. Avoid seeks and decoder latency.
const smooth = (a, b, v) => MathUtils.smoothstep(v, a, b)

export function prepareTakes(meta) {
  return [-1, 1].map((side) => {
    const frames = meta.frames.filter((f) => f.side === side)
    const order = (group) =>
      group
        .map((frame) => ({
          ...frame,
          gap: frame.bottom[1] - frame.top[1],
        }))
        .sort((a, b) => a.gap - b.gap)
    return {
      speech: order(frames.filter((f) => f.clip.startsWith('extremo') && !f.round)),
      round: order(frames.filter((f) => f.round)),
      shout: order(frames.filter((f) => f.clip.startsWith('grito'))),
    }
  })
}

export function sampleTake(take, gap) {
  const i = take.findIndex((frame) => frame.gap >= gap)
  if (i <= 0) {
    const frame = take[i < 0 ? take.length - 1 : 0]
    return [frame, frame, 0]
  }
  const from = take[i - 1],
    to = take[i]
  return [from, to, smooth(from.gap, to.gap, gap)]
}

export async function loadPhonation() {
  const path = import.meta.env.BASE_URL + 'art/beto-fonacion/'
  const response = await fetch(path + 'atlas.json')
  if (!response.ok) throw Error('Registro de fonación ausente')
  const meta = await response.json()
  const takes = prepareTakes(meta)
  if (!takes.every((t) => t.speech.length >= 2 && t.round.length >= 1))
    throw Error('Faltan perfiles en el atlas')
  const texture = await new TextureLoader().loadAsync(path + 'atlas.png')
  if (texture.image.width !== meta.width || texture.image.height !== meta.height) {
    texture.dispose()
    throw Error('Tamaño de atlas incorrecto')
  }
  texture.flipY = false
  texture.generateMipmaps = false
  texture.minFilter = texture.magFilter = LinearFilter
  return { texture, meta, takes }
}

export function bindPhonation(video, position) {
  const aperture = new Vector4(),
    corner = new Vector2(),
    blend = new Vector4()
  const frames = Array.from({ length: 8 }, () => new Vector4())
  const scale = new Vector4(),
    farLip = new Vector4()
  if (video) scale.set(1 / video.meta.width, 1 / video.meta.height, ...video.meta.cell)
  const uniforms = {
    voiceAtlas: { value: video?.texture ?? null },
    voiceScale: { value: scale },
    voiceBlend: { value: blend },
    voiceFrames: { value: frames },
    innerLips: { value: aperture },
    innerCorner: { value: corner },
    farLip: { value: farLip },
  }
  const point = new Vector3()
  function frameAt(i, frame) {
    frames[2 * i].set(...frame.top, ...frame.bottom)
    frames[2 * i + 1].set(...frame.corner, ...frame.origin)
    const mid = (frame.top[0] + frame.bottom[0]) * 0.5
    const width = mid - frame.corner[0]
    farLip.setComponent(i, Math.abs(width) > 1 ? ((frame.farX ?? mid) - mid) / width : 0)
  }
  function update(pose, yaw, matrix, view, rate, field) {
    blend.set(0, 0, 0, 0)
    if (!video) return
    const { jaw, smile, round } = pose
    const angle = Math.abs(yaw)
    const intensity = smooth(34, 43, angle) * smooth(0.04, 0.16, jaw) * (1 - smooth(0.34, 0.82, smile))
    if (intensity < 0.001) return
    const side = Math.sign(yaw)
    const take = video.takes[Number(side > 0)]
    for (const [i, id] of [12282, 12280, side > 0 ? 11283 : 5155].entries()) {
      point.fromBufferAttribute(position, id).applyMatrix4(matrix)
      const x = point.x * view.x * rate,
        y = -point.y * view.y * rate
      if (i === 2) corner.set(x, y)
      else {
        aperture.setComponent(i * 2, x)
        aperture.setComponent(i * 2 + 1, y)
      }
    }
    // The most distant visible point on the wet rim moves inwards as
    // the head turns. Follow the opposite arc in the rolled image plane
    // while retaining the true vertical opening of the incisors.
    const roll = MathUtils.degToRad(pose.roll ?? 0)
    const dx = side * Math.cos(roll),
      dy = -side * Math.sin(roll)
    let distance = 0
    for (const id of side > 0 ? [4637, 4659] : [10765, 10787]) {
      point.fromBufferAttribute(position, id).applyMatrix4(matrix)
      distance += dx * (point.x * view.x * rate - 0.5 * (aperture.x + aperture.z))
      distance += dy * (-point.y * view.y * rate - 0.5 * (aperture.y + aperture.w))
    }
    const rim = 0.5 * distance - MathUtils.lerp(7, 17, round)
    aperture.x += rim * dx
    aperture.z += rim * dx
    aperture.y += rim * dy
    aperture.w += rim * dy
    const shouting = take.shout.length && round < 0.5
    const amount = shouting
      ? smooth(0.48, 0.68, jaw) * (1 - smooth(0.16, 0.5, round))
      : smooth(0.5, 0.95, round)
    const span = aperture.w - aperture.y
    if (span < 3) return
    // At three-quarter angles the frontal photograph still supplies the
    // teeth. Match its measured opening before the side take takes over.
    const handoff = 1 - smooth(38, 48, angle)
    if (field && handoff > 0) {
      const top = field.landmark(13),
        bottom = field.landmark(14)
      const photo = Math.hypot(bottom[0] - top[0], bottom[1] - top[1])
      const shift = handoff * MathUtils.clamp((span - photo) * 0.5, -14, 27)
      const downX = Math.sin(roll) * shift,
        downY = Math.cos(roll) * shift
      aperture.x += downX
      aperture.y += downY
      aperture.z -= downX
      aperture.w -= downY
    }
    const [a, b, mix] = sampleTake(take.speech, jaw * take.speech.at(-1).gap)
    const aux = shouting ? take.shout : take.round
    const [c, d, other] = sampleTake(aux, jaw * aux.at(-1).gap * (shouting ? 1 : 2.1))
    frameAt(0, a)
    frameAt(1, b)
    frameAt(2, c)
    frameAt(3, d)
    blend.set(mix, other, amount, intensity * smooth(5, 19, span))
  }
  return { uniforms, update }
}

export const videoMouth = `
uniform sampler2D voiceAtlas;
uniform vec4 voiceScale,voiceBlend,voiceFrames[8],innerLips,farLip;
uniform vec2 innerCorner;
vec4 readTake(int i,vec2 at) {
  vec4 lips=voiceFrames[i];
  vec4 corner=voiceFrames[i+1];
  vec2 middle=(lips.xy+lips.zw)*.5;
  // Limit extrapolation through the distant lip at the contour. Outside
  // the vermilion, preserve native beard scale even for narrow vowels.
  vec2 span=lips.zw-lips.xy;
  float edgeY=clamp(at.y,-.5,.5);
  float spillY=(at.y-edgeY)*length(innerLips.zw-innerLips.xy);
  float edge=farLip[i/2];
  float atRim=mix(edge,.18,smoothstep(.08,.54,abs(at.y))*.72);
  float forward=max(-at.x,0.);
  float horizontal=max(0.,at.x)-forward/(1.+forward*3.);
  float along=horizontal-atRim*max(0.,1.-horizontal);
  vec2 px=middle+along*(corner.xy-middle)+edgeY*span+vec2(0.,spillY);
  vec2 margin=min(px-corner.zw,corner.zw+voiceScale.zw-px);
  float valid=smoothstep(3.,22.,min(margin.x,margin.y));
  vec3 c=texture2D(voiceAtlas,px*voiceScale.xy).rgb;
  // The studio surround is neutral grey. Only reject it on the far
  // silhouette so neutral-coloured teeth are preserved in the opening.
  float spill=(1.-smoothstep(.02,.105,c.r-c.b))*(1.-smoothstep(-.38,-.10,at.x));
  float w=valid*(1.-spill);
  return vec4(w*c,w);
}
vec3 speak(vec3 source,vec2 p,float seen){
  if(voiceBlend.w<.001)return source;
  vec2 mid=.5*(innerLips.xy+innerLips.zw);
  vec2 lateral=innerCorner-mid,vertical=innerLips.zw-innerLips.xy;
  float det=lateral.x*vertical.y-lateral.y*vertical.x;
  if(abs(det)<50.)return source;
  vec2 q=p-mid;
  vec2 at=vec2(q.x*vertical.y-q.y*vertical.x,q.y*lateral.x-q.x*lateral.y)/det;
  vec2 radius=(at-vec2(.30,0.))/vec2(.93,.68+(at.y>0.?92.:40.)/max(18.,vertical.y));
  float gate=1.-smoothstep(.64,1.37,dot(radius,radius));
  if(gate<.001)return source;
  vec4 frame=mix(readTake(0,at),readTake(2,at),voiceBlend.x);
  if(voiceBlend.z>.001){
    vec4 aux=mix(readTake(4,at),readTake(6,at),voiceBlend.y);
    frame=mix(frame,aux,voiceBlend.z);
  }
  vec3 tint=vec3(.948,.927,.915);
  float inner=1.-smoothstep(.5,1.1,dot(radius,radius));
  float exposure=mix(voiceBlend.w,smoothstep(.18,.78,voiceBlend.w),inner);
  return mix(source,frame.rgb*tint/max(.001,frame.a),frame.a*gate*exposure*seen);
}
`
