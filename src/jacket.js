import * as THREE from 'three'
import { createChain } from './coach-chain.js'

const { sin, cos, abs, max, PI } = Math
const { lerp, clamp, smoothstep } = THREE.MathUtils
const size = 1254
const ridge = (distance, width) => Math.exp(-((distance / width) ** 2))

// Upper binding of the open zip collar, traced in the DT's wardrobe texture.
const edge = [
  [407, 668],
  [420, 690],
  [444, 718],
  [466, 730],
  [500, 753],
  [560, 763],
  [615, 775],
  [624, 782],
  [639, 810],
  [654, 809],
  [666, 794],
  [689, 785],
  [725, 783],
  [749, 775],
  [782, 750],
  [824, 714],
  [848, 684],
  [859, 667],
]

function binding(x) {
  for (let i = 1; i < edge.length; i++) {
    const [right, y] = edge[i]
    if (x <= right) {
      const [left, start] = edge[i - 1]
      return lerp(start, y, (x - left) / (right - left))
    }
  }
  return edge.at(-1)[1]
}

// Cross sections in the same units as the head. The shoulder seam climbs
// towards the sleeves. The chest is broader and flatter than the waist.
// [left, right, side height, zip height, front depth, back depth]
const body = [
  [382, 886, 765, 917, 214, 197],
  [376, 893, 771, 925, 214, 201],
  [332, 926, 790, 939, 224, 210],
  [267, 983, 818, 961, 239, 224],
  [190, 1058, 851, 984, 254, 237],
  [119, 1125, 882, 1012, 267, 249],
  [78, 1169, 904, 1046, 278, 259],
  [43, 1205, 930, 1090, 287, 264],
  [19, 1225, 959, 1140, 295, 267],
  [-12, 1258, 1016, 1190, 299, 269],
  [-32, 1278, 1089, 1240, 298, 271],
  [-46, 1293, 1180, 1315, 290, 270],
  [-55, 1302, 1400, 1480, 270, 266],
  [-48, 1295, 2470, 2550, 270, 266],
  // Extend below the glass as the phone pulls back for both elbows.
  [-48, 1295, 3190, 3270, 270, 266],
]

function shell([left, right, side, zip, front, back], s, c) {
  const mid = (left + right) / 2
  const x = mid + ((right - left) / 2) * s + (644 - mid) * max(0, c) ** 2
  const y = side + (c > 0 ? (zip - side) * c : 23 * c)
  const fullness = smoothstep(y, 920, 1100)
  const sleeve = Math.min(abs(x - 151), abs(x - 1096))
  const fold = fullness * (31 * ridge(sleeve - 91, 66) - 32 * ridge(sleeve, 30))
  const z = c * ((c > 0 ? front : back) * (1 + fullness * 0.4 * s * s) + fold)
  return [x, y, z]
}

// A continuous lining turns over the thick rim and down to the shoulder.
// Coordinates run from the inside at the base of the neck to the hem.
export function createJacket(photo, ascenso = false, raisedCollar = false) {
  const positions = [],
    uvs = [],
    colors = [],
    indices = []
  const jacket = new THREE.Group()
  jacket.name = 'Campera · Atlético Sur'

  // UV seams on the sides let the lining and back use unmarked navy fabric.
  for (const front of [true, false]) {
    const segments = front ? 144 : 40
    let rows = 0
    for (let i = 0; i <= segments; i++) {
      const u = (2 * i) / segments - 1
      // Closer spacing across the raised placket and metal slider.
      const theta = (PI / 2) * (front ? u * (0.38 + abs(u) * 0.62) : 2 + u)
      const s = sin(theta),
        c = i === 0 || i === segments ? 0 : cos(theta)
      const topX = 633 + 226 * s + 11 * max(0, c) ** 2
      const topY = front ? binding(topX) : 667.5 - 0.5 * s + 58 * c
      const [seamX, seamY, seamZ] = shell(body[0], s, c)
      const column = positions.length / 3
      let strip = column

      function point(x, y, z, shade, lining = false) {
        if (front) {
          // Quilted zip tape and the pull sit proud of the fabric.
          const zip = ridge(x - 644, 17)
          z += zip * (5 + 9 * ridge(y - 856, 36))
        }
        if (front && !lining) {
          const inset = 9 * (1 - smoothstep(c, 0, 0.35))
          const tx = clamp(x - inset * s, 5, size - 5)
          const margin = 5 * (1 - smoothstep(y - topY, 4, 24))
          const ty = clamp(max(y + margin, binding(tx) + 4), 0, size - 5)
          uvs.push(tx / size, 1 - ty / size)
        } else {
          uvs.push((320 + s * 69) / size, 1 - (1020 + (y - 610) * 0.24) / size)
        }
        const index = positions.length / 3
        if (i && index > strip) {
          const previous = index - rows
          indices.push(previous - 1, previous, index, previous - 1, index, index - 1)
        }
        // The photographic neck needs the sides of the collar to overlap
        // its base. Lift the binding and lining together, keeping the UVs,
        // zip and shoulder seam at their registered locations.
        const stand = raisedCollar
          ? 33 * smoothstep(abs(x - 633), 133, 198) * (1 - smoothstep(y - topY, 3, 94))
          : 0
        positions.push(x - size / 2, size / 2 - y + stand, z)
        colors.push(shade, shade, shade)
      }

      point(633 + 160 * s, seamY + 18, 132 * c, 0.22, true)
      point(633 + 198 * s, topY + 48, 173 * c, 0.33, true)
      point(topX - 18 * s, topY + 9, 177 * c, 0.48, true)
      point(topX - 11 * s, topY, 182 * c, 0.67, true)
      point(topX - 6 * s, topY - 1.5, 188 * c, 0.82, true)
      // Shared position, separate UV islands for the lining and the shell.
      strip = positions.length / 3
      point(topX - 6 * s, topY - 1.5, 188 * c, 0.82)
      point(topX, topY + 4, 193 * c, 0.96)
      for (const t of [0.12, 0.22, 0.34, 0.5, 0.64, 0.8, 0.88, 0.94, 0.98]) {
        const pleat = 5 * sin(19 * t + 9 * s) * sin(PI * t)
        const piping = 4 * ridge(t - 0.94, 0.04)
        point(
          lerp(topX, seamX, t) + s * (pleat + piping),
          lerp(topY, seamY, t),
          lerp(193 * c, seamZ, t) + c * (pleat + piping),
          0.86 + 0.14 * sin(PI * t),
        )
      }
      for (const section of body) {
        const [x, y, z] = shell(section, s, c)
        point(x, y, z, 1 - 0.25 * ridge(y - seamY, 9))
      }
      rows = positions.length / 3 - column
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  if (ascenso) {
    // The deltoid lifts the near sleeve and bunches the fabric against the
    // shoulder seam. Keep the zip, the chain and both collar tips fixed.
    geometry.morphAttributes.position = [1, -1].map((side) => {
      const lift = geometry.attributes.position.clone()
      for (let i = 0; i < lift.count; i++) {
        const x = lift.getX(i),
          y = lift.getY(i),
          z = lift.getZ(i)
        const pull = smoothstep(side * x, 232, 557) * smoothstep(y, -806, -403)
        // Fold the resting sleeve back into the side panel as the
        // articulated arm takes over its silhouette below the deltoid.
        const sidePanel = Math.max(0, side * x - 411) * smoothstep(-y, 255, 572)
        const fold = ridge(side * x + 0.29 * y - 311, 25) - ridge(side * x + 0.29 * y - 353, 31)
        lift.setXYZ(
          i,
          x - side * (15 * pull + 0.73 * sidePanel),
          y + 38 * pull,
          z + (24 + 14 * fold) * pull,
        )
      }
      lift.name = side === 1 ? 'hombroDerecho' : 'hombroIzquierdo'
      return lift
    })
  }
  const fabric = new THREE.MeshLambertMaterial({ map: photo, vertexColors: true })
  if (ascenso) {
    // When the arms spread, the mirror reveals fabric below the wardrobe
    // photo. Continue the navy side panels, leaving the zip tape intact.
    fabric.onBeforeCompile = (shader) => {
      shader.vertexShader =
        'varying float underarm; varying vec2 clothPoint;\n' +
        shader.vertexShader.replace(
          '#include <project_vertex>',
          `
      underarm=smoothstep(8.,64.,abs(transformed.x-position.x))*smoothstep(454.,514.,abs(position.x));
      clothPoint=position.xy;
      #include <project_vertex>
    `,
        )
      shader.fragmentShader =
        'varying float underarm; varying vec2 clothPoint;\n' +
        shader.fragmentShader.replace(
          '#include <map_fragment>',
          `
      #include <map_fragment>
      float hem=smoothstep(568.,658.,-clothPoint.y)*smoothstep(14.,42.,abs(clothPoint.x-17.));
      float fold=clothPoint.y+.14*clothPoint.x+27.*sin(.012*clothPoint.x);
      vec2 panel=vec2(.285+.078*sin(.006*clothPoint.x+.001*fold),.12+.084*sin(.006*fold));
      float shade=.84+.09*sin(fold*.034)+.045*sin(fold*.081);
      diffuseColor.rgb=mix(diffuseColor.rgb,texture2D(map,panel).rgb*shade,max(hem,underarm));
    `,
        )
    }
  }
  const mesh = new THREE.Mesh(geometry, fabric)
  mesh.name = 'Cuello, hombros y escudo CAS'
  mesh.receiveShadow = true
  jacket.add(mesh)
  if (ascenso) jacket.add(createChain(mesh))
  return jacket
}
