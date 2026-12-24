// The samples form a path through angle space, not a rectangular grid.
// Keep temporal neighbours together even where the path crosses itself.
const unit = (x) => Math.max(0, Math.min(1, x))
function smooth(x) {
  const t = unit(x)
  return t * t * (3 - 2 * t)
}
function median(values) {
  const sorted = values.filter((v) => v > 0).sort((a, b) => a - b)
  return sorted[Math.floor((sorted.length - 1) / 2)] ?? 1
}

// Ease only near the two ends. A full smoothstep on a long, sparse
// segment noticeably changes the angle of the reconstructed head.
function ease(t) {
  const d = Math.min(t, 1 - t)
  const inset = d * (1 - unit(d / 0.15)) ** 2
  return t < 0.5 ? t - inset : t + inset
}

export function createSweepSampler(rows) {
  if (!rows.length) throw new RangeError('El barrido necesita al menos una pose.')
  const lengths = [],
    intervals = [],
    arc = [0]
  let up = -1,
    down = -1
  const height = (i, sign) => sign * rows[i].pitch - 0.6 * Math.abs(rows[i].yaw)
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i - 1],
      b = rows[i]
    const length = Math.hypot(b.yaw - a.yaw, b.pitch - a.pitch)
    lengths.push(length)
    intervals.push(b.frame - a.frame)
    arc.push(arc[i - 1] + length)
  }

  // Split cuts and missed detections. An isolated bad measurement in
  // the middle of an otherwise good take must not become a new branch.
  const maxStep = Math.min(24, Math.max(10, 3.5 * median(lengths)))
  const maxInterval = Math.max(3, 3 * median(intervals))
  const edges = []
  let section = 0
  for (let i = 0; i < lengths.length; i++) {
    if (lengths[i] > maxStep || intervals[i] > maxInterval || intervals[i] <= 0) {
      section++
      continue
    }
    const a = rows[i],
      b = rows[i + 1]
    // Only a connected observation can define a turning point of the nod.
    for (const k of [i, i + 1]) {
      if (up < 0 || height(k, 1) > height(up, 1)) up = k
      if (down < 0 || height(k, -1) > height(down, -1)) down = k
    }
    edges.push({
      a: i,
      b: i + 1,
      section,
      x: a.yaw,
      y: a.pitch,
      dx: b.yaw - a.yaw,
      dy: b.pitch - a.pitch,
      length: lengths[i],
    })
  }
  // A cut can isolate either reference profile. Keep that endpoint as
  // its own point, never a bridge over the gap. Interior singletons
  // remain excluded even if the entire take consists of cuts.
  function endpoint(i, section) {
    const { yaw, pitch } = rows[i]
    return { a: i, b: i, section, x: yaw, y: pitch, dx: 0, dy: 0, length: 0 }
  }
  const lastIndex = rows.length - 1
  if (edges[0]?.a !== 0) edges.unshift(endpoint(0, 0))
  if (edges.at(-1).b !== lastIndex) edges.push(endpoint(lastIndex, section))

  // The downward pass is the only one that can cover both signs of
  // pitch without changing branch at the frontal pose. Prefer it within
  // a small angular tolerance if the clip actually contains that nod.
  const nod = up < down && height(up, 1) > 4 && height(down, -1) > 4
  // At a brief reversal along a profile, retain the continuous pass
  // arriving from that side. Reset this preference at every cut.
  const retreat = new Float64Array(rows.length)
  for (const side of [-1, 1]) {
    let last = -1,
      limit = -Infinity
    for (let j = 0; j < edges.length; j++) {
      const e = edges[side < 0 ? j : edges.length - 1 - j]
      if (e.section !== last) limit = -Infinity
      last = e.section
      for (const k of side < 0 ? [e.a, e.b] : [e.b, e.a]) {
        if (nod && (side < 0 ? k >= up : k <= down)) continue
        if (!nod && side * rows[k].yaw < 0) continue
        const value = -side * rows[k].yaw
        limit = Math.max(limit, value)
        retreat[k] = 1.4 * smooth((limit - value) / 3)
      }
    }
  }
  return function sample(yaw, pitch) {
    let best
    for (const edge of edges) {
      const { x, y, dx, dy, length } = edge
      const u = length ? unit(((yaw - x) * dx + (pitch - y) * dy) / (length * length)) : 0
      edge.t = ease(u)
      edge.px = x + edge.t * dx
      edge.py = y + edge.t * dy
      edge.arc = arc[edge.a] + edge.t * length
      edge.error = Math.hypot(yaw - edge.px, pitch - edge.py)
      const outside = nod ? Math.max(0, arc[up] - edge.arc, edge.arc - arc[down]) : 0
      const reverse = retreat[edge.a] * (1 - edge.t) + retreat[edge.b] * edge.t
      edge.score = edge.error + 1.8 * smooth(outside / 7) + reverse
      if (!best || edge.score < best.score) best = edge
    }
    // A distant part of the take can pass through the same angle. Fade
    // to the underlying field across an ambiguous change of branch.
    // Consecutive segments of a normal turn never need this attenuation.
    let certainty = 1
    for (const edge of edges) {
      if (edge === best || edge.score - best.score >= 1) continue
      const detour = Math.abs(edge.arc - best.arc) - Math.hypot(edge.px - best.px, edge.py - best.py)
      const separate = edge.section !== best.section ? 1 : smooth((detour - 4) / 8)
      certainty = Math.min(certainty, 1 - separate * (1 - smooth(edge.score - best.score)))
    }
    const { a, b, t, error } = best
    const weight = certainty * (1 - smooth((error - 2) / 12))
    return { a, b, t, weight, error }
  }
}
