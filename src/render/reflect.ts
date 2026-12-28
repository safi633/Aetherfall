/** Planar reflection shared by the pond and the gorge river (low resolution, rippled, faint). */
import * as T from "three";

const rt = new T.WebGLRenderTarget(384, 216, { type: T.HalfFloatType });
export const reflection = {
  uniforms: {
    uRefl: { value: rt.texture },
    uReflMat: { value: new T.Matrix4() },
  },
};
export const REFLECT_GLSL = `uniform sampler2D uRefl; uniform mat4 uReflMat;
vec3 reflectionAt(vec4 unused, vec2 ripple){
  vec4 c = uReflMat * vec4(vW, 1.0);
  return texture2D(uRefl, clamp(c.xy / max(c.w, 0.001) + ripple, 0.001, 0.999)).rgb;
}`;

const cam = new T.PerspectiveCamera();
const plane = new T.Plane(), clip = new T.Vector4(), q = new T.Vector4(), target = new T.Vector3(), up = new T.Vector3(0, 1, 0);

/** Render the scene mirrored about y = level, clipping away everything under the water. */
export function renderReflection(renderer: T.WebGLRenderer, scene: T.Scene, camera: T.PerspectiveCamera, level: number, hide: T.Object3D[], out = { target: rt, matrix: reflection.uniforms.uReflMat.value }) {
  if (camera.position.y < level + 0.2) return;
  camera.getWorldDirection(target).add(camera.position);
  cam.position.set(camera.position.x, 2 * level - camera.position.y, camera.position.z);
  cam.up.set(0, 1, 0).applyQuaternion(camera.quaternion);
  cam.up.y *= -1;
  cam.up.negate().reflect(up).negate();
  target.y = 2 * level - target.y;
  cam.lookAt(target);
  cam.far = camera.far;
  cam.updateMatrixWorld();
  cam.projectionMatrix.copy(camera.projectionMatrix);
  out.matrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);
  // oblique near plane
  plane.setFromNormalAndCoplanarPoint(up, target.set(0, level, 0)).applyMatrix4(cam.matrixWorldInverse);
  clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
  const p = cam.projectionMatrix.elements;
  q.set((Math.sign(clip.x) + p[8]) / p[0], (Math.sign(clip.y) + p[9]) / p[5], -1, (1 + p[10]) / p[14]);
  clip.multiplyScalar(2 / clip.dot(q));
  p[2] = clip.x;
  p[6] = clip.y;
  p[10] = clip.z + 1;
  p[14] = clip.w;
  const shown = hide.filter((o) => o.visible);
  shown.forEach((o) => (o.visible = false));
  const shadows = renderer.shadowMap.needsUpdate;
  renderer.shadowMap.needsUpdate = false;
  renderer.setRenderTarget(out.target);
  renderer.clear();
  renderer.render(scene, cam);
  renderer.setRenderTarget(null);
  renderer.shadowMap.needsUpdate = shadows;
  shown.forEach((o) => (o.visible = true));
}
