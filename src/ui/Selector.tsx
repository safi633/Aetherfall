/** Character selector with a rotating 3D preview. Mouse, touch and keyboard. */
import { useEffect, useRef, useState } from "react";
import * as T from "three";
import { Animator, calm } from "../anim";
import { HEROES, heroRig, type HeroId } from "../heroes";

export function Selector({ initial, confirmLabel, onSelect, onBack }: { initial: HeroId; confirmLabel: string; onSelect: (h: HeroId) => void; onBack: () => void }) {
  const [index, setIndex] = useState(() => Math.max(0, HEROES.findIndex((h) => h.id === initial)));
  const canvas = useRef<HTMLCanvasElement>(null);
  const current = useRef(index);
  current.current = index;
  const spin = useRef({ angle: 0.45, drag: null as number | null });
  const move = (d: number) => setIndex((i) => (i + d + HEROES.length) % HEROES.length);
  const handlers = useRef({ onSelect, onBack });
  if (import.meta.env.MODE === "test") (window as unknown as { __spin: unknown }).__spin = spin.current;
  handlers.current = { onSelect, onBack };

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.code === "ArrowLeft" || e.code === "KeyA") move(-1);
      else if (e.code === "ArrowRight" || e.code === "KeyD") move(1);
      else if (e.code === "Enter" || e.code === "Space") handlers.current.onSelect(HEROES[current.current].id);
      else if (e.code === "Escape" || e.code === "Backspace") handlers.current.onBack();
      else return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    // delay so the key that opened the selector does not also confirm it
    const id = setTimeout(() => addEventListener("keydown", key, true), 80);
    return () => {
      clearTimeout(id);
      removeEventListener("keydown", key, true);
    };
  }, []);

  useEffect(() => {
    const el = canvas.current!;
    let renderer: T.WebGLRenderer;
    try {
      renderer = new T.WebGLRenderer({ canvas: el, antialias: true, alpha: true });
    } catch {
      return;
    }
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    const scene = new T.Scene();
    const camera = new T.PerspectiveCamera(32, 1, 0.1, 30);
    camera.position.set(0, 1.25, -5.1);
    camera.lookAt(0, 0.98, 0);
    const sun = new T.DirectionalLight(0xfff0dc, 3);
    sun.position.set(-3, 4, -4);
    const rim = new T.DirectionalLight(0x8fb4ff, 2);
    rim.position.set(3, 2, 3);
    scene.add(sun, rim, new T.HemisphereLight(0xcfe0ff, 0x6a5a48, 1.6));
    const stand = new T.Mesh(new T.CylinderGeometry(0.75, 0.85, 0.12, 10), new T.MeshStandardMaterial({ color: 0x555a66, flatShading: true }));
    stand.position.y = -0.08;
    scene.add(stand);
    let shown = -1,
      rig: ReturnType<typeof heroRig> | null = null,
      anim: Animator | null = null,
      raf = 0,
      last = performance.now();
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const dt = Math.max(0, Math.min(0.1, (now - last) / 1000));
      last = now;
      if (shown !== current.current) {
        shown = current.current;
        rig?.dispose();
        rig = heroRig(scene, HEROES[shown].id);
        anim = new Animator(rig);
      }
      const w = el.clientWidth,
        h = el.clientHeight;
      if (el.width !== Math.floor(w * renderer.getPixelRatio())) {
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
      }
      if (spin.current.drag === null) spin.current.angle += dt * 0.55;
      anim!.update(dt, calm());
      rig!.body.rotation.y = spin.current.angle;
      renderer.render(scene, camera);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      rig?.dispose();
      stand.geometry.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    };
  }, []);

  const hero = HEROES[index];
  return (
    <div className="screen">
      <section className="glass panel selector" role="dialog" aria-label="Choose your character">
        <canvas
          ref={canvas}
          className="preview"
          onPointerDown={(e) => {
            spin.current.drag = e.clientX;
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            if (spin.current.drag === null) return;
            spin.current.angle += (e.clientX - spin.current.drag) * 0.012;
            spin.current.drag = e.clientX;
          }}
          onPointerUp={() => (spin.current.drag = null)}
          onPointerCancel={() => (spin.current.drag = null)}
        />
        <div className="pick">
          <h2>Choose Character</h2>
          <div className="seg">
            <button className="btn small" aria-label="Previous character" onClick={() => move(-1)}>Previous</button>
            <output data-hero={hero.id}>{hero.name}</output>
            <button className="btn small" aria-label="Next character" onClick={() => move(1)}>Next</button>
          </div>
          <p>{hero.blurb}</p>
          <small>All heroes share the same abilities. Drag to turn.</small>
          <div className="seg end">
            <button className="btn" onClick={onBack}>Back</button>
            <button className="btn primary" onClick={() => onSelect(hero.id)}>{confirmLabel}</button>
          </div>
        </div>
      </section>
    </div>
  );
}
