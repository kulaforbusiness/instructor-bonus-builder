import { useEffect, useRef, useState } from "react";

// A "?" affordance that opens a styled popup box (not the browser's native
// tooltip) beside it on hover, focus, or click. Position is fixed to the
// viewport so it never gets clipped by table/card overflow.
export function Help({ text }: { text: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  const place = () => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const W = 260;
    const left = Math.max(12, Math.min(r.left - 8, window.innerWidth - W - 12));
    setPos({ left, top: r.bottom + 8 });
  };

  useEffect(() => {
    if (!pos) return;
    const close = () => setPos(null);
    const onDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setPos(null);
    };
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    document.addEventListener("pointerdown", onDown, true);
    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
      document.removeEventListener("pointerdown", onDown, true);
    };
  }, [pos]);

  return (
    <span
      ref={ref}
      className="qm"
      role="button"
      tabIndex={0}
      aria-label={text}
      onMouseEnter={place}
      onMouseLeave={() => setPos(null)}
      onFocus={place}
      onBlur={() => setPos(null)}
      onClick={(e) => {
        e.stopPropagation();
        place();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") setPos(null);
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          place();
        }
      }}
    >
      ?
      {pos && (
        <span className="qm-pop" style={{ left: pos.left, top: pos.top }} role="tooltip">
          {text}
        </span>
      )}
    </span>
  );
}
