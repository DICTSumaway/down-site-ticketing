"use client";

import { useEffect, useState } from "react";
import { formatDuration, minutesBetween } from "@/lib/time";

/**
 * Time since `from`, ticking every 30 seconds. If `until` is given (clock stopped),
 * shows the fixed duration instead. `minus` subtracts approved exclusion minutes.
 * `serverNow` keeps the first render identical on server and browser.
 */
export function Elapsed({
  from,
  until,
  serverNow,
  minus = 0,
}: {
  from: string;
  until?: string | null;
  serverNow: string;
  minus?: number;
}) {
  const [now, setNow] = useState(serverNow);

  useEffect(() => {
    if (until) return;
    const id = setInterval(() => setNow(new Date().toISOString()), 30_000);
    return () => clearInterval(id);
  }, [until]);

  return (
    <span className="tabular-nums">
      {formatDuration(Math.max(0, minutesBetween(from, until ?? now) - minus))}
    </span>
  );
}
