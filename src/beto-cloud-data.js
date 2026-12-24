// Positions are in pixels of the canonical take. Each ellipsoid carries
// four sparse OpenXR correspondences, normal, extent and optical depth.
export const stride = 12
export const header = 80
export const format = 0x31434742
export const vertices = 17821

export function decodeCloud(bytes, source) {
  if (!(bytes instanceof Uint8Array) || bytes.length < header || bytes.byteOffset % 4) return null
  const [magic, count, outer, rig] = new Uint32Array(bytes.buffer, bytes.byteOffset, 4)
  if (
    magic !== format ||
    rig !== vertices ||
    !outer ||
    outer >= count ||
    bytes.byteLength !== header + (stride * 2 + 9) * count
  )
    return null
  const hash = (offset) =>
    Array.from(bytes.subarray(offset, offset + 32), (v) => v.toString(16).padStart(2, '0')).join('')
  if (hash(16) !== source) return null
  const packed = new Int16Array(bytes.buffer, bytes.byteOffset + header, count * stride)
  for (let i = 0; i < packed.length; i += stride) {
    if (packed[i + 3] <= 0 || packed[i + 3] > 2048) return null
    for (let j = i + 6; j < i + 10; j++) if (packed[j] < 0 || packed[j] >= vertices) return null
  }
  if (hash(48) !== '8557a06efad9f2d7685134600e64f01bd79991ff782b165735daa6cc921ea619') return null
  return { packed, count, outer, rigHash: hash(48), colors: bytes.subarray(header + count * stride * 2) }
}
