"use client";

import { useEffect, useState } from "react";
import { formatDuration, minutesBetween } from "@/lib/time";

/**
 * Time since `from`, ticking every 30 seconds. If `until` is given (ticket finished),
 * shows the fixed duration instead.
 * `serverNow` keeps the first render identical on server and browser.
 */
export function Elapsed({ from, until, serverNow }: { from: string; until?: string | null; serverNow: string }) {
  const [now, setNow] = useState(serverNow);

  useEffect(() => {
    if (until) return;
    const id = setInterval(() => setNow(new Date().toISOString()), 30_000);
    return () => clearInterval(id);
  }, [until]);

  return <span className="tabular-nums">{formatDuration(minutesBetween(from, until ?? now))}</span>;
}
