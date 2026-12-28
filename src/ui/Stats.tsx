/** Optional on-screen performance read-out, for testing on a real device. */
import { useEffect, useState } from "react";

type Info = { calls: number; triangles: number; width: number; height: number };

export function Stats({ info }: { info: () => Info | undefined }) {
  const [text, setText] = useState("");
  useEffect(() => {
    let frames = 0, worst = 0, last = performance.now(), since = last, raf = 0, drawn = 0;
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      frames++;
      worst = Math.max(worst, now - last);
      last = now;
      if (now - since < 500) return;
      const i = info();
      drawn = (frames * 1000) / (now - since);
      // Chrome only; other browsers do not expose memory
      const heap = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize;
      setText(
        `${Math.round(drawn)} FPS · ${(1000 / drawn).toFixed(1)} ms · worst ${Math.round(worst)} ms` +
          (i ? ` · ${i.calls} draws · ${Math.round(i.triangles / 1000)}k tris · ${i.width}×${i.height}` : "") +
          (heap ? ` · ${Math.round(heap / 1048576)} MB JS` : ""),
      );
      frames = worst = 0;
      since = now;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [info]);
  return <div className="stats">{text}</div>;
}
