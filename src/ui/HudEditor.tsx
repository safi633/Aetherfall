/** Edit the HUD on the real (paused) game screen: drag to move, corner handle or pinch to resize. */
import { useRef, useState } from "react";
import type { HudItem, HudLayout } from "../settings";
import { Hud, ITEMS, LOCKED, PC_ONLY, PHONE_ONLY, type HudProps } from "./Hud";

const TOUCH = ["attack", "jump", "blast", "sprint", "interact", "block", "leap", "dash", "pause", "map", "minimap"];

/** Current centre of every HUD element as viewport fractions. */
function measure(layout: HudLayout, id: string): HudItem {
  const have = layout[id];
  if (have) return { ...have };
  const r = document.querySelector(`[data-hud="${id}"]`)!.getBoundingClientRect();
  return { x: (r.left + r.width / 2) / innerWidth, y: (r.top + r.height / 2) / innerHeight, s: 1, o: 0 };
}
function rectOf(id: string, it: HudItem) {
  const el = document.querySelector<HTMLElement>(`[data-hud="${id}"]`)!;
  const w = el.offsetWidth * it.s, h = el.offsetHeight * it.s;
  return { w, h, l: it.x * innerWidth - w / 2, t: it.y * innerHeight - h / 2 };
}
/** Keep inside the safe area and push touch buttons apart so they never overlap. */
export function fit(layout: HudLayout, id: string, it: HudItem): HudItem {
  const probe = document.querySelector<HTMLElement>(".safeprobe");
  const cs = probe ? getComputedStyle(probe) : null;
  const pad = (v?: string) => Math.max(8, parseFloat(v || "0") || 0);
  const L = pad(cs?.paddingLeft), R = pad(cs?.paddingRight), T = pad(cs?.paddingTop), B = pad(cs?.paddingBottom);
  const out = { ...it, s: Math.max(0.7, Math.min(1.6, it.s)) };
  const clampIn = () => {
    const { w, h } = rectOf(id, out);
    out.x = Math.max((L + w / 2) / innerWidth, Math.min((innerWidth - R - w / 2) / innerWidth, out.x));
    out.y = Math.max((T + h / 2) / innerHeight, Math.min((innerHeight - B - h / 2) / innerHeight, out.y));
  };
  clampIn();
  if (!TOUCH.includes(id)) return out;
  const others = TOUCH.filter((o) => o !== id && document.querySelector(`[data-hud="${o}"]`)).map((o) => rectOf(o, measure(layout, o)));
  const free = () => {
    const a = rectOf(id, out);
    return others.every((b) => Math.hypot(a.l + a.w / 2 - b.l - b.w / 2, a.t + a.h / 2 - b.t - b.h / 2) >= (a.w + b.w) / 2 + 6);
  };
  if (free()) return out;
  // nearest free spot on a spiral around the requested position
  const want = { x: out.x, y: out.y };
  for (let r = 8; r < 500; r += 8)
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2;
      out.x = want.x + (Math.cos(a) * r) / innerWidth;
      out.y = want.y + (Math.sin(a) * r) / innerHeight;
      clampIn();
      if (free()) return out;
    }
  return layout[id] ? { ...layout[id]! } : measure(layout, id);
}

export function HudEditor({ hud, initialLayout, onSave, onCancel }: { hud: Omit<HudProps, "layout" | "edit">; initialLayout: HudLayout; onSave: (l: HudLayout) => void; onCancel: () => void }) {
  const [layout, setLayout] = useState<HudLayout>(initialLayout);
  const [selected, setSelected] = useState("");
  const live = useRef(layout);
  live.current = layout;
  const drag = useRef<{ id: string; pointer: number; dx: number; dy: number; handle: boolean; s0: number; d0: number; pinch?: number } | null>(null);

  const apply = (id: string, it: HudItem) => setLayout((l) => ({ ...l, [id]: it }));
  const grab = (id: string, e: React.PointerEvent, handle: boolean) => {
    e.stopPropagation();
    e.preventDefault();
    const d = drag.current;
    if (d && d.pointer !== e.pointerId) {
      // second finger: pinch
      const it = measure(live.current, d.id);
      d.pinch = e.pointerId;
      d.s0 = it.s;
      d.d0 = Math.hypot(e.clientX - it.x * innerWidth, e.clientY - it.y * innerHeight) || 1;
      return;
    }
    const it = measure(live.current, id);
    setSelected(id);
    apply(id, it);
    const cx = it.x * innerWidth, cy = it.y * innerHeight;
    drag.current = { id, pointer: e.pointerId, dx: e.clientX - cx, dy: e.clientY - cy, handle, s0: it.s, d0: Math.hypot(e.clientX - cx, e.clientY - cy) || 1 };
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || (e.pointerId !== d.pointer && e.pointerId !== d.pinch)) return;
    const it = measure(live.current, d.id);
    if (d.handle || d.pinch !== undefined) it.s = (d.s0 * Math.hypot(e.clientX - it.x * innerWidth, e.clientY - it.y * innerHeight)) / d.d0;
    else {
      it.x = (e.clientX - d.dx) / innerWidth;
      it.y = (e.clientY - d.dy) / innerHeight;
    }
    it.s = Math.max(0.7, Math.min(1.6, it.s));
    apply(d.id, it);
  };
  const up = () => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    apply(d.id, fit(live.current, d.id, measure(live.current, d.id)));
  };
  const sel = selected ? layout[selected] : undefined;
  const usable = ITEMS.filter((i) => !(hud.phone ? PC_ONLY : PHONE_ONLY).includes(i));
  return (
    <div className="editor" onPointerDown={(e) => drag.current && e.pointerId !== drag.current.pointer && grab(drag.current.id, e, false)} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      <Hud {...hud} layout={layout} edit={{ selected, grab }} />
      <div className="editbar glass">
        <strong>Edit HUD</strong>
        <span>{selected && usable.includes(selected) ? selected : "Drag an element. Drag its corner to resize."}</span>
        {sel && (
          <>
            <button className="btn small" disabled={LOCKED.includes(selected)} onClick={() => apply(selected, { ...sel, hidden: !sel.hidden })}>
              {sel.hidden ? "Show" : "Hide"}
            </button>
            <button className="btn small" onClick={() => apply(selected, { ...sel, o: (sel.o + 1) % 3 })}>
              Opacity {[100, 70, 40][sel.o]}%
            </button>
          </>
        )}
        <button className="btn small primary" onClick={() => onSave(layout)}>Save</button>
        <button className="btn small" onClick={onCancel}>Cancel</button>
        <button className="btn small" onClick={() => { setLayout({}); setSelected(""); }}>Reset</button>
      </div>
    </div>
  );
}
