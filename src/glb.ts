/**
 * Loader for the reduced copies of the supplied GLB models (quantised geometry plus
 * their own textures). Everything is inlined, so no network fetch or CSP change is needed.
 */
import * as T from "three";

export type Model = { min: number[]; max: number[]; wide: boolean; p: string; n: string; u: string; i: string; color: string; normal: string };

const bytes = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)).buffer;

function texture(b64: string, srgb: boolean) {
  const img = new Image();
  const tex = new T.Texture(img);
  tex.flipY = false;
  tex.anisotropy = 4;
  if (srgb) tex.colorSpace = T.SRGBColorSpace;
  img.onload = () => {
    tex.dispose();
    tex.needsUpdate = true;
  };
  img.src = "data:image/jpeg;base64," + b64;
  return tex;
}

export function loadModel(m: Model) {
  const q = new Uint16Array(bytes(m.p)),
    pos = new Float32Array(q.length);
  for (let i = 0; i < q.length; i++) pos[i] = m.min[i % 3] + (q[i] / 65535) * (m.max[i % 3] - m.min[i % 3]);
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.BufferAttribute(pos, 3));
  g.setAttribute("normal", new T.BufferAttribute(new Int8Array(bytes(m.n)), 3, true));
  g.setAttribute("uv", new T.BufferAttribute(new Uint16Array(bytes(m.u)), 2, true));
  g.setIndex(new T.BufferAttribute(m.wide ? new Uint32Array(bytes(m.i)) : new Uint16Array(bytes(m.i)), 1));
  const material = new T.MeshStandardMaterial({ map: texture(m.color, true), normalMap: texture(m.normal, false), roughness: 0.72, metalness: 0.08 });
  return { geometry: g, material };
}
