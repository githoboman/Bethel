import type { Metadata } from "next";
// Self-hosted fonts (the `geist` package ships them locally) — no network fetch at build
// time, so the production build works fully offline. Keeps the same CSS variable names
// that globals.css references (--font-geist-sans / --font-geist-mono).
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import "./globals.css";
import { SiteHeader, SiteFooter } from "@/components/site-chrome";

export const metadata: Metadata = {
  title: "Veritas — Proof of Reserves",
  description:
    "Zero-knowledge proof-of-reserves for Stellar anchors. Prove reserves ≥ liabilities on-chain without revealing any balance.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${GeistSans.variable} ${GeistMono.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col">
        <SiteHeader />
        <div className="flex flex-1 flex-col">{children}</div>
        <SiteFooter />
      </body>
    </html>
  );
}
