import "./globals.css";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "MiMo Agent Playground",
  description:
    "Watch Xiaomi MiMo reason, plan, and call tools in real time. Built with mimo-v2-pro on the official MiMo API.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-bg text-[#e8e9ee] antialiased">
        <div className="glow pointer-events-none fixed inset-x-0 top-0 h-[400px]" />
        {children}
      </body>
    </html>
  );
}
