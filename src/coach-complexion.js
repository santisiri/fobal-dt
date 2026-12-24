import { DataTexture, LinearFilter, LinearMipmapLinearFilter } from 'three'

// A second UV set wraps around the temples and jaw, independent of the
// frontal photograph. For the face u = 220 * azimuth in head units.
const width = 1024,
  height = 640,
  scale = width / 800

// Bake all four fields together at load time. Their neutral value is 128.
// Trilinear filtering then averages the actual coverage of pores and freckles
// when the actor steps back or turns a cheek away from the mirror.
export function createComplexionMap() {
  const data = new Uint8ClampedArray(width * height * 4).fill(128)
  let seed = 0x74ed116
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  const signed = () => random() * 2 - 1

  // Soft oval with a compact footprint. The final four parameters control
  // melanin, local warmth, roughness and signed displacement, respectively.
  function dab(u, v, w, h, pigment, warmth, dry, relief) {
    const x = u * scale + width / 2 - 0.5
    const y = (v + 48) * scale - 0.5
    const rx = w * scale,
      ry = h * scale
    const right = Math.min(width - 1, Math.floor(x + rx))
    const left = Math.max(0, Math.ceil(x - rx))
    const top = Math.min(height - 1, Math.floor(y + ry))
    for (let j = Math.max(0, Math.ceil(y - ry)); j <= top; j++) {
      const row = 1 - ((j - y) / ry) ** 2
      for (let i = left; i <= right; i++) {
        const d = row - ((i - x) / rx) ** 2
        if (d <= 0) continue
        const weight = d * d
        const k = 4 * (j * width + i)
        data[k] += weight * pigment
        data[k + 1] += weight * warmth
        data[k + 2] += weight * dry
        data[k + 3] += weight * relief
      }
    }
  }
  // Overlapping colour pools, progressively finer towards the outer skin.
  // The broad fields also carry variation into the sides of the face.
  for (const [count, size, colour, depth] of [
    [320, 44, 25, 5],
    [2400, 13, 20, 10],
    [11500, 4.5, 12, 17],
  ]) {
    for (let i = 0; i < count; i++) {
      const r = size * (0.55 + 0.62 * random())
      dab(
        365 * signed(),
        197 + 247 * signed(),
        r,
        r * (0.64 + 0.66 * random()),
        colour * signed(),
        colour * 1.3 * signed(),
        colour * 1.6 * signed(),
        depth * signed(),
      )
    }
  }

  // A shallow rim catches side light around a darker, recessed centre.
  for (let i = 0; i < 24500; i++) {
    const u = 342 * signed(),
      v = 180 + 243 * signed()
    const r = 0.88 + 0.76 * random()
    const pit = 38 + 60 * random()
    dab(u, v, 1.7 * r, 1.9 * r, -3, 2, 7, 0.2 * pit)
    dab(u, v, r, 1.17 * r, 15, 1, 22, -pit)
  }

  // Sun-exposed groups along the cheekbones, temples and forehead. A few
  // diffuse marks remain visible from afar, leaving most of the skin clear.
  for (const [u, v, w, h, count] of [
    [-125, 184, 75, 32, 36],
    [100, 169, 49, 31, 19],
    [151, 201, 43, 21, 16],
    [-194, 260, 53, 89, 31],
    [192, 277, 45, 65, 17],
    [-78, 359, 76, 42, 26],
    [98, 344, 38, 29, 9],
    [227, 93, 32, 47, 8],
    [-229, 117, 44, 63, 11],
  ]) {
    for (let i = 0; i < count; i++) {
      const x = u + 0.5 * w * (signed() + signed())
      const y = v + 0.5 * h * (signed() + signed())
      const r = 1.15 + 3.1 * random() ** 2
      dab(x, y, r, r * (0.7 + 0.52 * random()), 34 + 58 * random(), 5, 9, 6 * signed())
      dab(x + 0.63 * r, y + 0.35 * r * signed(), 0.84 * r, 0.7 * r, 26, 0, 4, 0)
    }
  }

  // Uneven flush beside the nose, a small raised mark near the temple and
  // three shallow, healed depressions on the opposite cheek.
  dab(-38, 137, 30, 23, 0, 55, 0, 0)
  dab(47, 133, 26, 20, 0, 37, 0, 0)
  dab(-158, 227, 5, 4, 39, 21, 0, 15)
  dab(-158, 227, 2.8, 2.5, 105, 0, -22, 83)
  for (const [x, y, r] of [
    [127, 154, 3.1],
    [117, 149, 2.4],
    [123, 143, 1.8],
  ]) {
    dab(x, y, 2 * r, 2 * r, 3, 13, 8, 14)
    dab(x, y, r, 1.15 * r, 16, 9, 14, -109)
  }

  const map = new DataTexture(new Uint8Array(data.buffer), width, height)
  map.name = 'Piel del DT'
  map.generateMipmaps = true
  map.minFilter = LinearMipmapLinearFilter
  map.magFilter = LinearFilter
  map.needsUpdate = true
  return map
}

// In the skin material, before roughness and the shared height gradient.
export const complexion = /* glsl */ `
      float skinRoughness;
      {
        // Fit the back edge of the ears inside the map without a UV seam.
        float azimuth = angle - .32*max(0.,angle-1.26);
        vec2 uvSkin = vec2(.5 + side*azimuth*.275, (p.y+48.)*.002);
        vec4 marks = texture2D(complexionMap, uvSkin) - vec4(128./255.);
        float exposed = max(ear,smoothstep(-43.,24.,p.z))*smoothstep(-45.,42.,p.y)*
          (1.-smoothstep(394.,445.,p.y))*(1.-.43*ear)*(1.-.64*stubble)*
          (1.-max(lip,max(.86*orbit,lid)));
        // Suppress highlights baked into the forehead. Oil and pore relief
        // catch the dressing room lights as the head turns.
        float highBrow = smoothstep(312.,363.,p.y)*smoothstep(179.,229.,p.z)*
          (1.-smoothstep(404.,434.,p.y));
        diffuseColor.rgb -= highBrow * (.67*max(diffuseColor.rgb-soft,vec3(0.))
            + .24*max(diffuseColor.rgb-vec3(.34,.22,.14),vec3(0.)));
        float oil = (1.-smoothstep(32.,116.,abs(p.x)))*smoothstep(274.,344.,p.y);
        diffuseColor.rgb *= vec3(1.) + exposed * (marks.g * vec3(.23,-.19,-.24)
            - marks.r * vec3(.72,.91,1.02) + .12 * min(0.,marks.a));
        detail.x += exposed*marks.a*(.47 + .23*nose + .12*malar);
        skinRoughness = exposed*(.235*marks.b - .046*oil - .027*nose);
      }
`
