import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { createChestGesture, readChest } from '../src/chest-gesture.js'

const aspect = 4 / 3
const face = { 234: { x: 0.38, y: 0.3 }, 454: { x: 0.62, y: 0.3 }, 152: { x: 0.5, y: 0.43 } }
function hand({ sign = 1, dx = 0, dy = 0, flex = 0, scale = 1 } = {}) {
  const point = (x, y, z = 0) => ({
    x: 0.5 - sign * 0.24 * (dx + 0.1 + scale * (x - 0.1)),
    y: 0.43 + 0.32 * (dy + 0.49 + scale * (y - 0.49)),
    z: z * 0.24,
  })
  const points = Array.from({ length: 21 }, () => point(0.4, 0.6))
  points[0] = point(0.8, 0.9)
  points[5] = point(0.35, 0.56)
  points[8] = point(0.1, 0.49, flex)
  points[9] = point(0.29, 0.65)
  points[12] = point(0.25, 0.62)
  points[13] = point(0.33, 0.74)
  points[17] = point(0.45, 0.84)
  return points
}
function run(options) {
  let t = 0
  const impacts = []
  const gesture = createChestGesture((n) => impacts.push(n), options)
  function step(opts, head = face) {
    t += 1 / 30
    gesture.sample(opts === null ? null : { landmarks: [hand(opts)] }, head, aspect, t)
    return gesture.render(t)
  }
  function hold(n, opts) {
    let state
    for (let i = 0; i < n; i++) state = step(opts)
    return state
  }
  function tap(field, sign = 1) {
    hold(8, { sign })
    return [0, 0.32, 0.68, 1, 0.6, 0.16, 0].map((p) => step({ sign, ...field(p) }))
  }
  return { gesture, step, tap, hold, impacts }
}

test('La mano del espejo conserva el lado y la prioridad cuando aparece otra mano', () => {
  const both = { landmarks: [hand(), hand({ sign: -1 })] }
  for (const side of ['right', 'left']) {
    const { step } = run()
    const sign = side === 'right' ? 1 : -1
    const state = step({ sign })
    assert.equal(state.hand.side, side)
    assert.ok(state.hand.offsetX * sign > 0)
    assert.equal(readChest(both, face, aspect, side).hand.side, side)
  }
})

test('La cara, un saludo lateral, puntos inválidos o un plano demasiado corto no son golpes', () => {
  const bad = hand()
  bad[8].y = NaN
  for (const points of [hand({ dy: -0.52 }), hand({ dx: 1 }), bad, []]) {
    assert.equal(readChest({ landmarks: [points] }, face, aspect).hand, undefined)
  }
  assert.equal(readChest(null, { ...face, 152: { x: 0.5, y: 0.85 } }, aspect).cropped, true)
  assert.equal(readChest({ landmarks: [hand()] }, null, aspect).hand, undefined)
})

test('Apoyar la mano, el temblor del índice y el movimiento de cabeza no suman golpes', () => {
  const { step, impacts } = run()
  for (let i = 0; i < 150; i++) {
    const n = Math.sin(i * 0.4)
    const state = step(
      { dx: 0.007 * n, dy: 0.005 * n, flex: 0.01 * n },
      {
        234: { x: 0.38 - 0.018 * n, y: 0.3 },
        454: { x: 0.62 + 0.018 * n, y: 0.3 },
        152: { x: 0.5, y: 0.43 + 0.017 * n },
      },
    )
    assert.ok(state.visible)
    assert.equal(state.hand.strike, 0)
  }
  assert.deepEqual(impacts, [])
})

test('Cada golpe necesita su propio gesto aun con una pausa larga, la tercera es yeta', () => {
  for (const sign of [-1, 1]) {
    const { tap, hold, impacts } = run()
    const knock = (p) => ({ dy: 0.15 * p })
    const first = tap(knock, sign).find((v) => v.age === 0)
    assert.equal(first.hand.strike, 1)
    assert.equal(first.hand.lift, 1)
    assert.equal(hold(65, { sign }).count, 1)
    assert.deepEqual(impacts, [1])
    const second = tap(knock, sign).find((v) => v.age === 0)
    assert.equal(second.hand.beat, 2)
    assert.equal(tap(knock, sign).at(-1).refused, true)
    assert.deepEqual(impacts, [1, 2])
    const left = hold(30, null)
    assert.equal(left.hand, null)
    assert.equal(left.count, 0)
    tap(knock, sign)
    assert.deepEqual(impacts, [1, 2, 1])
  }
})

test('La flexión y el cambio de escala permiten tocar hacia el pecho sin bajar todo el brazo', () => {
  const { tap, impacts, gesture } = run()
  tap((p) => ({ flex: p * 0.32 }))
  tap((p) => ({ scale: 1 - p * 0.13 }))
  assert.deepEqual(impacts, [1, 2])
  gesture.reset()
  const state = gesture.render(10)
  assert.equal(state.hand, null)
  assert.equal(state.count, 0)
  assert.equal(state.age, Infinity)
})

// These are detector coordinates from the game's own rendered ritual at
// 30 fps. Store only the landmarks used, in ten-thousandths of a frame.
test('El detector sigue los dos contactos del Beto 3D a 30, 15 y 10 muestras por segundo', () => {
  const frames = JSON.parse(readFileSync(new URL('./fixtures/beto-taps.json', import.meta.url)))
  for (const stride of [1, 2, 3])
    for (let offset = 0; offset < stride; offset++) {
      let current
      const hits = []
      const gesture = createChestGesture(() => hits.push(current))
      for (const [frame, ...coords] of frames) {
        if (frame % stride !== offset) continue
        current = frame
        function decode(target, indices) {
          for (const i of indices) {
            const [x, y, z] = coords.splice(0, 3).map((v) => v / 10000)
            target[i] = { x, y, z }
          }
          return target
        }
        const face = decode({}, [152, 234, 454])
        const points = decode(Array(21).fill({ x: 0, y: 0 }), [0, 5, 8, 9, 12, 13, 17])
        gesture.sample({ landmarks: [points] }, face, aspect, frame / 30)
        assert.equal(gesture.render(frame / 30).refused, false)
      }
      assert.equal(hits.length, 2)
      assert.ok(Math.abs(hits[0] - 177) <= 4 && Math.abs(hits[1] - 194) <= 4)
    }
})

test('Un toque suave o una pequeña presión hacia el pecho alcanzan sin calibración', () => {
  for (const tap of [
    (u) => ({ dy: u * 0.058 }),
    (u) => ({ scale: 1 - u * 0.06 }),
    (u) => ({ flex: u * 0.19 }),
  ]) {
    const game = run()
    game.tap(tap)
    game.hold(45)
    assert.deepEqual(game.impacts, [1])
    game.tap(tap)
    assert.deepEqual(game.impacts, [1, 2])
  }
})

test('Calibrar espera la mano quieta y dos toques leves con una pausa. Conserva solo los umbrales', () => {
  const saved = []
  const game = run({ onCalibrated: (n) => saved.push(n) })
  game.gesture.calibrate()
  for (let i = 0; i <= 30; i++) {
    const state = game.step({ dy: 0.15 * Math.sin(i * 0.3) })
    assert.equal(state.tuning, 'rest')
  }
  assert.equal(game.hold(26).tuning, 'tap')
  assert.deepEqual(game.impacts, [])
  const light = (u) => ({ dy: 0.037 * u })
  game.tap(light)
  const first = game.hold(35)
  assert.equal(first.count, 1)
  assert.equal(first.tuning, 'tap')
  assert.deepEqual(saved, [])
  assert.equal(game.tap(light).at(-1).tuning, 'done')
  assert.deepEqual(game.impacts, [1, 2])
  assert.equal(saved.length, 1)
  assert.equal(saved[0].length, 3)
  assert.ok(saved[0].every(Number.isFinite))
  const replay = run({ saved: saved[0] })
  replay.tap(light)
  replay.tap(light)
  assert.deepEqual(replay.impacts, [1, 2])
  const control = run()
  control.tap(light)
  assert.deepEqual(control.impacts, [])
})

test('La recalibración descartada no cambia la sensibilidad ni deja un golpe pendiente', () => {
  const game = run({ saved: [0, -1, null], onCalibrated: () => assert.fail('ajuste incompleto') })
  game.gesture.calibrate()
  game.hold(20)
  game.tap((u) => ({ dy: 0.04 * u }))
  assert.equal(game.hold(4).count, 1)
  game.gesture.reset()
  assert.equal(game.hold(25).tuning, null)
  game.tap((u) => ({ dy: 0.04 * u }))
  assert.deepEqual(game.impacts, [1])
})

test('El rebote inmediatamente después de un toque no suma otro al expirar la pausa', () => {
  const { step, hold, impacts } = run()
  hold(20)
  for (const dy of [0.02, 0.06, 0.075, 0.024, 0, 0.045, 0.075, 0.05, 0.01, 0]) step({ dy })
  hold(35)
  assert.deepEqual(impacts, [1])
})

test('Al retirar el índice, un cambio aislado de profundidad no anticipa el segundo toque suave', () => {
  const game = run()
  game.gesture.calibrate()
  game.hold(25)
  const knock = (u) => ({ dy: 0.038 * u })
  game.tap(knock)
  game.hold(10)
  game.tap((u) => ({ flex: 0.13 * u }))
  assert.deepEqual(game.impacts, [1])
  game.tap(knock)
  assert.deepEqual(game.impacts, [1, 2])
})
