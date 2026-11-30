import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { dispatchQueued, sendableModes, serverEmailMode } from "./dispatch";
import type { EmailTransport, OutgoingEmail } from "./transport";

describe("server safety switch (EMAIL_MODE)", () => {
  it("anything unknown or missing means log (send nothing)", () => {
    expect(serverEmailMode({} as NodeJS.ProcessEnv)).toBe("log");
    expect(serverEmailMode({ EMAIL_MODE: "LIVE " } as unknown as NodeJS.ProcessEnv)).toBe("live");
    expect(serverEmailMode({ EMAIL_MODE: "yes" } as unknown as NodeJS.ProcessEnv)).toBe("log");
  });

  it("log sends nothing; redirect only redirect rows; live both", () => {
    expect(sendableModes("log")).toEqual([]);
    expect(sendableModes("redirect")).toEqual(["redirect"]);
    expect(sendableModes("live")).toEqual(["redirect", "live"]);
  });
});

/** Minimal fake of the two database calls the sender uses. */
function fakeAdmin(rows: unknown[]) {
  const marks: { id: string; ok: boolean }[] = [];
  const claimed: string[][] = [];
  const admin = {
    async rpc(fn: string, args: Record<string, unknown>) {
      if (fn === "claim_queued_emails") {
        claimed.push(args.p_modes as string[]);
        return { data: rows, error: null };
      }
      marks.push({ id: args.p_id as string, ok: args.p_ok as boolean });
      return { data: null, error: null };
    },
  } as unknown as SupabaseClient;
  return { admin, marks, claimed };
}

describe("dispatchQueued", () => {
  const sent: OutgoingEmail[] = [];
  const transport: EmailTransport = {
    async send(m) {
      sent.push(m);
      return { messageId: "x" };
    },
  };

  it("does not even ask the database when the server switch is log", async () => {
    const f = fakeAdmin([]);
    const r = await dispatchQueued({ admin: f.admin, transport, serverMode: "log" });
    expect(f.claimed).toEqual([]);
    expect(r.note).toMatch(/nothing is sent/);
  });

  it("does nothing without an SMTP account", async () => {
    const f = fakeAdmin([]);
    const r = await dispatchQueued({ admin: f.admin, transport: null, serverMode: "live" });
    expect(f.claimed).toEqual([]);
    expect(r.note).toMatch(/SMTP/);
  });

  it("drops CC on redirect rows and refuses a redirect row with more than one To", async () => {
    sent.length = 0;
    const f = fakeAdmin([
      { id: "a", mode: "redirect", to_addresses: ["test@x.ph"], cc_addresses: ["leak@x.ph"], subject: "s", body: "b" },
      { id: "b", mode: "redirect", to_addresses: ["test@x.ph", "real@isp.ph"], cc_addresses: [], subject: "s", body: "b" },
    ]);
    const r = await dispatchQueued({ admin: f.admin, transport, serverMode: "redirect" });
    expect(f.claimed).toEqual([["redirect"]]);
    expect(sent).toEqual([{ to: ["test@x.ph"], cc: [], subject: "s", text: "b", attachments: [] }]);
    expect(f.marks).toEqual([
      { id: "a", ok: true },
      { id: "b", ok: false },
    ]);
    expect([r.sent, r.failed]).toEqual([1, 1]);
  });

  it("records a failure when the SMTP server refuses", async () => {
    const f = fakeAdmin([{ id: "c", mode: "live", to_addresses: ["noc@isp.ph"], cc_addresses: [], subject: "s", body: "b" }]);
    const broken: EmailTransport = {
      async send() {
        throw new Error("535 auth failed");
      },
    };
    const r = await dispatchQueued({ admin: f.admin, transport: broken, serverMode: "live" });
    expect(f.marks).toEqual([{ id: "c", ok: false }]);
    expect(r.failed).toBe(1);
  });
});

describe("one email conversation per ticket", () => {
  it("the opening email sets the thread id; later emails reply to it", async () => {
    const { threadHeaders } = await import("./dispatch");
    const opened = threadHeaders("t1", "created");
    const later = threadHeaders("t1", "escalated");
    expect(opened.messageId).toBe("<ticket-t1@down-site-ticketing.dict-r3>");
    expect(later).toEqual({ inReplyTo: opened.messageId, references: opened.messageId });
    expect(threadHeaders(null, "account_activation")).toEqual({});
  });
});
