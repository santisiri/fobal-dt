// Keep this a classic worker: the same WASM loader as the face graph defines
// ModuleFactory through importScripts. Only the Tasks JS bundle is an ES module.
let detector, body
self.onmessage = async ({ data }) => {
  const { vision, files, options, bitmap, now } = data
  try {
    if (vision) {
      const { HandLandmarker, PoseLandmarker } = await import(/* @vite-ignore */ vision)
      body = data.kind === 'body'
      const task = body ? PoseLandmarker : HandLandmarker
      detector = await task.createFromOptions(files, options)
      self.postMessage({ ready: true })
    } else {
      const result = detector.detectForVideo(bitmap, now)
      self.postMessage(body ? { pose: result } : { result })
    }
  } catch {
    self.postMessage({ failed: true })
  } finally {
    bitmap?.close()
  }
}
