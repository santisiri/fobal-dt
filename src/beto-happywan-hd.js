import { DataTexture, LinearFilter, RedFormat } from 'three'

export const happyDetailShader = `
uniform sampler2D happyResidual, nextResidual;
uniform vec2 hasDetail;
vec3 happyDetail(vec3 color, vec2 at, sampler2D residual, float ready) {
  if (ready < .5) return color;
  float y = texture2D(residual, at).r - 128. / 255.;
  return clamp(color + y, 0., 1.);
}
`

const width = 1248,
  height = 1664
// Index 0 skips a tile. Indices 1–15 select a ± amplitude per 8×8 tile.
// The remaining indices store two amplitudes, each with its own sign bit.
export const happyAmplitudes = [0, 3, 5, 7, 9, 11, 13, 15, 18, 21, 25, 29, 35, 42, 52, 68]

function createLookup() {
  // Pack four samples per word in native byte order. One byte chooses a
  // group of four pixels, or eight pixels for the single-amplitude case.
  const samples = new Uint8Array(256 * 256 * 4)
  for (let code = 1; code < 256; code++) {
    for (let group = 0; group < 256; group++) {
      let bits = group
      for (let i = 0; i < 4; i++) {
        const amplitude = code >= 16 && bits & 2 ? happyAmplitudes[code >> 4] : code & 15
        samples[(code * 256 + group) * 4 + i] = 128 + (bits & 1 ? -amplitude : amplitude)
        bits >>= code >= 16 ? 2 : 1
      }
    }
  }
  return new Uint32Array(samples.buffer)
}
let lookup

// No image decode, video seek, heap allocation or async callback in the
// render loop. Only the requested pose expands into a reusable R8 plane.
export function decodeHappyDetail(bytes, words) {
  const table = (lookup ??= createLookup())
  const stride = width / 4
  words.fill(0x80808080)
  let index = 0
  for (let row = 0; row < words.length; row += stride * 8) {
    for (let x = row; x < row + stride; x += 2) {
      const code = bytes[index++]
      if (!code) continue
      const base = code << 8
      if (code < 16) {
        for (let p = x; p < x + stride * 8; p += stride) {
          const bits = bytes[index++]
          words[p] = table[base + (bits & 15)]
          words[p + 1] = table[base + (bits >> 4)]
        }
      } else {
        for (let p = x; p < x + stride * 8; p += stride) {
          words[p] = table[base + bytes[index++]]
          words[p + 1] = table[base + bytes[index++]]
        }
      }
    }
  }
  return index === bytes.length
}

async function loadPackets(meta) {
  const dir = import.meta.env.BASE_URL + 'art/beto-happywan/hd/'
  const index = await fetch(dir + 'registro.json').then((r) => r.json())
  if (
    index.version !== 1 ||
    index.source !== meta.source ||
    index.mask !== meta.mask ||
    index.width !== width ||
    index.height !== height ||
    index.sheets.join() !== meta.sheets.join() ||
    index.frames.join() !== meta.frames.join()
  )
    throw Error('El detalle y el giro de Beto corresponden a tomas distintas')

  const packets = new Map()
  // Keep individual downloads small and verify them before activation.
  for (const [i, { offsets, sha256 }] of index.parts.entries()) {
    const res = await fetch(dir + 'detalle-' + i + '.bin?v=' + sha256.slice(0, 12))
    if (!res.ok) throw Error('Falta una parte del detalle de HappyWan')
    const bytes = new Uint8Array(await res.arrayBuffer())
    if (bytes.length !== offsets.at(-1) || offsets[0] !== 0) throw Error('Detalle de HappyWan incompleto')
    if (globalThis.crypto?.subtle) {
      const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
      if (Array.from(hash, (b) => b.toString(16).padStart(2, '0')).join('') !== sha256)
        throw Error('Detalle de HappyWan dañado')
    }
    for (let j = 1; j < offsets.length; j++) {
      if (offsets[j] <= offsets[j - 1]) throw Error('Registro de detalle inválido')
      packets.set(meta.frames[packets.size], bytes.subarray(offsets[j - 1], offsets[j]))
    }
  }
  if (packets.size !== meta.frames.length) throw Error('Faltan poses de HappyWan')
  return packets
}

export function createHappyDetail(meta, canvas) {
  let packets
  const data = canvas.dataset
  data.happyDetail = 'loading'
  const ready = loadPackets(meta)
    .then((result) => {
      lookup ??= createLookup()
      packets = result
      data.happyDetail = 'ready'
      return true
    })
    .catch(() => {
      // A missing detail pack must never prevent a visit to the mirror.
      data.happyDetail = 'error'
      return false
    })
  // Both samplers share the compressed HD pack. Keep a frame resident
  // when it changes from secondary to primary on a slow turn.
  function slot() {
    const pixels = new Uint8Array(width * height)
    const words = new Uint32Array(pixels.buffer)
    const texture = new DataTexture(pixels, width, height, RedFormat)
    texture.minFilter = texture.magFilter = LinearFilter
    let last = -1
    function update(frame) {
      const bytes = packets?.get(frame)
      if (!bytes) return false
      if (frame !== last) {
        last = -1
        if (!decodeHappyDetail(bytes, words)) return false
        texture.needsUpdate = true
        last = frame
      }
      return true
    }
    return { texture, update }
  }
  return { ready, slot }
}
