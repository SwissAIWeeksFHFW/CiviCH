// Co-authored-by: Claude Code <noreply@anthropic.com>
import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "CiviCH",
  description:
    "Plan Swiss civic procedures step by step, with every step traced to an official source.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full font-sans antialiased">
      <body className="flex min-h-full flex-col">{children}</body>
    </html>
  );
}
