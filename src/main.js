import '@fontsource/barlow/latin-500.css'
import '@fontsource/barlow/latin-600.css'
import '@fontsource/barlow/latin-700.css'
import '@fontsource/barlow-condensed/latin-600.css'
import '@fontsource/barlow-condensed/latin-700.css'
import '@fontsource/barlow-condensed/latin-900-italic.css'
import './style.css'
import './barrio.css'
import './mirror-tools.css'
import { addMirrorTools } from './mirror-tools.js'
import { createStage } from './stage.js'
import { additionalPose, followPose } from './tracking.js'
import { createProfileCheck, portraitCameraPose } from './beto-mirror-check.js'
import { createSceneTracker } from './beto-scene-tracker.js'
import { pointerPose } from './coach-pointer.js'
import { createAudio } from './audio.js'
import { icon, tool } from './icons.js'
import { createCabala } from './cabala.js'
import { createChestGesture } from './chest-gesture.js'
import { createLiveHands } from './live-hands.js'
import { createBodyTracking } from './body-tracking.js'

import './preview.css'
const options = new URLSearchParams(location.search)
const mouthCheck = options.get('boca') === '1'
const check = mouthCheck ? createProfileCheck({ mouthOnly: true }) : null
let ready = false,
  sound = true,
  frozen = false,
  stage,
  mirrorCloseUp = true,
  medalPoint = null,
  time = 0,
  tracked = 'off',
  handStatus = 'off',
  detail = '',
  cameraPose = null
const $ = (id) => document.getElementById(id)
const hud = $('hud'),
  screen = $('game'),
  canvas = $('scene'),
  pause = $('pause-screen')
const audio = createAudio()
const cabala = createCabala((hit, beat) => {
  if (hit) audio.cue('medal', beat)
  refreshMedal()
})
function refreshMedal() {
  const button = $('cabala')
  if (button) {
    button.querySelector('span').textContent = cabala.label
    button.dataset.count = cabala.count
  }
}
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
const touch = matchMedia('(pointer:coarse)').matches
const tapKey = 'fobal-dt.medalla.v1'
let savedTaps
try {
  savedTaps = JSON.parse(localStorage.getItem(tapKey))
} catch {
  // Private browsing can disable storage.
}
let calibrating = options.get('calibrar') === '1'
const chest = createChestGesture((beat) => audio.cue('medal', beat), {
  saved: savedTaps,
  onCalibrated(levels) {
    calibrating = false
    try {
      localStorage.setItem(tapKey, JSON.stringify(levels))
    } catch {
      // The new sensitivity still applies to this game.
    }
  },
})
// The wide mirror also tracks shoulders, hands and the medal on the same stream.
const faceLens = () => mirrorCloseUp
const wantsHands = () => !faceLens() && stage?.hasHand && !frozen
const wantsBody = () => !faceLens() && stage?.volume && !frozen
let bodyStatus = 'off'
const posture = createBodyTracking()
let showTongue = false
const hands = createLiveHands()
const signalNames = {
  'gnm-webgpu': 'GNM · GPU',
  'gnm-wasm': 'GNM web',
  loading: 'Cargando GNM',
  calibrating: 'Ajustando GNM',
  fallback: 'MediaPipe',
}
function onSignal(value) {
  if (canvas.dataset.signal === (value || '')) return
  canvas.dataset.signal = value || ''
  const status = $('motion-source')
  if (status) status.textContent = value ? signalNames[value] + ' · ' : ''
}
let latestFace = -Infinity
let profileYaw
let headVelocity = null
const tracker = createSceneTracker({
  onQuality: onSignal,
  onFit(fit) {
    canvas.dataset.gnmFit = fit ? 'v4' : 'raw'
    canvas.dataset.gnmResidual = fit?.error.toFixed(3) ?? ''
  },
  wantsHands,
  wantsBody,
  onBody(result, face, aspect) {
    posture.sample(result, face, aspect, performance.now() / 1000)
  },
  onBodyStatus(value) {
    bodyStatus = value
    if (value !== 'ready') posture.reset()
  },
  onHands(result, face, aspect, time) {
    const received = performance.now() / 1000
    hands.sample(result, face, aspect, received)
    if (tracked === 'active') chest.sample(result, face, aspect, time, received)
  },
  onHandStatus(value) {
    handStatus = value
    if (value !== 'ready') {
      chest.reset()
      hands.reset()
    } else if (calibrating) chest.calibrate()
  },
  onState(state, message) {
    if (state === 'loading') {
      pointer.x = pointer.y = gaze.x = gaze.y = 0
      // Never finish a scripted or keyboard knock over a live gesture.
      cabala.reset()
      medalPoint = null
      lastMove = time
    }
    if (tracked === 'active' && state !== 'active') {
      pointer.x = pointer.y = 0
      lastMove = time
    }
    if (state === 'off' || state === 'loading' || state === 'error') check?.reset()
    if (state !== 'active') check?.pause()
    tracked = state
    detail = state === 'off' ? '' : message
    if (state === 'off' || state === 'error') onSignal(null)
    if (state !== 'active') {
      cameraPose = null
      headVelocity = null
      chest.reset()
    } else if (calibrating && handStatus === 'ready') chest.calibrate()
    showCamera()
  },
  onPose(value, heading) {
    const now = performance.now()
    if (now - latestFace > 180) headVelocity = null
    latestFace = now
    profileYaw = heading
    cameraPose = value
  },
})

const action = (id, text, style = 'gold', left = '', right = '') =>
  `<button class="action ${style}" data-action="${id}">${left ? icon(left) : ''}<span>${text}</span>${right ? icon(right) : ''}</button>`
const tag = (text) => `<div class="eyebrow">${text}</div>`
const inCamera = () => ['loading', 'active', 'searching'].includes(tracked)

function canTap() {
  return stage.volume && !inCamera() && !faceLens()
}
function tapMedal() {
  lastMove = time
  pointer.x = pointer.y = 0
  cabala.tap(time)
  refreshMedal()
}

function showHandCue(live, palms, body) {
  const cue = $('hand-cue')
  if (!cue) return
  const elbows = Number(body?.left?.weight > 0.35) + Number(body?.right?.weight > 0.35)
  const state =
    bodyStatus !== 'ready'
      ? bodyStatus
      : !(body?.weight > 0.38)
        ? 'searching'
        : elbows === 2
          ? 'elbows'
          : elbows
            ? 'elbow'
            : 'torso'
  if (cue.dataset.body !== state) {
    cue.dataset.body = state
    const description = $('motion-cue') ?? $('hint').firstElementChild
    description.textContent =
      state === 'elbows'
        ? 'Tu reflejo sigue el torso y los codos.'
        : state === 'torso' || state === 'elbow'
          ? 'Tu reflejo sigue el torso.'
          : state === 'searching'
            ? 'Tu reflejo sigue tu cara. Mostrá los hombros.'
            : 'Tu reflejo sigue tus gestos.'
  }
  const count = live?.count ?? 0
  const adjust = $('calibrate-taps')
  if (adjust) {
    const label = calibrating ? 'Cancelar ajuste' : 'Calibrar toques'
    if (adjust.textContent !== label) {
      adjust.querySelector('span').textContent = label
      adjust.setAttribute('aria-pressed', String(calibrating))
    }
    adjust.hidden = !live
  }
  let message = 'Preparando el seguimiento de manos…'
  if (handStatus === 'error') {
    message = 'Falló el seguimiento de manos. Apagá la cámara para usar T.'
  } else if (live) {
    if (live.tuning === 'done') message = '¡Listo! Sensibilidad ajustada.'
    else if (live.refused) message = '¡Dos, te dije! La tercera es yeta.'
    else if (count === 2) message = 'Dos y a jugar.'
    else if (live.tuning === 'rest' && live.visible) message = 'Dejá la mano quieta un instante.'
    else if (live.tuning === 'tap' && live.visible)
      message = count ? 'Otro igual, cuando quieras.' : 'Ahora, dos toques suaves.'
    else if (count === 1) message = 'Una más, Caruso…'
    else if (live.visible) message = 'Dos golpecitos con el índice.'
    else if (palms && !calibrating)
      message = palms.left && palms.right ? 'Caruso sigue las dos manos.' : 'Caruso sigue tu mano.'
    else if (live.cropped) message = 'Alejate un poco hasta mostrar el pecho.'
    else
      message = calibrating
        ? 'Llevá una mano al centro del pecho.'
        : 'Mostrá las manos o tocate el pecho.'
  }
  if (cue.dataset.count !== String(count)) cue.dataset.count = count
  const label = cue.querySelector('span')
  if (label.textContent !== message) label.textContent = message
}

function showCamera() {
  const control = $('camera-controls')
  if (!control) return
  const hasFocus = control.contains(document.activeElement)
  const text =
    tracked === 'active'
      ? wantsHands()
        ? 'Tu reflejo sigue tus gestos.'
        : faceLens()
          ? 'Acercate o alejate. Centrar fija tu distancia.'
          : 'Tu reflejo sigue tus gestos. Mirá de frente y tocá Centrar para recalibrar.'
      : detail ||
        (touch ? 'Deslizá el dedo para mover a Caruso.' : 'Mové el mouse para que Caruso te siga.')
  const camera = inCamera()
    ? action('camera', tracked === 'loading' ? 'Cancelar' : 'Apagar cámara', 'ghost', 'video')
    : action(
        'camera',
        calibrating && wantsHands() ? 'Calibrar con cámara' : 'Activar cámara',
        'gold',
        'video',
      )
  const center = tracked === 'active' ? action('center', 'Centrar', 'ghost center', 'center') : ''
  const go = action('next', 'Continuar', inCamera() ? 'gold' : 'ghost', '', 'arrow')
  const ritual =
    canTap() && !detail
      ? `<button id="cabala" data-action="medal" data-count="${cabala.count}" title="Tocar la medallita (T)"><b aria-hidden="true">32</b><span aria-live="polite">${cabala.label}</span><i aria-hidden="true"></i></button>`
      : ''
  const handCue =
    tracked === 'active' && wantsHands()
      ? `<button id="calibrate-taps" data-action="calibrate" aria-pressed="false" hidden>${icon('tune')}<span></span></button>
        <span id="hand-cue" data-count="0"><b aria-hidden="true">32</b><span aria-live="polite"></span><i aria-hidden="true"></i></span>`
      : ''
  control.classList.toggle('with-hands', !!handCue)
  const source = signalNames[canvas.dataset.signal]
  const hint =
    tracked === 'active'
      ? `<b id="motion-source">${source ? source + ' · ' : ''}</b><span id="motion-cue">${text}</span>`
      : text
  control.innerHTML = `${ritual || `<p id="hint"><span>${hint}</span>${handCue}</p>`}<div class="actions">${camera}${center}${go}</div>`
  if (hasFocus) control.querySelector('button').focus({ preventScroll: true })
}

function display() {
  hud.innerHTML =
    (mirrorCloseUp ? '' : tag('Final por el ascenso') + '<h1 class="funes">Caruso</h1>') +
    '<div id="camera-controls"></div>'
  showCamera()
  requestAnimationFrame(() => hud.classList.add('show'))
}
function syncTools() {
  tool($('sound'), sound ? 'sound' : 'muted', sound ? 'Silenciar (M)' : 'Activar sonido (M)')
  tool(
    $('full'),
    document.fullscreenElement ? 'shrink' : 'full',
    document.fullscreenElement ? 'Salir de pantalla completa (F)' : 'Pantalla completa (F)',
  )
  $('full').hidden = !document.fullscreenEnabled
  tool($('pause'), 'pause', 'Pausa (Esc)')
}

function toggleSound() {
  sound = !sound
  audio.setEnabled(sound && !frozen)
  if (sound && !frozen) audio.unlock()
  syncTools()
}
async function fullscreen() {
  if (!document.fullscreenEnabled) return
  try {
    if (document.fullscreenElement) await document.exitFullscreen()
    else await screen.requestFullscreen()
  } catch {
    /* The embedding page can prevent fullscreen. */
  }
}

function freeze(value) {
  if (value === frozen) return
  frozen = value
  showTongue = false
  audio.setEnabled(sound && !value)
}
function showDialog(dialog) {
  if (!ready || frozen) return
  freeze(true)
  dialog.showModal()
}
for (const dialog of screen.querySelectorAll('dialog')) {
  dialog.addEventListener('close', () => freeze(document.hidden))
  dialog.addEventListener('click', (e) => {
    if (e.target !== dialog) return
    const { left, right, top, bottom } = dialog.getBoundingClientRect()
    if (e.clientX < left || e.clientX > right || e.clientY < top || e.clientY > bottom) dialog.close()
  })
}
$('close-club').onclick = () => $('club').close()
$('archive').onclick = () => showDialog($('club'))
$('pause').onclick = () => showDialog(pause)
$('sound').onclick = () => {
  if (ready) toggleSound()
}
$('full').onclick = fullscreen
document.addEventListener('fullscreenchange', syncTools)
document.addEventListener('visibilitychange', () => {
  if (document.hidden && inCamera()) tracker.stop()
  if (ready) freeze(document.hidden || !!screen.querySelector('dialog[open]'))
})
window.addEventListener('pagehide', () => {
  if (inCamera()) tracker.stop()
})
function handle(id) {
  if (!ready || frozen) return
  audio.unlock()
  if (id === 'next') return showDialog($('avance'))
  if (id === 'medal' && canTap()) {
    tapMedal()
    return
  }
  if (id === 'camera') {
    if (inCamera()) tracker.stop()
    else tracker.start()
    return
  }
  if (id === 'center') {
    if (tracker.recenter()) {
      headVelocity = null
      check?.reset()
      hands.reset()
      posture.reset()
      if (calibrating) chest.calibrate()
      else chest.reset()
    }
    return
  }
  if (id === 'calibrate' && wantsHands() && handStatus === 'ready' && tracked === 'active') {
    calibrating = !calibrating
    if (calibrating) chest.calibrate()
    else chest.reset()
    return
  }
}
hud.addEventListener('click', (e) => {
  const b = e.target.closest('[data-action]')
  if (b) handle(b.dataset.action)
})
const pointer = { x: 0, y: 0 },
  gaze = { x: 0, y: 0 }
const pose = {
  ...additionalPose,
  intent: 0,
  steer: 0,
  x: 0,
  y: 0,
  approach: 0,
  yaw: 0,
  pitch: 0,
  roll: 0,
  blinkLeft: 0,
  blinkRight: 0,
  jaw: 0,
  smile: 0,
  brow: 0,
  wide: 0,
}
let lastMove = -10
function mirrorTarget() {
  if (inCamera()) return {}
  const reaction = !faceLens() && !reduced && cabala.pose(time)
  if (reaction) return reaction
  const age = time - lastMove
  return { ...pointerPose(gaze, pointer, age), steer: age < 3.8 ? 1 : 0 }
}

function follow(e) {
  if (frozen || !ready) return
  if (inCamera() || e.target.closest('button, dialog, #beto-study')) return
  if (canTap() && e.target === canvas) {
    // Keep the first spot active as the camera opens up. A double tap
    // should still land if the pendant has moved under the player's finger.
    const { clientX: x, clientY: y } = e
    const repeat =
      medalPoint && time - medalPoint.time < 1.6 && Math.hypot(x - medalPoint.x, y - medalPoint.y) < 26
    if (repeat || stage.onMedal(x, y)) {
      if (e.type === 'pointerdown') {
        audio.unlock()
        medalPoint = { x, y, time }
        tapMedal()
      }
      return
    }
  }
  if (e.target !== canvas && e.pointerType !== 'mouse') return
  const x = (2 * e.clientX) / screen.clientWidth - 1
  const y = (2 * e.clientY) / screen.clientHeight - 1
  // Leave the most extreme diagonals for direct camera input.
  pointer.x = Math.max(-1, Math.min(1, x))
  pointer.y = Math.max(-1, Math.min(1, y)) * 0.58
  lastMove = time
}

document.addEventListener('pointermove', follow)
canvas.addEventListener('pointerdown', follow)
document.addEventListener('keydown', (e) => {
  if (!ready || frozen || e.repeat || e.altKey || e.metaKey || e.ctrlKey) return
  const key = e.key.toLowerCase()
  if (key === 'escape') {
    e.preventDefault()
    showDialog(pause)
    return
  }
  if (e.target.closest('input, select, textarea')) return
  if ((key === 'enter' || key === ' ') && !e.target.closest('button,a')) {
    e.preventDefault()
    handle('next')
    return
  }
  if (key === 'm') toggleSound()
  if (key === 'f') fullscreen()
  if (key === 'c') handle('camera')
  if (key === 'l' && stage.volume) showTongue = true
  if (key === 't' && canTap()) handle('medal')
  if (key === 'r' && tracked === 'active') handle('center')
})
document.addEventListener('keyup', (e) => {
  if (e.key.toLowerCase() === 'l') showTongue = false
})
let last = performance.now()
function frame(now) {
  const delta = Math.max(0, Math.min(0.1, (now - last) / 1000))
  last = now
  if (frozen || document.hidden) {
    requestAnimationFrame(frame)
    return
  }
  time += delta
  // Separate where the coach is looking from camera movement. In a
  // close-up only the eyes and head follow the pointer, not the lens.
  const look = cameraPose ?? pointer
  const fade = inCamera()
    ? Number(!!cameraPose && !mirrorCloseUp)
    : 1 - Math.min(1, Math.max(0, (time - lastMove - 2.5) / 1.3))
  const smooth = 1 - Math.exp(-delta * 7)
  gaze.x += (look.x * fade - gaze.x) * smooth
  gaze.y += (look.y * fade - gaze.y) * smooth
  const filmedCamera = cameraPose && stage.hasHappy && canvas.dataset.happy !== 'off'
  if (!filmedCamera) headVelocity = null
  const desiredPose = filmedCamera
    ? portraitCameraPose(cameraPose, profileYaw)
    : (cameraPose ?? mirrorTarget())
  followPose(
    pose,
    showTongue ? { ...desiredPose, tongueOut: 1 } : desiredPose,
    delta,
    !!cameraPose,
    filmedCamera ? (headVelocity ??= {}) : null,
  )
  const ritual = canTap()
  if (ritual) cabala.advance(time)
  const live =
    tracked === 'active' && wantsHands() && handStatus === 'ready' ? chest.render(now / 1000) : null
  const palms = wantsHands() && handStatus === 'ready' ? hands.render(now / 1000) : null
  const body = wantsBody() && bodyStatus === 'ready' ? posture.render(now / 1000) : null
  if (tracked === 'active' && wantsHands()) showHandCue(live, palms, body)
  const hand = live?.hand ?? (ritual && !reduced ? cabala.hand(time) : null)
  screen.classList.toggle('touching-medal', !!palms || (!!hand && hand.lift > 0.08))

  stage.render({
    t: time,
    gaze: mirrorCloseUp ? undefined : gaze,
    pose,
    medalAge: live?.age ?? (ritual ? cabala.age(time) : Infinity),
    hand,
    palms,
    body,
    mirrorCloseUp,
    tracked: !!cameraPose,
    reduced,
  })
  if (check && tracked === 'active') {
    const cue = $('motion-cue')
    if (!faceLens() || !cue || now - latestFace > 150) check.pause()
    else {
      const line = check.observe(now, canvas.dataset, true, latestFace, pose.mouthClose)
      if (cue.textContent !== line) cue.textContent = line
    }
  }
  requestAnimationFrame(frame)
}
async function init() {
  syncTools()
  const [prepared] = await Promise.all([createStage(canvas), document.fonts.ready])
  stage = prepared
  if (!stage.hasHappy) throw Error('Falló la carga del retrato.')
  screen.classList.add('funes-mirror', 'mirror-portrait')
  addMirrorTools(
    screen,
    canvas,
    mirrorCloseUp,
    (near) => {
      mirrorCloseUp = near
      screen.classList.toggle('mirror-portrait', near)
      display()
    },
    options.get('prueba') === 'nube',
  )
  $('stamp').innerHTML = icon('pin') + '<b>El Galpón</b><i></i>' + icon('clock') + '<time>20:55</time>'
  ready = true
  display()
  last = performance.now()
  frame(last)
  $('loader').classList.add('done')
}
init().catch((error) => {
  console.error(error)
  $('loader').innerHTML =
    '<p>No se pudo cargar el espejo. Revisá tu conexión y usá un navegador con aceleración gráfica y WebGL 2.</p><button class="action gold">Volver a intentar</button>'
  $('loader').querySelector('button').onclick = () => location.reload()
})
