// Match the projected size of a strand to the real drawing buffer, including
// device pixel ratio. Keep the same samples for an entire head turn.
export function fiberDetail(renderer, camera, viewport) {
  renderer.getDrawingBufferSize(viewport)
  const view = camera.view
  const height = viewport.y * (view?.enabled ? view.fullHeight / view.height : 1)
  return height * camera.zoom >= 1080
}
