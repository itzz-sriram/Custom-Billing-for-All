import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import PwaRegister from "@/components/PwaRegister";

export const metadata: Metadata = {
  title: {
    default: "Universal Billing — every counter, one ledger",
    template: "%s · Universal Billing",
  },
  description:
    "GST billing, counter POS, stock ledger and double-entry books for Indian businesses. Every total is confirmed by the server.",
  applicationName: "Universal Billing",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [
      { url: "/icon.svg", type: "image/svg+xml" },
      { url: "/icon.png", type: "image/png" },
    ],
    apple: "/icon.png",
  },
  appleWebApp: { capable: true, title: "Universal Billing", statusBarStyle: "black-translucent" },
};

export const viewport: Viewport = {
  themeColor: "#12372a",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="bg-paper text-ink antialiased">
        <PwaRegister />
        {children}
      </body>
    </html>
  );
}
