import { Vector3, MathUtils } from 'three'

const { smoothstep } = MathUtils
const upper = 608,
  lower = 568

// Work in jacket space. The two bone lengths put the elbow on a circle.
// Steer around it with the measured upper arm, keeping the wrist fixed.
export function createArm() {
  const shoulder = new Vector3(),
    elbow = new Vector3()
  const axis = new Vector3(),
    guide = new Vector3()
  const observed = new Vector3(),
    cross = new Vector3()
  function solve(wrist, side, lift, hint) {
    const wide = smoothstep(side * (wrist.x - 14), 440, 910)
    shoulder.set(14 + side * (428 + 21 * wide), -404 + 44 * lift + 16 * wide, 12 + 13 * lift)
    axis.subVectors(wrist, shoulder)
    // Ease into full reach. A hard stop at a straight elbow makes its
    // position jump as the hand re-enters the usable camera area.
    const distance = Math.max(axis.length(), upper - lower + 2)
    const start = upper + lower - 96
    const span = distance <= start ? distance : start + 94 * (1 - Math.exp((start - distance) / 94))
    if (axis.lengthSq() === 0) axis.set(0, 0, 1)
    else axis.normalize()
    wrist.copy(shoulder).addScaledVector(axis, span)
    const center = (span * span + upper * upper - lower * lower) / (2 * span)
    const radius = Math.sqrt(Math.max(0, upper * upper - center * center))
    guide.set(side * (0.43 + 0.06 * wide), -1, -0.25 + 0.57 * smoothstep(wrist.y, -590, -10))
    guide.addScaledVector(axis, -guide.dot(axis)).normalize()
    if (hint?.weight > 0) {
      observed.copy(hint.direction)
      observed.addScaledVector(axis, -observed.dot(axis))
      const trust = hint.weight * smoothstep(observed.length(), 0.08, 0.38)
      observed.normalize()
      const cosine = guide.dot(observed)
      const angle = Math.atan2(cross.crossVectors(guide, observed).dot(axis), cosine)
      // A reversed plane is usually an occluded arm. Ease back to the
      // anatomical guide instead of flipping through the ribcage.
      guide.applyAxisAngle(
        axis,
        MathUtils.clamp(angle, -1.17, 1.17) * trust * smoothstep(cosine, -0.94, -0.46),
      )
    }
    elbow.copy(shoulder).addScaledVector(axis, center).addScaledVector(guide, radius)
  }
  // When only the elbow is visible, the cuff continues down out of view.
  // Keep the upper sleeve attached even when the fingers are cropped.
  function hanging(wrist, side, hint, lift) {
    shoulder.set(14 + 428 * side, -404 + 44 * lift, 12 + 13 * lift)
    guide
      .set(side * 0.09, -1, 0.04)
      .lerp(hint.direction, lift)
      .normalize()
    elbow.copy(shoulder).addScaledVector(guide, upper)
    axis.set(side * 0.16, -1, 0.25).normalize()
    wrist.copy(elbow).addScaledVector(axis, lower)
  }
  return { shoulder, elbow, solve, hanging }
}
