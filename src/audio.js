function roomImpulse(ctx) {
  const impulse = ctx.createBuffer(2, Math.ceil(ctx.sampleRate * 0.83), ctx.sampleRate)
  for (let c = 0; c < 2; c++) {
    const samples = impulse.getChannelData(c)
    let low = 0
    for (let i = 0; i < samples.length; i++) {
      const t = i / ctx.sampleRate
      low = low * 0.72 + (Math.random() - 0.5) * 0.28
      if (t > 0.021) samples[i] = low * Math.exp(-8.2 * t)
    }
    for (const t of [0.013, 0.027, 0.038, 0.057]) {
      samples[Math.floor((t + c * 0.003) * ctx.sampleRate)] += Math.exp(-16 * t)
    }
  }
  return impulse
}

function heartbeat(ctx) {
  const pulse = ctx.createBuffer(1, Math.round(0.83 * ctx.sampleRate), ctx.sampleRate)
  const samples = pulse.getChannelData(0)
  for (const [delay, frequency, level] of [
    [0, 59, 1],
    [0.18, 74, 0.53],
  ]) {
    for (let j = 0; j < 0.38 * ctx.sampleRate; j++) {
      const t = j / ctx.sampleRate
      const envelope = Math.min(1, t / 0.022) * Math.exp(-19 * t) * level
      samples[Math.round(delay * ctx.sampleRate) + j] =
        envelope * (Math.sin(2 * Math.PI * t * (frequency - 35 * t)) + 0.2 * Math.sin(670 * t))
    }
  }
  return pulse
}

export function createAudio() {
  let ctx, master, pulse, room, noise
  let enabled = true

  function gain(destination, value) {
    const node = ctx.createGain()
    node.gain.value = value
    node.connect(destination)
    return node
  }

  function play(buffer, destination, loop = false) {
    const node = ctx.createBufferSource()
    node.buffer = buffer
    node.loop = loop
    node.connect(destination)
    node.start()
    return node
  }

  // Called from a user gesture. Repeated calls also resume a suspended tab.
  function unlock() {
    if (!enabled || !window.AudioContext) return
    if (!ctx) {
      try {
        ctx = new AudioContext()
      } catch {
        return
      }
      master = gain(ctx.destination, 1)

      pulse = gain(master, 0.09)
      play(heartbeat(ctx), pulse, true)
      room = ctx.createConvolver()
      room.buffer = roomImpulse(ctx)
      room.connect(gain(master, 0.31))
      noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate)
      const samples = noise.getChannelData(0)
      for (let i = 0; i < samples.length; i++) samples[i] = 2 * Math.random() - 1
    }
    if (ctx.state !== 'running') return ctx.resume().catch(() => {})
  }
  function cue(name, beat) {
    if (!ctx || !enabled) return
    const now = ctx.currentTime
    const pan = ctx.createStereoPanner()
    pan.connect(master)
    pan.connect(room)

    // A pitched transient or a band of noise followed by a short decay.
    function hit(delay, hz, endHz, amplitude, duration, noisy = false, attack = 0.003) {
      const at = now + delay
      const env = gain(pan, 0)
      const source = noisy ? ctx.createBufferSource() : ctx.createOscillator()
      const tone = noisy ? ctx.createBiquadFilter() : source
      if (noisy) {
        source.buffer = noise
        tone.type = 'bandpass'
        tone.Q.value = 0.85
        source.connect(tone)
      }
      tone.connect(env)
      tone.frequency.setValueAtTime(hz, at)
      tone.frequency.exponentialRampToValueAtTime(endHz, at + duration)
      env.gain.setValueAtTime(0, at)
      env.gain.linearRampToValueAtTime(amplitude, at + attack)
      env.gain.exponentialRampToValueAtTime(0.0001, at + duration)
      source.start(at)
      source.stop(at + duration)
    }

    if (name === 'medal') {
      const firm = beat === 2
      hit(0, 490, 190, firm ? 0.094 : 0.076, 0.092, true)
      hit(0, 2082, 2078, firm ? 0.041 : 0.033, firm ? 0.21 : 0.25)
      hit(0.009, 3313, 3310, 0.017, 0.16)
    } else if (name === 'select') {
      hit(0, 720, 400, 0.045, 0.08)
      hit(0, 3300, 920, 0.086, 0.044, true)
    }
  }
  function setEnabled(value) {
    enabled = !!value
    if (ctx) master.gain.setTargetAtTime(enabled ? 1 : 0, ctx.currentTime, 0.022)
  }
  return { unlock, cue, setEnabled }
}
