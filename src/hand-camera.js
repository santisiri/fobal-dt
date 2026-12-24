export function createHandCamera(files, root, onHands, onStatus) {
  const options = {
    baseOptions: { modelAssetPath: root + '/hand_landmarker.task', delegate: 'CPU' },
    runningMode: 'VIDEO',
    numHands: 2,
    minHandDetectionConfidence: 0.36,
    minHandPresenceConfidence: 0.36,
    minTrackingConfidence: 0.5,
  }
  return createReader(files, options, 'hands', onHands, onStatus)
}

export function createBodyCamera(files, root, onBody, onStatus) {
  const options = {
    baseOptions: { modelAssetPath: root + '/pose_landmarker_lite.task', delegate: 'CPU' },
    runningMode: 'VIDEO',
    numPoses: 1,
    minPoseDetectionConfidence: 0.4,
    minPosePresenceConfidence: 0.4,
    minTrackingConfidence: 0.5,
    outputSegmentationMasks: false,
  }
  return createReader(files, options, 'body', onBody, onStatus)
}

// Each graph gets its own worker and at most one frame in flight. A slow
// shoulder estimate must never queue up the fingers or delay a tap. Keep
// the matching face in the window, in unmirrored camera coordinates.
function createReader(files, options, kind, onResult, onStatus = () => {}) {
  const body = kind === 'body'
  let worker, detector, pending
  let ready = false,
    closed = false,
    fallback = false
  let previous = -Infinity,
    interval = body ? 64 : 32

  function terminate() {
    worker?.terminate()
    worker = pending = null
    detector?.close()
    detector = null
    ready = false
  }

  function close() {
    closed = true
    terminate()
    onStatus('off')
  }

  function started() {
    ready = true
    onStatus('ready')
  }

  function fail() {
    terminate()
    onStatus('error')
  }

  // Some browsers do not provide OffscreenCanvas WebGL in workers. Use a
  // throttled graph on the main thread there, after the face sample.
  async function useMainThread() {
    if (closed || fallback) return
    fallback = true
    if (ready) onStatus('loading')
    terminate()
    try {
      const { HandLandmarker, PoseLandmarker } = await import('@mediapipe/tasks-vision')
      if (closed) return
      const task = body ? PoseLandmarker : HandLandmarker
      const model = await task.createFromOptions(files, options)
      if (closed) return model.close()
      detector = model
      interval = body ? 110 : 50
      started()
    } catch {
      if (!closed) fail()
    }
  }

  function deliver(result, frame) {
    if (!frame || frame.cancelled || closed) return
    onResult(result.landmarks.length ? result : null, frame.face, frame.aspect, frame.now / 1000)
  }

  async function start() {
    onStatus('loading')
    if (!window.Worker || !window.OffscreenCanvas || !window.createImageBitmap) return useMainThread()
    try {
      const { default: url } = await import('@mediapipe/tasks-vision?url')
      if (closed) return
      const active = new Worker(new URL('./hand-worker.js', import.meta.url))
      worker = active
      worker.onmessage = ({ data }) => {
        if (worker !== active) return
        if (data.failed) return useMainThread()
        if (data.ready) return started()
        const frame = pending
        pending = null
        deliver(body ? data.pose : data.result, frame)
      }
      worker.onerror = (event) => {
        event.preventDefault()
        useMainThread()
      }
      worker.onmessageerror = useMainThread
      worker.postMessage({ vision: new URL(url, document.baseURI).href, files, options, kind })
    } catch {
      useMainThread()
    }
  }

  async function send(video, frame) {
    pending = frame
    let bitmap
    try {
      bitmap = await createImageBitmap(video)
      if (pending !== frame || frame.cancelled) {
        bitmap.close()
        pending = null
        return
      }
      worker.postMessage({ bitmap, now: frame.now }, [bitmap])
    } catch {
      bitmap?.close()
      useMainThread()
    }
  }

  function invalidate() {
    if (pending) pending.cancelled = true
  }

  function sample(video, face, now) {
    if (!ready || pending || now - previous < interval) return
    previous = now
    const frame = { face, now, aspect: video.videoWidth / video.videoHeight }
    if (worker) return send(video, frame)
    const start = performance.now()
    let result
    try {
      result = detector.detectForVideo(video, now)
    } catch {
      fail()
      return
    }
    const duration = performance.now() - start
    interval = body ? Math.min(210, Math.max(110, duration * 7)) : Math.min(110, Math.max(50, duration * 4))
    deliver(result, frame)
  }

  start()
  return { sample, invalidate, close }
}
