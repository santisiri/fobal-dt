// Keep only the numerical animation channels already sent to Beto. At
// half speed even the brief closure of both eyes can be inspected.
export function gestureReview() {
  const frames = []
  let start = null
  let index = 0
  return {
    reset() {
      frames.length = 0
      start = null
      index = 0
    },
    get playing() {
      return start !== null
    },
    get ready() {
      return frames.length > 1
    },
    toggle() {
      if (this.playing) this.reset()
      else if (this.ready) start = frames.at(-1).time
    },
    frame(time, pose, gaze) {
      if (this.playing) {
        const at = frames[0].time + (time - start) * 0.5
        if (at <= frames.at(-1).time) {
          while (index + 1 < frames.length && frames[index + 1].time <= at) index++
          return frames[index]
        }
        this.reset()
      }
      frames.push({ time, pose: { ...pose }, gaze: { ...gaze } })
      while (frames[0].time < time - 2 || frames.length > 300) frames.shift()
      return null
    },
  }
}

export function createLiveStudy(panel, view) {
  const rail = document.createElement('div')
  rail.id = 'beto-live'
  rail.setAttribute('role', 'group')
  rail.setAttribute('aria-label', 'Ángulo y repetición de tus gestos')
  rail.innerHTML = `
    <button type="button" data-angle="-69" aria-label="Perfil izquierdo" title="Ver a Caruso hacia la izquierda, 69°">← Perfil</button>
    <button type="button" data-angle="0" title="Seguir el giro de tu cabeza">Espejo</button>
    <button type="button" data-angle="69" aria-label="Perfil derecho" title="Ver a Caruso hacia la derecha, 69°">Perfil →</button>
    <button type="button" id="beto-replay"></button>`
  const angles = rail.querySelectorAll('[data-angle]')
  function select(degrees) {
    view.liveYaw = degrees ? (degrees * Math.PI) / 180 : null
    for (const option of angles)
      option.setAttribute('aria-pressed', String(Number(option.dataset.angle) === degrees))
  }
  for (const button of angles) button.onclick = () => select(Number(button.dataset.angle))
  const review = gestureReview()
  const replay = rail.querySelector('#beto-replay')
  function display() {
    replay.disabled = !review.ready
    replay.setAttribute('aria-pressed', String(review.playing))
    replay.textContent = review.playing ? 'Volver' : 'Repetir ½×'
    replay.title = review.playing ? 'Volver al vivo' : 'Ver los últimos dos segundos a media velocidad'
  }
  replay.onclick = () => {
    review.toggle()
    display()
  }
  function show(active) {
    if (active === !!rail.parentNode) return
    review.reset()
    select(0)
    display()
    if (active) panel.append(rail)
    else rail.remove()
  }
  return {
    show,
    frame(time, pose, gaze) {
      if (!rail.parentNode) return null
      const playing = review.playing
      const sample = review.frame(time, pose, gaze)
      if (review.playing !== playing || replay.disabled === review.ready) display()
      return sample
    },
  }
}
