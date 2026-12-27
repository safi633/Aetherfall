/** Soft warm glows at every window, doorway and lamp, visible from far away at night. */
import * as T from "three";

export function createHalos(scene: T.Scene, points: T.Vector3[]) {
  const g = new T.BufferGeometry().setFromPoints(points);
  const uniforms = { uNight: { value: 0 }, uScale: { value: 400 } };
  const mat = new T.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    vertexShader: `uniform float uScale; varying float vF;
      void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp(uScale * 2.4 / -mv.z, 3.0, 90.0); vF = exp(-pow(-mv.z * 0.0026, 2.0)); }`,
    fragmentShader: `uniform float uNight; varying float vF;
      void main(){ float d = length(gl_PointCoord - 0.5) * 2.0; float a = pow(max(1.0 - d, 0.0), 2.2);
        gl_FragColor = vec4(vec3(1.0, 0.55, 0.18) * 1.5, a * uNight * vF * 0.75);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const pts = new T.Points(g, mat);
  pts.frustumCulled = false;
  scene.add(pts);
  return {
    update(night: number, scale: number) {
      uniforms.uNight.value = night;
      uniforms.uScale.value = scale;
      pts.visible = night > 0.02;
    },
    dispose() {
      g.dispose();
      mat.dispose();
    },
  };
}
