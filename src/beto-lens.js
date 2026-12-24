import { icon, tool } from './icons.js'
import { headDegrees } from './beto-rehearsal.js'

// zoom is relative to the ordinary game lens. x and y are the offset of
// the centre in the unzoomed view, in fractions of its width and height.
const clamp = (x, a, b) => Math.min(b, Math.max(a, x))

// Keep the angles on the lens, separate from the captured pose. Resuming
// the rehearsal or returning to the live mirror clears both overrides.
export function turnControl(bar, view, vault = false, free = false, face = false) {
  const group = document.createElement('div')
  group.id = 'beto-turn'
  group.hidden = true
  const factors = { ...headDegrees, jaw: 100, smile: 100 }
  const row = (key, label, name, limit, min = -limit) => `<label for="beto-${key}">${label}</label>
    <input id="beto-${key}" name="${key}" aria-label="${name}" type="range" min="${min}" max="${limit}" step="1">
    <output for="beto-${key}"></output>`
  group.innerHTML = `${row('yaw', 'Giro', 'Giro de la cabeza', free ? 78 : 55)}
    ${face ? row('pitch', 'Mentón', 'Inclinación de la cabeza', 21, -20) : vault ? row('pitch', 'Mentón', 'Inclinación de la cabeza', 22) : ''}
    ${face ? row('jaw', 'Boca', 'Apertura de la boca', 100, 0) + row('smile', 'Sonrisa', 'Intensidad de la sonrisa', 100, 0) : ''}
    <button type="button" aria-label="Restablecer giro${vault ? ' e inclinación' : ''}" title="Volver al ángulo inicial">${icon('repeat')}</button>`
  bar.append(group)
  const sliders = group.querySelectorAll('input')
  function display(slider) {
    const degrees = slider.valueAsNumber
    if (factors[slider.name] === 100) {
      slider.nextElementSibling.value = degrees + '%'
      slider.setAttribute('aria-valuetext', degrees + ' por ciento')
      return
    }
    slider.nextElementSibling.value = degrees.toString().replace('-', '−') + '°'
    slider.setAttribute('aria-valuetext', degrees + (Math.abs(degrees) === 1 ? ' grado' : ' grados'))
  }
  for (const slider of sliders) {
    slider.oninput = () => {
      view[slider.name] = slider.valueAsNumber / factors[slider.name]
      if (face) slider.classList.add('fixed')
      display(slider)
    }
  }
  const restore = group.querySelector('button')
  if (face) {
    group.classList.add('face-turn')
    restore.title = 'Soltar los controles fijados y volver al seguimiento'
    restore.setAttribute('aria-label', restore.title)
  }
  if (free) {
    const swap = document.createElement('button')
    swap.id = 'beto-swap'
    swap.type = 'button'
    tool(swap, 'swap', 'Cambiar de perfil')
    restore.before(swap)
    swap.onclick = () => {
      const yaw = sliders[0]
      yaw.valueAsNumber = -yaw.valueAsNumber || -52
      yaw.oninput()
    }
  }
  // Reflect the measured gesture on every free axis. Dragging one
  // control must not turn the other three into frozen overrides.
  let sample
  function sync(pose, force = false) {
    sample = pose
    for (const slider of sliders) {
      const key = slider.name
      const base =
        key === 'smile' ? ((pose?.smileLeft ?? 0) + (pose?.smileRight ?? 0)) * 0.5 : (pose?.[key] ?? 0)
      const value = Math.round((view[key] ?? base) * factors[key])
      if (!force && value === slider.valueAsNumber) continue
      slider.valueAsNumber = value
      display(slider)
    }
  }
  function hold(pose, shot) {
    group.hidden = !pose
    sample = pose
    restore.onclick = () => {
      for (const slider of sliders) {
        view[slider.name] = shot?.[slider.name] ?? null
        slider.classList.remove('fixed')
      }
      sync(sample, true)
    }
    restore.onclick()
  }
  hold.sync = (pose) => {
    if (group.hidden) hold(pose)
    else sync(pose)
  }
  hold.hide = () => {
    if (!group.hidden) hold(null)
  }
  return hold
}

export function zoomAt(view, value, u = 0.5, v = 0.5) {
  const zoom = clamp(value, 1, 5)
  const delta = 1 / view.zoom - 1 / zoom
  const edge = (1 - 1 / zoom) * 0.5
  view.x = clamp(view.x + delta * (u - 0.5), -edge, edge)
  view.y = clamp(view.y + delta * (v - 0.5), -edge, edge)
  view.zoom = zoom
  if (zoom === 1) view.focus = ''
}

export function createBetoLens(
  canvas,
  canInspect,
  initial,
  { fine, vault, integral, volume, free, cloud, inspectFootprints } = {},
) {
  const bar = document.createElement('div')
  bar.id = 'beto-lens'
  bar.setAttribute('role', 'group')
  bar.setAttribute('aria-label', 'Acercar el espejo')
  bar.innerHTML = `
    ${volume ? '<button type="button" data-focus="rostro" title="Rostro completo" aria-label="Rostro completo">Cara</button>' : ''}
    <button type="button" data-focus="ojos">Ojos</button>
    <button type="button" data-focus="boca">Boca</button>
    <button type="button" data-focus="pelo">Pelo</button>
    ${fine ? '<button type="button" data-focus="orejas">Orejas</button>' : ''}
    <i></i>
    <button type="button" aria-label="Alejar" title="Alejar" data-zoom="-1">−</button>
    <button type="button" aria-label="Restablecer zoom" title="Volver al plano inicial" data-zoom="0"></button>
    <button type="button" aria-label="Acercar" title="Acercar" data-zoom="1">+</button>`
  const presets = [...bar.querySelectorAll('[data-focus]')]
  const [minus, readout, plus] = bar.querySelectorAll('[data-zoom]')
  if (integral) {
    const toggle = document.createElement('button')
    toggle.id = 'beto-cloud'
    toggle.type = 'button'
    tool(toggle, 'splats', 'Ver gaussianas')
    // The loader already applied the URL, including a mouth-only view.
    // Don't override its scope until the first manual toggle.
    let enabled = cloud === '1' || cloud === 'boca'
    toggle.setAttribute('aria-pressed', String(enabled))
    toggle.onclick = () => {
      enabled = !enabled
      inspectFootprints(enabled)
      toggle.setAttribute('aria-pressed', String(enabled))
    }
    bar.append(toggle)
  }
  const view = { zoom: 1, x: 0, y: 0, focus: '' }
  const hold = fine ? turnControl(bar, view, vault, free) : null
  const fingers = new Map()
  function display() {
    canvas.classList.toggle('beto-macro', view.zoom > 1)
    for (const button of presets)
      button.setAttribute('aria-pressed', String(button.dataset.focus === view.focus))
    readout.textContent = Number(view.zoom.toFixed(1)).toString().replace('.', ',') + '×'
    minus.disabled = view.zoom === 1
    plus.disabled = view.zoom === 5
  }
  function reset() {
    fingers.clear()
    canvas.classList.remove('beto-drag')
    zoomAt(view, 1)
    display()
  }
  function focus(name, magnification) {
    if (!presets.some((btn) => btn.dataset.focus === name) || (view.focus === name && !magnification))
      return reset()
    const aspect = canvas.clientWidth / canvas.clientHeight
    // Keep both eyes in frame on tablets. Portrait phone screens show
    // one eye if the player zooms further with a pinch or the + control.
    const fit = Math.min(1, Math.max(0.47, aspect / 1.27))
    const base = magnification ?? { rostro: 1.4, ojos: 3.6, boca: 4.2, pelo: 2.5, orejas: 4 }[name]
    // Leave room for both rows of controls on a landscape phone.
    let clearance = 1
    if (name === 'orejas') clearance = clamp((canvas.clientHeight - 187) / 410, 0.58, 1)
    if (vault && name === 'boca' && aspect > 1)
      clearance = clamp((canvas.clientHeight - 168) / 288, 0.53, 1)
    const zoom = name === 'rostro' ? base : base * (name === 'ojos' ? fit : Math.sqrt(fit)) * clearance
    Object.assign(view, { zoom: Math.round(zoom * 10) / 10, x: 0, y: 0, focus: name })
    display()
  }
  for (const button of presets) button.onclick = () => focus(button.dataset.focus)
  readout.onclick = reset
  for (const button of [minus, plus])
    button.onclick = () => {
      zoomAt(view, view.zoom + Number(button.dataset.zoom) * 0.5)
      display()
    }
  canvas.addEventListener(
    'wheel',
    (event) => {
      if (!canInspect() || !event.deltaY) return
      event.preventDefault()
      const speed = event.deltaMode === 1 ? 0.06 : event.ctrlKey ? 0.012 : 0.002
      zoomAt(
        view,
        view.zoom * Math.exp(-event.deltaY * speed),
        event.offsetX / canvas.clientWidth,
        event.offsetY / canvas.clientHeight,
      )
      display()
    },
    { passive: false },
  )
  canvas.addEventListener('dblclick', () => {
    if (canInspect() && view.zoom > 1) reset()
  })
  // Keep pointer coordinates in CSS pixels. CSS never magnifies the canvas.
  function measure() {
    const [a, b = a] = fingers.values()
    return {
      x: (a.clientX + b.clientX) / 2 / canvas.clientWidth,
      y: (a.clientY + b.clientY) / 2 / canvas.clientHeight,
      distance: Math.max(1, Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY)),
    }
  }
  canvas.addEventListener('pointerdown', (e) => {
    if (
      !canInspect() ||
      e.button !== 0 ||
      fingers.size > 1 ||
      (e.pointerType === 'mouse' && view.zoom <= 1)
    )
      return
    fingers.set(e.pointerId, e)
    canvas.setPointerCapture(e.pointerId)
    if (view.zoom > 1) canvas.classList.add('beto-drag')
  })
  canvas.addEventListener('pointermove', (e) => {
    if (!fingers.has(e.pointerId) || !canInspect()) return
    const previous = measure()
    fingers.set(e.pointerId, e)
    if (view.zoom <= 1 && fingers.size < 2) return
    e.stopPropagation()
    const point = measure()
    zoomAt(view, (view.zoom * point.distance) / previous.distance, previous.x, previous.y)
    const edge = (1 - 1 / view.zoom) / 2
    view.x = clamp(view.x + (previous.x - point.x) / view.zoom, -edge, edge)
    view.y = clamp(view.y + (previous.y - point.y) / view.zoom, -edge, edge)
    display()
  })
  const release = (e) => {
    fingers.delete(e.pointerId)
    if (!fingers.size) canvas.classList.remove('beto-drag')
  }
  for (const key of ['pointerup', 'pointercancel', 'lostpointercapture'])
    canvas.addEventListener(key, release)
  focus(initial)
  return { bar, view, reset, focus, hold }
}
