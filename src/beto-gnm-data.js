// GNM Head v4, OpenXR variant, Google. Apache 2.0, see public/gnm-LICENSE.txt.
// scripts/beto-gnm.py packs the template, regions, pivots and expression basis.
export function readBetoGnm(buffer) {
  let offset = 0
  function read(Type, count) {
    const data = new Type(buffer, offset, count)
    offset += data.byteLength
    return data
  }
  const [magic, version, gnm, n, t, c] = read(Uint32Array, 6)
  if (magic !== 0x4d4e4742 || version !== 1 || gnm !== 4 || n !== 17821 || t !== 35324 || c !== 68)
    throw Error('Formato de cabeza GNM desconocido.')
  const joints = read(Float32Array, 12)
  const template = read(Float32Array, n * 3)
  const triangles = read(Uint16Array, t * 3)
  const masks = read(Uint16Array, n)
  const shapes = new Map()
  const decoder = new TextDecoder()
  for (let j = 0; j < c; j++) {
    const name = decoder.decode(read(Uint8Array, 24)).split('\0')[0]
    const count = new DataView(buffer, offset, 4).getUint32(0, true)
    offset += 4
    const records = read(Int16Array, count * 4)
    for (let k = 0; k < records.length; k += 4)
      if (records[k] < 0 || records[k] >= n) throw Error('Vértice de expresión GNM inválido.')
    shapes.set(name, records)
  }
  if (offset !== buffer.byteLength || shapes.size !== c || triangles.some((v) => v >= n))
    throw Error('Datos de Beto incompletos.')
  return { joints, template, triangles, masks, shapes }
}
