import { medalTaps, silentDuration } from './coach-intent.js'

const reach = 0.52
const spacing = medalTaps[1] - medalTaps[0]

function travel(from) {
  return reach - (reach - 0.2) * from
}

function rise(t, a, b) {
  const x = Math.min(1, Math.max(0, (t - a) / (b - a)))
  return x * x * (3 - 2 * x)
}

// The first tap leaves him poised for the next cue. If the player hesitates
// long enough for his arm to drop, start again from its actual height.
function height(t, beat) {
  const { start, contact, from, number } = beat
  const up = from + (1 - from) * rise(t, start, contact - 0.11)
  const rest = contact + (number === 1 ? 0.77 : 0.16)
  return up * (1 - rise(t, rest, rest + 0.56))
}

function second(first, time) {
  const start = Math.max(time, first.contact + 0.28)
  const from = height(start, first)
  const contact = Math.max(first.contact + spacing, start + travel(from))
  return { number: 2, start, contact, from }
}

// All times are in unpaused seconds since entering the mirror. A press
// reserves a beat immediately. Only contact moves the disc and makes sound.
export function createCabala(onChange) {
  let count, landed, third, manual, cycle, playing
  const beats = []
  function reset() {
    beats.length = count = landed = cycle = 0
    playing = -Infinity
    third = Infinity
    manual = false
  }
  reset()

  function advance(time) {
    if (!manual && !landed && time > playing) return
    while (landed < beats.length && time >= beats[landed].contact) {
      landed++
      if (!manual) count = landed
      onChange(true, landed)
    }
  }

  function play(time, loop) {
    if (manual) return
    if (loop && Math.floor(time / silentDuration) !== cycle) {
      reset()
      cycle = Math.floor(time / silentDuration)
    }
    playing = time
    if (!beats.length) {
      const contact = cycle * silentDuration + medalTaps[0]
      beats.push({ number: 1, start: contact - reach, contact, from: 0 })
      beats.push(second(beats[0], contact))
    }
    advance(time)
  }

  function hand(time) {
    if (!beats.length) return null
    // If pointer input interrupts his reach, withdraw without touching
    // the medal. After the first impact the pair plays through normally.
    const t = !manual && !landed ? Math.min(time, playing) : time
    const beat = beats[1] && t >= beats[1].start ? beats[1] : beats[0]
    const lift = height(t, beat) * (1 - rise(time - t, 0, 0.36))
    if (!lift) return null
    // The short dwell lets the fingertip compress before it recoils. The
    // second blow comes down slightly faster and rests a little longer.
    const age = t - beat.contact
    const firm = beat.number === 2
    const inStroke = rise(age, firm ? -0.15 : -0.18, 0)
    const outStroke = rise(age, firm ? 0.059 : 0.043, firm ? 0.27 : 0.22)
    const carry = beat.carry ? beat.carry * (1 - rise(t - beat.start, 0, 0.12)) : 0
    const stroke = inStroke + (1 - inStroke) * carry
    const strike = stroke * (1 - outStroke) * (1 - rise(time - t, 0, 0.14))
    return { lift, strike, beat: beat.number }
  }

  function tap(time) {
    if (count === 2) {
      // A rush of three presses mustn't interrupt the two good taps.
      third = Math.max(time, beats[1].contact + 0.21)
      onChange(false)
    } else {
      if (!count) {
        // Take over a reach already in flight without rewinding his arm.
        if (time !== playing || time < beats[0].start) {
          const { lift: from = 0, strike: carry = 0 } = hand(time) ?? {}
          beats[0] = { number: 1, start: time, contact: time + travel(from), from, carry }
        }
        beats.length = 1
      } else if (!beats[1]) {
        beats.push(second(beats[0], time))
      }
      count++
    }
    manual = true
  }

  function pose(time) {
    if (!manual) return null
    const refusal = time >= third
    const age = time - (refusal ? third : beats.at(-1).contact)
    if (age > 1.25) return null
    const fade = Math.min(1, (1.25 - age) / 0.55)
    if (refusal) {
      const no = Math.sin(age * 16) * Math.exp(-age * 3.7)
      return {
        intent: 1,
        yaw: 0.31 * no,
        pitch: -0.048 * fade,
        browLeft: -0.62 * fade,
        browRight: -0.38 * fade,
        noseSneer: 0.28 * fade,
        press: 0.43 * fade,
        squintRight: 0.33 * fade,
        gazeX: -0.16 * fade,
        mouthX: -0.16 * fade,
      }
    }
    // Lead the head filter by the same amount as the silent performance.
    let down = 0,
      nod = 0
    for (const { start, contact } of beats) {
      const t = time - contact
      down = Math.max(down, rise(time, start, start + 0.13) * (1 - rise(t, 0.28, 0.66)))
      nod += rise(t, -0.23, -0.067) * (1 - rise(t, -0.067, 0.18))
    }
    const ready = count === 2 ? rise(age, 0.085, 0.49) * fade : 0
    return {
      intent: 1,
      gazeY: 0.93 * down,
      pitch: 0.15 * down + 0.09 * nod - 0.035 * ready,
      roll: 0.043 * fade,
      browLeft: 0.45 * ready,
      smileRight: 0.48 * ready,
      smileLeft: 0.14 * ready,
      squintRight: 0.35 * ready,
      press: 0.16 * down + 0.12 * nod,
    }
  }
  return {
    reset,
    tap,
    play,
    advance,
    hand,
    pose,
    age: (time) => (landed ? time - beats[landed - 1].contact : Infinity),
    get count() {
      return count
    },
    get label() {
      if (third !== Infinity) return '¡Dos, te dije! La tercera es yeta.'
      return ['Tocá dos veces la medallita del viejo', 'Una más, Caruso…', 'Dos y a jugar.'][count]
    },
  }
}
