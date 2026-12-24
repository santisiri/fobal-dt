import { MathUtils, TextureLoader, VideoTexture, LinearFilter, Vector3, Vector4 } from 'three'
import { sweepAnchors, cell } from './beto-barrido-rig.js'
import { createSweepSampler } from './beto-barrido-pose.js'

const count = sweepAnchors.length
const { smoothstep, clamp, lerp } = MathUtils

// The continuous take and the pose cache share a timeline. Only playback
// uses a running decoder clock. A settled portrait can request a still.
export async function loadSweep(renderer, params, direct = false) {
  const option = params.get('barrido')
  if (option === '0' || params.get('profundidad') === '0') return null
  const fixture = import.meta.env.DEV && option === 'prueba'
  const base =
    import.meta.env.BASE_URL + (fixture ? 'test-results/beto-barrido/prueba/' : 'art/beto-barrido/')
  const data = await fetch(base + 'registro.json')
  if (!data.ok || !data.headers.get('content-type')?.includes('json')) return null
  const meta = await data.json()
  if (meta.version !== 1 || !meta.frames.length || !meta.frames.every((f) => f.points.length === count))
    throw Error('Registro de barrido incompatible')
  const sheets = []
  try {
    for (const file of meta.files) {
      if (!/^textura-\d+-[a-f0-9]+\.jpg$/.test(file)) throw Error('Registro de textura inválido')
      const map = await new TextureLoader().loadAsync(base + file)
      sheets.push(map)
      if (map.image.width !== meta.width || map.image.height !== meta.height)
        throw Error('Atlas de giro incompleto')
      map.flipY = false
      map.generateMipmaps = false
      map.minFilter = map.magFilter = LinearFilter
      renderer.initTexture(map)
    }
  } catch (e) {
    sheets.forEach((s) => s.dispose())
    throw e
  }
  const movie =
    (direct || params.get('plano') === 'barrido') && meta.track.length
      ? prepareMovie(base + 'barrido.mp4', renderer.domElement, meta)
      : null
  return { sheets, meta, movie, fixture }
}

function prepareMovie(url, canvas, meta) {
  const video = document.createElement('video')
  canvas.addEventListener('sweep-pause', () => video.pause())
  video.muted = video.playsInline = true
  video.preload = 'auto'
  const texture = new VideoTexture(video)
  texture.flipY = false
  let presented = -1,
    waiting = false,
    denied = false,
    previous = -1
  function received(time) {
    presented = clamp(Math.round(time * meta.fps), 0, meta.track.length - 1)
    canvas.dataset.textureFrame = String(presented)
    texture.needsUpdate = true
    canvas.dataset.sweepReady = String(!waiting && video.readyState >= 2 && !video.seeking)
  }
  if (video.requestVideoFrameCallback) {
    const next = (_, frame) => {
      received(frame.mediaTime)
      video.requestVideoFrameCallback(next)
    }
    video.requestVideoFrameCallback(next)
  }
  video.onseeked = () => {
    waiting = false
    received(video.currentTime)
  }
  video.onloadeddata = () => received(video.currentTime)
  video.src = url
  function at(seconds, paused) {
    if (seconds == null || !Number.isFinite(seconds) || video.error || video.readyState < 2) {
      if (seconds == null) {
        video.pause()
        previous = -1
      }
      return null
    }
    const fps = meta.fps
    seconds = clamp(seconds, 0, (meta.track.length - 1) / fps)
    const target = clamp(Math.floor(seconds * fps + 1e-5), 0, meta.track.length - 1)
    if (!video.requestVideoFrameCallback && video.readyState >= 2 && !video.seeking)
      received(video.currentTime)
    const drift = seconds - video.currentTime
    if (paused || denied) {
      video.pause()
      if (!waiting && presented !== target && target !== previous) {
        waiting = true
        video.currentTime = (target + 0.05) / fps
      }
    } else {
      if (!waiting && Math.abs(drift) > 0.22) {
        waiting = true
        video.currentTime = seconds
      }
      video.playbackRate = clamp(1 + drift * 0.85, 0.9, 1.12)
      if (video.paused && !video.ended && !waiting)
        video.play().catch((e) => {
          if (e.name === 'NotAllowedError') denied = true
        })
    }
    previous = waiting ? -1 : target
    if (
      waiting ||
      video.seeking ||
      video.readyState < 2 ||
      presented < 0 ||
      Math.abs(presented - target) > (paused ? 0 : 2)
    )
      return null
    return { texture, row: meta.track[presented] }
  }
  return { at, pause: () => video.pause() }
}

export function bindSweep(asset, position, canvas) {
  const controls = Array.from({ length: count }, () => new Vector4())
  const images = controls.map(() => new Vector4())
  const param = new Vector4(),
    motion = new Vector4(),
    rectA = new Vector4(),
    rectB = new Vector4(),
    mapSize = new Vector4()
  const uniforms = {
    sweepParam: { value: param },
    sweepMotion: { value: motion },
    sweepScreen: { value: controls },
    sweepPhotos: { value: images },
    sweepA: { value: null },
    sweepB: { value: null },
    sweepRectA: { value: rectA },
    sweepRectB: { value: rectB },
    sweepSize: { value: mapSize },
  }
  const sample = asset && createSweepSampler(asset.meta.frames)
  const pt = new Vector3(),
    v = new Vector3()
  const camera = [0, 0]
  canvas.dataset.sweep = asset ? (asset.fixture ? 'prueba' : String(asset.meta.frames.length)) : '0'
  function update(pose, yaw, pitch, matrix, view, rate) {
    param.x = 0
    if (!asset) return null
    const { sheets, meta, movie } = asset
    const seconds = canvas.dataset.barrido
    const direct = movie?.at(
      seconds == null ? null : Number(seconds),
      canvas.dataset.sweepPaused === 'true',
    )
    if (canvas.dataset.sweepOff === 'true') {
      canvas.dataset.sweepSource = 'off'
      return null
    }
    let a, b, t, weight
    if (direct?.row?.quality > 0) {
      a = b = direct.row
      weight = direct.row.quality
      t = 0
      uniforms.sweepA.value = uniforms.sweepB.value = direct.texture
      rectA.set(0, 0, 0, 0)
      rectB.copy(rectA)
      mapSize.set(1 / 1248, 1 / 1664, 1248, 1664)
    } else {
      const match = sample(yaw, -pitch)
      a = meta.frames[match.a]
      b = meta.frames[match.b]
      t = match.t
      weight = match.weight
      uniforms.sweepA.value = sheets[a.sheet]
      uniforms.sweepB.value = sheets[b.sheet]
      rectA.set(...a.origin, ...a.uv)
      rectB.set(...b.origin, ...b.uv)
      mapSize.set(1 / meta.width, 1 / meta.height, ...cell)
    }
    const sourceYaw = lerp(a.yaw, b.yaw, t)
    camera[0] = sourceYaw
    camera[1] = -lerp(a.pitch, b.pitch, t)
    canvas.dataset.sweepSource = direct?.row?.quality > 0 ? 'video' : 'angular'
    canvas.dataset.sweepFrames = a.frame + ',' + b.frame
    if (weight < 0.001) return null
    // Stable coverage around the two eyes and vermilion. Gaze, eyelids
    // and voiced consonants always follow the existing expressive field.
    param.set(weight, t, Math.sin(MathUtils.degToRad(pose.roll)), Math.cos(MathUtils.degToRad(pose.roll)))
    motion.set(
      Math.max(pose.smile, pose.jaw, pose.round),
      Math.max(Math.abs(pose.browL), Math.abs(pose.browR)),
      sourceYaw,
      rate,
    )
    for (let i = 0; i < count; i++) {
      const [ids, , confidence, side] = sweepAnchors[i]
      pt.set(0, 0, 0)
      for (const id of ids) pt.add(v.fromBufferAttribute(position, id))
      pt.multiplyScalar(1 / ids.length).applyMatrix4(matrix)
      // The observed eye on the far side becomes unreliable first.
      const far = smoothstep(sourceYaw * side, 20, 51)
      controls[i].set(pt.x * view.x * rate, -pt.y * view.y * rate, confidence * (1 - 0.985 * far), 0)
      images[i].set(...a.points[i], ...b.points[i])
    }
    return camera
  }
  return { uniforms, update, pause: () => asset?.movie?.pause() }
}

export const sweepVertex = `
uniform vec4 sweepParam,sweepScreen[${count}],sweepPhotos[${count}],viewToHead;
varying vec4 sweepPx;
// A local similarity fit at each live vertex. Fit the two photographs
// independently so their pores travel with the face before blending.
vec4 fitSweep(vec2 p){
 vec2 centre=vec2(0.);
 vec4 mean=vec4(0.),along=vec4(0.),across=vec4(0.);
 float total=0.,energy=0.;
 for(int i=0;i<${count};i++){
  vec2 d=sweepScreen[i].xy-p;
  float h=1./(1.+dot(d,d)/8200.);
  float w=sweepScreen[i].z*h*h;
  vec4 observed=sweepPhotos[i]-sweepPhotos[0];
  centre+=w*d;
  mean+=w*observed;
  along+=w*d.x*observed;
  across+=w*d.y*observed;
  energy+=w*dot(d,d);
  total+=w;
 }
 centre/=total;
 mean/=total;
 along-=total*centre.x*mean;
 across-=total*centre.y*mean;
 float inv=1./max(.00001,energy-total*dot(centre,centre));
 vec2 scale=(along.xz+across.yw)*inv;
 vec2 spin=(along.yw-across.xz)*inv;
 vec4 uv=mean+sweepPhotos[0];
 uv.xz-=centre.x*scale-centre.y*spin;
 uv.yw-=centre.y*scale+centre.x*spin;
 return uv;
}
`
export const sweepPosition = `
 sweepPx=vec4(0.);
 if(sweepParam.x>.001){
  vec4 ndc=projectionMatrix*viewMatrix*surfaceWorld;
  sweepPx=fitSweep(ndc.xy/ndc.w*viewToHead.xy*viewToHead.zw);
 }
`
export const sweepFragment = `
uniform vec4 sweepParam,sweepMotion,sweepScreen[${count}],sweepRectA,sweepRectB,sweepSize;
uniform sampler2D sweepA,sweepB;
varying vec4 sweepPx;
vec4 sweepRead(sampler2D image,vec2 px,vec4 rect){
 vec2 q=px-rect.xy;
 vec2 border=min(q,sweepSize.zw-q);
 float mask=smoothstep(5.,75.,min(border.x,border.y));
 vec3 color=texture2D(image,(q+rect.zw)*sweepSize.xy).rgb;
 // Reject the neutral studio background without a hard chroma key
 // on the salt-and-pepper hairs.
 float flesh=smoothstep(.032,.115,color.r-color.b);
 float protect=1.-smoothstep(146.,328.,min(px.x,1248.-px.x));
 mask*=mix(1.,flesh,protect);
 return vec4(color*mask,mask);
}
vec3 sweepPaint(vec3 source,vec3 rest,vec2 p,float seen){
 if(sweepParam.x<.001||seen<.001)return source;
 float side=abs(rest.x-9.);
 float skin=smoothstep(42.,150.,rest.z)*(1.-smoothstep(162.,214.,side));
 float distant=(rest.x-9.)*sign(sweepMotion.z);
 float grazing=smoothstep(25.,47.,abs(sweepMotion.z));
 skin*=1.-grazing*smoothstep(-4.,72.,distant);
 // Keep the native brow ridge near silhouettes, where a few pixels of
 // the studio wall would otherwise stretch across the forehead.
 skin*=1.-.84*grazing*smoothstep(-84.,20.,distant)*smoothstep(246.,336.,rest.y);
 skin*=smoothstep(-65.,15.,rest.y+.001*side*side)*(1.-smoothstep(327.,420.,rest.y+.0013*side*side));
 if(skin<.001)return source;
 mat2 upright=mat2(sweepParam.w,sweepParam.z,-sweepParam.z,sweepParam.w);
 vec2 de1=upright*(p-sweepScreen[1].xy),de2=upright*(p-sweepScreen[2].xy);
 vec2 orbit=vec2(102.,47.+28.*sweepMotion.y);
 float eye=min(length(de1/orbit),length(de2/orbit));
 float area=smoothstep(.77,1.55,eye);
 vec2 lip=upright*(p-sweepScreen[4].xy);
 vec2 mouthSize=vec2(197.+40.*sweepMotion.x,95.+69.*sweepMotion.x);
 area*=smoothstep(.63,1.23,length(lip/mouthSize));
 vec4 a=sweepRead(sweepA,sweepPx.xy,sweepRectA);
 vec4 b=sweepParam.y>.001?sweepRead(sweepB,sweepPx.zw,sweepRectB):a;
 vec4 photo=mix(a,b,sweepParam.y);
 float weight=skin*area*seen*photo.w*sweepParam.x;
 return mix(source,photo.rgb/max(.001,photo.w)*vec3(.948,.927,.915),.94*weight);
}
`
