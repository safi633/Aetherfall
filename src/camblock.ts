/** Camera-only obstacles for what the physics colliders do not cover: big creatures, ships,
 *  boulders and tree crowns. Spheres against one ray; nothing is allocated per frame. */

type P = { x: number; y: number; z: number };

export function createCamBlock() {
  let ox = 0, oy = 0, oz = 0, dx = 0, dy = 0, dz = 0, free = 0;
  return {
    /** Ray from the camera pivot (o) backwards along the unit direction (d). */
    begin(o: P, ux: number, uy: number, uz: number, want: number) {
      ox = o.x; oy = o.y; oz = o.z;
      dx = ux; dy = uy; dz = uz;
      free = want;
    },
    /** `endOnly`: pull in only if the camera would end up inside (foliage passing between is fine). */
    sphere(cx: number, cy: number, cz: number, r: number, endOnly = false) {
      const x = ox - cx, y = oy - cy, z = oz - cz;
      const b = x * dx + y * dy + z * dz;
      const c = x * x + y * y + z * z - r * r;
      if (c <= 0) return; // the hero is already inside: pulling in would not help
      const disc = b * b - c;
      if (disc < 0) return;
      const root = Math.sqrt(disc), t = -b - root;
      if (t <= 0 || t >= free) return;
      if (endOnly && free > -b + root) return; // camera is beyond the far side
      free = t;
    },
    distance: () => free,
  };
}
