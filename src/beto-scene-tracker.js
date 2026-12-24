import { createTracker } from './tracking.js'
import { createGLR } from './beto-glr.js'
import { createAdaptiveTarget } from './beto-vivo-adaptive.js'
import { createV4Solver } from './beto-gnm-projection.js'

// Web uses the game's one camera, including its hand, body and tongue
// observations. Preview supplies its own calibrated pose and owns its camera.
export function createSceneTracker(events, makeCamera = createTracker, makeGLR = createGLR) {
  const adaptive = createAdaptiveTarget({ scene: true })
  const projection =
    new URLSearchParams(globalThis.location?.search).get('gnmfit') === '0' ? null : createV4Solver()
  function reset() {
    adaptive.reset()
    projection?.reset()
    events.onFit?.(null)
  }
  const glr = makeGLR(events.onQuality)
  return makeCamera({
    ...events,
    onState(state, message) {
      if (state !== 'active') {
        reset()
        if (state === 'off' || state === 'error') glr.stop()
        else glr.reset()
      }
      events.onState(state, message)
    },
    onPose(face, frame) {
      // Recenter synchronously emits the new origin without a camera frame.
      // No pending fit from before that change can affect the new reference.
      if (!frame) {
        reset()
        glr.reset()
        events.onPose(face)
        return
      }
      const correction = glr.measure(face, frame)
      const pose = adaptive.update(face, frame.landmarks, frame.aspect, frame.now, correction)
      const fit = projection?.update(pose, frame)
      events.onFit?.(fit ?? null)
      const heading =
        fit && Number.isFinite(frame.profileYaw)
          ? Math.max(-1.4, Math.min(1.4, frame.profileYaw + fit.yawShift))
          : frame.profileYaw
      events.onPose(pose, heading)
    },
  })
}
