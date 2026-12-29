/** Normals and colours of static scenery as 16-bit integers: half the bytes, no visible difference. */
import * as T from "three";

// shared across calls: attributes used by many geometries (the terrain tiles) must be packed once, not once per user
const done = new WeakMap<T.BufferAttribute, T.BufferAttribute | null>();

export function compactStatic(root: T.Object3D) {
  let saved = 0;
  const pack = (a: T.BufferAttribute, signed: boolean) => {
    let out = done.get(a);
    if (out !== undefined) return out;
    out = null;
    const src = a.array;
    if (src instanceof Float32Array && a.usage === T.StaticDrawUsage) {
      const dst = signed ? new Int16Array(src.length) : new Uint16Array(src.length);
      const scale = signed ? 32767 : 65535,
        lowest = signed ? -1.0001 : 0;
      let ok = true;
      for (let i = 0; i < src.length; i++) {
        const v = src[i];
        if (v < lowest || v > 1.0001) { ok = false; break; } // HDR glow colours stay as floats
        dst[i] = Math.round(Math.min(1, v) * scale);
      }
      if (ok) {
        out = new T.BufferAttribute(dst, a.itemSize, true);
        saved += src.byteLength - dst.byteLength;
      }
    }
    done.set(a, out);
    return out;
  };
  root.traverse((o) => {
    const m = o as T.Mesh;
    if (!m.isMesh || (o as T.SkinnedMesh).isSkinnedMesh || m.userData.dynamic) return;
    const g = m.geometry;
    for (const [name, signed] of [["normal", true], ["color", false]] as const) {
      const a = g.attributes[name] as T.BufferAttribute | undefined;
      const b = a && pack(a, signed);
      if (b) g.setAttribute(name, b);
    }
  });
  return saved;
}
