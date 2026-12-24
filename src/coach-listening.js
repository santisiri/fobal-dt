const { sin, min, max } = Math
const clamp = (v, low = 0) => max(low, min(1, v))

function rise(t, start, end) {
  const x = clamp((t - start) / (end - start))
  return x * x * (3 - 2 * x)
}

// Scene time starts with the knock. The door opens at 0.43 s and Martín
// reaches the mirror at 2.08 s. Do not integrate the reaction into the
// tracking pose: it must also play identically when the scene is revisited.
export function listenToAssistant(p, elapsed, walk, dialogue, aside) {
  // Martín's footsteps belong to the room clock. Wait for his voice before
  // reacting to the stakes and nodding. Later replies must not restart it.
  const t = elapsed
  const beat = (a, b, c, d) => rise(t, a, b) * (1 - rise(t, c, d))
  const progress = dialogue?.greeting ? clamp(dialogue.time / dialogue.duration) : 0
  const cue = dialogue?.greeting
    ? 2.05 + 6.55 * progress + max(0, dialogue.time - dialogue.duration)
    : dialogue
      ? 9
      : t
  const react = (a, b, c, d) => rise(cue, a, b) * (1 - rise(cue, c, d))
  // Martín almost says the forbidden word. Catch his eye on "subimos",
  // hold the look, then relent as soon as he takes it back.
  const age = aside?.age ?? 0
  const gesture = (kind) => (aside?.gesture === kind ? rise(age, 0, 0.23) * (1 - rise(age, 0.96, 1.79)) : 0)
  const memory = gesture('remember')
  const glare = dialogue?.jinx ? react(3.03, 3.27, 3.77, 4.56) : gesture('protest')
  const warning = dialogue?.jinx
    ? react(3.27, 3.42, 3.48, 3.7) - react(3.49, 3.71, 3.74, 4.13)
    : sin(age * 12) * glare
  const forgive = dialogue?.jinx ? react(4.39, 4.91, 5.29, 6.19) : gesture('tease') + 0.38 * memory
  const glance = rise(t, 0.108, 0.203)
  const turn = rise(t, 0.275, 0.93)
  const startle = beat(0.14, 0.31, 0.42, 0.95)
  const notice = beat(1.95, 2.21, 2.37, 2.98)
  const listen = react(2.23, 2.87, 3.38, 4.13)
  const worry = react(3.69, 4.31, 5.23, 6.48)
  const brace = react(4.57, 5.04, 5.71, 6.27)
  const acknowledge = react(6.72, 7.47, 7.94, 8.93)
  const nod = react(7.32, 7.61, 7.66, 8.05) - 0.18 * react(7.97, 8.09, 8.12, 8.42)

  // The eyes find the door first, then pick up the face on the way in.
  // The head rig already adds 0.28 radians of yaw and the fixation solver
  // adds 0.41 radians of aim with the walk. Ease off the initial glance
  // as those rotations take over. The small shifts scan eyes and mouth.
  const glanceDown = react(2.89, 2.97, 3.24, 3.33) + react(5.53, 5.62, 5.94, 6.05)
  const refocus = beat(0.195, 0.228, 0.253, 0.321) - react(4.06, 4.126, 4.68, 4.77)
  const drift = walk * (sin(3.21 * t) + 0.61 * sin(1.74 * t + 0.71 * sin(1.93 * t)))
  const blink = (delay) =>
    beat(1.59 + delay, 1.654 + delay, 1.69 + delay, 1.818 + delay) +
    beat(5.47 + delay, 5.545 + delay, 5.609 + delay, 5.77 + delay)
  return {
    ...p,
    blinkLeft: max(p.blinkLeft, blink(0)),
    blinkRight: max(p.blinkRight, blink(0.009)),
    gazeX: clamp(
      p.gazeX + 0.79 * glance - 0.43 * walk + 0.066 * refocus + 0.025 * drift - 1.22 * memory,
      -1,
    ),
    gazeY: clamp(
      p.gazeY +
        0.24 * glance -
        0.097 * walk +
        0.31 * glanceDown * (1 - glare) -
        0.08 * nod +
        0.019 * drift -
        0.17 * glare +
        0.81 * memory,
      -1,
    ),
    yaw:
      p.yaw +
      0.315 * turn -
      0.157 * walk +
      0.036 * listen -
      0.023 * worry +
      0.006 * drift +
      0.106 * warning -
      0.31 * memory,
    pitch:
      p.pitch -
      0.036 * startle +
      0.031 * walk +
      0.045 * worry +
      0.132 * nod +
      0.102 * glare +
      0.17 * memory,
    roll: p.roll - 0.035 * turn + 0.061 * listen + 0.029 * acknowledge,
    browLeft: clamp(
      p.browLeft +
        0.37 * startle +
        0.29 * notice -
        0.34 * worry +
        0.12 * acknowledge -
        0.66 * glare +
        0.62 * forgive,
      -1,
    ),
    browRight: clamp(p.browRight + 0.26 * startle + 0.12 * notice - 0.17 * worry - 0.41 * glare, -1),
    browInner: clamp(p.browInner + 0.13 * startle + 0.29 * worry),
    wide: clamp(p.wide + 0.23 * startle + 0.088 * notice),
    squintLeft: clamp(p.squintLeft + 0.13 * listen + 0.16 * brace + 0.13 * acknowledge),
    squintRight: clamp(p.squintRight + 0.22 * listen + 0.23 * brace + 0.18 * acknowledge),
    // Mouth stays closed. The lips tighten, then one corner releases first.
    press: clamp(p.press + 0.32 * brace + 0.105 * acknowledge + 0.52 * glare),
    frownLeft: clamp(p.frownLeft + 0.13 * worry),
    smileRight: clamp(p.smileRight + 0.14 * acknowledge + 0.42 * forgive),
    smileLeft: clamp(p.smileLeft + 0.048 * acknowledge),
  }
}
