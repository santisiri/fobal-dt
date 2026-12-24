import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createLiveHands } from '../src/live-hands.js'
import { readChest } from '../src/chest-gesture.js'

const face = { 234: { x: 0.37, y: 0.38 }, 454: { x: 0.63, y: 0.38 }, 152: { x: 0.5, y: 0.55 } }
const aspect = 4 / 3

function palm(x, side, closed = [], y = 0.57) {
  const sign = side === 'right' ? 1 : -1
  const p = [{ x, y, z: 0 }]
  for (const [dx, length] of [
    [0.1, 0.13],
    [0.05, 0.27],
    [0, 0.29],
    [-0.032, 0.26],
    [-0.061, 0.22],
  ]) {
    const curl = closed.includes((p.length - 1) / 4)
    for (let i = 0; i < 4; i++) {
      const reach = curl && i > 1 ? 0.3 : 0.45 + 0.18 * i
      p.push({ x: x + sign * dx * (0.7 + 0.28 * i), y: y - length * reach, z: 0 })
    }
  }
  return p
}
const a = palm(0.22, 'right'),
  b = palm(0.78, 'left', [1, 2, 3, 4])
test('Manos · refleja palma y puño, conserva el lado cuando cambia el orden o se tapa la cara', () => {
  const hands = createLiveHands()
  hands.sample({ landmarks: [a, b] }, face, aspect, 0)
  const start = hands.render(0)
  assert.ok(start.left.x < -0.9 && start.right.x > 0.9)
  for (const hand of Object.values(start)) assert.ok(Math.abs(hand.turn) > 3)
  assert.deepEqual(start.left.fingers.slice(1), [1, 1, 1, 1])
  assert.deepEqual(start.right.fingers, [0, 0, 0, 0, 0])
  hands.sample({ landmarks: [b, a] }, null, aspect, 0.05)
  const next = hands.render(0.06)
  assert.equal(next.left.side, 'left')
  assert.ok(next.right.x > 0.9 && next.right.presence > 0.8)
  hands.sample({ landmarks: [b] }, face, aspect, 0.15)
  assert.equal(hands.render(0.15).right.side, 'right')
  hands.sample({ landmarks: [b] }, face, aspect, 0.53)
  assert.equal(hands.render(0.53).right, undefined)
  hands.reset()
  assert.equal(hands.render(0.6), null)
})

test('Manos · reproduce la V sin confundir el giro con la flexión de los dedos', () => {
  const hands = createLiveHands()
  const p = palm(0.25, 'right', [3, 4])
  hands.sample({ landmarks: [p], worldLandmarks: [p] }, null, aspect, 1)
  const h = hands.render(1).right
  assert.deepEqual(h.fingers.slice(1), [0, 0, 1, 1])
  assert.ok(Math.abs(h.turn) > 3)
  const back = p.map((v) => ({ ...v, x: 0.5 - v.x }))
  hands.sample({ landmarks: [back], worldLandmarks: [p] }, null, aspect, 1.1)
  assert.ok(Math.abs(hands.render(1.1).right.turn) < 1.4)
  hands.sample({ landmarks: [] }, face, aspect, 1.2)
  assert.equal(hands.render(1.7), null)
})

test('Manos · descarta mediciones rotas y evita tocar la medalla al saludar delante del pecho', () => {
  const hands = createLiveHands()
  const invalid = palm(0.3, 'right')
  invalid[11].y = NaN
  hands.sample({ landmarks: [invalid, []] }, face, aspect, 0)
  assert.equal(hands.render(0), null)
  const wave = { landmarks: [palm(0.45, 'right', [], 0.9)] }
  assert.ok(!readChest(wave, face, aspect).hand)
  hands.sample(wave, face, aspect, 0.2)
  assert.ok(hands.render(0.2).right)
})

test('Manos · un puño con la palma hacia el espejo se mueve libremente incluso sobre la camiseta', () => {
  const hands = createLiveHands()
  const fist = { landmarks: [palm(0.43, 'right', [1, 2, 3, 4], 0.87)] }
  hands.sample(fist, face, aspect, 0)
  assert.ok(hands.render(0).right)
  assert.equal(readChest(fist, face, aspect).hand, undefined)
})
