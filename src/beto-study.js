import { icon } from './icons.js'
import { createLiveStudy } from './beto-live.js'
import { turnControl } from './beto-lens.js'
import {
  betoRehearsal,
  rehearsalProfiles,
  diagonalRehearsal,
  bodyRehearsal,
  imageMoments,
  macroShots,
  fineShots,
  vaultShots,
  integralShots,
  volumeShots,
  freeShots,
  profileGaze,
  headDegrees,
} from './beto-rehearsal.js'
import { betoLayers, betoReference, betoVersions } from './beto-versions.js'
import { expressionScores, followPose } from './tracking.js'

const defaultDuration = 12
const fps = 30
const clips = ['Sonrisa', 'Arenga', 'Duda']
const takeLength = 5 * fps
const takes = {
  actuacion: { offset: 0, frames: clips.length * takeLength, label: 'Las tres tomas · 15 s' },
}
for (const [i, name] of clips.entries())
  takes['actuacion-' + name.toLowerCase()] = {
    offset: i * takeLength,
    frames: takeLength,
    label: name + ' · 5 s',
  }

// Only the comparison based on video needs this optional numeric track.
// A broken take must never leave an old expression in an unmeasured channel.
export async function loadBetoPerformance() {
  const response = await fetch(import.meta.env.BASE_URL + 'art/beto-video-actuacion.json')
  if (!response.ok) return null
  const poses = await response.json()
  if (!Array.isArray(poses) || poses.length !== takes.actuacion.frames) return null
  const keys = [
    ...Object.keys(expressionScores({})),
    'x',
    'y',
    'yaw',
    'pitch',
    'roll',
    'approach',
    'intent',
    'steer',
  ]
  if (!poses.every((pose) => keys.every((key) => Number.isFinite(pose?.[key]) && Math.abs(pose[key]) <= 2)))
    return null
  return poses
}

// Use the same seconds as the video texture. The timeline is 30 Hz and the
// motion is 24 Hz. Interpolate in source time, without a second tracking lag.
export function sweepSampler({ fps: rate, track } = {}) {
  if (rate !== 24 || !Array.isArray(track) || track.length < 2) return null
  const valid = (p) => p && [p.yaw, p.pitch, p.roll].every(Number.isFinite)
  if (!track.some(valid)) return null
  const neutral = { ...expressionScores({}), x: 0, y: 0, approach: 0, intent: 0, steer: 0 }
  const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n))
  const sample = (seconds, held = false) => {
    const frame = seconds * rate
    const at = clamp(held ? Math.floor(frame + 1e-5) : frame, 0, track.length - 1)
    let a = Math.floor(at)
    let b = Math.ceil(at)
    // Keep the clock running across a missed landmark near a profile.
    while (a >= 0 && !valid(track[a])) a--
    while (b < track.length && !valid(track[b])) b++
    if (a < 0) a = b
    if (b === track.length) b = a
    const weight = a === b ? 0 : (at - a) / (b - a)
    const angle = (key) => track[a][key] + weight * (track[b][key] - track[a][key])
    // coach.update multiplies yaw by 1.15 and applies YXZ(pitch, yaw, -roll).
    // The source is unmirrored and a positive measured pitch lifts the chin.
    const yaw = clamp(angle('yaw'), -55, 55) / headDegrees.yaw
    const pitch = clamp(angle('pitch') / headDegrees.pitch, -0.38, 0.39)
    const roll = clamp((-angle('roll') * Math.PI) / 180, -0.4, 0.4)
    const pose = { ...neutral, yaw, pitch, roll }
    const left = track[a].controls,
      right = track[b].controls
    if (left && right) {
      for (const key in left) {
        if (Object.hasOwn(neutral, key) && Number.isFinite(left[key]) && Number.isFinite(right[key]))
          pose[key] = clamp(left[key] + weight * (right[key] - left[key]), -1, 1)
      }
    }
    // The far iris disappears on a turn. Favour the direction of the
    // head progressively instead of allowing the hidden eye to steer.
    pose.gazeX = 0.66 * profileGaze(yaw) + (1 - Math.min(1, Math.abs(yaw) * 1.45)) * pose.gazeX
    pose.gazeY = 0.58 * pitch + (1 - Math.min(1, Math.abs(pitch) * 2)) * pose.gazeY
    return pose
  }
  // HappyWan includes the final endpoint in its 24 Hz track.
  sample.duration = Math.max(1, Math.round((track.length - 1) / rate))
  return sample
}

export async function loadBetoSweep() {
  const fixture = import.meta.env.DEV && new URLSearchParams(location.search).get('barrido') === 'prueba'
  const response = await fetch(
    import.meta.env.BASE_URL +
      (fixture ? 'test-results/beto-barrido/prueba/' : 'art/beto-barrido/') +
      'registro.json',
  )
  return response.ok ? sweepSampler(await response.json()) : null
}

export const emotions = {
  enojado: 'Enojado',
  triste: 'Triste',
  divertido: 'Divertido',
  preocupado: 'Preocupado',
}

// Only the emotion study needs these small numeric tracks. The four
// full-resolution films stay in the gallery, outside the game bundle.
export async function loadBetoEmotions() {
  const entries = await Promise.all(
    Object.keys(emotions).map(async (name) => {
      const response = await fetch(import.meta.env.BASE_URL + 'art/beto-emociones/' + name + '.json')
      if (!response.ok) throw Error('No se pudo cargar la toma de Caruso ' + name)
      const data = await response.json()
      const sample = sweepSampler(data)
      if (
        data.clip !== name ||
        sample?.duration !== 8 ||
        !data.track.every(
          (p) => p.controls && Number.isFinite(p.controls.jaw) && Number.isFinite(p.controls.brow),
        )
      )
        throw Error('La actuación de Caruso ' + name + ' está incompleta')
      return [name, sample]
    }),
  )
  return Object.fromEntries(entries)
}

// Reconstruct just the requested pose with the same smoothing as the
// comparison movie. Seeking backwards never inherits a later expression.
function seekPose(frame, current, image, fine, free, sideStudy) {
  const pose = Object.fromEntries(Object.keys(current).map((key) => [key, 0]))
  for (let i = 0; i <= frame; i++)
    followPose(
      pose,
      sideStudy ? rehearsalProfiles(i / fps) : betoRehearsal(i / fps, true, true, image, fine, free),
      1 / fps,
    )
  return pose
}

function createTimeline(onHold, onSeek, image, closeup, shots, performance, duration) {
  const rail = document.createElement('div')
  rail.id = 'beto-timeline'
  rail.innerHTML = `<button type="button"></button>
    <input type="range" aria-label="Fotograma del ensayo" min="0" max="${duration * fps - 1}" value="0">
    <span></span>`
  const button = rail.querySelector('button')
  const range = rail.querySelector('input')
  const label = rail.querySelector('span')
  let caption
  button.onclick = () => onHold(false)
  range.oninput = () => onSeek(range.valueAsNumber)
  if (image) {
    const picker = document.createElement('label')
    picker.className = 'beto-gestures'
    caption = picker.appendChild(document.createTextNode('Gestos'))
    const menu = picker.appendChild(document.createElement('select'))
    menu.setAttribute('aria-label', 'Elegir gesto de Caruso')
    menu.add(new Option('Elegí un gesto', ''))
    menu.options[0].disabled = true
    if (performance) {
      const group = document.createElement('optgroup')
      group.label = 'Tomas de HappyWan en bucle'
      for (const [id, take] of Object.entries(takes)) group.append(new Option(take.label, id))
      menu.append(group)
      menu.add(new Option('Caruso en vivo · Seguimiento con cámara', 'vivo'))
      menu.add(new Option('Comparar el fotograma 51 en alta resolución', 'fotograma'))
      menu.add(new Option('Ensayo original · 12 s', 'ensayo'))
    }
    let moments = menu
    if (closeup) {
      const profiles = document.createElement('optgroup')
      profiles.label = 'Gestos de perfil'
      const presets = document.createElement('optgroup')
      presets.label = 'Primeros planos'
      for (const [id, shot] of Object.entries(shots)) {
        const group = Object.hasOwn(freeShots, id) ? profiles : presets
        group.append(new Option(shot.name, id))
      }
      if (profiles.childElementCount) menu.append(profiles)
      moments = document.createElement('optgroup')
      moments.label = 'Gestos en el encuadre actual'
      menu.append(presets, moments)
    }
    for (const [frame, caption] of imageMoments) moments.append(new Option(caption, String(frame)))
    menu.value = ''
    // A native menu may stay open past the end of a short rehearsal.
    // Pause on opening so the bar remains in place while picking a pose.
    menu.onpointerdown = () => onHold(true)
    menu.onkeydown = (event) => {
      event.stopPropagation()
      if (!['Tab', 'Escape'].includes(event.key)) onHold(true)
    }
    menu.onchange = () => {
      if (!menu.value) return
      if (Number.isInteger(Number(menu.value))) onSeek(Number(menu.value), true)
      else closeup(menu.value)
      menu.value = ''
    }
    rail.append(picker)
  }
  return {
    rail,
    sequence(take) {
      range.max = (take?.frames ?? duration * fps) - 1
      if (caption) caption.nodeValue = 'Gestos'
      label.textContent = ''
    },
    paused(value) {
      button.innerHTML = icon(value ? 'play' : 'pause')
      button.title = value ? 'Reanudar ensayo' : 'Pausar ensayo'
      button.setAttribute('aria-label', button.title)
    },
    update(age, take) {
      const frame = Math.min(Number(range.max), Math.round(age * fps))
      const text = (frame / fps).toFixed(2).replace('.', ',') + ' s'
      if (label.textContent === text) return
      if (take) {
        const clip = clips[Math.floor((take.offset + frame) / takeLength)]
        if (caption.nodeValue !== clip) caption.nodeValue = clip
      }
      range.valueAsNumber = frame
      label.textContent = text
      range.setAttribute('aria-valuetext', text)
    },
  }
}

// Inspection runs on the room clock, even when the rehearsal clock is held.
// Only override the render angle. Never feed a manual turn back into tracking.
export function rehearsalTurn(initial = null) {
  const view = { yaw: null, pitch: null }
  // Both sliders are temporary lens overrides. Let each angle coast back
  // independently when the take resumes or the player presses Reset.
  function channel(key, origin = null) {
    let shown = null,
      last = null,
      release = null
    function sample(now, angle) {
      const base = origin ?? angle
      const dt = last == null ? 0 : Math.max(0, now - last)
      last = now
      if (view[key] != null) {
        release = null
        shown ??= base
        shown += (view[key] - shown) * (1 - Math.exp(-dt * 21))
        if (Math.abs(view[key] - shown) < 0.0006) shown = view[key]
      } else if (shown != null) {
        release ??= { at: now, from: shown }
        const t = Math.min(1, (now - release.at) / 0.54)
        shown = t === 1 ? null : release.from + (base - release.from) * t * t * (3 - 2 * t)
      }
      return shown ?? origin
    }
    sample.reset = () => {
      view[key] = shown = last = release = null
    }
    return sample
  }
  const angle = channel('yaw', initial)
  const inclination = channel('pitch')
  return {
    view,
    angle,
    inclination,
    reset() {
      angle.reset()
      inclination.reset()
    },
  }
}

export function createBetoStudy(
  screen,
  stage,
  clock,
  onRehearsal,
  gaussians = false,
  lens,
  performance,
  fusion,
) {
  const duration = fusion?.sweep?.duration ?? defaultDuration
  const panel = document.createElement('div')
  panel.id = 'beto-study'
  panel.setAttribute('role', 'group')
  panel.setAttribute('aria-label', 'Rostro de Caruso')
  const portrait = gaussians === 'retrato'
  const { image, nine, profiles, detail, macro, fine, vault, integral, volume, free } =
    betoLayers(gaussians)
  const shots = {
    ...(free && freeShots),
    ...(volume && volumeShots),
    ...(integral && integralShots),
    ...(vault && vaultShots),
    ...(fine && fineShots),
    ...macroShots,
  }
  const fit = betoVersions[gaussians]
  if (fit) panel.classList.add('portrait-study')
  const reference = betoReference(gaussians, stage)
  const base = betoVersions[reference]
  const available = base && stage[fit.ready]
  const controls = fusion
    ? `
    <button data-beto="gnm" aria-pressed="false" title="Ver la cabeza GNM original">GNM</button>
    <button data-beto="vivo" aria-pressed="${!stage.hasHappy}" title="Ver las gaussianas sobre la cabeza GNM"><span>GNM +&nbsp;</span>splats</button>
    ${stage.hasHappy ? '<button data-beto="happywan" aria-pressed="true" title="Usar directamente el rostro filmado de Caruso">HappyWan</button>' : ''}
    <button id="beto-shot" aria-pressed="${fusion.close}"></button>`
    : base
      ? `
    <button data-beto="${reference}" aria-pressed="${!available}" title="${base.title ?? base.label}">${detail && stage.hasImage && !macro ? 'Base' : base.label}</button>
    <button data-beto="${gaussians}" aria-pressed="${available}"
      ${
        available
          ? `title="${fit.title}"`
          : 'disabled style="opacity:.55;cursor:not-allowed" title="El ajuste entrenado todavía no está disponible"'
      }>${fit.label}</button>`
      : portrait
        ? `
    <button data-beto="anterior" title="Ver la versión anterior de Caruso" aria-pressed="false">Anterior</button>
    <button data-beto="retrato" title="Ver la cara de Caruso dibujada con gaussianas" aria-pressed="true">Retrato</button>`
        : `
    <button data-beto="anterior" aria-pressed="false">Anterior</button>
    <button data-beto="gnm" aria-pressed="${!gaussians}">GNM</button>
    ${gaussians ? '<button data-beto="gaussianas" title="GNM con gaussianas" aria-pressed="true">GNM + GS</button>' : ''}`
  panel.innerHTML = `${controls}<button id="beto-demo"></button>`
  // Keep camera, frame and actor fixed during comparisons.
  const compareHappy = fusion?.compareCloud || fusion?.compareSkin
  if (compareHappy) {
    const before = panel.querySelector('[data-beto="gnm"]')
    const after = panel.querySelector('[data-beto="happywan"]')
    before.dataset.beto = 'happywan-prev'
    before.textContent = 'Anterior'
    before.title = fusion.compareCloud
      ? 'HappyWan sobre el relieve anterior'
      : 'HappyWan sin el ajuste de las cuatro actuaciones'
    after.textContent = fusion.compareCloud ? 'Nube 3D' : 'Entrenado'
    after.title = fusion.compareCloud
      ? 'Volumen de HappyWan deformado por GNM v4'
      : 'HappyWan con el ajuste de las cuatro actuaciones'
    if (fusion.compareCloud) {
      const legacy = panel.querySelector('[data-beto="vivo"]')
      legacy.title = 'Inspeccionar las gaussianas en color sin el detalle fotográfico'
      legacy.textContent = 'Puntos'
      legacy.dataset.cloud = 'inspect'
    }
    after.before(before)
    if (fusion.compareCloud) panel.prepend(before)
  }
  let layer
  if (fusion) {
    const shot = panel.querySelector('#beto-shot')
    // Compare the projection at a fixed pose, keeping the same groom,
    // light, expression and time. Other shots keep the hair switch.
    const compare = fusion.sweep && fusion.setSweep
    if (!stage.hasHappy && (compare || stage.setHairFit)) {
      layer = document.createElement('button')
      layer.id = compare ? 'beto-sweep' : 'beto-hair'
      layer.innerHTML = compare ? 'Video' : 'Pelo<span>&nbsp;nuevo</span>'
      layer.setAttribute(
        'aria-label',
        compare ? 'Textura de video de HappyWan' : 'Pelo entrenado con Spaghetti Splatting',
      )
      layer.title = compare
        ? 'Activar o desactivar la textura de HappyWan en la misma pose'
        : 'Alternar entre las hebras entrenadas y el peinado anterior'
      layer.setAttribute('aria-pressed', 'true')
      layer.onclick = () => {
        const enabled = layer.getAttribute('aria-pressed') !== 'true'
        if (compare) fusion.setSweep(enabled)
        else stage.setHairFit(enabled)
        layer.setAttribute('aria-pressed', String(enabled))
      }
      shot.before(layer)
    }
    const label = () => {
      shot.textContent = fusion.close ? (layer || stage.hasHappy ? 'Alejar' : 'Plano medio') : 'Acercar'
    }
    label()
    shot.onclick = () => {
      fusion.close = !fusion.close
      shot.setAttribute('aria-pressed', String(fusion.close))
      label()
      fusion.changeShot(fusion.close)
    }
  }
  screen.querySelector('.brand').after(panel)
  const versions = panel.querySelectorAll('[data-beto]')
  for (const button of versions) {
    button.onclick = () => {
      const mode = button.dataset.beto
      if (button.disabled) return
      if (layer) layer.disabled = mode !== 'vivo'
      if (fusion?.compareCloud) {
        fusion.compareCloud(mode !== 'happywan-prev', button.dataset.cloud === 'inspect')
      } else if (compareHappy && mode.startsWith('happywan')) {
        compareHappy(mode === 'happywan')
        if (panel.querySelector('[data-beto="vivo"]').getAttribute('aria-pressed') === 'true')
          stage.setGnm(true, 'happywan')
      } else if (fusion) stage.setGnm(true, mode === 'gnm' ? false : mode)
      else if (base) stage.setGnm(true, mode)
      else if (portrait) stage.setGnm(true, mode === 'retrato' ? 'retrato' : true)
      else stage.setGnm(mode !== 'anterior', mode === 'gaussianas')
      for (const option of versions) option.setAttribute('aria-pressed', String(option === button))
    }
  }

  const demo = panel.querySelector('#beto-demo')
  const playTakes = performance && document.createElement('button')
  if (playTakes) {
    playTakes.id = 'beto-takes'
    playTakes.title = 'Repetir las tres tomas de HappyWan'
    playTakes.innerHTML = icon('repeat') + 'Tomas'
    playTakes.onclick = () => closeup('actuacion')
  }
  const live = free && lens ? createLiveStudy(panel, lens.view) : null
  const diagonal = fusion?.diagonal
  let performanceBody = null
  const rest = diagonal && { ...expressionScores({}), y: 0, intent: 0, steer: 0 }
  const turn = fusion ? rehearsalTurn(fusion.shotYaw) : null
  const holdTurn = turn && turnControl(panel, turn.view, diagonal, false, stage.hasHappy)
  let take = null
  let sample = 0
  let started = null
  let held = null
  let pending = null
  let resume = null
  const voice = fusion?.emotion ? new Audio() : null
  // Use the recorded dialogue as the master clock while playing. Keep
  // scrubbing silent, and let the room clock take over if playback fails.
  function playVoice(seconds) {
    if (!voice) return
    voice.currentTime = seconds
    voice.play().catch(() => {})
  }
  function elapsed(now) {
    if (held !== null) return held
    if (started === null) return 0
    if (voice && !voice.paused) return voice.currentTime
    return voice?.ended ? duration : now - started
  }
  function seek(frame, shot) {
    voice?.pause()
    resume = null
    held = frame / fps
    pending = { frame, shot }
    timeline.paused(true)
    timeline.update(held, take)
  }
  function closeup(id, frame) {
    if (
      fusion &&
      ((fusion.emotion && id === fusion.emotion) ||
        id === 'diagonales' ||
        id === 'cuerpo' ||
        id === 'ensayo' ||
        id === 'perfiles' ||
        id === 'barrido' ||
        Number.isInteger(frame))
    ) {
      start(null, !!fusion.emotion)
      if (Number.isInteger(frame)) seek(Math.max(0, Math.min(frame, duration * fps - 1)))
      else if (fusion.emotion) seek(0)
      return
    }
    if (performance && (id === 'fotograma' || id === 'vivo')) {
      window.location.assign(import.meta.env.BASE_URL + id + '.html')
      return
    }
    if (performance && id === 'ensayo') return start()
    if (Object.hasOwn(takes, id)) {
      if (performance) {
        lens.focus('rostro', volumeShots.rostro.zoom)
        start(takes[id])
        // A shared comparison link can start paused at one exact gesture.
        if (Number.isInteger(frame) && frame >= 0 && frame < take.frames) seek(frame)
        return
      }
      if (gaussians === 'video') id = 'rostro'
    }
    if (!macro || !lens || !Object.hasOwn(shots, id)) return
    const shot = shots[id]
    if (started === null || take) start()
    lens.focus(shot.focus, shot.zoom)
    seek(shot.frame, shot)
  }
  const timeline =
    (nine || fusion) &&
    createTimeline(
      (pauseOnly) => {
        if (pauseOnly && held !== null) return
        if (held === null) {
          held = take ? sample / fps : elapsed(clock())
          voice?.pause()
          resume = null
          pending = {}
        } else {
          if (!take && free && (lens?.view.yaw != null || lens?.view.pitch != null))
            resume = { at: held, yaw: lens.view.yaw, pitch: lens.view.pitch }
          const offset = fusion?.emotion && held >= duration - 1 / fps ? 0 : held
          started = clock() - offset
          playVoice(offset)
          held = null
          holdTurn?.(null)
          lens?.hold?.(null)
        }
        timeline.paused(held !== null)
      },
      (frame, original) => {
        if (original && take) start()
        seek(frame)
      },
      image,
      macro && closeup,
      shots,
      performance,
      duration,
    )
  if (fusion?.emotion) {
    const picker = document.createElement('label')
    picker.className = 'beto-gestures'
    const caption = picker.appendChild(document.createTextNode(emotions[fusion.emotion]))
    const menu = picker.appendChild(document.createElement('select'))
    menu.setAttribute('aria-label', 'Actuación de Caruso')
    for (const [id, label] of Object.entries(emotions)) menu.add(new Option(label, id))
    menu.value = fusion.emotion
    menu.onkeydown = (event) => event.stopPropagation()
    menu.onchange = () => {
      const name = menu.value
      if (!Object.hasOwn(emotions, name)) return
      caption.nodeValue = emotions[name]
      fusion.emotion = name
      fusion.sweep = fusion.performances[name]
      const url = new URL(location.href)
      url.searchParams.set('plano', name)
      url.searchParams.delete('cuadro')
      history.replaceState(null, '', url)
      start()
    }
    timeline.rail.append(picker)
  }
  function draw() {
    const playing = started !== null
    lens?.hold?.(null)
    holdTurn?.(null)
    turn?.reset()
    if (playTakes) {
      if (playing) playTakes.remove()
      else demo.after(playTakes)
    }
    if (timeline) {
      held = pending = resume = null
      if (playing) {
        timeline.sequence(take)
        timeline.paused(false)
        timeline.update(0, take)
        // Tab from the paused frame to the inspection angle, then reset.
        panel.insertBefore(timeline.rail, panel.querySelector('#beto-turn'))
      } else timeline.rail.remove()
    }
    demo.setAttribute('aria-pressed', String(playing))
    demo.title = playing
      ? 'Volver al espejo interactivo'
      : fusion?.emotion
        ? 'Reproducir la actuación de Caruso ' + fusion.emotion
        : fusion?.body
          ? 'Ver a Caruso hablar, girar y tocarse la medallita'
          : diagonal
            ? 'Ver los giros y asentimientos de Caruso al hablar'
            : stage.hasHappy && fusion.sweep
              ? 'Ver el giro de HappyWan en el vestuario'
              : 'Ensayar los gestos de Caruso sin sonido'
    demo.innerHTML = playing
      ? icon('stop') +
        (layer || stage.hasHappy ? 'Volver<span class="long-action">al espejo</span>' : 'Volver al espejo')
      : icon('play') +
        `${emotions[fusion?.emotion] ?? (fusion?.body ? 'Ver ensayo' : diagonal ? 'Diagonales' : stage.hasHappy && fusion.sweep ? 'Ver giro' : 'Ensayar')} <span>${duration} s</span>`
    demo.style.removeProperty('--progress')
  }
  function stop() {
    if (started === null) return
    voice?.pause()
    started = null
    take = null
    draw()
    onRehearsal(false)
  }
  function start(sequence = null, paused = false) {
    take = sequence
    sample = 0
    started = clock()
    draw()
    onRehearsal(true)
    if (voice) {
      voice.src = import.meta.env.BASE_URL + 'art/beto-emociones/' + fusion.emotion + '.m4a'
      if (!paused) playVoice(0)
    }
  }
  demo.onclick = () => (started !== null ? stop() : start())
  draw()

  return {
    live,
    turn,
    mute(value) {
      if (voice) voice.muted = value
    },
    pause(value) {
      if (!voice || started === null || held !== null) return
      if (value) {
        started = clock() - elapsed(clock())
        voice.pause()
      } else playVoice(clock() - started)
    },
    releaseControls() {
      holdTurn?.(null)
      turn?.reset()
    },
    inspect(now, pose, close) {
      if (!turn) return null
      const manual = stage.hasHappy && started === null && close
      if (manual || (stage.hasHappy && held !== null)) holdTurn.sync(pose)
      else if (started === null) holdTurn.hide()
      if (!manual && started === null) return null
      const yaw = turn.angle(now, pose.yaw)
      const pitch = turn.inclination(now, pose.pitch)
      const { jaw, smile } = turn.view
      if (yaw == null && pitch == null && jaw == null && smile == null) return null
      const result = { ...pose }
      if (yaw != null) {
        result.yaw = yaw
        if (!manual) result.gazeX = profileGaze(yaw)
      }
      if (pitch != null) {
        result.pitch = pitch
        if (!manual) result.gazeY = 0.68 * pitch
      }
      if (jaw != null) {
        result.jaw = jaw
        result.mouthClose = 0
      }
      if (smile != null) result.smile = result.smileLeft = result.smileRight = smile
      return result
    },
    get playing() {
      return started !== null
    },
    get movement() {
      return started !== null ? performanceBody : null
    },
    get elapsed() {
      if (take) return (take.offset + sample) / fps
      return elapsed(clock())
    },
    get measured() {
      return !!take || (started !== null && (diagonal || !!fusion?.sweep))
    },
    get paused() {
      return held !== null
    },
    stop,
    closeup,
    frame(time, pose) {
      if (started === null) return null
      let age = elapsed(time)
      if (take) {
        // Recorded frames are already smoothed. Use the same absolute frame
        // for the timeline, pose and shader time, even when looping one clip.
        sample = Math.floor(age * fps + 1e-6) % take.frames
        const measured = performance[take.offset + sample]
        timeline.update(sample / fps, take)
        if (pending) {
          if (held !== null) lens.hold(measured)
          pending = null
        }
        return measured
      }
      // Keep the emotion selector accessible after a take, without
      // jumping straight from the right profile to the left in a loop.
      if (fusion?.emotion && age >= duration) {
        seek(duration * fps - 1)
        age = held
      }
      if (age >= duration) {
        stop()
        return null
      }
      demo.style.setProperty('--progress', `${(age / duration) * 100}%`)
      performanceBody = fusion?.body ? bodyRehearsal(age, fusion.raisedProfiles) : null
      const sweep = diagonal
        ? { ...rest, ...(performanceBody?.pose ?? diagonalRehearsal(age)) }
        : fusion?.sweep?.(age, held !== null)
      if (timeline) {
        timeline.update(age)
        if (pending) {
          // Keep the shared pose current so Reset also sees a new frame
          // selected while the manual angle is still in effect.
          if (sweep) Object.assign(pose, sweep)
          else if (pending.frame != null)
            Object.assign(
              pose,
              seekPose(pending.frame, pose, image || !!fusion, fine || !!fusion, free, fusion?.sideStudy),
            )
          if (held !== null) lens?.hold?.(pose, pending.shot)
          // Keep a manually selected profile while scrubbing expressions.
          if (held !== null && turn && !stage.hasHappy && turn.view.yaw == null && turn.view.pitch == null)
            holdTurn(fusion.shotYaw == null ? pose : { yaw: fusion.shotYaw })
          pending = null
        }
      }
      if (sweep) return sweep
      const target = fusion?.sideStudy
        ? rehearsalProfiles(age)
        : fusion
          ? betoRehearsal(age, true, true, true, true)
          : betoRehearsal(age, profiles, nine, image, fine, free)
      // Inspection can pause on the opposite profile. Ease back into the
      // take from the displayed angles instead of snapping across the room.
      if (resume) {
        const t = Math.min(1, (age - resume.at) / 0.78)
        const blend = t * t * (3 - 2 * t)
        if (resume.yaw != null) {
          const gaze = profileGaze(resume.yaw)
          if (!resume.started) pose.gazeX = gaze
          target.gazeX = gaze + Math.min(1, 1.5 * blend) * (target.gazeX - gaze)
        }
        for (const key of ['yaw', 'pitch']) {
          if (resume[key] == null) continue
          if (!resume.started) pose[key] = resume[key]
          target[key] = resume[key] + blend * (target[key] - resume[key])
        }
        resume.started = true
        if (t === 1) resume = null
      }
      return target
    },
  }
}
