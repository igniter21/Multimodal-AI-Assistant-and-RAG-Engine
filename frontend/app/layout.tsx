import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Notebook AI — VisionOS",
  description: "AI-powered document notebook with spatial interface",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
