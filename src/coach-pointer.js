// Head and framing follow main's damped pointer. Aim the eyes at the
// undamped target so followPose can give a glance its own faster response.
// The signs here are mirror coordinates, with positive pitch looking down.
export function pointerPose(gaze, pointer, age) {
  const yaw = gaze.x * 0.72
  const pitch = gaze.y * 0.31
  // Break fixation just before the head starts returning at 2.5 seconds.
  // New pointer input resets age immediately, even partway through a turn.
  const t = Math.min(1, Math.max(0, (age - 2.28) / 0.18))
  const hold = 1 - t * t * (3 - 2 * t)

  // Invert the untracked angle mix in createFixation. As the head catches
  // up, the eyes counter-rotate to keep the target still in the room.
  // coach.js scales yaw by 1.15 before the solver sees it.
  const horizontal = 0.43 * pointer.x * hold - 0.11 * 1.15 * yaw
  const vertical = 0.236 * pointer.y * hold - 0.25 * pitch
  return {
    x: gaze.x * 0.47,
    y: gaze.y * 0.42,
    yaw,
    pitch,
    roll: -gaze.x * 0.032,
    gazeX: Math.max(-1, Math.min(1, horizontal / 0.44)),
    gazeY: Math.max(-1, Math.min(1, vertical / 0.295)),
  }
}
