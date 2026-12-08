// Geometry shared by all stages. Units: mm, kg, s. World origin = robot axis 1 on the floor.
export const r1 = (v, d = 1) => Math.round(v * 10 ** d) / 10 ** d;

/** frame = {x,y,z,yaw(deg)}; p = [x,y,z] in frame -> world */
export function toWorld(frame, p) {
  const a = (frame.yaw || 0) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  return [frame.x + c * p[0] - s * p[1], frame.y + s * p[0] + c * p[1], frame.z + p[2]];
}
export const shoulder = (robot, base_h) => [0, 0, base_h + robot.shoulder_h_mm];

/**
 * Reach check for a tool-down TCP. The wrist centre sits gripper.height above the TCP.
 * Simplification (stated in the UI): envelope = spherical shell around the shoulder,
 * inner radius r_min, outer radius = datasheet reach reduced by the reach margin.
 */
export function reach(robot, base_h, gripperHeight, tcp, margin) {
  const s = shoulder(robot, base_h);
  const w = [tcp[0], tcp[1], tcp[2] + gripperHeight];
  const d = Math.hypot(w[0] - s[0], w[1] - s[1], w[2] - s[2]);
  const rmax = robot.reach_mm * (1 - margin);
  const ok = d <= rmax && d >= robot.r_min_mm;
  return { d: r1(d), rmax: r1(rmax), rmin: robot.r_min_mm, ok, slack: r1(Math.min(rmax - d, d - robot.r_min_mm)), wrist: w.map(v => r1(v)) };
}

export function inBox(p, box) {
  return p[0] >= box.xmin && p[0] <= box.xmax && p[1] >= box.ymin && p[1] <= box.ymax && p[2] >= box.zmin && p[2] <= box.zmax;
}

/** time for a rest-to-rest move over dist (mm) with speed limit v (m/s) and acceleration a (m/s2) */
export function moveTime(dist_mm, v, a) {
  const d = dist_mm / 1000;
  if (d <= 0) return 0;
  return d >= v * v / a ? d / v + v / a : 2 * Math.sqrt(d / a);
}
