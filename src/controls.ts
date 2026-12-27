/** Keyboard and mouse: translates rebindable physical inputs into game actions. */
import type { Bind, Settings } from "./settings";
import type { Input } from "./world";

export type ControlHooks = {
  settings: () => Settings;
  playing: () => boolean;
  onMap: () => void;
  onPause: () => void;
  onFree: (free: boolean) => void;
  onLockLost: () => void;
};

export function attachControls(canvas: HTMLCanvasElement, input: Input, h: ControlHooks) {
  let free = false; // Alt held: cursor released to click the HUD
  let drag: { x: number; y: number; moved: number } | null = null;
  const locked = () => document.pointerLockElement === canvas;
  const lock = () => {
    if (locked() || matchMedia("(pointer: coarse)").matches) return;
    try {
      (canvas.requestPointerLock() as unknown as Promise<void> | undefined)?.catch?.(() => {});
    } catch {
      /* drag-to-look fallback stays available */
    }
  };
  const actionFor = (code: string): Bind | undefined => {
    const b = h.settings().bindings;
    return (Object.keys(b) as Bind[]).find((k) => b[k] === code || (b[k] === "ShiftLeft" && code === "ShiftRight"));
  };
  const press = (a: Bind) => {
    if (a === "map") return h.onMap();
    if (a === "sprint" && h.settings().sprintToggle) {
      input.held.has("sprint") ? input.held.delete("sprint") : input.held.add("sprint");
      return;
    }
    input.held.add(a);
    input.pressed.add(a);
  };
  const release = (a: Bind) => {
    if (a === "map" || (a === "sprint" && h.settings().sprintToggle)) return;
    input.held.delete(a);
  };
  const clear = () => {
    input.held.clear();
    input.pressed.clear();
    input.dx = input.dy = input.turn = input.tilt = 0;
    drag = null;
  };
  const look = (dx: number, dy: number, k: number) => {
    const s = h.settings();
    input.turn += dx * k * s.sens;
    input.tilt += dy * k * 0.9 * s.sens * (s.invertY ? -1 : 1);
  };

  const keydown = (e: KeyboardEvent) => {
    if (e.code === "AltLeft" || e.code === "AltRight") {
      e.preventDefault();
      if (!free && h.playing()) {
        free = true;
        clear();
        h.onFree(true);
        if (locked()) document.exitPointerLock();
      }
      return;
    }
    if (e.code === "Escape" || e.code === "KeyP") {
      e.preventDefault();
      if (!e.repeat) h.onPause();
      return;
    }
    const a = actionFor(e.code);
    if (a === "map") {
      e.preventDefault();
      if (!e.repeat) h.onMap();
      return;
    }
    if (!h.playing()) return;
    if (a || e.code.startsWith("Arrow") || e.code === "Tab") e.preventDefault();
    if (a && !e.repeat) press(a);
  };
  const keyup = (e: KeyboardEvent) => {
    if (e.code === "AltLeft" || e.code === "AltRight") {
      e.preventDefault();
      if (free) {
        free = false;
        h.onFree(false);
        if (h.playing()) lock();
      }
      return;
    }
    const a = actionFor(e.code);
    if (a) release(a);
  };
  const mousedown = (e: MouseEvent) => {
    if (!h.playing() || free) return;
    const a = actionFor("Mouse" + e.button);
    if (locked()) {
      if (a) press(a);
      return;
    }
    lock();
    drag = { x: e.clientX, y: e.clientY, moved: 0 }; // works even if pointer lock is refused
  };
  const mouseup = (e: MouseEvent) => {
    const a = actionFor("Mouse" + e.button);
    if (a) release(a);
    if (drag && !locked() && drag.moved < 6 && a && h.playing()) input.pressed.add(a as never);
    drag = null;
  };
  const mousemove = (e: MouseEvent) => {
    if (!h.playing()) return;
    const dx = Math.abs(e.movementX) > 400 ? 0 : e.movementX,
      dy = Math.abs(e.movementY) > 400 ? 0 : e.movementY;
    if (locked()) look(dx, dy, 0.0024);
    else if (drag && e.buttons & 1) {
      drag.moved += Math.abs(dx) + Math.abs(dy);
      look(dx, dy, 0.004);
    }
  };
  let wasLocked = false;
  const lockchange = () => {
    if (wasLocked && !locked() && !free && h.playing()) h.onLockLost();
    wasLocked = locked();
  };
  const menu = (e: Event) => e.preventDefault();
  const blur = () => {
    free = false;
    h.onFree(false);
    clear();
  };
  window.addEventListener("keydown", keydown);
  window.addEventListener("keyup", keyup);
  window.addEventListener("blur", blur);
  canvas.addEventListener("mousedown", mousedown);
  window.addEventListener("mouseup", mouseup);
  document.addEventListener("mousemove", mousemove);
  document.addEventListener("pointerlockchange", lockchange);
  document.addEventListener("contextmenu", menu);
  return {
    lock,
    clear,
    unlock: () => locked() && document.exitPointerLock(),
    dispose() {
      window.removeEventListener("keydown", keydown);
      window.removeEventListener("keyup", keyup);
      window.removeEventListener("blur", blur);
      canvas.removeEventListener("mousedown", mousedown);
      window.removeEventListener("mouseup", mouseup);
      document.removeEventListener("mousemove", mousemove);
      document.removeEventListener("pointerlockchange", lockchange);
      document.removeEventListener("contextmenu", menu);
    },
  };
}
