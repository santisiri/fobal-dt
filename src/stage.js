import * as THREE from 'three'
import { mirrorScale } from './beto-distance.js'

const root = import.meta.env.BASE_URL + 'art/'
const W = 1672,
  H = 941,
  focal = 3620
const { sin, min, max } = Math
const { clamp, smoothstep: smooth, lerp } = THREE.MathUtils

function glass(photo) {
  // Duplicate the near (tiles, frame, lamps) part of the locker room at
  // the mirror's physical depth. A little moving glare sits on the glass.
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { photo: { value: photo }, time: { value: 0 }, view: { value: 0 } },
    vertexShader: `
      varying vec2 st;
      void main() {
        st = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      varying vec2 st;
      uniform sampler2D photo;
      uniform float time, view;
      float hash(vec2 p){ return fract(52.982*fract(dot(p, vec2(.06711056,.00583715)))); }
      void main(){
        vec3 wall = texture2D(photo, st).rgb;
        vec2 d = abs(st - .5);
        float side = smoothstep(.379,.383,d.x);
        float edge = max(side,smoothstep(.47,.477,d.y));
        // A faint deposit on the glass should stay round in a close-up
        // and thin out over the part of the mirror the coach has wiped.
        vec2 cell = st*vec2(2100.,1181.);
        float grain = hash(floor(cell));
        float dirt = smoothstep(.095,.32,length(d*vec2(1.25,.76)));
        float spot = 1.-smoothstep(.07,.51,length(fract(cell)-.5));
        float specks = step(.9975,grain)*spot*(.017+.132*dirt);
        float sheen = 1. - smoothstep(0.,.16,abs(st.x+st.y*.23-.46-view*.025));
        float hot = pow(smoothstep(.22,.48,d.x),4.);
        float flare = .007 + .017*sheen + hot*.18 + .014*grain + specks;
        vec3 film = mix(vec3(.47,.55,.66),vec3(.92,.58,.24), hot);
        float glow = 1. + sin(time*25.)*.012 + sin(time*41.)*.007;
        gl_FragColor = vec4(mix(film,wall*glow,edge),mix(flare,1.,edge));
        #include <colorspace_fragment>
      }`,
  })
  const frame = new THREE.Mesh(new THREE.PlaneGeometry(W, H), material)
  frame.renderOrder = 20
  return frame
}

function place(object, x, y, z, sx, sy = sx) {
  const factor = 1 - z / focal
  object.position.set(x * factor, y * factor, z)
  object.scale.set(sx * factor, sy * factor, sy * factor)
}

function scenePlane(photo) {
  return new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshBasicMaterial({ map: photo }))
}

export async function createStage(canvas) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    alpha: false,
    antialias: true,
    powerPreference: 'high-performance',
  })
  const cam = new THREE.PerspectiveCamera((2 * Math.atan(H / 2 / focal) * 180) / Math.PI, 1, 10, 6500)
  cam.position.z = focal
  const set = new THREE.Scene()
  const loader = new THREE.TextureLoader()
  const [wall, photo, { createCoach }] = await Promise.all([
    loader.loadAsync(root + 'espejo-barrio.webp'),
    loader.loadAsync(root + 'tecnico.webp'),
    import('./coach.js'),
  ])
  wall.colorSpace = photo.colorSpace = THREE.SRGBColorSpace
  const volume = await createCoach(photo, true, true, false, {
    renderer,
    happy: true,
    progress(done, total) {
      const label = document.querySelector('#loader span')
      if (label) label.textContent = 'Preparando a Caruso · ' + Math.round((done / total) * 100) + ' %'
    },
  })
  renderer.shadowMap.enabled = true
  const mirror = new THREE.Group()
  const room = scenePlane(wall),
    glassFrame = glass(wall)
  set.add(mirror)
  mirror.add(volume.lights, room, volume.mesh, glassFrame)
  volume.mesh.renderOrder = 3
  canvas.dataset.mirror = '3d'
  const aspect = () => canvas.clientWidth / canvas.clientHeight
  let frozenView = null
  canvas.addEventListener('webglcontextrestored', () => {
    frozenView = null
  })
  function resize() {
    frozenView = null
    const w = canvas.clientWidth,
      h = canvas.clientHeight
    if (!w || !h) return
    renderer.setPixelRatio(min(devicePixelRatio, 2, Math.sqrt(3_300_000 / (w * h))))
    renderer.setSize(w, h, false)
    cam.aspect = aspect()
    cam.updateProjectionMatrix()
  }
  resize()
  const observer = new ResizeObserver(resize)
  observer.observe(canvas)
  const point = new THREE.Vector3()
  // Crop the perspective frustum, before projecting any gaussian. Both
  // depth and colour are thus evaluated at full display resolution. The
  // optical centre follows the animated mouth and orbit, even on a turn.
  const landmark = new THREE.Vector3()
  function inspectFace(view) {
    const face = volume?.mirrorFace
    if (!face || !(view?.zoom > 1)) return
    const portrait = view.focus === 'rostro'
    const gain = portrait ? clamp(cam.aspect / 0.75, 0.56, 1) / cam.zoom : 1
    const zoom = clamp(view.zoom, 1, 5) * gain
    const positions = face.geometry.attributes.position
    let u = 0,
      v = 0
    if (view.focus) {
      if (portrait) {
        // Midway between hair and chin, on the axis through the ears.
        // Following the nose here would crop the nape on a deep turn.
        point.set(9, 260, -5)
      } else if (view.focus === 'boca') {
        point
          .fromBufferAttribute(positions, 12282)
          .lerp(landmark.fromBufferAttribute(positions, 12280), 0.5)
      } else if (view.focus === 'ojos') {
        // Frame the sockets, not the moving edges of the upper lids.
        // localToWorld below still follows the head through a turn.
        const rest = face.geometry.attributes.gnmRest
        point.fromBufferAttribute(rest, 1158).lerp(landmark.fromBufferAttribute(rest, 7286), 0.5)
        point.y -= 4
      } else if (view.focus === 'orejas') {
        point.set(9, 151, 0)
        face.worldToLocal(landmark.copy(cam.position)).sub(point).normalize()
        const side = Math.sign(landmark.x)
        const turn = smooth(Math.abs(landmark.x), 0, 0.45)
        point.lerp(landmark.set(9 + side * 218, 151, -37), turn)
      } else {
        point.set(7, 453, 131)
      }
      cam.updateMatrixWorld()
      face.localToWorld(point).project(cam)
      const weight = 0.5 * (view.mix ?? 1)
      u = weight * point.x
      v = -weight * point.y
    }
    const edge = (1 - 1 / zoom) * 0.5
    const x = portrait ? u + (view.x ?? 0) / gain : clamp(u + (view.x ?? 0), -edge, edge)
    const y = portrait ? v + (view.y ?? 0) / gain : clamp(v + (view.y ?? 0), -edge, edge)
    cam.setViewOffset(
      cam.aspect * zoom,
      zoom,
      (x + edge) * zoom * cam.aspect,
      (y + edge) * zoom,
      cam.aspect,
      1,
    )
  }
  const medal = volume?.mesh.getObjectByName('Medalla del 32')
  // Avoid losing the first live knock while compiling the previously hidden
  // sleeve and skin programs. The active mirror supplies the same lights.
  const wrist = volume?.mesh.getObjectByName('Muñeca de Beto')
  if (wrist) renderer.compileAsync(wrist, cam, set)
  function onMedal(x, y) {
    if (!medal) return false
    const { clientWidth: w, clientHeight: h } = canvas
    point.set(0, -30, 9).applyMatrix4(medal.matrixWorld).project(cam)
    return Math.hypot(x - ((point.x + 1) * w) / 2, y - ((1 - point.y) * h) / 2) < max(25, h * 0.023)
  }

  let closeMix
  let liveFrame = 0,
    reflectionScale = 1,
    handRoom = 0,
    elbowRoom = 0,
    lastRender = 0
  function render({
    t = 0,
    pose,
    mirrorCloseUp = true,
    mirrorRehearsal = false,
    mirrorDiagonal = mirrorCloseUp && !mirrorRehearsal,
    mirrorMeasured = false,
    mirrorPaused = false,
    mirrorLens = null,
    medalAge = Infinity,
    hand,
    palms,
    body,
    tracked = false,
    gaze = { x: 0, y: 0 },
    reduced = false,
  }) {
    // Lock lateral framing in portrait mode. Depth still follows the
    // calibrated 3D face span, independent of the nose's screen position.
    const faceLens = mirrorCloseUp && !mirrorRehearsal
    if (faceLens) pose = { ...pose, x: 0, y: 0 }
    // Hold each measured frame for one 30 Hz sample, including on 120 Hz
    // screens. A second rig update at dt=0 would reset hair and lid inertia.
    if (mirrorMeasured || mirrorPaused) {
      const key = JSON.stringify([
        mirrorMeasured,
        mirrorMeasured && canvas.dataset.barrido,
        canvas.dataset.textureFrame,
        canvas.dataset.sweepReady,
        canvas.dataset.sweepOff,
        canvas.dataset.happyDetail,
        canvas.dataset.skipFit,
        canvas.dataset.skipCloud,
        canvas.dataset.cloudInspect,
        t,
        mirrorLens,
        pose.approach,
        pose.yaw,
        pose.pitch,
        pose.jaw,
        pose.smileLeft,
        pose.smileRight,
        pose.mouthClose,
        gaze.x,
        gaze.y,
        mirrorCloseUp,
      ])
      if (key === frozenView) return
      frozenView = key
    } else frozenView = null
    if (cam.view?.enabled) cam.clearViewOffset()
    // The sweep already contains the small measured rotations. Procedural
    // breathing would offset the head from its matching video at each seek.
    const sway = reduced || faceLens || mirrorMeasured ? 0 : 1
    const wide = H * cam.aspect
    const x = gaze.x,
      y = gaze.y
    const breath = sin(t * 1.68) * sway
    const gesture = tracked || !reduced ? hand : null
    const raised = palms,
      posture = body
    const strength = posture?.weight ?? 0
    const live = !!(wrist && (tracked || raised || posture))
    const frameTime = clamp(t - lastRender, 0, 0.1)
    lastRender = t
    const includeChest = live && (!mirrorCloseUp || !!gesture || !!raised || strength > 0.35)
    const reach = max(raised?.left?.presence ?? 0, raised?.right?.presence ?? 0)
    handRoom = reduced ? reach : lerp(handRoom, reach, 1 - Math.exp(-frameTime * 9))
    // A visible elbow can lead the wrist into the shot. Reserve room for
    // the upper arm, but keep the normal close framing for the pendant.
    const extension = (arm) => (arm ? arm.weight * arm.raised : 0)
    const spread = gesture ? 0 : strength * max(extension(posture?.left), extension(posture?.right))
    elbowRoom = reduced ? spread : lerp(elbowRoom, spread, 1 - Math.exp(-frameTime * 6))
    liveFrame =
      reduced || (mirrorMeasured && posture)
        ? Number(includeChest && !(mirrorMeasured && mirrorCloseUp))
        : lerp(liveFrame, Number(includeChest), 1 - Math.exp(-frameTime * 10))
    const reveal = live ? liveFrame : reduced ? 0 : max(liveFrame, gesture?.lift ?? 0)
    const goal = Number(mirrorCloseUp)
    closeMix =
      reduced || mirrorPaused || closeMix == null
        ? goal
        : lerp(closeMix, goal, 1 - Math.exp(-frameTime * 8))
    if (Math.abs(closeMix - goal) < 0.0001) closeMix = goal
    const near = closeMix * (1 - reveal)
    const landscape = smooth(cam.aspect, 0.72, 1.48)
    // Leave room under the beard for a deep nod. Keep the focal length
    // fixed throughout the diagonal take instead of chasing the chin.
    const zoom =
      1 + near * lerp(clamp(2.43 * cam.aspect - 1, 0, 0.25), mirrorDiagonal ? 0.39 : 0.54, landscape)
    if (cam.zoom !== zoom) {
      cam.zoom = zoom
      cam.updateProjectionMatrix()
    }
    const aimX = -86 * near * landscape
    const aimY = (zoom - 1) * lerp(156, 125, landscape) - (mirrorDiagonal ? 16 * near * landscape : 0)
    // Lateral camera travel followed by toe-in gives the near glass,
    // reflections and deeper lockers separate parallax.
    const parallax = 32
    cam.position.set(aimX + parallax * x + sin(t * 0.74) * 2 * sway, aimY - 22 * y + breath * 2, focal)
    cam.lookAt(aimX, aimY, 0)
    cam.rotation.z = 0.0013 * sin(t * 0.8) * sway
    const faceStudy = mirrorLens?.focus === 'rostro'
    const faceFit = clamp(cam.aspect / 0.75, 0.56, 1)
    // The portrait can see farther than the regular close-up lens.
    const coverage = faceStudy ? 1 / faceFit + 0.38 : 1.026
    const scaleX = max(0.78, wide / W) * coverage
    const scaleY = coverage * max(1, (wide / W) * 0.94)
    place(room, 0, 0, -1210, scaleX * 1.008, scaleY * 1.008)
    place(glassFrame, 0, 0, 1160, scaleX, scaleY)
    glassFrame.material.uniforms.time.value = t
    glassFrame.material.uniforms.view.value = x
    const narrow = 1 - smooth(cam.aspect, 0.58, 1.48)
    const headroom = lerp(132, 114, narrow)
    // Leave room for the pendant on narrow displays.
    const portrait = 1 - smooth(cam.aspect, 0.58, 1.23)
    const roomForMedal =
      portrait *
      lerp(1, reveal * 0.82, closeMix) *
      (142 + 102 * (1 - smooth(canvas.clientHeight, 530, 820)))
    // followPose already smooths live motion. Ease back separately on
    // loss of tracking, without changing the timing of recorded takes.
    const followDepth = tracked && !mirrorRehearsal
    if (mirrorRehearsal) reflectionScale = 1
    else if (followDepth) reflectionScale = mirrorScale(pose.approach)
    else reflectionScale = lerp(reflectionScale, 1, 1 - Math.exp(-frameTime * 10))
    if (Math.abs(reflectionScale - 1) < 0.0001) reflectionScale = 1
    const scaleLabel = reflectionScale.toFixed(4)
    if (canvas.dataset.mirrorScale !== scaleLabel) canvas.dataset.mirrorScale = scaleLabel
    const approach =
      followDepth || reflectionScale !== 1 || faceLens
        ? 0
        : lerp(pose.approach ?? 0, posture?.approach ?? 0, strength * 0.4)
    const normalHeight =
      lerp(922, 821, narrow) +
      // Leave space around the photographed profile in a vertical mirror.
      (volume?.hasHappy ? -closeMix * (1 - smooth(cam.aspect, 0.46, 0.6)) * 64 : 0) +
      approach * 78 -
      roomForMedal -
      handRoom * 98 -
      reveal * lerp(97, 39, portrait) -
      liveFrame * (1 - portrait) * (24 + 102 * (1 - smooth(canvas.clientHeight, 420, 800)))
    const mirrorWidth = min(wide, W * scaleX * 0.751)
    const height = lerp(normalHeight, min(normalHeight, max(339, mirrorWidth * 0.59)), elbowRoom)
    const side = lerp(
      pose.x * min(wide * 0.105, 94),
      (posture?.x ?? 0) * height * 0.55 + pose.x * 24,
      strength,
    )
    // On tall screens the turn about the shoulders already moves the
    // head sideways. Give that arc priority over camera translation.
    const travel = 0.105 * wide
    const shift = lerp(side, travel * Math.tanh(side / travel) * (1 - 0.72 * portrait), strength)
    const coachX = shift + sin(t * 0.7) * sway * 2
    // Preserve the framing of the face as the zoom comes in. In the
    // wide mirror the shoulders stay in their original position.
    const portraitLift = (volume.portraitOffset ?? 0) * closeMix * (height / 1254)
    const coachY =
      H / 2 -
      height * 0.5 -
      headroom -
      (normalHeight - height) * lerp(0.28, 0.75, portrait) -
      lerp(pose.y * 40, (posture?.y ?? 0) * height * 0.55 + pose.y * 11, strength) +
      breath * 3 +
      approach * 28 +
      liveFrame * 24 +
      portraitLift
    // Translate the entire skeleton along the viewing ray through the
    // face. Keep the lens, locker room, glass and avatar size fixed.
    const size = height / 1254
    const travelZ = 1 - 1 / reflectionScale
    const depth = (focal - 170 * size) * travelZ
    const bodyX = coachX + (aimX - coachX) * travelZ
    const bodyY = coachY + (aimY - coachY - 230 * size) * travelZ
    volume.mesh.position.set(bodyX, bodyY, depth)
    volume.mesh.scale.setScalar(size)
    volume.lights.position.z = depth
    const view = raised && {
      glass: clamp((W * scaleX * 0.66) / wide, 0.68, 0.86),
      halfWidth: (wide * 0.5 * (1 - depth / focal)) / size / cam.zoom,
      halfHeight: (H * 0.5 * (1 - depth / focal)) / size / cam.zoom,
      x: (aimX - bodyX) / size,
      y: (aimY - bodyY) / size,
    }
    // Use the captured gaze and eyelids without enabling camera framing
    // or adding automatic gestures to a measured performance.
    volume.update(pose, t, sway, 0, tracked || mirrorMeasured, mirrorRehearsal, null, posture)
    volume.moveMedal(reduced ? Infinity : medalAge, gesture, raised, view, posture)
    inspectFace(mirrorLens)
    volume.renderSkin?.(renderer, cam)
    renderer.render(set, cam)
  }
  function setGnm(enabled = true, splats = 'happywan') {
    frozenView = null
    const active = volume.setGnm(enabled, splats)
    canvas.dataset.gnm = String(enabled)
    canvas.dataset.splats = String(Boolean(active))
    canvas.dataset.vivo = String(active === 'vivo')
    return active
  }
  setGnm(true, volume.hasHappy ? 'happywan' : 'vivo')
  return {
    render,
    copyMirror(target) {
      // WebGL discards its back buffer after presenting. Redraw the same
      // solved frame only on request, without advancing tracking or time.
      renderer.render(set, cam)
      const ratio = Math.min(1, 2304 / Math.max(canvas.width, canvas.height))
      target.width = Math.round(canvas.width * ratio)
      target.height = Math.round(canvas.height * ratio)
      target.getContext('2d').drawImage(canvas, 0, 0, target.width, target.height)
    },
    onMedal,
    setGnm,
    setHairFit:
      volume?.setHairFit &&
      ((enabled) => {
        frozenView = null
        volume.setHairFit(enabled)
      }),
    inspectFootprints(enabled) {
      frozenView = null
      volume?.inspectFootprints?.(enabled, false)
    },
    volume: !!volume,
    hasHand: !!wrist,
    hasHappy: !!volume?.hasHappy,
  }
}
