import { redirect } from "next/navigation";

// Only redirects to /dashboard, so there is nothing to pre-render (Next.js 16).
export const instant = false;

export default function Home() {
  redirect("/dashboard");
}
