import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
// Back-office styles: only AdminConsole pages (console, receipts) download them.
import "../admin.css";

// The back office installs as an app on the home screen (เพิ่มเติม 9: iPhone and iPad through Safari's
// "Add to Home Screen", Android and computers through Chrome or Edge): it opens full screen, with its own
// icon and name, and keeps to /AdminConsole. Staff sign in once inside the app.
export const metadata: Metadata = {
  manifest: "/admin.webmanifest",
  icons: {
    icon: [
      { url: "/app-icons/admin-32.png", sizes: "32x32", type: "image/png" },
      { url: "/app-icons/admin-192.png", sizes: "192x192", type: "image/png" },
    ],
    apple: [{ url: "/app-icons/admin-180.png", sizes: "180x180", type: "image/png" }],
  },
  appleWebApp: { capable: true, title: "PPA หลังบ้าน", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f5f7f6" },
    { media: "(prefers-color-scheme: dark)", color: "#0e100e" },
  ],
};

export default function AdminConsoleLayout({ children }: { children: ReactNode }) {
  return children;
}
