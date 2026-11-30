import type { Metadata } from "next";
import { Suspense } from "react";
import { Poppins, Roboto, Roboto_Mono } from "next/font/google";
import { NavSidebar, NavTopBar, NavTopBarFallback } from "@/components/NavArea";
import "./globals.css";

const poppins = Poppins({
  variable: "--font-poppins",
  subsets: ["latin"],
  weight: ["500", "600", "700", "800"],
});
const roboto = Roboto({
  variable: "--font-roboto",
  subsets: ["latin"],
  weight: ["400", "500", "700"],
});
const robotoMono = Roboto_Mono({
  variable: "--font-roboto-mono",
  subsets: ["latin"],
  weight: ["400", "500"],
});

export const metadata: Metadata = {
  title: "Down-Site Ticketing · DICT R3 FPIAP",
  description: "Free Wi-Fi site outage tracking for DICT Region III",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  // Vercel sets this automatically: "production" on the live site, "preview" on test deployments,
  // undefined on a laptop (npm run dev).
  const isLive = process.env.NEXT_PUBLIC_VERCEL_ENV === "production";

  return (
    <html
      lang="en"
      className={`${poppins.variable} ${roboto.variable} ${robotoMono.variable} h-full antialiased`}
    >
      <body className="flex min-h-full">
        {/* left menu (hidden when printing) */}
        <Suspense fallback={null}>
          <NavSidebar />
        </Suspense>
        <div className="flex min-w-0 flex-1 flex-col">
          <Suspense fallback={<NavTopBarFallback />}>
            <NavTopBar />
          </Suspense>
          {!isLive && (
            <div className="border-b border-[#f1d868] bg-[#fff8d6] px-4 py-1.5 text-center text-xs font-medium text-[#6b5400] print:hidden">
              {process.env.NEXT_PUBLIC_VERCEL_ENV === "preview"
                ? "Preview deployment"
                : "Development build: test data only"}
              . All times shown in Manila time.
            </div>
          )}
          <main className="mx-auto w-full max-w-[1320px] flex-1 px-6 pt-7 pb-6">
            {children}
          </main>
          <footer className="border-t border-line print:hidden">
            <div className="mx-auto flex max-w-[1320px] flex-wrap justify-between gap-2.5 px-6 py-4 text-xs text-muted">
              <span>
                ©2026 DICT Region 3 · Down-Site Ticketing
                {isLive ? "" : " (development build)"} · All times in Manila
                time
              </span>
              <span>Technical Operations Division · FPIAP</span>
            </div>
          </footer>
        </div>
      </body>
    </html>
  );
}
