/** Menu panels: settings, controls, confirm dialog. */
import { useEffect, useState, type ReactNode } from "react";
import { BIND_LABELS, DEFAULT_BINDINGS, defaultSettings, keyName, type Bind, type Settings } from "../settings";

export function Panel({ title, children, onClose, wide, back }: { title: string; children: ReactNode; onClose: () => void; wide?: boolean; back?: boolean }) {
  return (
    <div className="screen">
      <section className={"glass panel " + (wide ? "wide" : "")} role="dialog" aria-label={title}>
        <header>
          <h2>{title}</h2>
          <button className="btn small" onClick={onClose}>{back ? "Back" : "Close"}</button>
        </header>
        <div className="body">{children}</div>
      </section>
    </div>
  );
}

function Seg<V extends string | number | boolean>({ value, options, onChange }: { value: V; options: [V, string, boolean?][]; onChange: (v: V) => void }) {
  return (
    <div className="seg">
      {options.map(([v, label, disabled]) => (
        <button key={String(v)} className={"btn small " + (v === value ? "active" : "")} aria-pressed={v === value} disabled={disabled} onClick={() => onChange(v)}>{label}</button>
      ))}
    </div>
  );
}
const Row = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="row"><label>{label}</label>{children}</div>
);
function Step({ value, min, max, step, fmt, onChange, label }: { value: number; min: number; max: number; step: number; fmt: (v: number) => string; onChange: (v: number) => void; label: string }) {
  const go = (d: number) => onChange(Math.round(Math.max(min, Math.min(max, value + d)) * 100) / 100);
  return (
    <div className="seg">
      <button className="btn small" aria-label={label + " down"} disabled={value <= min} onClick={() => go(-step)}>−</button>
      <output>{fmt(value)}</output>
      <button className="btn small" aria-label={label + " up"} disabled={value >= max} onClick={() => go(step)}>+</button>
    </div>
  );
}

let lastTab = "Controls"; // returning from the HUD editor keeps the same tab

export function SettingsPanel({ settings, onChange, onClose, onEditHud, phone, refresh, rebinding, setRebinding }: {
  settings: Settings; onChange: (s: Settings) => void; onClose: () => void; onEditHud: () => void; phone: boolean; refresh: number;
  rebinding: Bind | null; setRebinding: (b: Bind | null) => void;
}) {
  const [tab, setTabState] = useState(lastTab);
  const setTab = (t: string) => setTabState((lastTab = t));
  const set = (p: Partial<Settings>) => onChange({ ...settings, ...p });
  useEffect(() => {
    if (!rebinding) return;
    const assign = (code: string) => {
      const b = { ...settings.bindings };
      const clash = (Object.keys(b) as Bind[]).find((k) => b[k] === code);
      if (clash) b[clash] = b[rebinding]; // swap so no action is left unbound
      b[rebinding] = code;
      set({ bindings: b });
      setRebinding(null);
    };
    const key = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.code === "Escape") return setRebinding(null);
      if (!["AltLeft", "AltRight", "KeyP"].includes(e.code)) assign(e.code);
    };
    const mouse = (e: MouseEvent) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      assign("Mouse" + e.button);
    };
    addEventListener("keydown", key, true);
    const id = setTimeout(() => addEventListener("mousedown", mouse, true), 50);
    return () => {
      clearTimeout(id);
      removeEventListener("keydown", key, true);
      removeEventListener("mousedown", mouse, true);
    };
  }, [rebinding, settings]);

  return (
    <Panel title="Settings" onClose={onClose} wide back>
      <nav className="tabs">
        {["Controls", "HUD", "Graphics", "Audio"].map((t) => (
          <button key={t} className={"btn small " + (tab === t ? "active" : "")} onClick={() => setTab(t)}>{t}</button>
        ))}
      </nav>
      <div className="tabbody">
        {tab === "Controls" && (
          <>
            <Row label="Look sensitivity"><Step label="Sensitivity" value={settings.sens} min={0.2} max={3} step={0.1} fmt={(v) => v.toFixed(1) + "×"} onChange={(sens) => set({ sens })} /></Row>
            <Row label="Invert vertical look"><Seg value={settings.invertY} options={[[false, "Off"], [true, "On"]]} onChange={(invertY) => set({ invertY })} /></Row>
            <Row label="Sprint"><Seg value={settings.sprintToggle} options={[[false, "Hold"], [true, "Toggle"]]} onChange={(sprintToggle) => set({ sprintToggle })} /></Row>
            {!phone && (
              <div className="binds">
                {(Object.keys(DEFAULT_BINDINGS) as Bind[]).map((b) => (
                  <Row key={b} label={BIND_LABELS[b]}>
                    <button className={"btn small bind " + (rebinding === b ? "active" : "")} data-bind={b} onClick={() => setRebinding(b)}>{rebinding === b ? "Press a key…" : keyName(settings.bindings[b])}</button>
                  </Row>
                ))}
              </div>
            )}
          </>
        )}
        {tab === "HUD" && (
          <>
            <p>Move, resize, hide or fade the HUD on the live game screen. Phone and PC layouts are saved separately.</p>
            <button className="btn primary" onClick={onEditHud}>Edit HUD</button>
          </>
        )}
        {tab === "Graphics" && (
          <>
            <Row label="Quality"><Seg value={settings.quality} options={[["low", "Low"], ["medium", "Medium"], ["high", "High"]]} onChange={(quality) => set({ quality })} /></Row>
            <Row label="Frame rate"><Seg value={settings.fps} options={[30, 60, 90, 120].filter((f) => f <= 60 || refresh >= f - 5).map((f) => [f, f + " FPS"])} onChange={(fps) => set({ fps })} /></Row>
            <Row label="Battery Saver"><Seg value={settings.saver} options={[[false, "Off"], [true, "On"]]} onChange={(saver) => set({ saver })} /></Row>
            <Row label="Dynamic resolution"><Seg value={settings.dynRes} options={[[false, "Off"], [true, "On"]]} onChange={(dynRes) => set({ dynRes })} /></Row>
            <Row label="Performance display"><Seg value={settings.stats} options={[[false, "Off"], [true, "On"]]} onChange={(stats) => set({ stats })} /></Row>
            <Row label="Menu cinema bars"><Seg value={settings.letterbox} options={[[false, "Off"], [true, "On"]]} onChange={(letterbox) => set({ letterbox })} /></Row>
            <Row label="Reduce flashes"><Seg value={settings.reduceFlash} options={[[true, "On"], [false, "Off"]]} onChange={(reduceFlash) => set({ reduceFlash })} /></Row>
            <Row label="Camera shake"><Seg value={settings.shake} options={[[true, "On"], [false, "Off"]]} onChange={(shake) => set({ shake })} /></Row>
            <Row label="Blood effects"><Seg value={settings.blood} options={[[true, "On"], [false, "Off"]]} onChange={(blood) => set({ blood })} /></Row>
            <Row label="Minimap rotation"><Seg value={settings.mapRotate} options={[[false, "North up"], [true, "Rotate"]]} onChange={(mapRotate) => set({ mapRotate })} /></Row>
          </>
        )}
        {tab === "Audio" && (
          <>
            <Row label="Music"><Seg value={settings.music} options={[[true, "On"], [false, "Off"]]} onChange={(music) => set({ music })} /></Row>
            <Row label="Music volume"><Step label="Music volume" value={settings.musicVolume} min={0} max={1} step={0.1} fmt={(v) => Math.round(v * 100) + "%"} onChange={(musicVolume) => set({ musicVolume })} /></Row>
            <Row label="Action sound volume"><Step label="Volume" value={settings.volume} min={0} max={1} step={0.1} fmt={(v) => Math.round(v * 100) + "%"} onChange={(volume) => set({ volume })} /></Row>
            <Row label="Mute all"><Seg value={settings.mute} options={[[false, "Sound on"], [true, "Muted"]]} onChange={(mute) => set({ mute })} /></Row>
          </>
        )}
      </div>
      <footer>
        <button className="btn small" onClick={() => onChange({ ...defaultSettings() })}>Reset to default</button>
        <span>Changes apply and save automatically</span>
      </footer>
    </Panel>
  );
}

export function ControlsPanel({ settings, phone, onClose }: { settings: Settings; phone: boolean; onClose: () => void }) {
  const rows: [string, string][] = phone
    ? [["Move", "Drag on the left half"], ["Look", "Drag on the right half"], ["Attack", "Tap up to 3 times for a combo"], ["Jump / Rise", "Jump button"], ["Block / Dive", "Hold the shield button"], ["Sprint", "Sprint button"], ["Trample leap", "Leap button, twice for a double leap"], ["Interact", "Use button, shown in range"], ["Power Blast", "Blast button"], ["Map and pause", "Top right"]]
    : [...(Object.keys(BIND_LABELS) as Bind[]).map((b) => [BIND_LABELS[b], keyName(settings.bindings[b])] as [string, string]), ["Look", "Mouse"], ["Pause and settings", "Esc or P"], ["Free the cursor", "Hold Alt"]];
  return (
    <Panel title="Controls" onClose={onClose} back>
      <div className="binds">{rows.map(([a, b]) => <div className="row" key={a}><label>{a}</label><span>{b}</span></div>)}</div>
    </Panel>
  );
}

export function Confirm({ text, yes, onYes, onNo }: { text: string; yes: string; onYes: () => void; onNo: () => void }) {
  return (
    <Panel title="Are you sure?" onClose={onNo}>
      <p>{text}</p>
      <div className="seg end">
        <button className="btn" onClick={onNo}>Cancel</button>
        <button className="btn primary" onClick={onYes}>{yes}</button>
      </div>
    </Panel>
  );
}
