import type { Metadata, Viewport } from "next";
import "./globals.css";
import { ToastProvider, OfflineBanner } from "@/components/client";

export const metadata: Metadata = {
  title: { default: "Klas — School finance, finally effortless", template: "%s · Klas" },
  description: "The finance-first operating system for Nigerian creche, nursery and primary schools.",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icon.svg" },
};

export const viewport: Viewport = { themeColor: "#fafafa", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-NG">
      <body>
        <ToastProvider>
          <OfflineBanner />
          {children}
        </ToastProvider>
      </body>
    </html>
  );
}
