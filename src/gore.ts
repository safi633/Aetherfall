/** Pooled combat feedback: blood bursts, a capped set of ground decals, floating damage numbers. */
import * as T from "three";
import { Particles } from "./fx";

export function createGore(scene: T.Scene) {
  const blood = new Particles(scene, 220, false);
  const decalGeo = new T.CircleGeometry(1, 9).rotateX(-Math.PI / 2);
  const decals = Array.from({ length: 14 }, () => {
    const m = new T.Mesh(decalGeo, new T.MeshBasicMaterial({ color: 0x4a0608, transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 }));
    m.visible = false;
    scene.add(m);
    return { m, t: 0 };
  });
  const numbers = Array.from({ length: 10 }, () => {
    const c = document.createElement("canvas");
    c.width = 128;
    c.height = 64;
    const tex = new T.CanvasTexture(c);
    tex.colorSpace = T.SRGBColorSpace;
    const s = new T.Sprite(new T.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, fog: false }));
    s.scale.set(1.2, 0.6, 1);
    s.visible = false;
    s.renderOrder = 20;
    scene.add(s);
    return { s, c, tex, t: 0 };
  });
  let di = 0,
    ni = 0;
  return {
    enabled: true,
    spray(x: number, y: number, z: number, dx: number, dz: number, big: boolean) {
      if (!this.enabled) return;
      for (let i = 0; i < (big ? 46 : 16); i++)
        blood.emit(x, y, z, dx * 2.5 + (Math.random() - 0.5) * (big ? 7 : 4), Math.random() * (big ? 5 : 3), dz * 2.5 + (Math.random() - 0.5) * (big ? 7 : 4), 0.55, 0.1 + Math.random() * 0.1, i % 3 ? 0x8a0a10 : 0xc01822, 14, 0.6);
    },
    stain(x: number, y: number, z: number, size: number) {
      if (!this.enabled) return;
      const d = decals[di++ % decals.length];
      d.m.position.set(x, y + 0.035, z);
      d.m.scale.set(size, 1, size * (0.7 + Math.random() * 0.5));
      d.m.rotation.y = Math.random() * 6;
      d.m.visible = true;
      d.t = 14;
    },
    number(x: number, y: number, z: number, value: number, strong: boolean) {
      const n = numbers[ni++ % numbers.length];
      const g = n.c.getContext("2d")!;
      g.clearRect(0, 0, 128, 64);
      g.font = `800 ${strong ? 48 : 40}px Cinzel, Georgia, serif`;
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.lineWidth = 7;
      g.strokeStyle = "#1a0c08";
      g.strokeText(String(Math.round(value)), 64, 32);
      g.fillStyle = strong ? "#ffc53d" : "#ffffff";
      g.fillText(String(Math.round(value)), 64, 32);
      n.tex.needsUpdate = true;
      n.s.position.set(x + (Math.random() - 0.5) * 0.5, y, z + (Math.random() - 0.5) * 0.5);
      n.s.visible = true;
      n.t = 0.85;
    },
    update(dt: number) {
      blood.update(dt);
      for (const d of decals)
        if (d.m.visible) {
          d.t -= dt;
          (d.m.material as T.MeshBasicMaterial).opacity = Math.max(0, Math.min(1, d.t / 5)) * 0.7;
          if (d.t <= 0) d.m.visible = false;
        }
      for (const n of numbers)
        if (n.s.visible) {
          n.t -= dt;
          n.s.position.y += dt * 1.3;
          (n.s.material as T.SpriteMaterial).opacity = Math.min(1, n.t * 3);
          if (n.t <= 0) n.s.visible = false;
        }
    },
    clear() {
      decals.forEach((d) => (d.m.visible = false));
      numbers.forEach((n) => (n.s.visible = false));
    },
    dispose() {
      blood.dispose();
      numbers.forEach((n) => (n.tex.dispose(), n.s.material.dispose()));
    },
  };
}
