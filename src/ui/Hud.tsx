/** In-game HUD. Every element is positioned from one table so it can be moved, resized and faded in the editor. */
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { ArrowBigUp, ChevronsRight, ChevronsUp, Footprints, Hand, Music2, Pause, Shield, Sword, VolumeX, Zap } from "lucide-react";
import type { HudLayout } from "../settings";
import { keyName, type Settings } from "../settings";
import { PI, type Input, type Status } from "../world";
import { MiniMap, type MapData } from "./MapView";

export const PHONE_ONLY = ["joystick", "attack", "jump", "blast", "sprint", "interact", "block", "leap", "dash"];
export const PC_ONLY = ["ability"];
export const LOCKED = ["health", "pause", "joystick", "jump", "attack"];
export const ITEMS = ["health", "compass", "minimap", "pause", "map", ...PHONE_ONLY, ...PC_ONLY];
const OPACITY = [1, 0.7, 0.42];

export type HudProps = {
  s: Status;
  phone: boolean;
  layout: HudLayout;
  settings: Settings;
  input: Input;
  mapData: () => MapData;
  onPause: () => void;
  onMap: () => void;
  onMusicToggle: () => void;
  edit?: { selected: string; grab: (id: string, e: React.PointerEvent, handle: boolean) => void };
};

function Item({ id, p, children }: { id: string; p: HudProps; children: ReactNode }) {
  const o = p.layout[id];
  if (o?.hidden && !p.edit) return null;
  // saved positions are the element centre as a fraction of the viewport
  const style: CSSProperties = o
    ? { left: `${o.x * 100}%`, top: `${o.y * 100}%`, right: "auto", bottom: "auto", transform: `translate(-50%,-50%) scale(${o.s})`, opacity: o.hidden ? 0.2 : OPACITY[o.o] }
    : {};
  return (
    <div className={`hi hi-${id} ${p.edit ? "editing" : ""} ${p.edit?.selected === id ? "selected" : ""}`} data-hud={id} style={style}
      onPointerDown={p.edit ? (e) => p.edit!.grab(id, e, false) : undefined}>
      {children}
      {p.edit && <i className="handle" onPointerDown={(e) => p.edit!.grab(id, e, true)} />}
    </div>
  );
}

/** A touch button. It owns its pointer, so a touch that starts here never turns the camera. */
function Btn({ label, icon, down, up, text, on, disabled, inert }: {
  label: string; icon: ReactNode; down: () => void; up?: () => void; text?: string; on?: boolean; disabled?: boolean; inert?: boolean;
}) {
  const id = useRef<number | null>(null);
  const end = (e: React.PointerEvent) => {
    if (e.pointerId !== id.current) return;
    id.current = null;
    up?.();
  };
  return (
    <button className={`tb ${on ? "on" : ""} ${disabled ? "dim" : ""}`} aria-label={label}
      onPointerDown={(e) => {
        if (inert) return;
        e.preventDefault();
        e.stopPropagation();
        id.current = e.pointerId;
        e.currentTarget.setPointerCapture(e.pointerId);
        down();
      }}
      onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}>
      {icon}
      {text && <em>{text}</em>}
    </button>
  );
}

const Joystick = () => <div className="stick"><div /></div>;

/** Invisible layer below all HUD items: left half floating joystick, right half camera drag. */
export function TouchZones({ input, sens, invert, layout }: { input: Input; sens: number; invert: boolean; layout: HudLayout }) {
  const move = useRef<{ id: number; x: number; y: number } | null>(null);
  const looks = useRef(new Map<number, [number, number]>());
  const ghost = useRef<HTMLDivElement>(null);
  const knob = useRef<HTMLDivElement>(null);
  const size = 120 * (layout.joystick?.s ?? 1);
  const stick = (e: React.PointerEvent) => {
    const m = move.current!;
    const R = size / 2, dx = e.clientX - m.x, dy = e.clientY - m.y, k = Math.max(Math.hypot(dx, dy), R);
    input.dx = dx / k;
    input.dy = dy / k;
    knob.current!.style.transform = `translate(${(dx / k) * R * 0.75}px,${(dy / k) * R * 0.75}px)`;
  };
  const end = (e: React.PointerEvent) => {
    looks.current.delete(e.pointerId);
    if (move.current?.id !== e.pointerId) return;
    move.current = null;
    input.dx = input.dy = 0;
    ghost.current!.style.display = "none";
    document.querySelector<HTMLElement>(".hi-joystick")?.style.removeProperty("visibility");
  };
  return (
    <div className="zones"
      onPointerDown={(e) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        if (e.clientX < innerWidth / 2) {
          if (move.current) return;
          move.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
          const g = ghost.current!;
          Object.assign(g.style, { display: "block", left: e.clientX - size / 2 + "px", top: e.clientY - size / 2 + "px", width: size + "px", height: size + "px" });
          document.querySelector<HTMLElement>(".hi-joystick")?.style.setProperty("visibility", "hidden");
          stick(e);
        } else looks.current.set(e.pointerId, [e.clientX, e.clientY]);
      }}
      onPointerMove={(e) => {
        if (move.current?.id === e.pointerId) return stick(e);
        const l = looks.current.get(e.pointerId);
        if (!l) return;
        input.turn += (e.clientX - l[0]) * 0.0062 * sens;
        input.tilt += (e.clientY - l[1]) * 0.005 * sens * (invert ? -1 : 1);
        looks.current.set(e.pointerId, [e.clientX, e.clientY]);
      }}
      onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}>
      <div ref={ghost} className="stick ghost"><div ref={knob} /></div>
    </div>
  );
}

function Bars({ s }: { s: Status }) {
  return (
    <div className="glass bars">
      <div className="bar hp"><u style={{ width: s.hp + "%" }} /><i style={{ width: s.hp + "%" }} /><span>Health {Math.ceil(s.hp)}</span></div>
      <div className="bar st"><i style={{ width: s.stamina + "%" }} /><span>Stamina</span></div>
    </div>
  );
}

function Compass({ yaw, clock }: { yaw: number; clock: string }) {
  const marks = [];
  for (let i = 0; i < 24; i++) {
    const a = ((i * 15 - (yaw * 180) / PI + 36000 + 180) % 360) - 180;
    if (Math.abs(a) > 62) continue;
    marks.push(<span key={i} style={{ left: 50 + a * 0.76 + "%" }}>{i % 3 === 0 ? ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][i / 3] : <i />}</span>);
  }
  return <div className="glass compass">{marks}<b /><em>{clock}</em></div>;
}

export function Hud(p: HudProps) {
  const { s, phone, input } = p;
  const inert = !!p.edit;
  const press = (a: Parameters<Input["held"]["add"]>[0]) => {
    input.held.add(a);
    input.pressed.add(a);
  };
  const release = (a: Parameters<Input["held"]["add"]>[0]) => () => input.held.delete(a);
  const [sprintOn, setSprint] = useState(false);
  const [areaShown, setArea] = useState(false);
  useEffect(() => {
    if (!s.areaSeq) return;
    setArea(true);
    const id = setTimeout(() => setArea(false), 3200);
    return () => clearTimeout(id);
  }, [s.areaSeq]);
  useEffect(() => {
    if (!input.held.has("sprint")) setSprint(false);
  }, [s, input]);

  return (
    <div className={`hud ${phone ? "phone" : "pc"}`}>
      <Item id="health" p={p}><Bars s={s} /></Item>
      {(areaShown || s.swimming) && !p.edit && <div className="area">{s.swimming && !areaShown ? "Swimming" : s.area}</div>}
      <Item id="compass" p={p}><Compass yaw={s.yaw} clock={s.clock} /></Item>
      {s.enemy && !p.edit && (
        <div className={"ebar " + (s.enemy.boss ? "boss" : "")}>
          <span>{s.enemy.name}</span>
          <div className="bar hp"><i style={{ width: (s.enemy.hp / s.enemy.max) * 100 + "%" }} /></div>
        </div>
      )}
      <Item id="minimap" p={p}>
        <button className="minimap" aria-label="Open map" onClick={inert ? undefined : p.onMap}><MiniMap get={p.mapData} status={s} rotate={p.settings.mapRotate} /></button>
      </Item>
      <Item id="pause" p={p}>
        <button className="round" aria-label="Pause" onClick={inert ? undefined : p.onPause}><Pause size={20} /></button>
      </Item>
      <Item id="map" p={p}>
        <button className="round" aria-label={p.settings.music ? "Turn music off" : "Turn music on"} aria-pressed={p.settings.music} onClick={inert ? undefined : p.onMusicToggle}>
          {p.settings.music ? <Music2 size={20} /> : <VolumeX size={20} />}
        </button>
      </Item>
      {s.message && !p.edit && <div className="notice glass">{s.message}</div>}
      {s.sign && !p.edit && <div className="signtext glass">{s.sign}</div>}
      {s.prompt && !phone && !p.edit && <div className="prompt glass"><kbd>{keyName(p.settings.bindings.interact)}</kbd>{s.prompt}</div>}
      {s.prompt && phone && !p.edit && <div className="prompt glass">{s.prompt}</div>}

      {!phone && (
        <Item id="ability" p={p}>
          <div className="ability glass" style={{ "--cd": s.blast * 360 + "deg" } as CSSProperties}>
            <Zap size={28} />
            <kbd>{keyName(p.settings.bindings.blast)}</kbd>
            {s.blast > 0.01 && <><i className="cdv" /><em>{s.blastSec}</em></>}
          </div>
        </Item>
      )}
      {phone && (
        <>
          <Item id="joystick" p={p}><Joystick /></Item>
          <Item id="attack" p={p}><Btn inert={inert} label="Attack" icon={<Sword />} down={() => press("attack")} up={release("attack")} /></Item>
          <Item id="jump" p={p}><Btn inert={inert} label={s.swimming ? "Rise" : "Jump"} icon={<ArrowBigUp />} down={() => press("jump")} up={release("jump")} /></Item>
          <Item id="blast" p={p}><Btn inert={inert} label="Blast" icon={<Zap />} disabled={s.blast > 0} text={s.blast > 0 ? String(s.blastSec) : ""} down={() => press("blast")} up={release("blast")} /></Item>
          <Item id="sprint" p={p}>
            <Btn inert={inert} label="Sprint" icon={<Footprints />} on={sprintOn}
              down={() => {
                if (p.settings.sprintToggle) {
                  input.held.has("sprint") ? input.held.delete("sprint") : input.held.add("sprint");
                  setSprint(input.held.has("sprint"));
                } else {
                  input.held.add("sprint");
                  setSprint(true);
                }
              }}
              up={() => {
                if (p.settings.sprintToggle) return;
                input.held.delete("sprint");
                setSprint(false);
              }} />
          </Item>
          {(s.prompt || p.edit) && <Item id="interact" p={p}><Btn inert={inert} label="Use" icon={<Hand />} down={() => press("interact")} up={release("interact")} /></Item>}
          <Item id="block" p={p}>
            <Btn inert={inert} label={s.swimming ? "Dive" : "Block"} icon={<Shield />} on={s.blocking}
              down={() => press(s.swimming ? "dive" : "block")}
              up={() => {
                input.held.delete("block");
                input.held.delete("dive");
              }} />
          </Item>
          <Item id="leap" p={p}><Btn inert={inert} label="Leap" icon={<ChevronsUp />} text={"×" + s.leaps} disabled={s.leaps === 0} down={() => press("leap")} up={release("leap")} /></Item>
          <Item id="dash" p={p}><Btn inert={inert} label="Dash" icon={<ChevronsRight />} down={() => press("dash")} up={release("dash")} /></Item>
        </>
      )}
    </div>
  );
}
