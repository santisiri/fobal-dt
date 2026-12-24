import test from 'node:test'
import assert from 'node:assert/strict'
import { inflateRawSync } from 'node:zlib'
import { Vector4 } from 'three'
import { bodyRehearsal, diagonalRehearsal, headDegrees } from '../src/beto-rehearsal.js'
import { decodeHappyDetail } from '../src/beto-happywan-hd.js'
import { decodeCheeks, throatFrame, throatUV } from '../src/beto-happywan.js'
import { eyeFrame, eyeMotion, eyeRecovery, filmedEyes } from '../src/beto-happywan-eyes.js'
import { lipCorners } from '../src/beto-happywan-mouth.js'
import { profileExposure } from '../src/beto-extremos.js'
import { liveTarget } from '../src/beto-vivo-control.js'
import { createProfileCheck, portraitCameraPose as portrait } from '../src/beto-mirror-check.js'
import { readFileSync } from 'node:fs'
import {
  createHappyPose,
  happyPoseRanges,
  recordedBlink,
  reliefGrid,
  mouthFit,
} from '../src/beto-happywan-pose.js'

const { track } = JSON.parse(
  readFileSync(new URL('../public/art/beto-barrido/registro.json', import.meta.url), 'utf8'),
)
const cached = (frame) => happyPoseRanges.some(([start, end]) => frame >= start && frame <= end)

test('HappyWan · mover la mirada no cierra el ojo y el guiño conserva su lado durante el giro', () => {
  const lids = new Vector4(),
    gaze = new Vector4(),
    brow = new Vector4()
  const look = { gazeX: 0.73, gazeY: -0.55, browRight: 0.82 }
  for (let yaw = -55; yaw <= 55; yaw += 1) {
    eyeMotion(liveTarget(look), look, yaw, 0, lids, gaze, brow)
    assert.equal(lids.x + lids.y, 0)
    assert.ok(gaze.x > 0 && gaze.y < 0)
    if (yaw === 0) assert.equal(brow.y, look.browRight)
    for (const left of [true, false]) {
      const face = { ...look, blinkLeft: +left, blinkRight: +!left, smile: 0.7, jaw: 0.35 }
      eyeMotion(liveTarget(face), face, yaw, 1, lids, gaze, brow)
      assert.deepEqual(lids.toArray().slice(0, 3), [+left, +!left, 1])
    }
    if (yaw < -47) assert.equal(gaze.z, 0)
    if (yaw > 48) assert.equal(gaze.w, 0)
  }
  for (const { points: q } of track) {
    for (const [a, b] of [
      [9, 11],
      [12, 10],
    ]) {
      const fit = eyeFrame(q[a], q[b])
      assert.ok(fit.every(Number.isFinite) && fit[2] >= 0.34 && Math.abs(fit[3]) <= 0.18)
    }
  }
})

test('HappyWan · los dos cierres y sus ojos abiertos salen del mismo barrido aun sin el paquete HD', async () => {
  const meta = JSON.parse(
    readFileSync(new URL('../public/art/beto-happywan/registro.json', import.meta.url)),
  )
  const sheets = meta.sheets.map(() => ({}))
  const detail = { ready: Promise.resolve(false) }
  const view = filmedEyes(meta, sheets, detail, track)
  await detail.ready
  const frames = view.eyeCells.value.map(({ x, y, z, w }, i) => {
    const index = sheets.indexOf((i % 2 ? view.lateralEyes : view.frontalEyes).value)
    return meta.frames[index * z * w + y * z + x]
  })
  assert.deepEqual(frames, [234, 23, 231, 19, 240, 29])
  assert.ok(view.eyeDetail.value.image.data.every((n) => n === 128))
  for (const [slot, frame] of frames.slice(2).entries()) {
    const offset = view.openPupils.value[slot].toArray()
    for (const eye of [0, 1]) {
      const fit = view.openOrbits.value[2 * slot + eye]
      const dx = fit.z * offset[2 * eye]
      const [x, y] = track[frame].points[eye + 1]
      assert.ok(Math.abs(fit.x + dx - x) < 1e-6)
      assert.ok(Math.abs(fit.y + offset[2 * eye + 1] + dx * fit.w - y) < 1e-6)
    }
  }
})

test('Caruso · ambos parpadeos de la toma quedan cubiertos hasta la reapertura del ojo derecho', () => {
  for (const [start, end] of [
    [19, 29],
    [231, 240],
  ]) {
    const from = track[start].yaw,
      to = track[end].yaw
    assert.deepEqual(eyeRecovery(track, from), { restore: 0, phase: 0 })
    assert.deepEqual(eyeRecovery(track, to), { restore: 0, phase: 1 })
    for (let i = start + 1; i < end; i++) assert.equal(eyeRecovery(track, track[i].yaw).restore, 1)
    let previous = eyeRecovery(track, from)
    for (let yaw = from + 0.05; yaw < to; yaw += 0.05) {
      const current = eyeRecovery(track, yaw)
      assert.ok(current.phase >= previous.phase && current.phase - previous.phase < 0.006)
      assert.ok(Math.abs(current.restore - previous.restore) < 0.08)
      previous = current
    }
  }
  assert.equal(eyeRecovery(track, 0).restore, 0)
})

test('HappyWan · la sonrisa levanta las mejillas sin invertir la malla en ningún ángulo', () => {
  const read = (name) => readFileSync(new URL('../public/art/beto-happywan/' + name, import.meta.url))
  const meta = JSON.parse(read('registro.json'))
  const bytes = inflateRawSync(read('mejillas.bin'))
  assert.equal(decodeCheeks(bytes.subarray(1), meta), null)
  assert.equal(decodeCheeks(bytes, { ...meta, frames: meta.frames.toReversed() }), null)
  assert.equal(decodeCheeks(bytes, { ...meta, source: 'otra toma' }), null)
  const values = decodeCheeks(bytes, meta)
  const w = reliefGrid.x + 1,
    h = reliefGrid.y + 1,
    row = w * 4
  function area(a, b, c, dir) {
    const x = 64 * dir + values[b] - values[a],
      y = 64 * dir + values[c + 1] - values[a + 1]
    return x * y - (values[b + 1] - values[a + 1]) * (values[c] - values[a])
  }
  for (let i = 0; i < meta.frames.length; i++) {
    let raised = 0,
      fold = 0
    for (let j = 0; j < h - 1; j++)
      for (let x = 0; x < w - 1; x++) {
        const k = (i * h + j) * row + x * 4
        if (values[k + 1] < -30) raised++
        if (values[k + 2] < -32) fold++
        if (area(k, k + 4, k + row, 1) <= 0 || area(k + row + 4, k + row, k + 4, -1) <= 0)
          assert.fail('Pliegue invertido en el cuadro ' + meta.frames[i])
      }
    assert.ok(raised > 100 && fold > 25)
  }
})

test('HappyWan · se recupera el perfil más allá del tope del rig sin amplificar los giros chicos', () => {
  for (const side of [-1, 1]) {
    let previous = 0
    for (let n = 0; n <= 80; n += 0.25) {
      const measured = (side * n * Math.PI) / 180
      const limited = { yaw: side * Math.min(0.85, Math.abs(measured)), pitch: -0.2, jaw: 0.18 }
      const current = portrait(limited, measured)
      const turn = side * current.yaw * headDegrees.yaw
      if (n <= 42) assert.deepEqual(portrait(limited, measured * 1.005), portrait(limited))
      assert.ok(turn >= previous && turn - previous < 0.26 && turn <= 55.001)
      assert.equal(current.jaw, limited.jaw)
      previous = turn
    }
    assert.ok(previous >= 54.5)
  }
})

test('HappyWan · abrir la boca de perfil conserva la elevación sin provocar un asentimiento de frente', () => {
  for (const side of [-1, 1]) {
    const heading = side * 1.1
    const raised = { yaw: side * 0.85, pitch: -0.1, jaw: 0.7 }
    const quiet = { ...raised, jaw: 0 }
    const lift = (p) => portrait(p, heading).pitch * headDegrees.pitch
    assert.ok(Math.abs(lift(raised) - lift(quiet) - 3) < 0.01)
    assert.equal(lift({ ...raised, mouthClose: 1 }), lift(quiet))
    for (const pitch of [0, 0.2, -0.015]) {
      assert.equal(lift({ ...raised, pitch }), lift({ ...quiet, pitch }))
    }
    assert.equal(portrait({ ...raised, yaw: 0 }).pitch, portrait({ ...quiet, yaw: 0 }).pitch)
    assert.ok(lift({ ...raised, pitch: -0.64 }) <= 21)
  }
})

test('HappyWan · el ejercicio exige hombros y gesto en distintas muestras de cámara a cada lado', () => {
  const check = createProfileCheck()
  let t = 0
  const view = { happy: 'angular', happyYaw: -45, happyPitch: 14, happySmile: 0, happyVoice: 0.4 }
  function hold({ free = true, closed = 0, body = true, fixed = false } = {}) {
    const first = t + 40
    let result
    for (let i = 0; i < 4; i++) {
      t += 40
      result = check.observe(t, view, free, fixed ? first : t, closed, body)
    }
    return result
  }
  assert.match(hold({ free: false }), /↺/)
  assert.match(hold({ body: false }), /hombros/)
  assert.match(hold({ closed: 1 }), /0\/2/)
  assert.match(hold({ fixed: true }), /0\/2/)
  check.pause()
  view.happyPitch = -12
  assert.match(hold(), /0\/2/)
  view.happyPitch = 14
  assert.match(hold(), /1\/2/)
  view.happyYaw = 37
  view.happyVoice = 0
  view.happySmile = 0.66
  assert.match(hold(), /2\/2.*45°.*37°/)
  check.reset()
  view.happyYaw = 14
  assert.match(hold(), /0\/2/)
})

test('HappyWan · en el ensayo de perfiles sólo cambia el giro y la elevación de la cabeza', () => {
  for (const frame of [106, 250]) {
    const normal = bodyRehearsal(frame / 30)
    const { pose, body } = bodyRehearsal(frame / 30, true)
    assert.deepEqual(body, normal.body)
    assert.equal(pose.jaw, normal.pose.jaw)
    assert.equal(pose.smileRight, normal.pose.smileRight)
    assert.ok(pose.pitch * headDegrees.pitch > 19)
    assert.equal(pose.yaw * headDegrees.yaw, frame === 106 ? -55 : 55)
  }
})

test('HappyWan · la sonrisa conserva el ancho y la apertura medidos en las tomas', async () => {
  const { createRig } = await import('../src/beto-vivo-rig.js')
  const manifest = JSON.parse(
    readFileSync(new URL('../public/art/beto-vivo/registro.json', import.meta.url)),
  )
  const rig = createRig(manifest)
  const ids = [61, 13, 14, 291]
  for (const frame of [14, 31, 38, 44, 55, 64, 88, 97, 193, 208, 232, 241, 250, 268]) {
    const { points, yaw, pitch } = track[frame]
    const angle = { yaw: Math.max(-30, Math.min(30, yaw)), pitch: -pitch }
    rig.pose(angle)
    const reference = ids.map((i) => rig.landmark(i).slice())
    rig.pose({ ...angle, smile: 0.86, jaw: 0.23, photographic: 1 })
    assert.deepEqual(rig.neutralMouth, reference)
    const fit = mouthFit(points, reference)
    assert.ok(fit.scale >= 0.56 && fit.scale <= 1.04)
    assert.ok(fit.height >= 0.8 && fit.height <= 0.86)
    assert.ok(Math.abs(fit.angle) <= 0.105)
    const corners = [new Vector4(), new Vector4()]
    const bias = new Vector4()
    lipCorners(points, reference, rig.landmark, fit, corners, bias)
    assert.ok(corners[0].x < corners[1].x)
    assert.ok(bias.toArray().every(Number.isFinite))
    lipCorners(points, reference, (id) => reference[ids.indexOf(id)], fit, corners, bias)
    // Once the profile cloud takes over, the frontal fit is intentionally
    // bounded. It no longer places the lip seen on the silhouette.
    if (profileExposure(yaw) === 1) {
      assert.ok(Math.abs(bias.x) <= 21 && Math.abs(bias.z) <= 21)
      continue
    }
    for (const edge of corners) {
      if (Math.abs(edge.z) < 82) continue
      assert.ok(
        Math.abs(edge.x - edge.z) < 1 && Math.abs(edge.y - edge.w) < 1,
        'Registro de comisura en ' + frame,
      )
    }
  }
  const width = (left, right) => Math.hypot(right[0] - left[0], right[1] - left[1])
  const photographed = width(track[64].points[7], track[64].points[8])
  const original = manifest.poses.reposo.face
  for (const [smile, source] of [
    [0, 'reposo'],
    [0.5, 'gesto'],
    [0.74, 'mediaSonrisa'],
    [1, 'sonrisa'],
  ]) {
    rig.pose({ smile, photographic: 1 })
    const fit = mouthFit(track[64].points, rig.neutralMouth)
    const measured = manifest.poses[source].face
    const target = (photographed * width(measured[61], measured[291])) / width(original[61], original[291])
    const rendered = fit.scale * width(rig.landmark(61), rig.landmark(291))
    assert.ok(Math.abs(target - rendered) < 4, source + ' ' + rendered + ' vs ' + target)
    const gap = rig.landmark(14)[1] - rig.landmark(13)[1]
    assert.ok(Math.abs(gap - (measured[14][1] - measured[13][1])) < 2)
  }
  // Opening from a smile must not close the lips first or double the
  // displacement when the open-vowel take becomes dominant.
  for (const smile of [0, 0.5, 0.74, 0.8, 1]) {
    let previous = 0
    for (let i = 0; i <= 36; i++) {
      rig.pose({ smile, jaw: i / 36, photographic: 1 })
      const gap = rig.landmark(14)[1] - rig.landmark(13)[1]
      assert.ok(gap >= previous - 0.1 && gap <= 94)
      previous = gap
    }
  }
})

test('HappyWan · el ensayo separa los hombros de la cabeza y conserva los dos toques al buscar un cuadro', () => {
  const first = bodyRehearsal(177 / 30),
    second = bodyRehearsal(194 / 30)
  assert.equal(first.hand.beat, 1)
  assert.equal(second.hand.beat, 2)
  assert.equal(first.hand.strike, 1)
  assert.equal(second.hand.strike, 1)
  assert.ok(first.age < 0.04 && second.age < 0.04)
  assert.equal(bodyRehearsal(6.2).hand.strike, 0)
  assert.deepEqual(bodyRehearsal(177 / 30), first)
  for (const t of [106 / 30, 250 / 30]) {
    const { pose, body, hand } = bodyRehearsal(t)
    assert.equal(hand, null)
    assert.ok(Math.abs(body.yaw) > 0.16 && Math.abs(body.yaw) < Math.abs(pose.yaw))
    assert.ok(body.yaw * pose.yaw > 0)
    assert.ok(pose.pitch * headDegrees.pitch > 15)
    assert.ok(pose.jaw > 0.3)
  }
})

test('HappyWan · ambos giros atraviesan el frente sin asentir ni detenerse en un parpadeo', () => {
  for (const direction of [-1, 1]) {
    const pose = createHappyPose(track)
    let last = -Infinity
    for (let angle = -55; angle <= 55; angle += 0.25) {
      const frame = pose(angle * direction, 2.4 * Math.sin(angle), 1 / 60)
      assert.ok(Number.isInteger(frame) && cached(frame))
      if ((frame >= 21 && frame <= 25) || (frame >= 233 && frame <= 237))
        assert.equal(recordedBlink(frame), 1)
      const { yaw, pitch } = track[frame]
      assert.ok(Math.abs(pitch) < 2)
      assert.ok(yaw * direction >= last)
      assert.ok(Math.abs(yaw * direction - angle) < 2)
      last = yaw * direction
    }
    assert.ok(last > 54)
  }
})

test('HappyWan · el mentón sube y baja de frente sin invertir el gesto', () => {
  const pose = createHappyPose(track)
  for (const direction of [1, -1]) {
    let last = -Infinity
    for (let p = -20; p <= 20; p += 0.25) {
      const frame = pose(0, p * direction, 1 / 30)
      assert.ok(cached(frame))
      const { yaw, pitch } = track[frame]
      assert.ok(Math.abs(yaw) < 2)
      assert.ok(pitch * direction >= last)
      if (Math.abs(p) >= 5) assert.ok(Math.abs(pitch * direction - p) < 1)
      last = pitch * direction
    }
  }
})

test('HappyWan · estabiliza el centro, los límites de parpadeo y las diagonales', () => {
  const pose = createHappyPose(track)
  const front = pose(0, 0)
  for (let i = 0; i < 100; i++) assert.equal(pose(0.6 * Math.sin(i), 1.8 * Math.cos(i)), front)
  const gap = pose(15, 0, 1)
  for (let i = 0; i < 100; i++) assert.equal(pose(15.35 + 0.3 * Math.sin(i), 0), gap)
  // The old selector abandoned the turn as soon as the nod dominated.
  pose(12, 12, 1)
  for (let i = 0; i < 100; i++) {
    const pitch = 12 + 4 * Math.sin(i)
    assert.ok(cached(pose(12, pitch)))
    assert.equal(pose.angles.yaw, 12)
    assert.ok(Math.abs(pose.angles.pitch - pitch) < 1e-6)
  }
})

test('HappyWan · el mentón cruza el centro sin perder el perfil y viceversa', () => {
  const pose = createHappyPose(track)
  for (const side of [-1, 1]) {
    for (let p = -20; p <= 21; p += 0.25) {
      const f = pose(side * 49, p, 1)
      assert.ok(track[f].yaw * side > 47)
      assert.deepEqual(pose.angles, { yaw: side * 49, pitch: p })
    }
    for (let x = -55; x <= 55; x += 0.25) {
      const f = pose(x, side * 18)
      assert.ok(cached(f))
      if (x > -33) assert.deepEqual(pose.angles, { yaw: x, pitch: side * 18 })
      if (Math.abs(x) < 4) assert.ok(track[f].pitch * side > 16)
    }
  }
  pose(120, -90, 1)
  assert.deepEqual(pose.angles, { yaw: 55, pitch: -20 })
  pose(NaN, 1)
  assert.deepEqual(pose.angles, { yaw: 55, pitch: -20 })
})

test('HappyWan · la arenga recorre las cuatro diagonales a distintas frecuencias', () => {
  for (const hz of [24, 30, 60, 120]) {
    const pose = createHappyPose(track),
      seen = new Set()
    let last = 0,
      fast = 0
    for (let i = 0; i < 12 * hz; i++) {
      const p = diagonalRehearsal(i / hz)
      const yaw = p.yaw * headDegrees.yaw,
        pitch = p.pitch * headDegrees.pitch
      const f = pose(yaw, pitch, 1 / hz)
      assert.ok(cached(f))
      assert.ok(Math.abs(pose.angles.yaw - yaw) < 1e-6)
      assert.ok(Math.abs(pose.angles.pitch - pitch) < 1e-6)
      if (Math.abs(yaw) > 35 && Math.abs(pitch) > 8 && p.jaw > 0.12) {
        assert.ok(Math.abs(track[f].yaw - yaw) < 2)
        seen.add(Math.sign(yaw) + ',' + Math.sign(pitch))
      }
      if (Math.abs(yaw - last) * hz >= 60 && p.jaw > 0.1 && Math.abs(pitch) > 3) fast++
      last = yaw
    }
    assert.equal(seen.size, 4)
    assert.ok(fast > 0)
  }
})

test('HappyWan · el cambio brusco de intención pasa por el frente a distintas frecuencias', () => {
  for (const hz of [24, 30, 60, 120]) {
    const pose = createHappyPose(track)
    assert.ok(track[pose(-75, 0)].yaw < -54)
    const frames = Array.from({ length: hz / 2 }, () => pose(65, 10, 1 / hz))
    assert.ok(frames.some((frame) => Math.abs(track[frame].yaw) <= 7))
    assert.ok(track[frames.at(-1)].yaw > 54)
    assert.equal(pose(NaN, 0), frames.at(-1))
    assert.equal(pose(0, 20, 0), frames.at(-1))
    assert.ok(track[pose(0, 20, 1)].pitch > 19)
  }
  assert.throws(() => createHappyPose(track.slice(0, 260)), RangeError)
})

test('HappyWan · la pista, las 163 vistas rápidas y las máscaras comparten la toma', async () => {
  const { createHash } = await import('node:crypto')
  const { inflateSync } = await import('three/addons/libs/fflate.module.js')
  const sha = (data) => createHash('sha256').update(data).digest('hex')
  const load = (name) => readFileSync(new URL('../public/art/beto-happywan/' + name, import.meta.url))
  const meta = JSON.parse(load('registro.json'))
  const film = JSON.parse(load('../beto-barrido/registro.json'))
  const silhouettes = load('silueta.bin')
  assert.equal(sha(silhouettes), meta.mask)
  assert.equal(meta.source, film.sha256)
  assert.equal(sha(load('../beto-barrido/barrido.mp4')), meta.source)
  assert.deepEqual(
    meta.frames,
    track.filter((row) => cached(row.frame)).map((row) => row.frame),
  )
  assert.equal(meta.frames.length, 163)
  assert.equal(meta.sheets.length, Math.ceil(meta.frames.length / (meta.columns * meta.rows)))
  for (const [i, expected] of meta.sheets.entries()) assert.equal(sha(load('giro-' + i + '.jpg')), expected)
  assert.equal(meta.offsets.length, track.length + 1)
  assert.equal(meta.offsets.at(-1), silhouettes.length)
  const out = new Uint8Array(meta.alphaWidth * meta.alphaHeight)
  for (const [i, { points }] of track.entries()) {
    const packet = silhouettes.subarray(meta.offsets[i], meta.offsets[i + 1])
    const alpha = inflateSync(packet, { out })
    assert.equal(alpha.length, out.length)
    assert.equal(alpha[0], 0)
    // Sample the bridge, nose and mouth centre in the actual R8 texture.
    for (const k of [0, 3, 4]) {
      const [x, y] = points[k]
      // The nose tip can be right on the silhouette in profile. Probe inside.
      const u = k === 3 ? x * 0.9 + 62.4 : x
      const offset =
        Math.floor((y * meta.alphaHeight) / 1664) * meta.alphaWidth +
        Math.floor((u * meta.alphaWidth) / 1248)
      assert.ok(alpha[offset] > 240, 'Máscara ' + i + ' marca ' + k)
    }
  }
})

test('HappyWan · el recorte excluye la prenda filmada del video y las vistas rápidas sin comerse la barba', async () => {
  const { inflateSync } = await import('three/addons/libs/fflate.module.js')
  const dir = new URL('../public/art/beto-happywan/', import.meta.url)
  const { offsets, alphaWidth, alphaHeight } = JSON.parse(readFileSync(new URL('registro.json', dir)))
  const bytes = readFileSync(new URL('silueta.bin', dir))
  const out = new Uint8Array(alphaWidth * alphaHeight)
  // Probes in master coordinates. Each row tests the high points of the
  // actual fabric beside the nape, then one exposed skin or beard pixel.
  const probes = new Map([
    [
      14,
      [
        [1150, 1130],
        [1060, 1210],
        [910, 1370],
        [520, 1390],
      ],
    ],
    [
      64,
      [
        [246, 1210],
        [1020, 1230],
        [700, 1360],
      ],
    ],
    [
      106,
      [
        [350, 1430],
        [624, 1400],
      ],
    ],
    [
      175,
      [
        [215, 1300],
        [1058, 1320],
        [624, 1490],
      ],
    ],
    [
      268,
      [
        [192, 1210],
        [220, 1260],
        [337, 1350],
        [739, 1450],
      ],
    ],
  ])
  for (let i = 0; i < track.length; i++) {
    const alpha = inflateSync(bytes.subarray(offsets[i], offsets[i + 1]), { out })
    const at = (x, y) =>
      alpha[Math.floor((y * alphaHeight) / 1664) * alphaWidth + Math.floor((x * alphaWidth) / 1248)]
    assert.equal(at(245, 1340), 0, 'Solapa izquierda ' + i)
    assert.equal(at(1080, 1350), 0, 'Solapa derecha ' + i)
    assert.ok(at(650, 1380) > 240, 'Interior del cuello ' + i)
    const points = probes.get(i)
    if (!points) continue
    for (const [x, y] of points.slice(0, -1)) assert.equal(at(x, y), 0, 'Tela en el cuadro ' + i)
    assert.ok(at(...points.at(-1)) > 240, 'Piel o barba en el cuadro ' + i)
  }
})

test('HappyWan · el cuello usa piel expuesta y mantiene la orientación del detalle hasta la nuca', async () => {
  const { inflateSync } = await import('three/addons/libs/fflate.module.js')
  const dir = new URL('../public/art/beto-happywan/', import.meta.url)
  const { frames, offsets, alphaWidth, alphaHeight } = JSON.parse(
    readFileSync(new URL('registro.json', dir)),
  )
  const bytes = readFileSync(new URL('silueta.bin', dir))
  assert.ok(frames.includes(throatFrame))
  assert.ok(track[throatFrame].pitch > 19)
  const alpha = inflateSync(bytes.subarray(offsets[throatFrame], offsets[throatFrame + 1]))
  const skin = (x, y) => {
    const i = Math.floor((y * alphaHeight) / 1664) * alphaWidth + Math.floor((x * alphaWidth) / 1248)
    assert.equal(alpha[i], 255, `Fuera de la piel expuesta en ${x}, ${y}`)
  }
  // Follow the circumference through both profiles, including the
  // footprint of the exposure samples and their bilinear neighbours.
  for (let step = -60; step <= 60; step++) {
    const a = (step * Math.PI) / 60
    const x = 6 + 184 * Math.sin(a)
    const z = 136 * Math.cos(a) - 28
    let last = 0
    for (let row = -35; row <= 190; row += 5) {
      const [u, v] = throatUV(x, -row, z)
      assert.ok(v > last)
      last = v
      for (const dx of [-13, 0, 13]) for (const dy of [-12, 0, 12]) skin(u * 1248 + dx, v * 1664 + dy)
    }
  }
  for (let y = 1148; y <= 1332; y += 2) for (let x = 488; x <= 842; x += 2) skin(x, y)
  const span = throatUV(6, -170, 110)[1] - throatUV(6, 0, 110)[1]
  assert.ok(span * 1664 > 200, 'La garganta vuelve a estirar una franja angosta')
})

test('HappyWan · cada vista tiene relieve y detalle de la misma toma, sin depender del cuadro anterior', async () => {
  const { createHash } = await import('node:crypto')
  const { inflateSync } = await import('three/addons/libs/fflate.module.js')
  const load = (name) => readFileSync(new URL('../public/art/beto-happywan/' + name, import.meta.url))
  const meta = JSON.parse(load('registro.json'))
  const hd = JSON.parse(load('hd/registro.json'))
  assert.equal(hd.source, meta.source)
  assert.equal(hd.mask, meta.mask)
  assert.deepEqual(hd.sheets, meta.sheets)
  assert.deepEqual(hd.frames, meta.frames)
  assert.deepEqual([hd.width, hd.height], [1248, 1664])
  const depths = inflateSync(load('relieve.bin'))
  const stride = reliefGrid.x + 1
  const size = stride * (reliefGrid.y + 1)
  assert.equal(depths.length, hd.frames.length * size)
  const z = (frame, id) => {
    const [u, v] = track[frame].points[id]
    return depths[
      hd.frames.indexOf(frame) * size +
        Math.round((v * reliefGrid.y) / hd.height) * stride +
        Math.round((u * reliefGrid.x) / hd.width)
    ]
  }
  assert.ok(z(64, 3) > z(64, 0) + 25)
  assert.ok(z(14, 10) > z(14, 9))
  assert.ok(z(268, 9) > z(268, 10))
  const words = new Uint32Array((hd.width * hd.height) / 4)
  let count = 0
  for (const [i, part] of hd.parts.entries()) {
    const data = load('hd/detalle-' + i + '.bin')
    assert.equal(createHash('sha256').update(data).digest('hex'), part.sha256)
    assert.equal(part.offsets.at(-1), data.byteLength)
    for (let k = part.offsets.length - 1; k > 0; k--) {
      words.fill(0)
      assert.equal(decodeHappyDetail(data.subarray(part.offsets[k - 1], part.offsets[k]), words), true)
      assert.equal(words[0], 0x80808080)
      assert.ok(words.some((x) => x !== 0x80808080 && x !== 0))
      count++
    }
  }
  assert.equal(count, meta.frames.length)
})

test('HappyWan · la prueba cuenta gestos de cámara a ambos lados y excluye controles fijos', async () => {
  const { createMirrorCheck } = await import('../src/beto-mirror-check.js')
  const check = createMirrorCheck()
  let t = 0
  const sample = (yaw, pitch, jaw = 0, smile = 0, free = true) =>
    check.observe(
      (t += 32),
      { happyYaw: yaw, happyPitch: pitch, happyVoice: jaw, happySmile: smile, happyResolution: 'hd' },
      free,
    )
  for (let i = 0; i < 60; i++) sample(0, 0)
  for (let i = 0; i < 10; i++) assert.match(sample(-42, 14), /0\/4/)
  for (let i = 0; i < 10; i++) assert.match(sample(-42, 14, 0.7, 0.8, false), /↺/)
  for (const yaw of [-47, 47]) {
    sample(0, 0)
    for (const pitch of [14, -12]) {
      for (let i = 0; i < 5; i++) sample(yaw, pitch, pitch > 0 ? 0.4 : 0, pitch < 0 ? 0.6 : 0)
    }
  }
  assert.match(sample(0, 0), /4\/4.*100%/)
  check.reset()
  assert.match(sample(0, 0), /frente/)
})

test('HappyWan · el mentón conserva recorrido y deja margen para la barba con cualquier giro', async () => {
  const { portraitReference } = await import('../src/beto-happywan-pose.js')
  const portrait = createHappyPose(track, portraitReference)
  const pure = createHappyPose(track)
  for (let yaw = -55; yaw <= 55; yaw++) {
    const level = pure(yaw, 0, 1)
    for (let pitch = -20; pitch <= 21; pitch += 0.5) {
      const frame = portrait(yaw, pitch, 1)
      assert.equal(portrait.angles.pitch, pitch)
      assert.ok(track[frame].points[5][1] + 110 < 1545, 'Borde de la barba en ' + frame)
      assert.equal(frame, level)
      if (Math.abs(yaw) >= 37) assert.ok(Math.abs(track[frame].yaw - yaw) < 2)
    }
  }
})

test('HappyWan · la sensibilidad del primer plano conserva reposo, expresiones y límites del slider', async () => {
  const { portraitCameraPose } = await import('../src/beto-mirror-check.js')
  const rad = Math.PI / 180
  const sample = Object.freeze({
    yaw: 1.6 * rad,
    pitch: -1.1 * rad,
    roll: 0.11,
    jaw: 0.16,
    smileLeft: 0.45,
  })
  const rest = { ...sample, yaw: 0, pitch: 0 }
  assert.deepEqual(portraitCameraPose(rest), rest)
  assert.ok(Math.abs(portraitCameraPose(sample).yaw * headDegrees.yaw - 1.6) < 0.01)
  for (const side of [-1, 1]) {
    let previous = 0
    for (let n = 0.5; n <= 48; n += 0.5) {
      const pose = portraitCameraPose({ ...sample, yaw: side * n * rad, pitch: -side * n * rad })
      const yaw = pose.yaw * headDegrees.yaw * side
      const pitch = pose.pitch * headDegrees.pitch * side
      assert.ok(yaw > previous && yaw <= 55)
      assert.ok(pitch > 0 && pitch <= (side < 0 ? 20 : 21))
      if (n === 7) assert.ok(pitch >= 4.99 && pitch < 6)
      if (n === 22) assert.ok(yaw > 17 && yaw < 21)
      if (n === 30) assert.ok(yaw > 22 && yaw < 27)
      for (const key of ['roll', 'jaw', 'smileLeft']) assert.equal(pose[key], sample[key])
      previous = yaw
    }
  }
})

test('HappyWan · un gesto de cámara repetido en pantalla o con la boca sellada no suma', async () => {
  const { createMirrorCheck } = await import('../src/beto-mirror-check.js')
  const check = createMirrorCheck()
  const data = { happyYaw: -42, happyPitch: 9, happySmile: 0, happyVoice: 0.4 }
  check.observe(0, data, false)
  check.observe(100, data, true, 100)
  check.observe(190, data, true, 100)
  check.pause()
  for (let i = 200; i < 2050; i += 30) check.observe(i, data, true, i, 1)
  assert.match(check.observe(2050, data, true, 2050, 1), /^0\/4/)
  assert.match(check.observe(2080, data, true, 2080, 0), /^1\/4/)
})

test('HappyWan · la cámara llega a las cuatro diagonales al asentir 7° y girar 22° hablando o sonriendo', async () => {
  const { createMirrorCheck, portraitCameraPose } = await import('../src/beto-mirror-check.js')
  const { portraitReference } = await import('../src/beto-happywan-pose.js')
  const { followPose } = await import('../src/tracking.js')
  const rad = Math.PI / 180
  for (const hz of [24, 30, 60, 120]) {
    const check = createMirrorCheck()
    const portrait = createHappyPose(track, portraitReference)
    const velocity = {}
    const filtered = { yaw: 0, pitch: 0, roll: 0, jaw: 0, smileLeft: 0, smileRight: 0 }
    let line, sample, lastCamera, target
    for (let f = 0; f < 4 * hz; f++) {
      const seconds = f / hz
      // The same sensor exposure can span multiple display frames.
      const camera = Math.floor(seconds * 24)
      if (lastCamera !== camera) {
        const t = camera / 24
        const right = t > 2
        const turn = Math.max(-1, Math.min(1, (t - 2) * 5))
        target = portraitCameraPose({
          yaw: turn * 22 * rad,
          pitch: 7 * rad * Math.sin(2 * Math.PI * t * 1.21),
          jaw: right ? 0 : 0.25,
          smileLeft: right ? 0.6 : 0,
          smileRight: right ? 0.6 : 0,
        })
        lastCamera = camera
        sample = t * 1000
      }
      followPose(filtered, target, 1 / hz, true, velocity)
      portrait(filtered.yaw * headDegrees.yaw, filtered.pitch * headDegrees.pitch, 1 / hz)
      line = check.observe(
        seconds * 1000,
        {
          happyYaw: portrait.angles.yaw,
          happyPitch: portrait.angles.pitch,
          happySmile: filtered.smileLeft,
          happyVoice: filtered.jaw,
          happyResolution: 'hd',
        },
        true,
        sample,
        0,
      )
    }
    assert.match(line, /4\/4.*100%/, hz + ' Hz · ' + line)
  }
})

test('Caruso · el mentón responde cerca del reposo y se frena sin trabarse en los extremos', async () => {
  const { nodSourcePitch, reliefPitch } = await import('../src/beto-happywan-pose.js')
  const rendered = (pitch) => (reliefPitch(nodSourcePitch(pitch)) * 180) / Math.PI
  assert.equal(rendered(0), 0)
  assert.ok(rendered(10) > 6 && rendered(10) < 7)
  assert.ok(rendered(21) > 9 && rendered(21) < 10)
  assert.ok(rendered(-20) < -9 && rendered(-20) > -10)
  for (const side of [-1, 1]) {
    let previous = 0,
      delta = Infinity
    for (let step = 1; step <= (side === 1 ? 210 : 200); step++) {
      const angle = side * rendered((side * step) / 10)
      const change = angle - previous
      if (step === 1) assert.ok(change > 0.12)
      assert.ok(change > 0 && change < delta)
      previous = angle
      delta = change
    }
  }
})

test('Caruso · las diagonales usan el mismo giro fotográfico que a 0° al cruzar el frente', async () => {
  const { createHappyFlow, portraitReference } = await import('../src/beto-happywan-pose.js')
  const load = (name) => readFileSync(new URL('../public/art/beto-happywan/' + name, import.meta.url))
  const flow = createHappyFlow(inflateRawSync(load('flujo.bin')), track, JSON.parse(load('registro.json')))
  for (const pitch of [-20, -12, 10, 11.47, 14.154, 15.61, 18, 20.543, 20.697, 21]) {
    for (const side of [-1, 1]) {
      const select = createHappyPose(track, portraitReference, flow)
      const level = createHappyPose(track, portraitReference, flow)
      for (let step = -110; step <= 110; step++) {
        const yaw = (side * step) / 2 || 0
        assert.equal(select(yaw, pitch), level(yaw, 0))
        assert.deepEqual(select.angles, { yaw, pitch })
        const { edge, direction, weight } = select.interval
        assert.equal(edge, level.interval.edge)
        assert.equal(weight, level.interval.weight)
        const t = direction === 1 ? weight : 1 - weight
        const reference = edge.from + t * (edge.to - edge.from)
        assert.ok(Math.abs(reference - yaw) < 0.5)
      }
    }
  }
})

test('HappyWan · a igual ángulo el flujo y el relieve coinciden en los dos sentidos', async () => {
  const { createHappyFlow, portraitReference } = await import('../src/beto-happywan-pose.js')
  const { inflateSync } = await import('three/addons/libs/fflate.module.js')
  const load = (name) => readFileSync(new URL('../public/art/beto-happywan/' + name, import.meta.url))
  const meta = JSON.parse(load('registro.json'))
  const bytes = inflateSync(load('flujo.bin'))
  const flow = createHappyFlow(bytes, track, meta)
  const select = createHappyPose(track, portraitReference, flow)
  assert.equal(select(0, 0, 1), 64)
  assert.equal(select.interval.weight, 0)
  const edges = new Set()
  for (const axis of ['yaw', 'pitch']) {
    const end = axis === 'yaw' ? 55 : 21
    for (let i = -end * 10; i <= end * 10; i++) {
      const angle = i / 10
      const forward = flow(axis, angle)
      const { a, b, from, to, delta } = forward.edge
      assert.ok(cached(a) && cached(b))
      assert.equal(delta.length, 2 * (reliefGrid.x + 1) * (reliefGrid.y + 1))
      if (!edges.has(delta)) assert.ok(delta.some((x) => x !== 0))
      edges.add(delta)
      const fraction = forward.direction === 1 ? forward.weight : 1 - forward.weight
      if (angle >= from && angle <= to)
        assert.ok(Math.abs(from * (1 - fraction) + to * fraction - angle) < 1e-6)
      const reverse = flow(axis, angle, forward.mate)
      assert.equal(reverse.edge, forward.edge)
      if (reverse.frame !== forward.frame) assert.ok(Math.abs(reverse.weight + forward.weight - 1) < 1e-6)
    }
  }
  assert.equal(edges.size, 147)
  assert.throws(() => createHappyFlow(bytes.slice(0, -1), track, meta))
  assert.throws(() => createHappyFlow(bytes, track, { ...meta, source: 'otra toma' }))
})

test('HappyWan · el filtro se detiene sin pasarse ni retrasar boca y ojos al invertir el giro', async () => {
  const { followPose } = await import('../src/tracking.js')
  for (const hz of [24, 30, 60, 120]) {
    const velocity = {}
    const pose = { yaw: 0, pitch: 0, roll: 0, jaw: 0, blinkLeft: 0 }
    const normal = { ...pose }
    for (const direction of [-1, 1, 0]) {
      const target = {
        yaw: direction * 0.5,
        pitch: direction * 0.1,
        roll: -direction * 0.12,
        jaw: 0.54,
        blinkLeft: 1,
      }
      for (let i = 0; i < Math.ceil(hz * 0.28); i++) {
        const last = { ...pose }
        followPose(pose, target, 1 / hz, true, velocity)
        followPose(normal, target, 1 / hz, true)
        for (const key of ['yaw', 'pitch', 'roll']) {
          assert.ok(
            pose[key] >= Math.min(last[key], target[key]) && pose[key] <= Math.max(last[key], target[key]),
          )
        }
        assert.equal(pose.jaw, normal.jaw)
        assert.equal(pose.blinkLeft, normal.blinkLeft)
      }
      assert.ok(Math.abs(pose.yaw - target.yaw) < 0.003)
    }
  }
})

test('Caruso · la prueba de boca acepta ambos perfiles sin exigir hombros ni inclinar el mentón', () => {
  const check = createProfileCheck({ mouthOnly: true })
  const view = { happyYaw: 35.9, happyVoice: 0.2, happySmile: 0 }
  const watch = (t) => check.observe(t, view, true, t, 0, false)
  watch(0)
  assert.match(watch(100), /^0\/2.*Llegá a 36°/)
  view.happyYaw = 36
  watch(120)
  assert.match(watch(214), /^0\/2.*36°.*Boca abierta/)
  assert.match(watch(215), /^1\/2.*33° a la izquierda/)
  view.happyYaw = 42
  assert.match(watch(260), /^1\/2.*42°/)
  check.pause()
  Object.assign(view, { happyYaw: -33, happyVoice: 0, happySmile: 0.35 })
  assert.match(watch(500), /^1\/2.*-33°.*Sonrisa/)
  assert.match(watch(600), /^2\/2.*33° izq.*42° der/)
  check.reset()
  assert.match(watch(700), /^0\/2/)
})

test('Caruso · un cuadro lento admite dos muestras frescas del mismo perfil sin unir giros separados', () => {
  const check = createProfileCheck({ mouthOnly: true })
  const view = { happyYaw: -35, happyVoice: 0.4, happySmile: 0 }
  const sample = (t) => check.observe(t, view, true, t)
  assert.match(sample(0), /^0\/2/)
  assert.match(sample(420), /^0\/2/)
  assert.match(sample(680), /^1\/2/)
  view.happyYaw = 39
  assert.match(sample(900), /^1\/2/)
  assert.match(sample(1140), /^2\/2/)
})

test('Caruso · la prueba de boca descarta las poses fijadas, las muestras repetidas y los labios sellados', () => {
  const check = createProfileCheck({ mouthOnly: true })
  const view = { happyYaw: -46, happyVoice: 0.4, happySmile: 0 }
  assert.match(check.observe(0, view, false, 0), /↺/)
  assert.match(check.observe(100, view, true, 100), /^0\/2/)
  assert.match(check.observe(210, view, true, 100), /^0\/2/)
  assert.match(check.observe(260, view, true, 100), /de frente/)
  assert.match(check.observe(300, view, true, 300), /^0\/2/)
  assert.match(check.observe(400, view, true, 400, 1), /^0\/2.*Hablá o sonreí/)
  assert.match(check.observe(500, view, true, 500), /^0\/2/)
  view.happyYaw = 46
  assert.match(check.observe(600, view, true, 600), /^0\/2/)
  assert.match(check.observe(700, view, true, 700), /^1\/2/)
})
