import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdmin: () => ({}) }));

const { activationEmail } = await import("./account");

const LINK = "https://example.test/auth/confirm?token_hash=abc&type=recovery";

describe("account activation email", () => {
  it("has the one-time link, the login page and the login email", () => {
    process.env.NEXT_PUBLIC_SITE_URL = "https://down-site-ticketing.vercel.app";
    const m = activationEmail({ email: "noc@isp.example.com", fullName: "ISP (L1 NOC)", role: "provider", company: "ISP Inc." }, LINK);
    expect(m.subject).toContain("set your password");
    expect(m.text).toContain(LINK);
    expect(m.text).toContain("https://down-site-ticketing.vercel.app/login");
    expect(m.text).toContain("noc@isp.example.com");
    expect(m.text).toContain("ISP Inc.");
    expect(m.text).toContain("24 hours");
  });

  it("providers get the short how-to; DICT staff do not", () => {
    const p = activationEmail({ email: "a@isp.example.com", fullName: "A", role: "provider" }, LINK);
    const d = activationEmail({ email: "b@dict.gov.ph", fullName: "B", role: "dict_engineer" }, LINK);
    expect(p.text).toContain("Request closure (restored)");
    expect(d.text).not.toContain("Request closure (restored)");
  });

  it("never contains a password", () => {
    const m = activationEmail({ email: "a@isp.example.com", fullName: "A", role: "provider" }, LINK);
    expect(m.text).not.toMatch(/^\s*(temporary )?password\s*:/im);
  });
});
