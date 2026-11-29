"use client";

import { useEffect, useState } from "react";

const fmt = new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Manila",
  hour: "numeric",
  minute: "2-digit",
  second: "2-digit",
});

/** Live Philippine time for the header band. Empty on the server to avoid a mismatch. */
export function ManilaClock() {
  const [now, setNow] = useState<string>("");

  useEffect(() => {
    const id = setInterval(() => setNow(fmt.format(new Date())), 1000);
    return () => clearInterval(id);
  }, []);

  return (
    <div className="hidden flex-col gap-1 md:flex">
      <span className="text-[15px] opacity-95">Current Time (Philippines)</span>
      <b className="font-display text-[21px] font-semibold tabular-nums">{now || "--:--:--"}</b>
    </div>
  );
}
