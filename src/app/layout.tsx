import type { Metadata } from "next";
import Link from "next/link";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Down-Site Ticketing · DICT R3 FPIAP",
  description: "Free Wi-Fi site outage tracking for DICT Region III",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col font-sans">
        <header className="border-b border-slate-200 bg-white">
          <div className="mx-auto flex max-w-6xl items-center gap-6 px-4 py-3">
            <Link href="/tickets" className="font-semibold text-slate-900">
              Down-Site Ticketing
              <span className="ml-2 text-xs font-normal text-slate-500">DICT R3 · FPIAP</span>
            </Link>
            <nav className="flex gap-4 text-sm">
              <Link href="/tickets" className="text-slate-700 hover:text-blue-700">
                Tickets
              </Link>
              <Link href="/tickets/new" className="text-slate-700 hover:text-blue-700">
                New ticket
              </Link>
            </nav>
          </div>
        </header>
        <div className="border-b border-amber-200 bg-amber-50 px-4 py-1.5 text-center text-xs text-amber-900">
          Development build (Phase 1): no login yet, test data only. All times shown in Manila time.
        </div>
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6">{children}</main>
      </body>
    </html>
  );
}
