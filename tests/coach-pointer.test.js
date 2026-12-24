import test from 'node:test'
import assert from 'node:assert/strict'
import { Object3D, Vector3 } from 'three'
import { createFixation } from '../src/coach-gaze.js'
import { pointerPose } from '../src/coach-pointer.js'
import { followPose } from '../src/tracking.js'

// Exercise the same two time constants as the mirror. Measure where the
// fixation lands in the room, not just the angle of the eye in its socket.
function follow(pointer, hz) {
  const pivot = new Object3D()
  pivot.position.set(9, 149, 0)
  const eyes = [-1, 1].map((side) => ({ position: new Vector3(9 + 91 * side, 246, 180.5) }))
  const fixation = createFixation(eyes, pivot)
  const gaze = { x: 0, y: 0 }
  const pose = pointerPose(gaze, gaze, 10)
  const samples = []
  for (let i = 0; i <= 4.5 * hz; i++) {
    const age = i / hz
    const fade = 1 - Math.min(1, Math.max(0, (age - 2.5) / 1.3))
    for (const key of ['x', 'y']) gaze[key] += (pointer[key] * fade - gaze[key]) * (1 - Math.exp(-7 / hz))
    followPose(pose, pointerPose(gaze, pointer, age), 1 / hz)
    pivot.rotation.set(pose.pitch, 1.15 * pose.yaw, -pose.roll, 'YXZ')
    fixation.aim(pose, false, false, 0)
    const { x, y, z } = fixation.direction
    samples.push({
      x: Math.atan2(x, z),
      y: Math.asin(-y) + 0.027,
      yaw: pivot.rotation.y,
      pitch: pivot.rotation.x,
    })
  }
  return (t) => samples[Math.round(t * hz)]
}

test('DT · los ojos alcanzan el puntero antes de girar la cabeza y sostienen la fijación', () => {
  for (const hz of [30, 60, 120]) {
    for (const sign of [-1, 1]) {
      const at = follow({ x: 0.66 * sign, y: -0.7 * sign }, hz)
      const early = at(0.067),
        still = at(2)
      assert.ok(sign * early.x > 0.2 && -sign * early.y > 0.104)
      assert.ok(Math.abs(early.yaw) < 0.4 * Math.abs(still.yaw))
      assert.ok(Math.abs(early.pitch) < 0.4 * Math.abs(still.pitch))
      for (const t of [0.2, 0.4, 0.7, 1.4, 2.2]) {
        assert.ok(Math.abs(at(t).x - still.x) < 0.02)
        assert.ok(Math.abs(at(t).y - still.y) < 0.02)
      }
    }
  }
})

test('DT · al quedar quieto el puntero la mirada vuelve al espejo antes que el cuello', () => {
  const at = follow({ x: 0.66, y: 0.7 }, 60)
  const still = at(2),
    back = at(2.5),
    idle = at(4.5)
  assert.ok(Math.abs(back.yaw - still.yaw) < 0.001 && Math.abs(back.pitch - still.pitch) < 0.001)
  assert.ok(Math.abs(back.x) < 0.3 * still.x && Math.abs(back.y) < 0.3 * still.y)
  assert.ok(Object.values(idle).every((angle) => Math.abs(angle) < 0.002))
})

test('DT · invertir el puntero durante la vuelta recupera el control sin sacar los ojos de rango', () => {
  const head = Object.freeze({ x: 1, y: -1 })
  const pointer = Object.freeze({ x: -1, y: 1 })
  const next = pointerPose(head, pointer, 0)
  assert.ok(next.gazeX >= -1 && next.gazeX < -0.8 && next.gazeY > 0.8 && next.gazeY <= 1)
  assert.ok(next.yaw > 0 && next.pitch < 0)
  assert.deepEqual(pointerPose(head, pointer, 2.9), pointerPose(head, head, 2.9))
})
