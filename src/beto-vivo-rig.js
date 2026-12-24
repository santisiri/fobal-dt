// The landmarks are in the native units of the front camera. A separate
// binding is made for every observed surface, including closed lids and the
// exposed mouth. Moving a lip therefore does not stretch closed lip pigment
// across the teeth. Only the Gaussians themselves are rendered.
import Delaunator from 'delaunator'
import { diagonalViews, lowProfiles, fitDiagonal } from './beto-vivo-diagonal.js'

export const W = 1248,
  H = 1664,
  step = 8
export const keys = [
  'reposo',
  'sonrisa',
  'izquierda',
  'derecha',
  'gesto',
  'cierre',
  'guino',
  'vocal',
  'abierta',
  'redonda',
  'labios',
  'mediaIzquierda',
  'mediaDerecha',
  'pasoIzquierdo',
  'pasoDerecho',
  'tresCuartosIzquierda',
  'tresCuartosDerecha',
  'risaIzquierda',
  'mediaSonrisa',
  'dental',
  'incipiente',
  'oval',
  'vocalMedia',
  'risaDerecha',
  'sonrisaTresCuartos',
  'sonrisaLateral',
  'breveIzquierda',
  'dentalIzquierda',
  'vocalIzquierda',
  'abiertaIzquierda',
  'redondaIzquierda',
  'breveDerecha',
  'dentalDerecha',
  'vocalDerecha',
  'abiertaDerecha',
  'redondaDerecha',
  'mediaLateral',
  'barbaDerecha',
  'mentonArriba',
  'sonrisaArriba',
  'gestoArriba',
  'dentalArriba',
  'vocalArriba',
  'abiertaArriba',
  'redondaArriba',
  'mentonAbajo',
  'sonrisaAbajo',
  'gestoAbajo',
  'dentalAbajo',
  'vocalAbajo',
  'abiertaAbajo',
  'redondaAbajo',
  'peloAbajo',
  'peloArriba',
  ...diagonalViews.flatMap((view) => view.keys),
  ...lowProfiles.flatMap((view) => view.keys),
  'risaAbierta',
]
const laugh = keys.indexOf('risaAbierta')
const diagonals = diagonalViews.map((view) => keys.indexOf(view.keys[0]))
const turns = lowProfiles.map((view) => keys.indexOf(view.keys[0]))
// The first 23 captures form the original motion basis. Side performances
// use only their registered offsets and colour. Each speech group is ordered
// by opening, with the rounded vowel at the end.
const rightSmile = keys.indexOf('risaDerecha')
const rightMiddle = keys.indexOf('sonrisaTresCuartos')
const leftSmile = keys.indexOf('sonrisaLateral')
const leftVowels = keys.indexOf('breveIzquierda')
const rightVowels = keys.indexOf('breveDerecha')
const rightPartial = keys.indexOf('mediaLateral')
const rightBeard = keys.indexOf('barbaDerecha')
const chinUp = keys.indexOf('mentonArriba')
const chinDown = keys.indexOf('mentonAbajo')
const crownDown = keys.indexOf('peloAbajo')
const crownUp = keys.indexOf('peloArriba')
const rad = Math.PI / 180
const clamp = (x, min = 0, max = 1) => Math.max(min, Math.min(max, x))
function smooth(a, b, v) {
  const t = clamp((v - a) / (b - a))
  return t * t * (3 - 2 * t)
}
const bell = (x, y) => Math.exp(-(x * x + y * y) * 0.5)
export const still = {
  yaw: 0,
  pitch: 0,
  roll: 0,
  smile: 0,
  blinkL: 0,
  blinkR: 0,
  jaw: 0,
  round: 0,
  browL: 0,
  browR: 0,
  x: 0,
  y: 0,
  approach: 0,
}

// Projected outline in the reference, left, right and two half turns.
// Values are the visible envelope of the hair, ear, jaw and jacket. A point
// on the far edge belongs to different parts of the skull as it turns.
const contour = [
  [40, 474, 774, 581, 835, 458, 776, 539, 807, 444, 765],
  [80, 402, 822, 414, 885, 344, 872, 438, 941, 359, 906],
  [120, 313, 960, 288, 926, 280, 999, 352, 979, 268, 972],
  [160, 248, 1039, 215, 1092, 244, 1028, 276, 1067, 241, 1023],
  [240, 178, 1092, 132, 1172, 162, 1138, 177, 1136, 165, 1101],
  [320, 125, 1121, 89, 1205, 110, 1171, 157, 1190, 118, 1137],
  [400, 90, 1150, 92, 1225, 76, 1200, 128, 1214, 76, 1153],
  [480, 77, 1171, 127, 1245, 43, 1172, 133, 1227, 61, 1148],
  [560, 86, 1154, 131, 1245, 43, 1176, 135, 1235, 67, 1151],
  [640, 92, 1160, 138, 1245, 53, 1157, 141, 1228, 76, 1133],
  [720, 104, 1144, 149, 1245, 55, 1143, 174, 1221, 78, 1123],
  [800, 148, 1115, 153, 1244, 67, 1151, 178, 1212, 98, 1104],
  [880, 170, 1092, 138, 1234, 84, 1163, 172, 1198, 120, 1093],
  [960, 184, 1087, 122, 1235, 96, 1167, 166, 1188, 140, 1095],
  [1040, 208, 1069, 132, 1211, 118, 1173, 168, 1163, 151, 1087],
  [1120, 222, 1069, 146, 1187, 136, 1161, 188, 1146, 165, 1071],
  [1200, 215, 1038, 194, 1155, 161, 1105, 236, 1100, 163, 1037],
  [1260, 207, 1113, 224, 1213, 161, 1103, 249, 1157, 180, 1088],
  [1320, 176, 1146, 228, 1243, 129, 1100, 211, 1189, 149, 1123],
  [1380, 114, 1224, 214, 1245, 70, 1173, 153, 1245, 90, 1199],
  [1440, 38, 1245, 126, 1245, 14, 1245, 66, 1245, 30, 1245],
]
// Additional silhouettes measured in the native HappyWan frames at
// both three-quarter stops and at the end of the smiling turn.
const edgeKnots = [
  [558, 828, 445, 768, 581, 845],
  [394, 906, 340, 840, 383, 895],
  [308, 943, 273, 981, 296, 938],
  [235, 1067, 227, 1026, 233, 1064],
  [160, 1157, 154, 1105, 136, 1172],
  [110, 1197, 105, 1155, 95, 1207],
  [122, 1220, 72, 1174, 104, 1226],
  [122, 1232, 50, 1159, 130, 1245],
  [128, 1243, 52, 1165, 143, 1245],
  [135, 1243, 60, 1149, 146, 1245],
  [166, 1231, 59, 1127, 160, 1245],
  [156, 1226, 72, 1127, 154, 1242],
  [138, 1215, 97, 1137, 132, 1233],
  [134, 1212, 108, 1141, 120, 1230],
  [142, 1185, 125, 1143, 136, 1206],
  [158, 1164, 144, 1129, 148, 1182],
  [198, 1118, 158, 1095, 182, 1145],
  [266, 1182, 170, 1073, 234, 1204],
  [234, 1210, 137, 1108, 228, 1234],
  [174, 1245, 80, 1183, 198, 1245],
  [85, 1245, 25, 1245, 105, 1245],
]
const surround = [
  [635, 18, 720, 19, 598, 13, 702, 20, 614, 12, 90],
  [264, 349, 161, 380, 530, 341, 182, 371, 359, 341, 309],
  [633, 330, 416, 323, 815, 351, 496, 336, 710, 330, 438],
  [944, 320, 701, 292, 1084, 325, 842, 332, 1018, 319, 324],
  [182, 760, 167, 764, 302, 745, 203, 765, 269, 730, 96],
  [1080, 750, 938, 742, 1133, 748, 1018, 740, 1084, 748, 97],
  [213, 1012, 139, 1025, 345, 1029, 183, 1023, 264, 1020, 116],
  [1052, 1009, 955, 1018, 1162, 1007, 1030, 1018, 1080, 1010, 117],
  [267, 1194, 204, 1184, 279, 1219, 253, 1194, 270, 1210, 127],
  [1020, 1192, 1078, 1182, 1113, 1180, 1051, 1184, 1022, 1187, 125],
  [392, 1271, 259, 1267, 678, 1292, 321, 1266, 546, 1283, 320],
  [896, 1266, 620, 1298, 1086, 1256, 733, 1286, 1009, 1252, 322],
  [640, 1372, 329, 1403, 1006, 1360, 478, 1396, 833, 1353, 388],
  [270, 1365, 240, 1359, 252, 1368, 284, 1364, 266, 1369, 98],
  [1044, 1366, 1103, 1332, 1045, 1359, 1081, 1368, 1010, 1357, 107],
  [269, 1488, 387, 1480, 251, 1479, 331, 1484, 260, 1483, 92],
  [997, 1487, 1094, 1462, 983, 1490, 1044, 1478, 1013, 1487, 96],
  [630, 1522, 512, 1540, 768, 1506, 571, 1530, 721, 1514, 200],
]
// Right-hand grins from the second take. The jawline, jacket and outer
// hair silhouette are measured independently of the facial landmarks.
const grinEdges = [
  [447, 794, 432, 763],
  // Keep the same locks on the right arc for both smiles. Matching
  // isolated flyaways here inverts the grid during a partial grin.
  [341, 892, 326, 840],
  [276, 1021, 258, 986],
  [245, 1052, 222, 1035],
  [162, 1166, 143, 1124],
  [117, 1215, 99, 1166],
  [84, 1209, 66, 1183],
  [52, 1203, 34, 1175],
  [54, 1199, 36, 1172],
  [62, 1193, 43, 1167],
  [63, 1162, 44, 1128],
  [75, 1171, 53, 1141],
  [94, 1184, 77, 1151],
  [104, 1190, 87, 1159],
  [125, 1179, 110, 1151],
  [140, 1163, 125, 1137],
  [168, 1121, 150, 1099],
  [168, 1113, 154, 1080],
  [131, 1108, 122, 1093],
  [74, 1178, 62, 1169],
  [11, 1245, 5, 1237],
]
// Projected limits for arriba28, abajo36 and the low-angle forelock
// in abajo120. Match locks, temples and ears, not isolated flyaways.
const verticalRim = [
  [485, 758, 504, 819, 467, 791],
  [417, 799, 407, 899, 392, 843],
  [337, 924, 329, 1021, 301, 987],
  [272, 998, 269, 1070, 237, 1068],
  [206, 1029, 191, 1117, 176, 1112],
  [166, 1085, 130, 1160, 114, 1154],
  [128, 1107, 102, 1194, 82, 1176],
  [102, 1132, 77, 1212, 75, 1191],
  [90, 1149, 74, 1193, 78, 1184],
  [94, 1139, 85, 1193, 76, 1188],
  [91, 1142, 79, 1193, 79, 1171],
  [111, 1140, 133, 1145, 143, 1125],
  [142, 1112, 170, 1115, 172, 1104],
  [162, 1104, 190, 1092, 182, 1089],
  [178, 1093, 202, 1084, 208, 1063],
  [196, 1086, 225, 1064, 215, 1051],
  [209, 1078, 242, 1058, 252, 1052],
  [206, 1088, 194, 1122, 190, 1115],
  [198, 1124, 157, 1153, 154, 1146],
  [119, 1220, 103, 1233, 99, 1226],
  [43, 1240, 19, 1241, 18, 1244],
]
const verticalGuides = [
  [620, 25, 652, 7, 640, 14],
  [269, 305, 270, 603, 271, 465],
  [623, 190, 649, 637, 642, 445],
  [925, 240, 948, 516, 946, 403],
  [184, 690, 184, 840, 184, 824],
  [1062, 693, 1081, 836, 1081, 805],
  [209, 966, 223, 1063, 222, 1053],
  [1048, 963, 1048, 1065, 1050, 1048],
  [267, 1110, 274, 1241, 264, 1230],
  [1015, 1109, 1018, 1236, 1022, 1220],
]
const guides = [
  468, 473, 10, 67, 109, 103, 297, 338, 332, 151, 9, 8, 168, 6, 197, 195, 5, 4, 1, 2, 94, 19, 164, 0, 17,
  18, 200, 199, 175, 152, 33, 246, 161, 160, 159, 158, 157, 173, 133, 155, 154, 153, 145, 144, 163, 7, 263,
  466, 388, 387, 386, 385, 384, 398, 362, 382, 381, 380, 374, 373, 390, 249, 107, 66, 105, 63, 70, 55, 65,
  52, 53, 46, 336, 296, 334, 293, 300, 285, 295, 282, 283, 276, 56, 28, 27, 223, 222, 221, 189, 193, 112,
  26, 22, 23, 24, 25, 110, 130, 35, 111, 286, 258, 257, 443, 442, 441, 413, 417, 341, 256, 252, 253, 254,
  255, 339, 359, 265, 340, 48, 49, 64, 98, 97, 240, 129, 102, 115, 220, 45, 51, 278, 279, 294, 327, 326,
  460, 358, 331, 344, 440, 275, 281, 61, 185, 40, 39, 37, 267, 269, 270, 409, 291, 146, 91, 181, 84, 314,
  405, 321, 375, 78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308, 95, 88, 178, 87, 14, 317, 402, 318, 324,
  57, 43, 106, 182, 83, 15, 313, 406, 335, 273, 287, 212, 432, 36, 266, 207, 427, 101, 118, 117, 50, 205,
  187, 210, 211, 330, 347, 346, 280, 425, 411, 430, 431,
]
function controls(pose, id) {
  const out = guides.map((index) => {
    const [x, y, z] = pose.face[index]
    return [x, y, 435 - z, 1]
  })
  // In arenga, the tracker extrapolates the far cheek past the visible
  // contour. Keep the guides on the skin, in source order.
  const cheek = {
    16: [1102, 1106, 1082, 1124, 1100, 1097],
    3: [1131, 1136, 1116, 1150, 1125, 1123],
    [rightSmile]: [1148, 1152, 1130, 1161, 1145, 1142],
    [rightMiddle]: [1113, 1119, 1094, 1130, 1110, 1106],
  }[id]
  if (cheek) {
    const ids = [427, 280, 425, 411, 340, 346]
    for (const [i, x] of cheek.entries()) out[guides.indexOf(ids[i])][0] = x
  }
  // The partial 7.5° observations end before the collar. Use the
  // adjacent full views to attach their outermost controls.
  const columns = [
    [0, 0],
    [0, 0],
    [2, 2],
    [4, 4],
    [0, 0],
    [0, 0],
    [0, 0],
    [0, 0],
    [0, 0],
    [0, 0],
    [0, 0],
    [6, 6],
    [8, 8],
    [0, 6],
    [0, 8],
    [6, 2],
    [8, 4],
    [2, 2],
  ]
  const vertical = id >= chinUp
  const capture = vertical
    ? 0
    : id === rightSmile || id >= rightVowels
      ? 3
      : id === rightMiddle
        ? 16
        : id >= leftSmile
          ? 17
          : id
  const column = id === crownDown ? 4 : id >= chinDown ? 2 : 0
  const [a, b] = columns[capture] ?? columns[0]
  const linear = (row, i) => (row[a + i] + row[b + i]) * 0.5
  for (const [i, row] of surround.entries()) {
    let x = linear(row, 0),
      y = linear(row, 1)
    if (id === crownUp) {
      if (i > 0 && i <= 3) y -= 19
    } else if (vertical && i < verticalGuides.length) {
      x = verticalGuides[i][column]
      y = verticalGuides[i][column + 1]
    } else if (vertical && i <= 12) {
      // Each vowel has a different chin height. Keep the beard attached
      // to the lower jaw even when the actor speaks during the nod.
      const [cx, cy] = pose.face[152]
      x += cx - 636
      y = cy + (i === 12 ? 34 : -56)
    } else if (vertical && i === 17) {
      y = column === 2 ? 1640 : column === 0 ? 1460 : 1540
    }
    out.push([x, y, row[10], 1 - smooth(1140, 1580, row[1])])
  }
  for (const [i, row] of contour.entries()) {
    const y = row[0],
      h = 1 - smooth(1120, 1390, y)
    const rightGrin = id === rightSmile || id === rightMiddle
    const edges = rightGrin ? grinEdges[i] : edgeKnots[i]
    const slot = 2 * (rightGrin ? id - rightSmile : capture - 15)
    const rim = vertical && id !== crownUp
    const xL = rim ? verticalRim[i][column] : (edges[slot] ?? linear(row, 1))
    const xR = rim ? verticalRim[i][column + 1] : (edges[slot + 1] ?? linear(row, 2))
    out.push([xL, y, 110, h], [xR, y, 110, h])
  }
  for (let j = 0; j <= 24; j++) {
    const u = j / 24
    out.push(
      [u * W, -0.01, 100, 0],
      [u * W, H + 0.01, 0, 0],
      [-0.01, u * H, 110, 0],
      [W + 0.01, u * H, 110, 0],
    )
  }
  return out
}

// Store each node of a sparse skinning lattice as an attachment to a
// triangle of its source cage. The vertex shader interpolates these offsets
// continuously at each splat; there is no rasterized facial mesh.
// Fit two separate curved rows to the interior of the lips. Their
// anchors are on the upper and lower jaw respectively. Moving an outer
// lip corner must not scissor the central incisors. Only affect the inner
// region of a take that actually exposes teeth.
const upperRow = [80, 81, 82, 13, 312, 311, 310].map((i) => guides.indexOf(i))
const lowerRow = [88, 178, 87, 14, 317, 402, 318].map((i) => guides.indexOf(i))
const seam = [61, 13, 14, 291].map((i) => guides.indexOf(i))
const lipEdges = [
  0, 17, 61, 185, 40, 39, 37, 267, 269, 270, 409, 291, 146, 91, 181, 84, 314, 405, 321, 375, 78, 191, 80,
  81, 82, 312, 311, 310, 415, 308, 95, 88, 178, 87, 317, 402, 318, 324,
].map((id) => guides.indexOf(id))
// The face tracker supplies the outer ring first, then the inner lip.
// Keep the beard outside the transfer, including the edges of the crop.
const cavity = new Set([...lipEdges.slice(20), upperRow[3], lowerRow[3]])

// Sample each dental arch relative to its own incisors. Referencing the
// upper jaw for both would pull the lower teeth sideways during a vowel.
function archCoordinate(world, a, b, c, d, t, vertical, axis) {
  const upper = world[a][axis] + t * (world[b][axis] - world[a][axis]) - world[upperRow[3]][axis]
  const lower = world[c][axis] + t * (world[d][axis] - world[c][axis]) - world[lowerRow[3]][axis]
  return upper + (lower - upper) * vertical
}

function bindTeeth(nodes, [x, y, w, h], cols) {
  const top = nodes[upperRow[3]],
    bottom = nodes[lowerRow[3]]
  if (bottom[1] - top[1] < 14 || bottom[1] > y + h) return null
  const points = []
  for (let k = 0; k < 6; k++) {
    const a = upperRow[k],
      b = upperRow[k + 1],
      c = lowerRow[k],
      d = lowerRow[k + 1]
    const from = nodes[a][0],
      to = nodes[b][0]
    if (to <= from) continue
    for (let u = Math.max(0, Math.ceil((from - x) / step)); u * step + x < to && u * step < w; u++) {
      const t = (u * step + x - from) / (to - from)
      const hi = nodes[a][1] * (1 - t) + nodes[b][1] * t,
        lo = nodes[c][1] * (1 - t) + nodes[d][1] * t
      if (lo - hi < 10) continue
      const lateral = smooth(0, 1.5, Math.min(k + t, 6 - k - t))
      for (let v = Math.ceil((hi - y) / step); v * step + y < lo; v++) {
        const ratio = (v * step + y - hi) / (lo - hi)
        const blend = 0.82 * lateral * smooth(0, 0.23, Math.min(ratio, 1 - ratio))
        if (blend > 0)
          points.push({
            offset: (v * cols + u) * 4,
            a,
            b,
            c,
            d,
            t,
            ratio,
            blend,
            lateral,
            aperture: lo - hi,
          })
      }
    }
  }
  return (world, data, exposure, turn) => {
    for (const { offset, a, b, c, d, t, ratio, blend, lateral, aperture } of points) {
      if (data[offset + 3] < 0.0001) continue
      const hi = world[a][1] * (1 - t) + world[b][1] * t
      const lo = world[c][1] * (1 - t) + world[d][1] * t
      // Limit the stretch of each row and let the dark interval between
      // them absorb the opening. Return to the lip cage at full closure.
      const open = lo - hi
      if (open < 10) continue
      const height = clamp(open, aperture * 0.87, aperture * 1.12)
      const distance = ratio - 0.5
      const depth = height * distance + (open - height) * (smooth(-0.23, 0.23, distance) - 0.5)
      const vertical = 0.5 + depth / open
      // During a broad smile the vowel uncovers the gap from below the
      // upper teeth. Hand over one band at a time in jaw space instead of
      // showing the dark cavity through the entire enamel. Only opacity of
      // the interior splats changes. The lip edges keep their trajectory.
      if (exposure) {
        const reveal = smooth(-0.16, 0.16, vertical + 1.32 * Math.abs(exposure) - 1.16)
        data[offset + 3] *= 1 - lateral * (exposure > 0 ? 1 - reveal : reveal)
      }
      const influence = blend * smooth(0.35, 0.84, open / aperture)
      for (let i = 0; i < 2; i++) {
        const up = (world[a][i] - nodes[a][i]) * (1 - t) + (world[b][i] - nodes[b][i]) * t
        const low = (world[c][i] - nodes[c][i]) * (1 - t) + (world[d][i] - nodes[d][i]) * t
        const delta = up * (1 - ratio) + low * ratio + (i === 1 ? (vertical - ratio) * open : 0)
        data[offset + i] += influence * (delta - data[offset + i])
      }
      if (turn) {
        // Project the curved rows through the remaining angle of the
        // filmed turn. Recess the lower teeth a little farther. Limit
        // lateral travel to avoid folding the lattice at the hidden lip.
        const x = archCoordinate(world, a, b, c, d, t, vertical, 0)
        const z = archCoordinate(world, a, b, c, d, t, vertical, 2) - 9 - 5 * vertical
        const dx = turn.cosDelta * x + turn.sin * z
        const dz = turn.cosDelta * z - turn.sin * x
        data[offset] += influence * 6 * Math.tanh(dx / 14)
        data[offset + 2] += influence * dz
      }
    }
  }
}

function bind(nodes, box, view, edge = 0) {
  const [x, y, w, h] = box,
    cols = w / step + 1,
    rows = h / step + 1,
    n = rows * cols
  const ids = new Uint16Array(n * 3),
    bary = new Float32Array(n * 3)
  // The diagonal crops have no corresponding ear or scalp contour.
  // Interpolate from their own facial landmarks to the frame boundary.
  const topology = view
    ? nodes
        .map((_, i) => i)
        .filter((i) => i < guides.length || i >= guides.length + surround.length + contour.length * 2)
    : null
  const triangles = topology
    ? Delaunator.from(topology.map((i) => nodes[i])).triangles.map((i) => topology[i])
    : Delaunator.from(nodes).triangles
  for (let i = 0; i < triangles.length; i += 3) {
    const [a, b, c] = triangles.subarray(i, i + 3)
    const [ax, ay] = nodes[a],
      [bx, by] = nodes[b],
      [cx, cy] = nodes[c]
    const det = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
    if (Math.abs(det) < 0.0001) continue
    const x0 = Math.max(0, Math.ceil((Math.min(ax, bx, cx) - x) / step)),
      x1 = Math.min(cols - 1, Math.floor((Math.max(ax, bx, cx) - x) / step))
    const y0 = Math.max(0, Math.ceil((Math.min(ay, by, cy) - y) / step)),
      y1 = Math.min(rows - 1, Math.floor((Math.max(ay, by, cy) - y) / step))
    for (let j = y0; j <= y1; j++)
      for (let k = x0; k <= x1; k++) {
        const dx = x + step * k - cx,
          dy = y + step * j - cy
        const u = ((by - cy) * dx + (cx - bx) * dy) / det,
          v = ((cy - ay) * dx + (ax - cx) * dy) / det
        if (u < -0.0001 || v < -0.0001 || 1 - u - v < -0.0001) continue
        const off = 3 * (j * cols + k)
        ids[off] = a
        ids[off + 1] = b
        ids[off + 2] = c
        bary[off] = u
        bary[off + 1] = v
        bary[off + 2] = 1 - u - v
      }
  }
  const projected = new Float32Array(nodes.length * 4)
  const arch = bindTeeth(nodes, box, cols)
  const data = new Float32Array(4 * n)
  // Average the motion, never the pigments. The projected chin crosses the
  // edge of the neck. Smooth the attachment grid at this occlusion so a
  // single stretched triangle cannot pull a strip of jacket into the beard.
  const stride = 2 * (cols + 1)
  const sums = new Float64Array(stride * (rows + 1))
  const start = view ? 0 : Math.max(0, Math.ceil(((edge ? 760 : 1000) - y) / step))
  const soften = new Float32Array(n)
  const visibility = view ? new Float32Array(n) : null
  for (let j = start; j < rows; j++) {
    const v = y + j * step
    for (let i = 0; i < cols; i++) {
      const u = x + i * step
      if (view) {
        const face = view.face
        const left = face[33][0] - (view.yaw > 0 ? 140 : 16)
        const right = face[263][0] + (view.yaw > 0 ? 16 : 140)
        const hi = Math.max(330, face[10][1] - 15)
        // The side turn exposes less of the far side of the jaw than
        // these takes. Fade before crossing the beard into the jacket.
        const far = (u - face[199][0]) * Math.sign(view.yaw)
        const bottom = face[152][1] + 10 - (view.oral ? 0 : Math.max(0, far - 44) * 1.45)
        const k = j * cols + i
        visibility[k] =
          smooth(0, 95, Math.min(u - left, right - u)) *
          smooth(0, 115, Math.min(v - hi, bottom - v)) *
          smooth(0, 44, Math.min(u - x, x + w - u, v - y, y + h - v))
        if (view.deep) {
          // The head tucks into the jacket. The far cheek moves behind
          // the nose and the corner of the mouth. Follow that boundary
          // down to the chin rather than importing background or collar.
          const sign = Math.sign(view.yaw)
          const lip = face[sign < 0 ? 61 : 291]
          const wing = face[sign < 0 ? 98 : 327]
          const mouth = smooth(wing[1] - 55, lip[1] + 5, v)
          const jaw = smooth(lip[1], face[152][1], v)
          const edge = wing[0] + (lip[0] - wing[0]) * mouth
          const boundary = edge + (face[152][0] - edge) * jaw
          const inside = sign * (boundary - u)
          visibility[k] *= smooth(-16, 59, inside)
        }
        const corner = Math.min(Math.abs(u - face[61][0]), Math.abs(u - face[291][0]))
        soften[k] = view.oral ? 0.33 + (view.deep ? 0.52 * (1 - smooth(16, 70, corner)) : 0) : 0.96
        continue
      }
      soften[j * cols + i] = smooth(1070, 1234, v) * smooth(20, 126, Math.min(u, W - u, H - v))
      if (edge) {
        // On the far side the projected nostril, cheek and moustache
        // can cross the same contour knot. Keep one continuous motion
        // field along this narrow strip, leaving the teeth untouched.
        const distance = edge < 0 ? u : W - u
        const bridge = smooth(845, 965, v) * (1 - smooth(1230, 1340, v))
        const band = smooth(0, 48, distance) * (1 - smooth(171, 304, distance))
        soften[j * cols + i] = Math.max(soften[j * cols + i], 0.8 * bridge * band)
      }
    }
  }
  function smoothMotion() {
    for (let j = start; j < rows; j++) {
      let dx = 0,
        dy = 0
      for (let i = 0; i < cols; i++) {
        const k = 4 * (j * cols + i),
          dest = (j + 1) * stride + 2 * (i + 1)
        dx += data[k]
        dy += data[k + 1]
        sums[dest] = sums[dest - stride] + dx
        sums[dest + 1] = sums[dest - stride + 1] + dy
      }
    }
    for (let j = start; j < rows; j++) {
      const radius = view ? 4 : 8
      const top = Math.max(start, j - radius),
        bottom = Math.min(rows, j + radius + 1)
      for (let i = 0; i < cols; i++) {
        const k = j * cols + i,
          w = soften[k]
        if (!w) continue
        const left = Math.max(0, i - radius),
          right = Math.min(cols, i + radius + 1)
        const a = top * stride + 2 * left,
          b = top * stride + 2 * right,
          c = bottom * stride + 2 * left,
          d = bottom * stride + 2 * right
        const scale = w / ((right - left) * (bottom - top))
        for (let axis = 0; axis < 2; axis++) {
          const sum = sums[d + axis] + sums[a + axis] - sums[b + axis] - sums[c + axis]
          data[k * 4 + axis] = data[k * 4 + axis] * (1 - w) + sum * scale
        }
      }
    }
  }
  // Restrict the WebGL draw to rows carrying a visible contribution.
  // Keep a row of lattice padding on both sides for bilinear interpolation.
  const range = { start: 0, count: w * h }
  function update(world, weights, exposure, turn) {
    for (let j = 0; j < nodes.length; j++) {
      const s = nodes[j],
        t = world[j]
      projected[j * 4] = t[0] - s[0]
      projected[j * 4 + 1] = t[1] - s[1]
      projected[j * 4 + 2] = t[2]
      projected[j * 4 + 3] = weights[j]
    }
    for (let j = 0; j < n; j++) {
      const a = ids[3 * j] * 4,
        b = ids[3 * j + 1] * 4,
        c = ids[3 * j + 2] * 4
      const u = bary[3 * j],
        v = bary[3 * j + 1],
        l = bary[3 * j + 2]
      for (let k = 0; k < 4; k++)
        data[4 * j + k] = u * projected[a + k] + v * projected[b + k] + l * projected[c + k]
      if (visibility) data[4 * j + 3] *= visibility[j]
    }
    let first = 0,
      last = n - 1
    while (first < n && data[4 * first + 3] < 0.0005) first++
    while (last >= first && data[4 * last + 3] < 0.0005) last--
    const lo = Math.max(0, Math.floor(first / cols) - 1) * step
    const hi = Math.min(h, (Math.floor(last / cols) + 1) * step)
    range.start = lo * w
    range.count = last < first ? 0 : (hi - lo) * w
    if (start < rows) smoothMotion()
    if (arch) arch(world, data, exposure, turn)
  }
  return { update, data, cols, rows, box, range }
}
function zones([x, y, z, head], index) {
  const side = x < 640 ? 0 : 1
  const ox = x - (side ? 809 : 457),
    oy = y - (side ? 704 : 710)
  const uv = Math.hypot(ox / 147, oy / 89)
  const mv = Math.hypot((x - 638) / 244, (y - 1064) / 117)
  const beard =
    (1 - smooth(235, 335, Math.abs(x - 638))) * smooth(914, 1020, y) * (1 - smooth(1350, 1440, y))
  // The lower rim has little estimated depth in the face tracker. Carry
  // beard and chin with the mandible and release them below the chin.
  const face = 1 - smooth(140, 510, Math.abs(x - 638))
  const jawline = smooth(1060, 1280, y) * (1 - smooth(1375, 1530, y)) * face
  const forehead = smooth(60, 500, y) * (1 - smooth(550, 750, y))
  return {
    side,
    head,
    // abajo120 grazes the top of its frame. Use the uncut silhouette
    // of the neutral take where the last few hairs meet the background.
    cap: 1 - smooth(50, 169, y),
    scalp: 1 - smooth(410, 524, y),
    // Leave the crown on the sharp side view. Fade into the measured
    // diagonal below the hairline, and back to the neck below the chin.
    portrait: smooth(376, 520, y) * (1 - smooth(1260, 1405, y)) * (1 - smooth(315, 455, Math.abs(x - 638))),
    expression:
      smooth(454, 602, y) * (1 - smooth(1240, 1335, y)) * (1 - smooth(330, 438, Math.abs(x - 638))),
    nod: Math.max(head, jawline),
    depth: 0.66 * (z - 91) + 0.34 * (102 + 221 * face) + 66 * jawline + 35 * forehead,
    orbit: 1 - smooth(0.72, 1.2, uv),
    // Both eyes share the same turn, even when the distant eyelid
    // disappears behind the nose in a tilted three-quarter pose.
    diagonalFit: smooth(76, 174, Math.abs(y - 700)),
    lowerFace: smooth(790, 915, y),
    speech: 1 - smooth(0.72, 1.44, mv),
    core: 1 - smooth(0.65, 1.14, mv),
    enamel: cavity.has(index),
    beard,
    chin: beard * smooth(1100, 1178, y),
    whiskers:
      smooth(1098, 1150, y) * (1 - smooth(1326, 1398, y)) * (1 - smooth(178, 272, Math.abs(x - 638))),
    moustache: (1 - smooth(165, 237, Math.abs(x - 638))) * smooth(897, 964, y) * (1 - smooth(972, 1032, y)),
    corner: bell((Math.abs(x - 638) - 165) / 89, (y - 1075) / 99),
    cheeks: 1 - smooth(0.55, 1.3, Math.hypot((x - 638) / 381, (y - 948) / 365)),
    brow: bell(ox / 113, (oy + 128) / 47),
    jaw: smooth(987, 1190, y) * (1 - smooth(1350, 1510, y)) * (1 - smooth(225, 444, Math.abs(x - 638))),
  }
}

export function createRig(manifest) {
  const poses = keys.map((key, i) => (i < diagonals[0] ? controls(manifest.poses[key], i) : null))
  const bindings = poses.map((p, i) => {
    if (!p) return null
    const edge = [2, 15, 17].includes(i) ? -1 : [3, 16, rightSmile, rightMiddle].includes(i) ? 1 : 0
    return bind(p, manifest.poses[keys[i]].box, null, edge)
  })
  // Only the exposed smile is sampled here. Its teeth must track the same
  // maxillary and mandibular anchors as the ordinary vowel and smile.
  const oral = manifest.poses[keys[laugh]]
  bindings[laugh] = bind(controls(oral, 0), oral.box)
  const rest = poses[0],
    traits = rest.map(zones)
  const world = rest.map(() => [0, 0, 0])
  const weights = poses.map(() => new Float32Array(rest.length))
  const peak = new Float32Array(poses.length)
  const mix = new Float32Array(rightSmile)
  const mouth = new Float32Array(rightSmile)
  const profile = new Float32Array(poses.length)
  const corrections = []
  let ready = false
  let calibrated = false,
    tilted = false
  function between(lo, hi, v) {
    mouth[lo] += 1 - v
    mouth[hi] += v
  }
  // Match the different speech takes by opening, not by timecode.
  // Keep the new observations out of the frontal motion basis.
  function profileVowel(side, articulation, vowel, grin) {
    const first = side === 2 ? leftVowels : rightVowels
    profile.fill(0)
    const dental = smooth(0.2, 0.42, articulation)
    const both = smooth(0.49, 0.68, articulation)
    // The tongue uncovers the lower teeth earlier on an unrounded A.
    // A wider smile still exposes both rows at that same aperture.
    const wide = smooth(0.68, 0.81, articulation - 0.12 * grin)
    profile[first] = (1 - dental) * (1 - vowel)
    profile[first + 1] = (dental - both) * (1 - vowel)
    profile[first + 2] = (both - wide) * (1 - vowel)
    profile[first + 3] = wide * (1 - vowel)
    profile[first + 4] = vowel
  }
  // Preserve perspective around the far corner of the mouth. Match the
  // profile to the live opening between 13 and 14, then use the relative
  // positions of the lip edges without ever moving the two jaw anchors.
  function settleLips(side, amount, cr, sr, scale, outer, angled) {
    const top = world[upperRow[3]],
      bottom = world[lowerRow[3]]
    const gap = (bottom[1] - top[1]) * cr - (bottom[0] - top[0]) * sr
    const strength = amount * (0.42 + 0.24 * angled) * smooth(6, 25, gap)
    if (strength < 0.001) return
    const first = side === 2 ? leftVowels : rightVowels
    for (const i of lipEdges) {
      let x = 0,
        y = 0
      // Carry the corner and lip contour from the same view as the
      // teeth. Preserve the tracked aperture, even through a rounded O.
      for (let n = 0; n < (angled ? 9 : 5); n++) {
        // Each deep turn starts with two non-speaking face samples.
        const k = n < 5 ? first + n : outer + 2 + (n - 5)
        const weight = profile[k] * (n < 5 ? 1 - angled : angled)
        if (!weight) continue
        const source = poses[k],
          hi = source[upperRow[3]],
          lo = source[lowerRow[3]]
        const dy = source[i][1] - hi[1],
          height = lo[1] - hi[1]
        x += weight * scale * (source[i][0] - hi[0])
        y += weight * (dy * scale + clamp(dy / height) * (gap - height * scale))
      }
      const v = world[i]
      v[0] += strength * clamp(top[0] + x * cr - y * sr - v[0], -32, 32)
      v[1] += strength * clamp(top[1] + x * sr + y * cr - v[1], -21, 21)
    }
  }
  // Remove the nod in the speech take and the tilt during each blink.
  // These local muscles must be controllable independently of skull rotation.
  const align = keys.map((name, i) => {
    if (i >= rightSmile || i < 5 || (i > 10 && i < 19)) return [0, 0, 0]
    const k = i === 6 ? 1 : 0
    const index = i < 7 ? 168 : 2
    return manifest.poses[name].face[index].map(
      (v, j) => (j === 2 ? -1 : 1) * (manifest.poses[keys[k]].face[index][j] - v),
    )
  })
  // Register the expression against a closed mouth at exactly the same
  // heading. Only evaluate four controls in this pass, before updating
  // the density weights and live lattice for the actual expression.
  const neutralMouth = seam.map(() => [0, 0, 0])
  function pose(input, measure = false) {
    const p = { ...still, ...input }
    if (p.photographic) pose({ yaw: p.yaw, pitch: p.pitch }, true)
    const y = clamp(p.yaw, -30, 30)
    const t = Math.abs(y) / 30,
      side = y < 0 ? 2 : 3
    const ca = Math.cos(rad * y),
      sa = Math.sin(rad * y),
      cs = Math.cos(rad * 30),
      ss = Math.sign(y) * 0.5
    const pitch = clamp(p.pitch, -16, 16) * rad
    const cp = Math.cos(pitch),
      sp = Math.sin(pitch),
      cr = Math.cos(p.roll * rad),
      sr = Math.sin(p.roll * rad)
    const mid = side === 2 ? 11 : 12
    const threeQuarter = side === 2 ? 15 : 16
    const first = smooth(0.046, 0.454, t)
    const second = smooth(0.52, 0.73, t)
    const last = smooth(0.77, 0.98, t)
    const midWeight = first - second,
      threeWeight = second - last
    const slight = smooth(0.04, 0.224, t) * (1 - smooth(0.276, 0.46, t))
    const knot = smooth(0.5, 0.75, t) * (1 - smooth(0.75, 1, t))
    const arc = 4 * t * (1 - t)
    const halfCos = Math.cos(rad * 15),
      halfSin = Math.sign(y) * Math.sin(rad * 15)
    const grin = clamp(p.smile),
      open = clamp(p.jaw),
      round = clamp(p.round)
    const soft = 1 - Math.abs(2 * grin - 1)
    const exposed = smooth(0.56, 0.965, grin)
    const vowel = smooth(0.06, 0.9, round)
    // The tracker subtracts the opening already present in an exposed
    // smile. Add it to the vowel trajectory before picking a take so
    // starting to speak never closes a smiling mouth first.
    const spread = clamp(2 * grin - 1) * (1 - vowel)
    const articulation = open + 0.55 * spread * (1 - open)
    // A smiling speaker already exposes the upper teeth in the filmed
    // smile. Keep them in that take through the first part of a syllable.
    const held = p.photographic ? 0.32 * smooth(0.53, 0.8, grin) * (1 - vowel) : 0
    const talk = smooth(held, held + 0.2 + 0.17 * spread, open)
    const speaking = Math.max(talk, vowel)
    const laughing = last * exposed
    const sharpEnamel = slight * smooth(0.77, 1, grin) * (1 - speaking)
    // A fine hair on the chin is a sub-pixel feature. Adjacent takes of
    // the turn are motion blurred. Use a sharp observation on the moving
    // surface, independently of the vowel and lid weights.
    const sideHair = smooth(0.385, 0.515, t)
    const hairSmile = smooth(0.14, 0.53, grin)
    const fullMid =
      (1 - smooth(0, 0.16, Math.abs(t - 0.5))) *
      (side === 2 ? smooth(0.68, 1, grin) : 1 - smooth(0, 0.34, grin))
    const sharpFront = (1 - sideHair) * (1 - fullMid)
    const sharpSide = sideHair * (1 - fullMid)
    // A separate trajectory for the lips. Vowels with exposed lower
    // teeth go through actual intermediate observations rather than
    // fading directly from a slit to a wide open mouth.
    mouth.fill(0)
    if (articulation < 0.12) between(20, 7, smooth(0.04, 0.12, articulation))
    else if (articulation < 0.44) between(7, 19, smooth(0.18, 0.44, articulation))
    else if (articulation < 0.64) between(19, 22, smooth(0.44, 0.64, articulation))
    else between(22, 8, smooth(0.64, 1, articulation))
    for (let i = 0; i < mouth.length; i++) mouth[i] *= 1 - vowel
    if (open < 0.32) {
      const u = smooth(0.02, 0.32, open)
      mouth[10] += vowel * (1 - u)
      mouth[21] += vowel * u
    } else {
      const u = smooth(0.32, 0.7, open)
      mouth[21] += vowel * (1 - u)
      mouth[9] += vowel * u
    }
    const poseSmile = smooth(0.5, 0.74, grin) * (1 - smooth(0.74, 1, grin))
    const right = side === 3
    const smilingTip = right ? rightSmile : 17
    const oblique = smooth(0.33, 0.57, t)
    const rightGrin = right ? exposed : 0
    const speakingSide = oblique * speaking * (1 - vowel * (1 - smooth(0.04, 0.26, open)))
    const smallGrin = right ? poseSmile * (1 - speaking) * oblique : 0
    const broadGrin =
      exposed * (1 - speaking) * oblique * (right ? 1 - smallGrin : (1 - last) * smooth(0.5, 0.69, t))
    const fineHair = sharpSide * (1 - last * (1 - speaking)) * (right ? 1 - exposed : 1)
    profileVowel(side, articulation, vowel, grin)
    // Sample the vertical performance by expression, never by video
    // time. Position travels through the whole arc. Transfer detail in a
    // narrower interval to keep the two iris and tooth rows distinct.
    const tilt = Math.abs(pitch) / (16 * rad)
    const anchor = pitch < 0 ? chinUp : chinDown
    const angleMask = 1 - smooth(0.08, 0.57, t)
    const nodColour = smooth(0.29, 0.74, tilt) * angleMask
    const nodShape = tilted ? tilt * angleMask : 0
    // The smiling nod was recorded with teeth showing. Keep its cheek
    // lift, but keep the lip seam on the neutral nod during a closed grin.
    const nodSuppression = p.photographic ? 1 - exposed * (1 - vowel) : vowel
    const verticalSmile = smooth(0.49, 0.89, grin)
    const halfSmile = smooth(0.12, 0.51, grin) * (1 - smooth(0.51, 0.76, grin))
    const dental = smooth(0.31, 0.58, articulation)
    const wide = smooth(0.61, 0.88, articulation)
    const voicedNod = speaking * (1 - vowel * (1 - smooth(0.04, 0.24, open)))
    const turn = ready ? smooth(0.39, 0.82, t) : 0
    const corner = diagonals[(right ? 2 : 0) + (pitch < 0 ? 0 : 1)]
    const outer = turns[right ? 1 : 0]
    const deeper = ready && pitch > 0 ? smooth(right ? 16 : 20, 29, Math.abs(y)) : 0
    const mouthTurn = smooth(0.12, 0.88, deeper)
    const tiltedView = smooth(0.26, 0.79, tilt)
    const profileTilt = turn * tiltedView
    // A laughing speaker exposes the upper teeth AND a dark gap. Averaging
    // the shut smile with the lower teeth of a vowel makes both transparent.
    // Keep continuous lip geometry, and hand the inner mouth to a single
    // observed open laugh before the vowel takes over the jaw trajectory.
    const openSmile = p.photographic ? smooth(0.56, 0.86, grin) * smooth(0.27, 0.48, open) * (1 - vowel) : 0
    const cornerShape = turn * tilt
    const toothRows = smooth(0.24, 0.55, articulation)
    const openVowel = smooth(0.59, 0.88, articulation)
    const angled = mouthTurn * profileTilt
    if (profileTilt) {
      profile[outer + 2] = (1 - toothRows) * (1 - vowel)
      profile[outer + 3] = (toothRows - openVowel) * (1 - vowel)
      profile[outer + 4] = openVowel * (1 - vowel)
      profile[outer + 5] = vowel
    }
    const sideGrin = smooth(0.16, 0.9, grin)
    // A smiling speaker keeps lateral tension through a syllable. Let
    // rounding and a full shout release it. On oblique views hand the
    // contour back to the recorded profile before the far lip disappears.
    const retainSmile = p.photographic
      ? smooth(0, 0.53, grin) *
        (1 - vowel) *
        (1 - smooth(0.44, 1, open)) *
        (1 - smooth(0.38, 0.95, t)) *
        (1 - first * tiltedView)
      : 0
    const hinge = 0.141 * open * (1 - 0.38 * vowel)
    const hingeSin = Math.sin(hinge),
      hingeCos = Math.cos(hinge) - 1
    peak.fill(0)
    for (let n = 0; n < (measure ? seam.length : rest.length); n++) {
      const j = measure ? seam[n] : n
      const r = rest[j],
        middle = poses[mid][j],
        q = traits[j],
        lateral = poses[side][j]
      const brow = q.side ? p.browR : p.browL
      const blink = q.side ? p.blinkR : p.blinkL
      const lid = smooth(0.04, 0.95, blink) * q.orbit
      const lips = q.speech * speaking
      const half = q.cheeks * soft
      const visibleSmile = poseSmile * q.speech
      mix.fill(0)
      mix[0] = 1 - grin - 0.5 * half
      mix[1] = grin - 0.5 * half
      mix[4] = half
      for (const m of [0, 1, 4]) mix[m] *= (1 - lid) * (1 - lips) * (1 - visibleSmile)
      mix[18] = visibleSmile * (1 - lips)
      mix[5] = lid * (1 - grin)
      mix[6] = lid * grin
      for (const k of [7, 8, 9, 10, 19, 20, 21, 22]) mix[k] = lips * mouth[k]
      let dx = 0,
        dy = 0,
        dz = 0
      for (let k = 1; k < rightSmile; k++) {
        if (!mix[k]) continue
        const a = poses[k][j],
          cor = align[k]
        dx += mix[k] * (a[0] + cor[0] - r[0])
        dy += mix[k] * (a[1] + cor[1] - r[1])
        dz += mix[k] * (a[2] + cor[2] - r[2])
      }
      if (lips && grin) {
        const lift = q.corner * lips * grin * (1 - 0.7 * vowel) * (p.photographic ? 0.28 : 1)
        dx += lift * (r[0] - 638) * 0.18
        dy -= lift * 32
        // Recover the silent smile from the same three observations as
        // above. Move only the corners, leaving the central aperture,
        // tooth exposure and depth ordering under the vowel's control.
        const hold = retainSmile * q.corner * smooth(32, 157, Math.abs(r[0] - 638))
        if (hold) {
          const silent = (d) =>
            (1 - visibleSmile) *
              ((grin - 0.5 * half) * (poses[1][j][d] - r[d]) + half * (poses[4][j][d] - r[d])) +
            visibleSmile * (poses[18][j][d] - r[d])
          dx += (silent(0) - dx) * hold * 0.62
          dy += (silent(1) - dy) * hold * 0.4
        }
      }
      // Shift the density toward the dominant reference while leaving the
      // 3D trajectory smooth. This avoids ghost pupils and a translucent
      // second row of teeth when the pupil or lip crosses an occlusion.
      let sum = 0
      for (let k = 0; k < rightSmile; k++) {
        mix[k] = mix[k] * mix[k] * (3 - 2 * mix[k])
        sum += mix[k]
      }
      if (sum > 0) for (let k = 0; k < rightSmile; k++) mix[k] /= sum
      // Keep enamel, oral cavity and eyelid samples from the correct
      // states even as their host triangles enter the far cheek.
      const express = Math.max(lid, grin * Math.max(q.cheeks, q.orbit))
      // Keep a native chin even during speech. The beard follows the jaw
      // mechanically, the upper incisors follow the skull. Only the inner
      // region switches to speech pigments.
      const restMask = 1 - Math.max(lips, express * (1 - q.chin))
      const smileMask =
        1 -
        Math.max(lips, (1 - grin) * Math.max(q.cheeks, q.orbit) * (1 - q.chin), lid, (1 - exposed) * q.core)
      const alignedMask = side === 2 ? smileMask : restMask
      const lateralVowel = q.speech * vowel * smooth(0.12, 0.32, open) * (1 - smooth(0.32, 0.59, open))
      const patch = slight * (side === 2 ? q.beard * smileMask : Math.max(q.chin, lateralVowel))
      const facialHair = Math.max(q.whiskers, 0.84 * q.moustache)
      const sharpen = facialHair * (1 - fullMid)
      const front = sharpFront * facialHair
      const cheek = sharpSide * facialHair
      const endSmile = laughing * smileMask
      const endRest = (last - endSmile) * restMask
      // The 7.5° smile has motion blur. Keep its corners and lip shape
      // but carry the maxillary row from the sharp open smile. Suppress
      // simultaneous exposure of two arches near a view boundary.
      const enamel = side === 2 ? sharpEnamel * q.core : 0
      const halfway = midWeight * alignedMask
      const smileDiagonal = threeWeight * rightGrin * smileMask
      const diagonal = (threeWeight - smileDiagonal) * alignedMask
      const angular = Math.max(0, 1 - halfway - diagonal - smileDiagonal - endRest - endSmile)
      const grinArea = Math.max(q.speech, q.moustache)
      const voiced = q.speech * speakingSide
      const toothy = grinArea * broadGrin
      const small = grinArea * smallGrin
      const stubble = q.whiskers * fineHair
      // The inner lip ring carries the same dental exposure through a
      // turn or nod. Angular takes still drive the geometry and cheeks,
      // but they show different rows of teeth at the same jaw opening.
      const holdTeeth = p.photographic && q.enamel
      const transfer = holdTeeth ? 0 : nodColour * (1 - lid) * (anchor === chinDown ? 1 - q.cap : 1)
      const facing = holdTeeth
        ? 0
        : 0.987 * profileTilt * q.portrait * (1 - lid) * (1 - q.speech * poseSmile * (1 - speaking))
      const topWeight = anchor === chinDown ? 1 - q.expression : q.scalp
      const speechWeight = voicedNod * q.speech
      const gestureWeight = halfSmile * Math.max(q.beard, q.speech) * (1 - speechWeight)
      const smileWeight =
        verticalSmile * (anchor === chinDown ? 1 : q.expression) * (1 - speechWeight - gestureWeight)
      const mainWeight = 1 - speechWeight - gestureWeight - smileWeight
      const laughingMouth = q.enamel ? openSmile : 0
      weights[laugh][j] = laughingMouth
      if (laughingMouth > peak[laugh]) peak[laugh] = laughingMouth
      for (let k = 0; k < chinUp; k++) {
        let w = k < rightSmile ? mix[k] * angular : 0
        if (k === side) w = endRest
        if (k === mid) w = halfway
        if (k === threeQuarter) w = diagonal
        if (k === smilingTip) w = endSmile
        if (k === rightMiddle) w = smileDiagonal
        w *= 1 - patch
        if (k === (side === 2 ? 13 : 14)) w = patch
        w = w * (1 - enamel) + (k === 1 ? enamel : 0)
        w *= 1 - sharpen
        if (k === 0) w += front * (1 - hairSmile)
        if (k === 1) w += front * hairSmile
        if (k === side) w += cheek * (1 - exposed)
        if (k === smilingTip) w += cheek * exposed * (right ? last : 1)
        if (k === rightMiddle) w += cheek * rightGrin * (1 - last)
        // Replace colour in the inner lip envelope. Preserve the sharp
        // reference on the moving chin when speech blurs individual hairs.
        w *= 1 - toothy - small
        if (k === leftSmile && !right) w += toothy
        if (k === rightMiddle && right) w += toothy * (1 - last)
        if (k === rightSmile && right) w += toothy * last
        if (k === rightPartial) w += small
        w = w * (1 - stubble) + (k === (right ? rightBeard : leftSmile) ? stubble : 0)
        w = w * (1 - voiced) + profile[k] * voiced
        if (holdTeeth) w = k < rightSmile ? mix[k] : 0
        w *= (1 - transfer) * (1 - facing) * (1 - laughingMouth)
        // Narrow the visibility crossfade within the mouth. Geometry
        // still moves continuously, including when the teeth disappear.
        w *= 1 - q.core * 0.88 * (1 - w * w)
        weights[k][j] = w
        if (w > peak[k]) peak[k] = w
      }
      if (nodColour) {
        // Only the chin and mouth change reference during articulation.
        // Keep the same scalp during a wink, grin or open vowel.
        for (let k = 0; k < 7; k++) {
          let w = mainWeight
          if (k === 1) w = smileWeight
          if (k === 2) w = gestureWeight
          if (k === 3) w = speechWeight * (1 - dental) * (1 - vowel)
          if (k === 4) w = speechWeight * (dental - wide) * (1 - vowel)
          if (k === 5) w = speechWeight * wide * (1 - vowel)
          if (k === 6) w = speechWeight * vowel
          w *= transfer * (1 - topWeight) * (1 - facing) * (1 - laughingMouth)
          w *= 1 - q.core * 0.88 * (1 - w * w)
          weights[anchor + k][j] = w
          if (w > peak[anchor + k]) peak[anchor + k] = w
        }
        const hair = anchor === chinUp ? crownUp : crownDown
        const w = transfer * topWeight * (1 - facing)
        weights[hair][j] = w
        if (w > peak[hair]) peak[hair] = w
      }
      if (profileTilt) {
        // Keep the beard and eye creases active past the start of a
        // syllable. The inner lip region has four independent exposures.
        const showSmile = sideGrin + (verticalSmile - sideGrin) * q.speech
        for (let k = 0; k < 6; k++) {
          let w
          if (k === 0) w = (1 - speechWeight) * (1 - showSmile)
          if (k === 1) w = (1 - speechWeight) * showSmile
          if (k >= 2) w = speechWeight * profile[outer + k]
          w *= facing * (1 - laughingMouth)
          // Resolve the phoneme once. Splitting first would thin out
          // both dental rows in the middle of the yaw transition.
          w *= 1 - q.core * 0.88 * (1 - w * w)
          const contribution = k < 2 ? deeper * q.lowerFace : mouthTurn
          const inner = w * (1 - contribution)
          weights[corner + k][j] = inner
          if (inner > peak[corner + k]) peak[corner + k] = inner
          if (contribution) {
            const out = w * contribution
            weights[outer + k][j] = out
            if (out > peak[outer + k]) peak[outer + k] = out
          }
        }
      }
      // Composition in head space. The planted brow lifts over the orbit.
      // The bony part of the lower jaw follows a hinge below each ear.
      const armY = r[1] - 930,
        armZ = r[2] - 84
      const hingeY = hingeCos * armY + hingeSin * armZ
      const hingeZ = hingeCos * armZ - hingeSin * armY
      const mandible = q.jaw * (1 - q.speech)
      // The lower row moves while the maxillary row stays registered.
      // Fade this small excursion as the open vowel takes over.
      if (held)
        dy +=
          118 *
          held *
          open *
          (1 - speaking) *
          q.speech *
          (lowerRow.includes(j) ? 1 : smooth(1069, 1100, r[1]))
      dy += mandible * hingeY - q.brow * brow * 30
      dz += mandible * hingeZ + q.brow * brow * 6
      // Rotate, then correct the native 30° pose with the independently
      // observed three-quarter surface. Endpoint samples land on their own
      // native centres. Pitch and roll act on the resulting 3D positions.
      const rx = r[0] - 636,
        rz = r[2] + 144
      const lateralX = rx * (cs - 1) + rz * ss
      const lateralZ = rz * (cs - 1) - rx * ss
      // Preserve the intermediate capture. For a left turn its smile
      // is cancelled by the corresponding frontal action before applying
      // the player's own expression. No neutral jaw inherits those teeth.
      const nearX = rx * (halfCos - 1) + rz * halfSin
      const nearZ = rz * (halfCos - 1) - rx * halfSin
      const residualX = middle[0] - (lateral[0] + r[0]) * 0.5 - q.head * (nearX - lateralX * 0.5)
      const residualZ = middle[2] - (lateral[2] + r[2]) * 0.5 - q.head * (nearZ - lateralZ * 0.5)
      const viewX =
        q.head * (rx * (ca - 1) + rz * sa - lateralX * t) + t * (lateral[0] - r[0]) + arc * residualX
      const viewZ =
        q.head * (rz * (ca - 1) - rx * sa - lateralZ * t) + t * (lateral[2] - r[2]) + arc * residualZ
      const farSide = side === 2 ? r[0] < 635 : r[0] >= 635
      const gradient = 1 - t * (farSide ? 0.52 : 0.09)
      if (side === 2) {
        dx -= arc * (poses[1][j][0] - r[0])
        dy -= arc * (poses[1][j][1] - r[1])
        dz -= arc * (poses[1][j][2] - r[2])
      } else {
        // A smile lifts the visible cheek, tapering towards the occluded edge.
        const visible = 1 - smooth(0.28, 0.72, t) * smooth(852, 960, r[0]) * smooth(760, 880, r[1])
        dx *= visible
        dy *= visible
        dz *= visible
      }
      let X = r[0] + viewX + (dx * ca + dz * sa) * gradient
      let Y = r[1] + dy + (lateral[1] - r[1]) * t + arc * (middle[1] - (lateral[1] + r[1]) * 0.5)
      let Z = r[2] + viewZ + dz * ca - dx * sa
      // The measured residual vanishes at neighbouring reference views.
      // Apply in skull space so nods and rolls rotate the correction too.
      if (calibrated) {
        const local = corrections[side === 2 ? 13 : 14][j]
        const adjust = slight * q.beard
        X += local[0] * adjust
        Y += local[1] * adjust
        Z += local[2] * adjust
        const delta = corrections[threeQuarter][j]
        const smileDelta = corrections[rightMiddle][j]
        const tip = corrections[smilingTip][j]
        // The posed jaw already includes the smile. Retain the full
        // neutral turn, tapering only the extra cheek pull at the teeth.
        const pull = p.photographic ? 1 - 0.9 * q.core : 1
        const grinWeight = rightGrin * pull
        const tipWeight = laughing * pull
        X += (delta[0] + grinWeight * (smileDelta[0] - delta[0])) * knot + tip[0] * tipWeight
        Y += (delta[1] + grinWeight * (smileDelta[1] - delta[1])) * knot + tip[1] * tipWeight
        Z += (delta[2] + grinWeight * (smileDelta[2] - delta[2])) * knot + tip[2] * tipWeight
      }
      // Nod about the ear-to-ear axis *after* the turn. Use the neutral
      // head's depth for the lever arm so both eyes move together even at
      // 30°. When the chin tucks in, it also moves back towards the neck.
      const px = X - 636,
        py = Y - 830
      // At the far silhouette several landmarks project to almost the
      // same pixel at different depths. Follow one visible surface there
      // so the cheek cannot split into steps as the chin rises.
      const edge = y < 0 ? X : W - X
      const rim =
        smooth(0.38, 0.9, t) *
        (1 - smooth(96, 210, edge)) *
        smooth(460, 740, Y) *
        (1 - smooth(1300, 1480, Y))
      const depth = q.depth + (Z - lateral[2] * t - r[2] * (1 - t)) * 0.28
      const lever = depth + rim * (318 - depth)
      const neck = q.nod + (1 - q.nod) * rim * q.head
      const back = lever * (cp - 1) - py * sp
      // The outline rolls over the scalp. It isn't a fixed lock of hair
      // attached to the forehead. Shorten its lever and ease the torsion
      // before reaching the frame, even on a combined turn and nod.
      const crown = smooth(0, 480, r[1])
      const scalp = 1 - (0.64 + 0.2 * sp) * (1 - smooth(260, 910, r[1]))
      const sides = 1 - (1 - smooth(0, 190, Math.min(X, W - X))) * (1 - smooth(300, 540, r[1]))
      let nodX = sa * back * neck * smooth(0, 220, Math.min(X, W - X)) * crown
      let nodY = (py * (cp - 1) + lever * sp) * neck * smooth(0, 240, Math.min(Y, H - Y)) * scalp
      if (nodShape) {
        const neutral = corrections[anchor][j],
          happy = corrections[anchor + 1][j]
        const expression = grin * (1 - q.speech * nodSuppression)
        nodX += nodShape * (neutral[0] + expression * (happy[0] - neutral[0]))
        nodY += nodShape * (neutral[1] + expression * (happy[1] - neutral[1]))
        if (anchor === chinDown)
          nodY += 10 * nodShape * q.head * smooth(0, 22, r[1]) * (1 - smooth(80, 390, r[1]))
      }
      if (cornerShape) {
        const a = corrections[corner][j],
          b = corrections[corner + 1][j]
        // Dampen local shifts inside the orbit. Moving the far eyelid by
        // the full measured residual folds it against the temple during
        // the transition from the intermediate horizontal capture.
        const amount = cornerShape * q.portrait * q.diagonalFit
        let x = a[0] + (b[0] - a[0]) * grin
        let y = a[1] + (b[1] - a[1]) * grin
        if (deeper) {
          const c = corrections[outer][j],
            d = corrections[outer + 1][j]
          x += deeper * q.lowerFace * (c[0] + (d[0] - c[0]) * grin - x)
          y += deeper * q.lowerFace * (c[1] + (d[1] - c[1]) * grin - y)
        }
        nodX += amount * x
        nodY += amount * y
      }
      const scale = 1 + 0.1 * p.approach
      const dest = measure ? neutralMouth[n] : world[j]
      dest[0] =
        X +
        (nodX * cr - nodY * sr) * scale +
        q.head * smooth(0, 310, Math.min(X, W - X)) * (scale * (px * cr - py * sr * crown) - px + p.x * 58)
      dest[1] =
        Y +
        (nodY * cr + nodX * sr) * scale +
        q.head * sides * smooth(0, 480, Math.min(Y, H - Y)) * (scale * (py * cr + px * sr) - py + p.y * 49)
      dest[2] = Z + q.nod * ca * back
    }
    if (measure) return
    settleLips(side, speakingSide * smooth(0.48, 0.92, t), cr, sr, 1 + 0.1 * p.approach, outer, angled)
    if (ready) {
      // The face lattice ends at 30°. HappyWan continues to 55°.
      // Only the interior splats need this additional rotation.
      const yaw = p.photographic ? clamp(p.yaw, -55, 55) : y
      const angle = (yaw - y) * rad * smooth(30, 43, Math.abs(yaw))
      const archTurn = angle ? { sin: Math.sin(angle), cosDelta: Math.cos(angle) - 1 } : null
      const transition = openSmile > 0 && openSmile < 1 ? openSmile : 0
      for (let i = 0; i < keys.length; i++) {
        if (peak[i] <= 0.0005) continue
        bindings[i].update(
          world,
          weights[i],
          i === laugh ? transition : i === 1 ? -transition : 0,
          archTurn,
        )
      }
    }
    return peak
  }
  for (const [key, yaw, smile] of [
    [15, -22.5, 1],
    [16, 22.5, 0],
    [17, -30, 1],
    [rightSmile, 30, 1],
    [rightMiddle, 22.5, 1],
  ]) {
    pose({ yaw, smile })
    corrections[key] = world.map((v, j) => v.map((x, d) => poses[key][j][d] - x))
  }
  // Remove the vertical nod in the 7.5-degree right vowel. Retain
  // its lateral parallax, without making the neutral mouth round.
  for (const [key, yaw, smile, jaw, round] of [
    [13, -7.5, 1, 0, 0],
    [14, 7.5, 0, 0.32, 1],
  ]) {
    pose({ yaw, smile, jaw, round })
    const nod = world[guides.indexOf(2)][1] - poses[key][guides.indexOf(2)][1]
    corrections[key] = world.map((v, j) =>
      v.map((x, d) => {
        const delta = poses[key][j][d] - x + (d === 1 ? nod : 0)
        return clamp(delta, -12, 12) * (key === 14 ? 1 - 0.7 * traits[j].core : 1)
      }),
    )
  }
  calibrated = true
  // Reframe the tilted shots at the camera's working distance. Preserve
  // foreshortening from the observed cheeks, eyes, jaw and nose while
  // removing translation of the actor and keeping the hair in frame.
  for (const [key, pitch, smile] of [
    [chinUp, -16, 0],
    [chinUp + 1, -16, 1],
    [chinDown, 16, 0],
    [chinDown + 1, 16, 1],
  ]) {
    pose({ pitch, smile })
    const frame = poses[key]
    const at = (id) => guides.indexOf(id)
    const shiftX = world[at(168)][0] - frame[at(168)][0]
    const upper = world[at(10)][1] - frame[at(10)][1]
    const lower = world[at(4)][1] - frame[at(4)][1] + (pitch < 0 ? -37 : 19)
    corrections[key] = world.map(([x, y], j) => {
      if (j >= guides.length && (j < guides.length + 10 || j > guides.length + 12)) return [0, 0]
      const shiftY = upper + (lower - upper) * smooth(428, 785, rest[j][1])
      return [clamp(frame[j][0] + shiftX - x, -27, 27), clamp(frame[j][1] + shiftY - y, -58, 58)]
    })
    // In a closed mouth the tracker can place the lower lip above
    // the upper one. Transfer only the common motion of the seam.
    if (!smile) {
      const upperLip = corrections[key][upperRow[3]]
      const lowerLip = corrections[key][lowerRow[3]]
      upperLip[1] = lowerLip[1] = (upperLip[1] + lowerLip[1]) * 0.5
    }
  }
  tilted = true
  // At each corner, register the observed cheek and eyelid motion to
  // the existing turn. The appearance of each vowel has its own binding.
  const samples = [{}, { smile: 1 }, { jaw: 0.23 }, { jaw: 0.55 }, { jaw: 0.93 }, { round: 1, jaw: 0.45 }]
  for (const { yaw, pitch, keys: names } of [...diagonalViews, ...lowProfiles]) {
    for (const [k, name] of names.entries()) {
      pose({ yaw, pitch, ...samples[k] })
      const { face, box } = manifest.poses[name]
      const { source, correction } = fitDiagonal(face, guides, world, yaw)
      const id = keys.indexOf(name)
      poses[id] = source
      bindings[id] = bind(source, box, { face, yaw, oral: k >= 2, deep: id >= turns[0] })
      if (k < 2) corrections[id] = correction
    }
  }
  ready = true
  const outline = world.slice(
    guides.length + surround.length,
    guides.length + surround.length + contour.length * 2,
  )
  return { bindings, pose, world, outline, neutralMouth, landmark: (id) => world[guides.indexOf(id)] }
}
