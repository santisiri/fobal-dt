import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createBodyTracking } from '../src/body-tracking.js'

const aspect = 4 / 3
const face = { 234: { x: 0.43, y: 0.2 }, 454: { x: 0.57, y: 0.2 } }

// Unmirrored camera coordinates. A positive turn brings the shoulder
// on the left of the mirror closer to the lens.
function body({ turn = 0, roll = 0, shift = 0, hips = true, lean = 0 } = {}) {
  const p = []
  for (const sign of [1, -1]) {
    const side = sign === 1 ? 0 : 1
    const x = 0.5 - shift + sign * 0.18 * Math.cos(turn) * Math.cos(roll)
    const y = 0.4 - sign * 0.18 * Math.sin(roll) * aspect
    const z = -sign * 0.18 * Math.sin(turn)
    p[2 + 3 * side] = { x: 0.5 - shift + sign * 0.03, y: 0.2, z: -0.08 }
    p[7 + side] = { x: 0.5 - shift + sign * 0.07, y: 0.23, z: -0.06 }
    p[11 + side] = { x, y, z, visibility: 1 }
    p[13 + side] = { x: x + sign * 0.04, y: y + 0.28, z: z - 0.02, visibility: 1 }
    p[15 + side] = { x, y: y + 0.53, z }
    p[23 + side] = { x: 0.5 + sign * 0.13, y: hips ? 0.87 : 1.23, z: lean, visibility: 1 }
  }
  const world = p.map(({ x, y, z }) => ({ x: x - 0.5, y: (y - 0.87) / aspect, z }))
  return { landmarks: [p], worldLandmarks: [world] }
}

function camera() {
  const tracker = createBodyTracking()
  let time = 0
  function hold(result, frames = 12) {
    for (let i = 0; i < frames; i++) {
      time += 1 / 15
      tracker.sample(result, face, aspect, time)
      tracker.render(time)
    }
    return tracker.render(time)
  }
  return { tracker, hold }
}

function neutral(pose) {
  assert.ok(pose.weight > 0.95)
  for (const key of ['x', 'y', 'yaw', 'roll', 'pitch', 'approach']) {
    assert.ok(Math.abs(pose[key]) < 0.01, key)
  }
}

test('Torso · en reposo conserva los lados del espejo y los dos codos bajos', () => {
  const { hold } = camera()
  const pose = hold(body())
  neutral(pose)
  assert.ok(pose.left.x < 0 && pose.right.x > 0)
  for (const elbow of [pose.left, pose.right]) {
    assert.ok(elbow.y < 0 && elbow.raised < 0.1 && elbow.weight > 0.95)
  }
})

test('Torso · distingue el giro en profundidad de la inclinación lateral y el desplazamiento', () => {
  const { hold } = camera()
  hold(body())
  for (const sign of [-1, 1]) {
    const turn = hold(body({ turn: sign * 0.48 }))
    assert.ok(turn.yaw * sign > 0.22 && Math.abs(turn.roll) < 0.02)
    const tilt = hold(body({ roll: sign * 0.24, shift: sign * 0.07 }))
    assert.ok(tilt.roll * sign > 0.16 && tilt.x * sign > 0.1)
    assert.ok(Math.abs(tilt.yaw) < 0.04)
  }
})

test('Torso · usa las caderas visibles para inclinarse, ignora las recortadas y calibra al reaparecer', () => {
  const { hold } = camera()
  neutral(hold(body({ hips: false })))
  neutral(hold(body({ hips: false, lean: 0.4 })))
  neutral(hold(body({ lean: 0.035 })))
  assert.ok(hold(body({ lean: 0.13 })).pitch > 0.15)
  assert.ok(hold(body({ lean: -0.05 })).pitch < -0.12)
  neutral(hold(body({ hips: false })))
})

test('Torso · perder un codo desvanece solo ese lado y lo recupera al volver al cuadro', () => {
  const { hold } = camera()
  const raised = body()
  raised.landmarks[0][13].y = 0.32
  raised.landmarks[0][15].y = 0.16
  assert.ok(hold(raised).left.raised > 0.8)
  for (const loss of [{ visibility: 0.08 }, { y: 1.08 }]) {
    const partial = body()
    Object.assign(partial.landmarks[0][13], loss)
    const first = hold(partial, 1)
    assert.ok(first.left.weight > 0 && first.left.weight < first.right.weight)
    const lost = hold(partial)
    assert.equal(lost.left, null)
    assert.ok(lost.right.weight > 0.95 && lost.weight > 0.95)
    assert.ok(hold(raised).left.weight > 0.95)
  }
})

test('Torso · Centrar borra la referencia y los cuadros viejos o incompletos no cambian la postura', () => {
  const { hold, tracker } = camera()
  const turned = body({ turn: 0.46, shift: 0.05 })
  hold(body())
  assert.ok(hold(turned).yaw > 0.2)
  tracker.reset()
  assert.equal(tracker.render(0), null)
  neutral(hold(turned))
  tracker.sample(body(), face, aspect, 0)
  const invalid = body()
  invalid.landmarks[0][12].x = NaN
  neutral(hold(invalid, 3))
  assert.equal(hold(null, 15), null)
})
