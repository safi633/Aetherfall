/**
 * computeVertexNormals for meshes rebuilt every frame (cape, sails, kraken arms). Same area-weighted
 * result, but it works on the typed arrays directly: three.js goes through the shared attribute
 * accessors, which allocate a boxed number per read once the scenery uses integer attributes.
 */
import type * as T from "three";

export function fastNormals(g: T.BufferGeometry) {
  const pa = g.attributes.position as T.BufferAttribute,
    na = g.attributes.normal as T.BufferAttribute | undefined;
  const p = pa.array,
    index = g.index?.array;
  if (!na || !index || !(p instanceof Float32Array) || !(na.array instanceof Float32Array) || pa.itemSize !== 3 || "data" in pa) {
    g.computeVertexNormals();
    return;
  }
  const n = na.array;
  n.fill(0);
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i] * 3,
      b = index[i + 1] * 3,
      c = index[i + 2] * 3;
    const cbx = p[c] - p[b], cby = p[c + 1] - p[b + 1], cbz = p[c + 2] - p[b + 2];
    const abx = p[a] - p[b], aby = p[a + 1] - p[b + 1], abz = p[a + 2] - p[b + 2];
    const x = cby * abz - cbz * aby,
      y = cbz * abx - cbx * abz,
      z = cbx * aby - cby * abx;
    n[a] += x; n[a + 1] += y; n[a + 2] += z;
    n[b] += x; n[b + 1] += y; n[b + 2] += z;
    n[c] += x; n[c + 1] += y; n[c + 2] += z;
  }
  for (let i = 0; i < n.length; i += 3) {
    const x = n[i], y = n[i + 1], z = n[i + 2];
    const k = 1 / (Math.sqrt(x * x + y * y + z * z) || 1);
    n[i] = x * k;
    n[i + 1] = y * k;
    n[i + 2] = z * k;
  }
  na.needsUpdate = true;
}
