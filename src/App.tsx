/**
 * Screen flow: loading → title → main menu → playing ⇄ pause / map / settings / HUD editor / game over.
 * Gameplay only ever runs in fullscreen (or an installed fullscreen app).
 */
import { same } from "./utils/same";
import { Stats } from "./ui/Stats";
import { useCallback, useEffect, useRef, useState } from "react";
import { Maximize, Share, Smartphone, SquarePlus, Swords } from "lucide-react";
import { createGame, type Game } from "./game";
import { attachControls } from "./controls";
import { isPhone, loadSave, loadSettings, storeSave, storeSettings, type Bind, type Settings } from "./settings";
import { initial, makeInput, type Status } from "./world";
import { Hud, TouchZones, type HudProps } from "./ui/Hud";
import { HudEditor } from "./ui/HudEditor";
import { FullMap } from "./ui/MapView";
import { Confirm, ControlsPanel, Panel, SettingsPanel } from "./ui/Menus";
import { Selector } from "./ui/Selector";

export const VERSION = "3.0.0";
export const TITLE = "Aetherfall";
const TIPS = [
  "Each press is one swing. Press again during a swing to chain up to three.",
  "Block from the front. It costs stamina, not health.",
  "Rest at a campfire to heal and set where you wake if you fall.",
  "Leap twice in the air to reach the floating isles.",
  "Every keep has stairs to its roof and walls.",
  "Hold Dive in Mirrormere to swim down to the bed.",
];
type Phase = "loading" | "title" | "menu" | "play";
type View = "" | "pause" | "map" | "settings" | "controls" | "credits" | "confirmNew" | "confirmRestart" | "confirmMenu" | "hud" | "select" | "hero" | "rest";

const doc = document as Document & { webkitFullscreenElement?: Element };
const root = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void };
const standalone = () => matchMedia("(display-mode: fullscreen), (display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
const canFullscreen = () => !!(root.requestFullscreen || root.webkitRequestFullscreen);
const isFull = () => standalone() || !!(doc.fullscreenElement || doc.webkitFullscreenElement);

async function goFullscreen() {
  if (standalone()) return;
  try {
    if (!isFull()) await (root.requestFullscreen ? root.requestFullscreen({ navigationUI: "hide" }) : root.webkitRequestFullscreen?.());
    const kb = (navigator as { keyboard?: { lock?: (k: string[]) => Promise<void> } }).keyboard;
    await kb?.lock?.(["Escape"]).catch(() => {}); // lets Esc open the pause menu without leaving fullscreen
    const o = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
    await o?.lock?.("landscape").catch(() => {});
  } catch {
    /* the "Return to fullscreen" cover stays up */
  }
}

export default function App() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const game = useRef<Game | null>(null);
  const controls = useRef<ReturnType<typeof attachControls> | null>(null);
  const input = useRef(makeInput()).current;
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [status, setStatus] = useState<Status>(initial);
  const perfInfo = useRef(() => game.current?.info()).current;
  const [phase, setPhase] = useState<Phase>("loading");
  // Android's back gesture: stay in the game and open the pause menu instead of leaving the page
  useEffect(() => {
    if (phase !== "play" || !isPhone()) return;
    history.pushState({ aetherfall: 1 }, "");
    const back = () => {
      history.pushState({ aetherfall: 1 }, "");
      window.dispatchEvent(new KeyboardEvent("keydown", { code: "Escape", bubbles: true }));
    };
    addEventListener("popstate", back);
    return () => removeEventListener("popstate", back);
  }, [phase]);
  const [panel, setPanel] = useState<View>("");
  const [from, setFrom] = useState<View>(""); // where settings/controls return to
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");
  const [full, setFull] = useState(isFull);
  const [phone, setPhone] = useState(isPhone);
  const [portrait, setPortrait] = useState(innerHeight > innerWidth);
  const [hasSave, setHasSave] = useState(() => !!loadSave());
  const [selected, setSelected] = useState(0);
  const [refresh, setRefresh] = useState(60);
  const [free, setFree] = useState(false);
  const [rebinding, setRebinding] = useState<Bind | null>(null);
  const tip = useRef(Math.floor(Math.random() * TIPS.length)).current;
  const [tipN, setTip] = useState(tip);

  const needInstall = !canFullscreen() && !standalone();
  const covered = phase !== "loading" && phase !== "title" && !needInstall && (!full || (phone && portrait));
  const playing = phase === "play" && !panel && !status.dead && !covered;
  const ref = useRef({ phase, panel, from, playing, settings, covered, dead: status.dead, rebinding });
  ref.current = { phase, panel, from, playing, settings, covered, dead: status.dead, rebinding };

  const change = useCallback((s: Settings) => {
    setSettings(s);
    storeSettings(s);
  }, []);

  /* ---- loading: real steps, then build the world ---- */
  useEffect(() => {
    if (needInstall) return;
    let dead = false;
    const frame = () => new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r, 0)));
    (async () => {
      const step = async (p: number) => {
        setProgress(p);
        await frame();
      };
      await step(8);
      await document.fonts.load("600 24px Cinzel").catch(() => {});
      await step(25);
      // measure the display's refresh rate to decide whether 90 / 120 FPS can be offered
      const times: number[] = [];
      for (let i = 0; i < 12; i++) times.push(await new Promise<number>((r) => requestAnimationFrame(r)));
      const gaps = times.slice(1).map((t, i) => t - times[i]).sort((a, b) => a - b);
      if (!dead) setRefresh(Math.round(1000 / Math.max(1, gaps[Math.floor(gaps.length / 2)])));
      await step(40);
      if (dead) return;
      try {
        game.current = createGame(canvas.current!, input, {
          status: (next) => setStatus((prev) => (same(prev, next) ? prev : next)), // re-render only on change
          rest: () => {
            setPanel("rest");
            controls.current?.unlock();
          },
          save: (d) => {
            storeSave(d);
            setHasSave(true);
          },
        }, ref.current.settings);
      } catch (e) {
        setError("This browser could not start WebGL. " + (e as Error).message);
        return;
      }
      if (import.meta.env.MODE === "test") (window as unknown as { __game: Game }).__game = game.current;
      await step(70);
      await game.current.warmup();
      if (dead) return;
      await step(85);
      game.current.prepareMap(); // the map image is made once, here, and reused
      await frame();
      await step(100);
      if (!dead) setPhase("title");
    })();
    return () => {
      dead = true;
      game.current?.dispose();
      game.current = null;
    };
  }, []);
  useEffect(() => {
    if (phase !== "loading") return;
    const id = setInterval(() => setTip((n) => (n + 1) % TIPS.length), 2500);
    return () => clearInterval(id);
  }, [phase]);

  /* ---- keyboard, mouse ---- */
  const pause = useCallback(() => {
    setPanel("pause");
    controls.current?.unlock();
  }, []);
  /** Back / Esc always go exactly one level up. */
  const back = useCallback(() => {
    const { panel, from, phase } = ref.current;
    if (panel === "hud") return setPanel("settings");
    if (panel === "settings" || panel === "controls") return setPanel(from);
    if (panel === "confirmRestart" || panel === "confirmMenu") return setPanel("pause");
    if (panel === "confirmNew" || panel === "credits" || panel === "select" || panel === "hero") return setPanel("");
    setPanel("");
    if (phase === "play") controls.current?.lock();
  }, []);
  useEffect(() => {
    const c = attachControls(canvas.current!, input, {
      settings: () => ref.current.settings,
      playing: () => ref.current.playing,
      onFree: setFree,
      onLockLost: () => pause(),
      onPause: () => {
        const r = ref.current;
        if (r.covered || r.rebinding || r.dead) return;
        if (r.panel) back();
        else if (r.phase === "play") pause();
      },
      onMap: () => {
        const r = ref.current;
        if (r.phase !== "play" || r.covered || r.dead) return;
        if (r.panel === "map") back();
        else if (!r.panel || r.panel === "pause") {
          setPanel("map");
          c.unlock();
        }
      },
    });
    controls.current = c;
    return () => c.dispose();
  }, []);

  /* ---- fullscreen, orientation, scroll blocking ---- */
  useEffect(() => {
    const fs = () => {
      setFull(isFull());
      if (!isFull() && ref.current.phase === "play" && !ref.current.panel) pause();
    };
    const hidden = () => {
      if (document.hidden && ref.current.playing) pause();
    };
    const size = () => {
      setPortrait(innerHeight > innerWidth);
      setPhone(isPhone());
      setFull(isFull());
    };
    const block = (e: Event) => {
      if ((e.target as HTMLElement | null)?.closest?.(".body, .tabbody, .menu")) return;
      e.preventDefault();
    };
    document.addEventListener("fullscreenchange", fs);
    document.addEventListener("webkitfullscreenchange", fs);
    document.addEventListener("visibilitychange", hidden);
    addEventListener("resize", size);
    addEventListener("orientationchange", size);
    for (const e of ["touchmove", "gesturestart", "gesturechange", "dblclick"]) document.addEventListener(e, block, { passive: false });
    return () => {
      document.removeEventListener("fullscreenchange", fs);
      document.removeEventListener("webkitfullscreenchange", fs);
      document.removeEventListener("visibilitychange", hidden);
      removeEventListener("resize", size);
      removeEventListener("orientationchange", size);
      for (const e of ["touchmove", "gesturestart", "gesturechange", "dblclick"]) document.removeEventListener(e, block);
    };
  }, []);

  /* ---- keep the simulation in step with the UI ---- */
  useEffect(() => {
    const g = game.current;
    if (!g) return;
    if (phase === "play") g.setMode(playing ? "play" : status.dead && !panel && !covered ? "play" : "pause");
    else g.setMode(covered ? "pause" : "menu");
    if (!playing) controls.current?.clear();
  }, [phase, playing, panel, covered, status.dead]);
  useEffect(() => game.current?.applySettings(settings), [settings]);
  useEffect(() => {
    if (status.dead) controls.current?.unlock();
  }, [status.dead]);

  /* ---- title: any key / tap ---- */
  const enter = useCallback(() => {
    game.current?.unlockAudio(); // first: going fullscreen uses up the tap, and play() needs it
    void goFullscreen();
    setPhase("menu");
  }, []);
  useEffect(() => {
    if (phase !== "title") return;
    const key = (e: KeyboardEvent) => {
      e.preventDefault();
      enter();
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, [phase, enter]);

  const startPlay = (load: boolean) => {
    const g = game.current!;
    const data = load ? loadSave() : null;
    if (data) g.load(data);
    else g.newGame();
    setStatus((s) => ({ ...s, dead: false }));
    setPanel("");
    setPhase("play");
    controls.current?.lock();
  };
  const toMenu = () => {
    game.current?.save();
    setPanel("");
    setSelected(0);
    setStatus(initial);
    setPhase("menu");
    controls.current?.unlock();
  };
  const openSub = (p: View) => {
    setFrom(panel);
    setPanel(p);
  };

  const menu = [
    ...(hasSave ? [{ label: "Continue", run: () => startPlay(true) }] : []),
    { label: "New Game", run: () => setPanel(hasSave ? "confirmNew" : "select") },
    { label: "Character", run: () => setPanel("hero") },
    { label: "Settings", run: () => openSub("settings") },
    { label: "Controls", run: () => openSub("controls") },
  ];
  const menuRef = useRef(menu);
  menuRef.current = menu;
  const selRef = useRef(selected);
  selRef.current = selected;
  useEffect(() => {
    if (phase !== "menu" || panel || covered) return;
    const key = (e: KeyboardEvent) => {
      const n = menuRef.current.length;
      if (e.code === "ArrowDown" || e.code === "KeyS") setSelected((i) => (i + 1) % n);
      else if (e.code === "ArrowUp" || e.code === "KeyW") setSelected((i) => (i + n - 1) % n);
      else if (e.code === "Enter" || e.code === "Space") menuRef.current[selRef.current % n].run();
      else return;
      e.preventDefault();
    };
    const id = setTimeout(() => addEventListener("keydown", key), 60);
    return () => {
      clearTimeout(id);
      removeEventListener("keydown", key);
    };
  }, [phase, panel, covered]);

  const hud: Omit<HudProps, "layout"> = {
    s: status, phone, settings, input,
    mapData: () => game.current!.mapData(),
    onPause: pause,
    onMap: () => {
      setPanel("map");
      controls.current?.unlock();
    },
    onMusicToggle: () => change({ ...settings, music: !settings.music }),
  };
  const layout = settings.hud[phone ? "phone" : "pc"];
  const inGame = phase === "play";

  return (
    <main className={free ? "free" : ""}>
      <canvas ref={canvas} className="world" />
      <div className="safeprobe" />

      {inGame && phone && !panel && !status.dead && <TouchZones input={input} sens={settings.sens} invert={settings.invertY} layout={layout} />}
      {inGame && status.burning && <div className="hurtfx burn" />}
      {inGame && status.freezing && <div className="hurtfx freeze" />}
      {inGame && !panel && !status.dead && (status.burning || status.freezing) && <div className="warnline glass" role="alert">{status.burning ? "Burning! Get out of the lava" : "Freezing! Get out of the water"}</div>}
      {inGame && !status.dead && !panel && <Hud {...hud} layout={layout} />}
      {inGame && settings.stats && <Stats info={perfInfo} />}
      {inGame && !phone && free && <div className="notice glass low">Cursor free. Release Alt to return to looking.</div>}

      {phase === "loading" && !needInstall && (
        <div className="screen loading">
          <div className="panel center floating">
            <Swords size={40} className="gold" />
            <h1>{TITLE}</h1>
            <div className="progress" role="progressbar" aria-valuenow={progress}><i style={{ width: progress + "%" }} /></div>
            <small>{error || `Building the realm… ${progress}%`}</small>
            <p className="tip">{TIPS[tipN]}</p>
          </div>
        </div>
      )}

      {phase === "title" && (
        <button className="screen title" onClick={enter}>
          <div className="panel center floating">
            <Swords size={40} className="gold" />
            <h1>{TITLE}</h1>
            <p>The Five Seals</p>
            <span className="pulse">Tap to start</span>
          </div>
        </button>
      )}

      {phase === "menu" && settings.letterbox && <div className="letterbox" aria-hidden="true" />}
      {phase === "menu" && !panel && (
        <div className="screen mainmenu">
          <nav className="menu floating">
            <h1>{TITLE}</h1>
            <p>The Five Seals</p>
            {menu.map((m, i) => (
              <button key={m.label} className={"item " + (i === selected % menu.length ? "active" : "")} onPointerEnter={() => setSelected(i)} onFocus={() => setSelected(i)} onClick={m.run}>{m.label}</button>
            ))}
          </nav>
          <button className="btn small credits" onClick={() => setPanel("credits")}>Credits</button>
          <span className="version">v{VERSION}</span>
        </div>
      )}

      {panel === "pause" && (
        <Panel title="Paused" onClose={back}>
          <div className="stack">
            <button className="btn primary" onClick={back}>Resume</button>
            <button className="btn" onClick={() => setPanel("map")}>Map</button>
            <button className="btn" onClick={() => openSub("settings")}>Settings</button>
            <button className="btn" onClick={() => openSub("controls")}>Controls</button>
            <button className="btn" onClick={() => setPanel("confirmRestart")}>Restart</button>
            <button className="btn" onClick={() => setPanel("confirmMenu")}>Main Menu</button>
          </div>
          <small>{status.seals.length} of 5 seals found · {status.fps} FPS</small>
        </Panel>
      )}
      {panel === "map" && inGame && (
        <Panel title="Realm map" onClose={back} wide>
          <FullMap get={() => game.current!.mapData()} onTravel={(i) => {
            game.current!.travel(i);
            back();
          }} />
        </Panel>
      )}
      {panel === "settings" && (
        <SettingsPanel settings={settings} onChange={change} onClose={back} phone={phone} refresh={refresh} rebinding={rebinding} setRebinding={setRebinding}
          onEditHud={() => {
            // the editor needs the real game screen behind it
            if (phase !== "play") {
              const d = loadSave();
              if (d) game.current!.load(d);
              setPhase("play");
              setFrom("pause");
            }
            setPanel("hud");
          }} />
      )}
      {panel === "hud" && inGame && (
        <HudEditor hud={hud} initialLayout={layout} onCancel={() => setPanel("settings")}
          onSave={(l) => {
            change({ ...settings, hud: { ...settings.hud, [phone ? "phone" : "pc"]: l } });
            setPanel("settings");
          }} />
      )}
      {panel === "controls" && <ControlsPanel settings={settings} phone={phone} onClose={back} />}
      {panel === "credits" && (
        <Panel title="Credits" onClose={back}>
          <p>Aetherfall — The Five Seals. Upgraded from your original build.</p>
          <p>Built with Three.js, React, Lucide icons and the Cinzel typeface (SIL Open Font License). World, textures and sounds are generated in code.</p>
        </Panel>
      )}
      {panel === "confirmNew" && <Confirm text="Starting a new game erases your saved progress." yes="Start new game" onYes={() => setPanel("select")} onNo={back} />}
      {(panel === "select" || panel === "hero") && (
        <Selector initial={settings.hero} confirmLabel="Select" onBack={back}
          onSelect={(hero) => {
            const next = { ...settings, hero };
            change(next);
            game.current!.applySettings(next);
            if (panel === "select") startPlay(false);
            else setPanel("");
          }} />
      )}
      {panel === "rest" && (
        <Panel title="Campfire" onClose={back}>
          <p>You are healed and your game is saved. Sit a while?</p>
          <div className="stack">
            <button className="btn primary" onClick={() => { game.current!.restUntil("morning"); back(); }}>Sleep until morning</button>
            <button className="btn" onClick={() => { game.current!.restUntil("night"); back(); }}>Wait until night</button>
            <button className="btn" onClick={back}>Carry on</button>
          </div>
        </Panel>
      )}
      {panel === "confirmRestart" && <Confirm text="Restarting erases your saved progress and returns you to the Crossroads." yes="Restart" onYes={() => startPlay(false)} onNo={back} />}
      {panel === "confirmMenu" && <Confirm text="Your game is saved. Return to the main menu?" yes="Main Menu" onYes={toMenu} onNo={back} />}

      {inGame && status.dead && !panel && (
        <div className="screen">
          <div className="glass panel center">
            <h1 className="red">Fallen</h1>
            <p>Your seals, chests and discoveries are kept.</p>
            <div className="stack">
              <button className="btn primary" onClick={() => {
                game.current!.respawn();
                controls.current?.lock();
              }}>Respawn</button>
              <button className="btn" onClick={toMenu}>Main Menu</button>
            </div>
          </div>
        </div>
      )}

      {covered && (
        <div className="screen cover">
          <div className="glass panel center">
            {phone && portrait ? (
              <>
                <Smartphone size={48} className="gold spin" />
                <h2>Rotate your device</h2>
                <p>Play in landscape.</p>
              </>
            ) : <Maximize size={40} className="gold" />}
            {!full && (
              <>
                <h2>Game paused</h2>
                <button className="btn primary" onClick={() => {
                  void goFullscreen();
                }}>Return to fullscreen</button>
              </>
            )}
          </div>
        </div>
      )}

      {needInstall && (
        <div className="screen cover">
          <div className="glass panel center">
            <h2>Install to play fullscreen</h2>
            <p>This browser cannot go fullscreen, so add the game to your Home Screen.</p>
            <ol>
              <li><Share size={18} /> Tap the Share button in Safari.</li>
              <li><SquarePlus size={18} /> Choose “Add to Home Screen”.</li>
              <li><Swords size={18} /> Open Aetherfall from the new icon and turn your phone sideways.</li>
            </ol>
          </div>
        </div>
      )}
    </main>
  );
}
