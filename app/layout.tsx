// Co-authored-by: Claude Code <noreply@anthropic.com>
import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";

// Inter (Figma v2), self-hosted from @fontsource-variable/inter: no request
// to Google Fonts, works offline in mock mode.
const inter = localFont({
  src: [
    {
      path: "../node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2",
      weight: "100 900",
      style: "normal",
    },
    {
      path: "../node_modules/@fontsource-variable/inter/files/inter-latin-ext-wght-normal.woff2",
      weight: "100 900",
      style: "normal",
    },
  ],
  variable: "--font-inter",
  display: "swap",
});

export const metadata: Metadata = {
  title: "CiviCH",
  description:
    "Plan Swiss civic procedures step by step, with every step traced to an official source.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${inter.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">{children}</body>
    </html>
  );
}
