// GNM OpenXR vertex IDs, corresponding landmarks, confidence and side.
// Keep the order of the first nine points shared with the portrait.
export const sweepAnchors = [
  [[12319], [168], 1.4, 0],
  [[7286, 7310], [468], 1, -1],
  [[1158, 1182], [473], 1, 1],
  [[12296], [4], 1.18, 0],
  [[12282, 12280], [13, 14], 1, 0],
  [[12346], [152], 0.46, 0],
  [[12352], [10], 0.46, 0],
  [[11283], [61], 0.75, -1],
  [[5155], [291], 0.75, 1],
  [[7426], [33], 0.6, -1],
  [[1298], [263], 0.6, 1],
  [[7381], [133], 0.34, -1],
  [[1253], [362], 0.34, 1],
  [[9756], [98], 0.67, -1],
  [[3628], [327], 0.67, 1],
  [[9121], [234], 0.26, -1],
  [[2993], [454], 0.26, 1],
  [[12260], [199], 0.56, 0],
]
export const cell = [768, 960]
export const columns = 4
export const perSheet = 16
export const maxFrames = 48

export function measureFrame(row) {
  const points = sweepAnchors.map(([, ids]) =>
    [0, 1].map((axis) => ids.reduce((n, id) => n + row.face[id][axis], 0) / ids.length),
  )
  return { frame: row.frame, yaw: row.yaw, pitch: row.pitch, roll: row.roll, points }
}

// Keep temporal order. Select by greatest deviation from the piecewise
// path as well as arc length, retaining the turning points of the nod.
export function keyFrames(rows, limit = maxFrames) {
  if (rows.length <= limit) return rows.slice()
  const chosen = [0, rows.length - 1]
  while (chosen.length < limit) {
    let best = -1,
      at
    for (let k = 1; k < chosen.length; k++) {
      const start = chosen[k - 1],
        end = chosen[k]
      const a = rows[start],
        b = rows[end]
      for (let i = start + 1; i < end; i++) {
        const value = rows[i],
          t = (value.frame - a.frame) / (b.frame - a.frame)
        const d = Math.hypot(
          value.yaw - (a.yaw + t * (b.yaw - a.yaw)),
          value.pitch - (a.pitch + t * (b.pitch - a.pitch)),
        )
        const spread = Math.min(
          Math.hypot(value.yaw - a.yaw, value.pitch - a.pitch),
          Math.hypot(value.yaw - b.yaw, value.pitch - b.pitch),
        )
        const score = d * 0.47 + spread + 0.08 * Math.min(i - start, end - i)
        if (score > best) {
          best = score
          at = i
        }
      }
    }
    chosen.push(at)
    chosen.sort((a, b) => a - b)
  }
  return chosen.map((i) => rows[i])
}
