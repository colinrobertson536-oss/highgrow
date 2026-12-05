import { useEffect, useState } from "react";

/** Formats seconds as `Xm SSs`. */
export function fmtCountdown(seconds: number) {
  const s = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s`;
}

/**
 * Ticks once a second on its own, isolated from the (heavy) page around it so
 * a big lead list re-render can never stall the timer.
 */
export function Countdown({
  until,
  prefix = "",
  suffix = "",
}: {
  until: number;
  prefix?: string;
  suffix?: string;
}) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    setNow(Date.now());
    if (until <= Date.now()) return;
    const tick = () => setNow(Date.now());
    const t = setInterval(tick, 1000);
    window.addEventListener("focus", tick);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(t);
      window.removeEventListener("focus", tick);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [until]);

  const left = Math.max(0, (until - now) / 1000);
  return (
    <>
      {prefix}
      {fmtCountdown(left)}
      {suffix}
    </>
  );
}
