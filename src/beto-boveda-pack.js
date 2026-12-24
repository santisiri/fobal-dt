// The two surfaces share one address space. An anchor references either
// a triangle of the twice-subdivided arch or one of the inner lining.
import { DataUtils } from 'three'

export function oralHash(data, hash = 2166136261) {
  for (let i = 0; i < data.length; ++i) hash = Math.imul(hash ^ data[i], 16777619)
  return hash >>> 0
}

export function oralTopology(arch, vault) {
  // Include rest sites as well as winding. Reordering the teeth or moving
  // folds in the lining invalidates the photograph-to-surface registration.
  let hash
  for (const geo of [arch, vault]) {
    hash = oralHash(geo.index.array, hash)
    const rest = (geo.attributes.gnmRest ?? geo.attributes.position).array
    hash = oralHash(new Uint32Array(rest.buffer, rest.byteOffset, rest.length), hash)
  }
  return hash
}

export const oralSignature = 0x31475642 // BVG1
export const oralStride = 20
export const integralSignature = 0x31474e49 // ING1

export function decodeVault(input, arch, vault) {
  return unpack(input, arch, vault, false)
}

export function decodeIntegral(input, arch, vault) {
  return unpack(input, arch, vault, true)
}

function unpack(input, arch, vault, integral) {
  if (!(input instanceof ArrayBuffer) || input.byteLength < 32) return null
  const [magic, count, base, faces, tail, topology, stride, sum] = new Uint32Array(input, 0, 8)
  if (
    magic !== (integral ? integralSignature : oralSignature) ||
    !count ||
    count > 650000 ||
    stride !== (integral ? 24 : oralStride) ||
    input.byteLength !== 32 + count * stride ||
    base !== arch.attributes.position.count ||
    base + vault.attributes.position.count > 65536 ||
    faces * 3 !== arch.index.count ||
    tail * 3 !== vault.index.count ||
    topology !== oralTopology(arch, vault) ||
    sum !== oralHash(new Uint8Array(input, 32))
  )
    return null
  const anchors = new Uint16Array(3 * count)
  const bary = new Uint8Array(2 * count)
  const axes = new Float32Array(4 * count)
  const pigment = new Uint8Array(4 * count)
  const response = new Uint8Array(4 * count)
  const orbit = integral ? new Uint8Array(2 * count) : null
  const bytes = new Uint8Array(input, 32)
  const half = new Uint16Array(input, 32)
  const words = new Uint32Array(input, 32)
  const coverage = Array(integral ? 6 : 3).fill(0)
  for (let i = 0; i < count; i++) {
    const offset = i * stride,
      tri = words[offset / 4]
    const shell = tri >= faces
    const u = bytes[offset + 4],
      v = bytes[offset + 5],
      kind = bytes[offset + 6]
    if (
      tri >= faces + tail ||
      u + v > 255 ||
      kind >= coverage.length ||
      (kind === 2) !== shell ||
      !bytes[offset + 7]
    )
      return null
    const indices = shell ? vault.index.array : arch.index.array
    const ix = 3 * (shell ? tri - faces : tri)
    for (let j = 0; j < 3; ++j) {
      const id = indices[ix + j]
      if (!shell && Boolean(arch.attributes.oralKind.getX(id)) !== (kind === 3)) return null
      anchors[i * 3 + j] = id + (shell ? base : 0)
    }
    coverage[kind]++
    bary[i * 2] = u
    bary[i * 2 + 1] = v
    const k = i * 4
    for (let j = 0; j < 4; ++j) {
      axes[k + j] = DataUtils.fromHalfFloat(half[offset / 2 + 4 + j])
      pigment[k + j] = bytes[offset + 16 + j]
    }
    const det = axes[k] * axes[k + 3] - axes[k + 2] * axes[k + 1]
    if (!(det > 0 && Number.isFinite(det))) return null
    response[k] = kind === 0 || kind === 4 ? 255 : 0
    response[k + 1] = pigment[k + 3]
    // Projected intensity slope along the short axis. The pack uses
    // the same measured gradient for the ellipse weight and orientation.
    if (integral) {
      if (
        bytes[offset + 23] ||
        Math.abs(bytes[offset + 20] - 128) > 104 ||
        Math.abs(bytes[offset + 21] - 128) > 104
      )
        return null
      orbit[2 * i] = bytes[offset + 20]
      orbit[2 * i + 1] = bytes[offset + 21]
      response[k + 2] = bytes[offset + 22]
      response[k + 3] = kind
    } else response[k + 2] = Math.max(0, Math.min(255, Math.round(((bytes[offset + 7] - 209) * 255) / 36)))
    pigment[k + 3] = bytes[offset + 7]
  }
  if (coverage.includes(0)) return null
  return { count, anchors, bary, axes, pigment, response, coverage, orbit }
}
