import * as THREE from 'three'

const { atan2, cos, hypot, sin, abs, sign, tanh } = Math

// Approach the corner of the eye progressively. A hard stop makes the
// iris stick to the canthus for the last part of a large head turn.
function limit(angle, start, end) {
  if (abs(angle) <= start) return angle
  return sign(angle) * (start + (end - start) * tanh((abs(angle) - start) / (end - start)))
}

// Construct one fixation in the mirror, then aim each globe from its own
// centre. Both eyes still meet at the same depth when the head rolls.
export function createFixation(eyes, pivot) {
  const fromPivot = new THREE.Vector3()
    .lerpVectors(eyes[0].position, eyes[1].position, 0.5)
    .sub(pivot.position)
  const inverse = new THREE.Quaternion()
  const direction = new THREE.Vector3(),
    target = new THREE.Vector3()
  const angles = eyes.map(() => ({ yaw: 0, pitch: 0 }))
  function aim(p, tracked, rehearsing, walk) {
    const { y: yaw, x: pitch } = pivot.rotation
    const range = 3690 - 740 * (p.approach ?? 0)
    // The detector measures gaze relative to the turned face. Untracked
    // turns keep attending to the reflection. The rehearsal also has
    // deliberate glances towards the door and the assistant.
    // Keep the silent performance's landmarks still in mirror space,
    // including when the coach looks up before lifting his chin.
    const intent = tracked ? 0 : (p.intent ?? 0)
    const free = rehearsing ? 0 : 1 - intent
    const horizontal =
      yaw * (tracked ? 0.74 : 0.11 * free) +
      p.gazeX * (tracked ? 0.405 : rehearsing ? 0.66 : 0.44) +
      walk * 0.41
    const vertical = pitch * (tracked ? 0.83 : 0.25 * free) + p.gazeY * (0.295 + 0.085 * intent) - 0.027
    inverse.copy(pivot.quaternion).invert()
    target
      .set(sin(horizontal) * cos(vertical), -sin(vertical), cos(horizontal) * cos(vertical))
      .multiplyScalar(range)
      .add(fromPivot)
      .applyQuaternion(inverse)
      .sub(fromPivot)
    const azimuth = limit(atan2(target.x, target.z), 0.34, 0.55)
    const elevation = limit(atan2(-target.y, hypot(target.x, target.z)), 0.21, 0.34)
    direction.set(sin(azimuth) * cos(elevation), -sin(elevation), cos(azimuth) * cos(elevation))
    const distance = target.length()
    target.copy(direction).multiplyScalar(distance).add(fromPivot).add(pivot.position)
    direction.applyQuaternion(pivot.quaternion)
    for (let i = 0; i < eyes.length; ++i) {
      const origin = eyes[i].position
      const x = target.x - origin.x,
        y = target.y - origin.y,
        z = target.z - origin.z
      angles[i].yaw = atan2(x, z)
      angles[i].pitch = atan2(-y, hypot(x, z))
    }
    return elevation
  }
  return { aim, angles, direction }
}
