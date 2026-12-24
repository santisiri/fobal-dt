import * as ort from 'onnxruntime-web/webgpu'
import wasm from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url'
import { decodeGLR } from './beto-gnm-fit.js'

ort.env.wasm.wasmPaths = { wasm: new URL(wasm, self.location.href).href }
ort.env.wasm.numThreads = 1
ort.env.logLevel = 'error'

const n = 448 * 448
const rgb = new Float32Array(3 * n)
let session, backend, model
async function load(useGPU) {
  backend = useGPU ? 'webgpu' : 'wasm'
  session = await ort.InferenceSession.create(model, {
    executionProviders: useGPU ? ['webgpu', 'wasm'] : ['wasm'],
    logSeverityLevel: 3,
  })
}

self.onmessage = async ({ data }) => {
  try {
    if (data.model) {
      model = data.model
      const adapter = await navigator.gpu?.requestAdapter().catch(() => null)
      if (adapter && !adapter.info?.isFallbackAdapter) {
        try {
          await load(true)
        } catch {
          await load(false)
        }
      } else await load(false)
      self.postMessage({ ready: true, backend })
      return
    }
    // The Lens Studio conversion accepts unnormalized RGB in NCHW order.
    const pixels = data.pixels
    for (let i = 0; i < n; i++) {
      rgb[i] = pixels[4 * i]
      rgb[n + i] = pixels[4 * i + 1]
      rgb[2 * n + i] = pixels[4 * i + 2]
    }
    const input = { rgb: new ort.Tensor('float32', rgb, [1, 3, 448, 448]) }
    let result
    try {
      result = await session.run(input)
    } catch (e) {
      if (backend !== 'webgpu') throw e
      await session.release().catch(() => {})
      await load(false)
      result = await session.run(input)
    }
    const fit = decodeGLR(result.points.data)
    result.points.dispose()
    self.postMessage({ fit, backend })
  } catch (error) {
    self.postMessage({ error: String(error.message || error) })
  }
}
