// The face model tracks lip edges. A protruding tongue covers the centre
// of the lower lip and can extend past its edge. Sample that narrow band
// in a small, roll-corrected crop. Compare with both corners and the chin
// in this frame rather than looking for a particular person's skin tone.
const unit = (n) => Math.min(1, Math.max(0, n))
const size = 40,
  span = 32,
  top = 7

export function protrusion(pixels, lip) {
  const edge = Math.round(lip)
  if (!(edge >= 13 && edge <= 30)) return 0
  function redness(x, y, n) {
    let r = 0,
      g = 0,
      b = 0
    for (let i = x - n; i <= x + n; i++) {
      const k = 4 * (y * size + i)
      r += pixels[k]
      g += pixels[k + 1]
      b += pixels[k + 2]
    }
    // Exclude the unlit cavity, specular highlights and teeth.
    const bright = r / (2 * n + 1)
    return unit((bright - 42) / 38) * Math.max(0, (r - g - 0.22 * Math.max(0, g - b)) / Math.max(1, r))
  }
  const base = (redness(20, edge + 6, 5) + redness(20, edge + 7, 5)) / 2
  let run = 0,
    score = 0
  for (let y = edge - 5; y <= edge + 3; y++) {
    const sides = 0.5 * (redness(10, y, 2) + redness(30, y, 2))
    const middle = 0.5 * (redness(18, y, 1) + redness(22, y, 1))
    const evidence =
      unit((middle - sides - 0.058) * 11) * unit((middle - base - 0.09) * 10) * unit((middle - 0.19) * 9)
    // The tip occupies adjacent scan lines. One noisy row or the
    // thin red boundary of the lip is insufficient.
    run = evidence + run * unit(evidence * 2)
    score = Math.max(score, run * unit((y - edge + 5) * 0.28))
  }
  return unit((score - 1.6) * 0.62)
}

export function createTongueTracking() {
  let ctx,
    failed = false,
    streak = 0,
    last = -Infinity,
    value = 0
  return (video, face, p, now) => {
    if (failed || !face || Math.abs(p.yaw) > 0.62 || p.jaw < 0.12 || p.mouthClose > 0.78) {
      streak = 0
      return (value = 0)
    }
    if (now - last < 55) return value
    if (now - last > 220) streak = 0
    last = now
    const w = video.videoWidth,
      h = video.videoHeight
    const a = face[61],
      b = face[291],
      anchor = face[13]
    const dx = (b.x - a.x) * w,
      dy = (b.y - a.y) * h
    const width = Math.hypot(dx, dy)
    if (!(width >= 22)) {
      streak = 0
      return (value = 0)
    }
    const x = anchor.x * w,
      y = anchor.y * h
    const edge = top + (span * ((face[17].y * h - y) * dx - (face[17].x * w - x) * dy)) / (width * width)
    try {
      if (!ctx) {
        const canvas = document.createElement('canvas')
        canvas.width = canvas.height = size
        ctx = canvas.getContext('2d', { willReadFrequently: true })
      }
      ctx.setTransform(1, 0, 0, 1, size / 2, top)
      ctx.scale(span / width, span / width)
      ctx.rotate(-Math.atan2(dy, dx))
      ctx.translate(-x, -y)
      ctx.drawImage(video, 0, 0)
      const confidence = protrusion(ctx.getImageData(0, 0, size, size).data, edge)
      ctx.resetTransform()
      ctx.clearRect(0, 0, size, size)
      streak = confidence > 0.48 ? streak + 1 : 0
      value = streak >= 2 ? 0.75 + 0.25 * confidence : 0
    } catch {
      failed = true
      value = 0
    }
    return value
  }
}
