import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Poppins, Roboto, Roboto_Mono } from "next/font/google";
import { getLogos, Logo } from "@/components/HeaderLogos";
import { ManilaClock } from "@/components/ManilaClock";
import { NavArea, NavAreaFallback } from "@/components/NavArea";
import "./globals.css";

const poppins = Poppins({ variable: "--font-poppins", subsets: ["latin"], weight: ["500", "600", "700", "800"] });
const roboto = Roboto({ variable: "--font-roboto", subsets: ["latin"], weight: ["400", "500", "700"] });
const robotoMono = Roboto_Mono({ variable: "--font-roboto-mono", subsets: ["latin"], weight: ["400", "500"] });

export const metadata: Metadata = {
  title: "Down-Site Ticketing · DICT R3 FPIAP",
  description: "Free Wi-Fi site outage tracking for DICT Region III",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  const logos = getLogos();
  const leftLogos = logos.filter((l) => l.name !== "free-wifi");
  const rightLogo = logos.find((l) => l.name === "free-wifi");
  // Vercel sets this automatically: "production" on the live site, "preview" on test deployments,
  // undefined on a laptop (npm run dev).
  const isLive = process.env.NEXT_PUBLIC_VERCEL_ENV === "production";

  return (
    <html lang="en" className={`${poppins.variable} ${roboto.variable} ${robotoMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <header className="bg-band text-white print:hidden">
          <div className="mx-auto flex max-w-[1320px] items-center gap-5 px-6 py-3.5">
            {leftLogos.length > 0 && (
              <div className="flex items-center gap-4">
                {leftLogos.map((l) => (
                  <Logo key={l.name} src={l.src} alt={l.alt} />
                ))}
              </div>
            )}
            <Link href="/tickets" className="mr-auto flex flex-col gap-0.5">
              <b className="font-display text-xl leading-tight font-bold tracking-wide md:text-2xl">Down-Site Ticketing</b>
              <span className="text-[13.5px] opacity-90">Free Public Internet Access Program · Central Luzon</span>
            </Link>
            <ManilaClock />
            {rightLogo && <Logo src={rightLogo.src} alt={rightLogo.alt} />}
          </div>
        </header>
        <Suspense fallback={<NavAreaFallback />}>
          {/* menu bar hidden when printing */}
          <NavArea />
        </Suspense>
        {!isLive && (
          <div className="border-b border-[#f1d868] bg-[#fff8d6] px-4 py-1.5 text-center text-xs font-medium text-[#6b5400] print:hidden">
            {process.env.NEXT_PUBLIC_VERCEL_ENV === "preview" ? "Preview deployment" : "Development build: test data only"}. All
            times shown in Manila time.
          </div>
        )}
        <main className="mx-auto w-full max-w-[1320px] flex-1 px-6 pt-6 pb-4">{children}</main>
        <footer className="mt-8 bg-navy text-[#c9d6e6] print:hidden">
          <div className="mx-auto flex max-w-[1320px] flex-wrap justify-between gap-2.5 px-6 py-4 text-[13px]">
            <span>©2026 DICT Region 3 · Down-Site Ticketing{isLive ? "" : " (development build)"} · All times in Manila time</span>
            <span>Technical Operations Division · FPIAP</span>
          </div>
        </footer>
      </body>
    </html>
  );
}
