import { liveTarget, pitchLimit } from './beto-vivo-control.js'

const clip = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v))
const degrees = 180 / Math.PI
const axes = ['yaw', 'pitch', 'roll']
const angleLimits = { yaw: 30, pitch: pitchLimit, roll: 12 }
const sceneLimits = { yaw: 0.85, pitch: 0.65, roll: 0.75 }

// Bind a slow measurement to the fast sample that produced it. Never
// substitute a delayed head rotation or replay a blink after it finished.
export function createCorrection() {
  let origin, last
  const reset = () => {
    origin = last = null
  }
  function accept(fit, face, time) {
    if (!fit || fit.confidence < 0.2) {
      last = null
      return false
    }
    if (!origin) {
      if (Math.max(Math.abs(face.yaw), Math.abs(face.pitch), Math.abs(face.roll)) > 0.19) return false
      origin = {}
      for (const k of axes) origin[k] = fit[k] - face[k]
    }
    const bias = {}
    for (const k of axes) {
      // The weak perspective fit has a different angular gain than the
      // perspective camera, especially on deep nods. Bound its contribution.
      const delta = (fit[k] - origin[k]) * (k === 'pitch' ? 0.79 : 0.92) - face[k]
      if (Math.abs(delta) > 0.5) {
        last = null
        return false
      }
      bias[k] = clip(delta * degrees, -5, 5)
    }
    last = { fit, face, time, bias }
    return true
  }
  function correct(p, face, now, scene = false) {
    if (!last) return false
    const { fit, face: input, time, bias } = last
    const age = now - time
    if (age < 0 || age > 650) return false
    const motion = Math.hypot(...axes.map((k) => face[k] - input[k]))
    const w = fit.confidence * clip((650 - age) / 350) * clip(1 - motion / 0.21)
    if (w <= 0) return false
    // The in-game pose uses radians and separate jaw, smile and lip seal.
    // The isolated portrait uses degrees and a residual mouth aperture.
    const source = scene ? input : (last.source ??= liveTarget(input))
    const limits = scene ? sceneLimits : angleLimits
    const gain = (0.32 * w) / (scene ? degrees : 1)
    for (const k of axes) {
      p[k] = clip(p[k] + bias[k] * gain, -limits[k], limits[k])
    }
    const lids = scene ? ['blinkLeft', 'blinkRight'] : ['blinkL', 'blinkR']
    for (const [i, k] of lids.entries()) {
      const gap = fit.eyes[i]
      if (gap == null) continue
      const same = clip(1 - Math.abs(source[k] - p[k]) / 0.42)
      const closed = clip((0.57 - 0.12 * p.smile - gap) / 0.31)
      // A fast full wink takes precedence. Resolve uncertain half-open lids.
      const ambiguous = 1 - Math.abs(2 * p[k] - 1) * 0.85
      p[k] += w * same * ambiguous * 0.75 * (closed - p[k])
    }
    if (fit.mouth != null) {
      const same = clip(1 - Math.abs(source.jaw - p.jaw) / 0.19 - Math.abs(source.smile - p.smile) / 0.24)
      const gap = scene
        ? clip((fit.mouth - 0.19) * 0.39)
        : clip((fit.mouth - 0.19 - 0.75 * p.smile) / (1.65 - 0.55 * p.smile))
      const contact = scene ? (p.mouthClose ?? 0) : 0
      p.jaw += w * same * (1 - contact) * 0.38 * clip(gap - p.jaw, -0.32, 0.32)
    }
    return true
  }
  return { reset, accept, correct }
}

// One sample in flight, no video queue, and no processing before camera opt-in.
export function createGLR(onQuality) {
  const correction = createCorrection()
  let worker,
    ready,
    failed,
    pending,
    last,
    ctx,
    timeout,
    epoch = 0
  const reset = () => {
    epoch++
    last = -Infinity
    correction.reset()
    ctx?.clearRect(0, 0, 448, 448)
  }
  function stop() {
    clearTimeout(timeout)
    worker?.terminate()
    worker = ctx = pending = null
    ready = failed = false
    reset()
  }
  function fallback(message) {
    stop()
    failed = true
    console.warn('GLR no disponible', message)
    onQuality('fallback')
  }
  function start() {
    onQuality('loading')
    const instance = (worker = new Worker(new URL('./beto-glr-worker.js', import.meta.url), {
      type: 'module',
    }))
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 448
    ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true })
    instance.onerror = (e) => {
      if (instance === worker) fallback(e.message)
    }
    instance.onmessage = ({ data }) => {
      if (instance !== worker) return
      clearTimeout(timeout)
      if (data.error) return fallback(data.error)
      if (data.ready) {
        ready = true
        onQuality('calibrating')
        return
      }
      const sample = pending
      pending = null
      if (sample?.epoch !== epoch) return
      const accepted =
        performance.now() - sample.time < 650 && correction.accept(data.fit, sample.face, sample.time)
      onQuality(accepted ? 'gnm-' + data.backend : 'calibrating')
    }
    timeout = setTimeout(() => fallback('Tiempo de carga agotado'), 45000)
    instance.postMessage({
      model: new URL(import.meta.env.BASE_URL + 'glr/GLR.onnx', document.baseURI).href,
    })
  }
  function measure(face, { video, landmarks: points, now }) {
    if (failed) return null
    try {
      if (!worker) {
        reset()
        start()
      }
      if (ready && !pending && now - last >= 68 && video.readyState >= 2) {
        const w = video.videoWidth,
          h = video.videoHeight
        const top = points[10],
          bottom = points[152],
          a = points[234],
          b = points[454]
        const x = ((a.x + b.x) * w) / 2,
          y = ((top.y + bottom.y) * h) / 2
        const side = Math.max(Math.abs(b.x - a.x) * w * 1.48, Math.abs(bottom.y - top.y) * h * 1.25)
        if (!(side > 48)) return null
        ctx.fillStyle = '#777'
        ctx.fillRect(0, 0, 448, 448)
        ctx.drawImage(video, x - side / 2, y - side / 2, side, side, 0, 0, 448, 448)
        const pixels = ctx.getImageData(0, 0, 448, 448).data
        pending = { epoch, face, time: now }
        last = now
        timeout = setTimeout(() => fallback('Sin respuesta'), 12000)
        worker.postMessage({ pixels }, [pixels.buffer])
      }
      return correction
    } catch (e) {
      fallback(e.message)
      return null
    }
  }
  return { measure, reset, stop }
}
